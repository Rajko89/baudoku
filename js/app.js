// Baudoku – Hauptanwendung (Views, Router)
import * as db from './db.js';
import { $, $$, esc, uid, fmtDate, noteStamp, fmtNum, fmtCoord, fmtBytes, isoDate, parseNum, formelPruefung, toast, modal, confirmDlg, loadImg, canvasToBlob, downloadBlob, shareOrDownload, shareOrDownloadMany, safeName, HEADER_COLORS } from './util.js';
import { bindeDiktat } from './diktat.js';
import { startGeo, stopGeo, getFix, onGeo, geoState, reverseGeocode, processImage, liveCamera, photoWhen } from './media.js';
import { readExif } from './exif.js';
import { emptyMeasure, measureValue, planeSummary } from './geom.js';
import { mountEditor, rectify, fmtVal } from './measure.js';
import { buildPdf } from './pdf.js';
import { exportZip, importFile } from './backup.js';
import { resyncProjectSketches } from './sketch.js';
import { mountDraw, paintDoc, paintAttribution } from './draw.js';
import { sketchProposals, importLegacyStrokes, importLegacySketch, legacyStrokes, cloneSketchDoc, partSummary } from './plan.js';
import { skizzeAusPdf } from './pdf-skizze.js';
import { meldung, sucheGemeinden, sucheGebaeude, lagePasst, leseUmfeld, bboxOf, grundrissDokument, katasterSkizzen, luftbildAusschnitt, luftbildUmPunkt, luftbildUrl, flugInfoUrl, parseFlugdatum, pixelAufBild, ohneQuellenhinweis, geokodiere, landAus, utmAusWgs, gebaeudeUmPunkt, hinweisKeinDienst, hinweisNurLuft, hinweisNurUmriss } from './kataster.js';
import { gebaeudeAus, GEBAEUDE_FELDER } from './gebaeude.js';
import { DACHFORMEN, dachVorschau, dachZeichnung, dachform } from './dachformen.js';
import { AUFMASS_FORMEN, aufmassForm, aufmassFelder, aufmassVorschau, ergaenzeAufmass, aufmassZeichnung, kennzahlenText, komma } from './aufmass-blatt.js';
import { baueModell, mount3d } from './aufmass-3d.js';
import { mengenListe, mengenCsv, DACHAUSRICHTUNG, ausrichtungText, berlinDatum, deZahl, stueck, istFlaechenskizze, skizzenZaehler } from './mengen.js';

import { ladeKiEinstellungen, speichereKiEinstellungen, loescheKiSchluessel, KI_MODELLE, KI_MODELL_STANDARD, KI_MAX_FOTOS, KI_TYPEN, flaechenListe, frageGemini, testeVerbindung, promptAufbauten, promptSkizze, parseAufbautenAntwort, parseSkizzeAntwort, zaehleTreffer, setzeAufbauten, grundskizzeAusKi, komprimiereBild, komprimierungFuer } from './ki.js';
import { sichtbareProjekte, istArchiv } from './archiv.js';
import { sumSelected, formatCalcText } from './sketch-calc.js';

const APP_VERSION = 'baudoku-v1.10.11';
const APP = $('#app');
const DEFAULTS = { firma: '', bearbeiter: '', geocode: true, stampFirma: true, stampTime: false, pdfStamped: true, header: 'blue' };
function applyHeader(id) {
  const key = HEADER_COLORS[id] ? id : 'blue';
  document.documentElement.dataset.header = key;
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute('content', HEADER_COLORS[key].bg);
}
const UNITS = ['m²', 'm', 'Stk', 'lfm', 'psch', 'h', 'm³', 'kg'];
let cleanup = [];
const urls = []; const url = b => { if (!b) return ''; const u = URL.createObjectURL(b); urls.push(u); return u; };
async function settings() { return { ...DEFAULTS, ...(await db.getSetting('app', {})) }; }
window.__baudoku = { db, version: APP_VERSION };

/* ---------- Router ---------- */
function parseHash() { const h = location.hash.slice(1) || '/'; const [p, q] = h.split('?'); return { parts: p.split('/').filter(Boolean), q: new URLSearchParams(q || '') }; }
export const go = h => { if (location.hash === h) route(); else location.hash = h; };
let routeKette = Promise.resolve();
function route() {
  routeKette = routeKette.then(routeJetzt, routeJetzt);
  return routeKette;
}
async function routeJetzt() {
  cleanup.forEach(f => { try { f(); } catch (e) { } }); cleanup = [];
  while (urls.length) URL.revokeObjectURL(urls.pop());
  $('#modal-root').innerHTML = '';
  const { parts, q } = parseHash();
  try {
    if (!parts.length) return await viewList();
    if (parts[0] === 'archiv') return await viewArchiv();
    if (parts[0] === 'new') return await viewEditProject(null);
    if (parts[0] === 'settings') return await viewSettings();
    if (parts[0] === 'p' && parts[2] === 'edit') return await viewEditProject(parts[1]);
    if (parts[0] === 'p') return await viewProject(parts[1], q.get('tab') || 'photos', q);
    if (parts[0] === 'photo') return await viewPhoto(parts[1]);
    if (parts[0] === 'measure') return await viewMeasure(parts[1], q);
    if (parts[0] === 'sketch') return await viewSketch(parts[1]);
    if (parts[0] === 'draw') return await viewDraw(parts[1]);
    if (parts[0] === 'sheet') return await viewSheet(parts[1]);
    if (parts[0] === 'kataster') return await viewKataster(parts[1]);
    if (parts[0] === 'dachform' && parts[2]) return await viewDachformMass(parts[1], parts[2]);
    if (parts[0] === 'dachform') return await viewDachformen(parts[1]);
    if (parts[0] === 'aufmass' && parts[2]) return await viewAufmassBlatt(parts[1], parts[2], q);
    if (parts[0] === 'aufmass') return await viewAufmassFormen(parts[1]);
    if (parts[0] === 'aufmass3d') return await viewAufmass3d(parts[1]);
    if (parts[0] === 'ki-aufbauten') return await viewKiAufbauten(parts[1], parts[2]);
    if (parts[0] === 'ki-skizze') return await viewKiSkizze(parts[1]);
    go('#/');
  } catch (e) { console.error(e); APP.innerHTML = `<main><div class="card">Fehler: ${esc(e.message)}</div><a class="btn" href="#/">Zur Übersicht</a></main>`; }
}
window.addEventListener('hashchange', route);
const header = (title, { back, sub, right = '' } = {}) => `<header class="hdr">${back ? `<button class="ib" data-nav="${esc(back)}" aria-label="Zurück">←</button>` : '<span style="width:8px"></span>'}<h1>${esc(title)}${sub ? `<span class="sub">${esc(sub)}</span>` : ''}</h1>${right}</header>`;
let fotoAuswahl = false;
APP.addEventListener('click', e => {
  const del = e.target.closest('[data-del-project]');
  if (del) { e.preventDefault(); e.stopPropagation(); deleteProjectFlow(del.dataset.delProject); return; }
  const menu = e.target.closest('[data-projekt-menu]');
  if (menu) { e.preventDefault(); e.stopPropagation(); projektMenu(menu.dataset.projektMenu); return; }
  const zurueck = e.target.closest('[data-wiederherstellen]');
  if (zurueck) { e.preventDefault(); e.stopPropagation(); projektArchiv(zurueck.dataset.wiederherstellen, false); return; }
  const draw = e.target.closest('[data-draw]');
  if (draw) { e.preventDefault(); e.stopPropagation(); go('#/draw/' + draw.dataset.draw); return; }
  const delSheet = e.target.closest('[data-del-sheet]');
  if (delSheet) { e.preventDefault(); e.stopPropagation(); deleteSheetFlow(delSheet.dataset.delSheet); return; }
  const n = e.target.closest('[data-nav]'); if (n) { e.preventDefault(); go(n.dataset.nav); }
});

/* ---------- Projektliste ---------- */
function projektKarte(p, c, cover, { wiederherstellen = false } = {}) {
  const menu = wiederherstellen
    ? `<button type="button" class="btn" data-wiederherstellen="${esc(p.id)}">Wiederherstellen</button>`
    : `<button type="button" class="btn sm" data-projekt-menu="${esc(p.id)}" aria-label="Menü ${esc(p.name)}">⋯</button>`;
  return `<div class="card" data-nav="#/p/${p.id}"><div class="th" style="${cover ? `background-image:url(${url(cover.thumb)})` : ''}">${cover ? '' : '🏠'}</div>
        <div class="meta"><div class="t">${esc(p.name)}</div><div class="small">${esc([p.kunde, p.adresse].filter(Boolean).join(' · ') || '–')}</div>
        <div class="small">${p.bvnr ? 'BV ' + esc(p.bvnr) + ' · ' : ''}${fmtDate(p.datum)} · 📷 ${c.p} · 📝 ${c.n}</div></div>
        ${menu}
        </div>`;
}
async function viewList() {
  const projects = (await db.all('projects')).sort((a, b) => (b.updated || 0) - (a.updated || 0));
  const photos = await db.all('photos'); const notes = await db.all('notes');
  const cnt = projektZaehler(photos, notes);
  const archivZahl = projects.filter(istArchiv).length;
  APP.innerHTML = header('Baudoku', { sub: 'Projekte · ' + APP_VERSION.replace('baudoku-', ''), right: `<button class="ib" data-nav="#/settings" aria-label="Einstellungen">⚙</button>` }) +
    `<main><div class="search"><input class="inp" id="q" type="search" placeholder="Projekt, Kunde, Adresse, BV-Nr. suchen" autocomplete="off"></div>
    <button type="button" class="archiv-ordner" data-nav="#/archiv" id="archivOrdner"><span>Archiv</span><b>${archivZahl}</b></button>
    <div class="plist" id="plist"></div></main><button class="btn primary fab" data-nav="#/new">＋ Neues Projekt</button>`;
  const render = () => {
    const q = $('#q').value.trim();
    const list = sichtbareProjekte(projects, { archiv: false, suche: q });
    $('#plist').innerHTML = list.length ? list.map(p => {
      const c = cnt[p.id] || { p: 0, n: 0 }; const cover = photos.find(x => x.id === p.coverPhotoId) || c.th;
      return projektKarte(p, c, cover);
    }).join('') : `<div class="empty">${sichtbareProjekte(projects, { archiv: false }).length ? 'Keine Treffer.' : 'Noch keine Projekte.<br>Tippe auf „Neues Projekt“.'}</div>`;
  };
  $('#q').addEventListener('input', render); render();
}
async function viewArchiv() {
  const projects = (await db.all('projects')).sort((a, b) => (b.archiviert || b.updated || 0) - (a.archiviert || a.updated || 0));
  const photos = await db.all('photos'); const notes = await db.all('notes');
  const cnt = projektZaehler(photos, notes);
  APP.innerHTML = header('Archiv', { back: '#/' }) +
    `<main><div class="search"><input class="inp" id="q" type="search" placeholder="Im Archiv suchen" autocomplete="off"></div>
    <div class="plist" id="plist"></div></main>`;
  const render = () => {
    const q = $('#q').value.trim();
    const list = sichtbareProjekte(projects, { archiv: true, suche: q });
    $('#plist').innerHTML = list.length ? list.map(p => {
      const c = cnt[p.id] || { p: 0, n: 0 }; const cover = photos.find(x => x.id === p.coverPhotoId) || c.th;
      return projektKarte(p, c, cover, { wiederherstellen: true });
    }).join('') : `<div class="empty">${sichtbareProjekte(projects, { archiv: true }).length ? 'Keine Treffer.' : 'Keine archivierten Projekte.'}</div>`;
  };
  $('#q').addEventListener('input', render); render();
}
function projektZaehler(photos, notes) {
  const cnt = {};
  photos.forEach(p => { (cnt[p.projectId] ||= { p: 0, n: 0, th: null, t: 0 }).p++; if (p.created > cnt[p.projectId].t) { cnt[p.projectId].t = p.created; cnt[p.projectId].th = p; } });
  notes.forEach(n => (cnt[n.projectId] ||= { p: 0, n: 0 }).n++);
  return cnt;
}
async function projektMenu(id) {
  const p = await db.get('projects', id); if (!p) return;
  const wahl = await modal({ title: p.name, stack: true, buttons: [{ label: 'Archivieren', value: 'archiv', cls: 'primary' }, { label: 'Löschen', value: 'loeschen', cls: 'danger' }, { label: 'Abbrechen', value: null }] });
  if (wahl === 'loeschen') return deleteProjectFlow(id);
  if (wahl !== 'archiv') return;
  await projektArchiv(id, true);
}
async function projektArchiv(id, archiv) {
  const p = await db.get('projects', id); if (!p) return;
  p.archiv = archiv;
  if (archiv) p.archiviert = Date.now();
  else delete p.archiviert;
  await db.put('projects', p);
  toast(archiv ? 'Ins Archiv gelegt' : 'Wiederhergestellt');
  route();
}

/* ---------- Projekt anlegen / bearbeiten ---------- */
async function viewEditProject(id) {
  const p = id ? await db.get('projects', id) : { id: uid(), name: '', kunde: '', adresse: '', bvnr: '', datum: isoDate(), notiz: '', created: Date.now() };
  if (!p) return go('#/');
  APP.innerHTML = header(id ? 'Projekt bearbeiten' : 'Neues Projekt', { back: id ? `#/p/${id}` : '#/' }) + `<main><form id="pf" class="card" novalidate>
    <label class="f">Projektname *<input name="name" required value="${esc(p.name)}" placeholder="z. B. Neueindeckung EFH Müller"></label>
    <label class="f">Kunde<input name="kunde" value="${esc(p.kunde)}" autocomplete="off"></label>
    <label class="f">Adresse<input name="adresse" value="${esc(p.adresse)}" placeholder="Straße Nr., PLZ Ort"></label>
    <button type="button" class="btn sm" id="locAddr" style="margin:-4px 0 12px">📍 Adresse vom aktuellen Standort</button>
    <div class="grid2"><label class="f">Bauvorhaben-Nr.<input name="bvnr" value="${esc(p.bvnr)}"></label>
    <label class="f">Datum<input name="datum" type="date" value="${esc(p.datum)}"></label></div>
    <label class="f">Notiz<textarea name="notiz">${esc(p.notiz)}</textarea></label>
    <button class="btn primary block" type="submit">Speichern</button>
    ${id ? '<button type="button" class="btn danger block" id="delP" style="margin-top:10px">Projekt löschen</button>' : ''}</form></main>`;
  const f = $('#pf');
  $('#locAddr').onclick = async () => { toast('Standort wird ermittelt …'); const fx = await getFix(30000); if (!fx) return toast('Kein GPS-Standort verfügbar'); const a = await reverseGeocode(fx.lat, fx.lon); f.adresse.value = a || fmtCoord(fx.lat, fx.lon); };
  f.addEventListener('submit', async e => {
    e.preventDefault(); if (!f.name.value.trim()) { f.name.focus(); return toast('Bitte Projektname eingeben'); }
    ['name', 'kunde', 'adresse', 'bvnr', 'datum', 'notiz'].forEach(k => p[k] = f[k].value.trim());
    p.updated = Date.now(); await db.put('projects', p); toast('Projekt gespeichert'); go(`#/p/${p.id}`);
  });
  if (id) $('#delP').onclick = () => deleteProjectFlow(id);
}
async function deleteProjectFlow(id) {
  const p = await db.get('projects', id); if (!p) return;
  const choice = await modal({
    title: 'Projekt löschen?',
    html: `<p><b>${esc(p.name)}</b> wird mit allen Fotos, Notizen, Aufmaßpositionen, Skizzen, Ausgangsbildern und Rechenwegen gelöscht. Andere Projekte bleiben unverändert.</p><p>Vor dem Löschen ein ZIP-Backup erstellen?</p>`,
    buttons: [{ label: 'Abbrechen', value: null }, { label: 'Backup (ZIP)', value: 'backup' }, { label: 'Endgültig löschen', value: 'delete', cls: 'danger' }],
  });
  if (choice === 'backup') {
    toast('Backup wird erstellt …');
    const blob = await exportZip([id]);
    await shareOrDownload(blob, `Baudoku_Backup_${safeName(p.name)}_${isoDate()}.zip`, `Backup ${p.name}`);
    toast('Backup erstellt. Das Projekt ist noch da.');
    return;
  }
  if (choice !== 'delete') return;
  await db.deleteProject(id);
  toast('Projekt gelöscht');
  go('#/');
}
const touchProject = async pid => { const p = await db.get('projects', pid); if (p) { p.updated = Date.now(); await db.put('projects', p); } };

/* ---------- Foto hinzufügen ---------- */
async function addPhoto(pid, blob, source) {
  const project = await db.get('projects', pid); const s = await settings();
  let time = Date.now(), lat = null, lon = null, acc = null, timeKind = 'capture';
  const ex = source === 'rectified' ? null : await readExif(blob);
  if (source === 'gallery') {
    if (ex?.time) { time = ex.time; timeKind = 'exif'; }
    else { time = blob.lastModified || Date.now(); timeKind = 'import'; }
    if (ex?.lat != null) { lat = ex.lat; lon = ex.lon; acc = ex.acc ?? null; }
  } else if (source !== 'rectified') {
    if (ex?.time) time = ex.time;
    const f = await getFix(180000);
    if (f) { lat = f.lat; lon = f.lon; acc = f.acc; }
    else if (ex?.lat != null) { lat = ex.lat; lon = ex.lon; acc = ex.acc ?? null; }
  }
  let address = '';
  if (lat != null && s.geocode) {
    try { address = await reverseGeocode(lat, lon); } catch { address = ''; }
  }
  const capture = source === 'camera' || source === 'live';
  const original = new Blob([blob], { type: blob.type || 'image/jpeg' });
  const meta = { projectName: project.name, firma: s.stampFirma ? s.firma : '', time, lat, lon, acc, address, projectAddress: (project.adresse || '').trim(), source, timeKind, showTime: !!s.stampTime && capture, stamp: capture };
  const r = await processImage(original, meta);
  const rec = { id: uid(), projectId: pid, created: Date.now(), time, timeKind, lat, lon, acc, address: address || (lat == null ? (project.adresse || '').trim() : ''), source, caption: '', original, stamped: capture ? r.stamped : original, thumb: r.thumb, width: r.width, height: r.height, measure: emptyMeasure() };
  await db.put('photos', rec); await touchProject(pid);
  if (navigator.storage?.persist) navigator.storage.persist().catch(() => { });
  if ((source === 'camera' || source === 'live') && lat == null) toast('Foto mit Datum gespeichert. Ort nicht verfügbar – Standort für diese Seite erlauben.');
  return rec;
}
async function addFiles(pid, files, source) {
  let n = 0;
  for (const f of files) {
    if (!f.type.startsWith('image/') && !/\.(jpe?g|png|webp|heic)$/i.test(f.name || '')) continue;
    toast(`Foto ${++n}/${files.length} wird verarbeitet …`, 10000);
    try { await addPhoto(pid, f, source); } catch (e) { console.error(e); toast('Bild konnte nicht gelesen werden (Format?)'); return; }
  }
  if (n) toast(n > 1 ? `${n} Fotos gespeichert` : 'Foto gespeichert');
}
async function restamp(ph) {
  const project = await db.get('projects', ph.projectId); const s = await settings();
  if (!ph.address && ph.lat != null && s.geocode) ph.address = await reverseGeocode(ph.lat, ph.lon);
  const capture = ph.source === 'camera' || ph.source === 'live';
  const r = await processImage(ph.original, { projectName: project.name, firma: s.stampFirma ? s.firma : '', time: ph.time, lat: ph.lat, lon: ph.lon, acc: ph.acc, address: ph.address, projectAddress: (project.adresse || '').trim(), source: ph.source, timeKind: ph.timeKind, showTime: !!s.stampTime && capture, stamp: capture });
  if (!capture) { ph.thumb = r.thumb; await db.put('photos', ph); return; }
  ph.stamped = r.stamped; ph.thumb = r.thumb; await db.put('photos', ph);
}

/* ---------- Projektansicht mit Tabs ---------- */
async function loadSketchDoc(kind, id) {
  if (kind === 'sheet') { const s = await db.get('sheets', id); return s?.doc || importLegacyStrokes(s?.strokes || []); }
  if (kind === 'sketch') { const s = await db.get('sketches', id); return s?.doc || importLegacySketch(s || {}, s?.imgW, s?.imgH); }
  const p = await db.get('photos', id);
  return p?.markup?.doc || importLegacyStrokes(p?.markup?.strokes || []);
}
async function sketchImport(pid, photos, reload) {
  const box = $('#skImp'); if (!box) return;
  const sheets = await db.byProject('sheets', pid);
  const sketches = await db.byProject('sketches', pid);
  const phs = photos.filter((p) => p.markup?.doc || p.markup?.strokes?.length);
  const items = [
    ...sheets.map((s) => ({ kind: 'sheet', id: s.id, title: s.title || 'Leeres Blatt' })),
    ...sketches.map((s) => ({ kind: 'sketch', id: s.id, title: s.title || 'Flächenskizze' })),
    ...phs.map((p) => ({ kind: 'photo', id: p.id, title: p.caption || 'Foto-Skizze' })),
  ];
  box.innerHTML = `<h3 class="sec">Skizze wählen</h3>${items.map((s) => `<button type="button" class="btn block sk-src" data-kind="${esc(s.kind)}" data-id="${esc(s.id)}">${esc(s.title)}</button>`).join('') || '<p class="small">Keine Skizze im Projekt.</p>'}`;
  box.querySelectorAll('.sk-src').forEach((btn) => btn.onclick = async () => {
    const doc = await loadSketchDoc(btn.dataset.kind, btn.dataset.id);
    const prop = sketchProposals(doc);
    const rows = [...prop.sides, ...prop.areas];
    box.innerHTML = `<h3 class="sec">Vorschlag prüfen</h3><div id="skPrev">${rows.map((r, i) => `<label class="sk-row${r.missing || r.ambiguous || (r.free && r.kind === 'area') ? ' missing' : ''}" data-i="${i}">
      <input type="checkbox" data-take ${r.take ? 'checked' : ''} ${r.take ? '' : 'disabled'}>
      <span>${esc(r.bez)}</span>
      <input data-val inputmode="decimal" value="${r.value == null ? '' : String(r.value).replace('.', ',')}" placeholder="${r.missing ? 'Maß fehlt' : ''}" aria-label="${esc(r.bez)}">
      <b>${esc(r.unit || (r.kind === 'area' ? 'm²' : 'm'))}</b>
      ${r.missing ? '<em>Maß fehlt</em>' : ''}${r.ambiguous ? '<em>nicht eindeutig</em>' : ''}${r.derived ? '<em>abgeleitet</em>' : ''}${r.free && r.kind === 'area' ? '<em>Freie Linie</em>' : ''}
    </label>`).join('') || '<p>Nichts zu übernehmen.</p>'}</div><button type="button" class="btn primary block" id="skTake">Übernehmen</button>`;
    box.querySelectorAll('[data-val]').forEach((inp) => inp.addEventListener('input', () => {
      const row = inp.closest('.sk-row');
      const cb = row.querySelector('[data-take]');
      const note = row.querySelector('em')?.textContent || '';
      if (/nicht eindeutig|Freie Linie/.test(note)) return;
      const n = parseNum(inp.value);
      if (inp.value.trim() && isFinite(n)) { cb.disabled = false; row.classList.remove('missing'); }
    }));
    $('#skTake').onclick = async () => {
      const amNow = await db.byProject('aufmass', pid);
      let n = amNow.reduce((m, r) => Math.max(m, parseInt(r.pos, 10) || 0), 0);
      let added = 0;
      for (const lab of box.querySelectorAll('.sk-row')) {
        const cb = lab.querySelector('[data-take]');
        if (!cb || !cb.checked || cb.disabled) continue;
        const src = rows[+lab.dataset.i];
        const raw = lab.querySelector('[data-val]').value.trim();
        const num = parseNum(raw);
        if (!raw || !isFinite(num)) continue;
        n += 1; added += 1;
        const row = { id: uid(), projectId: pid, order: Date.now() + n, pos: String(n).padStart(2, '0'), bez: src.bez, menge: num, expr: raw, einheit: src.kind === 'area' ? 'm²' : (src.unit || 'm'), manual: false, fromSketch: true };
        if (src.kind === 'area') row.calc = { ok: true, result: num, steps: src.steps || [], parts: src.parts || [], faceLabel: src.bez, shapeLabel: 'Skizze', areaKind: 'projection', areaKindLabel: 'aus Maßen', isDeduction: false, edges: [], formula: ((src.steps || []).find((s) => s.startsWith('Formel:')) || '').replace('Formel: ', ''), substitution: ((src.steps || []).at(-1) || '').replace('Rechnung: ', ''), missing: [] };
        await db.put('aufmass', row);
      }
      toast(added ? `${added} Positionen übernommen` : 'Nichts übernommen');
      reload();
    };
  });
}
async function viewProject(pid, tab, q) {
  const p = await db.get('projects', pid); if (!p) return go('#/');
  const [photos, notes, am, sketches, sheets] = await Promise.all([db.byProject('photos', pid), db.byProject('notes', pid), db.byProject('aufmass', pid), db.byProject('sketches', pid), db.byProject('sheets', pid)]);
  sheets.sort((a, b) => (b.updated || 0) - (a.updated || 0));
  photos.sort((a, b) => a.time - b.time || a.created - b.created); notes.sort((a, b) => b.created - a.created); am.sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
  const no = new Map(photos.map((x, i) => [x.id, i + 1]));
  const drawnPhotos = photos.filter((p) => p.markup?.doc || (p.markup?.strokes || []).length).length;
  const fotoSkizzen = photos.filter((p) => p.markup?.doc || (p.markup?.strokes || []).length);
  const tabs = [['photos', '📷', 'Fotos', photos.length], ['notes', '📝', 'Notizen', notes.length], ['aufmass', '📐', 'Aufmaß', am.length], ['sketches', '✏️', 'Skizze', fotoSkizzen.length + sheets.length + sketches.length], ['export', '📄', 'Export', '']];
  APP.innerHTML = header(p.name, { back: istArchiv(p) ? '#/archiv' : '#/', sub: [p.kunde, p.adresse].filter(Boolean).join(' · ') || (p.bvnr ? 'BV ' + p.bvnr : ''), right: `<button class="ib" data-nav="#/p/${pid}/edit" aria-label="Bearbeiten">✎</button>` }) +
    `<main id="tab"></main><nav class="tabs">${tabs.map(([k, i, l, c]) => `<button data-tab="${k}" class="${k === tab ? 'on' : ''}"><span>${i}</span>${l}${c !== '' ? ` (${c})` : ''}</button>`).join('')}</nav>`;
  $$('.tabs button').forEach(b => b.onclick = () => history.replaceState(null, '', `#/p/${pid}?tab=${b.dataset.tab}`) || route());
  const T = $('#tab');
  const reload = () => route();

  if (tab === 'photos') {
    const appSet = await settings();
    startGeo(); cleanup.push(stopGeo);
    fotoAuswahl = false;
    const gewaehlt = new Set();
    const fotoName = (ph, nr) => `${safeName(p.name)}_${isoDate(ph.time || ph.created || Date.now())}_${nr}.jpg`;
    T.innerHTML = `<div class="gps"><span class="dot" id="gdot"></span><span id="gtxt">GPS wird gesucht …</span></div>
      ${photos.length ? `<button type="button" class="btn block" id="bSel">Auswählen</button>
      <div class="row pick-bar" id="pickBar" hidden>
        <button type="button" class="btn primary" id="bShare" disabled>Teilen</button>
        <button type="button" class="btn" id="bDlMany" disabled>Herunterladen</button>
      </div>` : ''}
      <div class="pgrid">${photos.map((x, i) => {
        const amFoto = notes.filter((n) => n.photoId === x.id).map((n) => n.text).filter(Boolean).join(' · ');
        return `<div class="shot"><div class="ph" data-nav="#/photo/${x.id}" data-pick="${x.id}" style="background-image:url(${url(x.thumb)})"><span class="tag">${i + 1}</span><span class="pickmark" hidden></span>${x.source === 'sketch' ? '<span class="tag m">Skizze</span>' : ''}${x.measure?.items?.length ? `<span class="tag m">📐 ${x.measure.items.length}</span>` : ''}<div class="cap">${esc(ohneQuellenhinweis(x.caption) || photoWhen(x, appSet))}</div></div>${amFoto ? `<div class="photo-note">${esc(amFoto)}</div>` : ''}<button type="button" class="btn block draw-label" data-draw="${x.id}">✎ Zeichnen</button></div>`;
      }).join('')}</div>
      ${photos.length ? '' : '<div class="empty">Noch keine Fotos.<br>Foto aufnehmen oder aus der Galerie wählen.</div>'}
      <div class="actions-sticky"><button class="btn primary block" id="bCam" style="min-height:64px;font-size:1.1rem">📷 Foto aufnehmen</button>
      <div class="grid2" style="margin-top:8px"><button class="btn" id="bLive">🎥 Live-Kamera (Serie)</button><button class="btn" id="bGal">🖼 Aus Galerie</button></div>
      <button class="btn block" id="bSketch" style="margin-top:8px;min-height:54px">Leere Skizze</button></div>`;
    const upd = () => { const g = geoState(); const d = $('#gdot'), t = $('#gtxt'); if (!d) return;
      if (g.fix) { const a = g.fix.acc; d.className = 'dot ' + (a <= 15 ? 'ok' : a <= 50 ? 'mid' : 'bad'); t.textContent = `GPS ±${fmtNum(a, 0)} m · ${fmtCoord(g.fix.lat, g.fix.lon, 5)}`; }
      else { d.className = 'dot' + (g.err ? ' bad' : ''); t.textContent = !g.supported ? 'GPS nicht unterstützt – Datum wird trotzdem gestempelt' : g.err ? g.err + ' – Datum wird gestempelt, Ort fehlt' : 'GPS wird gesucht …'; } };
    cleanup.push(onGeo(upd)); upd();
    const inCam = $('#in-camera'), inGal = $('#in-gallery');
    inCam.onchange = async () => { const fs = [...inCam.files]; inCam.value = ''; await addFiles(pid, fs, 'camera'); reload(); };
    inGal.onchange = async () => { const fs = [...inGal.files]; inGal.value = ''; await addFiles(pid, fs, 'gallery'); reload(); };
    const markierung = () => {
      $$('.ph[data-pick]').forEach((el) => {
        const an = gewaehlt.has(el.dataset.pick);
        el.classList.toggle('picked', an);
        const m = el.querySelector('.pickmark');
        if (m) { m.hidden = !fotoAuswahl; m.textContent = an ? '✓' : ''; }
      });
      const bar = $('#pickBar');
      if (bar) bar.hidden = !fotoAuswahl;
      const n = gewaehlt.size;
      const share = $('#bShare');
      const dl = $('#bDlMany');
      if (share) { share.disabled = !n; share.textContent = n ? `Teilen (${n})` : 'Teilen'; }
      if (dl) dl.disabled = !n;
      const sel = $('#bSel');
      if (sel) sel.textContent = fotoAuswahl ? 'Fertig' : 'Auswählen';
    };
    const dateien = () => [...gewaehlt].map((id) => {
      const ph = photos.find((x) => x.id === id);
      return ph ? { blob: ph.stamped || ph.original, name: fotoName(ph, no.get(id)) } : null;
    }).filter(Boolean);
    if ($('#bSel')) $('#bSel').onclick = () => { fotoAuswahl = !fotoAuswahl; if (!fotoAuswahl) gewaehlt.clear(); markierung(); };
    T.addEventListener('click', (e) => {
      if (!fotoAuswahl || e.target.closest('[data-draw]')) return;
      const ph = e.target.closest('.ph[data-pick]');
      if (!ph) return;
      e.preventDefault();
      e.stopPropagation();
      const id = ph.dataset.pick;
      if (gewaehlt.has(id)) gewaehlt.delete(id); else gewaehlt.add(id);
      markierung();
    }, true);
    if ($('#bShare')) $('#bShare').onclick = async () => {
      const items = dateien();
      if (!items.length) return;
      const r = await shareOrDownloadMany(items, p.name);
      if (r === 'shared') toast(items.length > 1 ? `${items.length} Fotos geteilt` : 'Foto geteilt');
      else if (r === 'download') toast('Download gestartet');
    };
    if ($('#bDlMany')) $('#bDlMany').onclick = () => {
      const items = dateien();
      for (const it of items) downloadBlob(it.blob, it.name);
      if (items.length) toast('Download gestartet');
    };
    $('#bSketch').onclick = () => neueSkizze(pid);
    $('#bCam').onclick = () => { startGeo(); inCam.click(); };
    $('#bGal').onclick = () => inGal.click();
    $('#bLive').onclick = async () => { startGeo(); let chain = Promise.resolve(); const ok = await liveCamera(b => { chain = chain.then(() => addPhoto(pid, b, 'live')).catch(console.error); }); await chain; if (ok) reload(); };
  }

  if (tab === 'notes') {
    const noteSet = await settings();
    const pre = q.get('photo') || '';
    const opts = `<option value="">– kein Foto –</option>` + photos.map((x, i) => `<option value="${x.id}" ${x.id === pre ? 'selected' : ''}>Foto ${i + 1}${x.caption ? ': ' + esc(ohneQuellenhinweis(x.caption).slice(0, 40)) : ' · ' + photoWhen(x, noteSet)}</option>`).join('');
    const geb = gebaeudeAus(p);
    const felder = GEBAEUDE_FELDER.map((f) => {
      const id = `geb-${f.key}`;
      const einheit = f.unit ? ` (${f.unit})` : '';
      const wert = esc(geb[f.key]);
      const feld = f.lang
        ? `<textarea class="inp" id="${id}" data-geb="${f.key}" placeholder="noch offen">${wert}</textarea>`
        : `<input class="inp" id="${id}" data-geb="${f.key}" value="${wert}" placeholder="noch offen" ${f.decimal ? 'inputmode="decimal" enterkeyhint="done"' : ''} autocomplete="off">`;
      return `<label class="f geb-feld">${esc(f.label)}${einheit}${feld}</label>`;
    }).join('');
    T.innerHTML = `<section class="card geb" id="gebaeude"><h2>Gebäudedaten</h2>
      <p class="small">Feste Liste für dieses Dach. Leere Felder sind noch offen und werden automatisch gespeichert.</p>
      ${felder}</section>
      <h3 class="sec">Notizen</h3>
      <div class="card"><textarea class="inp" id="nt" placeholder="Notiz eingeben …"></textarea>
      <button type="button" class="btn block diktat" id="ntMic" aria-pressed="false" style="margin-top:8px">Mikrofon</button>
      <select class="inp" id="nph" style="margin-top:8px">${opts}</select>
      <button class="btn primary block" id="nsave" style="margin-top:8px">Notiz speichern</button></div>
      <div id="nlist">${notes.map(n => { const ph = photos.find(x => x.id === n.photoId);
        return `<div class="card note"><div class="nh"><span class="small"><b>${noteStamp(n.created, n.updated)}</b>${ph ? ` · Foto ${no.get(ph.id)}` : ''}</span>
        <span>${ph ? `<span class="nt" data-nav="#/photo/${ph.id}" style="display:inline-block;vertical-align:middle;background-image:url(${url(ph.thumb)})"></span>` : ''}<button class="ib" style="color:var(--dark)" data-edit="${n.id}" aria-label="Bearbeiten">✎</button></span></div>${esc(n.text)}</div>`; }).join('') || '<div class="empty">Noch keine Notizen.</div>'}</div>`;
    let gebTimer = 0;
    const speichereGebaeude = async () => {
      const fresh = await db.get('projects', pid);
      if (!fresh) return;
      const next = gebaeudeAus(fresh);
      for (const f of GEBAEUDE_FELDER) {
        const el = document.getElementById(`geb-${f.key}`);
        if (el) next[f.key] = el.value;
      }
      fresh.gebaeude = next;
      fresh.updated = Date.now();
      await db.put('projects', fresh);
    };
    bindeDiktat($('#ntMic'), $('#nt'), (text) => toast(text, 4200));
    $('#gebaeude').addEventListener('input', () => {
      clearTimeout(gebTimer);
      gebTimer = setTimeout(() => { speichereGebaeude().catch(() => {}); }, 250);
    });
    $('#gebaeude').addEventListener('change', () => { clearTimeout(gebTimer); speichereGebaeude().catch(() => {}); });
    $('#nsave').onclick = async () => {
      clearTimeout(gebTimer);
      await speichereGebaeude();
      const t = $('#nt').value.trim();
      if (!t) return toast('Notiz ist leer');
      await db.put('notes', { id: uid(), projectId: pid, created: Date.now(), updated: Date.now(), text: t, photoId: $('#nph').value || null });
      await touchProject(pid);
      toast('Notiz gespeichert');
      history.replaceState(null, '', `#/p/${pid}?tab=notes`);
      reload();
    };
    $$('[data-edit]').forEach(b => b.onclick = async () => {
      const n = notes.find(x => x.id === b.dataset.edit);
      const r = await modal({ title: 'Notiz bearbeiten', html: '<button type="button" class="btn block diktat" id="noteMic" aria-pressed="false">Mikrofon</button>', fields: [{ name: 'text', label: 'Text', type: 'textarea', value: n.text }, { name: 'photoId', label: 'Foto', type: 'select', value: n.photoId || '', options: [{ value: '', label: '– kein Foto –' }, ...photos.map((x, i) => ({ value: x.id, label: `Foto ${i + 1}${x.caption ? ': ' + x.caption.slice(0, 40) : ''}` }))] }],
        buttons: [{ label: 'Löschen', value: 'del', cls: 'danger' }, { label: 'Abbrechen', value: null }, { label: 'Speichern', value: 'ok', cls: 'primary' }],
        onOpen: (form) => bindeDiktat(form.querySelector('#noteMic'), form.elements.text, (text) => toast(text, 4200)) });
      if (r === 'del') { if (await confirmDlg('Notiz löschen?', n.text.slice(0, 80))) { await db.del('notes', n.id); toast('Notiz gelöscht'); reload(); } return; }
      if (r) { n.text = r.text.trim(); n.photoId = r.photoId || null; n.updated = Date.now(); await db.put('notes', n); toast('Notiz gespeichert'); reload(); }
    });
  }

  if (tab === 'aufmass') {
    const units = `<datalist id="units">${UNITS.map(u => `<option value="${u}">`).join('')}</datalist>`;
    const row = (r, i) => { const ph = photos.find(x => x.id === r.photoId); const it = ph?.measure?.items?.find(x => x.id === r.itemId);
      return `<div class="am-row" data-id="${r.id}"><input class="inp" data-k="pos" value="${esc(r.pos)}" aria-label="Position">
      <input class="inp" data-k="bez" value="${esc(r.bez)}" placeholder="Bezeichnung" aria-label="Bezeichnung">
      <div class="l2"><input class="inp" data-k="menge" inputmode="decimal" value="${esc(r.expr ?? (r.menge != null && r.menge !== '' ? fmtNum(r.menge, 2) : ''))}" placeholder="Menge (z. B. 2*4,5+1,2)" aria-label="Menge">
      <input class="inp" data-k="einheit" list="units" value="${esc(r.einheit)}" placeholder="Einheit" aria-label="Einheit">
      <button class="ib" data-mv="-1" aria-label="nach oben">↑</button><button class="ib" data-mv="1" aria-label="nach unten">↓</button><button class="ib" data-del aria-label="Löschen">🗑</button></div>
      <div class="src">= <b data-res>${r.menge != null && r.menge !== '' ? fmtNum(r.menge, 2) : '–'}</b> ${esc(r.einheit || '')}<span class="formel-fehler" data-fehler hidden></span>${ph ? ` · aus <a href="#/measure/${ph.id}">Foto ${no.get(ph.id)}${it ? ' – ' + esc(it.name) : ''}</a>${r.ca ? ' · ca.' : ''}${r.manual ? ' (manuell geändert)' : ''}` : ''}${r.sketchId ? ` · <a href="#/sketch/${r.sketchId}">Skizze${r.calc?.faceLabel ? ' ' + esc(r.calc.faceLabel) : ''}</a>` : ''}${String(r.einheit || '').trim() === 'm²' && r.menge != null && r.menge !== '' && isFinite(+r.menge) ? ` · <label class="chk" style="display:inline-flex;min-height:0"><input type="checkbox" data-pick value="${esc(r.id)}"> zur Auswahl</label>` : ''}</div>
      ${r.calc ? `<pre class="calc">${esc(formatCalcText({ pos: r.pos, name: r.bez, calc: r.calc }))}</pre>` : ''}</div>`; };
    const sums = partSummary(am);
    const sumHtml = sums.length ? `<section class="part-sum"><h3>Zusammenfassung nach Bauteil</h3>${sums.map((s) => `<p>${esc(s.text)}</p>`).join('')}</section>` : '';
    const mengen = mengenListe({ sheets, sketches, fotos: photos });
    const mengenHtml = mengen.leer ? '' : `<section class="part-sum" id="mengenKarte"><h3>Mengen- &amp; Stückliste</h3>${mengen.zeilen.slice(0, 8).map((z) => `<p>${esc(z.name)}: ${esc(z.einheit === 'Stück' ? String(z.menge) : deZahl(z.menge))} ${esc(z.einheit)}</p>`).join('')}<button type="button" class="btn block" id="mengenCsv">Mengen als CSV (Excel)</button></section>`;
    T.innerHTML = `${units}${mengenHtml}<div id="amlist">${am.map(row).join('') || '<div class="empty">Noch keine Positionen. Manuell anlegen, im Foto messen oder in der Skizze rechnen.</div>'}</div>
      ${sumHtml}
      <div class="grid2"><button class="btn primary" id="amAdd">＋ Position</button><button class="btn" id="amSketch">📐 Aus Skizzen</button></div>
      <div id="skImp"></div>
      <button class="btn block" id="amSum" style="margin-top:8px">Gesamtfläche aus Auswahl</button>
      <button class="btn block" id="openSketch" style="margin-top:8px">Flächenskizze</button>
      <p class="small">Flächen entstehen im Zeichen-Editor: Foto oder leeres Blatt, Kante antippen, Maß eintragen, Ecke als rechten Winkel festlegen.</p>
      <p class="small" style="margin-top:12px">Einzelmaße werden nicht zu einer pauschalen Summe addiert. Eine Gesamtfläche entsteht nur aus angehakten, fachlich gleichen m²-Flächen. Rechenausdrücke wie <code class="formel">2*4,5+1,2</code> sind möglich.</p>`;
    if ($('#mengenCsv')) $('#mengenCsv').onclick = () => ladeMengen(p, mengen);
    $('#amAdd').onclick = async () => { const n = am.length + 1; await db.put('aufmass', { id: uid(), projectId: pid, order: Date.now(), pos: String(n).padStart(2, '0'), bez: '', menge: null, expr: '', einheit: 'm²' }); reload(); };
    $('#amSketch').onclick = () => sketchImport(pid, photos, reload);
    $('#openSketch').onclick = async () => {
      const vorhanden = (await db.byProject('sheets', pid)).find((s) => s.aufmassPos);
      if (vorhanden) return go(`#/sheet/${vorhanden.id}`);
      const sheet = { id: uid(), projectId: pid, created: Date.now(), updated: Date.now(), title: 'Flächenskizze', width: 1000, height: 1400, strokes: [], aufmassPos: true };
      await db.put('sheets', sheet);
      await touchProject(pid);
      go(`#/sheet/${sheet.id}`);
    };
    $('#amSum').onclick = async () => {
      const ids = new Set([...T.querySelectorAll('[data-pick]:checked')].map(el => el.value));
      const sel = am.filter(r => ids.has(r.id));
      const calc = sumSelected(sel);
      if (!calc.ok) return toast(calc.missing[0]);
      const n = am.reduce((m, r) => Math.max(m, parseInt(r.pos, 10) || 0), 0) + 1;
      await db.put('aufmass', { id: uid(), projectId: pid, order: Date.now(), pos: String(n).padStart(2, '0'), bez: 'Gesamtfläche Auswahl', menge: calc.result, expr: fmtNum(calc.result, 2), einheit: 'm²', manual: false, calc });
      toast('Gesamtfläche angelegt'); reload();
    };
    const zeigeFormel = (el) => {
      const box = el.closest('.am-row');
      const pruef = formelPruefung(el.value);
      const res = box.querySelector('[data-res]');
      const fehler = box.querySelector('[data-fehler]');
      el.classList.toggle('ungueltig', !pruef.ok);
      if (!pruef.ok) {
        res.textContent = '–';
        fehler.hidden = false;
        fehler.textContent = pruef.text;
        return false;
      }
      fehler.hidden = true;
      fehler.textContent = '';
      res.textContent = pruef.leer ? '–' : fmtNum(pruef.wert, 2);
      return true;
    };
    $('#amlist').addEventListener('input', (e) => {
      const el = e.target.closest('[data-k="menge"]');
      if (el) zeigeFormel(el);
    });
    $('#amlist').addEventListener('change', async e => {
      const el = e.target.closest('[data-k]'); if (!el) return; const box = el.closest('.am-row'); const r = am.find(x => x.id === box.dataset.id);
      const k = el.dataset.k;
      if (k === 'menge') {
        const v = el.value.trim();
        if (!zeigeFormel(el)) { el.focus(); return; }
        const pruef = formelPruefung(v);
        r.expr = v; r.menge = v ? pruef.wert : null; if (r.photoId || r.faceId) r.manual = true;
      }
      else r[k] = el.value.trim();
      await db.put('aufmass', r);
      await resyncProjectSketches(pid);
      reload();
    });
    $('#amlist').addEventListener('click', async e => {
      const box = e.target.closest('.am-row'); if (!box) return; const i = am.findIndex(x => x.id === box.dataset.id); const r = am[i];
      if (e.target.closest('[data-pick]')) return;
      if (e.target.closest('[data-del]')) { if (await confirmDlg('Position löschen?', `${r.pos} ${r.bez}`)) { await db.del('aufmass', r.id); if (r.photoId) { const ph = await db.get('photos', r.photoId); const it = ph?.measure?.items?.find(x => x.aufmassId === r.id); if (it) { it.aufmassId = null; await db.put('photos', ph); } } reload(); } }
      const mv = e.target.closest('[data-mv]'); if (mv) { const j = i + +mv.dataset.mv; if (j < 0 || j >= am.length) return; [am[i], am[j]] = [am[j], am[i]]; for (let n = 0; n < am.length; n++) { am[n].order = n; await db.put('aufmass', am[n]); } reload(); }
    });
  }

  if (tab === 'sketches') {
    T.innerHTML = `<h2 class="sec" style="text-transform:none;color:inherit;font-size:1.25rem">Skizze</h2>
      <div class="grid2"><button class="btn primary" id="newSheet">Leeres Blatt</button><button class="btn" id="copySketch">Skizze übernehmen</button></div>
      <button class="btn block" id="pdfSketch" style="margin-top:8px">Skizze aus PDF</button>
      <button class="btn block" id="dachform" style="margin-top:8px">Vorlage nach Dachform</button>
      <button class="btn block" id="aufmassSkizze" style="margin-top:8px">Skizze aus Aufmaß</button>
      <button class="btn block" id="kiSkizze" style="margin-top:8px">Skizze aus Fotos (KI)</button>
      <button class="btn block" id="kataster" style="margin-top:8px">Grundriss aus Kataster</button>
      <button class="btn block" id="editPhotos" style="margin-top:8px">Foto bearbeiten</button>
      <div id="copyBox"></div>
      <p class="small">Freie Skizze (leeres Blatt) und Zeichnen auf einem Foto nutzen denselben Editor. Eine übernommene Skizze ist eine eigene Kopie.</p>
      <div id="sheetList" style="margin-top:10px">${sheets.map(s => `<div class="card" style="display:flex;align-items:center;gap:8px"><div class="meta" style="flex:1" data-nav="#/sheet/${s.id}"><div class="t">${esc(s.title || 'Freie Skizze')}</div><div class="small">${s.aufmass ? 'Aufmaß · ' : ''}${(s.doc?.edges || []).length ? stueck(s.doc.edges.length, 'Linie', 'Linien') : stueck((s.strokes || []).length, 'Strich', 'Striche')}</div></div>${s.aufmass ? `<button type="button" class="btn sm" data-nav="#/aufmass3d/${s.id}">3D</button>` : ''}<button type="button" class="btn danger del" data-del-sheet="${s.id}">Löschen</button></div>`).join('') || '<p class="small">Noch kein leeres Blatt.</p>'}
      ${fotoSkizzen.map((p) => `<div class="card" data-nav="#/draw/${p.id}"><div class="meta"><div class="t">${esc(p.caption || 'Foto-Skizze')}</div><div class="small">Foto-Skizze</div></div></div>`).join('')}
      <h3 class="sec">Flächenskizze</h3>
      <div id="skList">${sketches.map(s => `<div class="card" data-nav="#/sketch/${s.id}"><div class="meta"><div class="t">${esc(s.title || 'Flächenskizze')}</div><div class="small">${(s.faces || []).length} Flächen · ${(s.edges || []).length} Kanten</div></div></div>`).join('') || '<p class="small">Keine ältere Flächenskizze.</p>'}</div>`;
    $('#editPhotos').onclick = () => go(`#/p/${pid}?tab=photos`);
    $('#newSheet').onclick = () => newSheet(pid);
    $('#pdfSketch').onclick = () => $('#in-pdf').click();
    $('#dachform').onclick = () => go(`#/dachform/${pid}`);
    $('#aufmassSkizze').onclick = () => go(`#/aufmass/${pid}`);
    $('#kiSkizze').onclick = () => go(`#/ki-skizze/${pid}`);
    const pdfInput = $('#in-pdf');
    pdfInput.onchange = async () => {
      const file = pdfInput.files && pdfInput.files[0];
      pdfInput.value = '';
      if (file) await importPdfSketch(pid, file);
    };
    $('#kataster').onclick = () => go(`#/kataster/${pid}`);
    $('#copySketch').onclick = () => copySketchFlow(pid);
  }

  if (tab === 'export') {
    const s = await settings();
    T.innerHTML = `<div class="card"><h3 style="margin:0 0 8px">PDF-Bericht</h3>
      <label class="chk"><input type="checkbox" id="oPh" checked> Fotos (${photos.length})</label>
      <label class="chk"><input type="checkbox" id="oSt" ${s.pdfStamped ? 'checked' : ''}> Fotos mit Zeit-/Ortsstempel</label>
      <label class="chk"><input type="checkbox" id="oNo" checked> Notizen (${notes.length})</label>
      <label class="chk"><input type="checkbox" id="oAm" checked> Aufmaß-Tabelle (${am.length})</label>
      <label class="chk"><input type="checkbox" id="oMi" checked> Aufmaß-Bilder mit Bemaßung (${photos.filter(x => x.measure?.items?.length).length})</label>
      <label class="chk"><input type="checkbox" id="oSk" checked> Flächenskizzen und Rechenwege (${skizzenZaehler(sheets, sketches).flaeche})</label>
      <label class="chk"><input type="checkbox" id="oSheet" checked> Freie Skizzen (${skizzenZaehler(sheets, sketches).frei})</label>
      <button class="btn primary block" id="mkPdf" style="margin-top:8px">📄 PDF erstellen</button><div id="pdfOut" style="margin-top:10px"></div></div>
      ${mengenKarte(p, sheets, sketches, photos)}
      ${unterschriftKarte(p)}
      <div class="card"><h3 style="margin:0 0 8px">Datensicherung</h3><p class="small">Projekt mit allen Fotos, Skizzen, Ausgangsbildern, Notizen, Aufmaß und Rechenwegen als ZIP sichern. Import über ⚙ Einstellungen.</p>
      <button class="btn block" id="mkZip">💾 Projekt-Backup (ZIP)</button><div id="zipOut" style="margin-top:10px"></div></div>`;
    $('#mengenCsvExport').onclick = () => ladeMengen(p, mengenListe({ sheets, sketches, fotos: photos }));
    bindeUnterschrift(p);
    $('#mkPdf').onclick = async () => {
      const b = $('#mkPdf'); b.disabled = true; const out = $('#pdfOut'); out.textContent = 'PDF wird erstellt …';
      try {
        const opts = { includePhotos: $('#oPh').checked, stamped: $('#oSt').checked, includeNotes: $('#oNo').checked, includeAufmass: $('#oAm').checked, includeMeasureImgs: $('#oMi').checked, includeSketches: $('#oSk').checked, includeSheets: $('#oSheet').checked };
        const fresh = await settings();
        const flaechenBlaetter = sheets.filter(istFlaechenskizze);
        const freieBlaetter = sheets.filter((s) => !s.aufmass && !istFlaechenskizze(s));
        const aufmassBlaetter = sheets.filter((s) => s.aufmass);
        const pdfSheets = [
          ...(opts.includeSheets ? freieBlaetter : []),
          ...(opts.includeSheets || opts.includeAufmass ? aufmassBlaetter : []),
          ...(opts.includeSketches ? flaechenBlaetter : []),
        ];
        const blob = await buildPdf({ project: p, photos, notes, aufmass: am, sketches: opts.includeSketches ? sketches : [], sheets: pdfSheets, settings: fresh, opts, progress: t => out.textContent = 'PDF wird erstellt … ' + t });
        const name = `Baudoku_${safeName(p.name)}_${isoDate()}.pdf`;
        window.__baudoku.lastPdf = blob;
        showFileActions(out, blob, name, `Baudokumentation ${p.name}`);
      } catch (e) { console.error(e); out.textContent = 'Fehler beim PDF-Export: ' + e.message; }
      b.disabled = false;
    };
    $('#mkZip').onclick = async () => {
      const b = $('#mkZip'); b.disabled = true; const out = $('#zipOut'); out.textContent = 'Backup wird erstellt …';
      try {
        const blob = await exportZip([pid]);
        const name = `Baudoku_Backup_${safeName(p.name)}_${isoDate()}.zip`;
        showFileActions(out, blob, name, `Backup ${p.name}`);
        toast(`Backup erstellt (${fmtBytes(blob.size)})`);
      } catch (e) { console.error(e); out.textContent = 'Fehler beim Backup: ' + e.message; }
      b.disabled = false;
    };
  }
}

/** Teilen + Herunterladen für eine erzeugte PDF- oder ZIP-Datei. Teilen nutzt das Systemmenü, sonst den Download. */
function mengenKarte(project, sheets, sketches, photos) {
  const liste = mengenListe({ sheets, sketches, fotos: photos });
  const zeilen = liste.leer
    ? '<p class="small">Noch keine Flächen, Linien oder Symbole.</p>'
    : liste.zeilen.map((z) => `<p>${esc(z.kategorie)} · ${esc(z.name)}: <b>${esc(z.einheit === 'Stück' ? String(z.menge) : deZahl(z.menge))} ${esc(z.einheit)}</b></p>`).join('');
  return `<div class="card" id="mengenExport"><h3 style="margin:0 0 8px">Mengen- &amp; Stückliste</h3>${zeilen}<button type="button" class="btn block" id="mengenCsvExport" style="margin-top:8px">Mengen als CSV (Excel)</button></div>`;
}
function ladeMengen(project, liste) {
  const blob = new Blob([mengenCsv(liste)], { type: 'text/csv;charset=utf-8' });
  downloadBlob(blob, `Baudoku_Mengen_${safeName(project.name)}.csv`);
  toast('CSV erstellt');
}
function unterschriftKarte(project) {
  const u = project.unterschrift || {};
  return `<div class="card" id="signCard"><h3 style="margin:0 0 8px">Unterschrift</h3>
    <label class="chk"><input type="checkbox" id="signOn" ${u.aktiv ? 'checked' : ''}> Unterschriftsfeld im PDF einfügen</label>
    <div id="signPad" ${u.aktiv ? '' : 'hidden'}>
      <label class="f">Name<input class="inp" id="signName" value="${esc(u.name || '')}"></label>
      <label class="f">Rolle<input class="inp" id="signRolle" value="${esc(u.rolle || '')}" placeholder="Auftraggeber / Bauleitung"></label>
      <canvas id="signCanvas" width="640" height="180" aria-label="Unterschrift"></canvas>
      <button type="button" class="btn" id="signClear">Löschen</button>
    </div></div>`;
}
function bindeUnterschrift(project) {
  const box = $('#signPad');
  const canvas = $('#signCanvas');
  if (!box || !canvas) return;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  if (project.unterschrift?.bild) {
    const img = new Image();
    img.onload = () => ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    img.src = project.unterschrift.bild;
  }
  let zeichnet = false;
  const punkt = (ev) => {
    const r = canvas.getBoundingClientRect();
    return { x: (ev.clientX - r.left) * canvas.width / r.width, y: (ev.clientY - r.top) * canvas.height / r.height };
  };
  const start = (ev) => { zeichnet = true; const p = punkt(ev); ctx.beginPath(); ctx.moveTo(p.x, p.y); canvas.setPointerCapture?.(ev.pointerId); };
  const beweg = (ev) => {
    if (!zeichnet) return;
    const p = punkt(ev);
    ctx.lineWidth = 3; ctx.lineCap = 'round'; ctx.strokeStyle = '#1f2933';
    ctx.lineTo(p.x, p.y); ctx.stroke();
  };
  const ende = async () => { if (!zeichnet) return; zeichnet = false; await speichereUnterschrift(project); };
  canvas.addEventListener('pointerdown', start);
  canvas.addEventListener('pointermove', beweg);
  canvas.addEventListener('pointerup', ende);
  canvas.addEventListener('pointercancel', ende);
  $('#signOn').onchange = async () => { box.hidden = !$('#signOn').checked; await speichereUnterschrift(project); };
  $('#signName').onchange = () => speichereUnterschrift(project);
  $('#signRolle').onchange = () => speichereUnterschrift(project);
  $('#signClear').onclick = async () => {
    ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, canvas.width, canvas.height);
    await speichereUnterschrift(project);
  };
}
async function speichereUnterschrift(project) {
  const canvas = $('#signCanvas');
  project.unterschrift = {
    aktiv: !!$('#signOn')?.checked,
    name: $('#signName')?.value.trim() || '',
    rolle: $('#signRolle')?.value.trim() || '',
    bild: canvas ? canvas.toDataURL('image/png') : (project.unterschrift?.bild || ''),
  };
  project.updated = Date.now();
  await db.put('projects', project);
}
function showFileActions(el, blob, name, title) {
  el.innerHTML = `<p class="small">✓ ${esc(name)} (${fmtBytes(blob.size)})</p>
    <div class="row">
      <button type="button" class="btn primary" data-act="share">Teilen</button>
      <button type="button" class="btn" data-act="download">Herunterladen</button>
    </div>
    <p class="small">Teilen öffnet das Menü des Handys (Google Drive, Mail, WhatsApp …), wenn der Browser diese Datei teilen kann. Sonst startet der Download.</p>`;
  el.querySelector('[data-act="share"]').onclick = async () => {
    const r = await shareOrDownload(blob, name, title);
    if (r === 'shared') toast('Teilen geöffnet');
    else if (r === 'unavailable') toast('Teilen auf diesem Gerät nicht möglich, Datei wurde heruntergeladen');
    else if (r === 'download') toast('Download gestartet');
  };
  el.querySelector('[data-act="download"]').onclick = () => { downloadBlob(blob, name); toast('Download gestartet'); };
}

/* Aufmaß-Zeile aus Messung anlegen/aktualisieren */
async function upsertAm(ph, it, v) {
  let r = it.aufmassId && await db.get('aufmass', it.aufmassId);
  if (!r) { const all = await db.byProject('aufmass', ph.projectId); r = { id: uid(), projectId: ph.projectId, order: Date.now(), pos: String(all.length + 1).padStart(2, '0'), photoId: ph.id, itemId: it.id }; }
  r.bez = it.name; r.menge = Math.round(v.value * 100) / 100; r.expr = fmtNum(r.menge, 2); r.einheit = v.unit; r.manual = false;
  await db.put('aufmass', r); return r.id;
}
async function syncAm(ph) {
  for (const it of ph.measure?.items || []) {
    if (!it.aufmassId) continue; const r = await db.get('aufmass', it.aufmassId); if (!r || r.manual) continue;
    const v = measureValue(ph.measure, it); if (!v) continue; const nv = Math.round(v.value * 100) / 100;
    if (r.menge !== nv || r.bez !== it.name) { r.menge = nv; r.expr = fmtNum(nv, 2); r.bez = it.name; r.einheit = v.unit; await db.put('aufmass', r); }
  }
}
async function syncPlane(ph) {
  const id = ph.measure?.planeAufmassId;
  if (!id) return;
  const r = await db.get('aufmass', id);
  if (!r || r.manual) return;
  const s = planeSummary(ph.measure);
  if (!s) return;
  const nv = Math.round(s.net * 100) / 100;
  const expr = fmtNum(nv, 2);
  if (r.menge !== nv || r.expr !== expr) { r.menge = nv; r.expr = expr; r.einheit = 'm²'; r.ca = true; r.herkunft = r.herkunft || 'foto'; await db.put('aufmass', r); }
}

/* ---------- Foto-Detail ---------- */
async function viewPhoto(id) {
  const ph = await db.get('photos', id); if (!ph) return go('#/');
  const all = (await db.byProject('photos', ph.projectId)).sort((a, b) => a.time - b.time || a.created - b.created);
  const i = all.findIndex(x => x.id === id), prev = all[i - 1], next = all[i + 1];
  const notes = (await db.byProject('notes', ph.projectId)).filter(n => n.photoId === id);
  const p = await db.get('projects', ph.projectId);
  const items = ph.measure?.items || [];
  APP.innerHTML = header(`Foto ${i + 1} / ${all.length}`, { back: `#/p/${ph.projectId}?tab=photos`, sub: p?.name, right: `<button class="ib" ${prev ? `data-nav="#/photo/${prev.id}"` : 'disabled'} aria-label="Vorheriges">‹</button><button class="ib" ${next ? `data-nav="#/photo/${next.id}"` : 'disabled'} aria-label="Nächstes">›</button>` }) +
    `<main><img class="photo-full" id="pimg" src="${url(ph.stamped)}" alt="Foto">
    ${notes.length ? `<div class="card photo-notes" id="photoNotes"><b>Notiz am Foto</b>${notes.map(n => `<div class="note"><b>${noteStamp(n.created, n.updated)}</b><br>${esc(n.text)}</div>`).join('')}</div>` : ''}
    <div class="grid2" style="margin-top:8px"><button class="btn primary" id="sharePh">Teilen</button><button class="btn" id="dl">Herunterladen</button></div>
    <button class="btn primary block" id="drawOpen" style="margin-top:8px">✎ Zeichnen${ph.markup?.strokes?.length ? ` (${ph.markup.strokes.length})` : ''}</button>
    <div class="row" style="margin:8px 0"><button class="btn sm" data-v="stamped">Mit Stempel</button><button class="btn sm" data-v="original">Original</button></div>
    <label class="f">Bildbeschreibung<textarea class="inp" id="cap" style="min-height:70px" placeholder="z. B. Kehle Nordseite, Ziegel gebrochen">${esc(ohneQuellenhinweis(ph.caption))}</textarea></label>
    <button type="button" class="btn block diktat" id="capMic" aria-pressed="false">Mikrofon</button>
    <button class="btn primary block" id="bPlane" data-nav="#/measure/${id}?tool=persp" style="min-height:54px">Fläche messen</button>
    <div class="grid2" style="margin-top:8px"><button class="btn primary" data-nav="#/measure/${id}">📐 Aufmaß${items.length ? ` (${items.length})` : ''}</button><button class="btn" data-nav="#/p/${ph.projectId}?tab=notes&photo=${id}">📝 Notiz</button></div>
    <div class="card" style="margin-top:10px"><div class="kv"><b>Aufnahme</b><span>${photoWhen(ph, await settings(), true)}${ph.timeKind === 'import' ? ' (Importzeit)' : ph.timeKind === 'exif' ? ' (Bilddatum)' : ph.source === 'gallery' ? ' (aus Galerie)' : ''}</span>
      <b>GPS</b><span>${ph.lat != null ? `<a href="https://www.openstreetmap.org/?mlat=${ph.lat}&mlon=${ph.lon}#map=19/${ph.lat}/${ph.lon}" target="_blank" rel="noopener">${fmtCoord(ph.lat, ph.lon)}</a>${ph.acc != null ? ` ±${fmtNum(ph.acc, 0)} m` : ''}` : 'nicht verfügbar'}</span>
      <b>Adresse</b><span>${esc(ph.address || '–')}</span><b>Größe</b><span>${ph.width} × ${ph.height} px</span></div></div>
    ${items.length ? `<div class="card"><b>Messungen</b><div class="mlist">${items.map(it => `<div class="mi"><span class="n">${esc(it.name)}</span><span class="v">${fmtVal(measureValue(ph.measure, it))}</span></div>`).join('')}</div></div>` : ''}
    <div class="grid2"><button class="btn" id="reSt">🔄 Stempel neu</button><button class="btn" id="reLoc">📍 Standort jetzt</button>
    <button class="btn" id="cover">⭐ Titelbild</button></div>
    <button class="btn danger block" id="delPh" style="margin-top:8px">🗑 Foto löschen</button></main>`;
  let capT; const capFeld = $('#cap'); if (!capFeld) return; capFeld.addEventListener('input', e => { clearTimeout(capT); capT = setTimeout(async () => { ph.caption = e.target.value; await db.put('photos', ph); }, 400); });
  bindeDiktat($('#capMic'), capFeld, (text) => toast(text, 4200));
  let deleted = false;
  cleanup.push(() => { clearTimeout(capT); if (deleted) return; const v = $('#cap')?.value; if (v != null && v !== ph.caption) { ph.caption = v; db.put('photos', ph); } });
  $$('[data-v]').forEach(b => b.onclick = () => { $('#pimg').src = url(ph[b.dataset.v]); });
  $('#drawOpen').onclick = () => go(`#/draw/${id}`);
  $('#reSt').onclick = async () => { toast('Stempel wird erzeugt …'); ph.caption = $('#cap').value; await restamp(ph); toast('Stempel aktualisiert'); route(); };
  $('#reLoc').onclick = async () => { if (!await confirmDlg('Standort ersetzen?', 'Aktuellen GPS-Standort für dieses Foto übernehmen und Stempel neu erzeugen?', 'Übernehmen', 'primary')) return; toast('Standort wird ermittelt …'); const f = await getFix(15000); if (!f) return toast('Kein GPS verfügbar'); Object.assign(ph, { lat: f.lat, lon: f.lon, acc: f.acc, address: '' }); ph.caption = $('#cap').value; await restamp(ph); toast('Standort aktualisiert'); route(); };
  const dateiname = `${safeName(p?.name)}_${isoDate(ph.time || ph.created || Date.now())}_${i + 1}.jpg`;
  const bild = ph.stamped || ph.original;
  $('#sharePh').onclick = async () => {
    const r = await shareOrDownload(bild, dateiname, p?.name || 'Foto');
    if (r === 'shared') toast('Teilen geöffnet');
    else if (r === 'unavailable') toast('Teilen auf diesem Gerät nicht möglich, Datei wurde heruntergeladen');
    else if (r === 'download') toast('Download gestartet');
  };
  $('#dl').onclick = () => { downloadBlob(bild, dateiname); toast('Download gestartet'); };
  $('#cover').onclick = async () => { p.coverPhotoId = id; await db.put('projects', p); toast('Als Titelbild gesetzt'); };
  $('#delPh').onclick = async () => { if (!await confirmDlg('Foto löschen?', 'Foto inkl. Messungen wird gelöscht. Verknüpfte Aufmaß-Positionen bleiben als manuelle Werte erhalten.')) return; deleted = true; await db.del('photos', id); for (const n of notes) { n.photoId = null; await db.put('notes', n); } for (const r of (await db.byProject('aufmass', ph.projectId)).filter(r => r.photoId === id)) { r.photoId = null; await db.put('aufmass', r); } toast('Foto gelöscht'); go(`#/p/${ph.projectId}?tab=photos`); };
}

/* ---------- Aufmaß-Editor ---------- */
async function viewMeasure(id, q) {
  const ph = await db.get('photos', id); if (!ph) return go('#/');
  const img = await loadImg(ph.original); cleanup.push(() => URL.revokeObjectURL(img._url));
  APP.innerHTML = '<div id="me"></div>';
  const ed = mountEditor($('#me'), {
    img, measure: ph.measure || emptyMeasure(), title: ohneQuellenhinweis(ph.caption) || photoWhen(ph, await settings()), startTool: q?.get('tool') || '',
    onChange: async m => { const cur = await db.get('photos', id); if (!cur) return; cur.measure = m; await db.put('photos', cur); await syncAm(cur); await syncPlane(cur); },
    onToAufmass: async (it, v) => { const cur = await db.get('photos', id); return upsertAm(cur, it, v); },
    onToPlane: async (info) => {
      const cur = await db.get('photos', id);
      let row = cur.measure?.planeAufmassId && await db.get('aufmass', cur.measure.planeAufmassId);
      if (!row || row.manual) {
        const all = await db.byProject('aufmass', cur.projectId);
        row = { id: uid(), projectId: cur.projectId, order: Date.now(), pos: String(all.length + 1).padStart(2, '0'), photoId: cur.id };
      }
      row.bez = info.bez;
      row.menge = Math.round(info.net * 100) / 100;
      row.expr = fmtNum(row.menge, 2);
      row.einheit = 'm²';
      row.manual = false;
      row.herkunft = 'foto';
      row.ca = true;
      row.photoId = cur.id;
      await db.put('aufmass', row);
      return row.id;
    },
    onRectify: async m => {
      toast('Draufsicht wird berechnet …', 8000);
      await new Promise(r => setTimeout(r, 30));
      try {
        const { canvas, measure } = rectify(img, m, 2000);
        const blob = await canvasToBlob(canvas, 'image/jpeg', 0.9); const cur = await db.get('photos', id);
        const rec = await addPhoto(ph.projectId, blob, 'rectified');
        Object.assign(rec, { time: cur.time, lat: cur.lat, lon: cur.lon, acc: cur.acc, address: cur.address, caption: `Entzerrt: ${cur.caption || 'Foto'}`, measure });
        await restamp(rec); toast('Entzerrte Draufsicht gespeichert'); go(`#/measure/${rec.id}`);
      } catch (e) { console.error(e); toast('Entzerrung fehlgeschlagen: ' + e.message); }
    },
    onBack: () => go(`#/photo/${id}`),
  });
  cleanup.push(() => ed.destroy());
  window.__baudoku.editor = ed;
}

function kiEinstellungenHtml() {
  const s = ladeKiEinstellungen();
  const modelle = [...new Set([s.model, ...KI_MODELLE])];
  return `<div class="card" id="kiBox"><h3 style="margin:0 0 8px">KI-Bilderkennung</h3>
    <p class="small">Schlüssel bleibt nur lokal auf diesem Gerät. <a href="https://aistudio.google.com/apikey" target="_blank" rel="noopener">Schlüssel bei Google AI Studio holen</a></p>
    <div class="ki-keyrow"><label class="f">Gemini-API-Schlüssel<input class="inp" id="kiKey" type="password" autocomplete="off" value="${esc(s.key)}" placeholder="Schlüssel einfügen"></label>
    <button type="button" class="btn" id="kiShow">Anzeigen</button></div>
    <label class="f">Modell<select class="inp" id="kiModel">${modelle.map((m) => `<option value="${esc(m)}" ${m === s.model ? 'selected' : ''}>${esc(m)}</option>`).join('')}</select></label>
    <label class="f">Anderes Modell<input class="inp" id="kiModelFrei" placeholder="${esc(KI_MODELL_STANDARD)}" value="${modelle.includes(s.model) ? '' : esc(s.model)}"></label>
    <div class="grid3"><button type="button" class="btn primary" id="kiSave">Speichern</button><button type="button" class="btn" id="kiTest">Verbindung testen</button><button type="button" class="btn danger" id="kiDel">Schlüssel löschen</button></div>
    <p class="small" id="kiMsg"></p></div>`;
}
function kiStandAusForm() {
  const frei = ($('#kiModelFrei')?.value || '').trim();
  return { key: ($('#kiKey')?.value || '').trim(), model: frei || $('#kiModel')?.value || KI_MODELL_STANDARD };
}
function bindKiEinstellungen() {
  if (!$('#kiBox')) return;
  $('#kiShow').onclick = () => {
    const inp = $('#kiKey');
    const zeigen = inp.type === 'password';
    inp.type = zeigen ? 'text' : 'password';
    $('#kiShow').textContent = zeigen ? 'Verbergen' : 'Anzeigen';
  };
  $('#kiSave').onclick = () => { speichereKiEinstellungen(kiStandAusForm()); toast('KI-Einstellungen gespeichert'); };
  $('#kiDel').onclick = () => { loescheKiSchluessel(); $('#kiKey').value = ''; toast('Schlüssel gelöscht'); };
  $('#kiTest').onclick = async () => {
    const msg = $('#kiMsg'); msg.textContent = 'Verbindung wird geprüft …';
    try {
      speichereKiEinstellungen(kiStandAusForm());
      await testeVerbindung(ladeKiEinstellungen(), fetch, navigator.onLine);
      msg.textContent = 'Verbindung erfolgreich.';
    } catch (e) { msg.textContent = e.message || 'Verbindung fehlgeschlagen.'; }
  };
}
async function ladeZielDoc(kind, id) {
  if (kind === 'sheet') { const s = await db.get('sheets', id); return s ? { rec: s, doc: s.doc || importLegacyStrokes(s.strokes || []), projectId: s.projectId, zurueck: `#/sheet/${id}` } : null; }
  const p = await db.get('photos', id);
  return p ? { rec: p, doc: p.markup?.doc || importLegacyStrokes(p.markup?.strokes || []), projectId: p.projectId, zurueck: `#/draw/${id}` } : null;
}
async function speichereZielDoc(kind, rec, doc) {
  if (kind === 'sheet') { rec.doc = doc; rec.updated = Date.now(); await db.put('sheets', rec); }
  else { rec.markup = { ...(rec.markup || {}), doc }; await db.put('photos', rec); }
  await touchProject(rec.projectId);
}
function fotoWahlHtml(photos, gewaehlt) {
  return `<div class="ki-fotos">${photos.map((p) => `<button type="button" class="ki-foto${gewaehlt.has(p.id) ? ' on' : ''}" data-foto="${esc(p.id)}"><img alt="" src="${url(p.thumb || p.stamped || p.original)}"><span class="small">${esc(p.caption || 'Foto')}</span></button>`).join('') || '<p class="small">Noch keine Projektfotos.</p>'}</div>`;
}
function fotoZahlText(n) {
  return `${n} / ${KI_MAX_FOTOS} Fotos gewählt`;
}
async function bilderAusWahl(photos, ids, dateien) {
  const stufe = komprimierungFuer(ids.length + dateien.length);
  const out = [];
  for (const id of ids) {
    const p = photos.find((x) => x.id === id);
    if (p) out.push(await komprimiereBild(p.stamped || p.original, stufe.maxKante, stufe.qualitaet));
  }
  for (const f of dateien) out.push(await komprimiereBild(f, stufe.maxKante, stufe.qualitaet));
  return out.slice(0, KI_MAX_FOTOS);
}
async function viewKiAufbauten(kind, id) {
  const ziel = await ladeZielDoc(kind, id);
  if (!ziel) return go('#/');
  const photos = await db.byProject('photos', ziel.projectId);
  const flaechen = flaechenListe(ziel.doc);
  const gewaehlt = new Set();
  let dateien = [];
  let treffer = [];
  APP.innerHTML = header('Aufbauten erkennen', { back: ziel.zurueck, right: `<button class="ib" data-nav="#/settings" aria-label="KI-Einstellungen">⚙</button>` }) +
    `<main>
      <div class="card"><p class="small">1 bis 12 Fotos wählen. Der Gemini-Schlüssel liegt nur lokal auf diesem Gerät.</p>
        <div id="kiFotos">${fotoWahlHtml(photos, gewaehlt)}</div>
        <div class="grid2" style="margin-top:8px"><button type="button" class="btn" id="kiDatei">Vom Gerät</button><button type="button" class="btn" id="kiCam">Kamera</button></div>
        <p class="small" id="kiDateiStand">0 / 12 Fotos gewählt</p>
      </div>
      <div class="card">
        <label class="f">Aufnahmeart<select class="inp" id="kiArt"><option value="oben">Von oben (Drohne / Luftbild)</option><option value="boden">Vom Boden (Handy-Fotos pro Dachfläche)</option></select></label>
        <label class="f" id="kiDrehBox">Ausrichtung zur Skizze<select class="inp" id="kiDreh"><option value="0">0°</option><option value="90">90°</option><option value="180">180°</option><option value="270">270°</option></select></label>
        <div id="kiFlaechen" hidden>${'<p class="small">Jedem Foto eine Dachfläche zuordnen.</p>'}</div>
        <button type="button" class="btn primary block" id="kiLos">Aufbauten erkennen</button>
        <p class="small" id="kiMsg"></p>
      </div>
      <div class="card" id="kiPrev" hidden></div>
    </main>`;
  const standFotos = () => {
    $('#kiFotos').innerHTML = fotoWahlHtml(photos, gewaehlt);
    $$('#kiFotos [data-foto]').forEach((b) => b.onclick = () => {
      if (gewaehlt.has(b.dataset.foto)) gewaehlt.delete(b.dataset.foto);
      else if (gewaehlt.size + dateien.length < KI_MAX_FOTOS) gewaehlt.add(b.dataset.foto);
      standFotos();
    });
    const n = gewaehlt.size + dateien.length;
    $('#kiDateiStand').textContent = fotoZahlText(n) + (dateien.length ? ` · ${dateien.length} neu vom Gerät` : '');
    const art = $('#kiArt').value;
    $('#kiDrehBox').hidden = art !== 'oben';
    $('#kiFlaechen').hidden = art !== 'boden';
    if (art === 'boden') {
      const ids = [...gewaehlt];
      $('#kiFlaechen').innerHTML = `<p class="small">Jedem Foto eine Dachfläche zuordnen.</p>${ids.map((fid, i) => `<label class="f">Foto ${i + 1}<select class="inp" data-fl="${i}">${(flaechen.length ? flaechen : [{ nr: 1, name: 'Fläche 1' }]).map((f) => `<option value="${f.nr}">${esc(f.name)}</option>`).join('')}</select></label>`).join('')}${dateien.map((_, i) => `<label class="f">Neues Foto ${i + 1}<select class="inp" data-fl="${ids.length + i}">${(flaechen.length ? flaechen : [{ nr: 1, name: 'Fläche 1' }]).map((f) => `<option value="${f.nr}">${esc(f.name)}</option>`).join('')}</select></label>`).join('')}`;
    }
  };
  standFotos();
  $('#kiArt').onchange = standFotos;
  const nimmDateien = (files) => { dateien = [...dateien, ...files].slice(0, Math.max(0, KI_MAX_FOTOS - gewaehlt.size)); standFotos(); };
  $('#kiDatei').onclick = () => $('#in-ki').click();
  $('#kiCam').onclick = () => $('#in-ki-cam').click();
  $('#in-ki').onchange = () => { nimmDateien([...($('#in-ki').files || [])]); $('#in-ki').value = ''; };
  $('#in-ki-cam').onchange = () => { nimmDateien([...($('#in-ki-cam').files || [])]); $('#in-ki-cam').value = ''; };
  $('#kiLos').onclick = async () => {
    const msg = $('#kiMsg');
    const n = gewaehlt.size + dateien.length;
    if (n < 1 || n > KI_MAX_FOTOS) { msg.textContent = 'Bitte 1 bis 12 Fotos wählen.'; return; }
    msg.textContent = 'Fotos werden vorbereitet …';
    try {
      const bilder = await bilderAusWahl(photos, [...gewaehlt], dateien);
      const art = $('#kiArt').value;
      const fotoFlaechen = $$('#kiFlaechen [data-fl]').map((s) => +s.value);
      const text = await frageGemini({
        ...ladeKiEinstellungen(),
        online: navigator.onLine,
        prompt: promptAufbauten({ art, flaechen: fotoFlaechen }),
        bilder,
      });
      treffer = parseAufbautenAntwort(text).map((t, i) => ({ ...t, id: 't' + i, an: true, flaeche: t.flaeche || fotoFlaechen[t.foto] || null }));
      $('#kiPrev').hidden = false;
      $('#kiPrev').innerHTML = `<h3 style="margin:0 0 8px">Vorschau</h3><p><b>${esc(zaehleTreffer(treffer))}</b></p>
        ${treffer.map((t) => `<label class="ki-treffer"><input type="checkbox" data-tr="${t.id}" checked><span><b>${esc(t.name)}</b><br><span class="small">${esc(t.beschreibung || 'ohne Beschreibung')}${t.konfidenz != null ? ' · ' + Math.round(t.konfidenz * 100) + ' %' : ''}</span></span></label>`).join('') || '<p class="small">Keine Aufbauten erkannt.</p>'}
        <button type="button" class="btn primary block" id="kiUebernehmen" style="margin-top:10px">Auf Skizze übernehmen</button>`;
      $('#kiUebernehmen').onclick = async () => {
        const wahl = treffer.filter((t) => $('#kiPrev').querySelector(`[data-tr="${t.id}"]`)?.checked);
        const doc = setzeAufbauten(ziel.doc, wahl, { art, drehung: +$('#kiDreh').value, fotoFlaechen });
        await speichereZielDoc(kind, ziel.rec, doc);
        toast('Aufbauten übernommen');
        go(ziel.zurueck);
      };
      msg.textContent = '';
    } catch (e) { msg.textContent = e.message || 'Erkennung fehlgeschlagen.'; }
  };
}
async function viewKiSkizze(pid) {
  const project = await db.get('projects', pid); if (!project) return go('#/');
  const photos = await db.byProject('photos', pid);
  const gewaehlt = new Set();
  let dateien = [];
  let erkannt = null;
  APP.innerHTML = header('Skizze aus Fotos (KI)', { back: `#/p/${pid}?tab=sketches`, right: `<button class="ib" data-nav="#/settings" aria-label="KI-Einstellungen">⚙</button>` }) +
    `<main>
      <div class="card"><p class="small">1 bis 12 Fotos: Luftbild von oben oder Ansichten rund ums Haus. Ein Referenzmaß ist optional.</p>
        <div id="kiFotos">${fotoWahlHtml(photos, gewaehlt)}</div>
        <div class="grid2" style="margin-top:8px"><button type="button" class="btn" id="kiDatei">Vom Gerät</button><button type="button" class="btn" id="kiCam">Kamera</button></div>
        <p class="small" id="kiDateiStand">0 / 12 Fotos gewählt</p>
        <label class="f">Referenzmaß Trauflänge (m), optional<input class="inp" id="kiRef" inputmode="decimal" placeholder="z. B. 12,5"></label>
        <button type="button" class="btn primary block" id="kiLos">Fotos auswerten</button>
        <p class="small" id="kiMsg"></p>
      </div>
      <div class="card" id="kiPrev" hidden></div>
    </main>`;
  const standFotos = () => {
    $('#kiFotos').innerHTML = fotoWahlHtml(photos, gewaehlt);
    $$('#kiFotos [data-foto]').forEach((b) => b.onclick = () => {
      if (gewaehlt.has(b.dataset.foto)) gewaehlt.delete(b.dataset.foto);
      else if (gewaehlt.size + dateien.length < KI_MAX_FOTOS) gewaehlt.add(b.dataset.foto);
      standFotos();
    });
    $('#kiDateiStand').textContent = fotoZahlText(gewaehlt.size + dateien.length) + (dateien.length ? ` · ${dateien.length} neu vom Gerät` : '');
  };
  standFotos();
  $('#kiDatei').onclick = () => $('#in-ki').click();
  $('#kiCam').onclick = () => $('#in-ki-cam').click();
  $('#in-ki').onchange = () => { dateien = [...dateien, ...($('#in-ki').files || [])].slice(0, Math.max(0, KI_MAX_FOTOS - gewaehlt.size)); $('#in-ki').value = ''; standFotos(); };
  $('#in-ki-cam').onchange = () => { dateien = [...dateien, ...($('#in-ki-cam').files || [])].slice(0, Math.max(0, KI_MAX_FOTOS - gewaehlt.size)); $('#in-ki-cam').value = ''; standFotos(); };
  $('#kiLos').onclick = async () => {
    const msg = $('#kiMsg');
    const n = gewaehlt.size + dateien.length;
    if (n < 1 || n > KI_MAX_FOTOS) { msg.textContent = 'Bitte 1 bis 12 Fotos wählen.'; return; }
    msg.textContent = 'Fotos werden ausgewertet …';
    try {
      const bilder = await bilderAusWahl(photos, [...gewaehlt], dateien);
      const text = await frageGemini({ ...ladeKiEinstellungen(), online: navigator.onLine, prompt: promptSkizze(), bilder });
      erkannt = parseSkizzeAntwort(text);
      const ref = parseNum($('#kiRef').value);
      const hatMass = Number.isFinite(ref) && ref > 0;
      $('#kiPrev').hidden = false;
      $('#kiPrev').innerHTML = `<h3 style="margin:0 0 8px">Vorschau</h3>
        <p><b>${esc(erkannt.name)}</b></p>
        <p>Grobes Verhältnis Länge zu Breite: ${esc(String(erkannt.verhaeltnis.wert.toFixed(2)).replace('.', ','))}</p>
        <p>${esc(zaehleTreffer(erkannt.aufbauten))}</p>
        <p class="small">${hatMass ? 'Die Trauflänge kommt aus dem eingegebenen Referenzmaß. Weitere Maße kannst du in der Skizze prüfen.' : 'Ohne Referenzmaß entstehen keine gemessenen Meterwerte. Die Maße kannst du danach einfach in der Skizze eintragen.'}</p>
        <button type="button" class="btn primary block" id="kiBauen">Grundskizze erstellen</button>`;
      $('#kiBauen').onclick = async () => {
        const gebaut = grundskizzeAusKi(erkannt, hatMass ? ref : null);
        const sheet = { id: uid(), projectId: pid, created: Date.now(), updated: Date.now(), title: gebaut.name + ' (KI)', width: 1400, height: 1400, strokes: [], doc: gebaut.doc };
        await db.put('sheets', sheet);
        await touchProject(pid);
        toast('Grundskizze erstellt');
        go(`#/sheet/${sheet.id}`);
      };
      msg.textContent = '';
    } catch (e) { msg.textContent = e.message || 'Auswertung fehlgeschlagen.'; }
  };
}

/* ---------- Einstellungen ---------- */
let installEvt = null; window.addEventListener('beforeinstallprompt', e => { e.preventDefault(); installEvt = e; });
async function viewSettings() {
  const s = await settings(); let est = '';
  try { const e = await navigator.storage.estimate(); est = `${fmtBytes(e.usage)} belegt von ca. ${fmtBytes(e.quota)}`; } catch (e) { }
  const persisted = navigator.storage?.persisted ? await navigator.storage.persisted() : false;
  const ios = /iphone|ipad|ipod/i.test(navigator.userAgent);
  APP.innerHTML = header('Einstellungen', { back: '#/' }) + `<main><form class="card" id="sf">
    <label class="f">Firma (Stempel/PDF, optional)<input name="firma" value="${esc(s.firma)}" placeholder="Leer lassen oder eigenen Namen eintragen"></label>
    <label class="f">Bearbeiter<input name="bearbeiter" value="${esc(s.bearbeiter)}" placeholder="Leer lassen oder Namen eintragen"></label>
    <label class="chk"><input type="checkbox" name="stampFirma" ${s.stampFirma ? 'checked' : ''}> Firma im Fotostempel</label>
    <label class="chk"><input type="checkbox" name="geocode" ${s.geocode ? 'checked' : ''}> Adresse online ermitteln (OpenStreetMap)</label>
    <label class="chk"><input type="checkbox" name="stampTime" ${s.stampTime ? 'checked' : ''}> Uhrzeit im Fotostempel</label>
    <p class="small">Standard aus. Dann erscheint die Uhrzeit weder auf dem Foto noch in der PDF-Angabe der Aufnahme. © OpenStreetMap-Mitwirkende</p>
    <label class="chk"><input type="checkbox" name="pdfStamped" ${s.pdfStamped ? 'checked' : ''}> PDF standardmäßig mit Stempel</label>
    <div class="f">Farbe Kopfleiste<div class="head-colors" id="headColors">${Object.entries(HEADER_COLORS).map(([id, c]) => `<button type="button" data-head="${id}" aria-pressed="${(s.header || 'blue') === id ? 'true' : 'false'}" style="background:${c.bg};color:${c.fg}">${c.name}</button>`).join('')}</div></div>
    <button class="btn primary block" type="submit">Speichern</button></form>
    ${kiEinstellungenHtml()}
    <div class="card"><h3 style="margin:0 0 8px">Datensicherung</h3><p class="small">Alle Daten liegen nur auf diesem Gerät. Regelmäßig sichern!</p>
    <div class="grid2"><button class="btn" id="bakAll">Alles sichern</button><button class="btn" id="imp">Importieren</button></div>
    <div id="bakOut" style="margin-top:10px"></div></div>
    <div class="card"><h3 style="margin:0 0 8px">App</h3><p class="small">Speicher: ${esc(est || 'unbekannt')}${persisted ? ' · dauerhaft' : ''}<br>
    ${ios ? 'Installieren: in Safari „Teilen“ → „Zum Home-Bildschirm“.' : 'Installieren: Browser-Menü → „App installieren“ / „Zum Startbildschirm hinzufügen“.'}<br>
    Kamera, GPS und Offline-Modus benötigen HTTPS (oder localhost).</p>
    <button class="btn block ${installEvt ? '' : 'hide'}" id="inst">📲 App installieren</button>
    <p class="small">Baudoku ${esc(APP_VERSION.slice('baudoku-'.length))} · Kartendaten/Adressen © OpenStreetMap-Mitwirkende</p></div></main>`;
  let headerId = HEADER_COLORS[s.header] ? s.header : 'blue';
  const readForm = () => {
    const f = $('#sf');
    return { firma: f.firma.value.trim(), bearbeiter: f.bearbeiter.value.trim(), stampFirma: f.stampFirma.checked, geocode: f.geocode.checked, stampTime: f.stampTime.checked, pdfStamped: f.pdfStamped.checked, header: headerId };
  };
  const paintSwatches = () => $$('#headColors button').forEach(b => { b.setAttribute('aria-pressed', b.dataset.head === headerId ? 'true' : 'false'); });
  $$('#headColors button').forEach(b => b.onclick = async () => {
    headerId = HEADER_COLORS[b.dataset.head] ? b.dataset.head : 'blue';
    applyHeader(headerId);
    paintSwatches();
    await db.setSetting('app', readForm());
  });
  $('#sf').addEventListener('submit', async e => { e.preventDefault(); await db.setSetting('app', readForm()); toast('Gespeichert'); });
  bindKiEinstellungen();
  $('#bakAll').onclick = async () => {
    const ps = await db.all('projects'); if (!ps.length) return toast('Keine Projekte');
    const b = $('#bakAll'); b.disabled = true; const out = $('#bakOut'); out.textContent = 'Backup wird erstellt …';
    try {
      const blob = await exportZip(ps.map(p => p.id));
      const name = `Baudoku_Backup_alle_${isoDate()}.zip`;
      showFileActions(out, blob, name, 'Baudoku Backup');
      toast(`Backup erstellt (${fmtBytes(blob.size)})`);
    } catch (e) { console.error(e); out.textContent = 'Fehler beim Backup: ' + e.message; }
    b.disabled = false;
  };
  const inp = $('#in-import');
  $('#imp').onclick = () => inp.click();
  inp.onchange = async () => { const f = inp.files[0]; inp.value = ''; if (!f) return; try { toast('Import läuft …', 10000); const n = await importFile(f); toast(`${n} Projekt(e) importiert`); go('#/'); } catch (e) { console.error(e); toast('Import fehlgeschlagen: ' + e.message, 5000); } };
  $('#inst').onclick = async () => { if (installEvt) { installEvt.prompt(); installEvt = null; } };
}

function projectSketches(projectId, sheets, sketches, photos) {
  return [
    ...sheets.filter((s) => s.projectId === projectId).map((s) => ({ kind: 'sheet', id: s.id, title: s.title || 'Freie Skizze', detail: 'Blatt' })),
    ...sketches.filter((s) => s.projectId === projectId).map((s) => ({ kind: 'sketch', id: s.id, title: s.title || 'Flächenskizze', detail: 'Flächenskizze' })),
    ...photos.filter((p) => p.projectId === projectId && (p.markup?.doc || (p.markup?.strokes || []).length)).map((p) => ({ kind: 'photo', id: p.id, title: p.caption || 'Foto-Skizze', detail: 'Foto' })),
  ];
}
async function cloneBlob(b) {
  if (!b) return null;
  return new Blob([await b.arrayBuffer()], { type: b.type || 'image/jpeg' });
}
async function storeSketchCopy(pid, kind, id, title) {
  if (kind === 'sheet') {
    const src = await db.get('sheets', id);
    const doc = cloneSketchDoc(src?.doc || importLegacyStrokes(src?.strokes || []));
    const sheet = { id: uid(), projectId: pid, created: Date.now(), updated: Date.now(), title, width: src?.width || 1000, height: src?.height || 1400, doc, strokes: legacyStrokes(doc) };
    await db.put('sheets', sheet);
    return `#/sheet/${sheet.id}`;
  }
  if (kind === 'sketch') {
    const src = await db.get('sketches', id);
    const doc = cloneSketchDoc(src?.doc || importLegacySketch(src || {}, src?.imgW, src?.imgH));
    const rec = { id: uid(), projectId: pid, created: Date.now(), updated: Date.now(), title, doc, sourceImage: await cloneBlob(src?.sourceImage), imgW: src?.imgW, imgH: src?.imgH, faces: [], edges: [], vertices: [] };
    await db.put('sketches', rec);
    return `#/sketch/${rec.id}`;
  }
  const src = await db.get('photos', id);
  const doc = cloneSketchDoc(src?.markup?.doc || importLegacyStrokes(src?.markup?.strokes || []));
  const original = await cloneBlob(src?.original);
  const photo = {
    id: uid(), projectId: pid, created: Date.now(), time: src?.time || Date.now(), timeKind: src?.timeKind || 'copy',
    lat: src?.lat ?? null, lon: src?.lon ?? null, acc: src?.acc ?? null, address: src?.address || '', caption: title, source: 'copy',
    original, stamped: await cloneBlob(src?.stamped || src?.original), thumb: await cloneBlob(src?.thumb || src?.stamped || src?.original),
    markup: { doc, hidePhoto: !!src?.markup?.hidePhoto, strokes: legacyStrokes(doc) },
  };
  await db.put('photos', photo);
  return `#/draw/${photo.id}`;
}
async function copySketchFlow(pid) {
  const box = $('#copyBox');
  if (!box) return;
  const [projects, sheets, sketches, photos] = await Promise.all([db.all('projects'), db.all('sheets'), db.all('sketches'), db.all('photos')]);
  const rows = projects.map((p) => ({ p, items: projectSketches(p.id, sheets, sketches, photos) })).filter((r) => r.items.length);
  box.innerHTML = `<h3 class="sec">Projekt wählen</h3><p class="small">Nur Projekte mit mindestens einer Skizze. Das aktuelle Projekt nur zum Duplizieren, wenn darin schon eine Skizze liegt.</p>${rows.map((r) => `<button type="button" class="btn block" data-copy-project="${esc(r.p.id)}">${esc(r.p.name)}${r.p.id === pid ? ' · dieses Projekt' : ''}</button>`).join('') || '<p>Noch keine Skizze zum Übernehmen.</p>'}`;
  box.querySelectorAll('[data-copy-project]').forEach((btn) => btn.onclick = () => {
    const row = rows.find((r) => r.p.id === btn.dataset.copyProject);
    box.innerHTML = `<h3 class="sec">Skizze wählen</h3><p class="small">${esc(row.p.name)}</p>${row.items.map((s) => `<button type="button" class="btn block" data-copy-kind="${esc(s.kind)}" data-copy-id="${esc(s.id)}" data-title="${esc(s.title)}">${esc(s.title)} <span class="small">${esc(s.detail)}</span></button>`).join('')}<button type="button" class="btn block" id="copyBack">Zurück zur Projektauswahl</button>`;
    $('#copyBack').onclick = () => copySketchFlow(pid);
    box.querySelectorAll('[data-copy-id]').forEach((b) => b.onclick = async () => {
      const suggested = `${b.dataset.title || 'Skizze'} (übernommen aus ${row.p.name})`;
      const named = await modal({ title: 'Skizze übernehmen', html: '<p>Die Kopie ist unabhängig vom Original.</p>', fields: [{ name: 'title', label: 'Titel', value: suggested }], buttons: [{ label: 'Abbrechen', value: null }, { label: 'Übernehmen', value: 'ok', cls: 'primary' }] });
      if (!named) return;
      const title = (named.title || '').trim() || suggested;
      const nav = await storeSketchCopy(pid, b.dataset.copyKind, b.dataset.copyId, title);
      await touchProject(pid);
      toast('Skizze übernommen');
      go(nav);
    });
  });
}
async function viewKataster(pid) {
  const project = await db.get('projects', pid); if (!project) return go('#/');
  APP.innerHTML = header('Kataster', { back: `#/p/${pid}?tab=sketches` }) + `<main>
    <div class="card"><p>Gebäudeumriss aus dem amtlichen Liegenschaftskataster. Maße können optional als Näherung eingetragen werden. Dazu das Luftbild, wenn es angehakt ist. Das Bundesland ergibt sich aus der Adresse.</p>
      <label class="f">Straße<input id="kStr" autocomplete="off" placeholder="Straße"></label>
      <div class="grid2"><label class="f">Hausnr.<input id="kNr" autocomplete="off" inputmode="text" placeholder="14"></label><label class="f">PLZ<input id="kPlz" autocomplete="off" inputmode="numeric" placeholder="33605"></label></div>
      <label class="f">Ort<input id="kOrt" autocomplete="off" placeholder="Ort"></label>
      <label class="chk"><input type="checkbox" id="kLuft" checked> Luftbild ins Projekt</label>
      <label class="chk"><input type="checkbox" id="kUmriss" checked> Gebäudeumriss auf dem Luftbild</label>
      <label class="chk"><input type="checkbox" id="kNachbarn"> Nachbargebäude in der Skizze</label>
      <label class="chk"><input type="checkbox" id="kFlur"> Flurstücksgrenzen in der Skizze</label>
      <label class="chk"><input type="checkbox" id="kMasse"> Maße automatisch eintragen</label>
      <button class="btn primary block" id="kSuch" style="margin-top:8px">Adresse suchen</button>
      <p class="small" id="kMsg"></p>
      <button type="button" class="btn block" id="kRetry" hidden>Erneut versuchen</button>
      <div id="kHits"></div>
      <canvas id="kPreview" width="900" height="900" style="width:100%;height:auto;background:#e7eef5;border-radius:12px;margin-top:8px" hidden></canvas>
      <button class="btn primary block" id="kTake" style="margin-top:8px" disabled>Skizze anlegen</button>
    </div></main>`;
  const msg = $('#kMsg');
  let treffer = [];
  let gewaehlt = null;
  let umfeld = { gebaeude: [], flurstuecke: [] };
  let aktuellesLand = null;
  const setMsg = (t) => {
    msg.textContent = t || '';
    const retry = $('#kRetry');
    if (retry) retry.hidden = !/nicht erreichbar|Dienst/.test(t || '');
  };
  const landDerWahl = () => (gewaehlt?.land?.code && gewaehlt.land.code !== 'NW' ? gewaehlt.land : null);
  const preview = () => {
    const c = $('#kPreview');
    if (!gewaehlt || gewaehlt.nurLuft) { c.hidden = true; return; }
    c.hidden = false;
    const main = gewaehlt.rings.find((r) => !r.hole)?.ring;
    const holes = gewaehlt.rings.filter((r) => r.hole).map((r) => r.ring);
    const extras = [];
    if ($('#kNachbarn').checked) {
      for (const g of umfeld.gebaeude) if (g.oid !== gewaehlt.oid) for (const r of g.rings) extras.push({ ring: r.ring, color: '#8ec8f5', dash: false });
    }
    if ($('#kFlur').checked) for (const f of umfeld.flurstuecke) for (const r of f.rings) extras.push({ ring: r.ring, color: '#9aa5b1', dash: true });
    const doc = grundrissDokument({ main, holes, extras, measured: false, adresse: adresseText(), attribution: landDerWahl()?.attribution || '' });
    const ctx = c.getContext('2d');
    ctx.fillStyle = '#e7eef5'; ctx.fillRect(0, 0, c.width, c.height);
    paintDoc(ctx, doc, c.width, c.height, null);
  };
  function adresseText() {
    const plz = $('#kPlz').value.trim();
    return [$('#kStr').value.trim(), $('#kNr').value.trim()].filter(Boolean).join(' ') + (plz || $('#kOrt').value.trim() ? ', ' + [plz, $('#kOrt').value.trim()].filter(Boolean).join(' ') : '');
  }
  function richteLand(land) {
    const fremd = land && land.code !== 'NW';
    $('#kFlur').closest('label').hidden = fremd && !land.flur;
    $('#kNachbarn').closest('label').hidden = fremd && !land.gebaeude;
    const dop = !fremd || !!land.dop;
    const luft = $('#kLuft');
    if (!dop) luft.checked = false;
    else if (luft.disabled) luft.checked = true;
    luft.disabled = !dop;
    $('#kUmriss').disabled = !dop;
    $('#kTake').textContent = 'Skizze anlegen';
  }
  function zeigeTreffer() {
    $('#kHits').innerHTML = treffer.map((g, i) => `<button type="button" class="btn block kat-hit" data-hit="${i}" style="margin-top:6px">${esc(g.lage || adresseText())}${g.funktion ? ' · ' + esc(g.funktion) : ''}</button>`).join('');
    $('#kHits').querySelectorAll('[data-hit]').forEach((b) => b.onclick = () => waehle(treffer[+b.dataset.hit]));
  }
  async function waehle(f) {
    gewaehlt = f;
    if (aktuellesLand && aktuellesLand.code !== 'NW') gewaehlt.land = aktuellesLand;
    $('#kTake').disabled = true;
    $('#kTake').textContent = 'Skizze anlegen';
    setMsg('Umgebung wird geladen …');
    const main = f.rings.find((r) => !r.hole)?.ring;
    const box = bboxOf([main]);
    const pad = 20;
    const rahmen = { minE: box.minE - pad, minN: box.minN - pad, maxE: box.maxE + pad, maxN: box.maxN + pad };
    umfeld = await leseUmfeld(rahmen, fetch, landDerWahl());
    $('#kTake').disabled = false;
    const zusatz = landDerWahl() && !landDerWahl().dop ? ' ' + hinweisNurUmriss(landDerWahl().name) : '';
    setMsg(`${f.lage || adresseText()} · ${f.funktion || 'Gebäude'}${zusatz}`);
    preview();
  }
  async function sucheNrw() {
    const street = $('#kStr').value.trim(), nr = $('#kNr').value.trim(), ort = $('#kOrt').value.trim();
    const gemeinden = await sucheGemeinden(ort);
    if (!gemeinden.length) { setMsg(meldung('ausserhalb')); return; }
    const ags = [...new Set(gemeinden.map((g) => g.ags).filter(Boolean))];
    const alle = [];
    for (const key of ags) alle.push(...await sucheGebaeude(key, street));
    treffer = alle.filter((g) => g.rings.some((r) => !r.hole && r.ring.length >= 3) && lagePasst(g.lage, street, nr));
    if (!treffer.length) { setMsg(meldung('keinGebaeude')); return; }
    zeigeTreffer();
    setMsg(treffer.length === 1 ? 'Ein Gebäude gefunden.' : `${treffer.length} Gebäude gefunden. Bitte eines wählen.`);
    if (treffer.length === 1) await waehle(treffer[0]);
  }
  function nurLuftbild(land, punkt, text) {
    gewaehlt = { nurLuft: true, land, punkt, rings: [] };
    $('#kTake').disabled = !$('#kLuft').checked;
    $('#kTake').textContent = 'Luftbild anlegen';
    setMsg(text);
  }
  $('#kRetry').onclick = () => $('#kSuch').click();
  $('#kSuch').onclick = async () => {
    const street = $('#kStr').value.trim(), nr = $('#kNr').value.trim(), ort = $('#kOrt').value.trim(), plz = $('#kPlz').value.trim();
    gewaehlt = null; treffer = []; aktuellesLand = null; $('#kHits').innerHTML = ''; $('#kTake').disabled = true; $('#kTake').textContent = 'Skizze anlegen'; $('#kPreview').hidden = true;
    richteLand(null);
    if (!street || !nr || !ort) { setMsg(meldung('adresse')); return; }
    if (navigator.onLine === false) { setMsg(meldung('offline')); return; }
    setMsg('Suche im Liegenschaftskataster …');
    try {
      let geo = null;
      try { geo = await geokodiere([street, nr, plz, ort, 'Deutschland'].filter(Boolean).join(' ')); }
      catch (e) { if (e.message === 'offline') { setMsg(meldung('offline')); return; } }
      const land = geo ? landAus(geo.address) : null;
      aktuellesLand = land;
      richteLand(land);
      if (!land || land.code === 'NW') { await sucheNrw(); return; }
      if (!land.gebaeude && !land.dop) { setMsg(hinweisKeinDienst(land.name)); return; }
      const punkt = utmAusWgs(+geo.lon, +geo.lat, land.zone);
      if (!land.gebaeude) { nurLuftbild(land, punkt, hinweisNurLuft(land.name)); return; }
      const fund = await gebaeudeUmPunkt(land, punkt.e, punkt.n);
      treffer = fund.treffer;
      umfeld = { gebaeude: fund.umfeld, flurstuecke: [] };
      if (!treffer.length) {
        if (land.dop) nurLuftbild(land, punkt, `Zur Adresse wurde kein Gebäudeumriss gefunden. Das Luftbild für ${land.name} kann trotzdem gespeichert werden.`);
        else setMsg(meldung('keinGebaeude'));
        return;
      }
      zeigeTreffer();
      setMsg(treffer.length === 1 ? 'Ein Gebäude gefunden.' : `${treffer.length} Gebäude gefunden. Bitte eines wählen.`);
      if (treffer.length === 1) await waehle(treffer[0]);
    } catch (e) {
      const name = aktuellesLand && aktuellesLand.code !== 'NW' ? aktuellesLand.name : '';
      setMsg(name ? `Der Geodienst für ${name} ist gerade nicht erreichbar. Bitte später erneut versuchen.` : meldung('dienst'));
    }
  };
  for (const id of ['kNachbarn', 'kFlur']) $('#' + id).onchange = () => { if (gewaehlt && !gewaehlt.nurLuft) preview(); };
  $('#kLuft').onchange = () => { if (gewaehlt?.nurLuft) $('#kTake').disabled = !$('#kLuft').checked; };
  $('#kTake').onclick = async () => {
    if (!gewaehlt) return;
    const adresse = adresseText();
    const land = landDerWahl();
    if (gewaehlt.nurLuft) {
      try { await speichereLuftbild(pid, project, null, adresse, false, land, gewaehlt.punkt); }
      catch (e) { console.error(e); setMsg(meldung('luftbild')); return; }
      await touchProject(pid);
      toast('Luftbild angelegt.');
      go(`#/p/${pid}?tab=photos`);
      return;
    }
    const main = gewaehlt.rings.find((r) => !r.hole).ring;
    const holes = gewaehlt.rings.filter((r) => r.hole).map((r) => r.ring);
    const extras = [];
    if ($('#kNachbarn').checked) for (const g of umfeld.gebaeude) if (g.oid !== gewaehlt.oid) for (const r of g.rings) extras.push({ ring: r.ring, color: '#8ec8f5', dash: false });
    if ($('#kFlur').checked) for (const f of umfeld.flurstuecke) for (const r of f.rings) extras.push({ ring: r.ring, color: '#9aa5b1', dash: true });
    const mitMassen = !!$('#kMasse')?.checked;
    const flur = !!$('#kFlur')?.checked;
    const nachbarn = !!$('#kNachbarn')?.checked;
    const luft = !!$('#kLuft')?.checked && (!land || land.dop);
    const paket = katasterSkizzen({ adresse, main, holes, extras, flur, nachbarn, luftbild: luft, measured: mitMassen, attribution: land?.attribution || '' });
    let foto = null;
    let luftHinweis = '';
    if (luft) {
      try { foto = await speichereLuftbild(pid, project, main, adresse, $('#kUmriss').checked, land, null); }
      catch (e) { console.error(e); luftHinweis = ' ' + meldung('luftbild'); }
    }
    const jetzt = Date.now();
    const angelegt = [];
    for (const [i, skizze] of paket.sketches.entries()) {
      const rec = {
        id: uid(), projectId: pid, created: jetzt + i, updated: jetzt + (paket.sketches.length - i),
        title: skizze.title, width: 1400, height: 1400, doc: skizze.doc, strokes: legacyStrokes(skizze.doc), nord: true,
        quelle: mitMassen ? 'Näherungswerte aus Kataster – vor Ort nachmessen' : '',
        hintergrundId: skizze.hintergrund && foto ? foto.id : null,
      };
      await db.put('sheets', rec);
      angelegt.push(rec);
    }
    await touchProject(pid);
    toast(paket.meldung + luftHinweis);
    go(paket.doppelt ? `#/sheet/${angelegt[0].id}` : `#/p/${pid}?tab=sketches`);
  };
}
async function speichereLuftbild(pid, project, ring, adresse, umriss, land, punkt) {
  const box = ring ? luftbildAusschnitt(ring) : luftbildUmPunkt(punkt.e, punkt.n);
  const dienst = land?.dop ? land : undefined;
  const res = await fetch(luftbildUrl(box, dienst));
  if (!res.ok) throw new Error('luftbild');
  const blob = await res.blob();
  if (blob.type && !blob.type.includes('image')) throw new Error('luftbild');
  const bmp = await createImageBitmap(blob);
  const c = document.createElement('canvas'); c.width = bmp.width; c.height = bmp.height;
  const g = c.getContext('2d'); g.drawImage(bmp, 0, 0);
  if (umriss && ring && ring.length) {
    g.lineJoin = 'round'; g.lineCap = 'round';
    g.beginPath();
    ring.forEach((p, i) => { const [x, y] = pixelAufBild(box, p[0], p[1]); i ? g.lineTo(x, y) : g.moveTo(x, y); });
    g.closePath();
    g.strokeStyle = '#fff'; g.lineWidth = 5; g.stroke();
    g.strokeStyle = '#111'; g.lineWidth = 2; g.stroke();
  }
  if (land?.attribution) paintAttribution(g, land.attribution, c.width - 8, c.height - 6, Math.max(12, c.width / 52));
  const original = await canvasToBlob(c, 'image/jpeg', 0.86);
  let flug = null;
  const infoUrl = flugInfoUrl(box, dienst);
  if (infoUrl) {
    try {
      const info = await fetch(infoUrl);
      if (info.ok) flug = parseFlugdatum(await info.text());
    } catch (e) { /* Datum bleibt leer */ }
  }
  const s = await settings();
  const time = flug || Date.now();
  const r = await processImage(original, { projectName: project.name, firma: s.stampFirma ? s.firma : '', time, lat: null, lon: null, address: adresse, source: 'dop', timeKind: flug ? 'exif' : 'import', showTime: false, stamp: true });
  const datum = flug ? fmtDate(flug) : '';
  const zeilen = [`Luftbild ${adresse}`];
  if (land?.attribution) zeilen.push(land.attribution);
  zeilen.push(datum ? `Bildflug: ${datum}` : 'Aufnahmedatum nicht angegeben');
  const caption = zeilen.join('\n');
  const vorhanden = (await db.byProject('photos', pid)).find((p) => p.source === 'dop' && (p.address || '') === adresse);
  const rec = vorhanden || { id: uid(), projectId: pid, created: Date.now(), measure: emptyMeasure() };
  Object.assign(rec, { time, timeKind: flug ? 'exif' : 'import', lat: null, lon: null, acc: null, address: adresse, source: 'dop', caption, original, stamped: r.stamped, thumb: r.thumb, width: r.width, height: r.height });
  await db.put('photos', rec);
  return rec;
}
async function viewAufmassFormen(pid) {
  const gruppen = ['Steildach', 'Flachdach'];
  const karten = (gruppe) => AUFMASS_FORMEN.filter((f) => f.gruppe === gruppe).map((f) => `<button type="button" class="dach-karte" data-nav="#/aufmass/${pid}/${f.id}">${aufmassVorschau(f.id)}<b>${esc(f.name)}</b></button>`).join('');
  APP.innerHTML = header('Skizze aus Aufmaß', { back: `#/p/${pid}?tab=sketches` }) +
    `<main id="aufmassliste"><p class="small">Zuerst die Dachform wählen. Danach trägst du die Maße ins Aufmaß-Blatt ein.</p>${gruppen.map((g) => `<h2 class="dach-gruppe">${g}</h2><div class="dach-liste">${karten(g)}</div>`).join('')}</main>`;
}
function aufmassLesen(form) {
  const felder = $('#aufmassblatt');
  const eingabe = {};
  if (!felder) return eingabe;
  for (const f of aufmassFelder(form.id)) eingabe[f.key] = felder.elements[f.key]?.value ?? '';
  return eingabe;
}
function kennzahlenHtml(k) {
  return `<div class="auf-kennz">${kennzahlenText(k).map(([n, w]) => `<div><span class="small">${esc(n)}</span><b>${esc(w)}</b></div>`).join('')}</div>`;
}
async function speichereAufmassStand(pid, formId, werte, manuell, sheetId, ausrichtung) {
  const project = await db.get('projects', pid);
  if (project) {
    const richtung = ausrichtung != null ? ausrichtung : (project.aufmassEntwurf?.ausrichtung || '');
    project.aufmassEntwurf = { form: formId, werte, manuell, ausrichtung: richtung, sheetId: sheetId || null, updated: Date.now() };
    project.updated = Date.now();
    await db.put('projects', project);
  }
  if (sheetId) {
    const sheet = await db.get('sheets', sheetId);
    if (sheet) {
      sheet.aufmass = { form: formId, werte, manuell, ausrichtung: ausrichtung != null ? ausrichtung : (sheet.aufmass?.ausrichtung || ''), updated: Date.now() };
      sheet.updated = Date.now();
      await db.put('sheets', sheet);
    }
  }
}
async function viewAufmassBlatt(pid, formId, q) {
  const form = aufmassForm(formId);
  const project = await db.get('projects', pid);
  if (!form || !project) return go(`#/p/${pid}?tab=sketches`);
  const sheetId = q.get('sheet');
  const sheet = sheetId ? await db.get('sheets', sheetId) : null;
  const start = sheet?.aufmass?.form === formId ? sheet.aufmass : (project.aufmassEntwurf?.form === formId ? project.aufmassEntwurf : { werte: {}, manuell: [] });
  let manuell = [...(start.manuell || [])];
  let stand = ergaenzeAufmass(formId, start.werte || {}, manuell);
  let ausrichtung = start.ausrichtung || '';
  const felderHtml = () => aufmassFelder(formId).map((f) => {
    const val = stand.werte[f.key];
    const auto = val != null && !manuell.includes(f.key);
    return `<label class="f auf-feld${auto ? ' auto' : ''}">${esc(f.label)}${f.unit ? ` (${f.unit})` : ''}${f.optional ? ' · optional' : ''}<input class="inp" name="${f.key}" inputmode="decimal" value="${val == null ? '' : komma(val, f.unit === '°' ? 1 : 2)}"></label>`;
  }).join('');
  APP.innerHTML = header(form.name, { back: sheetId ? `#/sheet/${sheetId}` : `#/aufmass/${pid}` }) +
    `<main>
      <div class="auf-tabs"><button type="button" class="btn on" id="tabAufmass">Aufmaß</button><button type="button" class="btn" id="tab3d">3D-Modell</button></div>
      <div id="aufmassTeil">
        <div class="card dach-gross">${aufmassVorschau(formId)}</div>
        <form id="aufmassblatt" class="card">${felderHtml()}
          <label class="f">Dachausrichtung<select class="inp" id="aufRichtung">${DACHAUSRICHTUNG.map(([k, name]) => `<option value="${k}"${ausrichtung === k ? ' selected' : ''}>${esc(name)}</option>`).join('')}</select></label>
          <p class="small">Abgeleitete Werte werden vorgeschlagen. Jedes Feld lässt sich überschreiben. Leere Felder halten die Skizze nicht auf. Die Dachausrichtung ist freiwillig.</p>
          <div id="aufKennz">${kennzahlenHtml(stand.kennzahlen)}</div>
          <button class="btn primary block" type="submit" style="margin-top:10px">Skizze übernehmen</button>
        </form>
      </div>
      <div id="auf3dTeil" hidden>
        <div class="card"><canvas id="auf3d" aria-label="3D-Modell"></canvas><p class="small">Drehen mit einem Finger oder der Maus. Zwei Finger oder das Mausrad zoomen. Mit zwei Fingern oder Umschalt-Ziehen schieben.</p><div id="auf3dKennz">${kennzahlenHtml(stand.kennzahlen)}</div></div>
      </div>
    </main>`;
  let modell = null;
  const zeige3d = (an) => {
    $('#aufmassTeil').hidden = an;
    $('#auf3dTeil').hidden = !an;
    $('#tabAufmass').classList.toggle('on', !an);
    $('#tab3d').classList.toggle('on', an);
    if (an) {
      const canvas = $('#auf3d');
      const gebaut = baueModell(formId, stand.werte, manuell, sheet?.doc || null);
      gebaut.ausrichtung = ausrichtung;
      window.__baudoku.modell3d = gebaut;
      if (!modell) modell = mount3d(canvas, gebaut);
      else modell.setModell(gebaut);
      $('#auf3dKennz').innerHTML = kennzahlenHtml(gebaut.kennzahlen);
    }
  };
  cleanup.push(() => modell?.destroy());
  $('#tabAufmass').onclick = () => zeige3d(false);
  $('#tab3d').onclick = () => zeige3d(true);
  const warnung = (text) => {
    let el = $('#aufWarn');
    if (!el) {
      el = document.createElement('p');
      el.id = 'aufWarn';
      el.className = 'warn';
      $('#aufmassblatt')?.prepend(el);
    }
    el.hidden = !text;
    el.textContent = text || '';
  };
  const ungueltig = (eingabe) => {
    for (const f of aufmassFelder(formId)) {
      const roh = String(eingabe[f.key] ?? '').trim();
      if (!roh) continue;
      const n = parseNum(roh);
      if (!Number.isFinite(n)) return `${f.label}: Bitte eine Zahl eintragen.`;
      if (f.key === 'ueberstand' && n < 0) return 'Dachüberstand darf nicht negativ sein.';
      if (f.key !== 'ueberstand' && n <= 0) return `${f.label} muss größer als 0 sein.`;
    }
    return '';
  };
  const aktualisieren = async (quelle) => {
    const eingabe = aufmassLesen(form);
    const fehler = ungueltig(eingabe);
    if (fehler) { warnung(fehler); return; }
    warnung('');
    if (quelle && !manuell.includes(quelle)) manuell.push(quelle);
    stand = ergaenzeAufmass(formId, eingabe, manuell);
    for (const f of aufmassFelder(formId)) {
      const inp = $('#aufmassblatt').elements[f.key];
      if (!inp || inp === document.activeElement) continue;
      const val = stand.werte[f.key];
      inp.value = val == null ? '' : komma(val, f.unit === '°' ? 1 : 2);
      inp.closest('label')?.classList.toggle('auto', val != null && !manuell.includes(f.key));
    }
    $('#aufKennz').innerHTML = kennzahlenHtml(stand.kennzahlen);
    ausrichtung = $('#aufRichtung')?.value || '';
    await speichereAufmassStand(pid, formId, stand.werte, manuell, sheetId, ausrichtung);
  };
  $('#aufmassblatt').addEventListener('input', (e) => {
    const name = e.target?.name;
    if (name) aktualisieren(name);
  });
  $('#aufmassblatt').addEventListener('focusout', (e) => {
    const name = e.target?.name;
    const f = aufmassFelder(formId).find((x) => x.key === name);
    if (!f || stand.werte[f.key] == null) return;
    if ($('#aufWarn') && !$('#aufWarn').hidden) return;
    e.target.value = komma(stand.werte[f.key], f.unit === '°' ? 1 : 2);
  });
  $('#aufmassblatt').onsubmit = async (e) => {
    e.preventDefault();
    await aktualisieren();
    if ($('#aufWarn') && !$('#aufWarn').hidden) return;
    const z = aufmassZeichnung(formId, stand.werte, manuell);
    if (!z?.vollstaendig) return toast('Die Skizze konnte nicht erzeugt werden');
    const alt = sheetId ? await db.get('sheets', sheetId) : null;
    if (alt?.doc) {
      z.doc.shapes = alt.doc.shapes || [];
      z.doc.texts = alt.doc.texts || [];
      z.doc.strokes = alt.doc.strokes || [];
      z.doc.dims = alt.doc.dims || [];
      z.doc.markers = alt.doc.markers || [];
    }
    const rec = alt || { id: uid(), projectId: pid, created: Date.now(), width: 1400, height: 1400, strokes: [] };
    rec.updated = Date.now();
    rec.title = alt?.title || form.name;
    rec.doc = z.doc;
    rec.aufmass = { form: formId, werte: z.werte, manuell: z.manuell, ausrichtung, updated: Date.now() };
    await db.put('sheets', rec);
    await speichereAufmassStand(pid, formId, z.werte, z.manuell, rec.id, ausrichtung);
    await touchProject(pid);
    toast('Skizze übernommen');
    go(`#/sheet/${rec.id}`);
  };
}
async function viewAufmass3d(sheetId) {
  const sheet = await db.get('sheets', sheetId);
  if (!sheet?.aufmass) return go(sheet ? `#/sheet/${sheetId}` : '#/');
  const stand = ergaenzeAufmass(sheet.aufmass.form, sheet.aufmass.werte || {}, sheet.aufmass.manuell || []);
  const modellDaten = baueModell(sheet.aufmass.form, stand.werte, stand.manuell, sheet.doc || null);
  modellDaten.ausrichtung = sheet.aufmass.ausrichtung || '';
  window.__baudoku.modell3d = modellDaten;
  APP.innerHTML = header('3D-Modell', { back: `#/sheet/${sheetId}` }) +
    `<main class="auf-3d-seite"><div class="card"><canvas id="auf3d" aria-label="3D-Modell"></canvas>
      <p class="small">Drehen mit einem Finger oder der Maus. Zwei Finger oder das Mausrad zoomen. Mit zwei Fingern oder Umschalt-Ziehen schieben.</p>
      ${kennzahlenHtml(modellDaten.kennzahlen)}
      <button type="button" class="btn block" id="aufZurueckBlatt" style="margin-top:10px">Aufmaß öffnen</button>
    </div></main>`;
  const sicht = mount3d($('#auf3d'), modellDaten);
  cleanup.push(() => sicht.destroy());
  $('#aufZurueckBlatt').onclick = () => go(`#/aufmass/${sheet.projectId}/${sheet.aufmass.form}?sheet=${sheet.id}`);
}
async function viewDachformen(pid) {
  const gruppen = ['Steildach', 'Flachdach', 'Sonderformen'];
  const karten = (gruppe) => DACHFORMEN.filter((f) => f.gruppe === gruppe).map((f) => `<button type="button" class="dach-karte" data-nav="#/dachform/${pid}/${f.id}">${dachVorschau(f.id)}<b>${esc(f.name)}</b></button>`).join('');
  APP.innerHTML = header('Vorlage nach Dachform', { back: `#/p/${pid}?tab=sketches` }) +
    `<main id="dachliste">${gruppen.map((g) => `<h2 class="dach-gruppe">${g}</h2><div class="dach-liste">${karten(g)}</div>`).join('')}</main>`;
}
async function viewDachformMass(pid, id) {
  const form = dachform(id);
  if (!form) return go(`#/dachform/${pid}`);
  const felder = form.felder.map((f) => `<label class="f">${esc(f.label)}${f.unit ? ` (${f.unit})` : ''}<input class="inp" name="${f.key}" inputmode="decimal" value="${String(f.wert).replace('.', ',')}"></label>`).join('');
  APP.innerHTML = header(form.name, { back: `#/dachform/${pid}` }) +
    `<main><div class="card dach-gross">${dachVorschau(id)}</div>
    <form id="dachmass" class="card">${felder}<p class="small">Die Zeichnung wird maßstabsgerecht aus diesen Werten aufgebaut. Traufe, First, Grat und Kehle kannst du danach wie gewohnt bemaßen, mit Symbolen belegen und fixieren.</p><button class="btn primary block" type="submit">Skizze erzeugen</button></form></main>`;
  $('#dachmass').onsubmit = async (e) => {
    e.preventDefault();
    const eingabe = {};
    for (const f of form.felder) eingabe[f.key] = $('#dachmass').elements[f.key].value;
    const z = dachZeichnung(id, eingabe);
    if (!z) return toast('Diese Vorlage konnte nicht erzeugt werden');
    const sheet = { id: uid(), projectId: pid, created: Date.now(), updated: Date.now(), title: form.name, width: 1400, height: 1400, strokes: [], doc: z.doc };
    await db.put('sheets', sheet);
    await touchProject(pid);
    go(`#/sheet/${sheet.id}`);
  };
}
async function importPdfSketch(pid, file) {
  let res;
  try { res = await skizzeAusPdf(await file.arrayBuffer()); }
  catch { toast('Die PDF konnte nicht gelesen werden.'); return; }
  if (!res?.ok) {
    if (res?.image) {
      const ja = await confirmDlg('Keine Vektorzeichnung', `${res.message} Die Seite kann als Foto abgelegt werden, damit du darüber nachzeichnen kannst.`, 'Als Foto ablegen', 'primary');
      if (ja) await pdfAlsFoto(pid, res.image);
      return;
    }
    toast(res?.message || 'Die PDF konnte nicht gelesen werden.');
    return;
  }
  const all = await db.byProject('sheets', pid);
  const sheet = {
    id: uid(), projectId: pid, created: Date.now(), updated: Date.now(),
    title: (res.title || '').trim() || `Importierte Skizze ${all.length + 1}`,
    width: 1400, height: 1400, strokes: [], doc: res.doc,
  };
  await db.put('sheets', sheet);
  await touchProject(pid);
  toast(res.hinweis || 'Skizze übernommen');
  go(`#/sheet/${sheet.id}`);
}
async function pdfAlsFoto(pid, bytes) {
  const blob = new Blob([bytes], { type: 'image/jpeg' });
  let width = 0, height = 0;
  try { const img = await loadImg(blob); width = img.naturalWidth; height = img.naturalHeight; } catch { /* Maße bleiben leer */ }
  const rec = {
    id: uid(), projectId: pid, created: Date.now(), time: Date.now(), timeKind: 'import', source: 'sketch',
    caption: 'PDF-Hintergrund', original: blob, stamped: blob, thumb: blob, width, height, measure: emptyMeasure(),
  };
  await db.put('photos', rec);
  await touchProject(pid);
  go(`#/draw/${rec.id}`);
}
async function newSheet(pid) {
  const r = await modal({ title: 'Freie Skizze', html: '<p>Leeres Blatt zum Zeichnen. Der Titel ist freiwillig.</p>', fields: [{ name: 'title', label: 'Titel (optional)', placeholder: 'Freie Skizze' }], buttons: [{ label: 'Abbrechen', value: null }, { label: 'Blatt anlegen', value: 'ok', cls: 'primary' }] });
  if (!r) return;
  const all = await db.byProject('sheets', pid);
  const sheet = { id: uid(), projectId: pid, created: Date.now(), updated: Date.now(), title: (r.title || '').trim() || `Freie Skizze ${all.length + 1}`, width: 1000, height: 1400, strokes: [] };
  await db.put('sheets', sheet);
  await touchProject(pid);
  go(`#/sheet/${sheet.id}`);
}
async function deleteSheetFlow(id) {
  const s = await db.get('sheets', id); if (!s) return;
  if (!await confirmDlg('Skizze löschen?', `„${s.title || 'Freie Skizze'}“ wird gelöscht. Das Projekt und die Fotos bleiben.`)) return;
  await db.del('sheets', id);
  toast('Skizze gelöscht');
  go(`#/p/${s.projectId}?tab=sketches`);
}
async function viewSheet(id) {
  const sheet = await db.get('sheets', id); if (!sheet) return go('#/');
  let img = null;
  if (sheet.hintergrundId) {
    const hintergrund = await db.get('photos', sheet.hintergrundId);
    const blob = hintergrund?.stamped || hintergrund?.original;
    if (blob) { img = await loadImg(blob); cleanup.push(() => URL.revokeObjectURL(img._url)); }
  }
  APP.innerHTML = '<div id="drawroot"></div>';
  const fotos = await db.byProject('photos', sheet.projectId);
  const ed = mountDraw($('#drawroot'), { sheet, img, fotos, onOpenPhoto: (fotoId) => go(`#/photo/${fotoId}`), onBack: () => go(`#/p/${sheet.projectId}?tab=sketches`) });
  cleanup.push(() => ed.destroy());
  window.__baudoku.draw = ed;
}
async function neueSkizze(pid) {
  const w = 1200, h = 1600, step = 80;
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const g = c.getContext('2d');
  g.fillStyle = '#fff';
  g.fillRect(0, 0, w, h);
  g.strokeStyle = '#b7c3cf';
  g.lineWidth = 4;
  for (let x = step; x < w; x += step) { g.beginPath(); g.moveTo(x, 0); g.lineTo(x, h); g.stroke(); }
  for (let y = step; y < h; y += step) { g.beginPath(); g.moveTo(0, y); g.lineTo(w, y); g.stroke(); }
  const bild = await canvasToBlob(c, 'image/jpeg', 0.92);
  const k = 480 / Math.max(w, h);
  const t = document.createElement('canvas');
  t.width = Math.round(w * k); t.height = Math.round(h * k);
  t.getContext('2d').drawImage(c, 0, 0, t.width, t.height);
  const thumb = await canvasToBlob(t, 'image/jpeg', 0.75);
  const rec = {
    id: uid(), projectId: pid, created: Date.now(), time: Date.now(), timeKind: 'sketch',
    source: 'sketch', caption: 'Skizze', original: bild, stamped: bild, thumb,
    width: w, height: h, measure: emptyMeasure(),
  };
  await db.put('photos', rec);
  await touchProject(pid);
  go(`#/draw/${rec.id}`);
}
async function viewDraw(id) {
  const ph = await db.get('photos', id); if (!ph) return go('#/');
  const blob = ph.stamped || ph.original;
  const img = await loadImg(blob); cleanup.push(() => URL.revokeObjectURL(img._url));
  APP.innerHTML = '<div id="drawroot"></div>';
  const fotos = await db.byProject('photos', ph.projectId);
  const ed = mountDraw($('#drawroot'), { photo: ph, img, fotos, onOpenPhoto: (pidFoto) => go(`#/photo/${pidFoto}`), onBack: () => go(`#/photo/${id}`) });
  cleanup.push(() => ed.destroy());
  window.__baudoku.draw = ed;
}
async function viewSketch(id) {
  const sk = await db.get('sketches', id); if (!sk) return go('#/');
  const blob = sk.sourceImage;
  const img = blob ? await loadImg(blob) : null;
  if (img) cleanup.push(() => URL.revokeObjectURL(img._url));
  APP.innerHTML = '<div id="drawroot"></div>';
  const ed = mountDraw($('#drawroot'), { sketch: sk, img, onBack: () => go(`#/p/${sk.projectId}?tab=sketches`) });
  cleanup.push(() => ed.destroy());
  window.__baudoku.draw = ed;
}

/* ---------- Start ---------- */
function showUpdateBar(reg, version) {
  if (document.getElementById('sw-update')) return;
  const bar = document.createElement('button');
  bar.id = 'sw-update'; bar.type = 'button';
  bar.textContent = `Neue Version ${version || ''} – neu laden`.replace('  ', ' ');
  bar.onclick = () => { const w = reg.waiting; if (w) w.postMessage('skip-waiting'); else location.reload(); };
  document.body.appendChild(bar);
}
if ('serviceWorker' in navigator && location.protocol !== 'file:') {
  // Relativ zur Seite, Scope = Verzeichnis der App (funktioniert unter /baudoku/ und an der Domain-Wurzel).
  const scopeUrl = new URL('./', document.baseURI);
  const swUrl = new URL('sw.js', scopeUrl);
  let hadController = !!navigator.serviceWorker.controller;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (!hadController) { hadController = true; return; }
    location.reload();
  });
  navigator.serviceWorker.register(swUrl, { scope: scopeUrl.href, updateViaCache: 'none' }).then((reg) => {
    const poke = (version) => { if (reg.waiting && navigator.serviceWorker.controller) showUpdateBar(reg, version); };
    poke();
    reg.update().catch(() => {});
    reg.addEventListener('updatefound', () => {
      const nw = reg.installing; if (!nw) return;
      nw.addEventListener('statechange', () => { if (nw.state === 'installed') poke(); });
    });
    navigator.serviceWorker.addEventListener('message', (e) => {
      if (e.data?.type === 'NEW_VERSION' && e.data.version !== APP_VERSION) showUpdateBar(reg, e.data.version);
    });
  }).catch(e => console.warn('SW', e));
}
settings().then((s) => applyHeader(s.header)).catch(() => {}).finally(() => route());
