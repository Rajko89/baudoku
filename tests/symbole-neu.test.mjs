import test from 'node:test';
import assert from 'node:assert/strict';
import { LABELED_SYMBOLS, symbolSizeMin, SYMBOL_MIN, SYMBOL_MIN_TINY } from '../js/draw.js';
import { readFileSync } from 'node:fs';
import { emptyDoc, addShape } from '../js/plan.js';

test('Ablauf, Regenfallrohr, Sekuranten und RWA haben die neuen Bezeichnungen', () => {
  assert.equal(LABELED_SYMBOLS.gully.label, 'Ablauf');
  assert.equal(LABELED_SYMBOLS.gully.mark, 'x');
  assert.equal(LABELED_SYMBOLS.gully.fill, '#a5d8ff');
  assert.equal(LABELED_SYMBOLS.regenfallrohr.label, 'Regenfallrohr');
  assert.equal(LABELED_SYMBOLS.regenfallrohr.fill, '#1864ab');
  assert.notEqual(LABELED_SYMBOLS.regenfallrohr.fill, LABELED_SYMBOLS.gully.fill);
  assert.equal(LABELED_SYMBOLS.sekurant.label, 'Sekuranten');
  assert.equal(LABELED_SYMBOLS.sekurant.fill, '#2b8a3e');
  assert.equal(LABELED_SYMBOLS.rwa.label, 'RWA Lichtkuppel');
  assert.equal(LABELED_SYMBOLS.rwa.mark, 'RWA');
  assert.equal(LABELED_SYMBOLS.rwa.shape, 'rect');
  assert.equal(symbolSizeMin('gully'), SYMBOL_MIN_TINY);
  assert.equal(symbolSizeMin('regenfallrohr'), SYMBOL_MIN_TINY);
  assert.equal(symbolSizeMin('sekurant'), SYMBOL_MIN_TINY);
  assert.equal(symbolSizeMin('rwa'), SYMBOL_MIN);
});

test('alte Gully- und Sekurant-Symbole bleiben ladbar und behalten ihren Schlüssel', () => {
  let doc = emptyDoc();
  doc = addShape(doc, { kind: 'gully', x: 0.3, y: 0.3, d: 0.018, text: 'Gully', color: '#111111', symbol: true });
  doc = addShape(doc, { kind: 'sekurant', x: 0.5, y: 0.4, d: 0.018, text: 'Sekurant', color: '#2b8a3e', symbol: true });
  doc = addShape(doc, { kind: 'rwa', x: 0.6, y: 0.5, d: 0.035, text: 'RWA Lichtkuppel', symbol: true });
  doc = addShape(doc, { kind: 'regenfallrohr', x: 0.7, y: 0.5, d: 0.018, text: 'Regenfallrohr', symbol: true });
  assert.deepEqual(doc.shapes.map((s) => s.kind), ['gully', 'sekurant', 'rwa', 'regenfallrohr']);
  assert.equal(doc.shapes[0].text, 'Gully');
  assert.equal(LABELED_SYMBOLS[doc.shapes[0].kind].label, 'Ablauf');
  assert.equal(LABELED_SYMBOLS[doc.shapes[1].kind].label, 'Sekuranten');
  assert.equal(LABELED_SYMBOLS.kamin.mark, 'K');
  assert.equal(LABELED_SYMBOLS.lichtkuppel.mark, 'LK');
  assert.equal(LABELED_SYMBOLS.velux.mark, 'V');
  assert.equal(LABELED_SYMBOLS.gaube.mark, 'G');
  assert.equal(LABELED_SYMBOLS.dachausstieg.mark, 'DA');
  const quelle = readFileSync(new URL('../js/draw.js', import.meta.url), 'utf8');
  assert.match(quelle, /gully: 'Ablauf'/);
  assert.match(quelle, /rwa: 'RWA Lichtkuppel'/);
  assert.match(quelle, /sekurant: 'Sekuranten'/);
  assert.match(quelle, /regenfallrohr: 'Regenfallrohr'/);
  assert.doesNotMatch(quelle, /gully: 'Gully'/);
});
