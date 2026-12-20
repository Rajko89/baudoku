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
const port = 8911;
const serveRoot = '/tmp/baudoku-serve-aufmass';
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
async function wischen(page, canvas, pointer) {
  const box = await canvas.boundingBox();
  const x = box.x + box.width * 0.45, y = box.y + box.height * 0.5;
  if (pointer === 'touch') {
    await canvas.evaluate((el, p) => {
      const fire = (type, x, y) => el.dispatchEvent(new PointerEvent(type, { bubbles: true, pointerId: 1, pointerType: 'touch', clientX: x, clientY: y, buttons: type === 'pointerup' ? 0 : 1 }));
      fire('pointerdown', p.x, p.y);
      fire('pointermove', p.x + 70, p.y + 20);
      fire('pointerup', p.x + 70, p.y + 20);
    }, { x, y });
  } else {
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + 80, y + 24);
    await page.mouse.up();
    await page.mouse.wheel(0, -240);
  }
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
    await page.locator('input[name="name"]').fill('Aufmaß ' + tag);
    await page.locator('button', { hasText: 'Speichern' }).click();
    await page.locator('button[data-tab="sketches"]').click();
    await page.locator('#aufmassSkizze').waitFor();
    assert.equal(await page.locator('#dachform').count(), 1, tag);
    assert.equal(await page.locator('#pdfSketch').count(), 1, tag);
    assert.equal(await page.locator('#newSheet').count(), 1, tag);
    await klick(page, page.locator('#aufmassSkizze'), pointer);
    await page.locator('#aufmassliste').waitFor();
    assert.equal(await page.locator('.dach-karte').count(), 8, tag);
    if (tag === '390') {
      await page.evaluate(() => { const t = document.querySelector('#toast'); if (t) { t.classList.remove('show'); t.style.display = 'none'; } });
      await page.screenshot({ path: join(art, 'baudoku-aufmass-auswahl-390.png') });
    }
    await klick(page, page.locator('.dach-karte', { hasText: 'Satteldach' }), pointer);
    await page.locator('#aufmassblatt').waitFor();
    await page.locator('#aufmassblatt input[name="trauflaenge"]').fill('12');
    await page.locator('#aufmassblatt input[name="breite"]').fill('8');
    await page.locator('#aufmassblatt input[name="sparren"]').fill('5,2');
    await page.locator('#aufmassblatt input[name="traufhoehe"]').fill('3');
    await page.locator('#aufmassblatt input[name="traufhoehe"]').blur();
    await page.waitForFunction(() => {
      const n = document.querySelector('#aufmassblatt input[name="neigung"]');
      const f = document.querySelector('#aufmassblatt input[name="firsthoehe"]');
      return n && n.value.includes(',') && f && Number(f.value.replace(',', '.')) > 3;
    });
    const blatt = await page.locator('#aufmassblatt').innerText();
    assert.match(blatt, /Trauflänge/);
    assert.match(blatt, /Sparrenlänge/);
    assert.doesNotMatch(blatt, /Maße fehlen|Maß fehlt/);
    if (tag === '390') {
      await page.evaluate(() => { const t = document.querySelector('#toast'); if (t) t.style.display = 'none'; });
      await page.screenshot({ path: join(art, 'baudoku-aufmass-blatt-390.png') });
    }
    await klick(page, page.locator('#tab3d'), pointer);
    await page.locator('#auf3d').waitFor();
    await wischen(page, page.locator('#auf3d'), pointer);
    const kennz = await page.locator('#auf3dKennz').innerText();
    assert.match(kennz, /Gesamtdachfläche/);
    assert.match(kennz, /Traufhöhe/);
    assert.match(kennz, /Firsthöhe/);
    assert.match(kennz, /Dachneigung/);
    await page.evaluate(() => { const t = document.querySelector('#toast'); if (t) t.style.display = 'none'; });
    if (tag === '390') await page.screenshot({ path: join(art, 'baudoku-aufmass-3d-390.png') });
    if (tag === '1366') await page.screenshot({ path: join(art, 'baudoku-aufmass-3d-desktop.png') });
    await klick(page, page.locator('#tabAufmass'), pointer);
    await klick(page, page.locator('#aufmassblatt button[type="submit"]'), pointer);
    await page.waitForFunction(() => window.__baudoku.draw && window.__baudoku.draw.edges() >= 7);
    const stand = await page.evaluate(() => {
      const faces = window.__baudoku.draw.faces();
      return {
        edges: window.__baudoku.draw.edges(),
        faces: faces.map((f) => f.text),
        ok: faces.filter((f) => f.ok).length,
        html: document.body.innerText,
      };
    });
    assert.ok(stand.edges >= 7, tag);
    assert.ok(stand.ok >= 2, tag);
    assert.ok(stand.faces.every((t) => /m²/.test(t) && !/Maße fehlen|Maß fehlt/.test(t)), tag + ' ' + stand.faces.join('|'));
    assert.doesNotMatch(stand.html, /Maße fehlen/);
    if (tag === '390') {
      await page.evaluate(() => { const t = document.querySelector('#toast'); if (t) t.style.display = 'none'; });
      await page.locator('#draw-fold').click();
      await page.screenshot({ path: join(art, 'baudoku-aufmass-skizze-390.png') });
      await page.locator('#draw-unfold').click();
    }
    await klick(page, page.locator('#draw-3d'), pointer);
    await page.locator('#auf3d').waitFor();
    await wischen(page, page.locator('#auf3d'), pointer);
    await page.locator('#aufZurueckBlatt').click();
    await page.locator('#aufmassblatt input[name="trauflaenge"]').waitFor();
    assert.equal(await page.locator('#aufmassblatt input[name="trauflaenge"]').inputValue(), '12,00');
    await page.locator('#aufmassblatt input[name="trauflaenge"]').fill('14');
    await page.locator('#aufmassblatt input[name="trauflaenge"]').blur();
    await page.waitForFunction(() => document.querySelector('#aufmassblatt input[name="first"]')?.value === '14,00');
    await klick(page, page.locator('#aufmassblatt button[type="submit"]'), pointer);
    await page.waitForFunction(() => window.__baudoku.draw && window.__baudoku.draw.edgeEnds().some((e) => e.m === 14));
    assert.deepEqual(errors, [], tag + ' ' + errors.join(' | '));
    await page.close();
  }
  console.log('aufmass-touch ok');
} finally {
  await browser.close();
  child.kill();
}
