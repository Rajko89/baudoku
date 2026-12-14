import test from 'node:test';
import assert from 'node:assert/strict';
import { GEBAEUDE_FELDER, leeresGebaeude, gebaeudeAus, gebaeudeZeilen } from '../js/gebaeude.js';

test('bestehende Projekte bekommen leere Gebäudedaten, Notizen bleiben', () => {
  const notizen = [
    { id: 'n1', text: 'Alte Notiz bleibt', created: 10 },
    { id: 'n2', text: 'Zweite Notiz', created: 20 },
  ];
  const projekt = { id: 'p1', name: 'Dach', notiz: 'Projektnotiz', notizen };
  const vorher = JSON.stringify(projekt);
  const felder = gebaeudeAus(projekt);
  assert.deepEqual(Object.keys(felder), GEBAEUDE_FELDER.map((f) => f.key));
  assert.deepEqual(felder, leeresGebaeude());
  assert.equal(gebaeudeZeilen(projekt).length, 0);
  assert.equal(JSON.stringify(projekt), vorher);
  assert.equal(notizen[0].text, 'Alte Notiz bleibt');
});

test('nur ausgefüllte Gebäudedaten kommen in den Notizabschnitt', () => {
  const projekt = {
    id: 'p2',
    gebaeude: { traufhoehe: '4,20', firsthoehe: '   ', sparrenlaenge: '6,80', dachform: 'Ziegel' },
  };
  const zeilen = gebaeudeZeilen(projekt);
  assert.deepEqual(zeilen.map((z) => z.label), ['Traufhöhe', 'Sparrenlänge', 'Dachform/Eindeckung']);
  assert.equal(zeilen[0].wert, '4,20');
  assert.equal(zeilen[0].einheit, 'm');
  assert.equal(zeilen[2].einheit, '');
  assert.ok(!zeilen.some((z) => z.label === 'Firsthöhe' || z.label === 'Weitere Angaben'));
});
