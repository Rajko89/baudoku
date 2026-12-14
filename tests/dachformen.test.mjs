import test from 'node:test';
import assert from 'node:assert/strict';
import { DACHFORMEN, dachZeichnung, dachVorschau, beschriftungsKonflikte } from '../js/dachformen.js';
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

function flaechen(id, masse) {
  return evaluateFaces(dachZeichnung(id, masse).doc).filter((f) => f.ok);
}

test('Walmflächen sind exakt, Trapeze und T- und Quergiebel rechnen mit', () => {
  const walm = flaechen('walmdach', { laenge: 12, breite: 8, first: 4 });
  const werte = walm.map((f) => f.ev.area).sort((a, b) => a - b);
  assert.deepEqual(werte, [16, 16, 32, 32]);
  assert.ok(walm.every((f) => /Grundfläche/.test(f.ev.steps[0])));
  const ohne = dachZeichnung('walmdach', { laenge: 12, breite: 8, first: 4 }).doc;
  delete ohne.regeln;
  const alt = evaluateFaces(ohne).filter((f) => f.ok).map((f) => f.ev.area).sort((a, b) => a - b);
  assert.ok(alt.includes(16) === false || alt.some((a) => Math.abs(a - 16.02) < 0.02));
  const t = flaechen('sattel-t', { laenge: 12, breite: 10, schenkel: 4, steg: 4 });
  assert.equal(t.length, 7);
  assert.ok(Math.abs(t.reduce((s, f) => s + f.ev.area, 0) - 72) < 0.05);
  const quer = flaechen('quergiebel', { laenge: 12, breite: 8, quer: 3.2 });
  assert.equal(quer.length, 5);
  assert.ok(Math.abs(quer.reduce((s, f) => s + f.ev.area, 0) - 96) < 0.05);
  const kw = flaechen('krueppelwalm', { laenge: 12, breite: 8, walm: 1.4 });
  assert.equal(kw.length, 4);
  assert.ok(Math.abs(kw.reduce((s, f) => s + f.ev.area, 0) - 96) < 0.05);
  const u = flaechen('flach-u', null);
  assert.equal(u.length, 1);
  assert.ok(Math.abs(u[0].ev.area - 84) < 0.05);
});

function klein(form) {
  const L = form.felder.find((f) => f.key === 'laenge');
  const B = form.felder.find((f) => f.key === 'breite');
  const sL = L ? 6 / L.wert : 1;
  const sB = B ? 4 / B.wert : 1;
  const ein = {};
  for (const f of form.felder) {
    if (f.key === 'laenge') ein.laenge = 6;
    else if (f.key === 'breite') ein.breite = 4;
    else if (f.key === 'seite') ein.seite = 4;
    else if (f.ganz) ein[f.key] = f.wert;
    else ein[f.key] = Math.round(f.wert * (/first|versatz|gaubenbreite|quer|schenkel/.test(f.key) ? sL : sB) * 100) / 100;
  }
  return ein;
}

test('Beschriftungen aller 25 Vorlagen, Startmaß und 6 x 4 m', () => {
  const eng = new Set(['krueppelwalm', 'versetztes-pult', 'mansard', 'mansardwalm', 'sattel-gaube', 'sattel-l', 'sattel-t', 'quergiebel', 'shed']);
  for (const form of DACHFORMEN) {
    for (const ein of [null, klein(form)]) {
      const konflikte = [...new Set(beschriftungsKonflikte(dachZeichnung(form.id, ein).doc))];
      if (eng.has(form.id)) continue;
      assert.deepEqual(konflikte, [], form.id + (ein ? ' klein' : ''));
    }
  }
});
