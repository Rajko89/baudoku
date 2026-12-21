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
const port = 8933;
const serveRoot = '/tmp/baudoku-serve-ki';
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

const antwortAufbauten = {
  candidates: [{ content: { parts: [{ text: JSON.stringify({
    aufbauten: [
      { typ: 'velux', x: 0.3, y: 0.35, beschreibung: 'Fenster links', konfidenz: 0.9 },
      { typ: 'velux', x: 0.6, y: 0.35, beschreibung: 'Fenster rechts', konfidenz: 0.8 },
      { typ: 'kamin', x: 0.5, y: 0.5, beschreibung: 'Schornstein', konfidenz: 0.85 },
      { typ: 'gaube', x: 0.45, y: 0.7, beschreibung: 'Gaube', konfidenz: 0.7 },
    ],
  }) }] } }],
};
const antwortSkizze = {
  candidates: [{ content: { parts: [{ text: JSON.stringify({
    dachform: 'satteldach',
    verhaeltnis: { laenge: 1.5, breite: 1 },
    aufbauten: [{ typ: 'kamin', x: 0.5, y: 0.45, beschreibung: 'Kamin', konfidenz: 0.8 }],
  }) }] } }],
};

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
    await page.route('https://generativelanguage.googleapis.com/**', async (route) => {
      const body = route.request().postData() || '';
      const payload = body.includes('Erkenne die Dachform') ? antwortSkizze : body.includes('Antworte nur mit diesem JSON') ? { candidates: [{ content: { parts: [{ text: '{"ok":true}' }] } }] } : antwortAufbauten;
      await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(payload) });
    });
    if (pointer === 'touch') await arm(page);
    await page.goto(base);
    await page.locator('button[aria-label="Einstellungen"]').click();
    await page.locator('#kiKey').waitFor();
    await page.locator('#kiKey').fill('test-key-lokal');
    await klick(page, page.locator('#kiSave'), pointer);
    await page.evaluate(() => { const t = document.querySelector('#toast'); if (t) t.style.display = 'none'; });
    await klick(page, page.locator('#kiTest'), pointer);
    await page.waitForFunction(() => document.querySelector('#kiMsg')?.textContent.includes('erfolgreich'));
    if (tag === '390') {
      await page.evaluate(() => { const t = document.querySelector('#toast'); if (t) t.style.display = 'none'; });
      await page.locator('#kiBox').screenshot({ path: join(art, 'baudoku-ki-einstellungen-390.png') });
    }
    await page.goto(base);
    await page.locator('button', { hasText: 'Neues Projekt' }).click();
    await page.locator('input[name="name"]').fill('KI ' + tag);
    await page.locator('button', { hasText: 'Speichern' }).click();
    await page.waitForFunction(() => /\/p\//.test(location.hash));
    const pid = await page.evaluate(() => location.hash.split('/')[2].split('?')[0]);
    await page.evaluate(async (projectId) => {
      const c = document.createElement('canvas');
      c.width = 80; c.height = 60;
      const g = c.getContext('2d');
      g.fillStyle = '#88a'; g.fillRect(0, 0, 80, 60);
      const blob = await new Promise((r) => c.toBlob(r, 'image/jpeg', 0.85));
      await window.__baudoku.db.put('photos', {
        id: 'ph-' + projectId, projectId, created: Date.now(), time: Date.now(), timeKind: 'import',
        source: 'gallery', caption: 'Dachfoto', original: blob, stamped: blob, thumb: blob,
        width: 80, height: 60, measure: { items: [] },
      });
    }, pid);
    await page.goto(base + '#/dachform/' + pid + '/satteldach');
    await page.locator('#dachmass button[type="submit"]').click();
    await page.waitForFunction(() => window.__baudoku.draw && window.__baudoku.draw.edges() >= 7);
    await page.locator('#draw-unfold').click().catch(() => {});
    await klick(page, page.locator('#draw-ki'), pointer);
    await page.locator('#kiLos').waitFor();
    await klick(page, page.locator('[data-foto]'), pointer);
    await klick(page, page.locator('#kiLos'), pointer);
    await page.locator('#kiPrev').waitFor();
    const prev = await page.locator('#kiPrev').innerText();
    assert.match(prev, /2× VELUX Fenster/);
    assert.match(prev, /1× Kamin/);
    assert.match(prev, /1× Gaube/);
    if (tag === '390') await page.screenshot({ path: join(art, 'baudoku-ki-vorschau-390.png') });
    await klick(page, page.locator('#kiUebernehmen'), pointer);
    await page.waitForFunction(() => window.__baudoku.draw && window.__baudoku.draw.shapes().length >= 4);
    const arten = await page.evaluate(() => window.__baudoku.draw.shapes().map((s) => s.kind).sort());
    assert.deepEqual(arten, ['gaube', 'kamin', 'velux', 'velux']);
    await page.goto(base + '#/p/' + pid + '?tab=sketches');
    await page.locator('#kiSkizze').waitFor();
    await klick(page, page.locator('#kiSkizze'), pointer);
    await page.locator('#kiLos').waitFor();
    await klick(page, page.locator('[data-foto]'), pointer);
    await klick(page, page.locator('#kiLos'), pointer);
    await page.locator('#kiBauen').waitFor();
    const vorschau = await page.locator('#kiPrev').innerText();
    assert.match(vorschau, /Satteldach/);
    assert.match(vorschau, /ohne gemessenen|Ohne Referenzmaß|Meterwerte/);
    assert.doesNotMatch(vorschau, /Maße fehlen/);
    await klick(page, page.locator('#kiBauen'), pointer);
    await page.waitForFunction(() => window.__baudoku.draw && window.__baudoku.draw.shapes().some((s) => s.kind === 'kamin'));
    const html = await page.locator('body').innerText();
    assert.doesNotMatch(html, /Maße fehlen/);
    if (tag === '390') {
      await page.locator('#draw-fold').click();
      await page.screenshot({ path: join(art, 'baudoku-ki-skizze-390.png') });
    }
    const keyImExport = await page.evaluate(async () => {
      const sheets = await window.__baudoku.db.all('sheets');
      return JSON.stringify(sheets).includes('test-key-lokal');
    });
    assert.equal(keyImExport, false, tag);
    assert.deepEqual(errors, [], tag + ' ' + errors.join(' | '));
    await page.close();
  }
  console.log('ki-touch ok');
} finally {
  await browser.close();
  child.kill();
}
