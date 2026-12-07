const fs = require('fs');
const path = require('path');
const glob = require('glob');

const KINDS = {
  app: 'app',
  action: 'action',
  actions: 'action',
  trigger: 'trigger',
  triggers: 'trigger',
};

const FOLDERS = { action: 'actions', trigger: 'triggers' };

const isAppRoot = (dir) => fs.existsSync(path.join(dir, 'lib', 'app.json'))
  || fs.existsSync(path.join(dir, 'lib', 'index.js'));

function findRoot(start) {
  let dir = path.resolve(start);

  if (fs.existsSync(dir) && fs.statSync(dir).isFile()) dir = path.dirname(dir);

  for (;;) {
    if (isAppRoot(dir)) return dir;

    const parent = path.dirname(dir);
    if (parent === dir) throw new Error(`${start}: not inside a Pluga app (no lib/app.json or lib/index.js found)`);
    dir = parent;
  }
}

const subject = (root, kind, name) => ({
  root,
  kind,
  name,
  dir: kind === 'app' ? path.join(root, 'lib') : path.join(root, 'lib', FOLDERS[kind], name),
});

function subjectsOfKind(root, kind) {
  if (kind === 'app') return [subject(root, 'app')];

  return glob.sync('*/', { cwd: path.join(root, 'lib', FOLDERS[kind]) })
    .map((dir) => dir.replace(/\/$/, ''))
    .sort()
    .map((name) => subject(root, kind, name));
}

const allSubjects = (root) => [
  ...subjectsOfKind(root, 'app'),
  ...subjectsOfKind(root, 'action'),
  ...subjectsOfKind(root, 'trigger'),
];

function subjectsOfPath(target) {
  const absolute = path.resolve(target);
  if (!fs.existsSync(absolute)) throw new Error(`${target}: no such file or directory`);

  const root = findRoot(absolute);
  const [lib, folder, name] = path.relative(root, absolute).split(path.sep).filter(Boolean);

  if (!lib) return allSubjects(root);
  if (lib !== 'lib') throw new Error(`${target}: not an app, action or trigger`);
  if (!folder) return allSubjects(root);
  if (folder === 'app.json' || folder === 'index.js') return subjectsOfKind(root, 'app');

  const kind = Object.keys(FOLDERS).find((k) => FOLDERS[k] === folder);
  if (!kind) throw new Error(`${target}: not an app, action or trigger`);

  return name ? [subject(root, kind, name)] : subjectsOfKind(root, kind);
}

const hasMagic = (str) => /[*?[\]{}]/.test(str);

function expand(target) {
  if (!hasMagic(target)) return [target];

  const matches = glob.sync(target);
  if (!matches.length) throw new Error(`${target}: no match`);

  return matches.sort();
}

// A bare name (or glob of names) of the given kind, e.g. `create_deal` or `create_*`.
function subjectsOfName(root, kind, name) {
  if (!name || name === '.' || name === '..') throw new Error(`${JSON.stringify(name)}: not a${kind === 'action' ? 'n' : ''} ${kind} name`);

  const folder = path.join(root, 'lib', FOLDERS[kind]);
  const names = hasMagic(name)
    ? glob.sync(`${name}/`, { cwd: folder }).map((n) => n.replace(/\/$/, '')).sort()
    : [name];

  if (!names.length) throw new Error(`${name}: no ${kind} matches`);

  return names.map((n) => {
    if (!fs.existsSync(path.join(folder, n))) throw new Error(`${n}: no such ${kind} in ${path.relative(process.cwd(), folder) || '.'}`);
    return subject(root, kind, n);
  });
}

const looksLikePath = (arg) => arg.includes('/') || arg.startsWith('.');

/**
 * Turns the command arguments into the list of subjects to validate.
 *
 *   []                               app, actions and triggers of the app in `dir`
 *   ['app']                          the app
 *   ['action']                       every action
 *   ['action', 'create_deal', ...]   actions by name, glob or path
 *   ['lib/actions/create_deal', ...] anything by path or glob
 */
function resolveTargets(args, dir = process.cwd()) {
  if (!fs.existsSync(dir)) throw new Error(`${dir}: no such file or directory`);

  const [first, ...rest] = args;
  const kind = KINDS[first];
  let subjects;

  if (!args.length) {
    subjects = allSubjects(findRoot(dir));
  } else if (kind && (kind === 'app' || !rest.length)) {
    if (kind === 'app' && rest.length) throw new Error('`app` takes no arguments');
    subjects = subjectsOfKind(findRoot(dir), kind);
  } else if (kind) {
    subjects = rest.flatMap((arg) => {
      if (!looksLikePath(arg)) return subjectsOfName(findRoot(dir), kind, arg);

      const found = expand(arg).flatMap(subjectsOfPath);
      const other = found.find((s) => s.kind !== kind);
      if (other) throw new Error(`${arg}: not a${kind === 'action' ? 'n' : ''} ${kind}`);

      return found;
    });
  } else {
    subjects = args.flatMap(expand).flatMap(subjectsOfPath);
  }

  const seen = new Set();
  return subjects.filter((s) => {
    const id = `${s.kind}:${s.dir}`;
    if (seen.has(id)) return false;
    seen.add(id);
    return true;
  });
}

module.exports = { resolveTargets, findRoot };
