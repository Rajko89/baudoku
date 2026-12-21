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
  doc = addShape(doc, { kind: 'luefter', x: 0.3, y: 0.3, d: 0.048, text: 'Lüfter', color: '#e03131', symbol: true });
  doc = addShape(doc, { kind: 'sekurant', x: 0.4, y: 0.3, d: 0.075, text: 'Sekurant', color: '#2b8a3e', symbol: true });
  doc = addShape(doc, { kind: 'damage', x: 0.1, y: 0.1, d: 0.08, symbol: true });
  doc = addShape(doc, { kind: 'gutter', x: 0.2, y: 0.2, d: 0.08, symbol: true });
  assert.equal(doc.shapes[0].text, 'Gully');
  assert.equal(doc.shapes[1].kind, 'fenster');
  assert.equal(doc.shapes[2].color, '#e03131');
  assert.equal(doc.shapes[3].text, 'Sekurant');
  assert.equal(doc.shapes[4].kind, 'damage');
  assert.equal(doc.shapes[5].kind, 'gutter');
  assert.equal(LABELED_SYMBOLS.luefter.mark, 'slash');
  assert.equal(LABELED_SYMBOLS.kamin.mark, 'K');
  assert.equal(LABELED_SYMBOLS.lichtkuppel.mark, 'LK');
  assert.equal(LABELED_SYMBOLS.sekurant.color, '#2b8a3e');
  assert.equal(LABELED_SYMBOLS.gully.label, 'Ablauf');
  assert.equal(LABELED_SYMBOLS.sekurant.label, 'Sekuranten');
  assert.equal(doc.shapes[2].d, 0.048);
});
