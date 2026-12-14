import { test } from 'node:test';
import assert from 'node:assert/strict';
import { emptyDoc, addLine, setMeasure, snapSymbolPoint, layoutMeasureLabels, outwardNormals, pointInFace, nodeById, addShape } from '../js/plan.js';
import { SYMBOL_MIN, SYMBOL_MIN_TINY, SYMBOL_LEGACY, clampSymbolSize, symbolSizeMin, labeledMarkFont } from '../js/draw.js';
import { noteStamp } from '../js/util.js';

test('neue Symbole nutzen die Mindestgröße, bestehende Werte bleiben', () => {
  assert.equal(SYMBOL_MIN, 0.035);
  assert.equal(clampSymbolSize(SYMBOL_MIN), 0.035);
  assert.equal(clampSymbolSize(0.075), 0.075);
  assert.equal(clampSymbolSize(0.01), SYMBOL_MIN);
  assert.equal(clampSymbolSize(Number.NaN), SYMBOL_LEGACY);
  const gespeichert = { kind: 'gully', d: 0.035 };
  assert.equal(gespeichert.d, 0.035);
  assert.equal(clampSymbolSize(gespeichert.d, 'gully'), 0.035);
});

test('Gully und Lüfter starten und enden bei der halben Mindestgröße', () => {
  assert.equal(SYMBOL_MIN_TINY, 0.018);
  assert.ok(Math.abs(SYMBOL_MIN_TINY - SYMBOL_MIN / 2) < 0.002);
  assert.equal(symbolSizeMin('gully'), SYMBOL_MIN_TINY);
  assert.equal(symbolSizeMin('luefter'), SYMBOL_MIN_TINY);
  assert.equal(symbolSizeMin('sekurant'), SYMBOL_MIN_TINY);
  assert.equal(symbolSizeMin('kamin'), SYMBOL_MIN);
  assert.equal(clampSymbolSize(0.01, 'luefter'), SYMBOL_MIN_TINY);
  assert.equal(clampSymbolSize(SYMBOL_MIN_TINY, 'kamin'), SYMBOL_MIN);
  assert.equal(clampSymbolSize(0.075, 'luefter'), 0.075);
});

test('K und LK bleiben im Verhältnis zur kleinsten Fläche lesbar', () => {
  const side = 18;
  const k = labeledMarkFont(side, 'K');
  const lk = labeledMarkFont(side, 'LK');
  const da = labeledMarkFont(side, 'DA');
  assert.ok(k < side);
  assert.ok(lk < side * 0.6);
  assert.ok(da < side * 0.6);
  assert.ok(k > 8);
  assert.ok(lk > 6);
  assert.ok(da > 6);
  assert.equal(symbolSizeMin('dachausstieg'), SYMBOL_MIN);
  assert.equal(symbolSizeMin('velux'), SYMBOL_MIN);
  assert.equal(symbolSizeMin('gaube'), SYMBOL_MIN);
  assert.equal(labeledMarkFont(side, 'V'), k);
  assert.equal(labeledMarkFont(side, 'G'), k);
  let doc = addShape(emptyDoc(), { kind: 'velux', x: 0.3, y: 0.3, d: 0.035, text: 'VELUX Fenster', symbol: true });
  doc = addShape(doc, { kind: 'gaube', x: 0.6, y: 0.3, d: 0.035, text: 'Gaube', symbol: true });
  assert.deepEqual(doc.shapes.map((s) => s.kind), ['velux', 'gaube']);
  assert.deepEqual(doc.shapes.map((s) => s.text), ['VELUX Fenster', 'Gaube']);
});

test('ein Symbol neben einer Linie springt ohne Einrasten nicht auf die Linie', () => {
  let doc = addLine(emptyDoc(), { x: 0.1, y: 0.4 }, { x: 0.9, y: 0.4 });
  const hit = snapSymbolPoint(doc, 0.5, 0.47, 0.1);
  assert.equal(hit.kind, 'edge');
  assert.ok(Math.abs(hit.y - 0.4) < 0.001);
  const frei = { x: 0.5, y: 0.47 };
  assert.ok(Math.abs(frei.y - 0.4) > 0.04);
});

test('kurze Maßtexte rücken mit Führungslinie auseinander', () => {
  const laid = layoutMeasureLabels([
    { id: 'kurz', x1: 100, y1: 80, x2: 118, y2: 80, text: '0,35 m', textWidth: 52, font: 15, color: '#1c7ed6' },
    { id: 'lang', x1: 40, y1: 140, x2: 260, y2: 140, text: '8,00 m', textWidth: 52, font: 15, color: '#1c7ed6' },
    { id: 'daneben', x1: 100, y1: 86, x2: 118, y2: 86, text: '0,20 m', textWidth: 52, font: 15, color: '#1c7ed6' },
  ]);
  const kurz = laid.find((l) => l.id === 'kurz');
  const lang = laid.find((l) => l.id === 'lang');
  assert.ok(kurz.leader);
  assert.equal(kurz.ang, 0);
  assert.equal(lang.leader, null);
  assert.ok(Math.abs(kurz.y - 80) > 16);
  const a = laid.find((l) => l.id === 'kurz');
  const b = laid.find((l) => l.id === 'daneben');
  assert.ok(Math.hypot(a.x - b.x, a.y - b.y) > 12);
});

function ring(pts) {
  let doc = emptyDoc();
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i], b = pts[(i + 1) % pts.length];
    doc = addLine(doc, { x: a[0], y: a[1] }, { x: b[0], y: b[1] }, { plain: true });
    doc = setMeasure(doc, doc.edges[doc.edges.length - 1].id, 4, 'm');
  }
  return doc;
}
function labelsOf(doc) {
  const normals = outwardNormals(doc);
  const items = doc.edges.map((e) => {
    const a = nodeById(doc, e.a), b = nodeById(doc, e.b);
    const n = normals.get(e.id);
    return {
      id: e.id, x1: a.x * 400, y1: a.y * 400, x2: b.x * 400, y2: b.y * 400,
      text: '4,00 m', textWidth: e.id.endsWith('short') ? 80 : 36, font: 14,
      outX: n && !n.conflict ? n.x : undefined,
      outY: n && !n.conflict ? n.y : undefined,
    };
  });
  return layoutMeasureLabels(items).map((l) => ({ ...l, nx: l.x / 400, ny: l.y / 400, inside: pointInFace(doc, l.x / 400, l.y / 400) }));
}
test('Maße einer geschlossenen Fläche stehen außen, unabhängig von der Richtung', () => {
  for (const pts of [
    [[0.2, 0.2], [0.8, 0.2], [0.8, 0.8], [0.2, 0.8]],
    [[0.2, 0.2], [0.2, 0.8], [0.8, 0.8], [0.8, 0.2]],
    [[0.05, 0.05], [0.7, 0.05], [0.7, 0.28], [0.28, 0.28], [0.28, 0.72], [0.05, 0.72]],
  ]) {
    const laid = labelsOf(ring(pts));
    assert.equal(laid.length, pts.length);
    assert.ok(laid.every((l) => l.inside === false), JSON.stringify(laid.map((l) => [l.nx, l.ny, l.inside])));
  }
});
test('eine kurze Seite einer Fläche bleibt außen und bekommt eine Führungslinie', () => {
  const doc = ring([[0.1, 0.2], [0.7, 0.2], [0.7, 0.24], [0.74, 0.24], [0.74, 0.7], [0.1, 0.7]]);
  const short = doc.edges.find((e) => {
    const a = nodeById(doc, e.a), b = nodeById(doc, e.b);
    return Math.hypot(b.x - a.x, b.y - a.y) < 0.06;
  });
  const lab = labelsOf(doc).find((l) => l.id === short.id);
  assert.equal(lab.inside, false);
  assert.ok(lab.leader);
});
test('Notizen zeigen nur das Datum, die Zeitstempel bleiben erhalten', () => {
  const created = new Date(2026, 11, 3, 11, 19).getTime();
  const updated = new Date(2026, 11, 3, 11, 21).getTime();
  const note = { created, updated, text: 'Attika prüfen' };
  assert.equal(noteStamp(note.created, note.updated), '03.12.2026 · bearb. 03.12.2026');
  assert.equal(noteStamp(note.created, note.created), '03.12.2026');
  assert.equal(note.created, created);
  assert.equal(note.updated, updated);
  assert.equal(/\d{2}:\d{2}/.test(noteStamp(note.created, note.updated)), false);
});
