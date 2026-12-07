const {
  red, yellow, green, dim, bold,
} = require('./colors');

const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

const KINDS = ['app', 'action', 'trigger'];

/**
 * Sums up a run. A subject fails on errors, or on warnings with `--strict`.
 * With `--strict`, packages that had to be stubbed fail the run too: in CI,
 * after `npm install`, it means a dependency is missing.
 */
function outcome(results, stubbed, strict = false) {
  const count = (kind) => results.filter((r) => r.kind === kind).length;
  const failing = (r) => r.errors.length > 0 || (strict && r.warnings.length > 0);
  const failed = results.filter(failing).length;

  return {
    ok: !failed && !(strict && stubbed.length),
    strict,
    checked: Object.fromEntries(KINDS.map((kind) => [kind, count(kind)])),
    failed,
    errors: results.reduce((n, r) => n + r.errors.length, 0),
    warnings: results.reduce((n, r) => n + r.warnings.length, 0),
    stubbed,
    results,
  };
}

const line = (mark, p) => `  ${mark} ${p.path ? `${dim(p.path)} ` : ''}${p.message}`;

function text({
  ok, strict, checked, failed, errors, warnings, stubbed, results,
}) {
  if (stubbed.length) {
    console.log(yellow(`⚠ Not installed: ${stubbed.join(', ')}. Values built with them came out empty; run npm install for exact results.`));
    console.log('');
  }

  results
    .filter((r) => r.errors.length || r.warnings.length)
    .forEach((r) => {
      console.log(bold(r.label));
      r.errors.forEach((p) => console.log(line(red('✖'), p)));
      r.warnings.forEach((p) => console.log(line(yellow('⚠'), p)));
      console.log('');
    });

  const what = KINDS.filter((kind) => checked[kind])
    .map((kind) => plural(checked[kind], kind))
    .join(', ') || 'nothing';
  const counts = `${plural(errors, 'error')}, ${plural(warnings, 'warning')}`;
  const strictNote = strict && !ok ? ' (--strict fails on warnings and on packages not installed)' : '';

  if (ok) console.log(green(`✔ ${what}: ${counts}`));
  else console.log(red(`✖ ${failed ? `${failed} of ` : ''}${what}: ${counts}${strictNote}`));
}

function json({ results, ...summary }) {
  const output = {
    ...summary,
    results: results.map(({
      label, kind, name, errors, warnings,
    }) => ({
      file: label, kind, name, errors, warnings,
    })),
  };
  console.log(JSON.stringify(output, null, 2));
}

module.exports = { outcome, text, json };
