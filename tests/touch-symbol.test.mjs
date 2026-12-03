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
const port = 8874;
const serveRoot = '/tmp/baudoku-serve-touch-symbol';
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

async function armTouch(page) {
  const client = await page.context().newCDPSession(page);
  await client.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
  await page.evaluate(() => {
    window.__ptr = [];
    document.addEventListener('pointerdown', (e) => window.__ptr.push(e.pointerType), true);
  });
  return client;
}
async function touchPoint(client, type, x, y) {
  await client.send('Input.dispatchTouchEvent', {
    type,
    touchPoints: type === 'touchEnd' ? [] : [{ x: Math.round(x), y: Math.round(y) }],
  });
}
async function touchDrag(client, from, to) {
  await touchPoint(client, 'touchStart', from.x, from.y);
  for (let i = 1; i <= 8; i++) {
    await touchPoint(client, 'touchMove', from.x + (to.x - from.x) * i / 8, from.y + (to.y - from.y) * i / 8);
  }
  await touchPoint(client, 'touchEnd');
}

try {
  for (const [tag, viewport] of [['390', { width: 390, height: 844 }], ['820', { width: 820, height: 1180 }]]) {
    const page = await browser.newPage({ viewport, locale: 'de-DE', hasTouch: true, isMobile: true, deviceScaleFactor: 2 });
    const errors = [];
    page.on('pageerror', (e) => errors.push(String(e)));
    const client = await armTouch(page);
    await page.goto(base);
    await page.evaluate(() => {
      window.__ptr = [];
      document.addEventListener('pointerdown', (e) => window.__ptr.push(e.pointerType), true);
    });
    assert.match(await page.locator('.hdr .sub').innerText(), /1\.8\.9/);
    await page.locator('button', { hasText: 'Neues Projekt' }).click();
    await page.locator('input[name="name"]').fill('Touch ' + tag);
    await page.locator('#pf button[type="submit"]').click();
    await page.locator('button[data-tab="sketches"]').click();
    await page.locator('#newSheet').click();
    await page.locator('.modal input[name="title"]').fill('Touch ' + tag);
    await page.locator('.modal button[type="submit"]').click();
    await page.waitForFunction(() => window.__baudoku.draw && document.querySelector('#drawCanvas')?.getBoundingClientRect().height > 80);
    assert.match(await page.locator('#drawVer').innerText(), /1\.8\.9/);
    const at = (nx, ny) => page.evaluate(([x, y]) => window.__baudoku.draw.clientPoint(x, y), [nx, ny]);
    await page.locator('#draw-symbols').click();
    const kaminBtn = page.locator('#symbolBar button', { hasText: 'Kamin' });
    await kaminBtn.scrollIntoViewIfNeeded();
    const kamin = await kaminBtn.boundingBox();
    await page.evaluate(() => { window.__ptr = []; window.__clicks = 0; document.addEventListener('click', () => { window.__clicks++; }, true); });
    await page.touchscreen.tap(kamin.x + kamin.width / 2, kamin.y + kamin.height / 2);
    await page.waitForTimeout(250);
    const probe = await page.evaluate(() => ({ ptr: window.__ptr, clicks: window.__clicks, n: window.__baudoku.draw.shapes().length }));
    if (!probe.n) throw new Error('Kamin nicht gesetzt ' + JSON.stringify({ probe, kamin }));
    assert.equal(await page.locator('#symbolSize').isHidden(), true, tag + ' nach platzieren');
    const start = await page.evaluate(() => window.__baudoku.draw.shapes().find((s) => s.kind === 'kamin'));
    const from = await at(start.x, start.y);
    const to = await at(Math.min(0.9, start.x + 0.18), start.y);
    await page.evaluate(() => { window.__ptr = []; });
    await touchDrag(client, from, to);
    const types = await page.evaluate(() => window.__ptr);
    const moved = await page.evaluate(() => window.__baudoku.draw.shapes().find((s) => s.kind === 'kamin'));
    if (!types.includes('touch')) throw new Error(JSON.stringify({ tag, types, from, to, start, moved }));
    assert.ok(moved.x > start.x + 0.08, tag + ' x ' + start.x + ' -> ' + moved.x);
    assert.equal(await page.locator('#symbolSize').isHidden(), true, tag + ' nach ziehen');
    await page.evaluate(({ x, y }) => {
      const el = document.elementFromPoint(x, y);
      el?.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, clientX: x, clientY: y }));
    }, to);
    await touchPoint(client, 'touchStart', to.x, to.y);
    await touchPoint(client, 'touchEnd');
    await page.waitForTimeout(80);
    assert.equal(await page.locator('#symbolSize').isHidden(), true, tag + ' nach doppel-tap und click');
    if (tag === '390') await page.screenshot({ path: join(art, 'baudoku-touch-ziehen-390.png') });
    const groesse = await page.locator('#btn-symbol-size').boundingBox();
    assert.ok(groesse && groesse.height >= 44, tag);
    await page.waitForTimeout(600);
    await page.touchscreen.tap(groesse.x + groesse.width / 2, groesse.y + groesse.height / 2);
    await page.locator('#symbolSize').waitFor();
    if (tag === '390') await page.screenshot({ path: join(art, 'baudoku-touch-groesse-390.png') });
    const fertig = await page.locator('#sym-done').boundingBox();
    await page.touchscreen.tap(fertig.x + fertig.width / 2, fertig.y + fertig.height / 2);
    await page.waitForFunction(() => document.querySelector('#symbolSize').hidden);
    if (tag === '820') await page.screenshot({ path: join(art, 'baudoku-touch-ziehen-820.png') });
    assert.deepEqual(errors, []);
    await client.detach();
    await page.close();
  }
} finally {
  await browser.close();
  child.kill();
}
