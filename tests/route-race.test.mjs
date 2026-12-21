import { createRequire } from 'node:module';
const require = createRequire('/tmp/baudoku-test/package.json');
const { chromium } = require('playwright-core');
import { spawn } from 'node:child_process';
import { mkdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { join } from 'node:path';

const root = '/agent/repos/baudoku';
const port = 8966;
const serveRoot = '/tmp/baudoku-serve-route';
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
    ['1366', { width: 1366, height: 900 }],
  ]) {
    const page = await browser.newPage({ viewport, locale: 'de-DE', serviceWorkers: 'block' });
    const errors = [];
    page.on('pageerror', (e) => errors.push(String(e)));
    page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
    await page.goto(base);
    await page.locator('button', { hasText: 'Neues Projekt' }).click();
    await page.locator('input[name="name"]').fill('Route ' + tag);
    await page.locator('#pf button[type="submit"]').click();
    await page.waitForFunction(() => /#\/p\//.test(location.hash));
    const pid = await page.evaluate(() => location.hash.split('/')[2].split('?')[0]);
    const b64 = await page.evaluate(async () => {
      const c = document.createElement('canvas');
      c.width = 80; c.height = 60;
      c.getContext('2d').fillRect(0, 0, 80, 60);
      const blob = await new Promise((r) => c.toBlob(r, 'image/jpeg', 0.9));
      const buf = new Uint8Array(await blob.arrayBuffer());
      let s = '';
      for (const x of buf) s += String.fromCharCode(x);
      return btoa(s);
    });
    writeFileSync('/tmp/baudoku-route.jpg', Buffer.from(b64, 'base64'));
    await page.locator('#bGal').click();
    await page.locator('#in-gallery').setInputFiles('/tmp/baudoku-route.jpg');
    await page.locator('.ph').first().click();
    await page.locator('#drawOpen').click();
    await page.waitForFunction(() => window.__baudoku.draw);
    await page.locator('#draw-symbols').click();
    await page.locator('#symbolBar button[data-sym="kamin"]').click();
    if (!(await page.locator('#draw-save').isVisible())) await page.locator('#draw-fold').click();
    await page.locator('#draw-save').click();
    await page.locator('#draw-home').click();
    await page.goto(base + '#/p/' + pid + '?tab=notes');
    await page.getByRole('heading', { name: 'Gebäudedaten' }).waitFor();
    await page.waitForFunction(() => document.body.innerText.includes('Gebäudedaten'));
    const text = await page.locator('body').innerText();
    assert.doesNotMatch(text, /Fehler:/, tag);
    assert.match(text, /Gebäudedaten/, tag);
    assert.equal(errors.length, 0, tag + ' ' + errors.join(' | '));
    await page.close();
  }
  console.log('route-race ok');
} finally {
  await browser.close();
  child.kill();
}
