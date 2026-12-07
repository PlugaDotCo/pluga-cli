function distance(a, b) {
  const row = Array.from({ length: b.length + 1 }, (_, i) => i);

  for (let i = 1; i <= a.length; i += 1) {
    let prev = row[0];
    row[0] = i;

    for (let j = 1; j <= b.length; j += 1) {
      const current = row[j];
      const cost = a[i - 1].toLowerCase() === b[j - 1].toLowerCase() ? 0 : 1;
      row[j] = Math.min(row[j] + 1, row[j - 1] + 1, prev + cost);
      prev = current;
    }
  }

  return row[b.length];
}

/** Closest candidate to a typo (`require` → `required`), or undefined. */
module.exports = function suggest(value, candidates) {
  if (typeof value !== 'string') return undefined;

  const max = Math.min(3, Math.max(1, Math.ceil(value.length / 3)));
  const ranked = candidates
    .filter((c) => typeof c === 'string')
    .map((c) => [c, distance(value, c)])
    .filter(([, d]) => d <= max)
    .sort((a, b) => a[1] - b[1]);

  return ranked[0]?.[0];
};
