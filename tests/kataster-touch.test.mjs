import { createRequire } from 'node:module';
const require = createRequire('/tmp/baudoku-test/package.json');
const { chromium } = require('playwright-core');
import { spawn, execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync, rmSync, symlinkSync } from 'node:fs';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const art = '/opt/cursor/artifacts';
mkdirSync(art, { recursive: true });
const port = 8848;
const serveRoot = '/tmp/baudoku-serve-kataster';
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
    await page.locator('button', { hasText: 'Neues Projekt' }).click();
    await page.locator('input[name="name"]').fill('Kataster ' + tag);
    await page.locator('#pf button[type="submit"]').click();
    await page.locator('button[data-tab="sketches"]').click();
    const start = page.locator('#kataster');
    const box = await start.boundingBox();
    assert.ok(box && box.height >= 48, tag);
    await start.click();
    await page.locator('#kStr').fill('Gerstenkamp');
    await page.locator('#kNr').fill('14');
    await page.locator('#kPlz').fill('33605');
    await page.locator('#kOrt').fill('Bielefeld');
    assert.equal(await page.locator('#kLuft').isChecked(), true);
    if (tag === '390') {
      await page.evaluate(() => { const t = document.querySelector('#toast'); if (t) t.style.display = 'none'; });
      await page.screenshot({ path: join(art, 'baudoku-kataster-adresse-390.png') });
    }
    await page.locator('#kSuch').click();
    await page.locator('#kPreview:not([hidden])').waitFor({ timeout: 30000 });
    await page.locator('#kTake').waitFor();
    await page.waitForFunction(() => !document.querySelector('#kTake').disabled);
    const hinweis = await page.locator('#kMsg').innerText();
    assert.match(hinweis, /Gerstenkamp/);
    if (tag === '390') {
      await page.evaluate(() => { const t = document.querySelector('#toast'); if (t) t.style.display = 'none'; });
      await page.locator('#kPreview').screenshot({ path: join(art, 'baudoku-kataster-vorschau-390.png') });
    }
    await page.locator('#kTake').click();
    await page.waitForFunction(() => /#\/sheet\//.test(location.hash) && window.__baudoku.draw, null, { timeout: 40000 });
    await page.locator('#drawBack').click();
    await page.locator('#sheetList .t', { hasText: 'Blanko' }).waitFor({ timeout: 40000 });
    assert.equal(await page.locator('#sheetList .t', { hasText: 'mit Luftbild' }).count(), 1);
    assert.equal(await page.locator('#sheetList .t', { hasText: 'mit Maßen' }).count(), 0);
    assert.equal(await page.locator('#sheetList .t').count(), 2);
    if (tag === '390') {
      await page.evaluate(() => { const t = document.querySelector('#toast'); if (t) t.style.display = 'none'; });
      await page.screenshot({ path: join(art, 'baudoku-kataster-ergebnis-390.png') });
    }
    async function oeffne(text) {
      await page.locator('#sheetList .t', { hasText: text }).click();
      await page.waitForFunction(() => window.__baudoku.draw && document.querySelector('#drawCanvas')?.getBoundingClientRect().height > 80);
      const fold = page.locator('#draw-fold');
      if (await fold.isVisible()) await fold.click();
    }
    await oeffne('Blanko');
    const leer = await page.evaluate(() => window.__baudoku.draw.edgeEnds().map((e) => e.m).filter((n) => n != null));
    assert.equal(leer.length, 0);
    const kanten = await page.evaluate(() => window.__baudoku.draw.edges());
    assert.ok(kanten > 20);
    if (tag === '390') await page.screenshot({ path: join(art, 'baudoku-kataster-blanko-390.png') });
    await page.locator('#drawBack').click();
    await page.locator('button[data-tab="photos"]').click();
    await page.locator('.cap', { hasText: 'Luftbild Gerstenkamp 14' }).waitFor({ timeout: 20000 });
    if (tag === '390') await page.screenshot({ path: join(art, 'baudoku-kataster-luftbild-390.png') });
    if (tag === '390') {
      await page.locator('button[data-tab="export"]').click();
      for (const id of ['#oNo', '#oAm', '#oMi', '#oSk']) await page.locator(id).uncheck();
      await page.locator('#mkPdf').click();
      await page.waitForFunction(() => window.__baudoku.lastPdf, null, { timeout: 30000 });
      const bytes = await page.evaluate(async () => Array.from(new Uint8Array(await window.__baudoku.lastPdf.arrayBuffer())));
      const pdfPath = '/tmp/baudoku-kataster.pdf';
      writeFileSync(pdfPath, Buffer.from(bytes));
      const text = execFileSync('pdftotext', ['-layout', pdfPath, '-'], { encoding: 'utf8' });
      assert.match(text, /Luftbild Gerstenkamp 14/);
      assert.match(text, /Gerstenkamp 14, 33605 Bielefeld/);
      assert.doesNotMatch(text, /dl-de\/zero/);
      assert.doesNotMatch(text, /Geobasis NRW/);
      assert.doesNotMatch(text, /mit Maßen/);
      assert.match(text, /Blanko/);
      assert.match(text, /Norden ist oben/);
      execFileSync('pdftoppm', ['-png', '-r', '110', pdfPath, join(art, 'baudoku-kataster-pdf')]);
    }
    assert.deepEqual(errors, []);
    await page.close();
  }
} finally {
  await browser.close();
  child.kill();
}
