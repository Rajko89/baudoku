import { createRequire } from 'node:module';
const require = createRequire('/tmp/baudoku-test/package.json');
const { chromium } = require('playwright-core');
import { spawn, execFileSync } from 'node:child_process';
import { mkdirSync, rmSync, symlinkSync, writeFileSync, readdirSync } from 'node:fs';
import assert from 'node:assert/strict';
import { join } from 'node:path';

const root = '/agent/repos/baudoku';
const art = '/opt/cursor/artifacts';
mkdirSync(art, { recursive: true });
const port = 8919;
const serveRoot = '/tmp/baudoku-serve-aufmass-pdf';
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
  assert.ok(box && box.height >= 44, 'Tippziel zu klein');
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
    if (pointer === 'touch') await arm(page);
    await page.goto(base);
    await page.locator('button', { hasText: 'Neues Projekt' }).click();
    await page.locator('input[name="name"]').fill('PDF 3D ' + tag);
    await page.locator('button', { hasText: 'Speichern' }).click();
    await page.waitForFunction(() => /\/p\//.test(location.hash));
    await page.locator('button[data-tab="sketches"]').click();
    await page.locator('#aufmassSkizze').waitFor();
    await klick(page, page.locator('#aufmassSkizze'), pointer);
    await klick(page, page.locator('.dach-karte', { hasText: 'Satteldach' }), pointer);
    await page.locator('#aufmassblatt').waitFor();
    await page.locator('#aufmassblatt input[name="trauflaenge"]').fill('12');
    await page.locator('#aufmassblatt input[name="breite"]').fill('8');
    await page.locator('#aufmassblatt input[name="sparren"]').fill('5,2');
    await page.locator('#aufmassblatt input[name="traufhoehe"]').fill('3');
    await page.locator('#aufmassblatt input[name="traufhoehe"]').blur();
    assert.equal(await page.locator('#auf3dTeil').evaluate((el) => el.hidden), true, tag + ' 3D-Tab blieb zu');
    await klick(page, page.locator('#aufmassblatt button[type="submit"]'), pointer);
    await page.waitForFunction(() => window.__baudoku.draw && window.__baudoku.draw.edges() >= 7);
    const pid = await page.evaluate(async () => {
      const sheets = await window.__baudoku.db.all('sheets');
      return sheets[0].projectId;
    });
    await page.evaluate(async (projectId) => {
      await window.__baudoku.db.put('sheets', {
        id: 'plain-' + projectId, projectId, created: Date.now() - 1000, updated: Date.now() - 1000,
        title: 'Leeres Vergleichsblatt', width: 1000, height: 1400, strokes: [],
        doc: { next: 2, nodes: [], edges: [], strokes: [], texts: [{ id: 'tx', x: 0.1, y: 0.15, text: 'Ohne Aufmaß' }], rights: [], parallels: [], seq: [], chains: [], shapes: [] },
      });
      await window.__baudoku.db.put('notes', {
        id: 'nt-' + projectId, projectId, created: Date.now(), updated: Date.now(), text: 'Notiz nach Skizze', photoId: null,
      });
    }, pid);
    await page.goto(base + '#/p/' + pid + '?tab=export');
    await page.locator('#mkPdf').waitFor();
    await page.locator('#oAm').uncheck();
    await page.locator('#oMi').uncheck();
    await klick(page, page.locator('#mkPdf'), pointer);
    await page.waitForFunction(() => window.__baudoku.lastPdf && window.__baudoku.lastPdf.size > 2000, null, { timeout: 30000 });
    const bytes = await page.evaluate(async () => Array.from(new Uint8Array(await window.__baudoku.lastPdf.arrayBuffer())));
    const pdfPath = `/tmp/baudoku-aufmass-pdf-${tag}.pdf`;
    writeFileSync(pdfPath, Buffer.from(bytes));
    const text = execFileSync('pdftotext', ['-layout', pdfPath, '-'], { encoding: 'utf8' });
    assert.match(text, /3D-Modell/);
    assert.match(text, /Schräg von vorne links/);
    assert.match(text, /Schräg von hinten rechts/);
    assert.match(text, /Dachform/);
    assert.match(text, /Satteldach/);
    assert.match(text, /Gesamtdachfläche/);
    assert.match(text, /Traufhöhe/);
    assert.match(text, /Firsthöhe/);
    assert.match(text, /Dachneigung/);
    assert.match(text, /3,00 m/);
    assert.match(text, /,/);
    assert.doesNotMatch(text, /Maße fehlen|Maß fehlt/);
    const sattel = text.indexOf('Satteldach');
    const modell = text.indexOf('3D-Modell');
    const notiz = text.indexOf('Notiz nach Skizze');
    const leer = text.indexOf('Leeres Vergleichsblatt');
    assert.equal((text.match(/3D-Modell/g) || []).length, 1, tag);
    assert.ok(sattel >= 0 && modell > sattel && leer > modell && notiz > leer, tag + ' Reihenfolge ' + JSON.stringify({ sattel, modell, leer, notiz }));
    assert.doesNotMatch(text.slice(leer, notiz), /3D-Modell|Gesamtdachfläche/);
    if (tag === '390') {
      const outDir = '/tmp/baudoku-aufmass-pdf-seiten';
      rmSync(outDir, { recursive: true, force: true });
      mkdirSync(outDir, { recursive: true });
      execFileSync('pdftoppm', ['-png', '-r', '130', pdfPath, join(outDir, 'seite')]);
      const seiten = readdirSync(outDir).filter((n) => n.endsWith('.png')).sort();
      const texte = seiten.map((_, i) => execFileSync('pdftotext', ['-f', String(i + 1), '-l', String(i + 1), '-layout', pdfPath, '-'], { encoding: 'utf8' }));
      const idx = texte.findIndex((t) => t.includes('3D-Modell') && t.includes('Schräg von vorne links'));
      assert.ok(idx >= 0, 'PDF-Seite mit 3D-Modell');
      execFileSync('cp', [join(outDir, seiten[idx]), join(art, 'baudoku-aufmass-pdf-3d.png')]);
    }
    assert.deepEqual(errors, [], tag + ' ' + errors.join(' | '));
    await page.close();
  }
  console.log('aufmass-pdf-3d ok');
} finally {
  await browser.close();
  child.kill();
}
