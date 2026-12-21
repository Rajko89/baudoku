import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { flachFlaeche } from '../js/dach-rechnen.js';
import { ergaenzeAufmass, aufmassZeichnung } from '../js/aufmass-blatt.js';
import { sketchProposals } from '../js/plan.js';
import { skizzenZaehler, stueck } from '../js/mengen.js';
import { baueModell } from '../js/aufmass-3d.js';

test('Flachdach 10 mal 8 m mit 0,5 m Überstand ergibt 99 Quadratmeter', () => {
  assert.equal(flachFlaeche(10, 8, 0.5), 99);
  const stand = ergaenzeAufmass('flach-rechteck', { trauflaenge: 10, breite: 8, ueberstand: 0.5, traufhoehe: 3 }, ['trauflaenge', 'breite', 'ueberstand', 'traufhoehe']);
  assert.equal(stand.werte.dachflaeche, 99);
  assert.equal(stand.kennzahlen.dachflaeche, 99);
  const z = aufmassZeichnung('flach-rechteck', stand.werte, stand.manuell);
  const summe = sketchProposals(z.doc).areas.reduce((s, a) => s + (a.value || 0), 0);
  assert.ok(Math.abs(summe - 99) < 0.2, String(summe));
  const modell = baueModell('flach-rechteck', stand.werte, stand.manuell);
  assert.equal(modell.kennzahlen.dachflaeche, 99);
});

test('geschlossene Skizzenfläche behält ihr Quadratmetermaß', () => {
  const z = aufmassZeichnung('satteldach', { trauflaenge: 12, breite: 8, traufhoehe: 3, neigung: 35 }, ['trauflaenge', 'breite', 'traufhoehe', 'neigung']);
  const vorschlag = sketchProposals(z.doc);
  assert.ok(vorschlag.areas.length >= 2);
  assert.ok(vorschlag.areas.every((a) => a.value > 0 && a.take));
  const summe = vorschlag.areas.reduce((s, a) => s + a.value, 0);
  assert.ok(Math.abs(summe - z.kennzahlen.dachflaeche) < 0.2);
});

test('Export zählt Flächenskizzen und freie Skizzen getrennt', () => {
  const sheets = [
    { title: 'Satteldach', aufmass: { form: 'satteldach' } },
    { title: 'Flächenskizze', aufmassPos: true },
    { title: 'Freie Skizze 1' },
  ];
  const z = skizzenZaehler(sheets, [{ title: 'alte Fläche' }]);
  assert.equal(z.flaeche, 2);
  assert.equal(z.frei, 1);
});

test('Singular und Formelhinweis', () => {
  assert.equal(stueck(1, 'Linie', 'Linien'), '1 Linie');
  assert.equal(stueck(4, 'Linie', 'Linien'), '4 Linien');
  const quelle = readFileSync(new URL('../js/app.js', import.meta.url), 'utf8');
  assert.match(quelle, /2\*4,5\+1,2/);
  assert.doesNotMatch(quelle, /2\*4 ,/);
});

test('Pultdach startet mit eigener Kamerarichtung und der Zoom bleibt im Rahmen', () => {
  const modell = baueModell('pultdach', { trauflaenge: 10, breite: 7, traufhoehe: 3, neigung: 20 }, ['trauflaenge', 'breite', 'traufhoehe', 'neigung']);
  assert.equal(modell.form, 'pultdach');
  const text = readFileSync(new URL('../js/aufmass-3d.js', import.meta.url), 'utf8');
  assert.match(text, /pultdach/);
  assert.match(text, /Math\.max\(0\.82/);
});
