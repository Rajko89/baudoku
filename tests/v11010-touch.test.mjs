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
const port = 9030;
const serveRoot = '/tmp/baudoku-serve-v11010';
mkdirSync(serveRoot, { recursive: true });
rmSync(join(serveRoot, 'baudoku'), { recursive: true, force: true });
symlinkSync(root, join(serveRoot, 'baudoku'));
const child = spawn('python3', ['-m', 'http.server', String(port), '--bind', '127.0.0.1'], { cwd: serveRoot, stdio: 'ignore' });
const base = `http://127.0.0.1:${port}/baudoku/`;
await new Promise((r) => setTimeout(r, 250));
const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', headless: true, args: ['--no-sandbox', '--disable-dev-shm-usage'] });

try {
  for (const [tag, viewport, pointer] of [
    ['390', { width: 390, height: 844 }, 'touch'],
    ['820', { width: 820, height: 1180 }, 'touch'],
    ['1366', { width: 1366, height: 900 }, 'mouse'],
  ]) {
    const page = await browser.newPage({ viewport, locale: 'de-DE', hasTouch: pointer === 'touch', serviceWorkers: 'block' });
    const errors = [];
    page.on('pageerror', (e) => errors.push(String(e)));
    await page.goto(base);
    await page.locator('button', { hasText: 'Neues Projekt' }).click();
    await page.locator('input[name="name"]').fill('Nachtest ' + tag);
    await page.locator('input[name="adresse"]').fill('Sehr lange Beispielstraße 12, 12345 Musterstadt am langen Fluss');
    await page.locator('#pf button[type="submit"]').click();
    await page.waitForFunction(() => /#\/p\//.test(location.hash));
    const pid = await page.evaluate(() => location.hash.split('/')[2].split('?')[0]);
    const umbruch = await page.locator('.hdr .sub').evaluate((el) => getComputedStyle(el).whiteSpace);
    assert.equal(umbruch, 'normal', tag);
    await page.goto(base + '#/aufmass/' + pid + '/flach-rechteck');
    await page.locator('#aufmassblatt input[name="trauflaenge"]').fill('10');
    await page.locator('#aufmassblatt input[name="breite"]').fill('8');
    await page.locator('#aufmassblatt input[name="ueberstand"]').fill('0,5');
    await page.locator('#aufmassblatt input[name="ueberstand"]').dispatchEvent('input');
    await page.waitForFunction(() => (document.querySelector('#aufKennz')?.innerText || '').includes('99,00'));
    await page.locator('#aufmassblatt button[type="submit"]').click();
    await page.waitForFunction(() => window.__baudoku.draw);
    await page.locator('#faceInfo').waitFor();
    await page.locator('#draw-help').waitFor();
    await page.locator('#draw-pan').waitFor();
    await page.locator('#draw-photo-add').waitFor();
    if (tag === '390') await page.screenshot({ path: join(art, 'v11010-editor-390.png') });
    const sheetId = await page.evaluate(() => location.hash.split('/')[2]);
    await page.goto(base + '#/p/' + pid + '?tab=export');
    const exportText = await page.locator('#tab').innerText();
    assert.match(exportText, /Flächenskizzen und Rechenwege \(0\)/, tag);
    assert.match(exportText, /Freie Skizzen \(0\)/, tag);
    await page.evaluate(async (id) => {
      await window.__baudoku.db.put('sheets', {
        id: 'flaeche-' + id, projectId: id, title: 'Flächenskizze', aufmassPos: true,
        created: Date.now(), updated: Date.now(), strokes: [], width: 1000, height: 1400,
        doc: { next: 1, nodes: [], edges: [], strokes: [], texts: [], rights: [], parallels: [], seq: [], chains: [], shapes: [] },
      });
    }, pid);
    await page.goto(base + '#/p/' + pid + '?tab=sketches');
    await page.goto(base + '#/p/' + pid + '?tab=export');
    await page.locator('text=Flächenskizzen und Rechenwege (1)').waitFor();
    assert.match(await page.locator('#tab').innerText(), /Flächenskizzen und Rechenwege \(1\)/);
    assert.match(await page.locator('#tab').innerText(), /Freie Skizzen \(0\)/);
    if (tag === '390') await page.locator('#tab').screenshot({ path: join(art, 'v11010-export-zaehler-390.png') });
    await page.goto(base + '#/aufmass/' + pid + '/pultdach');
    await page.locator('#tab3d').click();
    await page.locator('#auf3d').waitFor();
    const yaw = await page.evaluate(() => window.__baudoku.modell3d && window.__baudoku.draw3d?.kamera?.().yaw);
    if (tag === '390') await page.locator('#auf3d').screenshot({ path: join(art, 'v11010-pultdach-3d-390.png') });
    void yaw;
    await page.goto(base + '#/sheet/' + sheetId);
    await page.waitForFunction(() => window.__baudoku.draw);
    const kante = await page.evaluate(() => window.__baudoku.draw.faces().map((f) => f.text).join(' '));
    assert.match(kante, /m²/, tag);
    if (tag === '390') {
      await page.evaluate(async (id) => {
        await window.__baudoku.db.put('sheets', {
          id: 'kataster-' + id, projectId: id, title: 'Kataster', created: Date.now(), updated: Date.now(), strokes: [], width: 1000, height: 1000,
          doc: { next: 4, skipFaces: true, katasterNaeherung: true, scale: { metersPerNorm: 20 }, nodes: [{ id: 'a', x: 0.2, y: 0.3 }, { id: 'b', x: 0.8, y: 0.3 }], edges: [{ id: 'e', a: 'a', b: 'b', measure: { value: 12.4, unit: 'm' }, label: 'a' }], strokes: [], texts: [], rights: [], parallels: [], seq: [], chains: [], shapes: [] },
        });
      }, pid);
      await page.goto(base + '#/sheet/kataster-' + pid);
      await page.waitForFunction(() => window.__baudoku.draw);
      await page.locator('#drawCanvas').screenshot({ path: join(art, 'v11010-kataster-masse-390.png') });
    }
    assert.equal(errors.length, 0, tag + ' ' + errors.join(' | '));
    await page.close();
  }
  console.log('v11010-touch ok');
} finally {
  await browser.close();
  child.kill();
}
