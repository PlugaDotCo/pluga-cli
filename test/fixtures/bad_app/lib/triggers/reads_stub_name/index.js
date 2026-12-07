// eslint-disable-next-line import/no-unresolved
const { format } = require('missing-date-lib');

exports.meta = {
  name: `Reads ${format.name}`,
  trigger_fields: { fields: [{ key: 'id', name: 'ID', field_type: 'string' }] },
};
