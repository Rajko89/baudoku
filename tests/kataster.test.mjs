import { test } from 'node:test';
import assert from 'node:assert/strict';
import { lagePasst, parseFeatures, grundrissDokument, meldung, parseFlugdatum, bboxOf, istQuellenhinweis } from '../js/kataster.js';
import { suggestMeters } from '../js/plan.js';

test('Hausnummer in einer Reihe und nicht die Nachbarstraße', () => {
  assert.equal(lagePasst('Gerstenkamp 8, 10, 12, 14', 'Gerstenkamp', '14'), true);
  assert.equal(lagePasst('Gerstenkamp 8, 10, 12, 14', 'Gerstenkamp', '14a'), false);
  assert.equal(lagePasst('Gerstenkamp 14 a', 'Gerstenkamp', '14'), false);
  assert.equal(lagePasst('Gerstenkamp 14 a', 'gerstenkamp', '14 A'), true);
  assert.equal(lagePasst('Gerstenkamp 1; Stralsunder Straße 10, 12, 14, 16', 'Gerstenkamp', '14'), false);
  assert.equal(lagePasst('Gerstenkamp 140', 'Gerstenkamp', '14'), false);
});

test('Quadrat bekommt echte Meter und einen Maßstab', () => {
  const ring = [[0, 0], [10, 0], [10, 10], [0, 10]];
  const gemessen = grundrissDokument({ main: ring, measured: true, adresse: 'Testweg 1' });
  const blank = grundrissDokument({ main: ring, measured: false, adresse: 'Testweg 1' });
  assert.equal(gemessen.edges.length, 4);
  assert.equal(blank.edges.length, 4);
  assert.deepEqual(gemessen.edges.map((e) => e.measure.value).sort(), [10, 10, 10, 10]);
  assert.ok(blank.edges.every((e) => !e.measure));
  assert.equal(blank.dims, undefined);
  assert.equal(gemessen.dims, undefined);
  assert.equal(gemessen.skipFaces, true);
  assert.ok(gemessen.edges.every((e) => e.quiet));
  const e = gemessen.edges[0];
  const a = gemessen.nodes.find((n) => n.id === e.a);
  const b = gemessen.nodes.find((n) => n.id === e.b);
  const vorschlag = suggestMeters(gemessen, a.x, a.y, b.x, b.y);
  assert.ok(Math.abs(vorschlag - 10) < 0.05, vorschlag);
  assert.match(gemessen.texts.map((t) => t.text).join(' '), /N/);
  assert.match(gemessen.texts.map((t) => t.text).join(' '), /Testweg 1/);
  assert.equal(gemessen.texts.some((t) => istQuellenhinweis(t.text)), false);
  assert.equal(meldung('ausserhalb').includes('Nordrhein-Westfalen'), true);
  assert.equal(parseFlugdatum("Bildflugdatum = '29.04.2026'"), Date.UTC(2026, 3, 29, 10, 0, 0));
  const box = bboxOf([ring]);
  assert.equal(box.w, 10);
});

test('GML-Gebäude behält den Umriss', () => {
  const xml = `<wfs:member><GebaeudeBauwerk><oid>X</oid><gmdschl>05711000</gmdschl><funktion>Wohngebäude</funktion><lagebeztxt>Gerstenkamp 8, 10, 12, 14</lagebeztxt><geometrie><gml:Polygon><gml:exterior><gml:LinearRing><gml:posList>0 0 12.5 0 12.5 4 10 4 10 1 8 1 8 0 0 0</gml:posList></gml:LinearRing></gml:exterior></gml:Polygon></geometrie></GebaeudeBauwerk></wfs:member>`;
  const [f] = parseFeatures(xml);
  assert.equal(f.lage, 'Gerstenkamp 8, 10, 12, 14');
  assert.equal(f.rings[0].ring.length, 7);
  assert.equal(lagePasst(f.lage, 'Gerstenkamp', '14'), true);
});
