const fs = require('fs');
const path = require('path');
const Module = require('module');

const isPackage = (request) => !request.startsWith('.') && !path.isAbsolute(request);

// `date-fns/format` → `date-fns`; `@scope/pkg/x` → `@scope/pkg`.
const packageName = (request) => request.split('/').slice(0, request.startsWith('@') ? 2 : 1).join('/');

// Whether the package of `request` is installed where `parent` would look for it.
function installed(request, parent) {
  if (!parent?.filename) return false;
  // eslint-disable-next-line no-underscore-dangle
  const dirs = Module._nodeModulePaths(path.dirname(parent.filename));
  return dirs.some((dir) => fs.existsSync(path.join(dir, packageName(request))));
}

// Stands in for any value read from a missing package: callable, constructible
// and with every property, so building the meta does not crash. Each stub has
// its own target (a plain function, so `new` works): if app code freezes one,
// only that stub is affected, and it then returns the target's own locked
// properties, as a Proxy must.
function stub() {
  // eslint-disable-next-line func-names, prefer-arrow-callback
  return new Proxy(function () {}, {
    get: (target, key) => {
      if (key === Symbol.toPrimitive) return () => '';
      if (key === 'then') return undefined;

      const own = Reflect.getOwnPropertyDescriptor(target, key);
      if (own && !own.configurable) return Reflect.get(target, key);

      return stub();
    },
    apply: () => stub(),
    construct: () => stub(),
  });
}

/**
 * Runs `fn` with packages that are not installed (no `npm install` yet)
 * replaced by stubs, and returns its result with the names of those packages.
 * Metas usually only need plain data from them, but a value built by a stubbed
 * package comes out empty, so the caller should say the result may be off.
 */
function withStubs(fn) {
  const stubbed = new Set();
  // eslint-disable-next-line no-underscore-dangle
  const load = Module._load;

  // eslint-disable-next-line no-underscore-dangle
  Module._load = function loadOrStub(request, parent, ...rest) {
    try {
      return load.call(this, request, parent, ...rest);
    } catch (err) {
      // Only a package the app's own files require, and only when that package
      // itself is missing. An installed package probing an optional dependency
      // (`try { require('supports-color') } catch {}`) must see it missing, as
      // it would at run time; and an installed package missing one of its own
      // dependencies is a load error, not a stub of the installed one. So is a
      // file missing from an installed package (`date-fns/formatt`).
      const fromPackage = parent?.filename?.split(path.sep).includes('node_modules');
      const itselfMissing = err.requireStack?.[0] === parent?.filename;
      if (err.code !== 'MODULE_NOT_FOUND' || !isPackage(request) || fromPackage || !itselfMissing
        || installed(request, parent)) throw err;
      stubbed.add(request);
      return stub();
    }
  };

  try {
    return { result: fn(), stubbed: [...stubbed].sort() };
  } finally {
    // eslint-disable-next-line no-underscore-dangle
    Module._load = load;
  }
}

// What the deploy stores: the meta through JSON.stringify.
function plainData(meta) {
  if (typeof meta !== 'object' || Array.isArray(meta)) {
    throw new Error(`\`meta\` must be an object, got ${Array.isArray(meta) ? 'array' : typeof meta}`);
  }
  return JSON.parse(JSON.stringify(meta));
}

/**
 * Loads a meta the way the deploy does (pluga-lambda-cli/lib/get-subjects.js):
 * the `meta` exported by index.js, or else the JSON file next to it. The deploy
 * stores it with JSON.stringify, so that is what gets validated too.
 */
function loadMeta({ kind, dir }) {
  const jsonFile = path.join(dir, kind === 'app' ? 'app.json' : 'meta.json');
  const indexFile = path.join(dir, 'index.js');

  if (fs.existsSync(indexFile)) {
    // eslint-disable-next-line global-require, import/no-dynamic-require
    const { meta } = require(indexFile);
    if (meta) return { meta: plainData(meta), file: indexFile };
  }

  if (fs.existsSync(jsonFile)) {
    return { meta: JSON.parse(fs.readFileSync(jsonFile, 'utf8').replace(/^\uFEFF/, '')), file: jsonFile };
  }

  const expected = kind === 'app' ? 'app.json' : 'meta.json';
  throw new Error(`no meta found: index.js does not export \`meta\` and there is no ${expected}`);
}

module.exports = { loadMeta, withStubs };
