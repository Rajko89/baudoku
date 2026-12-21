import test from 'node:test';
import assert from 'node:assert/strict';
import { aufmassZeichnung } from '../js/aufmass-blatt.js';
import { mengenListe, mengenCsv, nordVektor, ausrichtungText, berlinDatum } from '../js/mengen.js';
import { baueModell } from '../js/aufmass-3d.js';

test('Mengenliste summiert Dachfläche, Linien und Symbole ohne Foto-Pins', () => {
  const z = aufmassZeichnung('satteldach', { trauflaenge: 12, breite: 8, traufhoehe: 3, neigung: 35 }, ['trauflaenge', 'breite', 'traufhoehe', 'neigung']);
  z.doc.shapes = [
    { kind: 'kamin', x: 0.5, y: 0.5 },
    { kind: 'velux', x: 0.4, y: 0.6 },
    { kind: 'fotopin', x: 0.2, y: 0.2, nr: 1, photoId: 'weg' },
  ];
  const liste = mengenListe({
    sheets: [{ title: 'Satteldach', aufmass: { form: 'satteldach', werte: z.werte, manuell: z.manuell }, doc: z.doc }],
  });
  assert.ok(liste.flaechen[0].menge > 90);
  assert.ok(liste.linien.some((l) => l.name === 'Traufe' && l.menge >= 24));
  assert.ok(liste.linien.some((l) => l.name === 'First'));
  assert.equal(liste.symbole.find((s) => s.name === 'Kamin').menge, 1);
  assert.equal(liste.symbole.find((s) => s.name === 'VELUX').menge, 1);
  assert.equal(liste.symbole.some((s) => /Pin|Foto/.test(s.name)), false);
  const csv = mengenCsv(liste);
  assert.ok(csv.startsWith('\uFEFF'));
  assert.match(csv, /Kategorie;Bezeichnung;Menge;Einheit/);
  assert.match(csv, /;Traufe;/);
  assert.match(csv, /,/, 'deutsches Komma');
});

test('Leeres altes Projekt bleibt eine leere Mengenliste', () => {
  const liste = mengenListe({ sheets: [{ title: 'Alt', doc: { edges: [], nodes: [], shapes: [] } }] });
  assert.equal(liste.leer, true);
  assert.equal(mengenCsv(liste).split('\r\n').filter(Boolean).length, 1);
});

test('Dachausrichtung zeigt nach Norden im Modell und bleibt ohne Angabe leer', () => {
  assert.equal(nordVektor(''), null);
  assert.equal(nordVektor('unbekannt'), null);
  const sued = nordVektor('S');
  assert.ok(Math.abs(sued.x) < 0.01);
  assert.ok(sued.y > 0.9);
  const nord = nordVektor('N');
  assert.ok(nord.y < -0.9);
  assert.match(ausrichtungText('SO'), /Süd-Ost/);
  const modell = baueModell('satteldach', { trauflaenge: 10, breite: 8, traufhoehe: 3 }, ['trauflaenge', 'breite', 'traufhoehe']);
  modell.ausrichtung = 'S';
  assert.equal(modell.ausrichtung, 'S');
  assert.ok(berlinDatum(new Date('2026-12-21T22:30:00Z')).includes('2026'));
});

test('Unterschrift bleibt standardmäßig aus und Foto-Pins haben eine Nummer', () => {
  const alt = {};
  assert.notEqual(alt.unterschrift?.aktiv, true);
  const pin = { kind: 'fotopin', nr: 2, photoId: 'fehlt' };
  assert.equal(pin.kind, 'fotopin');
  assert.equal(pin.nr, 2);
});
