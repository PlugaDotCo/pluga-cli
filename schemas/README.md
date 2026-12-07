# Schemas das integrações

Quatro JSON Schemas (draft 2020-12): três para a `meta` de cada action e trigger, e um para o `app.json`.

| Arquivo | Valida |
|---|---|
| `meta.schema.json` | a raiz da meta: `#/$defs/action` exige `name` e `action_fields`; `#/$defs/trigger` exige `name` e `trigger_fields` e confere `trigger_type` e `idempotent`, como o deploy lê |
| `app.schema.json` | `lib/app.json` (ou o `meta` exportado por `lib/index.js`): nome, cor, URLs, ambientes da API e autenticação |
| `action-fields.schema.json` | `action_fields.fields` e `configuration_fields`: os campos que o usuário preenche |
| `attributes.schema.json` | `trigger_fields.fields` e `attributes.fields`: os dados que o trigger ou a action retornam |

A raiz dos schemas de fields, attributes e meta é a meta inteira, ou seja, o que `require(<dir>).meta` ou `meta.json` devolve (igual ao `pluga-lambda-cli/lib/get-subjects.js`). Chaves que o schema não cobre são ignoradas, então os dois podem rodar na mesma meta.

## De onde vêm as regras

As regras saem do código que consome a meta, não só do que as integrações usam hoje:

- **pluga-manage**: `lib/core/field.ts`, `components/AutomationEditor/FieldContainer` (como cada `field_type` é renderizado) e `contexts/attributes.tsx`.
- **Pluga API** (`pluga-api`):
  - `app/models/pipeline/automation_mapper_adapter.rb` e `lib/pluga/mapper/*`: conversão por `field_type`/`data_type`.
  - `lib/navaska/entity/map_formatter.rb`: caminho legado.
  - `app/models/{action,trigger}.rb`.

## Decisões que valem saber

- **Propriedades desconhecidas são erro** (`additionalProperties: false`). É isso que pega erro de digitação como `require`, `data_tem` e `nome`. Uma propriedade nova legítima precisa ser adicionada ao schema.
- **`field_type` e `data_type` são enums fechados.**
  - `field_type` aceita só os valores que o pluga-manage renderiza. Qualquer outro aparece como texto cru na tela.
  - `data_type` aceita só os valores que a API converte. `custom_decimal` e `text` em `data_type` são erro.
- **Propriedades amarradas ao tipo:**
  - `list` e `dropdown_multiple` só em `dropdown`, e `dropdown` exige `list`.
  - `sub_fields` só em `scoped_array`.
  - `sub_field` só em `list`, `list_fields` e `flat_list_fields`.
  - O `sub_field` de `list` e `list_fields` exige `noun`, `name` e `description`, e o de `flat_list_fields` exige `name`: o pluga-manage lê esses textos sem checar se existem, e o editor da automação quebra.
  - O `name` de cada coluna de `list` e `list_fields` é uma string, que o pluga-manage e a API usam como chave. Em `flat_list_fields`, a coluna é um field completo, com `key` e `name` `{pt_BR, en}`.
  - `custom_decimal` exige `data_type: decimal` e `custom_integer` exige `integer`.
  - `date_format` exige `data_type: datetime`.
  - `array` só existe como campo oculto (`visible: false`).
- **Textos dos fields** (`name`, `label`, `description`, `placeholder`) precisam ser `{pt_BR, en}`. O pluga-manage lê `texto[lang]`, então uma string simples aparece vazia.
  - Nos atributos, string simples é aceita.
  - A `description` de um atributo está depreciada: nem o pluga-manage nem a API a leem. Gera um aviso só por lista (`attributes.fields[*].description deprecated in 37 items`), e não um por atributo. O formato é livre (`{}`, um idioma só); só idiomas desconhecidos (`pt_Br`) são erro.
- **`description` é opcional** (exceto no `sub_field` de `list` e `list_fields`, acima). Sem ele, o pluga-manage só não mostra o tooltip. Se existir, segue a mesma regra `{pt_BR, en}`.
- **Atributo precisa de `name`**, porque a API descarta atributos sem nome. Para esconder um atributo, use `visible: false`.
- **`key`** não pode ter espaço, segmento vazio (`a..b`, `a.`) nem segmento numérico (`items.0.id`), porque a API não indexa arrays em caminhos com ponto.

## `app.schema.json`

O deploy (`pluga-lambda-cli/lib/mount-app-script.js`) grava o `app.json` inteiro em `apps.raw_configuration`, substituindo o anterior. `name` e `description` só são copiados para as colunas próprias quando o app é criado.

Regras de quem lê:

- **API:**
  - `app/models/app.rb`
  - `app/gateways/json_gateway.rb` (troca do código OAuth)
  - `lib/navaska/gateway.rb` (`api_base_uri` e refresh token)
  - `lib/pluga/sdk/authentication.rb`
- **pluga-manage:**
  - `lib/core/app.ts`
  - `components/IntegrationsAuthBase` (formulário de credenciais por `authentication.type`)

Decisões que valem saber:

- **`authentication.type` define o que mais é obrigatório:**
  - `oauth_2` exige `oauth_access_fields` com `client_id`, `authorize_url` e `access_token_url`.
  - `authorize_route` exige `access_fields`.
  - `basic_auth` e `pass_through_*` exigem ao menos um item em `fields`.
  - `oauth_access_fields` e `access_fields` são erro fora do tipo deles.
- **Campos de autenticação:**
  - `type` aceita `text`, `password`, `email` ou `hidden`.
  - Campo visível precisa de `label`.
  - Campo `hidden` não precisa de `default`. Em apps OAuth ele é preenchido pela resposta do token ou pelo redirect (ex.: `accounts_server` do Zoho).
- **`collection`** define em quais abas extras do seletor de apps do pluga-manage o app aparece. Os valores são `flow_control`, `ai`, `utilities` e `whatsapp`. Todo app já está na aba `tools`, que não é gravada. O campo é editado no admin. Como o deploy substitui a configuração inteira, um valor definido só pelo admin some no próximo deploy, a menos que também esteja no `app.json`. As categorias não têm esse problema, porque o deploy preserva as do banco.
- **Propriedades `deprecated`** passam na validação, mas nenhum código atual as lê. A ideia é o CLI avisar, não falhar. São elas:
  - `access_token_placement`, `mapping`, `prefix`, `basic_auth_format`: hoje é o código da integração que monta a requisição.
  - `authentication.tutorial`: o tutorial do pluga-manage vem da coluna `content`.
  - `categories`, `version`, `video`.
  - `light_theme`: só o `manage` antigo, em AngularJS, lê.
  - `poolparty_source` e `poolparty_target`: ninguém lê.
  - Nos metas, a `description` dos atributos (veja acima).
  - A mesma propriedade repetida nos itens de uma lista vira um aviso só, com `*` no lugar do índice.
  - Para o Ajv avisar, troque a keyword `deprecated` por uma que guarda o caminho:

    ```js
    ajv.removeKeyword('deprecated');
    ajv.addKeyword({
      keyword: 'deprecated',
      schemaType: 'boolean',
      validate: (on, _data, _schema, cxt) => { if (on) warnings.push(cxt.instancePath); return true; },
    });
    ```

## O que JSON Schema não cobre

O comando `pluga validate` (veja o README do CLI) cobre o resto:

- `key` repetida na mesma lista (erro). Campos que se alternam por `rules.visible` e o `array` oculto que acompanha um `scoped_array` são permitidos.
- `helper_method` apontando para uma pasta que não existe em `lib/helper_methods` (erro).
- `depends_on` e `controller` apontando para keys que não existem (erro).
- `var` de `rules` que não é uma key da meta (aviso). O JsonLogic também pode ler valores que não são campos.
- O que cada lista suporta. As duas usam o mesmo schema de field, mas o pluga-manage e a API não tratam `configuration_fields` e `action_fields` igual:
  - Em `configuration_fields`, só `string`, `textarea`, `dropdown`, `custom_webhook_textarea`, `code` e `json` funcionam. Os outros tipos perdem o seletor de atributos ou o valor (erro). `textarea`, `code`, `json` e `dropdown_multiple` não aparecem como devem na configuração de agentes, MCP e automações com IA, que só mostram `string`, `custom_webhook_textarea` e `dropdown` de escolha única (aviso).
  - `controller` só funciona em action fields, e o campo controlador precisa estar na mesma seção (principal ou "Additional fields") (erro).
  - `advanced` não faz nada em configuration fields (aviso).
  - `depends_on` funciona por completo entre configuration fields. Em action fields, só dropdowns remotos o leem, e as opções não recarregam quando o campo pai muda; a IA e os agentes o ignoram (aviso).
  - A mesma key nas duas listas é erro: o runtime, a IA e os agentes escolhem valores diferentes.
  - Valores de configuration fields chegam à integração como foram salvos, sem conversão por `data_type`.
- `{placeholders}` das URLs sem um `authentication.fields[].name` correspondente (aviso). Em OAuth, o valor pode vir da resposta do token.
- Mensagens legíveis em vez das do Ajv. Por exemplo, as regras condicionais viram `"list" is required when field_type is "dropdown"`.
