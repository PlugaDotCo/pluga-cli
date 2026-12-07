const path = require('path');

const { resolveTargets } = require('./targets');
const { loadMeta, withStubs } = require('./load-meta');
const loadErrorMessage = require('./load-error');
const validateSchemas = require('./validators');
const translate = require('./messages');
const runChecks = require('./checks');
const { pretty } = require('./pointer');
const report = require('./report');

// Natural order of JSON pointers, so `fields/2` comes before `fields/10`.
const byPointer = (a, b) => a.pointer.localeCompare(b.pointer, 'en', { numeric: true });

const deprecationMessage = ({ reason, count }) => `deprecated${count ? ` in ${count} items` : ''}${reason ? `: ${reason}` : ''}`;

const relative = (file) => path.relative(process.cwd(), file) || '.';

function validateSubject(subject) {
  const base = { kind: subject.kind, name: subject.name || 'app' };

  let loaded;
  try {
    loaded = loadMeta(subject);
  } catch (err) {
    return {
      ...base,
      label: relative(subject.dir),
      errors: [{ pointer: '', path: '', message: loadErrorMessage(err, subject.root) }],
      warnings: [],
    };
  }

  const { meta, file } = loaded;
  const withPath = ({ pointer, message }) => ({ pointer, path: pretty(meta, pointer), message });
  const schema = validateSchemas(subject.kind, meta);
  const checks = runChecks(subject, meta);

  return {
    ...base,
    label: relative(subject.kind === 'app' ? file : subject.dir),
    errors: [...translate(schema.errors), ...checks.errors].sort(byPointer).map(withPath),
    warnings: [
      ...schema.deprecations.map((d) => ({
        pointer: d.instancePath,
        message: deprecationMessage(d),
      })),
      ...checks.warnings,
    ].sort(byPointer).map(withPath),
  };
}

// Loading a meta runs the app's code. What it prints, now or later (timers,
// promises), goes to stderr so it cannot break the report, e.g. the JSON of
// `--format json`; only the report itself is written to stdout.
function redirectStdout() {
  const { write } = process.stdout;
  const toStderr = process.stderr.write.bind(process.stderr);
  process.stdout.write = toStderr;

  return {
    print: (fn) => {
      process.stdout.write = write;
      try {
        fn();
      } finally {
        process.stdout.write = toStderr;
      }
    },
    // Exits once the report is flushed, without waiting for timers or sockets
    // the app's code may have left open. `setImmediate` first lets Node report
    // what the app's code queued (rejections, nextTick throws) to the handlers.
    exit: (code) => write.call(process.stdout, '', () => setImmediate(() => process.exit(code))),
  };
}

module.exports = (targets, options) => {
  let subjects;
  try {
    subjects = resolveTargets(targets, options.dir);
  } catch (err) {
    if (options.format === 'json') console.log(JSON.stringify({ error: err.message }, null, 2));
    else console.error(err.message);
    process.exit(2);
  }

  const stdout = redirectStdout();

  const { result: results, stubbed } = withStubs(() => subjects.map(validateSubject));
  const outcome = report.outcome(results, stubbed, options.strict);

  stdout.print(() => report[options.format](outcome));

  // What the app's code queued while loading (promises, nextTick, timers) only
  // runs from here on. It does not change the result; it is only noted. These
  // handlers are set this late so a bug in the command itself still crashes.
  process.on('unhandledRejection', (reason) => {
    console.error(`⚠ app code left a rejected promise while loading: ${reason?.message ?? reason}`);
  });
  process.on('uncaughtException', (err) => {
    console.error(`⚠ app code threw after loading: ${err?.message ?? err}`);
  });

  stdout.exit(outcome.ok ? 0 : 1);
};
