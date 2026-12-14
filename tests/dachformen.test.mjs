import test from 'node:test';
import assert from 'node:assert/strict';
import { DACHFORMEN, dachZeichnung, dachVorschau } from '../js/dachformen.js';
import { evaluateFaces, nodeById } from '../js/plan.js';

function kasten(doc) {
  const xs = [], ys = [];
  for (const e of doc.edges) {
    const a = nodeById(doc, e.a), b = nodeById(doc, e.b);
    xs.push(a.x, b.x); ys.push(a.y, b.y);
  }
  return { b: Math.max(...xs) - Math.min(...xs), h: Math.max(...ys) - Math.min(...ys) };
}

test('es gibt 25 Dachvorlagen in drei Gruppen', () => {
  assert.equal(DACHFORMEN.length, 25);
  assert.equal(new Set(DACHFORMEN.map((f) => f.id)).size, 25);
  for (const g of ['Steildach', 'Flachdach', 'Sonderformen']) assert.ok(DACHFORMEN.some((f) => f.gruppe === g));
  for (const f of DACHFORMEN) assert.match(dachVorschau(f.id), /<svg/);
});

test('jede Vorlage ist maßstabsgetreu und hat endliche Maße', () => {
  for (const f of DACHFORMEN) {
    const z = dachZeichnung(f.id, null);
    assert.ok(z.doc.edges.length >= 4, f.id);
    assert.ok(z.doc.edges.every((e) => e.dachform && Number.isFinite(e.measure?.value) && e.measure.value > 0), f.id);
    const ziel = f.felder.some((x) => x.key === 'laenge') ? f.felder.find((x) => x.key === 'laenge').wert / f.felder.find((x) => x.key === 'breite').wert : 1;
    const box = kasten(z.doc);
    assert.ok(Math.abs(box.b / box.h - ziel) < 0.03, `${f.id} ${box.b / box.h} statt ${ziel}`);
  }
});

test('Satteldach, Walmdach und Flachdach-L folgen den eingegebenen Maßen', () => {
  const sattel = dachZeichnung('satteldach', { laenge: 12, breite: 8 });
  const masse = sattel.doc.edges.map((e) => e.measure.value).sort((a, b) => a - b);
  assert.deepEqual(masse, [4, 4, 4, 4, 12, 12, 12]);
  const flaechen = evaluateFaces(sattel.doc).filter((f) => f.ok);
  assert.equal(flaechen.length, 2);
  assert.ok(flaechen.every((f) => Math.abs(f.ev.area - 48) < 0.05));
  const lang = dachZeichnung('satteldach', { laenge: 16, breite: 8 });
  const box = kasten(lang.doc);
  assert.ok(Math.abs(box.b / box.h - 2) < 0.03);
  const walm = dachZeichnung('walmdach', { laenge: 12, breite: 8, first: 4 });
  assert.ok(walm.doc.edges.some((e) => e.name === 'Grat'));
  assert.ok(walm.doc.edges.some((e) => e.name === 'First' && e.measure.value === 4));
  assert.ok(Math.abs(kasten(walm.doc).b / kasten(walm.doc).h - 1.5) < 0.03);
  const l = dachZeichnung('flach-l', { laenge: 12, breite: 10, schenkel: 5, steg: 4 });
  assert.equal(l.doc.edges.length, 6);
  assert.equal(evaluateFaces(l.doc).filter((f) => f.ok).length, 1);
  assert.ok(Math.abs(kasten(l.doc).b / kasten(l.doc).h - 1.2) < 0.03);
});
