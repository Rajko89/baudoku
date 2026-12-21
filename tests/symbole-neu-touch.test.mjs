import { createRequire } from 'node:module';
const require = createRequire('/tmp/baudoku-test/package.json');
const { chromium } = require('playwright-core');
import { spawn, execFileSync } from 'node:child_process';
import { mkdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { join } from 'node:path';

const root = '/agent/repos/baudoku';
const art = '/opt/cursor/artifacts';
mkdirSync(art, { recursive: true });
const port = 8941;
const serveRoot = '/tmp/baudoku-serve-symbole-neu';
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
    await page.locator('input[name="name"]').fill('Symbole ' + tag);
    await page.locator('button', { hasText: 'Speichern' }).click();
    await page.waitForFunction(() => /\/p\//.test(location.hash));
    const pid = await page.evaluate(() => location.hash.split('/')[2].split('?')[0]);
    await page.evaluate(async (projectId) => {
      await window.__baudoku.db.put('sheets', {
        id: 'alt-' + projectId, projectId, created: 1, updated: 1, title: 'Alte Symbole', width: 1400, height: 1400, strokes: [],
        doc: { next: 3, nodes: [], edges: [], strokes: [], texts: [], rights: [], parallels: [], seq: [], chains: [], shapes: [
          { id: 'g1', kind: 'gully', x: 0.3, y: 0.35, d: 0.04, text: 'Gully', color: '#111111', symbol: true },
          { id: 's1', kind: 'sekurant', x: 0.55, y: 0.35, d: 0.04, text: 'Sekurant', color: '#2b8a3e', symbol: true },
        ] },
      });
    }, pid);
    await page.goto(base + '#/sheet/alt-' + pid);
    await page.waitForFunction(() => window.__baudoku.draw && window.__baudoku.draw.shapes().length === 2);
    const alt = await page.evaluate(() => ({ kinds: window.__baudoku.draw.shapes().map((s) => s.kind), legend: window.__baudoku.draw.legend() }));
    assert.deepEqual(alt.kinds, ['gully', 'sekurant'], tag);
    assert.deepEqual(alt.legend, ['Ablauf', 'Sekuranten'], tag);
    await page.locator('#draw-symbols').click();
    await page.locator('#symbolBar').waitFor();
    assert.equal(await page.locator('#symbolBar button', { hasText: /^Gully$/ }).count(), 0, tag);
    for (const name of ['Ablauf', 'Regenfallrohr', 'Sekuranten', 'RWA Lichtkuppel', 'Kamin', 'Lichtkuppel']) {
      const b = page.locator('#symbolBar button', { hasText: new RegExp('^' + name + '$') });
      await b.scrollIntoViewIfNeeded();
      assert.ok(await b.count(), tag + ' ' + name);
    }
    if (tag === '390') {
      await page.evaluate(() => { const t = document.querySelector('#toast'); if (t) t.style.display = 'none'; });
      await page.locator('#symbolBar button[data-sym="gully"]').scrollIntoViewIfNeeded();
      await page.screenshot({ path: join(art, 'baudoku-symbole-neu-menu-390.png') });
    }
    for (const name of ['Ablauf', 'Regenfallrohr', 'RWA Lichtkuppel']) {
      await klick(page, page.locator('#symbolBar button', { hasText: new RegExp('^' + name + '$') }), pointer);
    }
    await page.waitForFunction(() => window.__baudoku.draw.shapes().length >= 5);
    const texte = await page.evaluate(() => window.__baudoku.draw.shapes().map((s) => s.text));
    assert.ok(texte.includes('Ablauf') && texte.includes('Regenfallrohr') && texte.includes('RWA Lichtkuppel'), tag);
    const legend = await page.evaluate(() => window.__baudoku.draw.legend());
    assert.deepEqual(legend, ['Ablauf', 'Regenfallrohr', 'Sekuranten', 'RWA Lichtkuppel'], tag);
    if (tag === '390') {
      await page.evaluate(() => { const t = document.querySelector('#toast'); if (t) t.style.display = 'none'; });
      await page.locator('#draw-line').click();
      await page.locator('#draw-fold').click();
      await page.screenshot({ path: join(art, 'baudoku-symbole-neu-skizze-390.png') });
    }
    await page.goto(base + '#/p/' + pid + '?tab=export');
    await page.locator('#mkPdf').waitFor();
    await klick(page, page.locator('#mkPdf'), pointer);
    await page.waitForFunction(() => window.__baudoku.lastPdf && window.__baudoku.lastPdf.size > 1000, null, { timeout: 30000 });
    const bytes = await page.evaluate(async () => Array.from(new Uint8Array(await window.__baudoku.lastPdf.arrayBuffer())));
    const pdfPath = `/tmp/baudoku-symbole-neu-${tag}.pdf`;
    writeFileSync(pdfPath, Buffer.from(bytes));
    const text = execFileSync('pdftotext', ['-layout', pdfPath, '-'], { encoding: 'utf8' });
    assert.match(text, /Alte Symbole/);
    assert.doesNotMatch(text, /Gully/);
    assert.ok(bytes.length > 2000, tag);
    if (tag === '390') {
      execFileSync('pdftoppm', ['-png', '-r', '120', '-f', '2', '-l', '2', pdfPath, join(art, 'baudoku-symbole-neu-pdf')]);
      execFileSync('cp', [join(art, 'baudoku-symbole-neu-pdf-2.png'), join(art, 'baudoku-symbole-neu-pdf.png')]);
    }
    assert.deepEqual(errors, [], tag + ' ' + errors.join(' | '));
    await page.close();
  }
  console.log('symbole-neu-touch ok');
} finally {
  await browser.close();
  child.kill();
}
