// SPDX-License-Identifier: GPL-3.0-or-later
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { renderedIntersections, selectionAfter } from './personal-v25-box-geometry.js';

const rows = [
  { path: 'a', rect: { left: 10, right: 80, top: 10, bottom: 30 } },
  { path: 'b', rect: { left: 10, right: 80, top: 30, bottom: 50 } },
  { path: 'c', rect: { left: 90, right: 160, top: 10, bottom: 30 } },
];

test('oracle matches only rendered rectangle intersections, in either drag direction', () => {
  assert.deepEqual(renderedIntersections(rows, { x: 60, y: 60 }, { x: 20, y: 20 }), ['a', 'b']);
  assert.deepEqual(renderedIntersections(rows, { x: 20, y: 20 }, { x: 60, y: 60 }), ['a', 'b']);
  assert.deepEqual(renderedIntersections(rows, { x: 80, y: 10 }, { x: 90, y: 30 }), []);
});

test('append and toggle preserve the selected set outside the rectangle', () => {
  assert.deepEqual(selectionAfter(['a', 'c'], ['a', 'b'], 'Control'), ['b', 'c']);
  assert.deepEqual(selectionAfter(['a', 'c'], ['a', 'b'], 'Shift'), ['a', 'b', 'c']);
  assert.deepEqual(selectionAfter(['a'], ['b'], undefined), ['b']);
});
