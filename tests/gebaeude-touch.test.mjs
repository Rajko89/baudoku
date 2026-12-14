import { createRequire } from 'node:module';
const require = createRequire('/tmp/baudoku-test/package.json');
const { chromium } = require('playwright-core');
import { spawn, execFileSync } from 'node:child_process';
import { mkdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const art = '/opt/cursor/artifacts';
mkdirSync(art, { recursive: true });
const port = 8891;
const serveRoot = '/tmp/baudoku-serve-geb';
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
  await locator.scrollIntoViewIfNeeded();
  const box = await locator.boundingBox();
  assert.ok(box && box.height >= 44);
  await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2);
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
    await page.goto(base);
    await page.locator('button', { hasText: 'Neues Projekt' }).click();
    await page.locator('input[name="name"]').fill('Dach ' + tag);
    await page.locator('#pf button[type="submit"]').click();
    await page.waitForFunction(() => /\/p\//.test(location.hash));
    const pid = await page.evaluate(() => location.hash.split('/')[2].split('?')[0]);
    await page.evaluate(async (projectId) => {
      await window.__baudoku.db.put('notes', {
        id: 'alt-' + projectId, projectId, created: Date.now() - 5000, updated: Date.now() - 5000, text: 'Alte Notiz bleibt', photoId: null,
      });
    }, pid);
    await page.goto(base + '#/p/' + pid + '?tab=notes');
    await page.locator('#gebaeude h2').waitFor();
    assert.equal(await page.locator('#gebaeude h2').innerText(), 'Gebäudedaten');
    assert.equal(await page.locator('#geb-traufhoehe').getAttribute('inputmode'), 'decimal');
    assert.equal(await page.locator('#geb-traufhoehe').inputValue(), '');
    assert.equal(await page.locator('#geb-firsthoehe').getAttribute('placeholder'), 'noch offen');
    const reihenfolge = await page.evaluate(() => {
      const geb = document.querySelector('#gebaeude').getBoundingClientRect().top;
      const notiz = document.querySelector('#nlist').getBoundingClientRect().top;
      return geb < notiz;
    });
    assert.equal(reihenfolge, true, tag);
    assert.match(await page.locator('#nlist').innerText(), /Alte Notiz bleibt/);
    await page.locator('#geb-traufhoehe').fill('4,20');
    await page.locator('#geb-sparrenlaenge').fill('6,80');
    await page.locator('#geb-dachneigung').fill('35');
    await page.locator('#geb-dachform').fill('Ziegel');
    await page.locator('#geb-traufhoehe').dispatchEvent('change');
    await page.waitForTimeout(400);
    await page.goto(base + '#/p/' + pid + '?tab=notes');
    await page.locator('#geb-traufhoehe').waitFor();
    assert.equal(await page.locator('#geb-traufhoehe').inputValue(), '4,20', tag);
    assert.equal(await page.locator('#geb-sparrenlaenge').inputValue(), '6,80', tag);
    assert.equal(await page.locator('#geb-dachform').inputValue(), 'Ziegel', tag);
    assert.equal(await page.locator('#geb-firsthoehe').inputValue(), '', tag);
    assert.match(await page.locator('#nlist').innerText(), /Alte Notiz bleibt/);
    const notizen = await page.evaluate(async (projectId) => (await window.__baudoku.db.byProject('notes', projectId)).map((n) => n.text), pid);
    assert.deepEqual(notizen, ['Alte Notiz bleibt'], tag);
    if (tag === '390') {
      await page.evaluate(() => { const t = document.querySelector('#toast'); if (t) t.style.display = 'none'; });
      await page.locator('#gebaeude').screenshot({ path: join(art, 'baudoku-gebaeudedaten-390.png') });
    }
    await page.locator('button[data-tab="export"]').click();
    for (const id of ['#oPh', '#oAm', '#oMi', '#oSk', '#oSheet']) {
      if (await page.locator(id).isChecked()) await page.locator(id).uncheck();
    }
    if (pointer === 'touch') await tippen(page, page.locator('#mkPdf'));
    else await page.locator('#mkPdf').click();
    await page.waitForFunction(() => window.__baudoku.lastPdf && window.__baudoku.lastPdf.size > 1000, null, { timeout: 20000 });
    const bytes = await page.evaluate(async () => Array.from(new Uint8Array(await window.__baudoku.lastPdf.arrayBuffer())));
    const pdfPath = `/tmp/baudoku-gebaeude-${tag}.pdf`;
    writeFileSync(pdfPath, Buffer.from(bytes));
    const text = execFileSync('pdftotext', ['-layout', pdfPath, '-'], { encoding: 'utf8' });
    const daten = text.indexOf('Gebäudedaten');
    const notiz = text.indexOf('Alte Notiz bleibt');
    assert.ok(daten >= 0 && notiz > daten, tag + ' Reihenfolge');
    assert.match(text, /Traufhöhe/);
    assert.match(text, /4,20/);
    assert.match(text, /Sparrenlänge/);
    assert.match(text, /Ziegel/);
    assert.doesNotMatch(text, /Firsthöhe/);
    assert.doesNotMatch(text, /Dachüberstand/);
    assert.doesNotMatch(text, /Weitere Angaben/);
    if (tag === '390') {
      execFileSync('pdftoppm', ['-png', '-r', '120', '-f', '2', '-l', '2', pdfPath, join(art, 'baudoku-gebaeudedaten-pdf')]);
    }
    assert.deepEqual(errors, [], tag + ' ' + errors.join(' | '));
    await page.close();
  }
} finally {
  await browser.close();
  child.kill();
}
