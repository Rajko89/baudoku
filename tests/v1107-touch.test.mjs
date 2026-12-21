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
const port = 8991;
const serveRoot = '/tmp/baudoku-serve-v1107';
mkdirSync(serveRoot, { recursive: true });
rmSync(join(serveRoot, 'baudoku'), { recursive: true, force: true });
symlinkSync(root, join(serveRoot, 'baudoku'));
const child = spawn('python3', ['-m', 'http.server', String(port), '--bind', '127.0.0.1'], { cwd: serveRoot, stdio: 'ignore' });
const base = `http://127.0.0.1:${port}/baudoku/`;
await new Promise((r) => setTimeout(r, 250));
const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', headless: true, args: ['--no-sandbox', '--disable-dev-shm-usage'] });

try {
  for (const [tag, viewport, touch] of [
    ['390', { width: 390, height: 844 }, true],
    ['820', { width: 820, height: 1180 }, true],
    ['1366', { width: 1366, height: 900 }, false],
  ]) {
    const page = await browser.newPage({ viewport, locale: 'de-DE', hasTouch: touch, serviceWorkers: 'block' });
    const errors = [];
    page.on('pageerror', (e) => errors.push(String(e)));
    await page.route('https://nominatim.openstreetmap.org/**', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: '[]' }));
    await page.route('https://www.wfs.nrw.de/**', (route) => route.fulfill({ status: 503, body: 'down' }));
    await page.goto(base);
    await page.locator('button', { hasText: 'Neues Projekt' }).click();
    await page.locator('input[name="name"]').fill('V1107 langer Projekttitel für die Karte ' + tag);
    await page.locator('input[name="adresse"]').fill('Sehr lange Straßenbezeichnung 12, 12345 Musterstadt');
    await page.locator('#pf button[type="submit"]').click();
    await page.waitForFunction(() => /#\/p\//.test(location.hash));
    const pid = await page.evaluate(() => location.hash.split('/')[2].split('?')[0]);

    await page.goto(base + '#/aufmass/' + pid + '/satteldach');
    for (const [name, wert] of [['trauflaenge', '10'], ['breite', '8'], ['neigung', '38'], ['ueberstand', '0,5']]) {
      await page.locator(`#aufmassblatt input[name="${name}"]`).fill(wert);
      await page.locator(`#aufmassblatt input[name="${name}"]`).dispatchEvent('input');
    }
    await page.waitForFunction(() => (document.querySelector('#aufKennz')?.innerText || '').includes('114,20'));
    const sparren = await page.locator('#aufmassblatt input[name="sparren"]').inputValue();
    assert.match(sparren, /5,71/, tag);
    await page.locator('#aufmassblatt input[name="breite"]').fill('0');
    await page.locator('#aufmassblatt input[name="breite"]').dispatchEvent('input');
    await page.waitForTimeout(50);
    await page.locator('#aufWarn').waitFor();
    assert.match(await page.locator('#aufWarn').innerText(), /größer als 0/, tag);
    await page.locator('#aufmassblatt input[name="breite"]').fill('8');
    await page.locator('#aufmassblatt input[name="trauflaenge"]').fill('-5');
    await page.locator('#aufmassblatt input[name="trauflaenge"]').dispatchEvent('input');
    assert.match(await page.locator('#aufWarn').innerText(), /größer als 0/, tag);
    assert.equal(await page.locator('#aufmassblatt input[name="trauflaenge"]').inputValue(), '-5', tag);
    await page.locator('#aufmassblatt input[name="trauflaenge"]').fill('10');
    await page.locator('#aufmassblatt input[name="trauflaenge"]').dispatchEvent('input');
    await page.locator('#tab3d').click();
    await page.locator('#auf3d').waitFor();
    if (tag === '390') await page.locator('#auf3d').screenshot({ path: join(art, 'v1107-3d-satteldach-390.png') });
    await page.locator('#tabAufmass').click();
    await page.locator('#aufmassblatt button[type="submit"]').click();
    await page.waitForFunction(() => window.__baudoku.draw && /#\/sheet\//.test(location.hash));
    const sheetId = await page.evaluate(() => location.hash.split('/')[2]);
    const flaechen = await page.evaluate(() => window.__baudoku.draw.faces().map((f) => f.text));
    assert.ok(flaechen.every((t) => /57,10/.test(t)), tag + ' ' + flaechen.join('|'));
    if (tag === '390') await page.screenshot({ path: join(art, 'v1107-aufmass-skizze-390.png') });

    if (await page.locator('#draw-unfold').isVisible()) await page.locator('#draw-unfold').click();
    await page.locator('#draw-line').click();
    const at = (nx, ny) => page.evaluate(([x, y]) => window.__baudoku.draw.clientPoint(x, y), [nx, ny]);
    const vorher = await page.evaluate(() => window.__baudoku.draw.edges());
    const a = await at(0.15, 0.12), b = await at(0.55, 0.12);
    await page.mouse.move(a.x, a.y); await page.mouse.down(); await page.mouse.move(b.x, b.y); await page.mouse.up();
    await page.waitForFunction((n) => window.__baudoku.draw.edges() > n, vorher);
    await page.waitForFunction(() => document.querySelector('#draw-undo') && !document.querySelector('#draw-undo').disabled);
    await page.goto(base + '#/p/' + pid + '?tab=notes');
    await page.locator('#nt').waitFor();
    await page.goto(base + '#/sheet/' + sheetId);
    await page.waitForFunction(() => window.__baudoku.draw);
    assert.equal(await page.locator('#draw-undo').isDisabled(), false, tag + ' undo');
    if (await page.locator('#draw-unfold').isVisible()) await page.locator('#draw-unfold').click();
    await page.locator('#draw-dim').click();
    assert.match(await page.locator('#drawMsg').innerText(), /Maßkette/, tag);
    assert.equal(await page.locator('#draw-erase').innerText().then((t) => t.includes('Löschmodus')), true, tag);
    const canvasBox = await page.locator('#drawCanvas').boundingBox();
    assert.ok(canvasBox.height > viewport.height * 0.28, tag + ' canvas ' + canvasBox.height);
    if (tag === '390') await page.screenshot({ path: join(art, 'v1107-editor-kompakt-390.png') });

    const ort = await page.evaluate(() => {
      const e = window.__baudoku.draw.edgeEnds().find((x) => x.name === 'Ortgang' || true);
      return e;
    });
    void ort;
    const mitte = await page.evaluate(() => {
      const ends = window.__baudoku.draw.edgeEnds();
      const e = ends[0];
      return window.__baudoku.draw.clientPoint((e.x1 + e.x2) / 2, (e.y1 + e.y2) / 2);
    });
    await page.mouse.click(mitte.x, mitte.y);
    await page.mouse.click(mitte.x, mitte.y);
    await page.locator('#lineNames:not([hidden])').waitFor();
    const pop = await page.locator('#lineNames').boundingBox();
    const stage = await page.locator('#drawStage').boundingBox();
    assert.ok(pop && stage && pop.x >= stage.x - 1 && pop.y >= stage.y - 1 && pop.x + pop.width <= stage.x + stage.width + 2, tag + ' popover');
    assert.equal(await page.locator('#penBar #lineNames').count(), 0, tag);

    await page.goto(base + '#/dachform/' + pid + '/satteldach');
    await page.locator('#dachmass input[name="laenge"]').fill('12');
    await page.locator('#dachmass input[name="breite"]').fill('4');
    await page.locator('#dachmass button[type="submit"]').click();
    await page.waitForFunction(() => window.__baudoku.draw);
    const vorlage = await page.evaluate(() => window.__baudoku.draw.faces().reduce((s, f) => s + Number(String(f.text).replace(',', '.').replace(/[^\d.]/g, '')), 0));
    assert.ok(Math.abs(vorlage - 48) < 0.2, tag + ' vorlage ' + vorlage);

    await page.goto(base + '#/p/' + pid + '?tab=aufmass');
    await page.locator('#amAdd').click();
    await page.locator('[data-k="menge"]').last().fill('2*4,5+1,2');
    await page.waitForFunction(() => [...document.querySelectorAll('[data-res]')].some((el) => el.textContent.includes('10,20')));
    await page.locator('[data-k="menge"]').last().fill('abc++');
    await page.locator('[data-fehler]:not([hidden])').waitFor();
    assert.equal(await page.locator('[data-k="menge"]').last().evaluate((el) => el.classList.contains('ungueltig')), true, tag);
    await page.locator('#openSketch').click();
    await page.waitForFunction(() => window.__baudoku.draw);
    assert.match(await page.locator('#drawTitle').innerText(), /Flächenskizze|Zeichnen/, tag);

    await page.goto(base + '#/p/' + pid + '?tab=notes');
    await page.locator('#ntMic').waitFor();
    await page.locator('#nt').fill('Gerüst steht');
    await page.locator('#nsave').click();
    await page.locator('[data-edit]').click();
    page.once('dialog', () => {});
    await page.locator('.modal button', { hasText: 'Löschen' }).click();
    await page.locator('.modal button', { hasText: 'Löschen' }).last().click();
    await page.waitForFunction(() => /Notiz gelöscht/.test(document.querySelector('#toast')?.textContent || ''));
    if (tag === '390') {
      await page.locator('#ntMic').scrollIntoViewIfNeeded();
      await page.screenshot({ path: join(art, 'v1107-notiz-mikrofon-390.png') });
    }

    await page.goto(base + '#/kataster/' + pid);
    assert.equal(await page.locator('#kMasse').isChecked(), false, tag);
    await page.locator('#kStr').fill('Musterweg');
    await page.locator('#kNr').fill('1');
    await page.locator('#kOrt').fill('Musterstadt');
    await page.locator('#kSuch').click();
    await page.locator('#kRetry').waitFor();
    assert.equal(await page.locator('#kRetry').isVisible(), true, tag);
    if (tag === '390') {
      await page.locator('#kRetry').scrollIntoViewIfNeeded();
      await page.screenshot({ path: join(art, 'v1107-kataster-masse-390.png') });
    }

    await page.goto(base + '#/');
    await page.locator('.plist .t').first().waitFor();
    assert.equal(await page.locator('[data-del-project]').count(), 0, tag);
    const karte = await page.locator('.plist .t').first().evaluate((el) => getComputedStyle(el).whiteSpace);
    assert.notEqual(karte, 'nowrap', tag);
    if (tag === '390') await page.screenshot({ path: join(art, 'v1107-projektkarte-390.png') });
    await page.locator('[data-projekt-menu]').first().click();
    await page.locator('.modal').waitFor();
    const menuText = await page.locator('.modal').innerText();
    assert.match(menuText, /Löschen/, tag + ' ' + menuText);
    await page.locator('.modal button', { hasText: 'Abbrechen' }).click();

    await page.goto(base + '#/settings');
    const sicher = await page.locator('#bakAll').evaluate((el) => ({ wrap: getComputedStyle(el).whiteSpace, h: el.getBoundingClientRect().height }));
    assert.equal(sicher.wrap, 'nowrap', tag);
    assert.ok(sicher.h < 64, tag);

    await page.goto(base + '#/p/' + pid + '?tab=export');
    await page.locator('#mkPdf').click();
    await page.waitForFunction(() => window.__baudoku.lastPdf && window.__baudoku.lastPdf.size > 1000, null, { timeout: 30000 });
    const bytes = await page.evaluate(async () => Array.from(new Uint8Array(await window.__baudoku.lastPdf.arrayBuffer())));
    writeFileSync('/tmp/v1107-' + tag + '.pdf', Buffer.from(bytes));
    const pdfText = execFileSync('pdftotext', ['-layout', '/tmp/v1107-' + tag + '.pdf', '-'], { encoding: 'utf8' });
    assert.match(pdfText, /Dachfläche 1/, tag);
    assert.match(pdfText, /Dachfläche 2/, tag);
    assert.doesNotMatch(pdfText, /Grundfläche/, tag);
    assert.equal(errors.length, 0, tag + ' ' + errors.join(' | '));
    await page.close();
  }
  console.log('v1107-touch ok');
} finally {
  await browser.close();
  child.kill();
}
