// eslint-disable-next-line import/no-unresolved
const client = require('package-that-is-not-installed');

exports.meta = {
  name: 'Stubbed',
  trigger_fields: {
    type: 'local',
    fields: [{ key: 'id', name: 'ID', field_type: 'string' }],
  },
};

exports.handle = (event) => client.fetch(event);
