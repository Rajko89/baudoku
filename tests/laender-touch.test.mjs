import { createRequire } from 'node:module';
const require = createRequire('/tmp/baudoku-test/package.json');
const { chromium } = require('playwright-core');
import { spawn } from 'node:child_process';
import { mkdirSync, rmSync, symlinkSync } from 'node:fs';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const art = '/opt/cursor/artifacts';
mkdirSync(art, { recursive: true });
const port = 8878;
const serveRoot = '/tmp/baudoku-serve-laender';
mkdirSync(serveRoot, { recursive: true });
rmSync(join(serveRoot, 'baudoku'), { recursive: true, force: true });
symlinkSync(root, join(serveRoot, 'baudoku'));
const child = spawn('python3', ['-m', 'http.server', String(port), '--bind', '127.0.0.1'], { cwd: serveRoot, stdio: 'ignore' });
const base = `http://127.0.0.1:${port}/baudoku/`;
await new Promise((r) => setTimeout(r, 250));
const browser = await chromium.launch({
  executablePath: '/usr/bin/google-chrome',
  headless: true,
  args: ['--no-sandbox', '--disable-dev-shm-usage'],
});

async function arm(page) {
  const client = await page.context().newCDPSession(page);
  await client.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
  return client;
}
async function tippen(page, locator) {
  await locator.scrollIntoViewIfNeeded();
  const box = await locator.boundingBox();
  assert.ok(box && box.height >= 44, locator.toString());
  await page.evaluate(() => {
    window.__ptr = [];
    document.addEventListener('pointerdown', (e) => window.__ptr.push(e.pointerType), true);
  });
  await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2);
  await page.waitForTimeout(200);
  return page.evaluate(() => window.__ptr || []);
}
async function projekt(page, name) {
  await page.goto(base);
  await page.locator('button', { hasText: 'Neues Projekt' }).click();
  await page.locator('input[name="name"]').fill(name);
  await page.locator('#pf button[type="submit"]').click();
  await page.locator('button[data-tab="sketches"]').click();
  const types = await tippen(page, page.locator('#kataster'));
  await page.locator('#kStr').waitFor();
  return types;
}
async function suche(page, str, nr, plz, ort) {
  await page.locator('#kStr').fill(str);
  await page.locator('#kNr').fill(nr);
  await page.locator('#kPlz').fill(plz);
  await page.locator('#kOrt').fill(ort);
  const types = await tippen(page, page.locator('#kSuch'));
  return types;
}

try {
  for (const [tag, viewport] of [
    ['390', { width: 390, height: 844 }],
    ['820', { width: 820, height: 1180 }],
  ]) {
    const page = await browser.newPage({ viewport, locale: 'de-DE', hasTouch: true, isMobile: true, deviceScaleFactor: 2 });
    const errors = [];
    page.on('pageerror', (e) => errors.push(String(e)));
    await arm(page);
    const types = await projekt(page, 'Kataster ' + tag);
    assert.ok(types.includes('touch'), tag + ' ' + types.join(','));
    await suche(page, 'Mönckebergstraße', '1', '20095', 'Hamburg');
    const preview = page.locator('#kPreview:not([hidden])');
    const hit = page.locator('.kat-hit').first();
    await Promise.race([
      preview.waitFor({ timeout: 45000 }).catch(() => {}),
      hit.waitFor({ timeout: 45000 }).catch(() => {}),
    ]);
    if (await preview.isHidden() && await hit.count()) await tippen(page, hit);
    await preview.waitFor({ timeout: 20000 });
    await page.waitForFunction(() => !document.querySelector('#kTake').disabled);
    const hinweis = await page.locator('#kMsg').innerText();
    assert.doesNotMatch(hinweis, /keine freien Katasterdaten/);
    assert.match(hinweis, /Gebäude|Mönckeberg/);
    await page.evaluate(() => { const t = document.querySelector('#toast'); if (t) t.style.display = 'none'; });
    await page.locator('#kPreview').screenshot({ path: join(art, `baudoku-hh-vorschau-${tag}.png`) });
    await tippen(page, page.locator('#kTake'));
    await page.waitForFunction(() => /#\/sheet\//.test(location.hash), null, { timeout: 50000 });
    await page.locator('#drawBack').click();
    await page.locator('#sheetList .t', { hasText: 'Blanko' }).waitFor({ timeout: 50000 });
    await page.locator('#sheetList .t', { hasText: 'Blanko' }).click();
    await page.waitForFunction(() => window.__baudoku.draw && document.querySelector('#drawCanvas')?.getBoundingClientRect().height > 80);
    const attr = await page.evaluate(() => window.__baudoku.draw.attribution());
    assert.match(attr, /LGV/);
    assert.match(attr, /dl-de\/by-2-0/);
    const adresse = await page.evaluate(() => window.__baudoku.draw.texts().map((t) => t.text).join(' '));
    assert.match(adresse, /Mönckebergstraße 1/);
    await page.screenshot({ path: join(art, `baudoku-hh-skizze-${tag}.png`) });
    await page.locator('#drawBack').click();
    await page.locator('button[data-tab="photos"]').click();
    await page.locator('.cap', { hasText: 'Luftbild Mönckebergstraße 1' }).waitFor({ timeout: 20000 });
    await page.locator('.cap', { hasText: 'LGV' }).waitFor();
    await page.screenshot({ path: join(art, `baudoku-hh-luftbild-${tag}.png`) });
    assert.deepEqual(errors, []);
    await page.close();
  }

  const page = await browser.newPage({ viewport: { width: 390, height: 844 }, locale: 'de-DE', hasTouch: true, isMobile: true, deviceScaleFactor: 2 });
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  await arm(page);
  await projekt(page, 'Luftbild Bayern');
  await suche(page, 'Marienplatz', '8', '80331', 'München');
  await page.waitForFunction(() => /Luftbild anlegen/.test(document.querySelector('#kTake').textContent) && !document.querySelector('#kTake').disabled, null, { timeout: 30000 });
  const by = await page.locator('#kMsg').innerText();
  assert.match(by, /Bayern/);
  assert.match(by, /keinen freien Gebäudeumriss/);
  await tippen(page, page.locator('#kTake'));
  await page.locator('.cap', { hasText: 'Luftbild Marienplatz 8' }).waitFor({ timeout: 40000 });
  await page.locator('.cap', { hasText: 'Bayerische Vermessungsverwaltung' }).waitFor();
  await page.screenshot({ path: join(art, 'baudoku-by-luftbild-390.png') });

  await page.locator('button[data-tab="sketches"]').click();
  await tippen(page, page.locator('#kataster'));
  await page.locator('#kStr').waitFor();
  await suche(page, 'Markt', '1', '55116', 'Mainz');
  await page.waitForFunction(() => /Rheinland-Pfalz/.test(document.querySelector('#kMsg').textContent), null, { timeout: 30000 });
  await page.evaluate(() => { const t = document.querySelector('#toast'); if (t) t.remove(); });
  const rp = await page.locator('#kMsg').innerText();
  assert.match(rp, /Für Rheinland-Pfalz sind leider keine freien Katasterdaten verfügbar/);
  assert.equal(await page.locator('#kTake').isDisabled(), true);
  await page.screenshot({ path: join(art, 'baudoku-rp-hinweis-390.png') });
  assert.deepEqual(errors, []);
  await page.close();
} finally {
  await browser.close();
  child.kill();
}
