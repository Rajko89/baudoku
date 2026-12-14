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
const port = 8890;
const serveRoot = '/tmp/baudoku-serve-dach';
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
  assert.ok(box && box.height >= 44, locator.toString());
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
    await page.locator('input[name="name"]').fill('Dachform ' + tag);
    await page.locator('#pf button[type="submit"]').click();
    await page.locator('button[data-tab="sketches"]').click();
    await klick(page, page.locator('#dachform'), pointer);
    await page.locator('#dachliste').waitFor();
    assert.equal(await page.locator('.dach-karte').count(), 25, tag);
    const pid = await page.evaluate(() => location.hash.split('/')[2]);
    if (tag === '390') {
      await page.evaluate(() => {
        const t = document.querySelector('#toast');
        if (!t) return;
        t.style.transition = 'none';
        t.classList.remove('show');
        t.style.opacity = '0';
      });
      await page.screenshot({ path: join(art, 'baudoku-dachformen-auswahl-390.png') });
      await page.locator('#dachliste').screenshot({ path: join(art, 'baudoku-dachformen-uebersicht.png') });
    }
    await klick(page, page.locator('.dach-karte', { hasText: /^Satteldach$/ }), pointer);
    await page.locator('#dachmass input[name="laenge"]').fill('12');
    await page.locator('#dachmass input[name="breite"]').fill('8');
    await klick(page, page.locator('#dachmass button[type="submit"]'), pointer);
    await page.waitForFunction(() => window.__baudoku.draw && window.__baudoku.draw.edges() === 7);
    const sattel = await page.evaluate(() => {
      const es = window.__baudoku.draw.edgeEnds();
      const xs = es.flatMap((e) => [e.x1, e.x2]), ys = es.flatMap((e) => [e.y1, e.y2]);
      return { ratio: (Math.max(...xs) - Math.min(...xs)) / (Math.max(...ys) - Math.min(...ys)), masse: es.map((e) => e.m).sort((a, b) => a - b), ok: window.__baudoku.draw.faces().filter((f) => f.ok).length };
    });
    assert.ok(Math.abs(sattel.ratio - 1.5) < 0.04, tag + ' Sattel ' + sattel.ratio);
    assert.deepEqual(sattel.masse, [4, 4, 4, 4, 12, 12, 12], tag);
    assert.equal(sattel.ok, 2, tag);
    if (tag === '390') {
      await page.evaluate(() => { const t = document.querySelector('#toast'); if (t) t.style.display = 'none'; });
      await page.locator('#draw-fold').click();
      await page.screenshot({ path: join(art, 'baudoku-dach-sattel-390.png') });
    }
    if (tag === '820') {
      await klick(page, page.locator('#draw-dach'), pointer);
      await page.locator('.modal input[name="laenge"]').fill('18');
      await klick(page, page.locator('.modal button', { hasText: 'Anpassen' }), pointer);
      await page.waitForFunction(() => window.__baudoku.draw.edgeEnds().some((e) => e.m === 18));
      const neu = await page.evaluate(() => {
        const es = window.__baudoku.draw.edgeEnds();
        const xs = es.flatMap((e) => [e.x1, e.x2]), ys = es.flatMap((e) => [e.y1, e.y2]);
        return (Math.max(...xs) - Math.min(...xs)) / (Math.max(...ys) - Math.min(...ys));
      });
      assert.ok(Math.abs(neu - 18 / 8) < 0.04, 'Form anpassen ' + neu);
    }
    await page.evaluate((id) => { location.hash = '#/dachform/' + id + '/walmdach'; }, pid);
    await page.locator('#dachmass input[name="first"]').waitFor();
    await page.locator('#dachmass input[name="laenge"]').fill('12');
    await page.locator('#dachmass input[name="breite"]').fill('8');
    await page.locator('#dachmass input[name="first"]').fill('4');
    await klick(page, page.locator('#dachmass button[type="submit"]'), pointer);
    await page.waitForFunction(() => window.__baudoku.draw && window.__baudoku.draw.edgeEnds().some((e) => e.name === 'Grat'));
    const walm = await page.evaluate(() => {
      const es = window.__baudoku.draw.edgeEnds();
      const xs = es.flatMap((e) => [e.x1, e.x2]), ys = es.flatMap((e) => [e.y1, e.y2]);
      return { ratio: (Math.max(...xs) - Math.min(...xs)) / (Math.max(...ys) - Math.min(...ys)), first: es.find((e) => e.name === 'First').m };
    });
    assert.ok(Math.abs(walm.ratio - 1.5) < 0.04, tag);
    assert.equal(walm.first, 4, tag);
    if (tag === '390') await page.screenshot({ path: join(art, 'baudoku-dach-walm-390.png') });
    await page.evaluate((id) => { location.hash = '#/dachform/' + id + '/flach-l'; }, pid);
    await page.locator('#dachmass input[name="schenkel"]').waitFor();
    await page.locator('#dachmass input[name="laenge"]').fill('12');
    await page.locator('#dachmass input[name="breite"]').fill('10');
    await page.locator('#dachmass input[name="schenkel"]').fill('5');
    await page.locator('#dachmass input[name="steg"]').fill('4');
    await klick(page, page.locator('#dachmass button[type="submit"]'), pointer);
    await page.waitForFunction(() => window.__baudoku.draw && window.__baudoku.draw.edges() === 6);
    const lform = await page.evaluate(() => {
      const es = window.__baudoku.draw.edgeEnds();
      const xs = es.flatMap((e) => [e.x1, e.x2]), ys = es.flatMap((e) => [e.y1, e.y2]);
      return { ratio: (Math.max(...xs) - Math.min(...xs)) / (Math.max(...ys) - Math.min(...ys)), ok: window.__baudoku.draw.faces().filter((f) => f.ok).length };
    });
    assert.ok(Math.abs(lform.ratio - 1.2) < 0.04, tag + ' L ' + lform.ratio);
    assert.equal(lform.ok, 1, tag);
    if (tag === '390') await page.screenshot({ path: join(art, 'baudoku-dach-l-390.png') });
    if (tag === '390') {
      await page.locator('#drawBack').click();
      await page.locator('button[data-tab="export"]').click();
      for (const id of ['#oPh', '#oAm', '#oMi', '#oSk', '#oNo']) if (await page.locator(id).isChecked()) await page.locator(id).uncheck();
      await klick(page, page.locator('#mkPdf'), pointer);
      await page.waitForFunction(() => window.__baudoku.lastPdf && window.__baudoku.lastPdf.size > 1000, null, { timeout: 20000 });
      const bytes = await page.evaluate(async () => Array.from(new Uint8Array(await window.__baudoku.lastPdf.arrayBuffer())));
      const pdfPath = '/tmp/baudoku-dachform.pdf';
      writeFileSync(pdfPath, Buffer.from(bytes));
      const text = execFileSync('pdftotext', ['-layout', pdfPath, '-'], { encoding: 'utf8' });
      assert.match(text, /Flachdach L-Form/);
    }
    assert.deepEqual(errors, [], tag + ' ' + errors.join(' | '));
    await page.close();
  }
} finally {
  await browser.close();
  child.kill();
}
