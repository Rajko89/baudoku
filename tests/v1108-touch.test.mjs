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
const port = 9018;
const serveRoot = '/tmp/baudoku-serve-v1108';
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
  return client;
}
async function tippe(page, locator, pointer) {
  await locator.scrollIntoViewIfNeeded();
  const box = await locator.boundingBox();
  assert.ok(box, 'kein Ziel');
  if (pointer === 'touch') await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2);
  else await locator.click();
}
async function setzeSymbol(page, pointer, name, kind, nx, ny) {
  if (await page.locator('#draw-unfold').isVisible()) await tippe(page, page.locator('#draw-unfold'), pointer);
  if (await page.locator('#symbolBar').isHidden()) await tippe(page, page.locator('#draw-symbols'), pointer);
  await page.locator('#symbolBar').waitFor({ state: 'visible' });
  const knopf = page.locator(`#symbolBar button[data-sym="${kind}"]`);
  await knopf.scrollIntoViewIfNeeded();
  await tippe(page, knopf, pointer);
  await page.waitForFunction((k) => window.__baudoku.draw.shapes().some((s) => s.kind === k), kind);
  const start = await page.evaluate((k) => {
    const s = window.__baudoku.draw.shapes().filter((x) => x.kind === k).at(-1);
    return window.__baudoku.draw.clientPoint(s.x, s.y);
  }, kind);
  const ziel = await page.evaluate(([x, y]) => window.__baudoku.draw.clientPoint(x, y), [nx, ny]);
  await page.mouse.move(start.x, start.y);
  await page.mouse.down();
  await page.mouse.move(ziel.x, ziel.y, { steps: 6 });
  await page.mouse.up();
  await page.waitForFunction(([k, x, y]) => {
    const s = window.__baudoku.draw.shapes().filter((q) => q.kind === k).at(-1);
    return s && Math.hypot(s.x - x, s.y - y) < 0.08;
  }, [kind, nx, ny]);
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
    if (pointer === 'touch') await arm(page);
    await page.goto(base);
    await page.locator('button', { hasText: 'Neues Projekt' }).click();
    await page.locator('input[name="name"]').fill('3D Detail ' + tag);
    await page.locator('#pf button[type="submit"]').click();
    await page.waitForFunction(() => /#\/p\//.test(location.hash));
    const pid = await page.evaluate(() => location.hash.split('/')[2].split('?')[0]);
    await page.goto(base + '#/aufmass/' + pid + '/satteldach');
    await page.locator('#aufmassblatt').waitFor();
    for (const [name, wert] of [['trauflaenge', '12'], ['breite', '8'], ['traufhoehe', '3'], ['neigung', '35'], ['ueberstand', '0,4']]) {
      await page.locator(`#aufmassblatt input[name="${name}"]`).fill(wert);
      await page.locator(`#aufmassblatt input[name="${name}"]`).dispatchEvent('input');
    }
    await tippe(page, page.locator('#aufmassblatt button[type="submit"]'), pointer);
    await page.waitForFunction(() => window.__baudoku.draw);
    const rahmen = await page.evaluate(() => {
      const nodes = window.__baudoku.draw; 
      return nodes;
    });
    void rahmen;
    const lage = await page.evaluate(() => {
      const pts = window.__baudoku.draw.edgeEnds();
      const xs = pts.flatMap((e) => [e.x1, e.x2]);
      const ys = pts.flatMap((e) => [e.y1, e.y2]);
      return { minX: Math.min(...xs), maxX: Math.max(...xs), minY: Math.min(...ys), maxY: Math.max(...ys) };
    });
    const cx = (lage.minX + lage.maxX) / 2, cy = (lage.minY + lage.maxY) / 2;
    await setzeSymbol(page, pointer, 'Kamin', 'kamin', cx, cy - 0.04);
    await setzeSymbol(page, pointer, 'VELUX Fenster', 'velux', cx - 0.08, cy + 0.06);
    await setzeSymbol(page, pointer, 'Lichtkuppel', 'lichtkuppel', cx + 0.02, cy + 0.08);
    await setzeSymbol(page, pointer, 'Regenfallrohr', 'regenfallrohr', lage.minX + 0.03, lage.minY + 0.01);
    const arten = await page.evaluate(() => window.__baudoku.draw.shapes().map((s) => s.kind));
    for (const kind of ['kamin', 'velux', 'lichtkuppel', 'regenfallrohr']) assert.ok(arten.includes(kind), tag + ' ' + kind + ' ' + arten.join(','));
    const sheetId = await page.evaluate(() => location.hash.split('/')[2]);
    await page.goto(base + '#/aufmass3d/' + sheetId);
    await page.locator('#auf3d').waitFor();
    await page.waitForFunction(() => window.__baudoku.modell3d?.symbole?.length >= 4);
    const modell = await page.evaluate(() => ({
      symbole: window.__baudoku.modell3d.symbole.map((s) => s.kind),
      rinnen: window.__baudoku.modell3d.details.rinnen,
      fallrohre: window.__baudoku.modell3d.details.fallrohre,
      quelle: window.__baudoku.modell3d.details.quelleFallrohr,
      kaminZ: window.__baudoku.modell3d.symbole.find((s) => s.kind === 'kamin')?.z,
      trauf: window.__baudoku.modell3d.traufZ,
    }));
    assert.ok(modell.rinnen >= 2, tag);
    assert.equal(modell.quelle, 'skizze', tag);
    assert.equal(modell.fallrohre, 1, tag);
    assert.ok(modell.kaminZ > modell.trauf, tag);
    const canvas = page.locator('#auf3d');
    const box = await canvas.boundingBox();
    if (tag === '390') await canvas.screenshot({ path: join(art, 'v1108-3d-detail-390.png') });
    if (tag === '1366') await canvas.screenshot({ path: join(art, 'v1108-3d-detail-desktop.png') });
    if (pointer === 'touch') {
      await page.touchscreen.tap(box.x + box.width * 0.5, box.y + box.height * 0.5);
    }
    await page.mouse.move(box.x + box.width * 0.45, box.y + box.height * 0.5);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width * 0.62, box.y + box.height * 0.42);
    await page.mouse.up();
    await page.mouse.wheel(0, -240);
    await page.goto(base + '#/p/' + pid + '?tab=export');
    await page.locator('#mkPdf').click();
    await page.waitForFunction(() => window.__baudoku.lastPdf && window.__baudoku.lastPdf.size > 1000, null, { timeout: 30000 });
    const bytes = await page.evaluate(async () => Array.from(new Uint8Array(await window.__baudoku.lastPdf.arrayBuffer())));
    writeFileSync('/tmp/v1108-' + tag + '.pdf', Buffer.from(bytes));
    const text = execFileSync('pdftotext', ['-layout', '/tmp/v1108-' + tag + '.pdf', '-'], { encoding: 'utf8' });
    assert.match(text, /3D-Modell/, tag);
    assert.equal(errors.length, 0, tag + ' ' + errors.join(' | '));
    await page.close();
  }
  execFileSync('pdftoppm', ['-png', '-r', '120', '-f', '3', '-l', '3', '/tmp/v1108-390.pdf', '/tmp/v1108-3d']);
  const seiten = execFileSync('pdftotext', ['-layout', '/tmp/v1108-390.pdf', '-'], { encoding: 'utf8' });
  assert.match(seiten, /Schräg von vorne links/);
  execFileSync('cp', ['/tmp/v1108-3d-3.png', join(art, 'v1108-3d-pdf.png')]);
  console.log('v1108-touch ok');
} finally {
  await browser.close();
  child.kill();
}
