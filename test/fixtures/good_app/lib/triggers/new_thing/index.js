// An installed package whose optional dependency is missing: not stubbed.
// eslint-disable-next-line import/no-unresolved
require('probes-optional');

exports.meta = {
  name: { pt_BR: 'Nova coisa', en: 'New thing' },
  trigger_type: 'webhook',
  idempotent: ['id', { type: 'body', field: 'items' }],
  trigger_fields: {
    type: 'local',
    fields: [
      { key: 'id', name: { pt_BR: 'ID', en: 'ID' }, field_type: 'string' },
      {
        key: 'items',
        name: 'Itens',
        field_type: 'array_object',
        sub_attributes: [{ key: 'sku', name: 'SKU', field_type: 'string' }],
      },
    ],
  },
};

exports.handle = async () => [];
