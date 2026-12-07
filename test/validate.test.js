const assert = require('assert');
const path = require('path');
const { spawnSync } = require('child_process');

const BIN = path.join(__dirname, '..', 'bin', 'pluga.js');
const FIXTURES = path.join(__dirname, 'fixtures');

function validate(app, ...args) {
  const { status, stdout, stderr } = spawnSync('node', [BIN, 'validate', ...args], {
    cwd: path.join(FIXTURES, app),
    encoding: 'utf8',
  });
  const json = args.includes('json') ? JSON.parse(stdout) : null;

  return {
    status, stdout, stderr, json,
  };
}

const json = (app, ...args) => validate(app, ...args, '--format', 'json');

const subjectResult = (result, name) => result.json.results.find((r) => r.name === name);

const messages = (result, name) => subjectResult(result, name)
  .errors.map((e) => `${e.path} ${e.message}`);

describe('pluga validate', () => {
  describe('a valid app', () => {
    // create_thing/meta.json starts with a UTF-8 BOM, which the deploy accepts,
    // and new_thing loads a package that probes an optional one it lacks.
    it('passes, warning about deprecated properties', () => {
      const { status, json: out } = json('good_app');

      assert.strictEqual(status, 0);
      assert.deepStrictEqual(out.stubbed, []);
      assert.deepStrictEqual(out.checked, { app: 1, action: 1, trigger: 1 });
      assert.strictEqual(out.errors, 0);
      assert.deepStrictEqual(out.results[0].warnings, [{
        pointer: '/authentication/fields/1/mapping',
        path: 'authentication.fields[1](api_key).mapping',
        message: 'deprecated: Not read: the integration code builds the request.',
      }]);
    });

    it('fails on warnings with --strict, and says so', () => {
      const { status, json: out } = json('good_app', '--strict');
      assert.strictEqual(status, 1);
      assert.strictEqual(out.ok, false);
      assert.strictEqual(out.failed, 1);

      const { stdout } = validate('good_app', '--strict');
      assert.match(stdout, /✖ 1 of 1 app, 1 action, 1 trigger: 0 errors, 1 warning \(--strict/);
    });

    it('prints a summary as text', () => {
      const { stdout } = validate('good_app');
      assert.match(stdout, /1 app, 1 action, 1 trigger: 0 errors, 1 warning/);
    });
  });

  describe('an app with problems', () => {
    const result = json('bad_app');

    it('exits with 1', () => {
      assert.strictEqual(result.status, 1);
    });

    it('explains app.json problems', () => {
      assert.deepStrictEqual(messages(result, 'app'), [
        ' unknown property "sigup_url" (did you mean "signup_url"?)',
        'api_base_uri invalid property name "Sandbox" (expected ^[a-z][a-z0-9_]*$)',
        'authentication "oauth_access_fields" is required when type is "oauth_2"',
        'color invalid format "112233": Brand color in hex (`#RRGGBB`), used behind the app icon.',
        'description must be {pt_BR, en}, got string',
      ]);
    });

    it('explains field problems, in field order', () => {
      assert.deepStrictEqual(messages(result, 'broken'), [
        'action_fields.fields[0](kind) "list" is required when field_type is "dropdown"',
        'action_fields.fields[1](title) unknown property "require" (did you mean "required"?)',
        'action_fields.fields[1](title).name must be {pt_BR, en}, got string',
        'action_fields.fields[2](price).data_type invalid value "custom_decimal"; expected one of: string, integer, decimal, number, boolean, datetime, array',
        'action_fields.fields[3](price) duplicate key "price" (also at index 2)',
        'action_fields.fields[4](owner) "list" is only allowed when field_type is "dropdown"',
        'action_fields.fields[4](owner).depends_on[0] depends on "account", which is not a field of this meta',
        'action_fields.fields[5](tag).list.helper_method helper method "list_tags" not found in lib/helper_methods',
      ]);
    });

    it('warns about rules reading unknown fields', () => {
      assert.deepStrictEqual(subjectResult(result, 'broken').warnings, [{
        pointer: '/action_fields/fields/4/rules/required',
        path: 'action_fields.fields[4](owner).rules.required',
        message: 'reads "mode", which is not a field of this meta',
      }]);
    });

    it('stubs packages that are not installed and says so', () => {
      assert.deepStrictEqual(result.json.stubbed, [
        'missing-date-lib', 'missing-sdk', 'package-that-is-not-installed',
      ]);
      assert.match(validate('bad_app').stdout, /Not installed: missing-date-lib, missing-sdk, package-that-is-not-installed/);
    });

    it('fails with --strict when a package had to be stubbed', () => {
      const loose = json('bad_app', 'lib/triggers/stubbed');
      const strict = json('bad_app', 'lib/triggers/stubbed', '--strict');

      assert.strictEqual(loose.status, 0);
      assert.strictEqual(loose.json.errors + loose.json.warnings, 0);
      assert.strictEqual(strict.status, 1);
      assert.strictEqual(strict.json.ok, false);
      assert.match(validate('bad_app', 'lib/triggers/stubbed', '--strict').stdout, /✖ 1 trigger: 0 errors, 0 warnings \(--strict/);
    });

    it('checks what the deploy reads at the root of a meta', () => {
      assert.deepStrictEqual(messages(result, 'no_action_fields'), [
        ' missing required property "action_fields"',
      ]);
      assert.deepStrictEqual(messages(result, 'empty_values'), [
        'idempotent[0] must be a non-empty string or an object: "field" must not be empty',
        'name must be a non-empty string or {pt_BR, en}: "pt_BR" must not be empty',
      ]);
      assert.deepStrictEqual(messages(result, 'no_trigger_fields'), [
        ' missing required property "trigger_fields"',
      ]);
      assert.deepStrictEqual(messages(result, 'bad_idempotent'), [
        'idempotent must be array, got string',
        'trigger_type invalid value "hook"; expected one of: polling, extra_polling, webhook, custom_webhook, rest_hook, scheduled',
      ]);
    });

    it('reports values of the wrong type once, without crashing', () => {
      assert.deepStrictEqual(messages(result, 'odd_types'), [
        'action_fields.fields[0](a).list must be object, got string',
        'action_fields.fields[1](b).list must be object, got null',
        'action_fields.fields[2](c).list missing required property "type"',
        'action_fields.fields[3](d) "data_type" is required when field_type is "custom_decimal"',
        'action_fields.fields[4](rows).sub_field.fields[0](owner).list.helper_method helper method "no_such_helper" not found in lib/helper_methods',
        'action_fields.fields[4](rows).sub_field.fields[1](owner) duplicate key "owner" (also at index 0)',
        'action_fields.fields[6](total).depends_on[0] depends on "price", which is nested in another field (top-level fields only see top-level fields)',
      ]);
      assert.deepStrictEqual(subjectResult(result, 'odd_types').warnings, []);
    });

    it('scopes references by list and accepts numeric custom columns', () => {
      assert.deepStrictEqual(messages(result, 'scopes'), [
        'action_fields.fields[2](rows).sub_field.fields[2](Sem key) "key" is required when field_type is "flat_list_fields"',
        'configuration_fields[0](stage).depends_on[0] depends on "account", which a configuration field cannot see (it only sees top-level configuration fields)',
      ]);
      assert.deepStrictEqual(subjectResult(result, 'scopes').warnings, [{
        pointer: '/configuration_fields/0/rules/visible',
        path: 'configuration_fields[0](stage).rules.visible',
        message: 'reads "account", which a configuration field cannot see (it only sees top-level configuration fields)',
      }]);
    });

    it('requires the sub_field texts pluga-manage reads, the column name shape of each list, and warns once about attribute descriptions', () => {
      assert.deepStrictEqual(messages(result, 'sub_field_texts'), [
        'action_fields.fields[0](items).sub_field "name" is required when field_type is "flat_list_fields"',
        'action_fields.fields[0](items).sub_field.fields[0](sku).name missing required property "en"',
        'action_fields.fields[0](items).sub_field.fields[1](qty).name.pt_BR must not be empty',
        'action_fields.fields[0](items).sub_field.fields[2](price).name unknown property "es" (did you mean "en"?)',
        'action_fields.fields[1](headers).sub_field "noun" is required when field_type is one of "list", "list_fields"',
        'action_fields.fields[1](headers).sub_field "name" is required when field_type is one of "list", "list_fields"',
        'action_fields.fields[1](headers).sub_field "description" is required when field_type is one of "list", "list_fields"',
        'action_fields.fields[1](headers).sub_field.fields[1](Valor).name must be string, got object when field_type is one of "list", "list_fields"',
        // An attribute description may be `{}`, but not a typo.
        'attributes.fields[0](id).description must be a string or {pt_BR, en}: unknown "pt_Br" (did you mean "pt_BR"?)',
      ]);
      // Nothing reads it: one warning for the whole list, one per nested list.
      const reason = 'Not read: neither pluga-manage nor pluga-api shows it.';
      assert.deepStrictEqual(subjectResult(result, 'sub_field_texts').warnings, [{
        pointer: '/attributes/fields/*/description',
        path: 'attributes.fields[*].description',
        message: `deprecated in 3 items: ${reason}`,
      }, {
        pointer: '/attributes/fields/2/sub_attributes/0/description',
        path: 'attributes.fields[2](lines).sub_attributes[0](sku).description',
        message: `deprecated: ${reason}`,
      }]);
    });

    it('checks each field list against what it supports', () => {
      assert.deepStrictEqual(messages(result, 'list_rules'), [
        'action_fields.fields[0](account).key "account" is also a configuration field: the runtime, the AI builder and agents disagree on which value wins',
        'action_fields.fields[5](origin).controller controller "origin_type" is in "Additional fields" (advanced), this field is in the main section; the editor only finds it in the same section',
        'action_fields.fields[7](stage).controller controller "region" is a configuration field; it must be an action field',
        'configuration_fields[1](amount).field_type "custom" does not work in a configuration field (use string, textarea, dropdown, custom_webhook_textarea, code, json)',
        'configuration_fields[4](mode).controller only works in action fields: the configuration form ignores it',
      ]);
      // `section` also depends on `account`, a configuration field, and `board`
      // only on `region`: those work, so they are not named.
      assert.deepStrictEqual(subjectResult(result, 'list_rules').warnings.map((w) => `${w.path} ${w.message}`), [
        'action_fields.fields[2](section).depends_on on action fields ("project") only partly works: the options load once and do not reload when the parent changes, and the AI builder and agents ignore it. Move both to configuration_fields',
        'action_fields.fields[3](note).depends_on on action fields ("project") has no effect: in action fields only remote dropdowns read it',
        'configuration_fields[2](notes).field_type "textarea" is not shown when setting up agents, MCP tools or AI automations (those forms show only string, custom_webhook_textarea, dropdown)',
        'configuration_fields[3](tags).dropdown_multiple is a single choice when setting up agents, MCP tools or AI automations',
        'configuration_fields[5](region).advanced has no effect in a configuration field: there is no "Additional fields" section, and its rules.required is not enforced',
      ]);
    });

    it('keeps stubs independent when app code freezes one', () => {
      assert.deepStrictEqual(messages(result, 'freezes_stub'), []);
      assert.deepStrictEqual(messages(result, 'reads_stub_name'), []);
    });

    it('says why and where a meta could not be loaded', () => {
      assert.deepStrictEqual(messages(result, 'syntax'), [
        " could not load the meta: Unexpected identifier 'b' (lib/shared/broken.js:1)",
      ]);
      assert.deepStrictEqual(messages(result, 'throws'), [' could not load the meta: it threw "boom"']);
      assert.deepStrictEqual(messages(result, 'circular_throw'), [
        ' could not load the meta: it threw [object Object]',
      ]);
      assert.deepStrictEqual(messages(result, 'function_meta'), [
        ' could not load the meta: `meta` must be an object, got function',
      ]);
      // An installed package missing its own dependency is not stubbed.
      assert.deepStrictEqual(messages(result, 'missing_peer'), [
        " could not load the meta: Cannot find module 'missing-peer' (required from node_modules/needs-peer/index.js)",
      ]);
      // Nor is a file missing from an installed package.
      assert.deepStrictEqual(messages(result, 'deep_typo'), [
        " could not load the meta: Cannot find module 'needs-peer/nope' (required from lib/actions/deep_typo/index.js)",
      ]);
    });

    it('ignores what app code leaves running, and exits', () => {
      const started = Date.now();
      const { status, stdout, stderr } = validate('bad_app', 'lib/actions/late_output', '--format', 'json');

      assert.strictEqual(status, 0);
      assert.strictEqual(JSON.parse(stdout).ok, true);
      assert.ok(Date.now() - started < 5000);
      assert.match(stderr, /app code threw after loading: socket closed/);
      assert.match(stderr, /app code left a rejected promise while loading: token fetch failed/);
    });

    it('keeps what the app prints out of the report', () => {
      const { stdout, stderr } = validate('bad_app', 'lib/triggers/noisy', '--format', 'json');
      assert.doesNotThrow(() => JSON.parse(stdout));
      assert.match(stderr, /loading noisy\nmore noise/);
    });
  });

  describe('targets', () => {
    const checked = (...args) => json('good_app', ...args).json.checked;

    it('takes paths', () => {
      assert.deepStrictEqual(checked('lib/actions/create_thing'), { app: 0, action: 1, trigger: 0 });
      assert.deepStrictEqual(checked('lib/actions/create_thing/meta.json'), { app: 0, action: 1, trigger: 0 });
      assert.deepStrictEqual(checked('lib/app.json', 'lib/triggers'), { app: 1, action: 0, trigger: 1 });
      assert.deepStrictEqual(checked('.'), { app: 1, action: 1, trigger: 1 });
    });

    it('takes quoted globs', () => {
      assert.deepStrictEqual(checked('lib/*/*_thing'), { app: 0, action: 1, trigger: 1 });
    });

    it('takes a kind, with or without names', () => {
      assert.deepStrictEqual(checked('app'), { app: 1, action: 0, trigger: 0 });
      assert.deepStrictEqual(checked('trigger'), { app: 0, action: 0, trigger: 1 });
      assert.deepStrictEqual(checked('action', 'create_thing'), { app: 0, action: 1, trigger: 0 });
      assert.deepStrictEqual(checked('action', 'create_*'), { app: 0, action: 1, trigger: 0 });
      assert.deepStrictEqual(checked('action', 'lib/actions/create_thing'), { app: 0, action: 1, trigger: 0 });
    });

    it('validates other apps by path, or with --dir', () => {
      assert.deepStrictEqual(checked('../bad_app/lib/actions/broken'), { app: 0, action: 1, trigger: 0 });
      assert.deepStrictEqual(checked('--dir', '../bad_app').trigger, 6);
    });

    it('exits with 2 on targets that do not exist', () => {
      const cases = [
        [['lib/actions/nope'], /no such file or directory/],
        [['action', 'nope'], /no such action/],
        [['trigger', 'lib/actions/create_thing'], /not a trigger/],
        [['app', 'extra'], /`app` takes no arguments/],
        [['--dir', '/'], /not inside a Pluga app/],
        [['--dir', 'lib/actions/typo_dir'], /no such file or directory/],
        [['action', ''], /"": not an action name/],
        [['--format', 'xml'], /invalid/],
      ];

      cases.forEach(([args, error]) => {
        const { status, stderr } = validate('good_app', ...args);
        assert.strictEqual(status, 2, args.join(' '));
        assert.match(stderr, error);
      });
    });

    it('prints target errors as JSON with --format json', () => {
      const { status, json: out } = json('good_app', 'lib/actions/nope');
      assert.strictEqual(status, 2);
      assert.match(out.error, /no such file or directory/);
    });
  });
});
