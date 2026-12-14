import { createRequire } from 'node:module';
const require = createRequire('/tmp/baudoku-test/package.json');
const { chromium } = require('playwright-core');
import { spawn, execFileSync } from 'node:child_process';
import { mkdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const art = '/opt/cursor/artifacts';
mkdirSync(art, { recursive: true });
const port = 8898;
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
}
async function tippen(page, locator) {
  await locator.scrollIntoViewIfNeeded();
  const box = await locator.boundingBox();
  assert.ok(box && box.height >= 44);
  await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2);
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
    if (pointer === 'touch') await arm(page);
    await page.goto(base);
    await page.locator('button', { hasText: 'Neues Projekt' }).click();
    await page.locator('input[name="name"]').fill('Bericht ' + tag);
    await page.locator('#pf button[type="submit"]').click();
    await page.waitForFunction(() => /\/p\//.test(location.hash));
    const pid = await page.evaluate(() => location.hash.split('/')[2].split('?')[0]);
    await page.evaluate(async (projectId) => {
      const c = document.createElement('canvas');
      c.width = 120; c.height = 80;
      const g = c.getContext('2d');
      g.fillStyle = '#8aa4c8';
      g.fillRect(0, 0, 120, 80);
      g.fillStyle = '#111';
      g.font = '16px sans-serif';
      g.fillText('Bild', 36, 46);
      const blob = await new Promise((r) => c.toBlob(r, 'image/jpeg', 0.85));
      await window.__baudoku.db.put('photos', {
        id: 'ph-' + projectId, projectId, created: Date.now(), time: Date.now(), timeKind: 'import',
        source: 'gallery', caption: 'Foto Gamma', original: blob, stamped: blob, thumb: blob,
        width: 120, height: 80, measure: { items: [] },
      });
      await window.__baudoku.db.put('notes', {
        id: 'nt-' + projectId, projectId, created: Date.now(), updated: Date.now(), text: 'Notiz Beta', photoId: null,
      });
      await window.__baudoku.db.put('sheets', {
        id: 'sh-' + projectId, projectId, created: Date.now(), updated: Date.now(),
        title: 'Skizzenblatt Alpha', width: 1000, height: 1400, strokes: [],
        doc: { next: 2, nodes: [], edges: [], strokes: [], texts: [{ id: 'tx', x: 0.1, y: 0.15, text: 'Skizzenmarke' }], rights: [], parallels: [], seq: [], chains: [], shapes: [] },
      });
    }, pid);
    await page.goto(base + '#/p/' + pid + '?tab=export');
    await page.locator('#mkPdf').waitFor();
    await page.locator('#oAm').uncheck();
    await page.locator('#oMi').uncheck();
    if (pointer === 'touch') await tippen(page, page.locator('#mkPdf'));
    else await page.locator('#mkPdf').click();
    await page.waitForFunction(() => window.__baudoku.lastPdf, null, { timeout: 30000 });
    const bytes = await page.evaluate(async () => Array.from(new Uint8Array(await window.__baudoku.lastPdf.arrayBuffer())));
    const pdfPath = `/tmp/baudoku-reihenfolge-${tag}.pdf`;
    writeFileSync(pdfPath, Buffer.from(bytes));
    const text = execFileSync('pdftotext', ['-layout', pdfPath, '-'], { encoding: 'utf8' });
    const skizze = text.indexOf('Skizzenblatt Alpha');
    const notiz = text.indexOf('Notiz Beta');
    const foto = text.lastIndexOf('Fotodokumentation');
    const fotoTitel = text.indexOf('Foto Gamma');
    assert.ok(skizze >= 0 && notiz > skizze && foto > notiz, tag + ' ' + JSON.stringify({ skizze, notiz, foto }));
    assert.ok(fotoTitel > foto, tag + ' Bildunterschrift');
    assert.match(text, /Baudokumentation/);
    assert.match(text, /Bericht /);
    if (tag === '390') {
      execFileSync('pdftoppm', ['-png', '-r', '110', pdfPath, join(art, 'baudoku-pdf-reihenfolge')]);
    }
    assert.deepEqual(errors, [], tag);
    await page.close();
  }
} finally {
  await browser.close();
  child.kill();
}
