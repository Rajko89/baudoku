// PDF-Export (jsPDF, lokal gebündelt)
import { fmtDate, noteStamp, fmtNum, fmtCoord, loadImg, HEADER_COLORS } from './util.js';
import { photoWhen } from './media.js';
import { ohneQuellenhinweis, istQuellenhinweis } from './kataster.js';
import { drawToCanvas } from './media.js';
import { renderAnnotated, fmtVal } from './measure.js';
import { measureValue, realMapper, planeSummary, PLANE_HINT, PLANE_ONE } from './geom.js';
import { renderSketch } from './sketch.js';
import { renderDoc, blankCanvas } from './draw.js';
import { importLegacyStrokes, evaluateCycle, findCycles, partSummary } from './plan.js';
import { gebaeudeZeilen } from './gebaeude.js';
import { computeFace, formatCalcText, scaleWarning } from './sketch-calc.js';
import { aufmassForm, ergaenzeAufmass, kennzahlenText } from './aufmass-blatt.js';
import { mengenListe, deZahl, ausrichtungText, berlinDatum } from './mengen.js';
import { baueModell, renderModell, PDF_ANSICHTEN } from './aufmass-3d.js';

const M = 15, PW = 210, PH = 297, CW = PW - 2 * M;
const ACC = [232, 89, 12], GREY = [91, 102, 114];
function hexRgb(hex) {
  const h = String(hex || '').replace('#', '');
  const n = h.length === 3 ? h.split('').map((c) => c + c).join('') : h;
  return [parseInt(n.slice(0, 2), 16), parseInt(n.slice(2, 4), 16), parseInt(n.slice(4, 6), 16)];
}
function relLum(rgb) {
  const lin = (c) => { const x = c / 255; return x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4; };
  return 0.2126 * lin(rgb[0]) + 0.7152 * lin(rgb[1]) + 0.0722 * lin(rgb[2]);
}
function contrastWhite(rgb) { return 1.05 / (relLum(rgb) + 0.05); }

function markupFuer(p, photos) {
  if (p?.markup?.exportId && (photos || []).some((o) => o.id === p.markup.exportId)) return null;
  return p?.markup;
}
function markerListe(p, photos) {
  const own = p?.markup?.doc?.markers || [];
  if (p?.source === 'drawing' && p.sourcePhotoId) {
    const src = (photos || []).find((x) => x.id === p.sourcePhotoId);
    const fromSrc = src?.markup?.doc?.markers || [];
    if (fromSrc.length) return fromSrc;
  }
  if (own.length && p?.markup?.exportId && (photos || []).some((o) => o.id === p.markup.exportId)) return [];
  return own;
}
function flaechenZeilen(p) {
  const s = planeSummary(p?.measure);
  if (!s) return [];
  const out = [`Fläche messen, Referenz ca. ${fmtNum(p.measure.persp.w, 2)} × ${fmtNum(p.measure.persp.h, 2)} m`];
  for (const r of s.lengths) out.push(`${r.name}: ca. ${fmtNum(r.value, 2)} m`);
  for (const r of s.areas) out.push(`${r.name}: ca. ${fmtNum(r.value, 2)} m²`);
  for (const r of s.deductions) out.push(`Abzug ${r.name}: ca. ${fmtNum(r.value, 2)} m²`);
  if (s.areas.length || s.deductions.length) {
    if (s.deductions.length) out.push(`Abzüge ca. ${fmtNum(s.deduct, 2)} m²`);
    out.push(`Netto ca. ${fmtNum(s.net, 2)} m²`);
  }
  out.push(PLANE_HINT);
  if (s.accuracy === 'one') out.push(PLANE_ONE);
  return out;
}
function notizAmFoto(notes, photoId) {
  return (notes || []).filter((n) => n.photoId === photoId).sort((a, b) => (a.created || 0) - (b.created || 0));
}
async function jpeg(blob, max = 1600, q = 0.82, markup) {
  const img = await loadImg(blob);
  try {
    const c = markup?.doc || markup?.strokes?.length ? renderDoc(img, markup.doc || importLegacyStrokes(markup.strokes || []), { max }) : drawToCanvas(img, max);
    return { data: c.toDataURL('image/jpeg', q), w: c.width, h: c.height };
  } finally { URL.revokeObjectURL(img._url); }
}

export async function buildPdf({ project, photos, notes, aufmass, sketches = [], sheets = [], settings, opts, progress = () => { } }) {
  const { jsPDF } = window.jspdf;
  const chosen = HEADER_COLORS[settings?.header] || HEADER_COLORS.blue;
  const HEAD = hexRgb(chosen.bg);
  const HEAD_FG = hexRgb(chosen.fg);
  const onWhite = contrastWhite(HEAD) >= 4.5 ? HEAD : HEAD_FG;
  const doc = new jsPDF({ unit: 'mm', format: 'a4', compress: true });
  doc.setProperties({ title: `Baudokumentation ${project.name}`, author: settings.bearbeiter || '', creator: 'Baudoku' });
  const photoNo = new Map(photos.map((p, i) => [p.id, i + 1]));
  let y = M;
  const newPage = () => { doc.addPage(); y = M; };
  const need = h => { if (y + h > PH - 18) newPage(); };
  const h1 = t => { need(16); doc.setFont('helvetica', 'bold'); doc.setFontSize(16); doc.setTextColor(...onWhite); doc.text(t, M, y + 6); doc.setDrawColor(...ACC); doc.setLineWidth(0.8); doc.line(M, y + 9, M + CW, y + 9); y += 15; };
  const txt = (t, size = 10, style = 'normal', color = [20, 24, 29]) => {
    doc.setFont('helvetica', style); doc.setFontSize(size); doc.setTextColor(...color);
    const lines = doc.splitTextToSize(String(t ?? ''), CW); const lh = size * 0.42;
    lines.forEach(l => { need(lh + 1); doc.text(l, M, y + lh); y += lh; }); y += 1.5;
  };

  /* Deckblatt */
  doc.setFillColor(...HEAD); doc.rect(0, 0, PW, 52, 'F');
  doc.setFillColor(...ACC); doc.rect(0, 52, PW, 2.5, 'F');
  doc.setTextColor(...HEAD_FG); doc.setFont('helvetica', 'normal'); doc.setFontSize(11);
  doc.text(settings.firma || '', M, 18);
  doc.setFont('helvetica', 'bold'); doc.setFontSize(26); doc.text('Baudokumentation', M, 34);
  doc.setFont('helvetica', 'normal'); doc.setFontSize(12); doc.text(opts.includeAufmass ? 'Fotodokumentation · Notizen · Aufmaß' : 'Fotodokumentation · Notizen', M, 44);
  y = 68;
  doc.setTextColor(...onWhite); doc.setFont('helvetica', 'bold'); doc.setFontSize(18);
  doc.splitTextToSize(project.name || 'Projekt', CW).forEach(l => { doc.text(l, M, y); y += 8; }); y += 4;
  const fields = [['Kunde', project.kunde], ['Adresse', project.adresse], ['Bauvorhaben-Nr.', project.bvnr], ['Datum', fmtDate(project.datum)], ['Bearbeiter', settings.bearbeiter], ['Erstellt am', fmtDate(Date.now())],
    ['Umfang', `${photos.length} Fotos · ${notes.length} Notizen · ${aufmass.length} Aufmaß-Positionen · ${sketches.length} Flächenskizzen · ${sheets.length} freie Skizzen`]];
  doc.setFontSize(11);
  fields.forEach(([k, v]) => {
    if (!v) return; doc.setFont('helvetica', 'bold'); doc.setTextColor(...GREY); doc.text(k, M, y);
    doc.setFont('helvetica', 'normal'); doc.setTextColor(20, 24, 29); const l = doc.splitTextToSize(String(v), CW - 45); doc.text(l, M + 45, y); y += 6.5 * l.length;
    doc.setDrawColor(225, 228, 232); doc.setLineWidth(0.2); doc.line(M, y - 4.3, M + CW, y - 4.3);
  });
  if (project.notiz) { y += 4; txt('Projektnotiz', 11, 'bold', GREY); txt(project.notiz, 10.5); }
  const cover = photos.find(p => p.id === project.coverPhotoId) || photos[0];
  if (cover && opts.includePhotos) {
    const j = await jpeg(cover.stamped || cover.original, 1400, 0.82, markupFuer(cover, photos));
    const maxH = PH - 25 - y - 6; if (maxH > 50) { let w = CW, h = w * j.h / j.w; if (h > maxH) { h = maxH; w = h * j.w / j.h; } doc.addImage(j.data, 'JPEG', M + (CW - w) / 2, y + 6, w, h); }
  }


  if (opts.includeSheets !== false && sheets.length) {
    for (const sh of sheets) {
      progress(sh.title || 'Freie Skizze');
      newPage(); h1(sh.title || 'Freie Skizze');
      const drawn = sh.doc || importLegacyStrokes(sh.strokes || []);
      const c = renderDoc(blankCanvas(sh.width || 1000, sh.height || 1400), drawn, { hidePhoto: true, max: 1400 });
      const data = c.toDataURL('image/jpeg', 0.86);
      const maxH = 220;
      let w = CW, h = w * c.height / c.width; if (h > maxH) { h = maxH; w = h * c.width / c.height; }
      doc.addImage(data, 'JPEG', M + (CW - w) / 2, y, w, h); y += h + 4;
      const leer = !(drawn.edges || []).length && !(drawn.shapes || []).length && !(drawn.strokes || []).length && !(drawn.texts || []).length && !(sh.strokes || []).length;
      if (sh.quelle && !istQuellenhinweis(sh.quelle)) txt(sh.quelle, 8.5, 'italic', GREY);
      else if (leer && !sh.nord) txt('Freie Skizze, leeres Blatt.', 8.5, 'italic', GREY);
      if (sh.nord) txt('Norden ist oben.', 8.5, 'italic', GREY);
      if (!drawn.skipFaces) {
        let flaecheNr = 0;
        for (const cyc of findCycles(drawn)) {
          const ev = evaluateCycle(drawn, cyc.nodes);
          flaecheNr += 1;
          ev.steps.forEach((line, i) => {
            if (!line || line === 'Maße fehlen') return;
            if (i === 0) txt('Dachfläche ' + flaecheNr, 10);
            else txt(line, 10);
          });
        }
      }
      await fuegeAufmass3dEin(sh);
    }
  }

  async function fuegeAufmass3dEin(sh) {
    const daten = sh?.aufmass || sh?.doc?.aufmass;
    if (!daten?.form || !aufmassForm(daten.form)) return;
    const stand = ergaenzeAufmass(daten.form, daten.werte || {}, daten.manuell || []);
    const modell = baueModell(daten.form, stand.werte, stand.manuell, sh.doc || null);
    if (modell) modell.ausrichtung = daten.ausrichtung || '';
    if (!modell) return;
    progress('3D-Modell ' + (sh.title || aufmassForm(daten.form).name));
    newPage();
    h1('3D-Modell');
    const ansichten = modell.form === 'pultdach' ? PDF_ANSICHTEN.map((a) => ({ ...a, yaw: a.yaw + 1.7, pitch: 0.4 })) : PDF_ANSICHTEN;
    const bilder = ansichten.map((ansicht) => {
      const c = renderModell(modell, ansicht, { width: 1400, height: 1000 });
      return { titel: ansicht.titel, data: c.toDataURL('image/jpeg', 0.9), w: c.width, h: c.height };
    });
    const gap = 6;
    const colW = (CW - gap) / 2;
    const imgH = colW * bilder[0].h / bilder[0].w;
    need(imgH + 28);
    bilder.forEach((bild, i) => {
      const x = M + i * (colW + gap);
      doc.addImage(bild.data, 'JPEG', x, y, colW, imgH);
      doc.setDrawColor(200); doc.setLineWidth(0.2); doc.rect(x, y, colW, imgH);
    });
    y += imgH + 5;
    doc.setFont('helvetica', 'normal'); doc.setFontSize(8.5); doc.setTextColor(...GREY);
    bilder.forEach((bild, i) => {
      const x = M + i * (colW + gap);
      doc.text(bild.titel, x + colW / 2, y, { align: 'center' });
    });
    y += 8;
    const formName = aufmassForm(daten.form).name;
    const zeilen = [['Dachform', formName], ...kennzahlenText(stand.kennzahlen)];
    if (daten.ausrichtung) zeilen.push(['Dachausrichtung', ausrichtungText(daten.ausrichtung)]);
    zeilen.forEach(([label, wert]) => {
      need(7);
      doc.setFont('helvetica', 'bold'); doc.setFontSize(10); doc.setTextColor(...GREY); doc.text(label, M, y + 4);
      doc.setFont('helvetica', 'normal'); doc.setTextColor(20, 24, 29); doc.text(String(wert), M + 52, y + 4);
      y += 6.2;
    });
  }

  if (opts.includeSketches !== false && sketches.length) {
    const amById = new Map(aufmass.map(r => [r.id, r]));
    for (const sk of sketches) {
      progress(`Skizze ${sk.title || ''}`);
      newPage(); h1(`Skizze${sk.title ? ': ' + sk.title : ''}`);
      if (sk.sourceImage) {
        const img = await loadImg(sk.sourceImage);
        try {
          const c = renderSketch(img, sk, amById, 1600);
          const data = c.toDataURL('image/jpeg', 0.86);
          const maxH = 120;
          let w = CW, h = w * c.height / c.width; if (h > maxH) { h = maxH; w = h * c.width / c.height; }
          doc.addImage(data, 'JPEG', M + (CW - w) / 2, y, w, h); y += h + 4;
        } finally { URL.revokeObjectURL(img._url); }
      }
      txt(scaleWarning(sk), 8.5, 'italic', GREY);
      for (const face of sk.faces || []) {
        const calc = computeFace(sk, face, amById);
        const pos = aufmass.find(r => r.id === face.aufmassId)?.pos || '';
        const name = `${face.isDeduction ? 'Abzug' : 'Dachfläche'} ${face.label}`;
        formatCalcText({ pos, name, calc }).split('\n').forEach(line => txt(line, 10));
        y += 1.5;
      }
    }
  }

  /* Notizen: Gebäudedaten zuerst, danach die freien Notizen. Leere Gebäudedaten entfallen. */
  const loseNotizen = opts.includePhotos ? notes.filter((n) => !(n.photoId && photoNo.has(n.photoId))) : notes;
  const gebaeude = opts.includeNotes ? gebaeudeZeilen(project) : [];
  if (opts.includeNotes && (gebaeude.length || loseNotizen.length)) {
    newPage(); h1('Notizen');
    if (gebaeude.length) {
      txt('Gebäudedaten', 13, 'bold');
      gebaeude.forEach((z) => {
        const wert = z.einheit ? `${z.wert} ${z.einheit}` : z.wert;
        doc.setFont('helvetica', 'normal'); doc.setFontSize(10);
        const lines = doc.splitTextToSize(wert, CW - 58);
        const lh = 4.6;
        need(lh * lines.length + 2);
        doc.setFont('helvetica', 'bold'); doc.setTextColor(...GREY); doc.text(z.label, M, y + lh);
        doc.setFont('helvetica', 'normal'); doc.setTextColor(20, 24, 29); doc.text(lines, M + 58, y + lh);
        y += lh * lines.length + 1.4;
        doc.setDrawColor(225, 228, 232); doc.setLineWidth(0.15); doc.line(M, y, M + CW, y); y += 1.6;
      });
      y += 2;
    }
    [...loseNotizen].sort((a, b) => a.created - b.created).forEach(n => {
      need(14);
      const ref = !opts.includePhotos && n.photoId && photoNo.has(n.photoId) ? `  ·  zu Foto Nr. ${photoNo.get(n.photoId)}` : '';
      txt(noteStamp(n.created, n.updated) + ref, 9.5, 'bold', GREY); txt(n.text, 10.5); y += 2.5;
      doc.setDrawColor(225, 228, 232); doc.setLineWidth(0.2); doc.line(M, y - 2, M + CW, y - 2);
    });
  }

  /* Fotos: 2 pro Seite */
  if (opts.includePhotos && photos.length) {
    newPage(); h1('Fotodokumentation');
    const slotH = (PH - 18 - y) / 2 - 2;
    for (let i = 0; i < photos.length; i++) {
      const p = photos[i]; progress(`Foto ${i + 1}/${photos.length}`);
      const meta = [`Nr. ${i + 1}`, photoWhen(p), p.lat != null ? `GPS ${fmtCoord(p.lat, p.lon)}${p.acc != null ? ` (±${fmtNum(p.acc, 0)} m)` : ''}` : 'GPS: –', p.address].filter(Boolean).join('  ·  ');
      doc.setFontSize(9); const metaL = doc.splitTextToSize(meta, CW);
      const caption = ohneQuellenhinweis(p.caption);
      doc.setFontSize(10.5); const capL = caption ? doc.splitTextToSize(caption, CW) : [];
      const linked = opts.includeNotes ? notizAmFoto(notes, p.id) : [];
      const markers = [...markerListe(p, photos)].sort((a, b) => (a.n || 0) - (b.n || 0));
      doc.setFontSize(10);
      const noteLines = linked.flatMap((n) => doc.splitTextToSize(String(n.text || ''), CW - 4).map((l, idx) => (idx === 0 ? `Notiz: ${l}` : l)));
      const markLines = markers.flatMap((m) => doc.splitTextToSize(`${m.n}. ${m.note || ''}`.trim(), CW - 4));
      const planeLines = flaechenZeilen(p).flatMap((line) => doc.splitTextToSize(line, CW - 4));
      const extraH = (noteLines.length + markLines.length + planeLines.length + (markLines.length ? 1 : 0)) * 4.4;
      const textH = metaL.length * 3.9 + capL.length * 4.6 + extraH + 3;
      const block = Math.max(slotH, textH + 42);
      if (y > 40 && y + Math.min(block, PH - 40) > PH - 16) newPage();
      const room = PH - 16 - y;
      const j = await jpeg(opts.stamped ? (p.stamped || p.original) : p.original, 1600, 0.82, markupFuer(p, photos));
      const imgMaxH = Math.max(36, Math.min(slotH - 8, room - textH - 4));
      let w = CW, h = w * j.h / j.w; if (h > imgMaxH) { h = imgMaxH; w = h * j.w / j.h; }
      doc.addImage(j.data, 'JPEG', M + (CW - w) / 2, y, w, h); doc.setDrawColor(200); doc.setLineWidth(0.2); doc.rect(M + (CW - w) / 2, y, w, h);
      let ty = y + h + 4.5;
      if (capL.length) { doc.setFont('helvetica', 'bold'); doc.setFontSize(10.5); doc.setTextColor(20, 24, 29); capL.forEach(l => { doc.text(l, M, ty); ty += 4.6; }); }
      doc.setFont('helvetica', 'normal'); doc.setFontSize(9); doc.setTextColor(...GREY); metaL.forEach(l => { doc.text(l, M, ty); ty += 3.9; });
      if (markLines.length || noteLines.length) {
        doc.setTextColor(20, 24, 29); doc.setFontSize(10);
        if (markLines.length) {
          doc.setFont('helvetica', 'bold'); doc.text('Marker', M, ty); ty += 4.4;
          doc.setFont('helvetica', 'normal');
          markLines.forEach(l => { doc.text(l, M + 2, ty); ty += 4.4; });
        }
        noteLines.forEach(l => { doc.text(l, M, ty); ty += 4.4; });
      }
      const pinZeilen = fotoPinZeilen(p.id, sheets);
      if (pinZeilen.length) {
        doc.setTextColor(20, 24, 29); doc.setFont('helvetica', 'normal'); doc.setFontSize(10);
        pinZeilen.forEach((line) => { doc.text(line, M, ty); ty += 4.4; });
      }
      if (planeLines.length) {
        doc.setTextColor(20, 24, 29); doc.setFont('helvetica', 'normal'); doc.setFontSize(10);
        planeLines.forEach(l => { doc.text(l, M, ty); ty += 4.4; });
      }
      y = Math.max(y + slotH + 4, ty + 4);
    }
  }

  /* Aufmaß-Tabelle */
  if (opts.includeAufmass && aufmass.length) {
    newPage(); h1('Aufmaß');
    const C = [{ k: 'pos', t: 'Pos.', w: 16 }, { k: 'bez', t: 'Bezeichnung', w: 88 }, { k: 'menge', t: 'Menge', w: 28, r: true }, { k: 'einheit', t: 'Einheit', w: 16 }, { k: 'src', t: 'Quelle / Ansatz', w: CW - 148 }];
    const head = () => { doc.setFillColor(...HEAD); doc.rect(M, y, CW, 8, 'F'); doc.setTextColor(...HEAD_FG); doc.setFont('helvetica', 'bold'); doc.setFontSize(9.5); let x = M; C.forEach(c => { doc.text(c.t, c.r ? x + c.w - 2 : x + 2, y + 5.4, { align: c.r ? 'right' : 'left' }); x += c.w; }); y += 8; };
    head();
    aufmass.forEach((r, i) => {
      const srcBits = [];
      if (r.photoId && photoNo.has(r.photoId)) srcBits.push(`Foto ${photoNo.get(r.photoId)}`);
      if (r.ca) srcBits.push('ca.');
      if (r.calc?.faceLabel) srcBits.push(r.calc.faceLabel);
      if (!srcBits.length && r.expr && parseFloat(String(r.expr).replace(',', '.')) !== +r.menge) srcBits.push(r.expr);
      const vals = { pos: r.pos || String(i + 1), bez: r.bez || '', menge: isFinite(r.menge) && r.menge !== null && r.menge !== '' ? fmtNum(+r.menge, 2) : '', einheit: r.einheit || '', src: srcBits.join(' · ') };
      doc.setFont('helvetica', 'normal'); doc.setFontSize(9.5);
      const bl = doc.splitTextToSize(vals.bez, C[1].w - 4); const sl = doc.splitTextToSize(vals.src, C[4].w - 3); const rh = Math.max(bl.length, sl.length, 1) * 4.2 + 3;
      if (y + rh > PH - 18) { newPage(); head(); doc.setFont('helvetica', 'normal'); doc.setFontSize(9.5); }
      if (i % 2) { doc.setFillColor(243, 245, 247); doc.rect(M, y, CW, rh, 'F'); }
      doc.setTextColor(20, 24, 29); let x = M;
      C.forEach(c => { const v = c.k === 'bez' ? bl : c.k === 'src' ? sl : [vals[c.k]]; doc.text(v, c.r ? x + c.w - 2 : x + 2, y + 5, { align: c.r ? 'right' : 'left' }); x += c.w; });
      y += rh;
    });
    y += 2; txt('Positionen werden nicht pauschal addiert. Eine Gesamtfläche steht nur dort, wo sie ausdrücklich aus zusammengehörigen m²-Flächen gebildet wurde. Foto-Maße sind Schätzwerte.', 8.5, 'italic', GREY);
    const sums = partSummary(aufmass);
    if (sums.length) {
      y += 2; need(14);
      doc.setFillColor(...HEAD); doc.rect(M, y, CW, 8, 'F');
      doc.setTextColor(...HEAD_FG); doc.setFont('helvetica', 'bold'); doc.setFontSize(9.5);
      doc.text('Zusammenfassung nach Bauteil', M + 2, y + 5.4);
      y += 11;
      sums.forEach((s) => txt(s.text, 10.5));
    }
  }

  /* Aufmaß-Bilder */
  if (opts.includeMeasureImgs) {
    const withM = photos.filter(p => p.measure && p.measure.items && p.measure.items.length);
    for (const p of withM) {
      progress(`Aufmaßbild Foto ${photoNo.get(p.id)}`);
      newPage(); h1(`Aufmaß – Foto Nr. ${photoNo.get(p.id)}${p.caption ? ': ' + p.caption : ''}`.slice(0, 90));
      const img = await loadImg(p.original);
      let data, cw, ch;
      try { const c = renderAnnotated(img, p.measure, 1800); data = c.toDataURL('image/jpeg', 0.85); cw = c.width; ch = c.height; } finally { URL.revokeObjectURL(img._url); }
      const m = p.measure; const mp = realMapper(m);
      const lines = m.items.length + 2; const maxH = PH - 20 - y - lines * 5.2 - 6;
      let w = CW, h = w * ch / cw; if (h > maxH) { h = maxH; w = h * cw / ch; }
      doc.addImage(data, 'JPEG', M + (CW - w) / 2, y, w, h); y += h + 6;
      const cal = m.mode === 'persp' && m.persp ? `Kalibrierung: Perspektive (Referenzrechteck ${fmtNum(m.persp.w, 2)} × ${fmtNum(m.persp.h, 2)} m)` : m.mode === 'scale' && m.scale ? `Kalibrierung: Maßstab (Referenzstrecke ${fmtNum(m.scale.len, 2)} m)` : 'Nicht kalibriert';
      txt(cal + (m.pitch ? ` · Dachneigung ${fmtNum(m.pitch, 1)}°` : ''), 9, 'normal', GREY);
      m.items.forEach(it => { const v = measureValue(m, it, mp); txt(`${it.name}: ${fmtVal(v)}${it.usePitch && m.pitch ? ' (neigungskorrigiert)' : ''}${v && v.perim ? ` · Umfang ${fmtNum(v.perim, 2)} m` : ''}`, 10); });
    }
  }

  const mengen = mengenListe({ sheets, sketches, fotos: photos });
  if (!mengen.leer) {
    newPage(); h1('Mengen- & Stückliste');
    mengen.zeilen.forEach((z) => {
      const menge = z.einheit === 'Stück' ? String(z.menge) : deZahl(z.menge);
      txt(`${z.kategorie}: ${z.name}  ${menge} ${z.einheit}`, 11);
    });
  }
  if (project.unterschrift?.aktiv) {
    need(48);
    y += 4;
    txt('Unterschrift', 12, 'bold');
    const bild = project.unterschrift.bild;
    if (bild) {
      try { doc.addImage(bild, 'PNG', M, y, 70, 22); } catch { /* Linie bleibt */ }
    }
    y += 24;
    doc.setDrawColor(31, 41, 51); doc.setLineWidth(0.3); doc.line(M, y, M + 70, y); y += 6;
    const wer = [project.unterschrift.name, project.unterschrift.rolle].filter(Boolean).join(' · ');
    if (wer) txt(wer, 10);
    txt(berlinDatum(), 10, 'normal', GREY);
  }

  /* Fußzeilen */
  const n = doc.getNumberOfPages();
  for (let i = 1; i <= n; i++) {
    doc.setPage(i); doc.setFont('helvetica', 'normal'); doc.setFontSize(8); doc.setTextColor(...GREY);
    doc.setDrawColor(210); doc.setLineWidth(0.2); doc.line(M, PH - 11, PW - M, PH - 11);
    doc.text(`${project.name}${project.bvnr ? ' · BV ' + project.bvnr : ''}${settings.firma ? ' · ' + settings.firma : ''}`.slice(0, 110), M, PH - 7);
    doc.text(`Seite ${i} von ${n}`, PW - M, PH - 7, { align: 'right' });
  }
  return doc.output('blob');
}

function fotoPinZeilen(photoId, sheets) {
  const zeilen = [];
  for (const sh of sheets || []) {
    for (const s of sh.doc?.shapes || []) {
      if (s.kind === 'fotopin' && s.photoId === photoId) zeilen.push(`Pin ${s.nr || ''} auf Skizze ${sh.title || 'Skizze'}`.replace(/\s+/g, ' ').trim());
    }
  }
  return zeilen;
}
