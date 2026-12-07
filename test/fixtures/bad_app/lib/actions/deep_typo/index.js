// needs-peer is installed but has no `nope` file (a typo, like `date-fns/formatt`):
// a load error, not a stub that hides it.
// eslint-disable-next-line import/no-unresolved
require('needs-peer/nope');

exports.meta = {
  name: { pt_BR: 'Arquivo errado', en: 'Wrong file' },
  action_fields: { fields: [] },
};
