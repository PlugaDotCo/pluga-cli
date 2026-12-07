const { describe } = require('./conditions');
const suggest = require('./suggest');

const fmt = (value) => JSON.stringify(value);

const typeName = (value) => {
  if (value === null) return 'null';
  if (Array.isArray(value)) return 'array';
  return typeof value;
};

const under = (pointer, parent) => pointer === parent || pointer.startsWith(`${parent}/`);

const didYouMean = (value, candidates) => {
  const match = suggest(value, candidates);
  return match ? ` (did you mean ${fmt(match)}?)` : '';
};

const isI18n = (schema) => !!schema?.properties?.pt_BR;

// A branch as one schema: follows `$ref` and merges `allOf` (e.g. `i18nTitle`).
function resolve(schema, root) {
  if (schema?.$ref) return resolve(root.$defs[schema.$ref.replace('#/$defs/', '')], root);
  if (!schema?.allOf) return schema;

  const parts = [schema, ...schema.allOf.map((s) => resolve(s, root))];
  const merged = (key) => Object.assign({}, ...parts.map((s) => s[key]));

  return {
    type: parts.find((s) => s.type)?.type,
    properties: Object.fromEntries(Object.keys(merged('properties'))
      .map((k) => [k, Object.assign({}, ...parts.map((s) => s.properties?.[k]))])),
    required: [...new Set(parts.flatMap((s) => s.required || []))],
    additionalProperties: parts.some((s) => s.additionalProperties === false) ? false : undefined,
  };
}

function requiredNames(schema) {
  if (!schema || typeof schema !== 'object') return [];
  return [
    ...(schema.required || []),
    ...(schema.anyOf || []).flatMap(requiredNames),
    ...(schema.oneOf || []).flatMap(requiredNames),
  ];
}

// `oneOf`/`anyOf` whose branches only say "has property X": name or label.
const isRequiredAlternatives = (branches) => branches
  .every((b) => Object.keys(b).length === 1 && b.required);

function describeBranch(branch) {
  if (isI18n(branch)) return `{${Object.keys(branch.properties).join(', ')}}`;
  if (branch.type === 'string') return branch.minLength ? 'a non-empty string' : 'a string';
  if (branch.type) return `a${/^[aeiou]/.test(branch.type) ? 'n' : ''} ${branch.type}`;
  return 'valid';
}

// What is wrong inside an object that should be {pt_BR, en} or similar.
function objectDetail(branch, data) {
  const properties = branch.properties || {};
  const problems = [
    ...(branch.required || []).filter((k) => !(k in data)).map((k) => `missing ${fmt(k)}`),
    ...Object.keys(data).filter((k) => !(k in properties))
      .map((k) => `unknown ${fmt(k)}${didYouMean(k, Object.keys(properties))}`),
    ...Object.keys(data)
      .filter((k) => properties[k]?.type && typeName(data[k]) !== properties[k].type)
      .map((k) => `${fmt(k)} must be a ${properties[k].type}`),
    ...Object.keys(data)
      .filter((k) => properties[k]?.minLength && data[k] === '')
      .map((k) => `${fmt(k)} must not be empty`),
  ];

  return problems.length ? `: ${problems.join(', ')}` : '';
}

function alternatives(e, root) {
  const branches = e.schema.map((b) => resolve(b, root));

  if (isRequiredAlternatives(branches)) {
    return `needs ${branches.map((b) => fmt(b.required[0])).join(' or ')}`;
  }

  const objectBranch = branches.find((b) => b.type === 'object' || isI18n(b));
  const detail = objectBranch && typeName(e.data) === 'object' ? objectDetail(objectBranch, e.data) : '';

  return `must be ${branches.map(describeBranch).join(' or ')}${detail}`;
}

const suffix = (ctx) => {
  if (!ctx) return '';
  return ctx.branch === 'then' ? ` when ${ctx.cond}` : ` unless ${ctx.cond}`;
};

function message(e, ctx, root) {
  switch (e.keyword) {
    case 'required': {
      const name = fmt(e.params.missingProperty);
      return ctx ? `${name} is required${suffix(ctx)}` : `missing required property ${name}`;
    }
    case 'additionalProperties': {
      const name = e.params.additionalProperty;
      return `unknown property ${fmt(name)}${didYouMean(name, Object.keys(e.parentSchema.properties || {}))}`;
    }
    case 'not': {
      const present = typeName(e.data) === 'object'
        ? requiredNames(e.schema).filter((k) => k in e.data)
        : [];
      if (!present.length) return `must not match ${fmt(e.schema)}${suffix(ctx)}`;

      const names = present.map(fmt).join(', ');
      if (!ctx) return `${names} is not allowed`;
      return ctx.branch === 'then'
        ? `${names} is not allowed when ${ctx.cond}`
        : `${names} is only allowed when ${ctx.cond}`;
    }
    case 'enum':
      return `invalid value ${fmt(e.data)}${didYouMean(e.data, e.schema)}; expected one of: ${e.schema.join(', ')}${suffix(ctx)}`;
    case 'const':
      return `must be ${fmt(e.schema)}${suffix(ctx)}`;
    case 'type': {
      const expected = [].concat(e.schema);
      const wanted = expected.includes('object') && isI18n(e.parentSchema)
        ? `{${Object.keys(e.parentSchema.properties).join(', ')}}`
        : expected.join(' or ');
      return `must be ${wanted}, got ${typeName(e.data)}${suffix(ctx)}`;
    }
    case 'pattern': {
      const hint = e.parentSchema.description ? `: ${e.parentSchema.description}` : ` (expected ${e.schema})`;
      return `invalid format ${fmt(e.data)}${hint}`;
    }
    case 'minLength':
      return e.data === '' ? `must not be empty${suffix(ctx)}` : `must have at least ${e.schema} characters${suffix(ctx)}`;
    case 'minItems':
      return `must have at least ${e.schema} item${e.schema === 1 ? '' : 's'}${suffix(ctx)}`;
    case 'minProperties':
      return `must not be empty${suffix(ctx)}`;
    case 'minimum':
      return `must be >= ${e.schema}${suffix(ctx)}`;
    case 'uniqueItems':
      return 'has duplicate items';
    case 'propertyNames': {
      const expected = e.schema?.pattern ? ` (expected ${e.schema.pattern})` : '';
      return `invalid property name ${fmt(e.params.propertyName)}${expected}`;
    }
    case 'oneOf':
    case 'anyOf':
      return alternatives(e, root);
    default:
      return `${e.message}${suffix(ctx)}`;
  }
}

/**
 * Turns verbose Ajv errors into one readable message per problem:
 * drops the noise of `if`, `oneOf` and `anyOf`, and words conditional rules
 * as "X is required when field_type is Y".
 *
 * `errors` is a list of { error, root } (root = the schema that produced it).
 * Returns [{ pointer, message }].
 */
module.exports = function translate(errors) {
  const claimed = new Set();
  const context = new Map();

  // Errors inside the `then`/`else` of a failed `if` get its condition.
  // Ajv reports the `if` right after the errors of its branch.
  errors.forEach(({ error: e, root }, i) => {
    if (e.keyword !== 'if') return;

    claimed.add(i);
    const branch = e.params.failingKeyword;
    const prefix = e.schemaPath.replace(/\/if$/, `/${branch}/`);
    const ctx = { branch, cond: describe(e.schema) };

    for (let j = i - 1; j >= 0; j -= 1) {
      const child = errors[j].error;
      const inBranch = errors[j].root === root
        && child.schemaPath.startsWith(prefix)
        && under(child.instancePath, e.instancePath);

      if (inBranch && !context.has(j)) context.set(j, ctx);
    }
  });

  // A bad property name is reported once by `propertyNames`, not again by the
  // rule inside it.
  errors.forEach(({ error: e }, i) => {
    if (e.keyword !== 'propertyNames') return;

    errors.forEach(({ error: child }, j) => {
      if (j !== i && child.instancePath === e.instancePath && child.schemaPath.startsWith(`${e.schemaPath}/`)) {
        claimed.add(j);
      }
    });
  });

  // A failed `oneOf`/`anyOf` is reported once, in place of its branches' errors.
  errors.forEach(({ error: e, root }, i) => {
    if (e.keyword !== 'oneOf' && e.keyword !== 'anyOf') return;

    errors.forEach(({ error: child, root: childRoot }, j) => {
      if (j === i || childRoot !== root) return;

      const sameAlternatives = child.schemaPath.startsWith(`${e.schemaPath}/`)
        && child.instancePath === e.instancePath;
      const insideValue = !isRequiredAlternatives(e.schema)
        && j < i
        && under(child.instancePath, e.instancePath);

      if (sameAlternatives || insideValue) claimed.add(j);
    });
  });

  // A value of the wrong type also fails every rule about its content; the
  // type error alone says what is wrong.
  const wrongType = errors
    .filter(({ error }, i) => !claimed.has(i) && error.keyword === 'type')
    .map(({ error }) => error.instancePath);

  errors.forEach(({ error }, i) => {
    if (error.keyword !== 'type' && wrongType.some((p) => under(error.instancePath, p))) claimed.add(i);
  });

  const seen = new Set();

  return errors
    .map(({ error, root }, i) => (claimed.has(i) ? null : {
      pointer: error.instancePath,
      keyword: error.keyword,
      message: message(error, context.get(i), root),
    }))
    .filter((m) => {
      if (!m) return false;
      // One wrong type is enough: `allOf` parts would each report it again.
      const id = m.keyword === 'type' ? `${m.pointer} type` : `${m.pointer} ${m.message}`;
      if (seen.has(id)) return false;
      seen.add(id);
      return true;
    })
    .map(({ pointer, message: text }) => ({ pointer, message: text }));
};
