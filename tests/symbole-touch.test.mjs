import { createRequire } from 'node:module';
const require = createRequire('/tmp/baudoku-test/package.json');
const { chromium } = require('playwright-core');
import { spawn, execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync, rmSync, symlinkSync } from 'node:fs';
import { deflateSync } from 'node:zlib';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const art = '/opt/cursor/artifacts';
mkdirSync(art, { recursive: true });

function crc32(buf) {
  let c = ~0;
  for (const b of buf) { c ^= b; for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (0xedb88320 & -(c & 1)); }
  return ~c;
}
function png(w, h) {
  const raw = [];
  for (let y = 0; y < h; y++) {
    const row = [0];
    for (let x = 0; x < w; x++) row.push(120, 160, 190);
    raw.push(Buffer.from(row));
  }
  const chunk = (type, data) => {
    const t = Buffer.from(type);
    const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
    const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(Buffer.concat([t, data])) >>> 0);
    return Buffer.concat([len, t, data, crc]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 2;
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', ihdr), chunk('IDAT', deflateSync(Buffer.concat(raw))), chunk('IEND', Buffer.alloc(0)),
  ]);
}
const pngPath = '/tmp/baudoku-symbole-neu.png';
writeFileSync(pngPath, png(320, 220));

const port = 8836;
const serveRoot = '/tmp/baudoku-serve-symbole';
mkdirSync(serveRoot, { recursive: true });
rmSync(join(serveRoot, 'baudoku'), { recursive: true, force: true });
symlinkSync(root, join(serveRoot, 'baudoku'));
const child = spawn('python3', ['-m', 'http.server', String(port), '--bind', '127.0.0.1'], { cwd: serveRoot, stdio: 'ignore' });
const base = `http://127.0.0.1:${port}/baudoku/`;
await new Promise((r) => setTimeout(r, 250));
const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', headless: true, args: ['--no-sandbox', '--disable-dev-shm-usage'] });

try {
  for (const [tag, viewport] of [
    ['390', { width: 390, height: 844 }],
    ['820', { width: 820, height: 1180 }],
  ]) {
    const page = await browser.newPage({ viewport, locale: 'de-DE', hasTouch: true });
    const errors = [];
    page.on('pageerror', (e) => errors.push(String(e)));
    await page.goto(base);
    await page.evaluate(() => localStorage.setItem('baudoku-line-names', JSON.stringify(['Altlast'])));
    await page.locator('button', { hasText: 'Neues Projekt' }).click();
    await page.locator('input[name="name"]').fill('Symbole ' + tag);
    await page.locator('#pf button[type="submit"]').click();
    await page.locator('#bGal').waitFor();
    await page.locator('#in-gallery').setInputFiles(pngPath);
    await page.locator('[data-draw]').click();
    await page.waitForFunction(() => window.__baudoku.draw && document.querySelector('#drawCanvas')?.getBoundingClientRect().height > 80);
    const at = (nx, ny) => page.evaluate(([x, y]) => window.__baudoku.draw.clientPoint(x, y), [nx, ny]);
    const gesture = async (pts) => {
      const c = page.locator('#drawCanvas');
      const fire = (type, p) => c.dispatchEvent(type, { clientX: p.x, clientY: p.y, pointerId: 1, pointerType: 'touch', bubbles: true, button: 0, buttons: type === 'pointerup' ? 0 : 1 });
      await fire('pointerdown', pts[0]);
      for (const p of pts.slice(1)) await fire('pointermove', p);
      await fire('pointerup', pts[pts.length - 1]);
    };
    await page.locator('#draw-line').click();
    await gesture([await at(0.15, 0.45), await at(0.85, 0.45)]);
    async function openLine() {
      await page.locator('#draw-line').click();
      const mid = await at(0.5, 0.45);
      await gesture([mid]);
      await gesture([mid]);
      await page.locator('#lineNames:not([hidden]) button').first().waitFor();
    }
    await openLine();
    await page.locator('#lineNames:not([hidden]) [data-line-name="Wandanschluss"]').waitFor();
    assert.equal(await page.locator('#lineNames [data-line-name="Altlast"]').count(), 0);
    assert.equal(await page.locator('#lineNames [data-line-name="Blende"]').count(), 0);
    await page.locator('#lineNames [data-line-name="__custom"]').click();
    await page.locator('#drawFav').waitFor();
    const favBox = await page.locator('#drawFav').boundingBox();
    assert.ok(favBox && favBox.height >= 44);
    await page.locator('#drawInput').fill('Ortgang');
    await page.locator('#drawForm button[type="submit"]').click();
    assert.equal(await page.evaluate(() => localStorage.getItem('baudoku-label-favorites')), null);
    await openLine();
    await page.locator('#lineNames [data-line-name="__custom"]').click();
    await page.locator('#drawFavBox').check();
    await page.locator('#drawForm button[type="submit"]').click();
    await openLine();
    await page.locator('#lineNames [data-fav-del="Ortgang"]').click();
    await page.locator('[data-fav-yes="Ortgang"]').waitFor();
    if (tag === '390') await page.screenshot({ path: join(art, 'baudoku-beschriftung-390.png') });
    const del = await page.locator('[data-fav-yes="Ortgang"]').boundingBox();
    assert.ok(del && del.height >= 44);
    await page.locator('[data-fav-yes="Ortgang"]').click();
    assert.equal(await page.locator('#lineNames [data-line-name="Ortgang"]').count(), 0);
    await page.locator('#draw-line').click();
    await gesture([await at(0.5, 0.12)]);
    await page.locator('#draw-symbols').click();
    await page.locator('#symbolBar').waitFor();
    for (const name of ['Schaden', 'Wasserlauf', 'Dachrinne']) {
      assert.equal(await page.locator('#symbolBar button').filter({ hasText: name }).count(), 0, name);
    }
    await page.locator('#symbolBar button', { hasText: 'Ablauf' }).evaluate((el) => el.scrollIntoView({ inline: 'start', block: 'nearest' }));
    if (tag === '390') await page.screenshot({ path: join(art, 'baudoku-symbolpalette-390.png') });
    for (const name of ['Ablauf', 'Lüfter', 'Sekuranten', 'Kamin', 'Lichtkuppel', 'Fenster']) {
      const b = page.locator('#symbolBar button', { hasText: new RegExp('^' + name + '$') });
      const box = await b.boundingBox();
      assert.ok(box && box.height >= 48, name);
      await b.click();
    }
    const shapes = await page.evaluate(() => window.__baudoku.draw.shapes().map((s) => ({ kind: s.kind, text: s.text, color: s.color, d: s.d })));
    assert.deepEqual(shapes.map((s) => s.text), ['Ablauf', 'Lüfter', 'Sekuranten', 'Kamin', 'Lichtkuppel', 'Fenster']);
    const luefter = shapes.find((s) => s.kind === 'luefter');
    const gully = shapes.find((s) => s.kind === 'gully');
    assert.equal(luefter.color, '#e03131');
    assert.equal(luefter.d, 0.018);
    assert.equal(gully.d, 0.018);
    assert.equal(shapes.find((s) => s.kind === 'sekurant').color, '#2b8a3e');
    const before = shapes.find((s) => s.kind === 'fenster').d;
    await page.locator('#btn-symbol-size').click();
    const bigger = await page.locator('#sym-bigger').boundingBox();
    assert.ok(bigger && bigger.height >= 44);
    for (let i = 0; i < 4; i++) await page.locator('#sym-bigger').click();
    await page.waitForFunction((d) => window.__baudoku.draw.shapes().find((s) => s.kind === 'fenster').d > d, before);
    await page.locator('#draw-undo').click();
    await page.waitForFunction((d) => window.__baudoku.draw.shapes().find((s) => s.kind === 'fenster').d < d + 0.001, before + 0.05);
    await page.locator('#draw-redo').click();
    await page.waitForFunction((d) => window.__baudoku.draw.shapes().find((s) => s.kind === 'fenster').d > d, before);
    if (tag === '390') await page.screenshot({ path: join(art, 'baudoku-symbole-zeichnung-390.png') });
    if (tag === '390') {
      await page.locator('#drawBack').click();
      await page.locator('.hdr [data-nav]').first().click();
      await page.locator('.tabs button', { hasText: 'Export' }).click();
      for (const id of ['#oNo', '#oAm', '#oMi', '#oSk', '#oSheet']) await page.locator(id).uncheck();
      await page.locator('#mkPdf').click();
      await page.waitForFunction(() => window.__baudoku.lastPdf);
      const bytes = await page.evaluate(async () => Array.from(new Uint8Array(await window.__baudoku.lastPdf.arrayBuffer())));
      const pdfPath = '/tmp/baudoku-symbole.pdf';
      writeFileSync(pdfPath, Buffer.from(bytes));
      execFileSync('pdftoppm', ['-png', '-r', '120', '-f', '2', '-l', '2', pdfPath, join(art, 'baudoku-symbole-pdf')]);
    }
    assert.deepEqual(errors, []);
    await page.close();
  }
} finally {
  await browser.close();
  child.kill();
}
