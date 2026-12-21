import { createRequire } from 'node:module';
const require = createRequire('/tmp/baudoku-test/package.json');
const { chromium } = require('playwright-core');
import { spawn } from 'node:child_process';
import { mkdirSync, rmSync, symlinkSync } from 'node:fs';
import assert from 'node:assert/strict';
import { join } from 'node:path';

const root = '/agent/repos/baudoku';
const art = '/opt/cursor/artifacts';
mkdirSync(art, { recursive: true });
const port = 9051;
const serveRoot = '/tmp/baudoku-serve-v11011';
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
    await page.locator('input[name="name"]').fill('Kataster doppelt ' + tag);
    await page.locator('#pf button[type="submit"]').click();
    await page.locator('button[data-tab="sketches"]').click();
    await page.locator('#kataster').click();
    await page.locator('#kLuft').uncheck();
    await page.locator('#kFlur').check();
    await page.locator('#kMasse').check();
    await page.locator('#kStr').fill('Gerstenkamp');
    await page.locator('#kNr').fill('14');
    await page.locator('#kPlz').fill('33605');
    await page.locator('#kOrt').fill('Bielefeld');
    await page.locator('#kSuch').click();
    await page.locator('#kPreview:not([hidden])').waitFor({ timeout: 40000 });
    await page.locator('#kTake').click();
    await page.waitForFunction(() => /#\/sheet\//.test(location.hash), null, { timeout: 40000 });
    await page.locator('#drawBack').click();
    await page.locator('#sheetList .t', { hasText: 'mit Flurstück' }).waitFor();
    await page.locator('#sheetList .t', { hasText: 'Blanko' }).waitFor();
    assert.equal(await page.locator('#sheetList .t').count(), 2, tag);
    const fotos = await page.evaluate(async () => (await window.__baudoku.db.all('photos')).filter((p) => p.source === 'dop').length);
    assert.equal(fotos, 0, tag);
    if (tag === '390') {
      await page.evaluate(() => { const t = document.querySelector('#toast'); if (t) t.textContent = ''; });
      await page.locator('#sheetList').scrollIntoViewIfNeeded();
      await page.locator('#sheetList').screenshot({ path: join(art, 'v11011-kataster-doppel-390.png') });
    }
    assert.equal(errors.length, 0, errors.join(' | '));
    await page.close();
  }
  console.log('v11011-touch ok');
} finally {
  await browser.close();
  child.kill();
}
