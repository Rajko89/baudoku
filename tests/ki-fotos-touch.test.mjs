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
const port = 8951;
const serveRoot = '/tmp/baudoku-serve-ki-fotos';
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
  await locator.evaluate((el) => el.scrollIntoView({ block: 'center', inline: 'nearest' }));
  const box = await locator.boundingBox();
  assert.ok(box && box.height >= 40, 'Tippziel zu klein');
  await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2);
}
async function klick(page, locator, pointer) {
  if (pointer === 'touch') await tippen(page, locator);
  else await locator.click();
}

try {
  for (const [tag, viewport, pointer] of [
    ['390', { width: 390, height: 844 }, 'touch'],
    ['820', { width: 820, height: 1180 }, 'touch'],
    ['1366', { width: 1366, height: 900 }, 'mouse'],
  ]) {
    const page = await browser.newPage({ viewport, locale: 'de-DE', hasTouch: pointer === 'touch', isMobile: pointer === 'touch' });
    const errors = [];
    page.on('pageerror', (e) => errors.push(String(e)));
    page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
    let gesendet = 0;
    await page.route('https://generativelanguage.googleapis.com/**', async (route) => {
      const body = route.request().postData() || '';
      gesendet = (body.match(/inline_data/g) || []).length;
      const text = body.includes('Erkenne die Dachform') || body.includes('allen Ansichten')
        ? JSON.stringify({ dachform: 'satteldach', verhaeltnis: { laenge: 1.5, breite: 1 }, aufbauten: [{ typ: 'ablauf', x: 0.2, y: 0.8, beschreibung: 'Ablauf', konfidenz: 0.8 }, { typ: 'rwa', x: 0.5, y: 0.4, beschreibung: 'RWA', konfidenz: 0.7 }] })
        : JSON.stringify({ aufbauten: [{ typ: 'regenfallrohr', x: 0.1, y: 0.9, beschreibung: 'Fallrohr', konfidenz: 0.8 }] });
      await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ candidates: [{ content: { parts: [{ text }] } }] }) });
    });
    if (pointer === 'touch') await arm(page);
    await page.goto(base);
    await page.evaluate(() => localStorage.setItem('baudoku-ki', JSON.stringify({ key: 'test-key-lokal', model: 'gemini-3.5-flash-lite' })));
    await page.locator('button', { hasText: 'Neues Projekt' }).click();
    await page.locator('input[name="name"]').fill('KI Fotos ' + tag);
    await page.locator('button', { hasText: 'Speichern' }).click();
    await page.waitForFunction(() => /\/p\//.test(location.hash));
    const pid = await page.evaluate(() => location.hash.split('/')[2].split('?')[0]);
    await page.evaluate(async (projectId) => {
      for (let i = 1; i <= 6; i++) {
        const c = document.createElement('canvas');
        c.width = 64; c.height = 48;
        const g = c.getContext('2d');
        g.fillStyle = i % 2 ? '#789' : '#9a8';
        g.fillRect(0, 0, 64, 48);
        const blob = await new Promise((r) => c.toBlob(r, 'image/jpeg', 0.85));
        await window.__baudoku.db.put('photos', {
          id: 'ph-' + projectId + '-' + i, projectId, created: Date.now() + i, time: Date.now() + i, timeKind: 'import',
          source: 'gallery', caption: 'Foto ' + i, original: blob, stamped: blob, thumb: blob,
          width: 64, height: 48, measure: { items: [] },
        });
      }
    }, pid);
    await page.goto(base + '#/ki-skizze/' + pid);
    await page.locator('#kiLos').waitFor();
    assert.match(await page.locator('main').innerText(), /1 bis 12 Fotos/);
    const fotos = page.locator('[data-foto]');
    assert.equal(await fotos.count(), 6, tag);
    for (let i = 0; i < 6; i++) await klick(page, fotos.nth(i), pointer);
    await page.waitForFunction(() => document.querySelector('#kiDateiStand')?.textContent.includes('6 / 12'));
    assert.match(await page.locator('#kiDateiStand').innerText(), /6 \/ 12 Fotos gewählt/);
    if (tag === '390') {
      await page.evaluate(() => { const t = document.querySelector('#toast'); if (t) t.style.display = 'none'; });
      await page.screenshot({ path: join(art, 'baudoku-ki-fotos-390.png') });
    }
    await klick(page, page.locator('#kiLos'), pointer);
    await page.locator('#kiBauen').waitFor();
    assert.equal(gesendet, 6, tag + ' gesendete Bilder');
    const vorschau = await page.locator('#kiPrev').innerText();
    assert.match(vorschau, /Ablauf/);
    assert.match(vorschau, /RWA Lichtkuppel/);
    await klick(page, page.locator('#kiBauen'), pointer);
    await page.waitForFunction(() => window.__baudoku.draw && window.__baudoku.draw.shapes().some((s) => s.kind === 'gully') && window.__baudoku.draw.shapes().some((s) => s.kind === 'rwa'));
    assert.deepEqual(errors, [], tag + ' ' + errors.join(' | '));
    await page.close();
  }
  console.log('ki-fotos-touch ok');
} finally {
  await browser.close();
  child.kill();
}
