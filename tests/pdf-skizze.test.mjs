import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import test from 'node:test';
import { skizzeAusPdf } from '../js/pdf-skizze.js';
import { findCycles, cycleAt, evaluateCycle, evaluateFaces, nodeById, namedMeasure, outwardNormals, layoutMeasureLabels } from '../js/plan.js';
import { musterPdf, scanPdf } from './pdf-skizze-fixture.mjs';

function bestand(res) {
  const kanten = res.doc.edges.map((e) => {
    const a = nodeById(res.doc, e.a), b = nodeById(res.doc, e.b);
    return { name: e.name || '', m: e.measure?.value ?? null, farbe: e.color, len: Math.hypot(a.x - b.x, a.y - b.y) };
  });
  return {
    kanten,
    knoten: res.doc.nodes.length,
    rechte: res.doc.rights.length,
    flaechen: findCycles(res.doc).length,
  };
}

test('Vektor-PDF wird zur Fläche mit First und Maßen', async () => {
  const res = await skizzeAusPdf(musterPdf());
  assert.equal(res.ok, true);
  assert.equal(res.title, 'Musterweg 1');
  assert.equal(res.doc.texts[0].text, 'Steildach – Draufsicht');
  assert.match(res.hinweis, /unterschiedlich maßstäblich/);
  const b = bestand(res);
  assert.equal(b.kanten.length, 7);
  assert.equal(b.knoten, 6);
  assert.equal(b.rechte, 8);
  assert.ok(b.flaechen >= 2);
  assert.deepEqual(b.kanten.map((k) => k.m).sort((a, c) => a - c), [6.3, 6.3, 6.3, 6.3, 52.2, 52.2, 52.2]);
  assert.deepEqual(b.kanten.map((k) => k.name).filter(Boolean).sort(), ['First', 'Traufe', 'Traufe']);
  assert.ok(b.kanten.every((k) => k.farbe === '#111111'));
  assert.ok(res.doc.scale.metersPerNorm > 10);
  const xs = res.doc.nodes.map((n) => n.x), ys = res.doc.nodes.map((n) => n.y);
  const innen = { x: (Math.min(...xs) + Math.max(...xs)) / 2, y: Math.min(...ys) + (Math.max(...ys) - Math.min(...ys)) * 0.25 };
  assert.ok(cycleAt(res.doc, innen.x, innen.y), 'obere Dachfläche');
  const flaechen = findCycles(res.doc).map((c) => evaluateCycle(res.doc, c.nodes)).filter((ev) => ev.ok);
  assert.equal(flaechen.length, 2);
  assert.ok(flaechen.every((ev) => Math.abs(ev.area - 328.86) < 0.01));
  assert.equal(findCycles(res.doc).length, 2);
});

test('Import ohne Fehlermeldung, Komma und Beschriftung neben der Kante', async () => {
  const res = await skizzeAusPdf(musterPdf());
  const gezeigt = evaluateFaces(res.doc);
  assert.equal(gezeigt.length, 2);
  assert.ok(gezeigt.every((f) => f.ok && !/Maße fehlen|Widerspruch/.test(f.text) && f.text.includes('m²')), gezeigt.map((f) => f.text).join(' | '));
  const texte = res.doc.edges.map((e) => namedMeasure(e)).filter(Boolean).sort();
  assert.deepEqual(texte, ['First 52,20 m', 'Traufe 52,20 m', 'Traufe 52,20 m']);
  const normals = outwardNormals(res.doc);
  const items = res.doc.edges.map((e) => {
    const a = nodeById(res.doc, e.a), b = nodeById(res.doc, e.b);
    const text = namedMeasure(e) || `${e.label} 6,30 m`;
    const n = normals.get(e.id);
    return {
      x1: a.x * 1000, y1: a.y * 1000, x2: b.x * 1000, y2: b.y * 1000,
      text, textWidth: text.length * 11, font: 18,
      outX: n && !n.conflict ? n.x * 1000 : undefined,
      outY: n && !n.conflict ? n.y * 1000 : undefined,
    };
  });
  const gelegt = layoutMeasureLabels(items);
  for (const lab of gelegt) {
    const ziel = items.reduce((best, it) => {
      const d = Math.hypot(lab.x - (it.x1 + it.x2) / 2, lab.y - (it.y1 + it.y2) / 2);
      return !best || d < best.d ? { it, d } : best;
    }, null).it;
    const mx = (ziel.x1 + ziel.x2) / 2, my = (ziel.y1 + ziel.y2) / 2;
    const dx = ziel.x2 - ziel.x1, dy = ziel.y2 - ziel.y1, len = Math.hypot(dx, dy) || 1;
    const abstand = Math.abs((lab.x - mx) * dy - (lab.y - my) * dx) / len;
    assert.ok(abstand > ziel.font / 2, `${lab.text} liegt auf der Linie (${abstand})`);
  }
  const traufen = items.filter((it) => it.text.startsWith('Traufe')).sort((a, b) => (a.y1 + a.y2) - (b.y1 + b.y2));
  const oben = gelegt.find((l) => l.text === traufen[0].text && l.y < (traufen[0].y1 + traufen[0].y2) / 2);
  const unten = gelegt.find((l) => l.text === traufen[1].text && l.y > (traufen[1].y1 + traufen[1].y2) / 2);
  assert.ok(oben, 'obere Traufe steht über der Kante');
  assert.ok(unten, 'untere Traufe steht unter der Kante');
});

test('Scan und beschädigte Datei brechen nicht ab', async () => {
  const scan = await skizzeAusPdf(scanPdf());
  assert.equal(scan.ok, false);
  assert.match(scan.message, /keine sauberen Vektorlinien/);
  assert.equal(scan.image, null);
  const kaputt = await skizzeAusPdf(new Uint8Array([37, 80, 68, 70, 45, 1, 2, 3]));
  assert.equal(kaputt.ok, false);
  assert.match(kaputt.message, /nicht gelesen|keine Seite|keine PDF/);
  const leer = await skizzeAusPdf(new Uint8Array([1, 2, 3]));
  assert.equal(leer.ok, false);
  assert.match(leer.message, /keine PDF/);
});

test('privates Beispiel, falls vorhanden, liefert dieselbe Geometrie', async () => {
  const pfade = [
    '/cursor/stores/bc-a1f61516-069d-5bba-b07f-1f041e314423/inputs/skizze-beispiel-privat.pdf',
    '/cursor/stores/self/inputs/skizze-beispiel-privat.pdf',
  ];
  const pfad = pfade.find((p) => existsSync(p));
  if (!pfad) return;
  const res = await skizzeAusPdf(readFileSync(pfad));
  assert.equal(res.ok, true);
  const b = bestand(res);
  assert.equal(b.kanten.length, 7);
  assert.equal(b.knoten, 6);
  assert.deepEqual(b.kanten.map((k) => k.m).sort((a, c) => a - c), [6.3, 6.3, 6.3, 6.3, 52.2, 52.2, 52.2]);
  assert.deepEqual(b.kanten.map((k) => k.name).filter(Boolean).sort(), ['First', 'Traufe', 'Traufe']);
  assert.equal(b.rechte, 8);
  assert.ok(res.title && res.title !== 'Musterweg 1');
});
