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
const port = 8876;
const serveRoot = '/tmp/baudoku-serve-klein';
mkdirSync(serveRoot, { recursive: true });
rmSync(join(serveRoot, 'baudoku'), { recursive: true, force: true });
symlinkSync(root, join(serveRoot, 'baudoku'));
const child = spawn('python3', ['-m', 'http.server', String(port), '--bind', '127.0.0.1'], { cwd: serveRoot, stdio: 'ignore' });
const base = `http://127.0.0.1:${port}/baudoku/`;
await new Promise((r) => setTimeout(r, 250));
const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', headless: true, args: ['--no-sandbox', '--disable-dev-shm-usage'] });

try {
  for (const [tag, viewport] of [['390', { width: 390, height: 844 }], ['820', { width: 820, height: 1180 }]]) {
    const page = await browser.newPage({ viewport, locale: 'de-DE', hasTouch: true });
    const errors = [];
    page.on('pageerror', (e) => errors.push(String(e)));
    await page.goto(base);
    await page.locator('button', { hasText: 'Neues Projekt' }).click();
    await page.locator('input[name="name"]').fill('Klein ' + tag);
    await page.locator('#pf button[type="submit"]').click();
    await page.locator('button[data-tab="sketches"]').click();
    await page.locator('#newSheet').click();
    await page.locator('.modal input[name="title"]').fill('Klein ' + tag);
    await page.locator('.modal button[type="submit"]').click();
    await page.waitForFunction(() => window.__baudoku.draw);
    const at = (nx, ny) => page.evaluate(([x, y]) => window.__baudoku.draw.clientPoint(x, y), [nx, ny]);
    const gesture = async (pts) => {
      const c = page.locator('#drawCanvas');
      const fire = (type, p) => c.dispatchEvent(type, { clientX: p.x, clientY: p.y, pointerId: 1, pointerType: 'touch', bubbles: true, button: 0, buttons: type === 'pointerup' ? 0 : 1 });
      await fire('pointerdown', pts[0]);
      for (const p of pts.slice(1)) await fire('pointermove', p);
      await fire('pointerup', pts[pts.length - 1]);
    };
    await page.locator('#draw-symbols').click();
    for (const name of ['Ablauf', 'Lüfter', 'Kamin']) {
      await page.locator('#symbolBar button', { hasText: name }).scrollIntoViewIfNeeded();
      await page.locator('#symbolBar button', { hasText: name }).click();
    }
    const sizes = await page.evaluate(() => Object.fromEntries(window.__baudoku.draw.shapes().map((s) => [s.kind, s.d])));
    assert.equal(sizes.gully, 0.018, tag);
    assert.equal(sizes.luefter, 0.018, tag);
    assert.equal(sizes.kamin, 0.035, tag);
    const gully = await page.evaluate(() => window.__baudoku.draw.shapes().find((s) => s.kind === 'gully'));
    const center = await at(gully.x, gully.y);
    await gesture([{ x: center.x + 30, y: center.y }, { x: center.x + 70, y: center.y }]);
    const shifted = await page.evaluate(() => window.__baudoku.draw.shapes().find((s) => s.kind === 'gully'));
    assert.ok(shifted.x > gully.x + 0.04, tag + ' treffer ' + shifted.x);
    assert.equal(shifted.d, 0.018, tag);
    if (tag === '390') await page.screenshot({ path: join(art, 'baudoku-gully-nachher-390.png') });
    if (tag === '820') await page.screenshot({ path: join(art, 'baudoku-gully-nachher-820.png') });
    const before = sizes.luefter;
    await page.locator('#symbolBar button', { hasText: 'Lüfter' }).click();
    await page.locator('#btn-symbol-size').click();
    const slider = await page.locator('#sym-size');
    assert.equal(await slider.getAttribute('min'), '18', tag);
    for (let i = 0; i < 4; i++) await page.locator('#sym-bigger').click();
    await page.waitForFunction((d) => window.__baudoku.draw.shapes().filter((s) => s.kind === 'luefter').some((s) => s.d > d), before);
    if (tag === '390') await page.screenshot({ path: join(art, 'baudoku-luefter-gross-390.png') });
    await page.locator('#sym-done').click();
    await page.waitForFunction(() => document.querySelector('#symbolSize').hidden);
    const kept = await page.evaluate(() => window.__baudoku.draw.shapes().find((s) => s.kind === 'gully').d);
    assert.equal(kept, 0.018, tag);
    assert.deepEqual(errors, []);
    await page.close();
  }
} finally {
  await browser.close();
  child.kill();
}
