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
const port = 9029;
const serveRoot = '/tmp/baudoku-serve-v1109';
mkdirSync(serveRoot, { recursive: true });
rmSync(join(serveRoot, 'baudoku'), { recursive: true, force: true });
symlinkSync(root, join(serveRoot, 'baudoku'));
const child = spawn('python3', ['-m', 'http.server', String(port), '--bind', '127.0.0.1'], { cwd: serveRoot, stdio: 'ignore' });
const base = `http://127.0.0.1:${port}/baudoku/`;
await new Promise((r) => setTimeout(r, 250));
const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', headless: true, args: ['--no-sandbox', '--disable-dev-shm-usage'] });

async function tippe(page, locator, pointer) {
  await locator.scrollIntoViewIfNeeded();
  const box = await locator.boundingBox();
  assert.ok(box);
  if (pointer === 'touch') await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2);
  else await locator.click();
}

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
    await page.locator('input[name="name"]').fill('V1109 ' + tag);
    await page.locator('#pf button[type="submit"]').click();
    await page.waitForFunction(() => /#\/p\//.test(location.hash));
    const pid = await page.evaluate(() => location.hash.split('/')[2].split('?')[0]);
    await page.evaluate(async (id) => {
      const c = document.createElement('canvas'); c.width = 80; c.height = 60;
      c.getContext('2d').fillRect(0, 0, 80, 60);
      const blob = await new Promise((r) => c.toBlob(r, 'image/jpeg', 0.8));
      await window.__baudoku.db.put('photos', { id: 'foto-' + id, projectId: id, created: Date.now(), time: Date.now(), caption: 'Ortgang links', original: blob, thumb: blob, stamped: blob });
    }, pid);
    await page.goto(base + '#/aufmass/' + pid + '/satteldach');
    await page.locator('#aufRichtung').selectOption('S');
    await page.locator('#aufmassblatt button[type="submit"]').click();
    await page.waitForFunction(() => window.__baudoku.draw);
    const sheetId = await page.evaluate(() => location.hash.split('/')[2]);
    if (await page.locator('#draw-unfold').isVisible()) await tippe(page, page.locator('#draw-unfold'), pointer);
    await tippe(page, page.locator('#draw-pin'), pointer);
    const ziel = await page.evaluate(() => window.__baudoku.draw.clientPoint(0.42, 0.36));
    if (pointer === 'touch') await page.touchscreen.tap(ziel.x, ziel.y);
    else await page.mouse.click(ziel.x, ziel.y);
    await page.locator('.modal').waitFor();
    await tippe(page, page.locator('.modal button', { hasText: 'Ortgang links' }), pointer);
    await page.waitForFunction(() => window.__baudoku.draw.shapes().some((s) => s.kind === 'fotopin' && s.nr === 1));
    await page.evaluate(() => { const t = document.querySelector('#toast'); if (t) t.textContent = ''; });
    if (tag === '390') await page.locator('#drawCanvas').screenshot({ path: join(art, 'v1109-fotopin-390.png') });
    await page.goto(base + '#/aufmass3d/' + sheetId);
    await page.locator('#auf3d').waitFor();
    await page.waitForFunction(() => window.__baudoku.modell3d?.ausrichtung === 'S');
    if (tag === '390') await page.locator('#auf3d').screenshot({ path: join(art, 'v1109-3d-kompass-390.png') });
    await page.goto(base + '#/p/' + pid + '?tab=aufmass');
    await page.locator('#mengenKarte').waitFor();
    assert.match(await page.locator('#mengenKarte').innerText(), /Traufe|First|m²/);
    if (tag === '390') await page.locator('#mengenKarte').screenshot({ path: join(art, 'v1109-mengen-390.png') });
    await page.goto(base + '#/p/' + pid + '?tab=export');
    assert.equal(await page.locator('#signOn').isChecked(), false);
    assert.equal(await page.locator('#signPad').isHidden(), true);
    await page.locator('#signOn').check();
    await page.locator('#signPad').waitFor();
    await page.locator('#signName').fill('Bauleitung');
    await page.locator('#signRolle').fill('Auftraggeber');
    const pad = await page.locator('#signCanvas').boundingBox();
    await page.mouse.move(pad.x + 20, pad.y + 40);
    await page.mouse.down();
    await page.mouse.move(pad.x + pad.width - 30, pad.y + 80);
    await page.mouse.up();
    await page.locator('#mkPdf').click();
    await page.waitForFunction(() => window.__baudoku.lastPdf && window.__baudoku.lastPdf.size > 1000, null, { timeout: 30000 });
    const bytes = await page.evaluate(async () => Array.from(new Uint8Array(await window.__baudoku.lastPdf.arrayBuffer())));
    writeFileSync('/tmp/v1109-' + tag + '.pdf', Buffer.from(bytes));
    const text = execFileSync('pdftotext', ['-layout', '/tmp/v1109-' + tag + '.pdf', '-'], { encoding: 'utf8' });
    assert.match(text, /Mengen/, tag);
    assert.match(text, /Dachausrichtung/, tag);
    assert.match(text, /Unterschrift/, tag);
    assert.match(text, /Pin 1 auf Skizze/, tag);
    assert.equal(errors.length, 0, tag + ' ' + errors.join(' | '));
    await page.close();
  }
  execFileSync('pdftoppm', ['-png', '-r', '110', '-f', '1', '-l', '6', '/tmp/v1109-390.pdf', '/tmp/v1109-pdf']);
  const seiten = execFileSync('bash', ['-lc', 'pdftotext -layout /tmp/v1109-390.pdf - | rg -n "Unterschrift|Mengen"']);
  console.log(seiten);
  execFileSync('bash', ['-lc', 'cp "$(ls -1 /tmp/v1109-pdf-*.png | tail -1)" /opt/cursor/artifacts/v1109-pdf-unterschrift.png']);
  console.log('v1109-touch ok');
} finally {
  await browser.close();
  child.kill();
}
