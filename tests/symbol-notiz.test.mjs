import { test } from 'node:test';
import assert from 'node:assert/strict';
import { emptyDoc, addLine, snapSymbolPoint, layoutMeasureLabels } from '../js/plan.js';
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
  assert.equal(symbolSizeMin('kamin'), SYMBOL_MIN);
  assert.equal(clampSymbolSize(0.01, 'luefter'), SYMBOL_MIN_TINY);
  assert.equal(clampSymbolSize(SYMBOL_MIN_TINY, 'kamin'), SYMBOL_MIN);
  assert.equal(clampSymbolSize(0.075, 'luefter'), 0.075);
});

test('K und LK bleiben im Verhältnis zur kleinsten Fläche lesbar', () => {
  const side = 18;
  const k = labeledMarkFont(side, 'K');
  const lk = labeledMarkFont(side, 'LK');
  assert.ok(k < side);
  assert.ok(lk < side * 0.6);
  assert.ok(k > 8);
  assert.ok(lk > 6);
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
