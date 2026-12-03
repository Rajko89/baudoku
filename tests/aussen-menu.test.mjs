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
const port = 8891;
const serveRoot = '/tmp/baudoku-serve-aussen';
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
async function tippen(page, locator) {
  await locator.scrollIntoViewIfNeeded();
  const box = await locator.boundingBox();
  assert.ok(box && box.height >= 44);
  await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2);
  await page.waitForTimeout(150);
}
async function zug(page, pts, pointer) {
  const c = page.locator('#drawCanvas');
  const fire = (type, p) => c.dispatchEvent(type, { clientX: p.x, clientY: p.y, pointerId: 1, pointerType: pointer, bubbles: true, button: 0, buttons: type === 'pointerup' ? 0 : 1 });
  await fire('pointerdown', pts[0]);
  for (let i = 1; i < pts.length; i++) await fire('pointermove', pts[i]);
  await fire('pointerup', pts[pts.length - 1]);
}
async function blatt(page, name) {
  await page.goto(base);
  await page.locator('button', { hasText: 'Neues Projekt' }).click();
  await page.locator('input[name="name"]').fill(name);
  await page.locator('#pf button[type="submit"]').click();
  await page.locator('button[data-tab="sketches"]').click();
  const pid = await page.evaluate(() => location.hash.split('/')[2].split('?')[0]);
  await page.locator('#newSheet').click();
  await page.locator('.modal input[name="title"]').fill(name);
  await page.locator('.modal button[type="submit"]').click();
  await page.waitForFunction(() => window.__baudoku.draw && document.querySelector('#drawCanvas')?.getBoundingClientRect().height > 80);
  return pid;
}
function at(page, nx, ny) {
  return page.evaluate(([x, y]) => window.__baudoku.draw.clientPoint(x, y), [nx, ny]);
}
async function flaeche(page, pointer) {
  const box = [[0.22, 0.28], [0.78, 0.28], [0.78, 0.62], [0.22, 0.62]];
  await page.locator('#draw-line').click();
  for (let i = 0; i < box.length; i++) {
    const a = box[i], b = box[(i + 1) % box.length];
    await zug(page, [await at(page, a[0], a[1]), await at(page, b[0], b[1])], pointer);
  }
  const ends = await page.evaluate(() => window.__baudoku.draw.edgeEnds());
  if (ends.length < 4) throw new Error('Umriss ' + JSON.stringify(ends));
  for (const e of ends) {
    await page.locator('#draw-measure').click();
    await zug(page, [await at(page, (e.x1 + e.x2) / 2, (e.y1 + e.y2) / 2)], pointer);
    await page.locator('#drawForm').waitFor({ state: 'visible', timeout: 5000 });
    await page.locator('#drawInput').fill('6,00');
    await page.locator('#drawForm button[type="submit"]').click();
    await page.locator('#drawForm').waitFor({ state: 'hidden' });
  }
  const labels = await page.evaluate(() => window.__baudoku.draw.measureLabels());
  assert.ok(labels.length >= 4, JSON.stringify(labels));
  assert.ok(labels.every((l) => l.inside === false), JSON.stringify(labels));
}

try {
  for (const [tag, viewport, pointer] of [
    ['390', { width: 390, height: 844 }, 'touch'],
    ['820', { width: 820, height: 1180 }, 'touch'],
    ['1366', { width: 1366, height: 768 }, 'mouse'],
    ['1920', { width: 1920, height: 1080 }, 'mouse'],
  ]) {
    const page = await browser.newPage({ viewport, locale: 'de-DE', hasTouch: true, isMobile: pointer === 'touch' });
    const errors = [];
    page.on('pageerror', (e) => errors.push(String(e)));
    if (pointer === 'touch') await arm(page);
    const pid = await blatt(page, 'Aussen ' + tag);
    if (tag === '390') {
      await page.screenshot({ path: join(art, 'baudoku-menu-nachher-390.png') });
      if (pointer === 'touch') await tippen(page, page.locator('#draw-symbols'));
      else await page.locator('#draw-symbols').click();
      await page.locator('#symbolBar').waitFor();
      await page.screenshot({ path: join(art, 'baudoku-menu-symbole-390.png') });
      await page.locator('#draw-line').click();
    }
    await flaeche(page, pointer);
    if (tag === '390') {
      if (await page.locator('#symbolBar').isHidden()) {
        if (pointer === 'touch') await tippen(page, page.locator('#draw-symbols'));
        else await page.locator('#draw-symbols').click();
      }
      const sek = page.locator('#symbolBar button', { hasText: 'Sekurant' });
      if (pointer === 'touch') await tippen(page, sek);
      else await sek.click();
      const placed = await page.evaluate(() => window.__baudoku.draw.shapes().find((s) => s.kind === 'sekurant'));
      assert.equal(placed.d, 0.018);
      await page.screenshot({ path: join(art, 'baudoku-sekurant-klein-390.png') });
    }
    await page.evaluate(() => { const t = document.querySelector('#toast'); if (t) t.remove(); });
    await page.screenshot({ path: join(art, `baudoku-mass-aussen-${tag}.png`) });
    await page.evaluate(async (projectId) => {
      await window.__baudoku.db.put('sheets', {
        id: 'alt-' + projectId, projectId, title: 'Alt', width: 1000, height: 1400, created: 1, updated: 1, strokes: [],
        doc: { next: 4, nodes: [], edges: [], strokes: [], texts: [], rights: [], parallels: [], seq: [], chains: [], shapes: [
          { id: 'a', kind: 'arrow', x: 0.2, y: 0.2, x2: 0.5, y2: 0.2, color: '#111', text: 'alt' },
          { id: 'r', kind: 'rect', x: 0.2, y: 0.4, w: 0.2, h: 0.12, color: '#111' },
          { id: 'c', kind: 'circle', x: 0.6, y: 0.5, d: 0.12, color: '#111' },
        ], markers: [{ id: 'm', x: 0.4, y: 0.7, n: 1, note: 'alt' }] },
      });
    }, pid);
    if (tag === '390') {
      await page.locator('#drawBack').click();
      await page.locator('#sheetList .t', { hasText: 'Alt' }).click();
      await page.waitForFunction(() => window.__baudoku.draw && window.__baudoku.draw.shapes().length === 3);
      const kinds = await page.evaluate(() => ({
        shapes: window.__baudoku.draw.shapes().map((s) => s.kind),
        markers: window.__baudoku.draw.markers().length,
      }));
      assert.deepEqual(kinds.shapes.sort(), ['arrow', 'circle', 'rect']);
      assert.equal(kinds.markers, 1);
    }
    assert.deepEqual(errors, [], tag);
    await page.close();
  }
} finally {
  await browser.close();
  child.kill();
}
