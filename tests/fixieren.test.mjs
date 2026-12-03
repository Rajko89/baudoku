import { test } from 'node:test';
import assert from 'node:assert/strict';
import { emptyDoc, addLine, moveNode, deleteEdge, setCycleFixed, cycleIsFixed, findCycles, nodeById } from '../js/plan.js';
import { startInk } from '../js/draw.js';

test('eine neue Skizze startet schwarz, auch wenn zuletzt Grün gemerkt wurde', () => {
  const neu = startInk(null, { color: '#2b8a3e', width: 0.02 });
  assert.equal(neu.color, '#111111');
  assert.equal(neu.width, 0.02);
  const leer = startInk({ edges: [] }, { color: '#2b8a3e' });
  assert.equal(leer.color, '#111111');
  const gleiche = startInk({ pen: { color: '#1864ab', width: 0.01 } }, { color: '#2b8a3e' });
  assert.equal(gleiche.color, '#1864ab');
});

function quadrat() {
  let doc = emptyDoc();
  const pts = [[0.2, 0.2], [0.8, 0.2], [0.8, 0.7], [0.2, 0.7]];
  for (let i = 0; i < pts.length; i++) {
    doc = addLine(doc, { x: pts[i][0], y: pts[i][1] }, { x: pts[(i + 1) % pts.length][0], y: pts[(i + 1) % pts.length][1] }, { plain: true });
  }
  return doc;
}
test('eine fixierte Fläche lässt sich nicht verschieben oder löschen', () => {
  const offen = quadrat();
  const zyklus = findCycles(offen)[0];
  assert.ok(zyklus);
  const fest = setCycleFixed(offen, zyklus.nodes, true);
  assert.equal(cycleIsFixed(fest, zyklus.nodes), true);
  assert.ok(fest.edges.every((e) => e.fixed));
  const ecke = fest.nodes[0];
  const blieb = moveNode(fest, ecke.id, ecke.x + 0.2, ecke.y + 0.2);
  assert.equal(nodeById(blieb, ecke.id).x, ecke.x);
  assert.equal(nodeById(blieb, ecke.id).y, ecke.y);
  const weg = deleteEdge(fest, fest.edges[0].id);
  assert.equal(weg.edges.length, fest.edges.length);
  const frei = setCycleFixed(fest, zyklus.nodes, false);
  assert.equal(cycleIsFixed(frei, zyklus.nodes), false);
  assert.ok(frei.edges.every((e) => !e.fixed));
  const bewegt = moveNode(frei, ecke.id, ecke.x + 0.05, ecke.y);
  assert.ok(Math.abs(nodeById(bewegt, ecke.id).x - (ecke.x + 0.05)) < 1e-9);
});
