const enabled = process.stdout.isTTY && !process.env.NO_COLOR;

const paint = (code) => (text) => (enabled ? `\x1b[${code}m${text}\x1b[0m` : text);

module.exports = {
  red: paint(31),
  yellow: paint(33),
  green: paint(32),
  dim: paint(2),
  bold: paint(1),
};
