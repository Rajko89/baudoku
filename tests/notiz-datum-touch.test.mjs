import { createRequire } from 'node:module';
const require = createRequire('/tmp/baudoku-test/package.json');
const { chromium } = require('playwright-core');
import { spawn, execFileSync } from 'node:child_process';
import { mkdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { join } from 'node:path';

const root = '/agent/repos/baudoku';
const art = '/opt/cursor/artifacts';
mkdirSync(art, { recursive: true });
const port = 8907;
const serveRoot = '/tmp/baudoku-serve-notiz';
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
  await locator.evaluate((el) => el.scrollIntoView({ block: 'center', inline: 'nearest' }));
  const box = await locator.boundingBox();
  assert.ok(box && box.height >= 44);
  await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2);
}
async function klick(page, locator, pointer) {
  if (pointer === 'touch') await tippen(page, locator);
  else await locator.click();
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
    await page.locator('input[name="name"]').fill('Notiz ' + tag);
    await page.locator('#pf button[type="submit"]').click();
    await page.locator('button[data-tab="notes"]').click();
    await page.locator('#nt').fill('Traufe prüfen');
    await klick(page, page.locator('#nsave'), pointer);
    await page.locator('#nlist', { hasText: 'Traufe prüfen' }).waitFor();
    await page.waitForTimeout(500);
    await klick(page, page.locator('#nlist [data-edit]'), pointer);
    await page.locator('.modal textarea[name="text"]').fill('Traufe und Ortgang prüfen');
    await klick(page, page.locator('.modal button', { hasText: 'Speichern' }), pointer);
    await page.locator('#nlist', { hasText: 'Traufe und Ortgang prüfen' }).waitFor();
    const karte = await page.locator('#nlist .note').first().innerText();
    assert.match(karte, /Traufe und Ortgang prüfen/);
    assert.equal(/bearb\./.test(karte), false, karte);
    const gespeichert = await page.evaluate(async () => {
      const notes = await window.__baudoku.db.all('notes');
      const n = notes.find((x) => x.text.includes('Ortgang'));
      return { created: n.created, updated: n.updated, text: n.text };
    });
    assert.equal(gespeichert.text, 'Traufe und Ortgang prüfen');
    assert.ok(gespeichert.updated >= gespeichert.created);
    if (tag === '390') {
      await page.evaluate(() => {
        const t = document.querySelector('#toast');
        if (t) { t.style.transition = 'none'; t.style.opacity = '0'; t.classList.remove('show'); }
      });
      await page.locator('#nlist .note').first().scrollIntoViewIfNeeded();
      await page.locator('#nlist').screenshot({ path: join(art, 'baudoku-notiz-ohne-datum-390.png') });
      await page.screenshot({ path: join(art, 'baudoku-notiz-app-390.png') });
    }
    await page.locator('button[data-tab="export"]').click();
    for (const id of ['#oPh', '#oAm', '#oMi', '#oSk', '#oSheet']) {
      if (await page.locator(id).isChecked()) await page.locator(id).uncheck();
    }
    await klick(page, page.locator('#mkPdf'), pointer);
    await page.waitForFunction(() => window.__baudoku.lastPdf && window.__baudoku.lastPdf.size > 800, null, { timeout: 20000 });
    if (tag === '390') {
      const bytes = await page.evaluate(async () => Array.from(new Uint8Array(await window.__baudoku.lastPdf.arrayBuffer())));
      const pdfPath = '/tmp/baudoku-notiz.pdf';
      writeFileSync(pdfPath, Buffer.from(bytes));
      const text = execFileSync('pdftotext', ['-layout', pdfPath, '-'], { encoding: 'utf8' });
      assert.match(text, /Traufe und Ortgang prüfen/);
      assert.equal(/bearb\./.test(text), false);
      assert.doesNotMatch(text, /Gebäudedaten/);
      execFileSync('pdftoppm', ['-png', '-r', '120', '-f', '2', '-l', '2', pdfPath, join(art, 'baudoku-notiz-pdf')]);
    }
    assert.deepEqual(errors, [], tag + ' ' + errors.join(' | '));
    await page.close();
  }
} finally {
  await browser.close();
  child.kill();
}
