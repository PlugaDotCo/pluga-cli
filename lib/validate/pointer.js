const decode = (token) => token.replace(/~1/g, '/').replace(/~0/g, '~');

const tokens = (pointer) => (pointer ? pointer.split('/').slice(1).map(decode) : []);

const get = (data, pointer) => tokens(pointer)
  .reduce((node, token) => (node == null ? undefined : node[token]), data);

// Name of a list item, so a path reads `fields[3](deal.value)` instead of `fields/3`.
function itemLabel(item) {
  if (!item || typeof item !== 'object') return '';
  if (typeof item.key === 'string') return `(${item.key})`;
  if (typeof item.name === 'string') return `(${item.name})`;
  if (typeof item.name?.pt_BR === 'string' && item.name.pt_BR) return `(${item.name.pt_BR})`;
  return '';
}

/**
 * Turns a JSON pointer into a readable path:
 * `/action_fields/fields/3/data_type` → `action_fields.fields[3](value).data_type`.
 */
function pretty(data, pointer) {
  let node = data;
  let out = '';

  tokens(pointer).forEach((token) => {
    if (Array.isArray(node)) {
      node = node[token];
      out += `[${token}]${itemLabel(node)}`;
    } else {
      node = node == null ? undefined : node[token];
      out += out ? `.${token}` : token;
    }
  });

  return out;
}

// The same pointer with array indexes as `*`, so one property repeated across
// a list reads as one path: `/attributes/fields/3/description` →
// `/attributes/fields/*/description`.
function wildcard(data, pointer) {
  let node = data;
  return pointer.split('/').map((token, i) => {
    if (i === 0) return token;
    const isIndex = Array.isArray(node);
    node = node == null ? undefined : node[decode(token)];
    return isIndex ? '*' : token;
  }).join('/');
}

module.exports = { get, pretty, wildcard };
