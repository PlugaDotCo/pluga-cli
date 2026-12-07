// needs-peer is installed, but what it requires is not: a load error, not a stub.
// eslint-disable-next-line import/no-unresolved
require('needs-peer');

exports.meta = {
  name: { pt_BR: 'Dependência faltando', en: 'Missing peer' },
  action_fields: { fields: [] },
};
