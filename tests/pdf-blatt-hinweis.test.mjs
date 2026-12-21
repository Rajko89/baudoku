import { createRequire } from 'node:module';
const require = createRequire('/tmp/baudoku-test/package.json');
const { chromium } = require('playwright-core');
import { spawn, execFileSync } from 'node:child_process';
import { mkdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { join } from 'node:path';

const root = '/agent/repos/baudoku';
const port = 8970;
const serveRoot = '/tmp/baudoku-serve-pdfhinweis';
mkdirSync(serveRoot, { recursive: true });
rmSync(join(serveRoot, 'baudoku'), { recursive: true, force: true });
symlinkSync(root, join(serveRoot, 'baudoku'));
const child = spawn('python3', ['-m', 'http.server', String(port), '--bind', '127.0.0.1'], { cwd: serveRoot, stdio: 'ignore' });
const base = `http://127.0.0.1:${port}/baudoku/`;
await new Promise((r) => setTimeout(r, 250));
const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', headless: true, args: ['--no-sandbox', '--disable-dev-shm-usage'] });

try {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 }, locale: 'de-DE', serviceWorkers: 'block' });
  await page.goto(base);
  await page.locator('button', { hasText: 'Neues Projekt' }).click();
  await page.locator('input[name="name"]').fill('PDF Hinweis');
  await page.locator('#pf button[type="submit"]').click();
  await page.waitForFunction(() => /#\/p\//.test(location.hash));
  const pid = await page.evaluate(() => location.hash.split('/')[2].split('?')[0]);
  await page.goto(base + '#/dachform/' + pid + '/satteldach');
  await page.locator('#dachmass button[type="submit"]').click();
  await page.waitForFunction(() => window.__baudoku.draw && window.__baudoku.draw.edges() === 7);
  await page.goto(base + '#/p/' + pid + '?tab=sketches');
  await page.locator('#newSheet').click();
  await page.locator('.modal button', { hasText: 'Blatt anlegen' }).click();
  await page.waitForFunction(() => window.__baudoku.draw);
  await page.goto(base + '#/p/' + pid + '?tab=export');
  await page.locator('#mkPdf').click();
  await page.waitForFunction(() => window.__baudoku.lastPdf && window.__baudoku.lastPdf.size > 1000, null, { timeout: 30000 });
  const bytes = await page.evaluate(async () => Array.from(new Uint8Array(await window.__baudoku.lastPdf.arrayBuffer())));
  writeFileSync('/tmp/baudoku-pdf-hinweis.pdf', Buffer.from(bytes));
  const text = execFileSync('pdftotext', ['-layout', '/tmp/baudoku-pdf-hinweis.pdf', '-'], { encoding: 'utf8' });
  const sattel = text.slice(text.indexOf('Satteldach'), text.indexOf('Satteldach') + 220);
  assert.doesNotMatch(sattel, /leeres Blatt/);
  assert.match(text, /Freie Skizze, leeres Blatt/);
  assert.doesNotMatch(text, /Maße fehlen|bearb\./);
  console.log('pdf-blatt-hinweis ok');
} finally {
  await browser.close();
  child.kill();
}
