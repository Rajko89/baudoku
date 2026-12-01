import { createRequire } from 'node:module';
import { spawn } from 'node:child_process';
import { mkdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const require = createRequire('/tmp/baudoku-test/package.json');
const { chromium } = require('playwright-core');
const XLSX = require(join(root, 'gaeb/vendor/xlsx.full.min.js'));
const art = '/opt/cursor/artifacts';
mkdirSync(art, { recursive: true });

const rows = [
  ['OZ', 'Kurztext', 'Langtext', 'Menge', 'Einheit', 'EP', 'GP', 'Positionsart'],
  ['01', 'Dacharbeiten', '', '', '', '', '', 'Abschnitt'],
  ['01.0010', 'Ziegel decken', 'Ziegel decken, inkl. Lattung.', 12.5, 'm2', 40, '', 'Normal'],
  ['01.0020', 'Zulage Grat', 'Zulage für einen Grat.', '', 'm', 4, '', 'Bedarf (nur EP)'],
];
const wb = XLSX.utils.book_new();
const ws = XLSX.utils.aoa_to_sheet(rows);
XLSX.utils.book_append_sheet(wb, ws, 'GAEB-Export');
const xlsxPfad = '/tmp/gaeb-download-probe.xlsx';
writeFileSync(xlsxPfad, Buffer.from(XLSX.write(wb, { type: 'array', bookType: 'xlsx' })));

const port = 8831;
const serveRoot = '/tmp/baudoku-serve-gaebdl';
mkdirSync(serveRoot, { recursive: true });
rmSync(join(serveRoot, 'baudoku'), { recursive: true, force: true });
symlinkSync(root, join(serveRoot, 'baudoku'));
const child = spawn('python3', ['-m', 'http.server', String(port), '--bind', '127.0.0.1'], { cwd: serveRoot, stdio: 'ignore' });
const base = `http://127.0.0.1:${port}/baudoku/gaeb/`;
await new Promise((r) => setTimeout(r, 300));
const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', headless: true, args: ['--no-sandbox', '--disable-dev-shm-usage'] });

function imBild(box, viewport) {
  return box && box.height >= 48 && box.y >= -1 && box.y + box.height <= viewport.height + 1;
}

try {
  for (const [tag, viewport, touch] of [
    ['390', { width: 390, height: 844 }, true],
    ['820', { width: 820, height: 1180 }, true],
    ['1280', { width: 1280, height: 800 }, false],
    ['1920', { width: 1920, height: 1080 }, false],
  ]) {
    const page = await browser.newPage({ viewport, locale: 'de-DE', hasTouch: touch });
    const errors = [];
    page.on('pageerror', (e) => errors.push(String(e)));
    await page.goto(base);
    await page.evaluate(async () => {
      const regs = await navigator.serviceWorker.getRegistrations();
      await Promise.all(regs.map((r) => r.unregister()));
      const keys = await caches.keys();
      await Promise.all(keys.map((k) => caches.delete(k)));
    });
    await page.reload();
    await page.locator('#excel-file').setInputFiles(xlsxPfad);
    await page.getByRole('button', { name: 'Prüfen und erzeugen' }).click();
    await page.locator('#downloads').waitFor();
    await page.getByText('Rücklese-Prüfung: OK').waitFor();
    const d83 = page.getByRole('link', { name: 'D83 herunterladen (Codepage 850)' });
    const p83 = page.getByRole('link', { name: 'P83 herunterladen' });
    const notfall = page.getByRole('link', { name: /Falls nichts passiert: .+\.d83 hier klicken/ });
    for (const knopf of [d83, p83, notfall]) {
      const box = await knopf.boundingBox();
      assert.ok(imBild(box, viewport), `${tag} ${await knopf.textContent()} ${JSON.stringify(box)}`);
    }
    assert.equal(await page.getByRole('button', { name: 'D83 teilen' }).count(), touch ? 1 : 0, tag);
    await page.screenshot({ path: join(art, `gaeb-download-knopf-${tag}.png`) });
    const [geladenD] = await Promise.all([
      page.waitForEvent('download'),
      d83.click(),
    ]);
    assert.match(geladenD.suggestedFilename(), /\.d83$/);
    await page.locator('#download-status', { hasText: '.d83' }).waitFor();
    const [geladenP] = await Promise.all([
      page.waitForEvent('download'),
      p83.click(),
    ]);
    assert.match(geladenP.suggestedFilename(), /\.p83$/);
    if (tag === '1280') {
      await page.evaluate(() => {
        window.showSaveFilePicker = async () => ({
          createWritable: async () => ({
            write: async (blob) => { window.__gespeichert = blob.size; },
            close: async () => {},
          }),
        });
      });
      await notfall.click();
      await page.locator('#download-status', { hasText: 'Gespeichert:' }).waitFor();
      const groesse = await page.evaluate(() => window.__gespeichert);
      assert.ok(groesse > 20, groesse);
    }
    await page.screenshot({ path: join(art, `gaeb-download-fertig-${tag}.png`) });
    assert.equal(errors.length, 0, errors.join('\n'));
    await page.close();
  }

  const fix = '/tmp/gaeb-sw-fixture';
  mkdirSync(fix, { recursive: true });
  writeFileSync(join(fix, 'index.html'), `<!DOCTYPE html><meta charset="utf-8"><p id="stand">leer</p>
<script src="./probe.js"></script>
<script>
if ('serviceWorker' in navigator) {
  let neu = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => { if (neu) return; neu = true; location.reload(); });
  navigator.serviceWorker.register('./sw.js').then((reg) => {
    const wecken = (w) => { if (w) w.postMessage('skip-waiting'); };
    wecken(reg.waiting);
    reg.addEventListener('updatefound', () => {
      const inst = reg.installing;
      if (!inst) return;
      inst.addEventListener('statechange', () => {
        if (inst.state === 'installed' && navigator.serviceWorker.controller) wecken(inst);
      });
    });
  });
}
</script>`);
  writeFileSync(join(fix, 'probe.js'), `document.getElementById('stand').textContent = 'ALT';\n`);
  writeFileSync(join(fix, 'sw.js'), `const VERSION = 'gaeb-v1.1.0';
self.addEventListener('install', (e) => e.waitUntil(caches.open(VERSION).then((c) => c.addAll(['./', './index.html', './probe.js'])).then(() => self.skipWaiting())));
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));
self.addEventListener('fetch', (e) => {
  const u = new URL(e.request.url);
  if (u.pathname.endsWith('/sw.js')) return;
  e.respondWith((async () => {
    const cache = await caches.open(VERSION);
    const hit = await cache.match(e.request, { ignoreSearch: true });
    if (hit) return hit;
    const res = await fetch(e.request);
    if (res.ok) cache.put(e.request, res.clone());
    return res;
  })());
});
`);
  const { createServer } = await import('node:http');
  const { readFileSync } = await import('node:fs');
  const server = createServer((req, res) => {
    const pfad = new URL(req.url, 'http://127.0.0.1').pathname;
    const datei = pfad.endsWith('/') ? '/index.html' : pfad;
    res.setHeader('Cache-Control', 'no-store');
    if (datei.endsWith('.js')) res.setHeader('Content-Type', 'text/javascript');
    else res.setHeader('Content-Type', 'text/html; charset=utf-8');
    try { res.end(readFileSync(join(fix, datei))); }
    catch { res.statusCode = 404; res.end(''); }
  });
  await new Promise((r) => server.listen(8832, '127.0.0.1', r));
  const alt = await browser.newPage();
  await alt.goto('http://127.0.0.1:8832/');
  await alt.waitForFunction(() => document.getElementById('stand').textContent === 'ALT' && navigator.serviceWorker.controller);
  writeFileSync(join(fix, 'probe.js'), `document.getElementById('stand').textContent = 'NEU';\n`);
  writeFileSync(join(fix, 'sw.js'), `const VERSION = 'gaeb-v1.1.2';
const DATEIEN = ['./', './index.html', './probe.js'];
self.addEventListener('install', (e) => e.waitUntil((async () => {
  const cache = await caches.open(VERSION);
  for (const url of DATEIEN) {
    const res = await fetch(url, { cache: 'reload' });
    if (!res.ok) throw new Error(url);
    await cache.put(url, res);
  }
  await self.skipWaiting();
})()));
self.addEventListener('message', (e) => { if (e.data === 'skip-waiting') self.skipWaiting(); });
self.addEventListener('activate', (e) => e.waitUntil((async () => {
  const keys = await caches.keys();
  await Promise.all(keys.filter((k) => k.startsWith('gaeb-') && k !== VERSION).map((k) => caches.delete(k)));
  await self.clients.claim();
})()));
self.addEventListener('fetch', (e) => {
  const u = new URL(e.request.url);
  if (u.pathname.endsWith('/sw.js')) return;
  e.respondWith((async () => {
    const cache = await caches.open(VERSION);
    const hit = await cache.match(e.request, { ignoreSearch: true });
    if (hit) return hit;
    return fetch(e.request);
  })());
});
`);
  alt.on('pageerror', (e) => console.log('sw-page', String(e)));
  await alt.evaluate(async () => { const reg = await navigator.serviceWorker.ready; await reg.update(); });
  try {
    await alt.waitForFunction(() => document.getElementById('stand').textContent === 'NEU', null, { timeout: 8000 });
  } catch (e) {
    const stand = await alt.evaluate(async () => {
      const reg = await navigator.serviceWorker.getRegistration();
      const keys = await caches.keys();
      return {
        text: document.getElementById('stand').textContent,
        keys,
        script: reg && reg.active && reg.active.scriptURL,
        waiting: !!(reg && reg.waiting),
        installing: !!(reg && reg.installing),
      };
    });
    throw new Error(JSON.stringify(stand) + ' ' + e.message);
  }
  await alt.close();
  server.close();
} finally {
  await browser.close();
  child.kill();
}
