// SPDX-License-Identifier: GPL-3.0-or-later

/** Independent geometric oracle: the rendered cards/rows, not app internals. */
export function renderedIntersections(rows, start, end) {
  const left = Math.min(start.x, end.x);
  const right = Math.max(start.x, end.x);
  const top = Math.min(start.y, end.y);
  const bottom = Math.max(start.y, end.y);
  return rows.filter(({ rect }) =>
    left < rect.right && right > rect.left && top < rect.bottom && bottom > rect.top,
  ).map(row => row.path).sort();
}

export function selectionAfter(base, intersected, modifier) {
  if (modifier === 'Shift') return [...new Set([...base, ...intersected])].sort();
  if (modifier === 'Control') {
    const next = new Set(base);
    for (const item of intersected) {
      if (next.has(item)) next.delete(item);
      else next.add(item);
    }
    return [...next].sort();
  }
  return [...intersected].sort();
}
