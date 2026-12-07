const path = require('path');
const Ajv2020 = require('ajv/dist/2020');

const { wildcard } = require('./pointer');

const SCHEMAS_DIR = path.join(__dirname, '..', '..', 'schemas');

// Each validator is a schema file, optionally a definition inside it.
const SCHEMAS = {
  app: ['app.schema.json'],
  action: ['meta.schema.json', '#/$defs/action'],
  trigger: ['meta.schema.json', '#/$defs/trigger'],
  fields: ['action-fields.schema.json'],
  attributes: ['attributes.schema.json'],
};

// Which schemas apply to each kind of subject. A meta can carry fields and
// attributes at once; each schema ignores the keys it does not cover.
const SCHEMAS_BY_KIND = {
  app: ['app'],
  action: ['action', 'fields', 'attributes'],
  trigger: ['trigger', 'fields', 'attributes'],
};

let deprecations = [];

function createAjv() {
  const ajv = new Ajv2020({
    allErrors: true,
    strict: true,
    strictRequired: false,
    allowUnionTypes: true,
    verbose: true,
  });

  // `deprecated` is only an annotation in Ajv; collect where it is hit so the
  // command can warn about properties nothing reads anymore.
  ajv.removeKeyword('deprecated');
  ajv.addKeyword({
    keyword: 'deprecated',
    schemaType: 'boolean',
    validate: (on, _data, parentSchema, dataCxt) => {
      if (on) {
        deprecations.push({ instancePath: dataCxt.instancePath, reason: parentSchema.description });
      }
      return true;
    },
  });

  return ajv;
}

let compiled;

function validators() {
  if (compiled) return compiled;

  const ajv = createAjv();
  const files = [...new Set(Object.values(SCHEMAS).map(([file]) => file))];
  const loaded = Object.fromEntries(files.map((file) => {
    // eslint-disable-next-line global-require, import/no-dynamic-require
    const schema = require(path.join(SCHEMAS_DIR, file));
    ajv.addSchema(schema);
    return [file, schema];
  }));

  compiled = Object.fromEntries(Object.entries(SCHEMAS).map(([name, [file, definition = '']]) => {
    const schema = loaded[file];
    return [name, { schema, validate: ajv.getSchema(`${schema.$id}${definition}`) }];
  }));

  return compiled;
}

/**
 * One deprecation per property and meta: hits that differ only by list item
 * (every attribute's `description`) become one, at a `*` pointer, with their
 * count. Some apps have 150 of them; one line each would bury the errors.
 */
function grouped(meta, found) {
  const groups = new Map();
  found.forEach(({ instancePath, reason }) => {
    const pointer = wildcard(meta, instancePath);
    const key = `${pointer}\n${reason}`;
    if (!groups.has(key)) groups.set(key, { pointer, reason, paths: new Set() });
    groups.get(key).paths.add(instancePath);
  });

  return [...groups.values()].map(({ pointer, reason, paths }) => (paths.size === 1
    ? { instancePath: [...paths][0], reason }
    : { instancePath: pointer, reason, count: paths.size }));
}

/**
 * Validates a meta against the schemas of its kind.
 * Returns the Ajv errors (each with the schema that produced it) and the
 * deprecated properties found.
 */
module.exports = function validateSchemas(kind, meta) {
  const errors = [];
  const found = [];

  SCHEMAS_BY_KIND[kind].forEach((name) => {
    deprecations = [];
    const { schema, validate } = validators()[name];

    if (!validate(meta)) errors.push(...validate.errors.map((error) => ({ error, root: schema })));
    found.push(...deprecations);
  });

  return { errors, deprecations: grouped(meta, found) };
};
