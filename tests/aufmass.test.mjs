import test from 'node:test';
import assert from 'node:assert/strict';
import { AUFMASS_FORMEN, ergaenzeAufmass, aufmassZeichnung, komma } from '../js/aufmass-blatt.js';
import { baueModell } from '../js/aufmass-3d.js';
import { evaluateFaces } from '../js/plan.js';

test('acht Aufmaß-Dachformen sind vorhanden', () => {
  assert.equal(AUFMASS_FORMEN.length, 8);
  for (const name of ['Satteldach', 'Walmdach', 'Krüppelwalmdach', 'Pultdach', 'Mansarddach', 'Winkeldach (L-Form)', 'Flachdach (Rechteck)', 'Flachdach (L-Form)']) {
    assert.ok(AUFMASS_FORMEN.some((f) => f.name === name), name);
  }
});

test('Komma bleibt deutsches Dezimalzeichen', () => {
  assert.equal(komma(12.5), '12,50');
  const stand = ergaenzeAufmass('satteldach', { trauflaenge: '12,5', breite: '8', sparren: '5,2' }, ['trauflaenge', 'breite', 'sparren']);
  assert.equal(stand.werte.trauflaenge, 12.5);
  assert.ok(stand.werte.neigung > 0);
  assert.ok(stand.werte.firsthoehe > stand.werte.traufhoehe);
});

test('Trauflänge, Breite und Sparren ergänzen Neigung, Firsthöhe und Dachfläche', () => {
  const stand = ergaenzeAufmass('satteldach', { trauflaenge: 12, breite: 8, sparren: 5, traufhoehe: 3 }, ['trauflaenge', 'breite', 'sparren', 'traufhoehe']);
  assert.ok(Math.abs(stand.werte.neigung - (Math.acos(4 / 5) * 180 / Math.PI)) < 0.15);
  assert.ok(stand.werte.firsthoehe > 3);
  assert.ok(stand.kennzahlen.dachflaeche > 90);
  assert.equal(stand.werte.first, 12);
});

test('Neigung ergänzt die Sparrenlänge, Überschreiben bleibt erhalten', () => {
  const auto = ergaenzeAufmass('satteldach', { trauflaenge: 12, breite: 8, neigung: 35, ueberstand: 0 }, ['trauflaenge', 'breite', 'neigung', 'ueberstand']);
  assert.ok(Math.abs(auto.werte.sparren - 4 / Math.cos(35 * Math.PI / 180)) < 0.03);
  const fest = ergaenzeAufmass('satteldach', { ...auto.werte, firsthoehe: 9 }, ['trauflaenge', 'breite', 'neigung', 'ueberstand', 'firsthoehe']);
  assert.equal(fest.werte.firsthoehe, 9);
});

test('fehlende Felder blockieren nicht und die Skizze bleibt vollständig bemaßt', () => {
  for (const f of AUFMASS_FORMEN) {
    const z = aufmassZeichnung(f.id, {}, []);
    assert.ok(z, f.id);
    assert.equal(z.vollstaendig, true, f.id);
    assert.ok(z.doc.edges.every((e) => e.measure && Number.isFinite(e.measure.value) && e.measure.value > 0), f.id);
    const flaechen = evaluateFaces(z.doc);
    assert.ok(flaechen.length >= 1, f.id);
    assert.ok(flaechen.every((x) => x.ok && /m²/.test(x.text) && !/Maße fehlen|Maß fehlt/.test(x.text)), f.id + ' ' + flaechen.map((x) => x.text).join('|'));
  }
});

test('Satteldach-Skizze folgt Trauflänge und Breite, Walm hat Grat, L-Form hat Kehle', () => {
  const sattel = aufmassZeichnung('satteldach', { trauflaenge: 12, breite: 8 }, ['trauflaenge', 'breite']);
  const masse = sattel.doc.edges.map((e) => e.measure.value).sort((a, b) => a - b);
  assert.deepEqual(masse, [4, 4, 4, 4, 12, 12, 12]);
  const flaechen = evaluateFaces(sattel.doc).filter((f) => f.ok);
  assert.equal(flaechen.length, 2);
  assert.ok(flaechen.every((f) => Math.abs(f.ev.area - 48) < 0.05));
  const walm = aufmassZeichnung('walmdach', { trauflaenge: 12, breite: 8, first: 4 }, ['trauflaenge', 'breite', 'first']);
  assert.ok(walm.doc.edges.some((e) => e.name === 'Grat'));
  assert.ok(walm.werte.grat > 4);
  const winkel = aufmassZeichnung('winkeldach', { trauflaenge: 12, breite: 10, schenkel: 5, steg: 5 }, ['trauflaenge', 'breite', 'schenkel', 'steg']);
  assert.ok(winkel.doc.edges.some((e) => e.name === 'Kehle'));
  assert.ok(winkel.werte.kehle > 0);
  const flach = aufmassZeichnung('flach-l', { trauflaenge: 12, breite: 10, schenkel: 5, steg: 4 }, ['trauflaenge', 'breite', 'schenkel', 'steg']);
  assert.equal(flach.doc.edges.length, 6);
  assert.ok(Math.abs(flach.kennzahlen.dachflaeche - 78) < 0.05);
});

test('3D-Modell hat Wände in Traufhöhe und ein Dach bis zur Firsthöhe', () => {
  for (const f of AUFMASS_FORMEN) {
    const m = baueModell(f.id, { trauflaenge: 12, breite: 8, traufhoehe: 3.2, neigung: 35 }, ['trauflaenge', 'breite', 'traufhoehe', 'neigung']);
    assert.ok(m.faces.length >= 5, f.id);
    assert.ok(m.faces.some((x) => x.art === 'wand'), f.id);
    assert.ok(m.faces.some((x) => x.art === 'dach'), f.id);
    assert.ok(Math.abs(m.traufZ - 3.2) < 0.01, f.id);
    assert.ok(m.box.minZ >= -0.01, f.id);
    assert.ok(m.box.maxZ >= m.traufZ - 0.01, f.id);
    if (!f.id.startsWith('flach')) assert.ok(m.firstZ > m.traufZ, f.id);
    assert.ok(m.faces.every((face) => face.pts.every((p) => Number.isFinite(p.x) && Number.isFinite(p.y) && Number.isFinite(p.z))), f.id);
  }
  const sattel = baueModell('satteldach', { trauflaenge: 12, breite: 8, traufhoehe: 3, neigung: 35, ueberstand: 0 }, ['trauflaenge', 'breite', 'traufhoehe', 'neigung', 'ueberstand']);
  assert.ok(Math.abs(sattel.firstZ - (3 + 4 * Math.tan(35 * Math.PI / 180))) < 0.05);
  const walm = baueModell('walmdach', { trauflaenge: 12, breite: 8, first: 4, traufhoehe: 3, neigung: 30 }, ['trauflaenge', 'breite', 'first', 'traufhoehe', 'neigung']);
  assert.ok(walm.kanten.some((k) => k.art === 'grat'));
  const winkel = baueModell('winkeldach', { trauflaenge: 12, breite: 10, schenkel: 5, steg: 5, traufhoehe: 3 }, ['trauflaenge', 'breite', 'schenkel', 'steg', 'traufhoehe']);
  assert.ok(winkel.kanten.some((k) => k.art === 'kehle'));
});
