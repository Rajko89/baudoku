import { test } from 'node:test';
import assert from 'node:assert/strict';
import { emptyDoc, addLine, setMeasure, splitEdgeAt, splitEdgeAtMany, parseSplitInput, nodeById } from '../js/plan.js';

function edge(doc, label) { return doc.edges.find((e) => e.label === label); }

test('mehrere Punkte teilen die Summe und bleiben normale Linien', () => {
  let d = addLine(emptyDoc(), { x: 0, y: 0 }, { x: 1, y: 0 });
  d = setMeasure(d, d.edges[0].id, 8, 'm');
  const id = d.edges[0].id;
  d = splitEdgeAtMany(d, id, [2.5 / 8, (2.5 + 3.1) / 8]);
  const parts = ['a1', 'a2', 'a3'].map((label) => edge(d, label));
  assert.ok(parts.every(Boolean));
  const sum = parts.reduce((s, e) => s + e.measure.value, 0);
  assert.ok(Math.abs(sum - 8) < 0.02, sum);
  assert.ok(Math.abs(parts[0].measure.value - 2.5) < 0.02);
  assert.ok(Math.abs(parts[1].measure.value - 3.1) < 0.02);
  const mid = nodeById(d, parts[0].b);
  assert.ok(Math.abs(mid.x - 2.5 / 8) < 0.02);
});

test('Mitte bleibt der bisherige Schnitt', () => {
  let d = addLine(emptyDoc(), { x: 0, y: 0.2 }, { x: 1, y: 0.2 });
  d = setMeasure(d, d.edges[0].id, 8, 'm');
  d = splitEdgeAt(d, d.edges[0].id, 0.5);
  assert.equal(edge(d, 'a1').measure.value, 4);
  assert.equal(edge(d, 'a2').measure.value, 4);
});

test('Maßeingabe, Prozent, Verhältnis und gleiche Teile', () => {
  const meter = parseSplitInput('2,50 + 3,10 + Rest', { meters: 8 });
  assert.ok(Math.abs(meter.ts[0] - 2.5 / 8) < 1e-6);
  assert.ok(Math.abs(meter.ts[1] - 5.6 / 8) < 1e-6);
  const fromEnd = parseSplitInput('2,50', { meters: 8, fromEnd: true });
  assert.ok(Math.abs(fromEnd.ts[0] - (1 - 2.5 / 8)) < 1e-6);
  const percent = parseSplitInput('30% + 20%', { meters: null });
  assert.deepEqual(percent.ts.map((n) => Math.round(n * 100)), [30, 50]);
  const ratio = parseSplitInput('1:2:1');
  assert.deepEqual(ratio.ts, [0.25, 0.75]);
  const equal = parseSplitInput('3', { mode: 'equal' });
  assert.deepEqual(equal.ts, [1 / 3, 2 / 3]);
  assert.match(parseSplitInput('2,50 + 3,10', { meters: null }).error, /Ohne Maß/);
  assert.match(parseSplitInput('9', { meters: 8 }).error, /länger/);
});
