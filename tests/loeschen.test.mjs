import { test } from 'node:test';
import assert from 'node:assert/strict';
import { emptyDoc, addLine, deleteEdge, deleteConnected, connectedEdgeIds, splitEdgeAt } from '../js/plan.js';

function ring(doc, pts, opts) {
  let d = doc;
  for (let i = 0; i < pts.length; i++) d = addLine(d, pts[i], pts[(i + 1) % pts.length], opts);
  return d;
}

test('eine Kante eines Umrisses lässt sich löschen, die Nachbarn bleiben', () => {
  const before = ring(emptyDoc(), [{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 1, y: 1 }, { x: 0, y: 1 }], { plain: true, quiet: true });
  assert.equal(before.edges.length, 4);
  const id = before.edges[0].id;
  const after = deleteEdge(before, id);
  assert.equal(before.edges.length, 4);
  assert.equal(after.edges.length, 3);
  assert.equal(after.edges.some((e) => e.id === id), false);
  assert.equal(after.nodes.length, 4);
});

test('ein separates Gebäudeteil lässt sich als Ganzes löschen', () => {
  let d = ring(emptyDoc(), [{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 1, y: 1 }, { x: 0, y: 1 }], { plain: true, quiet: true });
  d = ring(d, [{ x: 3, y: 0 }, { x: 4, y: 0 }, { x: 4, y: 1 }, { x: 3, y: 1 }], { plain: true, quiet: true });
  assert.equal(d.edges.length, 8);
  const left = d.edges[0].id;
  assert.equal(connectedEdgeIds(d, left).length, 4);
  const next = deleteConnected(d, left);
  assert.equal(next.edges.length, 4);
  assert.equal(next.edges.some((e) => e.id === left), false);
  assert.equal(deleteConnected(next, next.edges[0].id), next);
});

test('geteilte und frei gezeichnete Abschnitte lassen sich einzeln löschen', () => {
  let d = addLine(emptyDoc(), { x: 0, y: 0 }, { x: 1, y: 0 });
  d = splitEdgeAt(d, d.edges[0].id, 0.5);
  assert.equal(d.edges.length, 2);
  const kept = d.edges[1].id;
  d = deleteEdge(d, d.edges[0].id);
  assert.equal(d.edges.length, 1);
  assert.equal(d.edges[0].id, kept);
  d = addLine(d, { x: 0.2, y: 0.2 }, { x: 0.8, y: 0.5 }, { free: true });
  assert.equal(d.edges.length, 2);
  d = deleteEdge(d, d.edges.find((e) => e.free).id);
  assert.equal(d.edges.length, 1);
  assert.equal(!!d.edges[0].free, false);
});
