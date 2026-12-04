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
const port = 8896;
const serveRoot = '/tmp/baudoku-serve-da';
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
  assert.ok(box && box.height >= 44, String(box?.height));
  await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2);
  await page.waitForTimeout(180);
}
async function zug(page, pts, pointer) {
  const c = page.locator('#drawCanvas');
  const fire = (type, p) => c.dispatchEvent(type, { clientX: p.x, clientY: p.y, pointerId: 1, pointerType: pointer, bubbles: true, button: 0, buttons: type === 'pointerup' ? 0 : 1 });
  await fire('pointerdown', pts[0]);
  for (let i = 1; i < pts.length; i++) await fire('pointermove', pts[i]);
  await fire('pointerup', pts[pts.length - 1]);
}
function at(page, nx, ny) {
  return page.evaluate(([x, y]) => window.__baudoku.draw.clientPoint(x, y), [nx, ny]);
}
async function blatt(page, name) {
  await page.goto(base);
  await page.locator('button', { hasText: 'Neues Projekt' }).click();
  await page.locator('input[name="name"]').fill(name);
  await page.locator('#pf button[type="submit"]').click();
  await page.locator('button[data-tab="sketches"]').click();
  await page.locator('#newSheet').click();
  await page.locator('.modal input[name="title"]').fill(name);
  await page.locator('.modal button[type="submit"]').click();
  await page.waitForFunction(() => window.__baudoku.draw && document.querySelector('#drawCanvas')?.getBoundingClientRect().height > 80);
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
    await blatt(page, 'DA ' + tag);
    const sym = page.locator('#draw-symbols');
    if (pointer === 'touch') await tippen(page, sym);
    else await sym.click();
    const knopf = page.locator('#symbolBar button', { hasText: 'Dachausstieg' });
    await knopf.waitFor();
    if (pointer === 'touch') await tippen(page, knopf);
    else await knopf.click();
    const form = await page.evaluate(() => window.__baudoku.draw.shapes().find((s) => s.kind === 'dachausstieg'));
    assert.ok(form, tag);
    assert.equal(form.d, 0.035, tag);
    assert.equal(form.text, 'Dachausstieg', tag);
    if (tag === '390') await page.screenshot({ path: join(art, 'baudoku-dachausstieg-390.png') });
    if (tag === '820') await page.screenshot({ path: join(art, 'baudoku-dachausstieg-820.png') });
    await page.locator('#draw-line').click();
    const box = [[0.28, 0.34], [0.72, 0.34], [0.72, 0.66], [0.28, 0.66]];
    for (let i = 0; i < box.length; i++) {
      await zug(page, [await at(page, box[i][0], box[i][1]), await at(page, box[(i + 1) % 4][0], box[(i + 1) % 4][1])], pointer);
    }
    await page.waitForFunction(() => window.__baudoku.draw.edges() >= 4);
    const lock = page.locator('#draw-lock');
    if (pointer === 'touch') await tippen(page, lock);
    else await lock.click();
    await zug(page, [await at(page, 0.5, 0.5)], pointer);
    await page.waitForFunction(() => window.__baudoku.draw.fixedCount() >= 4);
    await page.evaluate(() => { const t = document.querySelector('#toast'); if (t) t.remove(); });
    await page.screenshot({ path: join(art, `baudoku-schloss-hinweis-${tag}.png`) });
    assert.deepEqual(errors, [], tag);
    await page.close();
  }
} finally {
  await browser.close();
  child.kill();
}
