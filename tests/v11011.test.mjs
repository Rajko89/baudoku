import test from 'node:test';
import assert from 'node:assert/strict';
import { katasterPlan, katasterSkizzen } from '../js/kataster.js';

const ring = [[0, 0], [12, 0], [12, 8], [0, 8]];
const flur = [[-2, -2], [20, -2], [20, 14], [-2, 14]];

test('nur der Gebäudeumriss ergibt eine Skizze', () => {
  const plan = katasterPlan({});
  assert.equal(plan.doppelt, false);
  const paket = katasterSkizzen({ adresse: 'Testweg 1', main: ring });
  assert.equal(paket.sketches.length, 1);
  assert.equal(paket.sketches[0].title, 'Testweg 1 blanko');
  assert.equal(paket.sketches[0].doc.edges.length, 4);
  assert.ok(paket.sketches[0].doc.edges.every((e) => !e.measure));
});

test('Flurstück legt Variante und Blanko an', () => {
  const paket = katasterSkizzen({
    adresse: 'Testweg 1', main: ring, flur: true, measured: true,
    extras: [{ ring: flur, color: '#9aa5b1', dash: true }],
  });
  assert.equal(paket.doppelt, true);
  assert.equal(paket.meldung, '2 Skizzen erstellt (mit Flurstück + Blanko)');
  assert.equal(paket.sketches[0].title, 'Testweg 1 · mit Flurstück');
  assert.equal(paket.sketches[1].title, 'Testweg 1 · Blanko');
  assert.ok(paket.sketches[0].doc.edges.length > paket.sketches[1].doc.edges.length);
  assert.equal(paket.sketches[1].doc.edges.length, 4);
  assert.equal(paket.sketches[1].hintergrund, false);
  assert.ok(paket.sketches[1].doc.edges.every((e) => e.measure?.value > 0));
  assert.ok(paket.sketches[0].doc.edges.filter((e) => e.measure).length >= 4);
  assert.equal(paket.sketches[0].doc.katasterNaeherung, true);
  assert.equal(paket.sketches[1].doc.katasterNaeherung, true);
});

test('Luftbild und Flurstück heißen Komplett, Blanko bleibt ohne Hintergrund', () => {
  const paket = katasterSkizzen({
    adresse: 'Markt 1', main: ring, flur: true, luftbild: true, nachbarn: true,
    extras: [{ ring: flur, color: '#9aa5b1', dash: true }],
  });
  assert.equal(paket.sketches[0].title, 'Markt 1 · Komplett');
  assert.equal(paket.sketches[1].title, 'Markt 1 · Blanko');
  assert.equal(paket.sketches[0].hintergrund, true);
  assert.equal(paket.sketches[1].hintergrund, false);
  assert.ok(paket.sketches[0].doc.edges.length > paket.sketches[1].doc.edges.length);
  assert.match(paket.meldung, /Komplett \+ Blanko/);
});
