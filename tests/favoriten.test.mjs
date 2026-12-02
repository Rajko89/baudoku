import { test } from 'node:test';
import assert from 'node:assert/strict';
import { LABEL_TEMPLATES, readFavorites, addFavorite, removeFavorite, LABELED_SYMBOLS } from '../js/draw.js';
import { emptyDoc, addShape } from '../js/plan.js';

function memory() {
  const data = new Map();
  return {
    getItem: (k) => (data.has(k) ? data.get(k) : null),
    setItem: (k, v) => data.set(k, String(v)),
  };
}

test('Vorlagen bleiben fest und die alte Auto-Liste ist kein Favorit', () => {
  const store = memory();
  store.setItem('baudoku-line-names', JSON.stringify(['Altlast', 'Noch eine']));
  assert.deepEqual(LABEL_TEMPLATES, ['Wandanschluss', 'Attika', 'Dachrinne']);
  assert.deepEqual(readFavorites(store), []);
  addFavorite(store, '  Traufe  ');
  assert.deepEqual(readFavorites(store), ['Traufe']);
  addFavorite(store, 'Wandanschluss');
  assert.deepEqual(readFavorites(store), ['Traufe']);
  removeFavorite(store, 'traufe');
  assert.deepEqual(readFavorites(store), []);
  assert.equal(store.getItem('baudoku-line-names'), JSON.stringify(['Altlast', 'Noch eine']));
});

test('vorbeschriftete Symbole behalten Kreis oder Viereck und den Text', () => {
  let doc = emptyDoc();
  doc = addShape(doc, { kind: 'gully', x: 0.2, y: 0.3, d: 0.075, text: 'Gully', symbol: true });
  doc = addShape(doc, { kind: 'fenster', x: 0.5, y: 0.4, d: 0.075, text: 'Fenster', symbol: true });
  assert.equal(doc.shapes[0].kind, 'gully');
  assert.equal(doc.shapes[0].text, 'Gully');
  assert.equal(doc.shapes[1].kind, 'fenster');
  assert.equal(doc.shapes[1].text, 'Fenster');
  assert.equal(LABELED_SYMBOLS.luefter.shape, 'circle');
  assert.equal(LABELED_SYMBOLS.kamin.shape, 'rect');
  assert.equal(LABELED_SYMBOLS.lichtkuppel.label, 'Lichtkuppel');
});
