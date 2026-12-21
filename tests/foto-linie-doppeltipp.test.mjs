import { createRequire } from 'node:module';
const require = createRequire('/tmp/baudoku-test/package.json');
const { chromium } = require('playwright-core');
import { spawn } from 'node:child_process';
import { mkdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { join } from 'node:path';

const root = '/agent/repos/baudoku';
const port = 8978;
const serveRoot = '/tmp/baudoku-serve-doppeltipp';
mkdirSync(serveRoot, { recursive: true });
rmSync(join(serveRoot, 'baudoku'), { recursive: true, force: true });
symlinkSync(root, join(serveRoot, 'baudoku'));
const child = spawn('python3', ['-m', 'http.server', String(port), '--bind', '127.0.0.1'], { cwd: serveRoot, stdio: 'ignore' });
const base = `http://127.0.0.1:${port}/baudoku/`;
await new Promise((r) => setTimeout(r, 250));
const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', headless: true, args: ['--no-sandbox', '--disable-dev-shm-usage'] });

try {
  for (const [tag, viewport, touch] of [
    ['390', { width: 390, height: 844 }, true],
    ['820', { width: 820, height: 1180 }, true],
    ['1366', { width: 1366, height: 900 }, false],
  ]) {
    const page = await browser.newPage({ viewport, locale: 'de-DE', hasTouch: touch, serviceWorkers: 'block' });
    const errors = [];
    page.on('pageerror', (e) => errors.push(String(e)));
    await page.goto(base);
    await page.locator('button', { hasText: 'Neues Projekt' }).click();
    await page.locator('input[name="name"]').fill('Doppeltipp ' + tag);
    await page.locator('#pf button[type="submit"]').click();
    const b64 = await page.evaluate(async () => {
      const c = document.createElement('canvas');
      c.width = 320; c.height = 220;
      c.getContext('2d').fillRect(0, 0, 320, 220);
      const blob = await new Promise((r) => c.toBlob(r, 'image/jpeg', 0.9));
      const buf = new Uint8Array(await blob.arrayBuffer());
      let s = '';
      for (const x of buf) s += String.fromCharCode(x);
      return btoa(s);
    });
    writeFileSync('/tmp/baudoku-doppeltipp.jpg', Buffer.from(b64, 'base64'));
    await page.locator('#in-gallery').setInputFiles('/tmp/baudoku-doppeltipp.jpg');
    await page.locator('[data-draw]').click();
    await page.waitForFunction(() => window.__baudoku.draw);
    const at = (nx, ny) => page.evaluate(([x, y]) => window.__baudoku.draw.clientPoint(x, y), [nx, ny]);
    await page.locator('#draw-line').click();
    const a = await at(0.2, 0.4), b = await at(0.8, 0.4);
    await page.mouse.move(a.x, a.y); await page.mouse.down(); await page.mouse.move(b.x, b.y); await page.mouse.up();
    await page.waitForFunction(() => window.__baudoku.draw.edges() === 1);
    const vorher = await page.locator('#drawCanvas').boundingBox();
    const mid = await at(0.5, 0.4);
    await page.mouse.click(mid.x, mid.y);
    await page.waitForTimeout(40);
    const nachher = await page.locator('#drawCanvas').boundingBox();
    assert.ok(Math.abs(nachher.height - vorher.height) < 2, tag + ' Zeichenfläche springt ' + JSON.stringify({ vorher, nachher }));
    await page.mouse.click(mid.x, mid.y);
    await page.locator('#lineNames:not([hidden]) button').first().waitFor();
    assert.equal(await page.evaluate(() => window.__baudoku.draw.selected()), true, tag);
    assert.equal(errors.length, 0, errors.join(' | '));
    await page.close();
  }
  console.log('foto-linie-doppeltipp ok');
} finally {
  await browser.close();
  child.kill();
}
