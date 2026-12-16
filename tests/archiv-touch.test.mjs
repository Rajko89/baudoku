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
const port = 8902;
const serveRoot = '/tmp/baudoku-serve-archiv';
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
  assert.ok(box && box.height >= 44, String(box && box.height));
  await page.touchscreen.tap(box.x + box.width / 2, box.y + Math.min(box.height / 2, 30));
}
async function klick(page, locator, pointer) {
  if (pointer === 'touch') await tippen(page, locator);
  else await locator.click();
}
async function anlegen(page, name) {
  await page.locator('button', { hasText: 'Neues Projekt' }).click();
  await page.locator('input[name="name"]').fill(name);
  await page.locator('#pf button[type="submit"]').click();
  await page.waitForFunction(() => location.hash.includes('/p/'));
  await page.locator('.hdr button[aria-label="Zurück"]').click();
  await page.locator('#plist').waitFor();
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
    await anlegen(page, 'Aktives Dach');
    await anlegen(page, 'Altes Dach');
    await page.locator('#archivOrdner').waitFor();
    assert.match(await page.locator('#archivOrdner').innerText(), /Archiv/);
    assert.match(await page.locator('#archivOrdner').innerText(), /0/);
    if (tag === '390') await page.screenshot({ path: join(art, 'baudoku-archiv-ordner-390.png') });
    const menu = page.locator('[data-projekt-menu]').nth(0);
    await page.evaluate(() => document.querySelector('#toast')?.classList.remove('show'));
    await klick(page, menu, pointer);
    await page.locator('.modal', { hasText: 'Archivieren' }).waitFor();
    if (tag === '390') {
      await page.evaluate(() => {
        const t = document.querySelector('#toast');
        if (!t) return;
        t.style.transition = 'none';
        t.style.opacity = '0';
        t.classList.remove('show');
      });
      await page.screenshot({ path: join(art, 'baudoku-archiv-menu-390.png') });
    }
    await klick(page, page.locator('.modal button', { hasText: 'Archivieren' }), pointer);
    await page.locator('#plist', { hasText: 'Altes Dach' }).waitFor({ state: 'hidden' }).catch(() => {});
    await page.waitForFunction(() => !document.body.innerText.includes('Altes Dach') || document.querySelector('#archivOrdner')?.innerText.includes('1'));
    assert.match(await page.locator('#archivOrdner').innerText(), /1/);
    assert.equal(await page.locator('#plist').innerText().then((t) => t.includes('Altes Dach')), false);
    assert.match(await page.locator('#plist').innerText(), /Aktives Dach/);
    await klick(page, page.locator('#archivOrdner'), pointer);
    await page.locator('[data-wiederherstellen]').waitFor();
    assert.match(await page.locator('#plist').innerText(), /Altes Dach/);
    if (tag === '390') {
      await page.evaluate(() => document.querySelector('#toast')?.classList.remove('show'));
      await page.screenshot({ path: join(art, 'baudoku-archiv-liste-390.png') });
    }
    await page.locator('#q').fill('aktiv');
    await page.waitForFunction(() => document.querySelector('#plist').innerText.includes('Keine Treffer'));
    await page.locator('#q').fill('altes');
    await page.waitForFunction(() => document.querySelector('#plist').innerText.includes('Altes Dach'));
    await page.locator('#plist .t', { hasText: 'Altes Dach' }).click();
    await page.locator('h1', { hasText: 'Altes Dach' }).waitFor();
    await page.locator('.hdr button[aria-label="Zurück"]').click();
    await page.locator('[data-wiederherstellen]').waitFor();
    await klick(page, page.locator('[data-wiederherstellen]'), pointer);
    await page.waitForFunction(() => document.querySelector('#plist') && document.querySelector('#plist').innerText.includes('Keine archivierten Projekte'));
    await page.locator('.hdr button[aria-label="Zurück"]').click();
    await page.locator('#plist', { hasText: 'Altes Dach' }).waitFor();
    assert.match(await page.locator('#archivOrdner').innerText(), /0/);
    assert.deepEqual(errors, [], tag + ' ' + errors.join(' | '));
    await page.close();
  }
} finally {
  await browser.close();
  child.kill();
}
