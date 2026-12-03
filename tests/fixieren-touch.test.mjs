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
const port = 8894;
const serveRoot = '/tmp/baudoku-serve-fix';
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
  await page.evaluate(() => localStorage.setItem('baudoku-ink', JSON.stringify({ color: '#2b8a3e', width: 0.018 })));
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
    await blatt(page, 'Fix ' + tag);
    await page.locator('#draw-line').click();
    const box = [[0.25, 0.32], [0.75, 0.32], [0.75, 0.62], [0.25, 0.62]];
    for (let i = 0; i < box.length; i++) {
      const a = box[i], b = box[(i + 1) % box.length];
      await zug(page, [await at(page, a[0], a[1]), await at(page, b[0], b[1])], pointer);
    }
    const gezeichnet = await page.evaluate(() => window.__baudoku.draw.edgeEnds());
    if (gezeichnet.length < 4) throw new Error(tag + ' Umriss ' + JSON.stringify(gezeichnet));
    assert.ok(gezeichnet.every((e) => e.color === '#111111'), tag + ' ' + gezeichnet.map((e) => e.color).join(','));
    if (tag === '390') await page.screenshot({ path: join(art, 'baudoku-schwarz-390.png') });
    await page.locator('#draw-lock').click();
    await zug(page, [await at(page, 0.5, 0.47)], pointer);
    await page.waitForFunction(() => window.__baudoku.draw.fixedCount() >= 4);
    const vorher = await page.evaluate(() => window.__baudoku.draw.edgeEnds().map((e) => [e.x1, e.y1, e.x2, e.y2]));
    await page.locator('#draw-pen').click();
    await zug(page, [await at(page, 0.38, 0.4), await at(page, 0.48, 0.5), await at(page, 0.62, 0.44)], pointer);
    await page.waitForFunction(() => window.__baudoku.draw.strokes().some((s) => s.tool === 'pen'));
    if (await page.locator('#symbolBar').isHidden()) await page.locator('#draw-symbols').click();
    await page.locator('#symbolBar button', { hasText: 'Sekurant' }).click();
    await zug(page, [await at(page, 0.55, 0.48)], pointer);
    await page.waitForFunction(() => window.__baudoku.draw.shapes().some((s) => s.kind === 'sekurant' && s.x > 0.4 && s.y > 0.4));
    await page.locator('#draw-line').click();
    await zug(page, [await at(page, 0.25, 0.32), await at(page, 0.1, 0.2)], pointer);
    const nachher = await page.evaluate(() => window.__baudoku.draw.edgeEnds().map((e) => [e.x1, e.y1, e.x2, e.y2]));
    assert.ok(nachher.length >= vorher.length, tag);
    assert.deepEqual(nachher.slice(0, vorher.length), vorher, tag);
    assert.equal(await page.evaluate(() => window.__baudoku.draw.fixedCount()), 4, tag);
    await page.evaluate(() => { const t = document.querySelector('#toast'); if (t) t.remove(); });
    await page.screenshot({ path: join(art, `baudoku-fixiert-${tag}.png`) });
    await page.locator('#draw-undo').click();
    await page.waitForFunction((n) => window.__baudoku.draw.edges() === n, vorher.length);
    assert.deepEqual(errors, [], tag);
    await page.close();
  }
} finally {
  await browser.close();
  child.kill();
}
