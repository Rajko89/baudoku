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
    for (let x = 0; x < w; x++) row.push(150, 170, 160);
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
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(Buffer.concat(raw))), chunk('IEND', Buffer.alloc(0))]);
}
const pngPath = '/tmp/baudoku-teilen.png';
writeFileSync(pngPath, png(640, 480));
const port = 8852;
const serveRoot = '/tmp/baudoku-serve-teilen';
mkdirSync(serveRoot, { recursive: true });
rmSync(join(serveRoot, 'baudoku'), { recursive: true, force: true });
symlinkSync(root, join(serveRoot, 'baudoku'));
const child = spawn('python3', ['-m', 'http.server', String(port), '--bind', '127.0.0.1'], { cwd: serveRoot, stdio: 'ignore' });
const base = `http://127.0.0.1:${port}/baudoku/`;
await new Promise((r) => setTimeout(r, 250));
const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', headless: true, args: ['--no-sandbox', '--disable-dev-shm-usage'] });

try {
  for (const [tag, viewport] of [['390', { width: 390, height: 844 }], ['820', { width: 820, height: 1180 }]]) {
    const page = await browser.newPage({ viewport, locale: 'de-DE', hasTouch: true });
    const errors = [];
    page.on('pageerror', (e) => errors.push(String(e)));
    await page.goto(base);
    await page.locator('button', { hasText: 'Neues Projekt' }).click();
    await page.locator('input[name="name"]').fill('Teilen ' + tag);
    await page.locator('#pf button[type="submit"]').click();
    await page.locator('button[data-tab="sketches"]').click();
    await page.locator('#newSheet').click();
    await page.locator('.modal input[name="title"]').fill('Teilung ' + tag);
    await page.locator('.modal button[type="submit"]').click();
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
    await gesture([await at(0.15, 0.4), await at(0.85, 0.4)]);
    await page.locator('#draw-measure').click();
    await gesture([await at(0.5, 0.4)]);
    await page.locator('#drawInput').fill('8');
    await page.locator('#drawForm button[type="submit"]').click();
    await page.locator('#draw-line').click();
    await gesture([await at(0.5, 0.4)]);
    await gesture([await at(0.5, 0.4)]);
    await page.locator('#btn-split').click();
    await page.locator('#splitBar').waitFor();
    const mid = await page.locator('#split-mid').boundingBox();
    assert.ok(mid && mid.height >= 44, tag);
    await gesture([await at(0.32, 0.4)]);
    await gesture([await at(0.62, 0.4)]);
    await page.waitForFunction(() => document.querySelectorAll('#splitPoints .split-x').length >= 1);
    if (tag === '390') await page.screenshot({ path: join(art, 'baudoku-teilung-punkte-390.png') });
    await page.locator('#split-measure').click();
    await page.locator('#splitInput').fill('2,50 + 3,10');
    if (tag === '390') await page.screenshot({ path: join(art, 'baudoku-teilung-mass-390.png') });
    await page.locator('#split-apply').click();
    await page.locator('#split-ok').click();
    await page.waitForFunction(() => window.__baudoku.draw.edges() >= 3);
    const parts = await page.evaluate(() => window.__baudoku.draw.edgeEnds().filter((e) => e.m != null).map((e) => e.m).sort((a, b) => a - b));
    assert.ok(parts.length >= 3, tag + ' ' + parts.join(','));
    const sum = parts.reduce((s, n) => s + n, 0);
    assert.ok(Math.abs(sum - 8) < 0.05, tag + ' ' + sum);
    await page.locator('#draw-undo').click();
    await page.waitForFunction(() => window.__baudoku.draw.edges() === 1);
    await page.locator('#draw-redo').click();
    await page.waitForFunction(() => window.__baudoku.draw.edges() >= 3);
    if (tag === '390') await page.screenshot({ path: join(art, 'baudoku-teilung-ergebnis-390.png') });
    if (tag === '820') {
      await page.locator('#drawBack').click();
      await page.locator('button[data-tab="photos"]').click();
      await page.locator('#bSketch').click();
      await page.waitForFunction(() => window.__baudoku.draw);
      await page.locator('#draw-line').click();
      await gesture([await at(0.2, 0.45), await at(0.8, 0.45)]);
      await page.locator('#draw-line').click();
      await gesture([await at(0.5, 0.45)]);
      await gesture([await at(0.5, 0.45)]);
      await page.locator('#btn-split').click();
      await page.locator('#split-mid').click();
      await page.waitForFunction(() => window.__baudoku.draw.edges() === 2);
    }
    assert.deepEqual(errors, []);
    await page.close();
  }
  const page = await browser.newPage({ viewport: { width: 390, height: 844 }, locale: 'de-DE', hasTouch: true });
  await page.goto(base);
  await page.locator('button', { hasText: 'Neues Projekt' }).click();
  await page.locator('input[name="name"]').fill('Legende');
  await page.locator('#pf button[type="submit"]').click();
  await page.locator('#bGal').waitFor();
  await page.locator('#in-gallery').setInputFiles(pngPath);
  await page.locator('[data-draw]').waitFor({ timeout: 20000 });
  await page.locator('[data-draw]').click();
  await page.waitForFunction(() => window.__baudoku.draw);
  await page.locator('#draw-symbols').click();
  for (const name of ['Lüfter', 'Kamin']) await page.locator('#symbolBar button', { hasText: name }).click();
  await page.locator('#draw-symbols').click();
  const texts = await page.evaluate(() => window.__baudoku.draw.shapes().map((s) => s.text));
  assert.deepEqual(texts.sort(), ['Kamin', 'Lüfter']);
  await page.screenshot({ path: join(art, 'baudoku-legende-foto-390.png') });
  await page.locator('#drawBack').click();
  await page.locator('.hdr [data-nav]').first().click();
  await page.locator('.tabs button', { hasText: 'Export' }).click();
  for (const id of ['#oNo', '#oAm', '#oMi', '#oSk', '#oSheet']) await page.locator(id).uncheck();
  await page.locator('#mkPdf').click();
  await page.waitForFunction(() => window.__baudoku.lastPdf);
  const bytes = await page.evaluate(async () => Array.from(new Uint8Array(await window.__baudoku.lastPdf.arrayBuffer())));
  const pdfPath = '/tmp/baudoku-legende.pdf';
  writeFileSync(pdfPath, Buffer.from(bytes));
  execFileSync('pdftoppm', ['-png', '-r', '120', '-f', '2', '-l', '2', pdfPath, join(art, 'baudoku-legende-pdf')]);
  await page.close();
} finally {
  await browser.close();
  child.kill();
}
