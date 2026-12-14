import { createRequire } from 'node:module';
const require = createRequire('/tmp/baudoku-test/package.json');
const { chromium } = require('playwright-core');
import { spawn } from 'node:child_process';
import { mkdirSync, rmSync, symlinkSync, writeFileSync, existsSync } from 'node:fs';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { musterPdf } from './pdf-skizze-fixture.mjs';

const exec = promisify(execFile);
const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const art = '/opt/cursor/artifacts';
mkdirSync(art, { recursive: true });
const pdfPfad = '/tmp/baudoku-muster-skizze.pdf';
writeFileSync(pdfPfad, musterPdf());
const privat = [
  '/cursor/stores/bc-a1f61516-069d-5bba-b07f-1f041e314423/inputs/skizze-beispiel-privat.pdf',
  '/cursor/stores/self/inputs/skizze-beispiel-privat.pdf',
].find((p) => existsSync(p));
const port = 8897;
const serveRoot = '/tmp/baudoku-serve-pdf';
mkdirSync(serveRoot, { recursive: true });
rmSync(join(serveRoot, 'baudoku'), { recursive: true, force: true });
symlinkSync(root, join(serveRoot, 'baudoku'));
const child = spawn('python3', ['-m', 'http.server', String(port), '--bind', '127.0.0.1'], { cwd: serveRoot, stdio: 'ignore' });
const base = `http://127.0.0.1:${port}/baudoku/`;
await new Promise((r) => setTimeout(r, 250));
const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', headless: true, args: ['--no-sandbox', '--disable-dev-shm-usage'] });

async function arm(page) {
  const client = await page.context().newCDPSession(page);
  await client.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
  return client;
}
async function tippe(page, selector, pointer) {
  const el = page.locator(selector).first();
  await el.scrollIntoViewIfNeeded();
  const box = await el.boundingBox();
  if (!box) throw new Error('kein Treffer ' + selector);
  const x = box.x + box.width / 2, y = box.y + box.height / 2;
  if (pointer === 'touch') await page.touchscreen.tap(x, y);
  else await page.mouse.click(x, y);
}
async function zug(page, client, pts, pointer) {
  if (pointer === 'touch') {
    const punkt = (p) => ({ x: Math.round(p.x), y: Math.round(p.y), id: 1 });
    await client.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [punkt(pts[0])] });
    for (let i = 1; i < pts.length; i++) {
      await client.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [punkt(pts[i])] });
    }
    await client.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  } else if (pts.length === 1) {
    await page.mouse.click(pts[0].x, pts[0].y);
  } else {
    await page.mouse.move(pts[0].x, pts[0].y);
    await page.mouse.down();
    for (let i = 1; i < pts.length; i++) await page.mouse.move(pts[i].x, pts[i].y);
    await page.mouse.up();
  }
}
function at(page, nx, ny) {
  return page.evaluate(([x, y]) => window.__baudoku.draw.clientPoint(x, y), [nx, ny]);
}
async function sauber(page, tag) {
  const stand = await page.evaluate(() => {
    const faces = window.__baudoku.draw.faces();
    const texte = window.__baudoku.draw.edgeEnds().map((e) => e.measureText).filter(Boolean).sort();
    const masse = window.__baudoku.draw.edgeEnds().map((e) => e.m).filter((v) => v != null).sort((a, b) => a - b);
    return { faces: faces.map((f) => f.text), ok: faces.every((f) => f.ok), texte, masse };
  });
  assert.equal(stand.ok, true, tag + ' ' + stand.faces.join(' | '));
  assert.ok(stand.faces.every((t) => !/Maße fehlen|Widerspruch/.test(t)), tag + ' ' + stand.faces.join(' | '));
  assert.deepEqual(stand.texte, ['First 52,20 m', 'Traufe 52,20 m', 'Traufe 52,20 m'], tag);
  assert.deepEqual(stand.masse, [6.3, 6.3, 6.3, 6.3, 52.2, 52.2, 52.2], tag);
}
async function projekt(page, name) {
  await page.goto(base);
  await page.evaluate(() => localStorage.setItem('baudoku-ink', JSON.stringify({ color: '#2b8a3e', width: 0.018 })));
  await page.locator('button', { hasText: 'Neues Projekt' }).click();
  await page.locator('input[name="name"]').fill(name);
  await page.locator('#pf button[type="submit"]').click();
  await page.locator('button[data-tab="sketches"]').click();
  await page.locator('#pdfSketch').waitFor();
}

try {
  for (const [tag, viewport, pointer] of [
    ['390', { width: 390, height: 844 }, 'touch'],
    ['820', { width: 820, height: 1180 }, 'touch'],
    ['1366', { width: 1366, height: 768 }, 'mouse'],
  ]) {
    const page = await browser.newPage({ viewport, locale: 'de-DE', hasTouch: true, isMobile: pointer === 'touch' });
    const errors = [];
    page.on('pageerror', (e) => errors.push(String(e)));
    const client = pointer === 'touch' ? await arm(page) : null;
    await projekt(page, 'PDF ' + tag);
    if (tag === '390') {
      await page.locator('#pdfSketch').scrollIntoViewIfNeeded();
      await page.screenshot({ path: join(art, 'baudoku-pdf-import-knopf.png') });
    }
    await page.locator('#in-pdf').setInputFiles(pdfPfad);
    await page.waitForFunction(() => window.__baudoku.draw && document.querySelector('#drawCanvas')?.getBoundingClientRect().height > 80);
    const geo = await page.evaluate(() => {
      const es = window.__baudoku.draw.edgeEnds();
      const xs = es.flatMap((e) => [e.x1, e.x2]);
      const ys = es.flatMap((e) => [e.y1, e.y2]);
      const minX = Math.min(...xs), maxX = Math.max(...xs), minY = Math.min(...ys), maxY = Math.max(...ys);
      const halb = es.find((e) => e.m === 6.3);
      return {
        n: es.length,
        masse: es.map((e) => e.m).sort((a, b) => a - b),
        namen: es.map((e) => e.name).filter(Boolean).sort(),
        farbe: es.map((e) => e.color),
        titel: document.querySelector('#drawTitle')?.firstChild?.textContent || '',
        symbol: { x: (minX + maxX) / 2, y: minY + (maxY - minY) * 0.75 },
        flaeche: { x: minX + (maxX - minX) * 0.12, y: minY + (maxY - minY) * 0.62 },
        mass: { x: (halb.x1 + halb.x2) / 2, y: (halb.y1 + halb.y2) / 2 },
        ecke: { x: minX, y: maxY },
      };
    });
    assert.equal(geo.n, 7, tag);
    assert.deepEqual(geo.masse, [6.3, 6.3, 6.3, 6.3, 52.2, 52.2, 52.2], tag);
    assert.deepEqual(geo.namen, ['First', 'Traufe', 'Traufe'], tag);
    assert.ok(geo.farbe.every((c) => c === '#111111'), tag);
    assert.equal(geo.titel, 'Musterweg 1', tag);
    await sauber(page, tag);
    if (tag === '390') {
      await page.evaluate(() => { const t = document.querySelector('#toast'); if (t) t.style.display = 'none'; });
      await tippe(page, '#draw-fold', pointer);
      await page.waitForFunction(() => document.querySelector('.draw-tools').hidden);
      await page.screenshot({ path: join(art, 'baudoku-pdf-import-skizze.png') });
      await tippe(page, '#draw-unfold', pointer);
    }
    if (await page.locator('#symbolBar').isHidden()) await tippe(page, '#draw-symbols', pointer);
    await tippe(page, '#symbolBar button >> text=Kamin', pointer);
    await page.waitForFunction(() => window.__baudoku.draw.shapes().some((s) => s.kind === 'kamin'));
    const vonSym = await at(page, 0.16, 0.2);
    const nachSym = await at(page, geo.symbol.x, geo.symbol.y);
    const schritte = [];
    for (let i = 0; i <= 8; i++) schritte.push({ x: vonSym.x + (nachSym.x - vonSym.x) * i / 8, y: vonSym.y + (nachSym.y - vonSym.y) * i / 8 });
    await zug(page, client, schritte, pointer);
    await page.waitForFunction(([x, y]) => {
      const s = window.__baudoku.draw.shapes().find((z) => z.kind === 'kamin');
      return s && Math.hypot(s.x - x, s.y - y) < 0.15;
    }, [geo.symbol.x, geo.symbol.y]);
    await tippe(page, '#draw-line', pointer);
    await zug(page, client, [await at(page, 0.18, 0.12), await at(page, 0.42, 0.12)], pointer);
    await page.waitForFunction(() => window.__baudoku.draw.edges() >= 8);
    const neu = await page.evaluate(() => {
      const e = window.__baudoku.draw.edgeEnds().find((x) => x.m == null);
      return { x: (e.x1 + e.x2) / 2, y: (e.y1 + e.y2) / 2 };
    });
    await tippe(page, '#draw-measure', pointer);
    await zug(page, client, [await at(page, neu.x, neu.y)], pointer);
    await page.locator('#drawInput').fill('1,50');
    await page.locator('#drawUnit').selectOption('m');
    await page.locator('#drawForm button[type="submit"]').click();
    await page.waitForFunction(() => window.__baudoku.draw.edgeEnds().some((e) => e.m === 1.5));
    const bleiben = await page.evaluate(() => window.__baudoku.draw.edgeEnds().map((e) => e.m).filter((v) => v === 6.3 || v === 52.2).sort((a, b) => a - b));
    assert.deepEqual(bleiben, [6.3, 6.3, 6.3, 6.3, 52.2, 52.2, 52.2], tag);
    await tippe(page, '#draw-line', pointer);
    await tippe(page, '#draw-lock', pointer);
    await zug(page, client, [await at(page, geo.flaeche.x, geo.flaeche.y)], pointer);
    await page.waitForFunction(() => window.__baudoku.draw.fixedCount() >= 4);
    const vorher = await page.evaluate(() => window.__baudoku.draw.edgeEnds().map((e) => [e.x1, e.y1, e.x2, e.y2]));
    await tippe(page, '#draw-edit', pointer);
    const von = await at(page, geo.ecke.x, geo.ecke.y);
    const nach = { x: von.x + 36, y: von.y + 28 };
    await zug(page, client, [von, nach], pointer);
    const nachher = await page.evaluate(() => window.__baudoku.draw.edgeEnds().map((e) => [e.x1, e.y1, e.x2, e.y2]));
    assert.deepEqual(nachher, vorher, tag + ' fixierte Kanten bleiben');
    assert.ok(await page.evaluate(() => window.__baudoku.draw.fixedCount() >= 4), tag);
    await tippe(page, '#drawBack', pointer);
    await page.locator('button[data-tab="export"]').click();
    for (const id of ['#oPh', '#oNo', '#oAm', '#oMi', '#oSk']) await page.locator(id).uncheck();
    await page.locator('#mkPdf').click();
    await page.waitForFunction(() => window.__baudoku.lastPdf && window.__baudoku.lastPdf.size > 2000, null, { timeout: 20000 });
    if (tag === '390') {
      const buf = Buffer.from(await page.evaluate(async () => Array.from(new Uint8Array(await window.__baudoku.lastPdf.arrayBuffer()))));
      const aus = join(art, 'baudoku-pdf-import-export.pdf');
      writeFileSync(aus, buf);
      try {
        const { stdout } = await exec('pdftotext', ['-layout', aus, '-']);
        assert.ok(stdout.indexOf('Musterweg 1') >= 0, 'Titel im PDF');
      } catch (e) {
        if (e.code !== 'ENOENT') throw e;
      }
    }
    assert.deepEqual(errors, [], tag + ' ' + errors.join(' | '));
    await page.close();
  }

  if (privat) {
    for (const [tag, viewport, pointer] of [
      ['390', { width: 390, height: 844 }, 'touch'],
      ['1366', { width: 1366, height: 768 }, 'mouse'],
    ]) {
      const page = await browser.newPage({ viewport, locale: 'de-DE', hasTouch: true, isMobile: pointer === 'touch' });
      page.on('pageerror', (e) => { throw e; });
      if (pointer === 'touch') await arm(page);
      await projekt(page, 'Beispiel ' + tag);
      await page.locator('#in-pdf').setInputFiles(privat);
      await page.waitForFunction(() => window.__baudoku.draw && window.__baudoku.draw.edges() === 7);
      await sauber(page, 'Beispiel ' + tag);
      await page.evaluate(() => { const t = document.querySelector('#toast'); if (t) t.style.display = 'none'; });
      await tippe(page, '#draw-fold', pointer);
      await page.waitForFunction(() => document.querySelector('.draw-tools').hidden);
      await page.screenshot({ path: join(art, `baudoku-pdf-import-beispiel-${tag}.png`) });
      await page.close();
    }
  }
} finally {
  await browser.close();
  child.kill();
}
