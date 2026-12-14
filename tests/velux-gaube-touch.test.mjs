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
const port = 8893;
const serveRoot = '/tmp/baudoku-serve-vg';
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
  return client;
}
async function tippe(page, selector, pointer) {
  const el = page.locator(selector).first();
  await el.scrollIntoViewIfNeeded();
  const box = await el.boundingBox();
  if (!box) throw new Error('kein Treffer ' + selector);
  const x = box.x + box.width / 2, y = box.y + box.height / 2;
  if (pointer === 'touch') await page.touchscreen.tap(x, y);
  else await page.mouse.click(x, y);
}
async function zug(page, client, pts, pointer) {
  if (pointer === 'touch') {
    const punkt = (p) => ({ x: Math.round(p.x), y: Math.round(p.y), id: 1 });
    await client.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [punkt(pts[0])] });
    for (let i = 1; i < pts.length; i++) await client.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [punkt(pts[i])] });
    await client.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  } else if (pts.length === 1) {
    await page.mouse.click(pts[0].x, pts[0].y);
  } else {
    await page.mouse.move(pts[0].x, pts[0].y);
    await page.mouse.down();
    for (let i = 1; i < pts.length; i++) await page.mouse.move(pts[i].x, pts[i].y);
    await page.mouse.up();
  }
}
function at(page, nx, ny) {
  return page.evaluate(([x, y]) => window.__baudoku.draw.clientPoint(x, y), [nx, ny]);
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
    const client = pointer === 'touch' ? await arm(page) : null;
    await page.goto(base);
    await page.locator('button', { hasText: 'Neues Projekt' }).click();
    await page.locator('input[name="name"]').fill('VG ' + tag);
    await page.locator('#pf button[type="submit"]').click();
    await page.locator('button[data-tab="sketches"]').click();
    await page.locator('#newSheet').click();
    await page.locator('.modal input[name="title"]').fill('VG ' + tag);
    await page.locator('.modal button[type="submit"]').click();
    await page.waitForFunction(() => window.__baudoku.draw && document.querySelector('#drawCanvas')?.getBoundingClientRect().height > 80);
    await tippe(page, '#draw-symbols', pointer);
    const velux = page.locator('#symbolBar button', { hasText: 'VELUX Fenster' });
    const gaube = page.locator('#symbolBar button', { hasText: 'Gaube' });
    await velux.scrollIntoViewIfNeeded();
    if (tag === '390') await page.screenshot({ path: join(art, 'baudoku-velux-gaube-menu.png') });
    await tippe(page, '#symbolBar button >> text=VELUX Fenster', pointer);
    await page.waitForFunction(() => window.__baudoku.draw.shapes().some((s) => s.kind === 'velux'));
    await tippe(page, '#symbolBar button >> text=Gaube', pointer);
    await page.waitForFunction(() => window.__baudoku.draw.shapes().some((s) => s.kind === 'gaube'));
    const angelegt = await page.evaluate(() => window.__baudoku.draw.shapes().map((s) => ({ kind: s.kind, d: s.d, text: s.text })));
    assert.deepEqual(angelegt, [
      { kind: 'velux', d: 0.035, text: 'VELUX Fenster' },
      { kind: 'gaube', d: 0.035, text: 'Gaube' },
    ], tag);
    const von = await at(page, 0.16, 0.2);
    const nach = await at(page, 0.4, 0.45);
    const schritte = [];
    for (let i = 0; i <= 8; i++) schritte.push({ x: von.x + (nach.x - von.x) * i / 8, y: von.y + (nach.y - von.y) * i / 8 });
    await zug(page, client, schritte, pointer);
    await page.waitForFunction(() => {
      const s = window.__baudoku.draw.shapes().find((z) => z.kind === 'velux');
      return s && Math.hypot(s.x - 0.4, s.y - 0.45) < 0.12;
    });
    const vorher = await page.evaluate(() => window.__baudoku.draw.shapes().find((s) => s.kind === 'velux').d);
    await tippe(page, '#btn-symbol-size', pointer);
    await tippe(page, '#sym-bigger', pointer);
    await page.waitForFunction((d) => window.__baudoku.draw.shapes().find((s) => s.kind === 'velux').d > d, vorher);
    await tippe(page, '#btn-erase-shape', pointer);
    await page.waitForFunction(() => !window.__baudoku.draw.shapes().some((s) => s.kind === 'velux'));
    await tippe(page, '#draw-undo', pointer);
    await page.waitForFunction(() => window.__baudoku.draw.shapes().some((s) => s.kind === 'velux') && window.__baudoku.draw.shapes().some((s) => s.kind === 'gaube'));
    await page.evaluate(() => { const t = document.querySelector('#toast'); if (t) t.style.display = 'none'; });
    await tippe(page, '#draw-fold', pointer);
    await page.waitForFunction(() => document.querySelector('.draw-tools').hidden);
    if (tag === '390' || tag === '1366') await page.screenshot({ path: join(art, `baudoku-velux-gaube-skizze-${tag}.png`) });
    assert.deepEqual(errors, [], tag + ' ' + errors.join(' | '));
    await page.close();
  }
} finally {
  await browser.close();
  child.kill();
}
