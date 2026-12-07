const fs = require('fs');
const path = require('path');

const schema = require('../../schemas/action-fields.schema.json');

const isObject = (value) => !!value && typeof value === 'object' && !Array.isArray(value);

const items = (value) => (Array.isArray(value) ? value : []);

const actionFields = (meta) => meta.action_fields?.fields;
const configurationFields = (meta) => meta.configuration_fields;

// Each list with the lists whose keys its fields can refer to: pluga-manage
// gives configuration fields only the configuration values, and action fields
// both.
const FIELD_LISTS = [
  ['/action_fields/fields', actionFields, [actionFields, configurationFields]],
  ['/configuration_fields', configurationFields, [configurationFields]],
];

const ATTRIBUTE_LISTS = [
  ['/trigger_fields/fields', (meta) => meta.trigger_fields?.fields],
  ['/attributes/fields', (meta) => meta.attributes?.fields],
];

// Lists nested in a field: `sub_fields` (scoped_array), `fields` (composed)
// and the columns of a list's `sub_field`.
function nestedLists(field, at) {
  return [
    [field.sub_fields, `${at}/sub_fields`],
    [field.fields, `${at}/fields`],
    [isObject(field.sub_field) ? field.sub_field.fields : undefined, `${at}/sub_field/fields`],
  ].filter(([list]) => Array.isArray(list));
}

const keysOf = (list) => items(list)
  .filter(isObject)
  .map((field) => field.key)
  .filter((key) => typeof key === 'string');

/**
 * Visits every field with its pointer and the keys it can refer to: the
 * top-level fields and, inside a nested list, its siblings (also as
 * `parent.sibling`).
 */
function eachField(list, pointer, scope, visit) {
  items(list).forEach((field, i) => {
    if (!isObject(field)) return;

    const at = `${pointer}/${i}`;
    visit(field, at, scope);
    if (isObject(field.sub_field)) visit(field.sub_field, `${at}/sub_field`, scope);

    nestedLists(field, at).forEach(([nested, nestedAt]) => {
      const siblings = keysOf(nested);
      const parents = [field.key, field.sub_field?.key].filter((k) => typeof k === 'string');
      const nestedScope = new Set([
        ...scope,
        ...siblings,
        ...parents.flatMap((parent) => siblings.map((key) => `${parent}.${key}`)),
      ]);

      eachField(nested, nestedAt, nestedScope, visit);
    });
  });
}

function jsonLogicVars(logic, found = []) {
  if (Array.isArray(logic)) logic.forEach((item) => jsonLogicVars(item, found));
  else if (isObject(logic)) {
    Object.entries(logic).forEach(([op, args]) => {
      if (op === 'var') {
        const name = Array.isArray(args) ? args[0] : args;
        if (typeof name === 'string' && name) found.push(name);
      } else {
        jsonLogicVars(args, found);
      }
    });
  }
  return found;
}

/**
 * Two items with the same key in one list overwrite each other. Fields that
 * swap places through `rules.visible`, and the hidden `array` that pairs with a
 * `scoped_array`, are known patterns and allowed.
 */
function duplicateKeys(list, pointer, { fields }) {
  const problems = [];
  const first = new Map();

  items(list).forEach((item, i) => {
    if (!isObject(item)) return;

    const at = `${pointer}/${i}`;
    const nested = fields
      ? nestedLists(item, at)
      : [[item.sub_attributes, `${at}/sub_attributes`]];
    nested.forEach(([inner, innerAt]) => {
      problems.push(...duplicateKeys(inner, innerAt, { fields }));
    });

    if (typeof item.key !== 'string') return;
    if (fields && (item.rules?.visible !== undefined || item.field_type === 'array')) return;

    if (first.has(item.key)) {
      problems.push({ pointer: at, message: `duplicate key ${JSON.stringify(item.key)} (also at index ${first.get(item.key)})` });
    } else {
      first.set(item.key, i);
    }
  });

  return problems;
}

// Why a referenced key does not resolve: it does not exist at all, or it is a
// field the referring one cannot see.
function unreachable(name, at, allKeys) {
  if (!allKeys.has(name)) return 'which is not a field of this meta';

  const topLevel = /^\/(action_fields\/fields|configuration_fields)\/\d+$/.test(at);
  if (!topLevel) return 'which this nested field cannot see (it sees its siblings and the top-level fields)';
  if (at.startsWith('/configuration_fields')) {
    return 'which a configuration field cannot see (it only sees top-level configuration fields)';
  }
  return 'which is nested in another field (top-level fields only see top-level fields)';
}

// Field types the configuration form renders and the API accepts there. The
// others lose the attribute picker, their value or the whole form.
const CONFIGURATION_TYPES = ['string', 'textarea', 'dropdown', 'custom_webhook_textarea', 'code', 'json'];
// The smaller form used to set up agents, MCP tools and AI automations.
const AGENT_SETUP_TYPES = ['string', 'custom_webhook_textarea', 'dropdown'];
const KNOWN_TYPES = new Set(schema.$defs.fieldType.enum);

const joined = (values) => values.join(', ');

/**
 * The two field lists share one schema, but pluga-manage and the API do not
 * support the same things in each: `depends_on` only fully works between
 * configuration fields, `controller` only in action fields, and so on.
 */
function listRules(meta) {
  const errors = [];
  const warnings = [];
  const configuration = items(configurationFields(meta));
  const action = items(actionFields(meta));
  const configKeys = new Set(keysOf(configuration));

  configuration.forEach((field, i) => {
    if (!isObject(field)) return;
    const at = `/configuration_fields/${i}`;
    const type = field.field_type;

    if (KNOWN_TYPES.has(type) && !CONFIGURATION_TYPES.includes(type)) {
      errors.push({ pointer: `${at}/field_type`, message: `${JSON.stringify(type)} does not work in a configuration field (use ${joined(CONFIGURATION_TYPES)})` });
    } else if (CONFIGURATION_TYPES.includes(type) && !AGENT_SETUP_TYPES.includes(type)) {
      warnings.push({ pointer: `${at}/field_type`, message: `${JSON.stringify(type)} is not shown when setting up agents, MCP tools or AI automations (those forms show only ${joined(AGENT_SETUP_TYPES)})` });
    }
    if (type === 'dropdown' && field.dropdown_multiple === true) {
      warnings.push({ pointer: `${at}/dropdown_multiple`, message: 'is a single choice when setting up agents, MCP tools or AI automations' });
    }
    if (field.controller !== undefined) {
      errors.push({ pointer: `${at}/controller`, message: 'only works in action fields: the configuration form ignores it' });
    }
    if (field.advanced === true) {
      warnings.push({ pointer: `${at}/advanced`, message: 'has no effect in a configuration field: there is no "Additional fields" section, and its rules.required is not enforced' });
    }
  });

  const byKey = new Map(action.filter(isObject).map((field) => [field.key, field]));

  action.forEach((field, i) => {
    if (!isObject(field)) return;
    const at = `/action_fields/fields/${i}`;

    if (configKeys.has(field.key)) {
      errors.push({ pointer: `${at}/key`, message: `${JSON.stringify(field.key)} is also a configuration field: the runtime, the AI builder and agents disagree on which value wins` });
    }

    // The editor finds the controller among the fields of the same section.
    const { controller } = field;
    if (typeof controller === 'string') {
      const target = byKey.get(controller);
      if (configKeys.has(controller) && !target) {
        errors.push({ pointer: `${at}/controller`, message: `controller ${JSON.stringify(controller)} is a configuration field; it must be an action field` });
      } else if (target && !!target.advanced !== !!field.advanced) {
        const where = (f) => (f.advanced ? 'in "Additional fields" (advanced)' : 'in the main section');
        errors.push({ pointer: `${at}/controller`, message: `controller ${JSON.stringify(controller)} is ${where(target)}, this field is ${where(field)}; the editor only finds it in the same section` });
      }
    }
  });

  // At any depth. Only parents that are action fields are a problem: every
  // configuration value already goes to the helper method, and the form
  // reloads when one changes. Keys the field cannot see already get an error.
  const actionKeys = new Set(keysOf(action));
  eachField(action, '/action_fields/fields', actionKeys, (field, at, visible) => {
    const parents = items(field.depends_on)
      .filter((key) => visible.has(key) && !configKeys.has(key));
    if (!parents.length) return;

    const on = `on action fields (${joined(parents.map((k) => JSON.stringify(k)))})`;
    const remote = field.field_type === 'dropdown' && field.list?.type === 'remote';
    warnings.push({
      pointer: `${at}/depends_on`,
      message: remote
        ? `${on} only partly works: the options load once and do not reload when the parent changes, and the AI builder and agents ignore it. Move both to configuration_fields`
        : `${on} has no effect: in action fields only remote dropdowns read it`,
    });
  });

  return { errors, warnings };
}

function checkSubject({ root }, meta) {
  const errors = [];
  const warnings = [];

  const allKeys = new Set();
  FIELD_LISTS.forEach(([pointer, get]) => {
    eachField(get(meta), pointer, new Set(), (field) => allKeys.add(field.key));
  });

  FIELD_LISTS.forEach(([pointer, get, visible]) => {
    const topKeys = new Set(visible.flatMap((list) => keysOf(list(meta))));
    const list = get(meta);
    errors.push(...duplicateKeys(list, pointer, { fields: true }));

    eachField(list, pointer, topKeys, (field, at, keys) => {
      const helper = field.list?.type === 'remote' && field.list.helper_method;
      if (typeof helper === 'string' && !fs.existsSync(path.join(root, 'lib', 'helper_methods', helper))) {
        errors.push({ pointer: `${at}/list/helper_method`, message: `helper method ${JSON.stringify(helper)} not found in lib/helper_methods` });
      }

      items(field.depends_on).forEach((key, i) => {
        if (typeof key === 'string' && !keys.has(key)) {
          errors.push({ pointer: `${at}/depends_on/${i}`, message: `depends on ${JSON.stringify(key)}, ${unreachable(key, at, allKeys)}` });
        }
      });

      // A configuration field gets its own error about `controller`, below.
      if (typeof field.controller === 'string' && !keys.has(field.controller)
        && !at.startsWith('/configuration_fields')) {
        errors.push({ pointer: `${at}/controller`, message: `controller ${JSON.stringify(field.controller)}, ${unreachable(field.controller, at, allKeys)}` });
      }

      if (isObject(field.rules)) {
        Object.entries(field.rules).forEach(([rule, logic]) => {
          [...new Set(jsonLogicVars(logic))].filter((name) => !keys.has(name)).forEach((name) => {
            warnings.push({ pointer: `${at}/rules/${rule}`, message: `reads ${JSON.stringify(name)}, ${unreachable(name, at, allKeys)}` });
          });
        });
      }
    });
  });

  ATTRIBUTE_LISTS.forEach(([pointer, get]) => {
    errors.push(...duplicateKeys(get(meta), pointer, { fields: false }));
  });

  const lists = listRules(meta);
  errors.push(...lists.errors);
  warnings.push(...lists.warnings);

  return { errors, warnings };
}

// `{name}` in the URLs is replaced by the connected account's field of the same
// name. OAuth apps can also get it from the token response, so this only warns.
function checkApp(meta) {
  const auth = isObject(meta.authentication) ? meta.authentication : {};
  const names = new Set(items(auth.fields).map((f) => f?.name));
  const oauth = isObject(auth.oauth_access_fields) ? auth.oauth_access_fields : {};

  const urls = [
    ...Object.entries(isObject(meta.api_base_uri) ? meta.api_base_uri : {})
      .map(([env, e]) => [`/api_base_uri/${env}/uri`, e?.uri]),
    ...['authorize_url', 'access_token_url', 'refresh_token_url']
      .map((k) => [`/authentication/oauth_access_fields/${k}`, oauth[k]]),
  ];

  const warnings = urls
    .filter(([, url]) => typeof url === 'string')
    .flatMap(([pointer, url]) => [...url.matchAll(/\{([^{}]+)\}/g)]
      .filter(([, name]) => !names.has(name))
      .map(([, name]) => ({ pointer, message: `{${name}} has no authentication field named ${JSON.stringify(name)}` })));

  return { errors: [], warnings };
}

/** Checks a JSON Schema cannot express: cross references and duplicates. */
module.exports = function runChecks(subject, meta) {
  if (!isObject(meta)) return { errors: [], warnings: [] };
  return subject.kind === 'app' ? checkApp(meta) : checkSubject(subject, meta);
};
