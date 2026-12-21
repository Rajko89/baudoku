import { createRequire } from 'node:module';
const require = createRequire('/tmp/baudoku-test/package.json');
const { chromium } = require('playwright-core');
import { spawn, execFileSync } from 'node:child_process';
import { mkdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { musterPdf } from './pdf-skizze-fixture.mjs';

const root = '/agent/repos/baudoku';
const art = '/opt/cursor/artifacts';
mkdirSync(art, { recursive: true });
const port = 8961;
const serveRoot = '/tmp/baudoku-serve-audit';
mkdirSync(serveRoot, { recursive: true });
rmSync(join(serveRoot, 'baudoku'), { recursive: true, force: true });
symlinkSync(root, join(serveRoot, 'baudoku'));
const child = spawn('python3', ['-m', 'http.server', String(port), '--bind', '127.0.0.1'], { cwd: serveRoot, stdio: 'ignore' });
const base = `http://127.0.0.1:${port}/baudoku/`;
await new Promise((r) => setTimeout(r, 300));
writeFileSync('/tmp/baudoku-audit-skizze.pdf', musterPdf());

const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', headless: true, args: ['--no-sandbox', '--disable-dev-shm-usage'] });
const bericht = [];

function merke(tag, bereich, ok, detail = '') {
  bericht.push({ tag, bereich, ok, detail });
  console.log(`${ok ? 'OK' : 'FEHLER'} ${tag} ${bereich}${detail ? ' — ' + detail : ''}`);
}

async function jpegDatei(page, name) {
  const b64 = await page.evaluate(async () => {
    const c = document.createElement('canvas');
    c.width = 160; c.height = 120;
    const g = c.getContext('2d');
    g.fillStyle = '#6b8cae'; g.fillRect(0, 0, 160, 120);
    g.fillStyle = '#fff'; g.font = '20px sans-serif'; g.fillText('Dach', 50, 68);
    const blob = await new Promise((r) => c.toBlob(r, 'image/jpeg', 0.9));
    const buf = new Uint8Array(await blob.arrayBuffer());
    let s = '';
    for (const x of buf) s += String.fromCharCode(x);
    return btoa(s);
  });
  const path = `/tmp/${name}.jpg`;
  writeFileSync(path, Buffer.from(b64, 'base64'));
  return path;
}

async function werkzeuge(page) {
  if (await page.locator('#draw-unfold').isVisible().catch(() => false)) await page.locator('#draw-unfold').click();
}
async function overflow(page) {
  return page.evaluate(() => {
    const w = document.documentElement.clientWidth;
    const bad = [...document.querySelectorAll('button, .btn, input, select, textarea, .card')]
      .filter((el) => {
        const r = el.getBoundingClientRect();
        return r.width > 0 && (r.right > w + 2 || r.left < -2);
      })
      .slice(0, 6)
      .map((el) => (el.id || el.className || el.tagName) + ':' + Math.round(el.getBoundingClientRect().right));
    return { scroll: document.documentElement.scrollWidth, client: w, bad };
  });
}

try {
  for (const [tag, viewport, touch] of [
    ['390', { width: 390, height: 844 }, true],
    ['820', { width: 820, height: 1180 }, true],
    ['1366', { width: 1366, height: 900 }, false],
  ]) {
    const page = await browser.newPage({ viewport, locale: 'de-DE', hasTouch: touch, isMobile: touch, acceptDownloads: true, serviceWorkers: 'block' });
    const errors = [];
    page.on('pageerror', (e) => errors.push('pageerror ' + e.message));
    page.on('console', (m) => { if (m.type() === 'error') errors.push('console ' + m.text()); });
    page.on('requestfailed', (r) => { if (r.url().startsWith(base)) errors.push('requestfailed ' + r.url() + ' ' + (r.failure()?.errorText || '')); });
    page.on('response', (r) => { if (r.status() >= 400 && r.url().startsWith(base)) errors.push('http ' + r.status() + ' ' + r.url()); });
    page.setDefaultTimeout(20000);
    if (touch) {
      const client = await page.context().newCDPSession(page);
      await client.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
    }
    await page.route('https://generativelanguage.googleapis.com/**', async (route) => {
      const body = route.request().postData() || '';
      const text = body.includes('allen Ansichten')
        ? JSON.stringify({ dachform: 'walmdach', verhaeltnis: { laenge: 1.4, breite: 1 }, aufbauten: [{ typ: 'ablauf', x: 0.2, y: 0.8, konfidenz: 0.8 }, { typ: 'rwa', x: 0.5, y: 0.4, konfidenz: 0.7 }] })
        : body.includes('Antworte nur mit diesem JSON')
          ? '{"ok":true}'
          : JSON.stringify({ aufbauten: [{ typ: 'velux', x: 0.3, y: 0.4, konfidenz: 0.9 }, { typ: 'sekuranten', x: 0.6, y: 0.5, konfidenz: 0.8 }] });
      await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ candidates: [{ content: { parts: [{ text }] } }] }) });
    });
    await page.route('https://nominatim.openstreetmap.org/**', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: '[]' }));
    await page.route('https://www.wfs.nrw.de/**', (route) => route.fulfill({ status: 503, body: 'down' }));
    await page.route('https://www.wms.nrw.de/**', (route) => route.fulfill({ status: 503, body: 'down' }));

    try {
    await page.goto(base);
    await page.locator('button', { hasText: 'Neues Projekt' }).waitFor();
    const leer = await page.locator('body').innerText();
    merke(tag, 'Startseite leer', /Noch keine Projekte|Neues Projekt/.test(leer));
    let ov = await overflow(page);
    merke(tag, 'Startseite ohne Überlauf', ov.bad.length === 0 && ov.scroll <= ov.client + 2, JSON.stringify(ov));

    await page.locator('button', { hasText: 'Neues Projekt' }).click();
    await page.locator('#pf button[type="submit"]').click();
    const ohneName = await page.locator('#toast').innerText().catch(() => '');
    merke(tag, 'Projekt ohne Namen wird abgefangen', /Projektname/.test(ohneName) || await page.locator('#pf').count() === 1);
    await page.locator('input[name="name"]').fill('Audit ' + tag);
    await page.locator('input[name="kunde"]').fill('Kunde');
    await page.locator('#pf button[type="submit"]').click();
    await page.waitForFunction(() => /#\/p\//.test(location.hash));
    const pid = await page.evaluate(() => location.hash.split('/')[2].split('?')[0]);
    await page.locator('.hdr [aria-label="Bearbeiten"]').click();
    await page.locator('input[name="name"]').fill('Audit ' + tag + ' neu');
    await page.locator('#pf button[type="submit"]').click();
    await page.waitForFunction(() => document.body.innerText.includes('neu'));
    merke(tag, 'Projekt anlegen und umbenennen', (await page.locator('body').innerText()).includes('Audit ' + tag + ' neu'));

    const foto = await jpegDatei(page, 'audit-' + tag);
    await page.locator('#bGal').click();
    await page.locator('#in-gallery').setInputFiles(foto);
    await page.locator('[data-draw]').waitFor({ timeout: 15000 });
    merke(tag, 'Foto aus Galerie', await page.locator('[data-draw]').count() === 1);
    await page.locator('.ph').first().click();
    await page.locator('#cap').waitFor();
    await page.locator('#cap').fill('Firstziegel prüfen');
    await page.waitForTimeout(500);
    const fotoText = await page.locator('body').innerText();
    merke(tag, 'Fotobeschriftung und Stempelbereich', (await page.locator('#cap').inputValue()) === 'Firstziegel prüfen' && /Stempel|Aufmaß|Zeichnen/.test(fotoText));
    await page.locator('[data-nav^="#/measure/"]').first().click();
    await page.locator('.tools button[data-t="persp"]').waitFor();
    const messText = await page.locator('body').innerText();
    merke(tag, 'Foto-Aufmaß mit Referenz und Fläche', /Referenz/.test(messText) && /Fläche/.test(messText) && /Strecke/.test(messText));
    await page.goto(base + '#/photo/' + await page.evaluate(async (projectId) => (await window.__baudoku.db.byProject('photos', projectId))[0].id, pid));
    await page.locator('#drawOpen').click();
    await page.waitForFunction(() => window.__baudoku.draw);
    await page.locator('#draw-symbols').click();
    await page.locator('#symbolBar button[data-sym="kamin"]').click();
    await page.waitForFunction(() => window.__baudoku.draw.shapes().some((s) => s.kind === 'kamin'));
    if (!(await page.locator('#draw-save').isVisible())) await page.locator('#draw-fold').click();
    await page.locator('#draw-save').click();
    merke(tag, 'Zeichnen auf Foto', await page.evaluate(() => window.__baudoku.draw.shapes().some((s) => s.kind === 'kamin')));
    await page.locator('#draw-home').click();

    await page.goto(base + '#/p/' + pid + '?tab=notes');
    await page.getByRole('heading', { name: 'Gebäudedaten' }).waitFor();
    await page.locator('#geb-dachform').fill('Satteldach');
    await page.locator('#nt').fill('Gerüst steht');
    await page.locator('#nsave').click();
    await page.locator('[data-edit]').first().click();
    await page.locator('.modal textarea').fill('Gerüst steht und ist frei');
    await page.locator('.modal button', { hasText: 'Speichern' }).click();
    await page.waitForTimeout(300);
    const notizText = await page.locator('#nlist').innerText();
    merke(tag, 'Notiz ohne Änderungsdatum', /Gerüst steht und ist frei/.test(notizText) && !/bearb\./.test(notizText), notizText.slice(0, 180));

    await page.goto(base + '#/p/' + pid + '?tab=sketches');
    await page.locator('#newSheet').click();
    await page.locator('.modal button', { hasText: 'Blatt anlegen' }).click();
    await page.waitForFunction(() => window.__baudoku.draw);
    await werkzeuge(page);
    await page.locator('#draw-line').click();
    const at = (nx, ny) => page.evaluate(([x, y]) => window.__baudoku.draw.clientPoint(x, y), [nx, ny]);
    const canvas = page.locator('#drawCanvas');
    const a = await at(0.2, 0.3), b = await at(0.8, 0.3);
    await canvas.dispatchEvent('pointerdown', { clientX: a.x, clientY: a.y, pointerId: 1, pointerType: touch ? 'touch' : 'mouse', bubbles: true, button: 0, buttons: 1 });
    await canvas.dispatchEvent('pointermove', { clientX: b.x, clientY: b.y, pointerId: 1, pointerType: touch ? 'touch' : 'mouse', bubbles: true, button: 0, buttons: 1 });
    await canvas.dispatchEvent('pointerup', { clientX: b.x, clientY: b.y, pointerId: 1, pointerType: touch ? 'touch' : 'mouse', bubbles: true, button: 0 });
    await page.waitForFunction(() => window.__baudoku.draw.edges() >= 1);
    const leerText = await page.locator('body').innerText();
    merke(tag, 'Leere Skizze ohne Maße fehlen', !/Maße fehlen/.test(leerText));
    await werkzeuge(page);
    await page.locator('#draw-undo').click();
    await page.waitForFunction(() => window.__baudoku.draw.edges() === 0);
    await page.locator('#draw-redo').click();
    await page.waitForFunction(() => window.__baudoku.draw.edges() >= 1);
    merke(tag, 'Undo und Redo', true);

    await page.goto(base + '#/dachform/' + pid);
    await page.locator('#dachliste').waitFor();
    const vorlagen = await page.locator('.dach-karte').count();
    merke(tag, '25 Dachform-Vorlagen', vorlagen === 25, String(vorlagen));
    await page.goto(base + '#/dachform/' + pid + '/satteldach');
    await page.locator('#dachmass button[type="submit"]').click();
    await page.waitForFunction(() => window.__baudoku.draw && window.__baudoku.draw.edges() >= 7);
    merke(tag, 'Dachform-Skizze', true);

    await page.goto(base + '#/aufmass/' + pid);
    await page.locator('#aufmassliste').waitFor();
    merke(tag, 'Aufmaß 8 Dachformen', await page.locator('.dach-karte').count() === 8);
    for (const form of ['satteldach', 'walmdach', 'krueppelwalm', 'pultdach', 'mansard', 'winkeldach', 'flach-rechteck', 'flach-l']) {
      await page.goto(base + '#/aufmass/' + pid + '/' + form);
      await page.locator('#aufmassblatt button[type="submit"]').click();
      await page.waitForFunction(() => window.__baudoku.draw && window.__baudoku.draw.edges() >= 4);
      const txt = await page.locator('body').innerText();
      if (/Maße fehlen/.test(txt)) merke(tag, 'Aufmaß ' + form, false, 'Maße fehlen');
    }
    merke(tag, 'Aufmaß alle 8 Formen ohne Maße fehlen', !bericht.some((x) => x.tag === tag && x.bereich.startsWith('Aufmaß ') && !x.ok));
    await werkzeuge(page);
    await page.locator('#draw-3d').click();
    await page.locator('#auf3d').waitFor();
    merke(tag, '3D-Modell aus Aufmaß', await page.locator('#auf3d').count() === 1);

    await page.goto(base + '#/kataster/' + pid);
    await page.locator('#kSuch').click();
    merke(tag, 'Kataster ohne Adresse', /Adresse|Straße|Ort/.test(await page.locator('#kMsg').innerText()));
    await page.locator('#kStr').fill('Musterweg');
    await page.locator('#kNr').fill('1');
    await page.locator('#kOrt').fill('Musterstadt');
    await page.locator('#kSuch').click();
    await page.waitForFunction(() => /nicht erreichbar|nicht gefunden|Adresse|Dienst/.test(document.querySelector('#kMsg')?.textContent || ''));
    const katMsg = await page.locator('#kMsg').innerText();
    merke(tag, 'Kataster-Fehler bleibt verständlich', /nicht erreichbar|Dienst/.test(katMsg) && !/undefined|TypeError/.test(katMsg), katMsg.slice(0, 160));

    await page.goto(base + '#/p/' + pid + '?tab=sketches');
    await page.locator('#pdfSketch').click();
    await page.locator('#in-pdf').setInputFiles('/tmp/baudoku-audit-skizze.pdf');
    await page.waitForTimeout(1500);
    const nachPdf = await page.evaluate(() => location.hash);
    merke(tag, 'PDF-Import als Skizze', /#\/sheet\//.test(nachPdf) || /PDF/.test(await page.locator('body').innerText()), nachPdf);

    await page.goto(base + '#/p/' + pid + '?tab=sketches');
    await page.evaluate(async (projectId) => {
      for (let i = 1; i <= 6; i++) {
        const c = document.createElement('canvas');
        c.width = 48; c.height = 36;
        c.getContext('2d').fillRect(0, 0, 48, 36);
        const blob = await new Promise((r) => c.toBlob(r, 'image/jpeg', 0.8));
        await window.__baudoku.db.put('photos', {
          id: 'ki-' + projectId + '-' + i, projectId, created: Date.now() + i, time: Date.now(), timeKind: 'import',
          source: 'gallery', caption: 'KI ' + i, original: blob, stamped: blob, thumb: blob, width: 48, height: 36, measure: { items: [] },
        });
      }
    }, pid);
    await page.evaluate(() => localStorage.setItem('baudoku-ki', JSON.stringify({ key: 'test-key-lokal', model: 'gemini-2.5-flash' })));
    await page.goto(base + '#/settings');
    await page.locator('#kiModel').waitFor();
    const modell = await page.locator('#kiModel').inputValue();
    merke(tag, 'Altes Gemini-Modell wird migriert', modell === 'gemini-3.5-flash-lite', modell);
    merke(tag, 'Schlüssel ist maskiert', await page.locator('#kiKey').getAttribute('type') === 'password');
    await page.locator('#kiTest').click();
    await page.waitForFunction(() => /erfolgreich|fehlgeschlagen|abgelehnt|nicht verfügbar/.test(document.querySelector('#kiMsg')?.textContent || ''));
    merke(tag, 'KI-Verbindungstest mit Mock', /erfolgreich/.test(await page.locator('#kiMsg').innerText()));

    await page.goto(base + '#/ki-skizze/' + pid);
    await page.locator('[data-foto]').first().waitFor();
    const karten = page.locator('[data-foto]');
    const nFotos = await karten.count();
    for (let i = 0; i < Math.min(6, nFotos); i++) await karten.nth(i).click();
    const stand = await page.locator('#kiDateiStand').innerText();
    merke(tag, 'KI-Auswahl über 4 Fotos', /6 \/ 12/.test(stand), stand);
    await page.locator('#kiLos').click();
    await page.locator('#kiBauen').waitFor({ timeout: 15000 });
    await page.locator('#kiBauen').click();
    await page.waitForFunction(() => window.__baudoku.draw && window.__baudoku.draw.shapes().some((s) => s.kind === 'gully'));
    merke(tag, 'KI-Grundskizze mit Ablauf und RWA', await page.evaluate(() => window.__baudoku.draw.shapes().some((s) => s.kind === 'rwa')));

    await page.goto(base + '#/sheet/' + await page.evaluate(async (projectId) => {
      const sheets = await window.__baudoku.db.byProject('sheets', projectId);
      return sheets.find((s) => (s.doc?.shapes || []).some((x) => x.kind === 'gully'))?.id;
    }, pid));
    await page.waitForFunction(() => window.__baudoku.draw);
    await werkzeuge(page);
    await page.locator('#draw-symbols').click();
    for (const id of ['regenfallrohr', 'sekurant', 'rwa', 'velux', 'gaube', 'dachausstieg', 'lichtkuppel']) {
      await page.locator(`#symbolBar button[data-sym="${id}"]`).click();
    }
    const legend = await page.evaluate(() => window.__baudoku.draw.legend());
    merke(tag, 'Legende mit neuen Symbolen', ['Ablauf', 'RWA Lichtkuppel', 'Sekuranten', 'Regenfallrohr', 'VELUX Fenster', 'Gaube', 'Dachausstieg'].every((n) => legend.includes(n)), legend.join(', '));

    await page.evaluate(async (projectId) => {
      await window.__baudoku.db.put('sheets', {
        id: 'altgully-' + projectId, projectId, created: 1, updated: 1, title: 'Alt Gully', width: 1000, height: 1400, strokes: [],
        doc: { next: 2, nodes: [], edges: [], strokes: [], texts: [], rights: [], parallels: [], seq: [], chains: [], shapes: [
          { id: 'g', kind: 'gully', x: 0.4, y: 0.4, d: 0.03, text: 'Gully', color: '#111', symbol: true },
        ] },
      });
    }, pid);
    await page.goto(base + '#/sheet/altgully-' + pid);
    await page.waitForFunction(() => window.__baudoku.draw);
    merke(tag, 'Alte Gully-Daten laden als Ablauf', (await page.evaluate(() => window.__baudoku.draw.legend())).includes('Ablauf'));

    await page.goto(base + '#/p/' + pid + '?tab=export');
    await page.locator('#mkPdf').click();
    await page.waitForFunction(() => window.__baudoku.lastPdf && window.__baudoku.lastPdf.size > 2000, null, { timeout: 40000 });
    const pdfBytes = await page.evaluate(async () => Array.from(new Uint8Array(await window.__baudoku.lastPdf.arrayBuffer())));
    const pdfPath = `/tmp/baudoku-audit-${tag}.pdf`;
    writeFileSync(pdfPath, Buffer.from(pdfBytes));
    const pdfText = execFileSync('pdftotext', ['-layout', pdfPath, '-'], { encoding: 'utf8' });
    const iSk = pdfText.indexOf('Walmdach (KI)');
    const i3d = pdfText.indexOf('3D-Modell');
    const iNo = pdfText.indexOf('Gerüst steht');
    const iFo = pdfText.lastIndexOf('Fotodokumentation');
    const sattelAt = pdfText.search(/(?:^|\n|\f)Satteldach\s*$/m);
    const sattelBlock = sattelAt >= 0 ? pdfText.slice(sattelAt, sattelAt + 280) : '';
    merke(tag, 'PDF-Reihenfolge und Texte', iSk >= 0 && i3d > iSk && iNo > i3d && iFo > iNo && !/Maße fehlen|bearb\./.test(pdfText) && sattelBlock && !/leeres Blatt/.test(sattelBlock) && /Dachform\/Eindeckung/.test(pdfText), JSON.stringify({ iSk, i3d, iNo, iFo, sattel: sattelBlock.replace(/\s+/g, ' ').slice(0, 140) }));

    await page.locator('#mkZip').click();
    await page.locator('#zipOut [data-act="download"]').waitFor({ timeout: 20000 });
    const [download] = await Promise.all([
      page.waitForEvent('download'),
      page.locator('#zipOut [data-act="download"]').click(),
    ]);
    const zipPath = `/tmp/baudoku-audit-${tag}.zip`;
    await download.saveAs(zipPath);
    await page.goto(base + '#/settings');
    await page.locator('#imp').click();
    await page.locator('#in-import').setInputFiles(zipPath);
    await page.waitForFunction(() => /importiert/.test(document.querySelector('#toast')?.textContent || ''), null, { timeout: 20000 });
    const nachImport = await page.evaluate(async () => {
      const projects = await window.__baudoku.db.all('projects');
      const photos = await window.__baudoku.db.all('photos');
      const sheets = await window.__baudoku.db.all('sheets');
      const notes = await window.__baudoku.db.all('notes');
      return { projects: projects.length, photos: photos.length, sheets: sheets.length, notes: notes.length, aufmass3d: sheets.some((s) => s.aufmass), markup: photos.some((p) => p.markup?.doc?.shapes?.length) };
    });
    merke(tag, 'ZIP-Reimport behält Fotos, Skizzen, Notizen und 3D', nachImport.projects >= 2 && nachImport.photos >= 2 && nachImport.sheets >= 2 && nachImport.notes >= 2 && nachImport.aufmass3d && nachImport.markup, JSON.stringify(nachImport));

    await page.goto(base + '#/');
    await page.locator(`[data-projekt-menu="${pid}"]`).click();
    await page.locator('.modal button', { hasText: 'Archivieren' }).click();
    await page.waitForTimeout(300);
    const archivStand = await page.evaluate(async (id) => {
      const p = await window.__baudoku.db.get('projects', id);
      const sichtbar = [...document.querySelectorAll('.card .t')].map((el) => el.textContent);
      return { archiv: p?.archiv === true, sichtbar };
    }, pid);
    merke(tag, 'Archivieren nimmt Projekt aus der Liste', archivStand.archiv && !archivStand.sichtbar.includes('Audit ' + tag + ' neu'), JSON.stringify(archivStand));
    await page.locator('#archivOrdner').click();
    await page.locator('[data-wiederherstellen]').click();
    await page.goto(base + '#/');
    merke(tag, 'Wiederherstellen', (await page.locator('body').innerText()).includes('Audit ' + tag + ' neu'));
    await page.locator('#q').fill('kein-treffer-xyz');
    await page.waitForTimeout(200);
    merke(tag, 'Suche ohne Treffer', /Keine Treffer/.test(await page.locator('body').innerText()));
    await page.locator('#q').fill('');

    await page.goto(base + '#/settings');
    await page.locator('input[name="firma"]').fill('Musterbetrieb');
    await page.locator('[data-head]').nth(1).click();
    await page.locator('#sf button[type="submit"]').click();
    await page.locator('#kiDel').click();
    merke(tag, 'Einstellungen und Schlüssel löschen', await page.locator('#kiKey').inputValue() === '');
    const manifest = await page.evaluate(async () => (await fetch('./manifest.webmanifest')).ok);
    const sw = await page.evaluate(async () => (await fetch('./sw.js')).text());
    merke(tag, 'Manifest und Service Worker', manifest && /baudoku-v1\.10\./.test(sw) && /js\/ki\.js/.test(sw) && /js\/aufmass-3d\.js/.test(sw));

    ov = await overflow(page);
    merke(tag, 'Projektliste ohne Überlauf', ov.bad.length === 0 && ov.scroll <= ov.client + 2, JSON.stringify(ov));
    const appFehler = errors.filter((e) => !/^console Failed to load resource/.test(e));
    merke(tag, 'Keine Konsolenfehler', appFehler.length === 0, appFehler.slice(0, 8).join(' | '));
    if (tag === '390') await page.screenshot({ path: join(art, 'baudoku-funktionstest-390.png') });
    await page.close();
    } catch (e) {
      merke(tag, 'Ablauf abgebrochen', false, String(e && e.message || e).slice(0, 300));
      await page.close().catch(() => {});
    }
  }
} finally {
  writeFileSync(join(art, 'funktionstest-audit.json'), JSON.stringify(bericht, null, 2));
  await browser.close();
  child.kill();
}
const fails = bericht.filter((x) => !x.ok);
console.log('AUDIT', bericht.length, 'checks', fails.length, 'fails');
if (fails.length) process.exitCode = 1;
