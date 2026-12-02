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
const port = 8864;
const serveRoot = '/tmp/baudoku-serve-loeschen';
mkdirSync(serveRoot, { recursive: true });
rmSync(join(serveRoot, 'baudoku'), { recursive: true, force: true });
symlinkSync(root, join(serveRoot, 'baudoku'));
const child = spawn('python3', ['-m', 'http.server', String(port), '--bind', '127.0.0.1'], { cwd: serveRoot, stdio: 'ignore' });
const base = `http://127.0.0.1:${port}/baudoku/`;
await new Promise((r) => setTimeout(r, 250));
const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', headless: true, args: ['--no-sandbox', '--disable-dev-shm-usage'] });

const houses = [
  [[0.08, 0.36], [0.28, 0.36], [0.28, 0.64], [0.08, 0.64]],
  [[0.44, 0.36], [0.62, 0.36], [0.62, 0.64], [0.44, 0.64]],
  [[0.78, 0.36], [0.93, 0.36], [0.93, 0.64], [0.78, 0.64]],
];

try {
  for (const [tag, viewport] of [['390', { width: 390, height: 844 }], ['820', { width: 820, height: 1180 }]]) {
    const page = await browser.newPage({ viewport, locale: 'de-DE', hasTouch: true });
    const errors = [];
    page.on('pageerror', (e) => errors.push(String(e)));
    await page.goto(base);
    await page.locator('button', { hasText: 'Neues Projekt' }).click();
    await page.locator('input[name="name"]').fill('Loeschen ' + tag);
    await page.locator('#pf button[type="submit"]').click();
    await page.locator('button[data-tab="sketches"]').click();
    await page.locator('#newSheet').click();
    await page.locator('.modal input[name="title"]').fill('Einheit ' + tag);
    await page.locator('.modal button[type="submit"]').click();
    await page.waitForFunction(() => window.__baudoku.draw && document.querySelector('#drawCanvas')?.getBoundingClientRect().height > 80);
    const at = (nx, ny) => page.evaluate(([x, y]) => window.__baudoku.draw.clientPoint(x, y), [nx, ny]);
    const gesture = async (pts) => {
      const c = page.locator('#drawCanvas');
      const fire = (type, p) => c.dispatchEvent(type, { clientX: p.x, clientY: p.y, pointerId: 1, pointerType: 'touch', bubbles: true, button: 0, buttons: type === 'pointerup' ? 0 : 1 });
      await fire('pointerdown', pts[0]);
      for (const p of pts.slice(1)) await fire('pointermove', p);
      await fire('pointerup', pts[pts.length - 1]);
    };
    const rect = async (pts) => {
      await page.locator('#draw-line').click();
      const loop = pts.concat([pts[0]]);
      for (let i = 0; i < loop.length - 1; i++) await gesture([await at(loop[i][0], loop[i][1]), await at(loop[i + 1][0], loop[i + 1][1])]);
    };
    for (const h of houses) await rect(h);
    await page.waitForFunction(() => window.__baudoku.draw.edges() === 12);
    if (tag === '390') await page.screenshot({ path: join(art, 'baudoku-loeschen-vorher-390.png') });
    await page.locator('#draw-erase').click();
    const erase = await page.locator('#draw-erase').boundingBox();
    assert.ok(erase && erase.height >= 44, tag + ' werkzeug');
    await gesture([await at(0.18, 0.36)]);
    await page.locator('#lineDelete').waitFor();
    const kill = await page.locator('#btn-erase-one').boundingBox();
    assert.ok(kill && kill.height >= 48, tag + ' knopf ' + JSON.stringify(kill));
    assert.ok(kill.y + kill.height <= viewport.height + 2, tag + ' im bild');
    await page.locator('#btn-erase-part').waitFor();
    if (tag === '390') await page.screenshot({ path: join(art, 'baudoku-loeschen-auswahl-390.png') });
    await page.locator('#btn-erase-one').click();
    await page.waitForFunction(() => window.__baudoku.draw.edges() === 11);
    await page.locator('#draw-undo').click();
    await page.waitForFunction(() => window.__baudoku.draw.edges() === 12);
    await gesture([await at(0.18, 0.36)]);
    await page.locator('#btn-erase-part').click();
    await page.waitForFunction(() => window.__baudoku.draw.edges() === 8);
    await gesture([await at(0.53, 0.36)]);
    await page.locator('#btn-erase-part').click();
    await page.waitForFunction(() => window.__baudoku.draw.edges() === 4);
    if (tag === '390') await page.screenshot({ path: join(art, 'baudoku-loeschen-nachher-390.png') });
    if (tag === '820') await page.screenshot({ path: join(art, 'baudoku-loeschen-nachher-820.png') });
    await page.locator('#draw-undo').click();
    await page.locator('#draw-undo').click();
    await page.waitForFunction(() => window.__baudoku.draw.edges() === 12);
    await page.locator('#btn-erase-run').click();
    await gesture([await at(0.85, 0.36)]);
    await page.waitForFunction(() => window.__baudoku.draw.edges() === 11);
    await page.locator('#draw-undo').click();
    await page.waitForFunction(() => window.__baudoku.draw.edges() === 12);
    assert.deepEqual(errors, []);
    await page.close();
  }
} finally {
  await browser.close();
  child.kill();
}
