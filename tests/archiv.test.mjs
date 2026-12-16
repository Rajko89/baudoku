import test from 'node:test';
import assert from 'node:assert/strict';
import { istArchiv, sichtbareProjekte } from '../js/archiv.js';

test('bestehende Projekte ohne Archiv-Feld bleiben in der Übersicht', () => {
  const alt = { id: 'p1', name: 'Altbau', kunde: 'Hof', adresse: 'Weg 1', bvnr: '12', notiz: 'bleibt', fotos: 3 };
  assert.equal(istArchiv(alt), false);
  const sichtbar = sichtbareProjekte([alt], { archiv: false });
  assert.equal(sichtbar.length, 1);
  assert.equal(sichtbar[0].notiz, 'bleibt');
  assert.equal(sichtbar[0].fotos, 3);
  assert.deepEqual(sichtbareProjekte([alt], { archiv: true }), []);
});

test('Archivieren und Wiederherstellen ändert nur den Status', () => {
  const projekt = { id: 'p2', name: 'Neubau', kunde: 'Meier', adresse: 'Berg 4', bvnr: '7', notiz: 'Dach', updated: 10 };
  const archiviert = { ...projekt, archiv: true, archiviert: 20 };
  assert.deepEqual(sichtbareProjekte([archiviert], { archiv: false }), []);
  assert.equal(sichtbareProjekte([archiviert], { archiv: true })[0].notiz, 'Dach');
  const wieder = { ...archiviert, archiv: false };
  delete wieder.archiviert;
  assert.equal(sichtbareProjekte([wieder], { archiv: false })[0].name, 'Neubau');
  assert.equal(sichtbareProjekte([wieder], { archiv: true }).length, 0);
  assert.equal(wieder.updated, 10);
});

test('die Suche filtert Übersicht und Archiv', () => {
  const liste = [
    { name: 'Satteldach Nord', kunde: 'A', adresse: '', bvnr: '', notiz: '' },
    { name: 'Flachdach Süd', kunde: 'B', adresse: 'Hafen', bvnr: '44', notiz: '', archiv: true },
    { name: 'Walmdach', kunde: 'C', adresse: '', bvnr: '', notiz: 'Nordseite', archiv: true },
  ];
  assert.equal(sichtbareProjekte(liste, { suche: 'nord' }).length, 1);
  assert.equal(sichtbareProjekte(liste, { archiv: true, suche: 'hafen' })[0].name, 'Flachdach Süd');
  assert.equal(sichtbareProjekte(liste, { archiv: true, suche: 'nordseite' })[0].name, 'Walmdach');
  assert.equal(sichtbareProjekte(liste, { archiv: true, suche: '44' }).length, 1);
});
