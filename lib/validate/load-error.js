const path = require('path');

const relative = (file) => path.relative(process.cwd(), file) || file;

// `/abs/file.js:12` of the first stack frame in the app's own code.
function appFrame(err, root) {
  const frames = String(err.stack || '').split('\n');

  // A SyntaxError from `require` starts its stack with the broken file.
  if (err instanceof SyntaxError && /^\/.+:\d+$/.test(frames[0])) return frames[0];

  return frames
    .map((line) => line.match(/\(?(\/[^()\s]+:\d+):\d+\)?$/)?.[1])
    .find((file) => file && file.startsWith(root) && !file.includes('/node_modules/'));
}

// Errors from another realm (vm) are not `instanceof Error` but look like one.
const isError = (err) => err instanceof Error || typeof err?.message === 'string';

function show(value) {
  try {
    return JSON.stringify(value) ?? String(value);
  } catch {
    return Object.prototype.toString.call(value);
  }
}

/** One line saying why a meta could not be loaded, and where. */
module.exports = function loadErrorMessage(err, root) {
  if (!isError(err)) return `could not load the meta: it threw ${show(err)}`;

  const text = String(err.message).split('\n')[0];
  const where = err.code === 'MODULE_NOT_FOUND' && err.requireStack?.[0]
    ? `required from ${relative(err.requireStack[0])}`
    : appFrame(err, root);

  return `could not load the meta: ${text}${where ? ` (${relative(where)})` : ''}`;
};
