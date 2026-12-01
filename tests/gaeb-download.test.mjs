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
  for (const [tag, viewport] of [
    ['390', { width: 390, height: 844 }],
    ['820', { width: 820, height: 1180 }],
    ['1280', { width: 1280, height: 800 }],
  ]) {
    const page = await browser.newPage({ viewport, locale: 'de-DE', hasTouch: true });
    const errors = [];
    page.on('pageerror', (e) => errors.push(String(e)));
    await page.goto(base);
    await page.locator('#excel-file').setInputFiles(xlsxPfad);
    await page.getByRole('button', { name: 'Prüfen und erzeugen' }).click();
    await page.locator('#downloads').waitFor();
    await page.getByText('Rücklese-Prüfung: OK').waitFor();
    const d83 = page.getByRole('link', { name: 'D83 herunterladen (Codepage 850)' });
    const p83 = page.getByRole('link', { name: 'P83 herunterladen' });
    const teilenD = page.getByRole('button', { name: 'D83 teilen' });
    const teilenP = page.getByRole('button', { name: 'P83 teilen' });
    for (const knopf of [d83, p83, teilenD, teilenP]) {
      const box = await knopf.boundingBox();
      assert.ok(imBild(box, viewport), `${tag} ${await knopf.textContent()} ${JSON.stringify(box)}`);
    }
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
    await page.screenshot({ path: join(art, `gaeb-download-fertig-${tag}.png`) });
    assert.equal(errors.length, 0, errors.join('\n'));
    await page.close();
  }
} finally {
  await browser.close();
  child.kill();
}
