const fmt = (value) => JSON.stringify(value);

const list = (values) => values.map(fmt).join(', ');

function describeProperty(name, schema) {
  if ('const' in schema) return `${name} is ${fmt(schema.const)}`;
  if (schema.enum) return `${name} is one of ${list(schema.enum)}`;
  return `${name} is valid`;
}

function negateProperty(name, schema) {
  if ('const' in schema) return `${name} is not ${fmt(schema.const)}`;
  if (schema.enum) return `${name} is not one of ${list(schema.enum)}`;
  return `${name} is not valid`;
}

/** Reads the `if` of a conditional rule as text: `field_type is "dropdown"`. */
function describe(schema) {
  // eslint-disable-next-line no-use-before-define
  if (schema.not) return negate(schema.not);

  const properties = schema.properties || {};
  const parts = Object.entries(properties).map(([name, s]) => describeProperty(name, s));

  (schema.required || [])
    .filter((name) => !(name in properties))
    .forEach((name) => parts.push(`"${name}" is set`));

  return parts.join(' and ');
}

function negate(schema) {
  if (schema.not) return describe(schema.not);

  const properties = Object.entries(schema.properties || {});
  const required = (schema.required || []).filter((name) => !(schema.properties || {})[name]);

  if (properties.length === 1 && !required.length) return negateProperty(...properties[0]);
  if (!properties.length && required.length === 1) return `"${required[0]}" is not set`;

  return `not (${describe(schema)})`;
}

module.exports = { describe };
