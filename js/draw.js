// Ein Editor für Foto, leeres Blatt und vorhandene Flächenskizzen.
import * as db from './db.js';
import { parseNum, canvasToBlob, uid, modal } from './util.js';
import { istQuellenhinweis } from './kataster.js';
import { emptyMeasure } from './geom.js';
import { dachform, dachformAnpassen, kantenBeschriftung } from './dachformen.js';
import {
  emptyDoc, addLine, addStroke, addText, editText, moveText, deleteText, setMeasure, setEdgeStyle, toggleRight, setParallel,
  snapTarget, importLegacyStrokes, importLegacySketch, legacyStrokes,
  nodeById, edgeById, fmtNum, evaluateFaces, faceEvalAt, angleSnap, rightAtJoin, moveNode, moveEdge, setFaceOffset, suggestMeters, splitEdgeAtMany, parseSplitInput,
  constrainEndpoint, placeEndpoint, deleteEdge, deleteConnected, connectedEdgeIds, splitEdgeAt, moveSplitPoint, isSplitNode, setEdgeName, edgeTitle, namedMeasure, addShape, patchShape, deleteShape, deleteStroke, symbolBox, fitSymbols, arrowSpan, uprightAngle, snapAngle, arrowLabelPlace, snapSymbolPoint, layoutMeasureLabels, loeseBeschriftung, outwardNormals, pointInFace, findCycles, setCycleFixed, cycleIsFixed, cycleAt, nodeFixed,
  addDim, patchDim, deleteDim, setScaleFromDim, addMarker, patchMarker, deleteMarker,
} from './plan.js';

export function zeichnungBeschriftung(caption) {
  const text = String(caption || '').trim();
  if (!text || text === 'Zeichnung' || text.startsWith('Zeichnung:')) return text || 'Zeichnung';
  return `Zeichnung: ${text}`;
}
export function speicherArt(hatBestehendeKopie) {
  return hatBestehendeKopie ? 'fragen' : 'anlegen';
}

export const LABEL_TEMPLATES = ['Wandanschluss', 'Attika', 'Dachrinne'];
export const FAVORITES_KEY = 'baudoku-label-favorites';
export function normalizeLabel(name) {
  return String(name || '').replace(/\s+/g, ' ').trim();
}
export function readFavorites(store) {
  try {
    const raw = JSON.parse(store.getItem(FAVORITES_KEY) || '[]');
    if (!Array.isArray(raw)) return [];
    const seen = new Set(LABEL_TEMPLATES.map((n) => n.toLowerCase()));
    const out = [];
    for (const item of raw) {
      const text = normalizeLabel(item);
      const key = text.toLowerCase();
      if (!text || seen.has(key)) continue;
      seen.add(key);
      out.push(text);
    }
    return out;
  } catch { return []; }
}
export function addFavorite(store, name) {
  const text = normalizeLabel(name);
  if (!text || LABEL_TEMPLATES.some((n) => n.toLowerCase() === text.toLowerCase())) return readFavorites(store);
  const next = [text, ...readFavorites(store).filter((x) => x.toLowerCase() !== text.toLowerCase())];
  store.setItem(FAVORITES_KEY, JSON.stringify(next));
  return next;
}
export function removeFavorite(store, name) {
  const key = normalizeLabel(name).toLowerCase();
  const next = readFavorites(store).filter((x) => x.toLowerCase() !== key);
  store.setItem(FAVORITES_KEY, JSON.stringify(next));
  return next;
}
const INK = '#e8590c';
const MEASURE = '#1c7ed6';
export function startInk(doc, stored) {
  const pen = { width: doc?.pen?.width || stored?.width || 0.012, color: '#111111' };
  if (doc?.pen?.color) pen.color = doc.pen.color;
  return pen;
}
export const LINE_COLORS = [
  { name: 'Hellblau', hex: '#4dabf7' },
  { name: 'Dunkelblau', hex: '#1864ab' },
  { name: 'Hellgrün', hex: '#8ce99a' },
  { name: 'Dunkelgrün', hex: '#2b8a3e' },
  { name: 'Gelb', hex: '#ffd43b' },
  { name: 'Lila', hex: '#7950f2' },
  { name: 'Rot', hex: '#e03131' },
  { name: 'Orange', hex: '#F57C00' },
  { name: 'Schwarz', hex: '#111111' },
  { name: 'Weiß', hex: '#ffffff' },
];
const ICON_KINDS = new Set(['damage', 'leak', 'water', 'gutter', 'penetration', 'mark']);
export const LABELED_SYMBOLS = {
  gully: { label: 'Ablauf', shape: 'circle', color: '#4dabf7', fill: '#a5d8ff', mark: 'x', fest: true },
  regenfallrohr: { label: 'Regenfallrohr', shape: 'circle', color: '#1864ab', fill: '#1864ab', fest: true },
  luefter: { label: 'Lüfter', shape: 'circle', color: '#e03131', mark: 'slash' },
  sekurant: { label: 'Sekuranten', shape: 'circle', color: '#2b8a3e', fill: '#2b8a3e', fest: true },
  kamin: { label: 'Kamin', shape: 'rect', mark: 'K' },
  lichtkuppel: { label: 'Lichtkuppel', shape: 'rect', mark: 'LK' },
  rwa: { label: 'RWA Lichtkuppel', shape: 'rect', mark: 'RWA' },
  dachausstieg: { label: 'Dachausstieg', shape: 'rect', mark: 'DA' },
  velux: { label: 'VELUX Fenster', shape: 'rect', mark: 'V' },
  gaube: { label: 'Gaube', shape: 'rect', mark: 'G' },
  fenster: { label: 'Fenster', shape: 'rect' },
};
export const SYMBOL_MIN = 0.035;
export const SYMBOL_MIN_TINY = 0.018;
export const SYMBOL_LEGACY = 0.075;
const TINY_SYMBOLS = new Set(['gully', 'regenfallrohr', 'luefter', 'sekurant']);
export function symbolSizeMin(kind) {
  return TINY_SYMBOLS.has(kind) ? SYMBOL_MIN_TINY : SYMBOL_MIN;
}
export function clampSymbolSize(d, kind) {
  const n = +d;
  if (!isFinite(n)) return SYMBOL_LEGACY;
  return Math.round(Math.min(0.22, Math.max(symbolSizeMin(kind), n)) * 1000) / 1000;
}
export function labeledMarkFont(side, mark) {
  const text = String(mark || '');
  const ratio = text.length > 2 ? 0.38 : text.length > 1 ? 0.46 : 0.62;
  return Math.max(1, side * ratio);
}
const LABELED_KINDS = new Set(Object.keys(LABELED_SYMBOLS));
function isStamp(kind) { return ICON_KINDS.has(kind) || LABELED_KINDS.has(kind); }
const FORM_TOOLS = [
  ['rect', 'Quadrat', 'draw-rect'],
  ['circle', 'Kreis', 'draw-circle'],
  ['arrow', 'Pfeil', 'draw-arrow'],
  ['marker', 'Marker', 'draw-marker'],
];
const STAMP_BUTTONS = [
  ['mark', 'Punkt'], ['leak', 'Undicht'], ['penetration', 'Durchdringung'],
  ['gully', 'Ablauf'], ['regenfallrohr', 'Regenfallrohr'], ['luefter', 'Lüfter'], ['sekurant', 'Sekuranten'],
  ['kamin', 'Kamin'], ['lichtkuppel', 'Lichtkuppel'], ['rwa', 'RWA Lichtkuppel'], ['dachausstieg', 'Dachausstieg'], ['velux', 'VELUX Fenster'], ['gaube', 'Gaube'], ['fenster', 'Fenster'],
];
const SYMBOL_BUTTONS = [...FORM_TOOLS.map(([k, name]) => [k, name]), ...STAMP_BUTTONS];
const LEGEND_NAMES = {
  arrow: 'Pfeil', mark: 'Punkt', damage: 'Schaden', leak: 'Undicht', water: 'Wasserlauf', gutter: 'Dachrinne', penetration: 'Durchdringung',
  gully: 'Ablauf', regenfallrohr: 'Regenfallrohr', luefter: 'Lüfter', sekurant: 'Sekuranten', kamin: 'Kamin', lichtkuppel: 'Lichtkuppel', rwa: 'RWA Lichtkuppel', dachausstieg: 'Dachausstieg', velux: 'VELUX Fenster', gaube: 'Gaube', fenster: 'Fenster',
};
const LEGEND_ORDER = Object.keys(LEGEND_NAMES);
function edgeLook(e) {
  return { color: e.color || (e.free ? '#7048e8' : '#1f2933'), dash: e.dash != null ? !!e.dash : !!e.free };
}
function quietMeasure(e) {
  if (!e?.quiet || !e.measure || e.measure.source === 'derived' || !isFinite(+e.measure.value) || +e.measure.value < 2) return '';
  return `${fmtNum(e.measure.value)} ${e.measure.unit || 'm'}`;
}
function yellow(c) { return String(c || '').toLowerCase() === '#ffd43b'; }
function paintArrow(ctx, x1, y1, x2, y2, { color = '#111111', dash = false, lw = 4, z = 1, text = '', side = 1 } = {}) {
  const dx = x2 - x1, dy = y2 - y1;
  const len = Math.hypot(dx, dy) || 1;
  const ux = dx / len, uy = dy / len;
  const head = Math.max(14 * z, Math.min(len * 0.42, 36 * z));
  const wing = head * 0.58;
  const bx = x2 - ux * head, by = y2 - uy * head;
  ctx.save();
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  ctx.setLineDash(dash ? [8 * z, 6 * z] : []);
  ctx.beginPath();
  ctx.moveTo(x1, y1);
  ctx.lineTo(bx, by);
  if (yellow(color)) { ctx.strokeStyle = '#1f2933'; ctx.lineWidth = lw + 3 * z; ctx.stroke(); }
  ctx.strokeStyle = color || '#111111';
  ctx.lineWidth = lw;
  ctx.stroke();
  ctx.setLineDash([]);
  ctx.beginPath();
  ctx.moveTo(x2, y2);
  ctx.lineTo(bx + -uy * wing, by + ux * wing);
  ctx.lineTo(bx - -uy * wing, by - ux * wing);
  ctx.closePath();
  if (yellow(color)) { ctx.lineWidth = 3 * z; ctx.strokeStyle = '#1f2933'; ctx.stroke(); }
  ctx.fillStyle = color || '#111111';
  ctx.fill();
  if (text) {
    const font = Math.max(14, 16 * z);
    const place = arrowLabelPlace(x1, y1, x2, y2, side, font, 4 * z);
    ctx.translate(place.x, place.y);
    ctx.rotate(place.ang);
    ctx.font = `700 ${font}px sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const tw = ctx.measureText(text).width + 12 * z;
    const th = font + 6 * z;
    ctx.fillStyle = 'rgba(255,255,255,.94)';
    ctx.fillRect(-tw / 2, -th / 2, tw, th);
    ctx.fillStyle = '#111';
    ctx.fillText(text, 0, 0);
  }
  ctx.restore();
}

export function drawStrokes(ctx, strokes, w, h) {
  ctx.lineJoin = 'round'; ctx.lineCap = 'round';
  for (const s of strokes || []) {
    const pts = s.points || [];
    if (!pts.length) continue;
    const lw = Math.max(4, (s.width || 0.012) * Math.max(w, h));
    ctx.beginPath();
    pts.forEach((p, i) => { const x = p[0] * w, y = p[1] * h; i ? ctx.lineTo(x, y) : ctx.moveTo(x, y); });
    if (pts.length === 1) ctx.lineTo(pts[0][0] * w + 1, pts[0][1] * h + 1);
    ctx.strokeStyle = 'rgba(0,0,0,.55)'; ctx.lineWidth = lw + 3; ctx.stroke();
    ctx.strokeStyle = s.color || INK; ctx.lineWidth = lw; ctx.stroke();
  }
}
export function blankCanvas(w = 1000, h = 1400) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const g = c.getContext('2d');
  g.fillStyle = '#fff'; g.fillRect(0, 0, w, h);
  return c;
}
export function renderMarkup(img, markup, { hidePhoto = false, max = 1600 } = {}) {
  return renderDoc(img, markup?.doc || importLegacyStrokes(markup?.strokes || []), { hidePhoto, max });
}
export function renderDoc(img, doc, { hidePhoto = false, max = 1600 } = {}) {
  const iw = img.naturalWidth || img.width, ih = img.naturalHeight || img.height;
  const k = Math.min(1, max / Math.max(iw, ih));
  const c = document.createElement('canvas');
  c.width = Math.max(2, Math.round(iw * k));
  c.height = Math.max(2, Math.round(ih * k));
  const ctx = c.getContext('2d');
  if (hidePhoto || !img) { ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height); }
  else ctx.drawImage(img, 0, 0, c.width, c.height);
  paintDoc(ctx, fitSymbols(doc || emptyDoc(), iw, ih), c.width, c.height, null);
  return c;
}
function readable(ang) {
  return ang > Math.PI / 2 || ang < -Math.PI / 2 ? ang + Math.PI : ang;
}
function paintText(ctx, x, y, text, ang, size) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(uprightAngle(ang || 0));
  ctx.font = `700 ${size}px sans-serif`;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
  const tw = ctx.measureText(text || '').width + 12;
  ctx.fillStyle = 'rgba(255,255,255,.94)';
  ctx.fillRect(-6, -size, tw, size + 8);
  ctx.fillStyle = '#111';
  ctx.fillText(text || '', 0, 0);
  ctx.restore();
}
function dimCaption(d) {
  if (d.value == null || !isFinite(+d.value)) return '';
  const text = `${fmtNum(d.value)} ${d.unit || 'm'}`;
  return d.approx ? `ca. ${text}` : text;
}
function paintDimLine(ctx, x1, y1, x2, y2, label, selected, z = 1) {
  const dx = x2 - x1, dy = y2 - y1;
  const len = Math.hypot(dx, dy) || 1;
  const ux = dx / len, uy = dy / len;
  const head = Math.max(8, 11 * z);
  const wing = head * 0.42;
  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.strokeStyle = selected ? '#0b7285' : MEASURE;
  ctx.lineWidth = Math.max(1.6, (selected ? 2.6 : 1.7) * z);
  ctx.beginPath();
  ctx.moveTo(x1, y1);
  ctx.lineTo(x2, y2);
  ctx.moveTo(x1, y1);
  ctx.lineTo(x1 + ux * head - uy * wing, y1 + uy * head + ux * wing);
  ctx.moveTo(x1, y1);
  ctx.lineTo(x1 + ux * head + uy * wing, y1 + uy * head - ux * wing);
  ctx.moveTo(x2, y2);
  ctx.lineTo(x2 - ux * head - uy * wing, y2 - uy * head + ux * wing);
  ctx.moveTo(x2, y2);
  ctx.lineTo(x2 - ux * head + uy * wing, y2 - uy * head - ux * wing);
  ctx.stroke();
  if (label) {
    const ang = readable(Math.atan2(dy, dx));
    ctx.translate((x1 + x2) / 2, (y1 + y2) / 2);
    ctx.rotate(ang);
    ctx.font = `700 ${Math.max(13, 14 * z)}px sans-serif`;
    ctx.textAlign = 'center';
    ctx.lineWidth = 4 * z;
    ctx.strokeStyle = '#fff';
    ctx.strokeText(label, 0, -7 * z);
    ctx.fillStyle = MEASURE;
    ctx.fillText(label, 0, -7 * z);
  }
  ctx.restore();
}
function paintMarkerDot(ctx, x, y, n, selected, z = 1) {
  const r = Math.max(13, 15 * z);
  ctx.save();
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.fillStyle = selected ? '#0b7285' : '#e03131';
  ctx.fill();
  ctx.lineWidth = 2 * z;
  ctx.strokeStyle = '#fff';
  ctx.stroke();
  ctx.fillStyle = '#fff';
  ctx.font = `700 ${Math.max(12, 13 * z)}px sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(String(n), x, y + 0.5);
  ctx.restore();
}
function paintFotoPin(ctx, x, y, n, selected, z = 1) {
  const r = Math.max(14, 16 * z);
  ctx.save();
  ctx.beginPath();
  ctx.arc(x, y - r * 0.15, r, Math.PI * 0.85, Math.PI * 0.15, true);
  ctx.lineTo(x, y + r * 1.15);
  ctx.closePath();
  ctx.fillStyle = selected ? '#0b7285' : '#e8590c';
  ctx.fill();
  ctx.lineWidth = 2 * z;
  ctx.strokeStyle = '#fff';
  ctx.stroke();
  ctx.fillStyle = '#fff';
  ctx.font = `700 ${Math.max(12, 13 * z)}px sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(String(n || ''), x, y - r * 0.2);
  ctx.restore();
}
function paintIcon(ctx, kind, x, y, r, color, selected, z = 1) {
  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  if (selected) {
    ctx.beginPath();
    ctx.arc(x, y, r + 5 * z, 0, Math.PI * 2);
    ctx.strokeStyle = '#0b7285';
    ctx.lineWidth = 2 * z;
    ctx.stroke();
  }
  ctx.strokeStyle = color || '#111111';
  ctx.fillStyle = color || '#111111';
  ctx.lineWidth = Math.max(1.15, 1.35 * z);
  if (kind === 'mark') {
    ctx.beginPath(); ctx.arc(x, y, r * 0.72, 0, Math.PI * 2); ctx.stroke();
    ctx.beginPath(); ctx.arc(x, y, Math.max(1.5, 2 * z), 0, Math.PI * 2); ctx.fill();
  } else if (kind === 'damage') {
    ctx.beginPath();
    ctx.moveTo(x - r, y - r * 0.15);
    ctx.lineTo(x - r * 0.25, y + r * 0.2);
    ctx.lineTo(x + r * 0.15, y - r * 0.35);
    ctx.lineTo(x + r, y + r * 0.2);
    ctx.stroke();
  } else if (kind === 'leak') {
    ctx.beginPath();
    ctx.moveTo(x, y - r);
    ctx.bezierCurveTo(x + r * 0.85, y - r * 0.05, x + r * 0.6, y + r * 0.75, x, y + r * 0.75);
    ctx.bezierCurveTo(x - r * 0.6, y + r * 0.75, x - r * 0.85, y - r * 0.05, x, y - r);
    ctx.stroke();
  } else if (kind === 'water') {
    ctx.beginPath();
    ctx.moveTo(x - r, y);
    ctx.quadraticCurveTo(x - r * 0.45, y - r * 0.45, x, y);
    ctx.quadraticCurveTo(x + r * 0.45, y + r * 0.45, x + r * 0.72, y);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(x + r * 0.72, y);
    ctx.lineTo(x + r * 0.38, y - r * 0.28);
    ctx.moveTo(x + r * 0.72, y);
    ctx.lineTo(x + r * 0.38, y + r * 0.28);
    ctx.stroke();
  } else if (kind === 'gutter') {
    ctx.beginPath();
    ctx.moveTo(x - r, y - r * 0.45);
    ctx.lineTo(x - r, y + r * 0.2);
    ctx.quadraticCurveTo(x, y + r * 0.95, x + r, y + r * 0.2);
    ctx.lineTo(x + r, y - r * 0.45);
    ctx.stroke();
  } else if (kind === 'penetration') {
    ctx.beginPath(); ctx.arc(x, y, r * 0.68, 0, Math.PI * 2); ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(x - r * 0.38, y); ctx.lineTo(x + r * 0.38, y);
    ctx.moveTo(x, y - r * 0.38); ctx.lineTo(x, y + r * 0.38);
    ctx.stroke();
  }
  ctx.restore();
}
function paintLabeled(ctx, s, x, y, r, selected, z = 1) {
  const spec = LABELED_SYMBOLS[s.kind];
  if (!spec) return;
  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  if (selected) {
    ctx.beginPath();
    ctx.arc(x, y, r + 7 * z, 0, Math.PI * 2);
    ctx.strokeStyle = '#0b7285';
    ctx.lineWidth = 2 * z;
    ctx.stroke();
  }
  const color = spec.fest ? (spec.color || '#111111') : (s.color || spec.color || '#111111');
  ctx.strokeStyle = color;
  ctx.fillStyle = spec.fill || color;
  const cr = r * 0.72;
  const preferred = Math.max(1.25, Math.min(2.1 * z, cr * 0.28));
  ctx.lineWidth = Math.min(preferred, Math.max(1, cr * 0.42));
  if (spec.shape === 'circle') {
    ctx.beginPath();
    ctx.arc(x, y, cr, 0, Math.PI * 2);
    if (spec.fill) ctx.fill();
    ctx.stroke();
    if (spec.mark === 'slash') {
      const ext = cr * 1.18;
      const u = ext / Math.SQRT2;
      ctx.beginPath();
      ctx.moveTo(x - u, y + u);
      ctx.lineTo(x + u, y - u);
      ctx.stroke();
    }
    if (spec.mark === 'x') {
      const u = cr * 0.48;
      ctx.strokeStyle = '#111111';
      ctx.lineWidth = Math.max(1.4, cr * 0.22);
      ctx.beginPath();
      ctx.moveTo(x - u, y - u);
      ctx.lineTo(x + u, y + u);
      ctx.moveTo(x + u, y - u);
      ctx.lineTo(x - u, y + u);
      ctx.stroke();
    }
  } else {
    const side = r * 1.25;
    ctx.strokeRect(x - side / 2, y - side / 2, side, side);
    if (spec.mark && spec.mark !== 'slash') {
      let font = labeledMarkFont(side, spec.mark);
      ctx.font = `700 ${font}px sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      const tw = ctx.measureText(spec.mark).width;
      if (tw > side * 0.86) {
        font *= (side * 0.86) / tw;
        ctx.font = `700 ${font}px sans-serif`;
      }
      ctx.fillText(spec.mark, x, y + font * 0.04);
    }
  }
  ctx.restore();
}
function legendItems(doc) {
  const shapes = (doc?.shapes || []).filter((s) => !s.north);
  return LEGEND_ORDER.filter((kind) => shapes.some((s) => s.kind === kind)).map((kind) => {
    const own = shapes.filter((s) => s.kind === kind);
    const spec = LABELED_SYMBOLS[kind];
    const colors = [...new Set(own.map((s) => String((spec?.fest ? spec.color : s.color) || spec?.color || '#111111').toLowerCase()))];
    return { kind, name: LEGEND_NAMES[kind], color: colors.length === 1 ? colors[0] : (spec?.color || '#111111') };
  });
}
function paintLegendIcon(ctx, kind, x, y, r, color, z) {
  if (kind === 'arrow') {
    paintArrow(ctx, x - r * 0.8, y, x + r * 0.85, y, { color, lw: Math.max(1.6, 1.8 * z), z: Math.max(0.7, z * 0.85), text: '' });
    return;
  }
  if (LABELED_SYMBOLS[kind]) paintLabeled(ctx, { kind, color }, x, y, r, false, z);
  else paintIcon(ctx, kind, x, y, r, color, false, z);
}
function paintLegend(ctx, doc, x, y, w, h, z = 1) {
  const items = legendItems(doc);
  if (!items.length || w < 40 || h < 40) return;
  const font = Math.max(13, 15 * z);
  const icon = Math.max(16, 18 * z);
  const pad = Math.max(8, 10 * z);
  const gap = Math.max(12, 16 * z);
  ctx.save();
  ctx.font = `700 ${font}px sans-serif`;
  const widths = items.map((item) => icon + 8 * z + ctx.measureText(item.name).width);
  const rows = [];
  let row = [];
  let used = pad;
  widths.forEach((width, i) => {
    if (row.length && used + width + pad > w) { rows.push(row); row = []; used = pad; }
    row.push(i);
    used += width + gap;
  });
  if (row.length) rows.push(row);
  const rowH = Math.max(icon + 8 * z, font + 10 * z);
  const band = rows.length * rowH + pad;
  const top = y + h - band;
  ctx.fillStyle = 'rgba(255,255,255,.96)';
  ctx.fillRect(x, top, w, band);
  ctx.strokeStyle = '#d0d7de';
  ctx.lineWidth = Math.max(1, z);
  ctx.beginPath();
  ctx.moveTo(x, top);
  ctx.lineTo(x + w, top);
  ctx.stroke();
  rows.forEach((indexes, r) => {
    let cx = x + pad;
    const cy = top + r * rowH + rowH / 2;
    for (const i of indexes) {
      const item = items[i];
      paintLegendIcon(ctx, item.kind, cx + icon / 2, cy, icon * 0.72, item.color, z);
      ctx.font = `700 ${font}px sans-serif`;
      ctx.fillStyle = '#1f2933';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillText(item.name, cx + icon + 8 * z, cy);
      cx += widths[i] + gap;
    }
  });
  ctx.restore();
}
function edgeLabelText(e, ann) {
  const title = e.quiet ? '' : edgeTitle(e);
  const named = e.quiet ? '' : namedMeasure(e);
  let measure = '';
  let color = MEASURE;
  if (e.quiet) measure = quietMeasure(e);
  else if (named || (e.measure && e.measure.source !== 'derived')) measure = named || `${fmtNum(e.measure.value)} ${e.measure.unit || 'm'}`;
  else {
    const note = (ann || []).find((n) => n.id === e.id);
    if (note?.derived) { measure = '(' + note.text + ')'; color = '#868e96'; }
  }
  const text = [title, measure].filter(Boolean).join(' ');
  return text ? { text, color } : null;
}
const lageCache = new WeakMap();
function vorlageLage(ctx, doc, X, Y, fontPx, faceFont, z) {
  if (!(doc.regeln || []).length) return null;
  const key = [fontPx, faceFont, z, X(0), Y(0), X(1), Y(1)].map((n) => Math.round(n * 10) / 10).join(':');
  const prev = lageCache.get(doc);
  if (prev && prev.key === key) return prev;
  ctx.save();
  ctx.font = `700 ${fontPx}px sans-serif`;
  const gebaut = kantenBeschriftung(doc, X, Y, (text, groesse) => {
    ctx.font = `700 ${groesse}px sans-serif`;
    return ctx.measureText(text).width;
  }, fontPx, faceFont, z);
  ctx.restore();
  const gelost = loeseBeschriftung(layoutMeasureLabels(gebaut.items), gebaut.flaechen, gebaut.linien);
  const out = { key, ...gelost };
  lageCache.set(doc, out);
  return out;
}
function paintMeasureLabels(ctx, doc, X, Y, ann, fontPx, faceFont = fontPx, z = 1) {
  const vorlage = vorlageLage(ctx, doc, X, Y, fontPx, faceFont, z);
  if (vorlage) {
    for (const lab of vorlage.labels) {
      if (!lab.text) continue;
      ctx.save();
      ctx.translate(lab.x, lab.y);
      ctx.rotate(lab.ang);
      ctx.font = `700 ${lab.font}px sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.lineWidth = Math.max(3, fontPx / 4);
      ctx.strokeStyle = '#fff';
      ctx.strokeText(lab.text, 0, 0);
      ctx.fillStyle = lab.color || MEASURE;
      ctx.fillText(lab.text, 0, 0);
      ctx.restore();
    }
    return;
  }
  const items = [];
  const normals = outwardNormals(doc);
  ctx.save();
  ctx.font = `700 ${fontPx}px sans-serif`;
  for (const e of doc.edges || []) {
    const a = nodeById(doc, e.a), b = nodeById(doc, e.b);
    if (!a || !b) continue;
    const lab = edgeLabelText(e, ann);
    if (!lab) continue;
    const x1 = X(a.x), y1 = Y(a.y), x2 = X(b.x), y2 = Y(b.y);
    const len = Math.hypot(x2 - x1, y2 - y1) || 1;
    let text = lab.text;
    let font = fontPx;
    ctx.font = `700 ${font}px sans-serif`;
    if (e.dachform && ctx.measureText(text).width > len * 0.92) {
      while (font > 11 && ctx.measureText(text).width > len * 0.92) {
        font -= 1;
        ctx.font = `700 ${font}px sans-serif`;
      }
      if (ctx.measureText(text).width > len * 0.92 && e.measure && isFinite(+e.measure.value)) {
        text = `${fmtNum(e.measure.value)} ${e.measure.unit || 'm'}`;
        font = fontPx;
        ctx.font = `700 ${font}px sans-serif`;
      }
    }
    const n = normals.get(e.id);
    const outX = n && !n.conflict ? X(a.x + n.x) - X(a.x) : undefined;
    const outY = n && !n.conflict ? Y(a.y + n.y) - Y(a.y) : undefined;
    items.push({
      id: e.id, x1, y1, x2, y2,
      text, textWidth: ctx.measureText(text).width, font, color: lab.color, outX, outY,
    });
  }
  ctx.restore();
  for (const lab of layoutMeasureLabels(items)) {
    if (lab.leader) {
      const dx = lab.x - lab.leader.x, dy = lab.y - lab.leader.y;
      const len = Math.hypot(dx, dy) || 1;
      const halt = Math.max(lab.font || fontPx, 12);
      if (len > halt + 4) {
        ctx.beginPath();
        ctx.moveTo(lab.leader.x, lab.leader.y);
        ctx.lineTo(lab.x - (dx / len) * halt, lab.y - (dy / len) * halt);
        ctx.strokeStyle = '#8d9aa6';
        ctx.lineWidth = Math.max(1, fontPx / 14);
        ctx.stroke();
      }
    }
    ctx.save();
    ctx.translate(lab.x, lab.y);
    ctx.rotate(lab.ang);
    ctx.font = `700 ${lab.font}px sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    if (doc.skipFaces) {
      const bw = (lab.textWidth || 40) + 14;
      const bh = (lab.font || fontPx) + 10;
      ctx.fillStyle = 'rgba(255,255,255,.96)';
      ctx.fillRect(-bw / 2, -bh / 2, bw, bh);
    }
    ctx.lineWidth = Math.max(doc.skipFaces ? 5 : 3, fontPx / 3);
    ctx.strokeStyle = '#fff';
    ctx.strokeText(lab.text, 0, 0);
    ctx.fillStyle = lab.color || MEASURE;
    ctx.fillText(lab.text, 0, 0);
    ctx.restore();
  }
}
function paintSizeGrip(ctx, x, y, r, z = 1) {
  const gr = Math.max(12, 13 * z);
  ctx.save();
  ctx.beginPath();
  ctx.arc(x + r * 0.95, y + r * 0.95, gr, 0, Math.PI * 2);
  ctx.fillStyle = '#fff';
  ctx.fill();
  ctx.lineWidth = 3 * z;
  ctx.strokeStyle = '#0b7285';
  ctx.stroke();
  ctx.restore();
}
export function paintAttribution(ctx, text, right, bottom, size, maxWidth) {
  if (!text) return;
  let font = Math.max(10, Math.round(size || 12));
  ctx.save();
  ctx.textAlign = 'right';
  ctx.textBaseline = 'bottom';
  ctx.lineJoin = 'round';
  const limit = Math.max(80, maxWidth || right - 12);
  while (font > 9) {
    ctx.font = `${font}px sans-serif`;
    if (ctx.measureText(text).width <= limit) break;
    font -= 1;
  }
  ctx.lineWidth = Math.max(2, font / 5);
  ctx.strokeStyle = 'rgba(255,255,255,.92)';
  ctx.fillStyle = '#4b5563';
  ctx.strokeText(text, right, bottom);
  ctx.fillText(text, right, bottom);
  ctx.restore();
}
export function paintDoc(ctx, doc, w, h, selected) {
  ctx.lineJoin = 'round'; ctx.lineCap = 'round';
  drawStrokes(ctx, (doc.strokes || []).map((s) => ({ points: s.points, width: s.width || 0.012, color: s.color })), w, h);
  for (const e of doc.edges || []) {
    const a = nodeById(doc, e.a), b = nodeById(doc, e.b);
    if (!a || !b) continue;
    ctx.beginPath(); ctx.moveTo(a.x * w, a.y * h); ctx.lineTo(b.x * w, b.y * h);
    const look = edgeLook(e);
    const lw = selected === e.id ? Math.max(7, w / 80) : Math.max(4, w / 140);
    ctx.setLineDash(look.dash ? [10, 7] : []);
    if (yellow(look.color)) { ctx.strokeStyle = '#1f2933'; ctx.lineWidth = lw + 3; ctx.stroke(); }
    ctx.strokeStyle = look.color;
    ctx.lineWidth = lw;
    ctx.stroke();
    ctx.setLineDash([]);
  }
  paintMeasureLabels(ctx, doc, (nx) => nx * w, (ny) => ny * h, [], Math.max(13, w / 46), Math.max(15, w / 38), 1);
  for (const n of doc.nodes || []) {
    const right = (doc.rights || []).some((r) => r.node === n.id);
    ctx.beginPath(); ctx.arc(n.x * w, n.y * h, right ? 7 : 4, 0, 7);
    ctx.fillStyle = right ? '#2b8a3e' : '#fff'; ctx.fill();
    ctx.strokeStyle = '#1f2933'; ctx.lineWidth = 2; ctx.stroke();
    if (right) {
      ctx.fillStyle = '#2b8a3e'; ctx.font = `700 ${Math.max(12, w / 50)}px sans-serif`;
      ctx.fillText('∟', n.x * w + 8, n.y * h - 8);
    }
  }
  for (const t of doc.texts || []) if (!istQuellenhinweis(t.text)) paintText(ctx, t.x * w, t.y * h, t.text, t.ang || 0, Math.max(16, w / 36));
  const zDoc = Math.max(1, w / 700);
  for (const d of doc.dims || []) paintDimLine(ctx, d.x1 * w, d.y1 * h, d.x2 * w, d.y2 * h, dimCaption(d), selected === d.id, zDoc);
  for (const m of doc.markers || []) paintMarkerDot(ctx, m.x * w, m.y * h, m.n, selected === m.id, zDoc);
  for (const s of doc.shapes || []) {
    if (s.kind === 'fotopin') {
      paintFotoPin(ctx, s.x * w, s.y * h, s.nr, selected === s.id, zDoc);
      continue;
    }
    if (LABELED_KINDS.has(s.kind)) {
      paintLabeled(ctx, s, s.x * w, s.y * h, (s.d || 0.075) / 2 * w, selected === s.id, zDoc);
      continue;
    }
    if (ICON_KINDS.has(s.kind)) {
      paintIcon(ctx, s.kind, s.x * w, s.y * h, (s.d || 0.08) / 2 * w, s.color, selected === s.id, zDoc);
      continue;
    }
    if (s.kind === 'arrow') {
      paintArrow(ctx, s.x * w, s.y * h, (s.x2 ?? s.x) * w, (s.y2 ?? s.y) * h, { color: s.color, dash: !!s.dash, lw: Math.max(4, w / 140), z: Math.max(1, w / 700), text: s.text || '', side: s.side });
      continue;
    }
    ctx.beginPath();
    if (s.kind === 'circle') {
      const r = (s.d || 0.1) / 2 * w;
      ctx.ellipse(s.x * w, s.y * h, r, r, 0, 0, Math.PI * 2);
    } else ctx.rect(s.x * w, s.y * h, (s.w || 0) * w, (s.h || 0) * h);
    ctx.setLineDash(s.dash ? [10, 7] : []);
    const lw = Math.max(4, w / 140);
    if (yellow(s.color)) { ctx.strokeStyle = '#1f2933'; ctx.lineWidth = lw + 3; ctx.stroke(); }
    ctx.strokeStyle = s.color || '#111111';
    ctx.lineWidth = lw;
    ctx.stroke();
    ctx.setLineDash([]);
  }
  const vorlageDoc = vorlageLage(ctx, doc, (nx) => nx * w, (ny) => ny * h, Math.max(13, w / 46), Math.max(15, w / 38), 1);
  if (vorlageDoc) {
    ctx.textAlign = 'center';
    ctx.textBaseline = 'alphabetic';
    for (const f of vorlageDoc.flaechen) {
      ctx.font = `700 ${f.font || Math.max(15, w / 38)}px sans-serif`;
      ctx.fillStyle = 'rgba(255,255,255,.94)';
      ctx.fillRect(f.x - f.w / 2, f.y - f.h / 2, f.w, f.h);
      ctx.fillStyle = f.ok ? '#0b7285' : '#c92a2a';
      ctx.fillText(f.text, f.x, f.y + (f.font || 15) * 0.35);
    }
  } else if (!doc.skipFaces) for (const f of evaluateFaces(doc)) {
    if (!f.text) continue;
    ctx.font = `700 ${Math.max(15, w / 38)}px sans-serif`;
    ctx.textAlign = 'center';
    const tw = ctx.measureText(f.text).width + 16;
    ctx.fillStyle = 'rgba(255,255,255,.94)';
    ctx.fillRect(f.x * w - tw / 2, f.y * h - 16, tw, 28);
    ctx.fillStyle = f.ok ? '#0b7285' : '#c92a2a';
    ctx.fillText(f.text, f.x * w, f.y * h + 5);
  }
  paintLegend(ctx, doc, 0, 0, w, h, zDoc);
  paintAttribution(ctx, doc.attribution, w - 16, h - 10, Math.max(12, w / 52), w - 32);
  paintFaceLocks(ctx, doc, (nx) => nx * w, (ny) => ny * h, zDoc);
}
function paintFaceLocks(ctx, doc, X, Y, z = 1) {
  for (const c of findCycles(doc)) {
    if (!cycleIsFixed(doc, c.nodes)) continue;
    let x = 0, y = 0;
    for (const id of c.nodes) {
      const n = nodeById(doc, id);
      if (!n) continue;
      x += n.x; y += n.y;
    }
    x /= c.nodes.length; y /= c.nodes.length;
    const s = Math.max(9, 10 * z);
    ctx.save();
    ctx.translate(X(x), Y(y) - (18 * z + s));
    ctx.lineWidth = Math.max(1.6, 1.8 * z);
    ctx.strokeStyle = '#1f2933';
    ctx.fillStyle = 'rgba(255,255,255,.94)';
    ctx.beginPath();
    ctx.arc(0, s * 0.22, s * 0.62, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(0, -s * 0.02, s * 0.36, Math.PI, 0);
    ctx.stroke();
    ctx.restore();
  }
}

function docFrom(photo, sheet, sketch) {
  if (photo?.markup?.doc) return clone(photo.markup.doc);
  if (sheet?.doc) return clone(sheet.doc);
  if (sketch?.doc) return clone(sketch.doc);
  if (sketch) return importLegacySketch(sketch, sketch.imgW, sketch.imgH);
  if (sheet) return importLegacyStrokes(sheet.strokes || []);
  return importLegacyStrokes(photo?.markup?.strokes || []);
}
function clone(d) { return JSON.parse(JSON.stringify(d)); }

export function mountDraw(root, { photo, sheet, sketch, img, onBack, fotos = [], onOpenPhoto } = {}) {
  const blank = !photo && !sketch;
  img = img || blankCanvas(sheet?.width || 1000, sheet?.height || 1400);
  const rawDoc = docFrom(photo, sheet, sketch);
  const sheetW = img.naturalWidth || img.width || sheet?.width || 1000;
  const sheetH = img.naturalHeight || img.height || sheet?.height || 1400;
  let doc = fitSymbols(rawDoc, sheetW, sheetH);
  const symbolsResized = doc !== rawDoc;
  let hidePhoto = blank || !!photo?.markup?.hidePhoto;
  let tool = 'line';
  let eraseRun = false;
  let storedInk = null;
  try { storedInk = JSON.parse(localStorage.getItem('baudoku-ink') || 'null'); } catch { /* Standard bleibt schwarz */ }
  let pen = startInk(doc, storedInk);
  let lineColor = pen.color;
  let lineDash = false;
  const undoKey = 'baudoku-undo:' + (sheet?.id || photo?.id || sketch?.id || 'neu');
  let undo = [];
  let redo = [];
  try {
    const gespeichert = JSON.parse(sessionStorage.getItem(undoKey) || 'null');
    if (gespeichert?.undo) undo = gespeichert.undo;
    if (gespeichert?.redo) redo = gespeichert.redo;
  } catch { /* Sitzung ohne Verlauf */ }
  const merkeVerlauf = () => { try { sessionStorage.setItem(undoKey, JSON.stringify({ undo, redo })); } catch { /* voll */ } };
  let snapOn = localStorage.getItem('baudoku-snap') !== '0';
  let symbolSnap = localStorage.getItem('baudoku-symbol-snap') === '1';
  let symbolsOpen = false;
  let favAsk = '';
  let split = null;
  let active = null;
  let selectedEdge = null;
  let selectedText = null;
  let selectedShape = null;
  let sizeMode = false;
  let draggingSymbol = false;
  let lastPointerDown = null;
  let selectedNode = null;
  let selectedDim = null;
  let selectedMarker = null;
  let selectedStroke = null;
  let detail = null;
  let arm = null;
  let ann = [];
  let msg = '';
  let formGen = 0;
  let view = { s: 1, ox: 0, oy: 0, iw: 1, ih: 1 };
  let userZoom = 1;
  const minZoom = blank ? 0.5 : 1;
  const maxZoom = 6;
  const pointers = new Map();
  let hands = null;
  let pinchRef = null;
  let lastTapAt = 0;
  let lastTapX = 0;
  let lastTapY = 0;
  let lastTapHit = null;
  let down = null;
  const title = sheet?.title || sketch?.title || (photo?.source === 'sketch' ? 'Skizze' : 'Zeichnen');
  const el = document.createElement('div');
  el.className = 'draw';
  el.innerHTML = `<header class="hdr"><button type="button" class="ib" id="drawBack" aria-label="Zurück">←</button><h1 id="drawTitle"></h1></header>
    <div id="drawStage"><canvas id="drawCanvas"></canvas><pre id="drawMsg"></pre><div id="snapMark" hidden></div><button type="button" id="drawZoom" hidden aria-label="Zoom zurücksetzen">1:1</button>
    <div id="symbolSize" class="symbol-size" hidden>
      <button type="button" id="sym-smaller" aria-label="Symbol kleiner">−</button>
      <input id="sym-size" type="range" min="35" max="220" step="1" aria-label="Symbolgröße">
      <button type="button" id="sym-bigger" aria-label="Symbol größer">+</button>
      <button type="button" id="sym-done">Fertig</button>
    </div>
    <div id="shapeBar" hidden>
      <button type="button" id="btn-symbol-size">Größe</button>
      <button type="button" id="btn-erase-shape">Symbol löschen</button>
    </div>
    <div id="lineDelete" hidden>
      <button type="button" id="btn-erase-one">Linie löschen</button>
      <button type="button" id="btn-erase-run" aria-pressed="false">Radierer</button>
      <button type="button" id="btn-erase-part" hidden>Gebäudeteil löschen</button>
    </div>
    <div id="penBar">
      <button type="button" data-w="0.006">klein</button>
      <button type="button" data-w="0.012">mittel</button>
      <button type="button" data-w="0.022">groß</button>
      <button type="button" id="draw-dash">gestrichelt</button>
      ${LINE_COLORS.map((c) => `<button type="button" data-c="${c.hex}" class="swatch${c.hex === '#ffd43b' ? ' yel' : ''}${c.hex.toLowerCase() === '#f57c00' ? ' ora' : ''}${c.hex === '#ffffff' ? ' wht' : ''}">${c.name}</button>`).join('')}
      <div id="arrowLabels" class="arrow-labels" hidden></div>
    </div>
    <div id="lineNames" class="arrow-labels" hidden></div>
    </div>
    <form id="drawForm" hidden>
      <input id="drawInput" autocomplete="off">
      <select id="drawUnit"><option value="m">m</option><option value="cm">cm</option><option value="mm">mm</option></select>
      <label id="drawFav" hidden><input type="checkbox" id="drawFavBox"> Als Favorit speichern</label>
      <button type="submit" class="btn primary">OK</button>
      <button type="button" id="drawDel" class="btn danger">Löschen</button>
    </form>
    <div id="splitBar" hidden>
      <button type="button" id="split-mid">Mitte</button>
      <button type="button" id="split-measure">Maße</button>
      <button type="button" id="split-equal">Gleich</button>
      <button type="button" id="split-end">vom Anfang</button>
      <button type="button" id="split-ok" class="primary">Fertig</button>
      <button type="button" id="split-cancel">Abbrechen</button>
      <div id="splitPoints"></div>
    </div>
    <form id="splitForm" hidden>
      <input id="splitInput" autocomplete="off" inputmode="decimal" placeholder="2,50 + 3,10 + Rest">
      <button type="submit" id="split-apply">Übernehmen</button>
    </form>
    <div id="edgePick" hidden></div>
    <div id="drawCtx"></div>
    <div id="faceInfo" class="face-info" hidden></div>
    <div id="drawAssist" class="draw-assist">
      <button type="button" id="draw-pan">Schieben</button>
      <button type="button" id="draw-zoom-in">Zoom +</button>
      <button type="button" id="draw-zoom-out">Zoom −</button>
      <button type="button" id="draw-full">Vollbild</button>
      <button type="button" id="draw-photo-add">Foto einfügen</button>
      <button type="button" id="draw-help" aria-label="Hilfe">?</button>
    </div>
    <input id="drawFotoInput" type="file" accept="image/*" hidden>
    <div id="drawDock">
    <button type="button" id="draw-grip" aria-expanded="true">▾ Werkzeuge zuklappen</button>
    <div class="draw-history">
      <button type="button" id="draw-undo"><span>↩</span>Rückgängig</button>
      <button type="button" id="draw-redo"><span>↪</span>Wiederholen</button>
      <button type="button" id="draw-delete"><span>⌫</span>Löschen</button>
      <button type="button" id="draw-snap" class="on"><span>∠</span>Einrasten</button>
      <button type="button" id="draw-symbol-snap" aria-pressed="false"><span>⌖</span>Symbole an Linien</button>
    </div>
    <div id="symbolBar" hidden>
      <div class="sym-row"><em>Formen</em>${FORM_TOOLS.map(([k, name, id]) => `<button type="button" id="${id}" data-sym="${k}">${name}</button>`).join('')}</div>
      <div class="sym-row"><em>Gebäude</em>${STAMP_BUTTONS.map(([k, name]) => `<button type="button" data-sym="${k}">${name}</button>`).join('')}</div>
    </div>
    <div class="draw-tools">
      <button type="button" id="draw-symbols" class="tool-wide"><span>◉</span>Symbole</button>
      <span class="tool-label">Zeichnen</span>
      <button type="button" id="draw-pen"><span>✎</span>Stift</button>
      <button type="button" id="draw-line" class="on"><span>／</span>Linie</button>
      <button type="button" id="draw-erase" aria-label="Löschmodus"><span>⌫</span>Löschmodus</button>
      <button type="button" id="draw-free"><span>∿</span>Freie Linie</button>
      <button type="button" id="draw-edit"><span>✥</span>Bearbeiten</button>
      <button type="button" id="draw-text"><span>T</span>Text</button>
      <button type="button" id="draw-pin"><span>📷</span>Foto-Pin</button>
      <span class="tool-label">Maße</span>
      <button type="button" id="draw-measure"><span>↔</span>Maß</button>
      <button type="button" id="draw-dim"><span>⇔</span>Maßkette</button>
      <button type="button" id="draw-scale"><span>≡</span>Maßstab</button>
      <button type="button" id="draw-area"><span>▢</span>Fläche</button>
      <button type="button" id="draw-lock"><span>🔒</span>Fixieren</button>
      ${sheet?.aufmass ? '<button type="button" id="draw-aufmass"><span>▤</span>Aufmaß</button><button type="button" id="draw-3d"><span>▣</span>3D-Modell</button>' : (doc.dachform ? '<button type="button" id="draw-dach"><span>⌂</span>Form anpassen</button>' : '')}
      ${photo ? '<button type="button" id="draw-photo"><span>▣</span><b>Foto aus</b></button>' : ''}
      <button type="button" id="draw-ki"><span>◎</span>Aufbauten erkennen</button>
      <button type="button" id="draw-fold" aria-expanded="true"><span>▾</span>Weniger</button>
    </div>
    <div class="draw-keep" hidden>
      <button type="button" id="draw-unfold" aria-label="Werkzeuge einblenden"><span>▴</span>Werkzeuge</button>
      <b id="draw-active">Linie</b>
      <button type="button" id="draw-home"><span>←</span>Zurück</button>
      <button type="button" id="draw-save">Speichern</button>
    </div>
    </div>`;
  root.appendChild(el);
  el.querySelector('#drawTitle').textContent = title;
  if (doc.katasterNaeherung) msg = 'Näherungswerte aus Kataster – vor Ort nachmessen';
  const ver = document.createElement('span');
  ver.className = 'sub';
  ver.id = 'drawVer';
  ver.textContent = window.__baudoku?.version ? window.__baudoku.version.replace('baudoku-', '') : '';
  el.querySelector('#drawTitle').appendChild(ver);
  el.addEventListener('pointerdown', (ev) => { lastPointerDown = ev.target; }, true);
  el.addEventListener('click', (ev) => {
    const btn = ev.target.closest('button, input, label');
    if (btn && lastPointerDown && !btn.contains(lastPointerDown)) {
      ev.preventDefault();
      ev.stopPropagation();
    }
  }, true);
  const canvas = el.querySelector('#drawCanvas');
  const ctx = canvas.getContext('2d');
  const form = el.querySelector('#drawForm');
  const input = el.querySelector('#drawInput');
  const unit = el.querySelector('#drawUnit');
  const mark = el.querySelector('#snapMark');
  const photoBtn = el.querySelector('#draw-photo');

  function layout() {
    const r = canvas.getBoundingClientRect();
    const dpr = window.devicePixelRatio || 1;
    const bw = Math.max(2, Math.round(r.width * dpr));
    const bh = Math.max(2, Math.round(Math.max(r.height, 160) * dpr));
    const iw = img.naturalWidth || img.width || 1, ih = img.naturalHeight || img.height || 1;
    if (canvas.width === bw && canvas.height === bh && view.s0) return;
    let nx = 0.5, ny = 0.5;
    if (view.s0 && view.iw && view.s) {
      nx = (canvas.width / 2 - view.ox) / (view.iw * view.s);
      ny = (canvas.height / 2 - view.oy) / (view.ih * view.s);
      if (!isFinite(nx)) nx = 0.5;
      if (!isFinite(ny)) ny = 0.5;
    }
    canvas.width = bw;
    canvas.height = bh;
    const s0 = Math.min(bw / iw, bh / ih) || 1;
    const s = s0 * userZoom;
    view = { s, ox: bw / 2 - nx * iw * s, oy: bh / 2 - ny * ih * s, iw, ih, s0 };
  }
  function clampView() {
    const r = canvas.getBoundingClientRect();
    const margin = 48 * (canvas.width / (r.width || 1));
    const right = view.ox + view.iw * view.s;
    const bottom = view.oy + view.ih * view.s;
    if (right < margin) view.ox += margin - right;
    if (view.ox > canvas.width - margin) view.ox -= view.ox - (canvas.width - margin);
    if (bottom < margin) view.oy += margin - bottom;
    if (view.oy > canvas.height - margin) view.oy -= view.oy - (canvas.height - margin);
  }
  function resetZoom() {
    userZoom = 1;
    const s = view.s0 || view.s || 1;
    view.s = s;
    view.ox = (canvas.width - view.iw * s) / 2;
    view.oy = (canvas.height - view.ih * s) / 2;
    paint();
  }
  function beginPinch() {
    active = null;
    showSnap(null);
    if (!form.hidden) { form.hidden = true; formGen++; }
    hands = 'pinch';
    const pts = [...pointers.values()];
    if (pts.length >= 2) {
      pinchRef = {
        dist: Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y) || 1,
        mid: { x: (pts[0].x + pts[1].x) / 2, y: (pts[0].y + pts[1].y) / 2 },
      };
    }
    paint();
  }
  function pinchApply() {
    const pts = [...pointers.values()];
    if (pts.length < 2 || !pinchRef || !view.s0) return;
    const dist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y) || 1;
    const mid = { x: (pts[0].x + pts[1].x) / 2, y: (pts[0].y + pts[1].y) / 2 };
    const factor = dist / pinchRef.dist;
    const r = canvas.getBoundingClientRect();
    const kx = canvas.width / (r.width || 1), ky = canvas.height / (r.height || 1);
    const prevX = (pinchRef.mid.x - r.left) * kx;
    const prevY = (pinchRef.mid.y - r.top) * ky;
    const nx = (prevX - view.ox) / (view.iw * view.s);
    const ny = (prevY - view.oy) / (view.ih * view.s);
    userZoom = Math.min(maxZoom, Math.max(minZoom, userZoom * factor));
    view.s = view.s0 * userZoom;
    view.ox = (mid.x - r.left) * kx - nx * view.iw * view.s;
    view.oy = (mid.y - r.top) * ky - ny * view.ih * view.s;
    clampView();
    pinchRef = { dist, mid };
    paint();
  }
  function pxPerNorm() {
    const r = canvas.getBoundingClientRect();
    return view.iw * view.s * (r.width / canvas.width) || 1;
  }
  function px(n) { const k = pxPerNorm(); return k > 1 ? n / k : 0.05; }
  function pxPerNormY() {
    const r = canvas.getBoundingClientRect();
    return view.ih * view.s * (r.height / canvas.height) || 1;
  }
  function cssDist(x0, y0, x1, y1) { return Math.hypot(x1 - x0, y1 - y0) * (pxPerNorm() > 1 ? pxPerNorm() : 400); }
  function radiusNorm() { return px(28); }
  function angDiff(a, b) {
    let d = a - b;
    while (d > Math.PI) d -= Math.PI * 2;
    while (d < -Math.PI) d += Math.PI * 2;
    return Math.abs(d);
  }
  function nearestNode(p, css) {
    const r = px(css);
    let best = null, bd = r;
    for (const n of doc.nodes) {
      const d = Math.hypot(n.x - p[0], n.y - p[1]);
      if (d <= bd) { bd = d; best = n; }
    }
    return best;
  }
  function edgeAxis(node, edge) {
    const o = nodeById(doc, edge.a === node.id ? edge.b : edge.a);
    if (!o) return null;
    return { e: edge, o, dir: Math.atan2(o.y - node.y, o.x - node.x) };
  }
  function bestEdge(node, p, limit) {
    const ang = Math.atan2(p[1] - node.y, p[0] - node.x);
    let best = null, bestOff = limit;
    for (const e of doc.edges) {
      if (e.a !== node.id && e.b !== node.id) continue;
      const info = edgeAxis(node, e);
      if (!info) continue;
      const d = angDiff(ang, info.dir);
      const off = Math.min(d, Math.abs(Math.PI - d));
      if (off < bestOff) { bestOff = off; best = info; }
    }
    return best;
  }
  function norm(ev) {
    const r = canvas.getBoundingClientRect();
    const cx = (ev.clientX - r.left) * (canvas.width / r.width);
    const cy = (ev.clientY - r.top) * (canvas.height / r.height);
    return [clamp((cx - view.ox) / (view.iw * view.s)), clamp((cy - view.oy) / (view.ih * view.s))];
  }
  function clamp(v) { return Math.max(0, Math.min(1, v)); }
  function toClient(nx, ny) {
    const r = canvas.getBoundingClientRect();
    const cx = view.ox + nx * view.iw * view.s;
    const cy = view.oy + ny * view.ih * view.s;
    return { x: r.left + cx / canvas.width * r.width, y: r.top + cy / canvas.height * r.height };
  }
  function showSnap(spec) {
    if (!spec) { mark.hidden = true; return; }
    const p = toClient(spec.x, spec.y);
    const host = el.querySelector('#drawStage').getBoundingClientRect();
    mark.hidden = false;
    mark.style.left = (p.x - host.left - 16) + 'px';
    mark.style.top = (p.y - host.top - 16) + 'px';
  }
  function legeNamenPopover(box, edge) {
    const a = nodeById(doc, edge.a), b = nodeById(doc, edge.b);
    const stage = el.querySelector('#drawStage');
    if (!a || !b || !stage) return;
    const r = canvas.getBoundingClientRect();
    const sr = stage.getBoundingClientRect();
    const mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2;
    const cx = r.left - sr.left + (view.ox + mx * view.iw * view.s) / canvas.width * r.width;
    const cy = r.top - sr.top + (view.oy + my * view.ih * view.s) / canvas.height * r.height;
    const w = Math.min(280, Math.max(160, sr.width - 16));
    box.style.width = w + 'px';
    const h = box.offsetHeight || 96;
    let left = cx - w / 2;
    let top = cy + 14;
    if (top + h > sr.height - 8) top = cy - h - 14;
    left = Math.max(8, Math.min(left, sr.width - w - 8));
    top = Math.max(8, Math.min(top, sr.height - h - 8));
    box.style.left = left + 'px';
    box.style.top = top + 'px';
  }
  function paint() {
    layout();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = '#c5ced6'; ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.fillStyle = '#fff'; ctx.fillRect(view.ox, view.oy, view.iw * view.s, view.ih * view.s);
    if (!hidePhoto) ctx.drawImage(img, view.ox, view.oy, view.iw * view.s, view.ih * view.s);
    ctx.save();
    ctx.strokeStyle = '#1f2933';
    ctx.setLineDash([8 * (window.devicePixelRatio || 1), 6 * (window.devicePixelRatio || 1)]);
    ctx.lineWidth = 2 * (window.devicePixelRatio || 1);
    ctx.strokeRect(view.ox + 2, view.oy + 2, Math.max(0, view.iw * view.s - 4), Math.max(0, view.ih * view.s - 4));
    ctx.restore();
    ctx.save();
    ctx.translate(view.ox, view.oy); ctx.scale(view.iw * view.s, view.ih * view.s);
    ctx.restore();
    let preview = doc;
    if (active?.tool === 'pen' && active.points?.length) preview = { ...doc, strokes: doc.strokes.concat([{ id: 'tmp', points: active.points, width: pen.width, color: pen.color }]) };
    else if ((active?.tool === 'line' || active?.tool === 'free') && active.end) preview = addLine(doc, active.start, active.end, { free: active.tool === 'free' });
    else if (active?.tool === 'moveedge' && active.moved) preview = moveEdge(doc, active.id, active.dx, active.dy);
    else if (active?.tool === 'movenode' && active.moved) preview = moveNode(doc, active.id, active.nx, active.ny);
    else if (active?.tool === 'dragend' && active.pos) preview = active.split ? moveSplitPoint(doc, active.nodeId, active.pos.x, active.pos.y) : moveNode(doc, active.nodeId, active.pos.x, active.pos.y);
    else if (active?.tool === 'face' && active.moved) {
      const base = (doc.faceOffsets || []).find((f) => f.sig === active.sig) || { dx: 0, dy: 0 };
      preview = setFaceOffset(doc, active.sig, (base.dx || 0) + active.dx, (base.dy || 0) + active.dy);
    }
    else if (active?.tool === 'text' && active.moved) preview = doc;
    paintFitted(ctx, preview, selectedEdge);
    el.querySelector('#draw-undo').disabled = !undo.length;
    el.querySelector('#draw-redo').disabled = !redo.length;
    const canDelete = !!(selectedEdge || selectedShape || selectedText || selectedDim || selectedMarker || selectedStroke);
    el.querySelector('#draw-delete').disabled = !canDelete;
    el.querySelector('#draw-snap').classList.toggle('on', snapOn);
    const symSnapBtn = el.querySelector('#draw-symbol-snap');
    if (symSnapBtn) { symSnapBtn.classList.toggle('on', symbolSnap); symSnapBtn.setAttribute('aria-pressed', symbolSnap ? 'true' : 'false'); }
    const edgePick = el.querySelector('#edgePick');
    if (edgePick) {
      const showPick = tool === 'measure' && (doc.edges || []).length;
      edgePick.hidden = !showPick;
      if (showPick) {
        const rows = (doc.edges || []).map((e) => {
          const a = nodeById(doc, e.a), b = nodeById(doc, e.b);
          const len = a && b ? Math.hypot((b.x - a.x) * (pxPerNorm() || 1), (b.y - a.y) * (pxPerNormY() || 1)) : 0;
          const val = e.measure && e.measure.source !== 'derived' && isFinite(+e.measure.value) ? `${fmtNum(e.measure.value)} ${e.measure.unit || 'm'}` : 'Maß';
          const name = e.name ? ` ${e.name}` : '';
          return { e, len, label: `${e.label || 'Linie'}${name} · ${val}` };
        }).sort((a, b) => a.len - b.len);
        edgePick.innerHTML = rows.map((r) => `<button type="button" data-edge="${r.e.id}" class="${selectedEdge === r.e.id ? 'on' : ''}">${r.label}</button>`).join('');
      }
    }
    const zoomBtn = el.querySelector('#drawZoom');
    if (zoomBtn) zoomBtn.hidden = Math.abs(userZoom - 1) < 0.02;
    if (photoBtn) { photoBtn.querySelector('b').textContent = hidePhoto ? 'Foto an' : 'Foto aus'; photoBtn.classList.toggle('on', hidePhoto); }
    ['pen', 'line', 'erase', 'free', 'edit', 'text', 'measure', 'area', 'rect', 'circle', 'arrow', 'dim', 'marker'].forEach((t) => el.querySelector('#draw-' + t).classList.toggle('on', tool === t));
    const activeName = el.querySelector('#draw-active');
    if (activeName) activeName.textContent = toolLabel(tool);
    el.querySelector('#draw-symbols').classList.toggle('on', symbolsOpen);
    const pinBtn = el.querySelector('#draw-pin');
    if (pinBtn) pinBtn.classList.toggle('on', tool === 'fotopin');
    const lockBtn = el.querySelector('#draw-lock');
    if (lockBtn) lockBtn.classList.toggle('on', tool === 'lock');
    const showInk = tool === 'pen' || detail === 'line' || detail === 'shape';
    const symbolBar = el.querySelector('#symbolBar');
    if (symbolBar) {
      symbolBar.hidden = !symbolsOpen || !toolsOpen || showInk;
      symbolBar.querySelectorAll('[data-sym]').forEach((b) => b.classList.toggle('on', b.dataset.sym === tool));
    }
    const bar = el.querySelector('#penBar');
    bar.classList.toggle('on', showInk && !symbolsOpen);
    bar.classList.toggle('pen', tool === 'pen');
    bar.classList.toggle('ink', tool !== 'pen');
    const activeColor = selectedShape ? ((doc.shapes || []).find((s) => s.id === selectedShape)?.color) : selectedEdge ? edgeLook(edgeById(doc, selectedEdge) || {}).color : (tool === 'pen' ? pen.color : lineColor);
    bar.querySelectorAll('[data-w]').forEach((b) => b.classList.toggle('on', Math.abs(+b.dataset.w - pen.width) < 1e-6));
    bar.querySelectorAll('[data-c]').forEach((b) => b.classList.toggle('on', b.dataset.c === activeColor));
    const dashBtn = el.querySelector('#draw-dash');
    const dashOn = selectedShape ? !!(doc.shapes || []).find((s) => s.id === selectedShape)?.dash : selectedEdge ? edgeLook(edgeById(doc, selectedEdge) || {}).dash : lineDash;
    if (dashBtn) { dashBtn.classList.toggle('on', !!dashOn); dashBtn.textContent = dashOn ? 'gestrichelt' : 'durchgezogen'; }
    const labelBox = el.querySelector('#arrowLabels');
    const arrowOn = detail === 'shape' ? (doc.shapes || []).find((s) => s.id === selectedShape && s.kind === 'arrow') : null;
    if (labelBox) {
      labelBox.hidden = !arrowOn;
      labelBox.innerHTML = arrowOn ? labelChoices(arrowOn.text || '', 'data-arrow-label') + '<button type="button" id="btn-arrow-side">Seite wechseln</button>' : '';
    }
    const nameBox = el.querySelector('#lineNames');
    const lineOn = detail === 'line' ? edgeById(doc, selectedEdge) : null;
    if (nameBox) {
      nameBox.hidden = !lineOn || !form.hidden;
      nameBox.innerHTML = lineOn ? labelChoices(lineOn.name || '', 'data-line-name') : '';
      if (lineOn) legeNamenPopover(nameBox, lineOn);
    }
    const sizeBox = el.querySelector('#symbolSize');
    const sized = sizeMode ? (doc.shapes || []).find((s) => s.id === selectedShape && LABELED_KINDS.has(s.kind)) : null;
    if (sizeBox) {
      sizeBox.hidden = !sized;
      const slider = sizeBox.querySelector('#sym-size');
      if (sized && slider) {
        slider.min = String(Math.round(symbolSizeMin(sized.kind) * 1000));
        if (document.activeElement !== slider) slider.value = String(Math.round((sized.d || 0.075) * 1000));
      }
    }
    const shapeBar = el.querySelector('#shapeBar');
    if (shapeBar) {
      const labeled = (doc.shapes || []).find((s) => s.id === selectedShape && LABELED_KINDS.has(s.kind));
      shapeBar.hidden = !selectedShape;
      const sizeBtn = shapeBar.querySelector('#btn-symbol-size');
      if (sizeBtn) { sizeBtn.hidden = !labeled; sizeBtn.classList.toggle('on', !!(labeled && sizeMode)); }
    }
    const msgBox = el.querySelector('#drawMsg');
    if (msgBox) {
      msgBox.hidden = !msg;
      msgBox.classList.remove('weg');
      msgBox.textContent = msg;
      clearTimeout(msgBox._t);
      if (msg) msgBox._t = setTimeout(() => { msgBox.classList.add('weg'); }, 4200);
    }
    const faceInfo = el.querySelector('#faceInfo');
    if (faceInfo && !doc.skipFaces) {
      const texte = evaluateFaces(doc).map((f) => f.text).filter(Boolean);
      faceInfo.hidden = !texte.length;
      faceInfo.textContent = texte.join(' · ');
    }
    const ctxBar = el.querySelector('#drawCtx');
    ctxBar.innerHTML = [
      selectedNode ? '<button type="button" id="btn-right" class="btn">rechter Winkel</button>' : '',
      detail === 'line' && selectedEdge ? '<button type="button" id="btn-split" class="btn">Teilen</button><button type="button" id="btn-parallel" class="btn">parallel</button><button type="button" id="btn-del-line" class="btn danger">Linie löschen</button>' : '',
      detail === 'shape' && selectedShape && (doc.shapes || []).find((s) => s.id === selectedShape)?.kind === 'arrow' ? '<button type="button" id="btn-del-shape" class="btn danger">Löschen</button>' : '',
      detail === 'shape' && selectedShape && (doc.shapes || []).find((s) => s.id === selectedShape)?.kind !== 'arrow' ? '<button type="button" id="btn-del-shape" class="btn danger">Löschen</button>' : '',
      detail === 'text' && selectedText ? '<button type="button" id="btn-text-edit" class="btn">Text ändern</button><button type="button" id="btn-text-del" class="btn danger">Text löschen</button>' : '',
    ].join('');
    const right = el.querySelector('#btn-right');
    if (right) right.onclick = async () => {
      const res = toggleRight(doc, selectedNode);
      if (res.error) { msg = res.error; paint(); return; }
      await commit(res.doc);
      await refreshArea();
    };
    const par = el.querySelector('#btn-parallel');
    if (par) par.onclick = () => { arm = selectedEdge; msg = 'Jetzt die zweite, parallele Kante antippen.'; paint(); };
    const delLine = el.querySelector('#btn-del-line');
    if (delLine) delLine.onclick = async () => {
      const id = selectedEdge;
      if (!id) return;
      selectedEdge = null;
      await commit(deleteEdge(doc, id));
      await refreshArea();
    };
    const splitBtn = el.querySelector('#btn-split');
    if (splitBtn) splitBtn.onclick = () => {
      split = { edgeId: selectedEdge, points: [], fromEnd: false, loupe: null };
      msg = 'Punkte auf die Linie setzen oder Maße eingeben. Fertig teilt die Linie.';
      paint();
    };
    const splitBar = el.querySelector('#splitBar');
    if (splitBar) {
      splitBar.hidden = !split;
      const endBtn = el.querySelector('#split-end');
      if (endBtn && split) endBtn.textContent = split.fromEnd ? 'vom Ende' : 'vom Anfang';
      const list = el.querySelector('#splitPoints');
      const edge = split ? edgeById(doc, split.edgeId) : null;
      const len = edge ? lineMeters(edge) : null;
      if (list) list.innerHTML = split ? split.points.map((tt, i) => {
        const label = len ? `${fmtNum(len.value * tt)} ${len.unit}` : `${fmtNum(tt * 100)} %`;
        return `<span class="split-pt"><b>${i + 1}</b> ${label}<button type="button" class="split-x" data-split-del="${i}" aria-label="Punkt ${i + 1} entfernen">×</button></span>`;
      }).join('') : '';
    }
    const splitForm = el.querySelector('#splitForm');
    if (splitForm && !split) splitForm.hidden = true;
    const lineDelete = el.querySelector('#lineDelete');
    if (lineDelete) {
      const part = el.querySelector('#btn-erase-part');
      const one = el.querySelector('#btn-erase-one');
      const run = el.querySelector('#btn-erase-run');
      const ids = selectedEdge ? connectedEdgeIds(doc, selectedEdge) : [];
      const showPart = ids.length > 1 && ids.length < (doc.edges || []).length;
      lineDelete.hidden = detail === 'line' || (!selectedEdge && tool !== 'erase');
      if (one) one.disabled = !(selectedEdge || selectedStroke);
      if (run) { run.classList.toggle('on', eraseRun); run.setAttribute('aria-pressed', eraseRun ? 'true' : 'false'); }
      if (part) part.hidden = !showPart;
    }
    const delShape = el.querySelector('#btn-del-shape');
    if (delShape) delShape.onclick = async () => {
      const id = selectedShape;
      if (!id) return;
      selectedShape = null;
      await commit(deleteShape(doc, id));
      paint();
    };
    const textEdit = el.querySelector('#btn-text-edit');
    if (textEdit) textEdit.onclick = () => {
      const t = (doc.texts || []).find((x) => x.id === selectedText);
      if (t) openForm('text-edit', t.text);
    };
    const textDel = el.querySelector('#btn-text-del');
    if (textDel) textDel.onclick = async () => {
      const id = selectedText;
      if (!id) return;
      selectedText = null;
      await commit(deleteText(doc, id));
      paint();
    };
  }
  function paintFitted(ctx2, d, sel) {
    const z = userZoom || 1;
    const X = (nx) => view.ox + nx * view.iw * view.s;
    const Y = (ny) => view.oy + ny * view.ih * view.s;
    drawStrokes(ctx2, (d.strokes || []).map((s) => ({ points: s.points.map((p) => [X(p[0]) / canvas.width, Y(p[1]) / canvas.height]), width: (s.width || 0.012) * z, color: s.color })), canvas.width, canvas.height);
    for (const e of d.edges || []) {
      const a = nodeById(d, e.a), b = nodeById(d, e.b);
      if (!a || !b) continue;
      ctx2.beginPath(); ctx2.moveTo(X(a.x), Y(a.y)); ctx2.lineTo(X(b.x), Y(b.y));
      const look = edgeLook(e);
      const lw = (sel === e.id ? 8 : 4) * z;
      ctx2.setLineDash(look.dash ? [8 * z, 6 * z] : []);
      if (sel === e.id) { ctx2.strokeStyle = '#fff'; ctx2.lineWidth = lw + 6 * z; ctx2.stroke(); ctx2.setLineDash(look.dash ? [8 * z, 6 * z] : []); }
      if (yellow(look.color)) { ctx2.strokeStyle = '#1f2933'; ctx2.lineWidth = lw + 3 * z; ctx2.stroke(); ctx2.setLineDash(look.dash ? [8 * z, 6 * z] : []); }
      ctx2.strokeStyle = look.color;
      ctx2.lineWidth = lw;
      ctx2.stroke();
      if (sel === e.id && tool === 'erase') { ctx2.strokeStyle = '#e03131'; ctx2.lineWidth = 6 * z; ctx2.setLineDash([]); ctx2.stroke(); }
      ctx2.setLineDash([]);
    }
    paintMeasureLabels(ctx2, d, X, Y, ann, (d.skipFaces ? 22 : 15) * z, (d.skipFaces ? 22 : 16) * z, z);
    for (const n of d.nodes || []) {
      const right = (d.rights || []).some((r) => r.node === n.id);
      ctx2.beginPath(); ctx2.arc(X(n.x), Y(n.y), (right ? 8 : 5) * z, 0, 7);
      ctx2.fillStyle = right ? '#2b8a3e' : '#fff'; ctx2.fill(); ctx2.lineWidth = 2 * z; ctx2.strokeStyle = '#1f2933'; ctx2.stroke();
      if (right) { ctx2.fillStyle = '#2b8a3e'; ctx2.font = `700 ${16 * z}px sans-serif`; ctx2.fillText('∟', X(n.x) + 8 * z, Y(n.y) - 8 * z); }
    }
    const picked = (d.edges || []).find((e) => e.id === sel);
    if (picked) {
      for (const id of [picked.a, picked.b]) {
        const n = nodeById(d, id);
        if (!n) continue;
        ctx2.beginPath();
        ctx2.arc(X(n.x), Y(n.y), 18 * z, 0, 7);
        ctx2.fillStyle = '#fff';
        ctx2.fill();
        ctx2.lineWidth = 4 * z;
        ctx2.strokeStyle = '#0b7285';
        ctx2.stroke();
      }
    }
    if (split?.edgeId) {
      const se = edgeById(d, split.edgeId);
      const sa = nodeById(d, se?.a), sb = nodeById(d, se?.b);
      if (sa && sb) {
        split.points.forEach((tt, i) => {
          const x = sa.x + (sb.x - sa.x) * tt, y = sa.y + (sb.y - sa.y) * tt;
          ctx2.beginPath();
          ctx2.arc(X(x), Y(y), 16 * z, 0, 7);
          ctx2.fillStyle = '#fff';
          ctx2.fill();
          ctx2.lineWidth = 3 * z;
          ctx2.strokeStyle = '#e8590c';
          ctx2.stroke();
          ctx2.fillStyle = '#111';
          ctx2.font = `700 ${13 * z}px sans-serif`;
          ctx2.textAlign = 'center';
          ctx2.textBaseline = 'middle';
          ctx2.fillText(String(i + 1), X(x), Y(y));
        });
        if (split.loupe) {
          const R = 62;
          const cx = canvas.width - R - 14, cy = R + 14;
          const zoom = 4.5;
          const SX = (nx) => cx + (X(nx) - X(split.loupe.x)) * zoom;
          const SY = (ny) => cy + (Y(ny) - Y(split.loupe.y)) * zoom;
          ctx2.save();
          ctx2.beginPath();
          ctx2.arc(cx, cy, R, 0, Math.PI * 2);
          ctx2.clip();
          ctx2.fillStyle = 'rgba(255,255,255,.96)';
          ctx2.fillRect(cx - R, cy - R, R * 2, R * 2);
          ctx2.strokeStyle = '#111';
          ctx2.lineWidth = 5;
          ctx2.beginPath();
          ctx2.moveTo(SX(sa.x), SY(sa.y));
          ctx2.lineTo(SX(sb.x), SY(sb.y));
          ctx2.stroke();
          ctx2.beginPath();
          ctx2.arc(cx, cy, 7, 0, Math.PI * 2);
          ctx2.fillStyle = '#e8590c';
          ctx2.fill();
          ctx2.restore();
          ctx2.beginPath();
          ctx2.arc(cx, cy, R, 0, Math.PI * 2);
          ctx2.lineWidth = 3;
          ctx2.strokeStyle = '#0b7285';
          ctx2.stroke();
        }
      }
    }
    for (const t of d.texts || []) {
      if (!istQuellenhinweis(t.text)) paintText(ctx2, X(t.x), Y(t.y), t.text, t.ang || 0, 18 * z);
      if (t.id === selectedText) {
        const g = textGripNorm(t);
        ctx2.beginPath();
        ctx2.arc(X(g[0]), Y(g[1]), 9 * z, 0, 7);
        ctx2.fillStyle = '#fff';
        ctx2.fill();
        ctx2.lineWidth = 3 * z;
        ctx2.strokeStyle = '#0b7285';
        ctx2.stroke();
      }
    }
    const drawShape = (s, selId) => {
      if (s.kind === 'arrow') {
        paintArrow(ctx2, X(s.x), Y(s.y), X(s.x2 ?? s.x), Y(s.y2 ?? s.y), { color: s.color, dash: !!s.dash, lw: (selId === s.id ? 8 : 4) * z, z, text: s.text || '', side: s.side });
        return;
      }
      ctx2.beginPath();
      if (s.kind === 'circle') {
        const r = (s.d || 0.1) / 2 * view.iw * view.s;
        ctx2.ellipse(X(s.x), Y(s.y), r, r, 0, 0, Math.PI * 2);
      } else ctx2.rect(X(s.x), Y(s.y), (s.w || 0) * view.iw * view.s, (s.h || 0) * view.ih * view.s);
      ctx2.setLineDash(s.dash ? [8 * z, 6 * z] : []);
      const lw = (selId === s.id ? 8 : 4) * z;
      if (yellow(s.color)) { ctx2.strokeStyle = '#1f2933'; ctx2.lineWidth = lw + 3 * z; ctx2.stroke(); ctx2.setLineDash(s.dash ? [8 * z, 6 * z] : []); }
      ctx2.strokeStyle = s.color || '#111111';
      ctx2.lineWidth = lw;
      ctx2.stroke();
      ctx2.setLineDash([]);
    };
    for (const s of d.shapes || []) {
      if (LABELED_KINDS.has(s.kind)) {
        const rr = (s.d || 0.075) / 2 * view.iw * view.s;
        paintLabeled(ctx2, s, X(s.x), Y(s.y), rr, selectedShape === s.id, z);
        if (sizeMode && selectedShape === s.id) paintSizeGrip(ctx2, X(s.x), Y(s.y), rr, z);
        continue;
      }
      if (ICON_KINDS.has(s.kind)) {
        paintIcon(ctx2, s.kind, X(s.x), Y(s.y), (s.d || 0.08) / 2 * view.iw * view.s, s.color, selectedShape === s.id, z);
        continue;
      }
      drawShape(s, selectedShape);
    }
    if (active?.tool === 'symbol' && active.place && LABELED_SYMBOLS[active.kind]) {
      const rr = symbolSizeMin(active.kind) / 2 * view.iw * view.s;
      paintLabeled(ctx2, symbolAt(active.kind, active.place.x, active.place.y), X(active.place.x), Y(active.place.y), rr, true, z);
    }
    if (active?.loupe) {
      const R = 64;
      const cx = canvas.width - R - 16, cy = R + 16;
      const zoom = 3.2;
      const lx = active.loupe.x, ly = active.loupe.y;
      ctx2.save();
      ctx2.beginPath();
      ctx2.arc(cx, cy, R, 0, Math.PI * 2);
      ctx2.clip();
      ctx2.fillStyle = '#fff';
      ctx2.fillRect(cx - R, cy - R, R * 2, R * 2);
      ctx2.translate(cx - X(lx) * zoom, cy - Y(ly) * zoom);
      ctx2.scale(zoom, zoom);
      ctx2.strokeStyle = '#1f2933';
      ctx2.lineWidth = 2;
      for (const e of d.edges || []) {
        const a = nodeById(d, e.a), b = nodeById(d, e.b);
        if (!a || !b) continue;
        ctx2.beginPath(); ctx2.moveTo(X(a.x), Y(a.y)); ctx2.lineTo(X(b.x), Y(b.y)); ctx2.stroke();
      }
      if (active.place || active.tool === 'shape') {
        const sx = active.place?.x ?? lx, sy = active.place?.y ?? ly;
        const kind = active.kind || (d.shapes || []).find((s) => s.id === active.id)?.kind;
        if (LABELED_SYMBOLS[kind]) paintLabeled(ctx2, { kind, color: lineColor }, X(sx), Y(sy), symbolSizeMin(kind) / 2 * view.iw * view.s, false, 1);
      }
      ctx2.restore();
      ctx2.beginPath();
      ctx2.arc(cx, cy, R, 0, Math.PI * 2);
      ctx2.lineWidth = 3;
      ctx2.strokeStyle = '#0b7285';
      ctx2.stroke();
      ctx2.beginPath();
      ctx2.moveTo(cx - 8, cy); ctx2.lineTo(cx + 8, cy);
      ctx2.moveTo(cx, cy - 8); ctx2.lineTo(cx, cy + 8);
      ctx2.stroke();
    }
    for (const dim of d.dims || []) paintDimLine(ctx2, X(dim.x1), Y(dim.y1), X(dim.x2), Y(dim.y2), dimCaption(dim), selectedDim === dim.id, z);
    if (active?.tool === 'dim' && active.raw) {
      const far = Math.hypot(active.raw[0] - active.x0, active.raw[1] - active.y0) > 0.01;
      if (far) {
        const sug = suggestMeters(doc, active.x0, active.y0, active.raw[0], active.raw[1]);
        paintDimLine(ctx2, X(active.x0), Y(active.y0), X(active.raw[0]), Y(active.raw[1]), sug == null ? '' : `ca. ${fmtNum(sug)} m`, false, z);
      }
    }
    for (const m of d.markers || []) paintMarkerDot(ctx2, X(m.x), Y(m.y), m.n, selectedMarker === m.id, z);
    if (active?.tool === 'arrow' && active.raw) {
      const far = Math.hypot(active.raw[0] - active.x0, active.raw[1] - active.y0) > 0.01;
      if (far) paintArrow(ctx2, X(active.x0), Y(active.y0), X(active.raw[0]), Y(active.raw[1]), { color: lineColor, dash: false, lw: 4 * z, z });
    }
    ctx2.textAlign = 'center';
    const vorlageEd = vorlageLage(ctx2, d, X, Y, 15 * z, 16 * z, z);
    if (vorlageEd) {
      ctx2.textBaseline = 'alphabetic';
      for (const f of vorlageEd.flaechen) {
        ctx2.font = `700 ${f.font || 16 * z}px sans-serif`;
        ctx2.fillStyle = 'rgba(255,255,255,.94)';
        ctx2.fillRect(f.x - f.w / 2, f.y - f.h / 2, f.w, f.h);
        ctx2.fillStyle = f.ok ? '#0b7285' : '#c92a2a';
        ctx2.fillText(f.text, f.x, f.y + (f.font || 16 * z) * 0.35);
      }
    } else if (!d.skipFaces) for (const f of evaluateFaces(d)) {
      if (!f.text) continue;
      ctx2.font = `700 ${16 * z}px sans-serif`;
      const tw = ctx2.measureText(f.text).width + 16 * z;
      const left = Math.min(X(0), X(1)), right = Math.max(X(0), X(1));
      const top = Math.min(Y(0), Y(1)), bottom = Math.max(Y(0), Y(1));
      const x = Math.max(left + tw / 2 + 4, Math.min(right - tw / 2 - 4, X(f.x)));
      const y = Math.max(top + 20 * z, Math.min(bottom - 8 * z, Y(f.y)));
      ctx2.fillStyle = 'rgba(255,255,255,.94)';
      ctx2.fillRect(x - tw / 2, y - 16 * z, tw, 28 * z);
      ctx2.fillStyle = f.ok ? '#0b7285' : '#c92a2a';
      ctx2.fillText(f.text, x, y + 5 * z);
    }
    if (active?.tool === 'line' && active.angled?.right && active.start) {
      ctx2.fillStyle = '#2b8a3e'; ctx2.font = `700 ${16 * z}px sans-serif`; ctx2.textAlign = 'left';
      ctx2.fillText('∟', X(active.start.x) + 8 * z, Y(active.start.y) - 8 * z);
    }
    paintLegend(ctx2, d, X(0), Y(0), Math.max(1, X(1) - X(0)), Math.max(1, Y(1) - Y(0)), z);
    const sheetW = Math.max(1, X(1) - X(0));
    paintAttribution(ctx2, d.attribution, X(1) - 14, Y(1) - 8, Math.max(12, 13 * z), sheetW - 28);
    paintFaceLocks(ctx2, d, X, Y, z);
  }
  function hitHandle(p) {
    if (!selectedEdge) return null;
    const e = edgeById(doc, selectedEdge);
    if (!e) return null;
    const r = radiusNorm() * 1.8;
    for (const end of ['a', 'b']) {
      const n = nodeById(doc, e[end]);
      if (n && Math.hypot(n.x - p[0], n.y - p[1]) <= r) return { nodeId: n.id, end, edge: e };
    }
    return null;
  }
  function hitEdge(p, reach = 28, opts = {}) {
    const limit = px(reach);
    const scored = [];
    for (const e of doc.edges) {
      if (e.fixed) continue;
      const a = nodeById(doc, e.a), b = nodeById(doc, e.b);
      if (!a || !b) continue;
      const d = pointSeg(p[0], p[1], a, b);
      if (d <= limit) scored.push({ e, d, len: Math.hypot(b.x - a.x, b.y - a.y) });
    }
    if (!scored.length) return null;
    scored.sort((a, b) => a.d - b.d || a.len - b.len);
    if (opts.preferShort) {
      const near = scored.filter((s) => s.d <= scored[0].d + px(12));
      near.sort((a, b) => a.len - b.len || a.d - b.d);
      return near[0].e;
    }
    return scored[0].e;
  }
  function pointSeg(px, py, a, b) {
    const dx = b.x - a.x, dy = b.y - a.y, l2 = dx * dx + dy * dy || 1;
    let t = ((px - a.x) * dx + (py - a.y) * dy) / l2;
    t = Math.max(0, Math.min(1, t));
    return Math.hypot(px - (a.x + t * dx), py - (a.y + t * dy));
  }
  function hitNode(p) {
    let best = null, bd = radiusNorm();
    for (const n of doc.nodes) { const d = Math.hypot(n.x - p[0], n.y - p[1]); if (d < bd) { bd = d; best = n; } }
    return best;
  }
  function textWidthPx(text, z) {
    ctx.font = `700 ${18 * (z || 1)}px sans-serif`;
    return ctx.measureText(text || '').width + 14 * (z || 1);
  }
  function textGripNorm(t) {
    const z = userZoom || 1;
    const ang = uprightAngle(t.ang || 0);
    const dist = textWidthPx(t.text, z) + 18 * z;
    const iw = view.iw * view.s || 1, ih = view.ih * view.s || 1;
    return [t.x + Math.cos(ang) * dist / iw, t.y + Math.sin(ang) * dist / ih];
  }
  function hitTextGrip(p) {
    const t = (doc.texts || []).find((x) => x.id === selectedText);
    if (!t) return null;
    const g = textGripNorm(t);
    const dx = (p[0] - g[0]) * (pxPerNorm() || 1);
    const dy = (p[1] - g[1]) * (pxPerNormY() || 1);
    return Math.hypot(dx, dy) <= 22 ? t : null;
  }
  function hitText(p) {
    const z = userZoom || 1;
    const kx = pxPerNorm() || 1, ky = pxPerNormY() || 1;
    let best = null, bd = Infinity;
    for (const t of doc.texts || []) {
      const ang = uprightAngle(t.ang || 0);
      const dx = (p[0] - t.x) * kx, dy = (p[1] - t.y) * ky;
      const c = Math.cos(-ang), s = Math.sin(-ang);
      const lx = dx * c - dy * s, ly = dx * s + dy * c;
      const tw = Math.max(44, textWidthPx(t.text, z));
      if (lx >= -22 && lx <= tw && ly >= -44 && ly <= 22) {
        const d = Math.hypot(lx, ly);
        if (d < bd) { bd = d; best = t; }
      }
    }
    return best;
  }
  function angleGuides(nx, ny) {
    const iw = view.iw || 1, ih = view.ih || 1;
    const out = [];
    for (const e of doc.edges || []) {
      const a = nodeById(doc, e.a), b = nodeById(doc, e.b);
      if (!a || !b || pointSeg(nx, ny, a, b) > 0.14) continue;
      out.push(Math.atan2((b.y - a.y) * ih, (b.x - a.x) * iw));
    }
    for (const s of doc.shapes || []) {
      if (s.kind !== 'arrow') continue;
      if (pointSeg(nx, ny, { x: s.x, y: s.y }, { x: s.x2 ?? s.x, y: s.y2 ?? s.y }) > 0.14) continue;
      out.push(Math.atan2(((s.y2 ?? s.y) - s.y) * ih, ((s.x2 ?? s.x) - s.x) * iw));
    }
    return out;
  }
  function arrowPart(s, p) {
    const kx = pxPerNorm() || 1, ky = pxPerNormY() || 1;
    const ax = s.x * kx, ay = s.y * ky, bx = (s.x2 ?? s.x) * kx, by = (s.y2 ?? s.y) * ky;
    const px0 = p[0] * kx, py0 = p[1] * ky;
    const dx = bx - ax, dy = by - ay, l2 = dx * dx + dy * dy || 1;
    let t = ((px0 - ax) * dx + (py0 - ay) * dy) / l2;
    t = Math.max(0, Math.min(1, t));
    const dist = Math.hypot(px0 - (ax + t * dx), py0 - (ay + t * dy));
    const tip = Math.hypot(px0 - bx, py0 - by);
    const tail = Math.hypot(px0 - ax, py0 - ay);
    if (dist > 22 && tip > 22 && tail > 22) return null;
    if (t >= 0.72) return 'tip';
    if (t <= 0.28) return 'tail';
    return 'shaft';
  }
  function hitLabeledGrip(p) {
    if (!sizeMode) return null;
    const s = (doc.shapes || []).find((x) => x.id === selectedShape && LABELED_KINDS.has(x.kind));
    if (!s) return null;
    const kx = pxPerNorm() || 1;
    const ky = pxPerNormY() || 1;
    const rPx = (s.d || 0.075) / 2 * kx;
    const gx = s.x + (rPx * 0.95) / kx;
    const gy = s.y + (rPx * 0.95) / ky;
    const dist = Math.hypot((p[0] - gx) * kx, (p[1] - gy) * ky);
    return dist <= 28 ? s : null;
  }
  function hitShape(p) {
    const kx = pxPerNorm() || 1;
    const ky = pxPerNormY() || 1;
    let best = null, bd = Infinity;
    for (const s of doc.shapes || []) {
      if (s.kind === 'arrow') {
        if (!arrowPart(s, p)) continue;
        const d = Math.hypot((p[0] - s.x) * kx, (p[1] - s.y) * ky);
        if (d < bd) { bd = d; best = s; }
        continue;
      }
      if (s.kind === 'circle' || s.kind === 'fotopin' || isStamp(s.kind)) {
        const dx = (p[0] - s.x) * kx;
        const dy = (p[1] - s.y) * ky;
        const vis = ((s.d || SYMBOL_LEGACY) / 2) * kx;
        const reach = Math.max(vis + 8, isStamp(s.kind) ? 44 : 22);
        const d = Math.hypot(dx, dy);
        if (d <= reach && d < bd) { bd = d; best = s; }
      } else {
        const cx = s.x + (s.w || 0) / 2;
        const cy = s.y + (s.h || 0) / 2;
        const halfW = Math.max((s.w || 0) / 2 + 14 / kx, 22 / kx);
        const halfH = Math.max((s.h || 0) / 2 + 14 / ky, 22 / ky);
        if (Math.abs(p[0] - cx) <= halfW && Math.abs(p[1] - cy) <= halfH) {
          const d = Math.hypot((p[0] - cx) * kx, (p[1] - cy) * ky);
          if (d < bd) { bd = d; best = s; }
        }
      }
    }
    return best;
  }
  function placeSymbolPoint(x, y) {
    let px0 = x, py0 = y;
    if (symbolSnap) {
      const hit = snapSymbolPoint(doc, x, y, px(22));
      if (hit) { px0 = hit.x; py0 = hit.y; }
    }
    return { x: clamp(px0), y: clamp(py0) };
  }
  function innen(x, y, d) {
    const r = Math.max(0.012, (+d || 0.04) / 2);
    return { x: Math.max(r, Math.min(1 - r, x)), y: Math.max(r, Math.min(1 - r, y)) };
  }
  function symbolAt(kind, x, y) {
    const box = symbolBox(view.iw || img.naturalWidth || img.width || 1000, view.ih || img.naturalHeight || img.height || 1400);
    if (LABELED_SYMBOLS[kind]) {
      const spec = LABELED_SYMBOLS[kind];
      const d = symbolSizeMin(kind);
      const spot = innen(x, y, d);
      return { kind, x: spot.x, y: spot.y, d, text: spec.label, color: spec.color || lineColor, symbol: true };
    }
    if (ICON_KINDS.has(kind)) {
      const d = Math.max(box.d * 6, 0.14);
      const spot = innen(x, y, d);
      return { kind, x: spot.x, y: spot.y, d, color: lineColor, symbol: true };
    }
    if (kind === 'circle') return { kind: 'circle', x: clamp(x), y: clamp(y), d: box.d, w: box.w, h: box.h, color: lineColor, dash: false, symbol: true };
    const left = Math.max(0, Math.min(1 - box.w, x - box.w / 2));
    const top = Math.max(0, Math.min(1 - box.h, y - box.h / 2));
    return { kind: 'rect', x: left, y: top, w: box.w, h: box.h, d: box.d, color: lineColor, dash: false, symbol: true };
  }
  function hitFace(p) {
    if (doc.skipFaces) return null;
    let best = null, bd = radiusNorm() * 1.8;
    for (const f of evaluateFaces(doc)) { const d = Math.hypot(f.x - p[0], f.y - p[1]); if (d < bd) { bd = d; best = f; } }
    return best;
  }
  function hitAngle(p) {
    const dn = 14 / ((view.iw * view.s) || 1);
    for (const n of doc.nodes) {
      if (!(doc.rights || []).some((r) => r.node === n.id)) continue;
      if (Math.hypot(p[0] - (n.x + dn), p[1] - (n.y - dn)) < dn * 1.2) return n;
    }
    return null;
  }
  function hatZeichnung(d) {
    return !!((d.edges || []).length || (d.strokes || []).length || (d.texts || []).length || (d.shapes || []).length || (d.dims || []).length || (d.markers || []).length);
  }
  function hitDim(p) {
    let best = null, bd = px(28);
    for (const d of doc.dims || []) {
      const dist = pointSeg(p[0], p[1], { x: d.x1, y: d.y1 }, { x: d.x2, y: d.y2 });
      if (dist < bd) { bd = dist; best = d; }
    }
    return best;
  }
  function hitMarker(p) {
    const r = 26 / (pxPerNorm() || 1);
    for (const m of [...(doc.markers || [])].reverse()) {
      if (Math.hypot(m.x - p[0], m.y - p[1]) <= r) return m;
    }
    return null;
  }
  function hitStroke(p) {
    let best = null, bd = px(22);
    for (const s of doc.strokes || []) {
      const pts = s.points || [];
      for (let i = 1; i < pts.length; i++) {
        const dist = pointSeg(p[0], p[1], { x: pts[i - 1][0], y: pts[i - 1][1] }, { x: pts[i][0], y: pts[i][1] });
        if (dist < bd) { bd = dist; best = s; }
      }
    }
    return best;
  }
  function viewCenter() {
    const nx = (canvas.width / 2 - view.ox) / ((view.iw * view.s) || 1);
    const ny = (canvas.height / 2 - view.oy) / ((view.ih * view.s) || 1);
    return [Math.max(0.08, Math.min(0.92, nx)), Math.max(0.08, Math.min(0.92, ny))];
  }
  function rememberInk() {
    try { localStorage.setItem('baudoku-ink', JSON.stringify({ width: pen.width })); } catch { /* Speicher voll oder gesperrt */ }
  }
  function clearPick() {
    selectedEdge = null;
    selectedNode = null;
    selectedText = null;
    selectedShape = null;
    selectedDim = null;
    selectedMarker = null;
    selectedStroke = null;
    detail = null;
    sizeMode = false;
  }
  async function persist() {
    const strokes = legacyStrokes(doc);
    if (photo) { photo.markup = { ...(photo.markup || {}), doc, hidePhoto, strokes }; await db.put('photos', photo); }
    if (sheet) { sheet.doc = doc; sheet.strokes = strokes; sheet.updated = Date.now(); await db.put('sheets', sheet); }
    if (sketch) { sketch.doc = doc; sketch.updated = Date.now(); await db.put('sketches', sketch); }
  }
  async function vorhandeneZeichnung() {
    if (!photo) return null;
    if (photo.source === 'drawing') return photo;
    if (photo.markup?.exportId) {
      const verknuepft = await db.get('photos', photo.markup.exportId);
      if (verknuepft && verknuepft.projectId === photo.projectId && verknuepft.source === 'drawing') return verknuepft;
    }
    const alle = await db.byProject('photos', photo.projectId);
    const treffer = alle.filter((p) => p.source === 'drawing' && p.sourcePhotoId === photo.id);
    treffer.sort((a, b) => (b.time || 0) - (a.time || 0));
    return treffer[0] || null;
  }
  async function brennzeichnung() {
    const canvas = renderDoc(img, doc, { hidePhoto, max: 2000 });
    const bild = await canvasToBlob(canvas, 'image/jpeg', 0.9);
    const klein = renderDoc(img, doc, { hidePhoto, max: 480 });
    const thumb = await canvasToBlob(klein, 'image/jpeg', 0.75);
    return { canvas, bild, thumb };
  }
  async function legeFotoAn(bild, thumb, canvas, sourceId) {
    const kopie = {
      id: uid(), projectId: photo.projectId, created: Date.now(), time: Date.now(), timeKind: 'capture',
      lat: photo.lat ?? null, lon: photo.lon ?? null, acc: photo.acc ?? null, address: photo.address || '',
      source: 'drawing', sourcePhotoId: sourceId, caption: zeichnungBeschriftung(photo.caption),
      original: bild, stamped: bild, thumb, width: canvas.width, height: canvas.height, measure: emptyMeasure(),
    };
    await db.put('photos', kopie);
    return kopie;
  }
  async function veroeffentlicheFoto() {
    if (!photo || !hatZeichnung(doc)) return { art: 'leer' };
    const bestehend = await vorhandeneZeichnung();
    let art = 'neu';
    if (bestehend) {
      art = await modal({
        title: 'Zeichnung speichern',
        html: '<p>Für dieses Foto gibt es schon eine Zeichnung. Die bestehende Kopie bleibt, bis du dich entscheidest.</p>',
        stack: true,
        buttons: [
          { label: 'Vorhandene Zeichnung aktualisieren', value: 'update', cls: 'primary' },
          { label: 'Als neues Foto speichern', value: 'neu' },
          { label: 'Abbrechen', value: null },
        ],
      });
      if (!art) return { art: 'abbruch' };
    }
    const { canvas, bild, thumb } = await brennzeichnung();
    if (art === 'update') {
      const titel = bestehend.id === photo.id ? (photo.caption || 'Zeichnung') : zeichnungBeschriftung(photo.caption);
      Object.assign(bestehend, {
        time: Date.now(), caption: titel, original: bild, stamped: bild, thumb,
        width: canvas.width, height: canvas.height, source: 'drawing',
        sourcePhotoId: bestehend.sourcePhotoId || photo.sourcePhotoId || photo.id,
      });
      await db.put('photos', bestehend);
      if (bestehend.id !== photo.id) {
        photo.markup = { ...(photo.markup || {}), doc, hidePhoto, strokes: legacyStrokes(doc), exportId: bestehend.id };
        await db.put('photos', photo);
      }
      return { art: 'update', kopie: bestehend };
    }
    const quelle = photo.source === 'drawing' ? (photo.sourcePhotoId || photo.id) : photo.id;
    const kopie = await legeFotoAn(bild, thumb, canvas, quelle);
    if (photo.source !== 'drawing' && !photo.markup?.exportId) {
      photo.markup = { ...(photo.markup || {}), doc, hidePhoto, strokes: legacyStrokes(doc), exportId: kopie.id };
      await db.put('photos', photo);
    }
    return { art: 'neu', kopie };
  }
  function rememberUndo(snapshot) {
    undo.push(snapshot);
    if (undo.length > 40) undo.shift();
    redo = [];
    merkeVerlauf();
  }
  async function commit(next) {
    rememberUndo(clone(doc));
    doc = next;
    await persist();
    paint();
  }
  function openForm(mode, value) {
    const gen = ++formGen;
    form.hidden = false;
    const namen = el.querySelector('#lineNames');
    if (namen) namen.hidden = true;
    form.dataset.mode = mode;
    input.value = value || '';
    const decimal = mode === 'measure' || mode === 'dim';
    input.inputMode = decimal ? 'decimal' : 'text';
    input.setAttribute('inputmode', decimal ? 'decimal' : 'text');
    input.placeholder = mode === 'dim' ? 'z. B. 3,45' : mode === 'marker' ? 'Kurze Notiz' : '';
    unit.hidden = !decimal;
    const fav = el.querySelector('#drawFav');
    if (fav) {
      fav.hidden = mode !== 'line-name' && mode !== 'arrow-text';
      const box = el.querySelector('#drawFavBox');
      if (box) box.checked = false;
    }
    el.querySelector('#drawDel').hidden = mode === 'measure' || mode === 'dim' ? !(selectedEdge || selectedDim) : !(selectedText || selectedMarker);
    setTimeout(() => { if (gen === formGen && !form.hidden) { input.focus(); input.select?.(); } }, 30);
  }
  form.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const gen = formGen;
    if (form.dataset.mode === 'dim' && selectedDim) {
      const n = parseNum(input.value);
      if (input.value.trim() && !isFinite(n)) { msg = 'Maß ungültig. Komma ist erlaubt, z. B. 3,45.'; paint(); return; }
      const dim = (doc.dims || []).find((d) => d.id === selectedDim);
      const typed = input.value.trim();
      const suggested = form.dataset.suggest || '';
      const same = typed && suggested && parseNum(typed) === parseNum(suggested);
      let value = typed ? n : null;
      let approx = !!(same && form.dataset.approx === '1');
      if (!typed && dim && doc.scale) {
        value = suggestMeters(doc, dim.x1, dim.y1, dim.x2, dim.y2);
        approx = value != null;
      }
      msg = '';
      await commit(patchDim(doc, selectedDim, { value, unit: unit.value, approx }));
    } else if (form.dataset.mode === 'marker' && selectedMarker) {
      await commit(patchMarker(doc, selectedMarker, { note: input.value.trim() }));
    } else if (form.dataset.mode === 'measure' && selectedEdge) {
      if (edgeById(doc, selectedEdge)?.fixed) { msg = 'Diese Fläche ist fixiert.'; paint(); return; }
      const n = parseNum(input.value);
      if (input.value.trim() && !isFinite(n)) { msg = 'Maß ungültig. Komma ist erlaubt, z. B. 8,50.'; paint(); return; }
      msg = '';
      await commit(setMeasure(doc, selectedEdge, input.value.trim() ? n : null, unit.value));
      await refreshArea();
    } else if (form.dataset.mode === 'text-new') {
      const p = JSON.parse(form.dataset.pos || '[0.5,0.5]');
      if (input.value.trim()) await commit(addText(doc, p[0], p[1], input.value.trim()));
    } else if (form.dataset.mode === 'text-edit' && selectedText) {
      await commit(input.value.trim() ? editText(doc, selectedText, input.value.trim()) : deleteText(doc, selectedText));
    } else if (form.dataset.mode === 'arrow-text' && selectedShape) {
      const t = input.value.trim();
      if (t && el.querySelector('#drawFavBox')?.checked) addFavorite(localStorage, t);
      await commit(patchShape(doc, selectedShape, { text: t }));
    } else if (form.dataset.mode === 'line-name' && selectedEdge) {
      const t = input.value.trim();
      if (t && el.querySelector('#drawFavBox')?.checked) addFavorite(localStorage, t);
      await commit(setEdgeName(doc, selectedEdge, t));
    }
    if (gen === formGen) form.hidden = true;
  });
  el.querySelector('#drawDel').onclick = async () => {
    if (selectedText && form.dataset.mode !== 'marker' && form.dataset.mode !== 'dim') { await commit(deleteText(doc, selectedText)); selectedText = null; form.hidden = true; return; }
    if (selectedMarker) { await commit(deleteMarker(doc, selectedMarker)); selectedMarker = null; form.hidden = true; return; }
    if (selectedDim) { await commit(deleteDim(doc, selectedDim)); selectedDim = null; form.hidden = true; }
  };

  function placeEnd(start, x, y, free) {
    const snap = snapOn ? snapTarget(doc, x, y, radiusNorm()) : null;
    if (snap) return { end: snap, angled: null, mark: snap };
    if (free || !snapOn) return { end: { x, y }, angled: null, mark: null };
    const angled = angleSnap(doc, start, x, y, undefined, { diagonals: true });
    if (angled) return { end: { x: angled.x, y: angled.y }, angled, mark: { x: angled.x, y: angled.y, kind: 'angle' } };
    return { end: { x, y }, angled: null, mark: null };
  }
  function beginLengthDrag(act, info) {
    if (!info || !act.grab) return;
    const moving = act.grab;
    act.tool = 'dragend';
    act.edgeId = info.e.id;
    act.nodeId = moving.id;
    act.free = !!info.e.free;
    act.fixed = { x: info.o.x, y: info.o.y, nodeId: info.o.id };
    act.origin = Math.atan2(moving.y - info.o.y, moving.x - info.o.x);
    act.x = act.x0;
    act.y = act.y0;
    act.moved = false;
    act.pos = null;
    act.split = isSplitNode(doc, moving.id);
    selectedEdge = info.e.id;
  }
  function updateLengthDrag(act, p) {
    if (cssDist(act.x0, act.y0, p[0], p[1]) > 12) act.moved = true;
    if (!act.moved) return;
    if (act.split) { act.pos = { x: p[0], y: p[1] }; paint(); return; }
    act.pos = constrainEndpoint(doc, { nodeId: act.nodeId, fixed: act.fixed, origin: act.origin, x: p[0], y: p[1], free: act.free, radius: px(28), lock: true });
    const e = edgeById(doc, act.edgeId);
    const len = Math.hypot(act.pos.x - act.fixed.x, act.pos.y - act.fixed.y);
    msg = e?.measure ? `Maß bleibt ${fmtNum(e.measure.value)} ${e.measure.unit || 'm'} · Länge ${fmtNum(len)}` : `Länge ${fmtNum(len)}`;
    showSnap(act.pos.snap || null);
    paint();
  }
  canvas.addEventListener('pointerdown', (ev) => {
    if (ev.button != null && ev.button !== 0) return;
    ev.preventDefault();
    try { canvas.setPointerCapture(ev.pointerId); } catch (e) { /* Test-Events */ }
    pointers.set(ev.pointerId, { x: ev.clientX, y: ev.clientY });
    if (schieben && pointers.size < 2) {
      active = { tool: 'pan', x: ev.clientX, y: ev.clientY, ox: view.ox, oy: view.oy };
      return;
    }
    if (pointers.size >= 2) { if (active?.stamp) return; beginPinch(); return; }
    if (hands === 'hold' || hands === 'pinch') return;
    hands = 'draw';
    const p = norm(ev);
    if (split) {
      const hit = projectSplit(p);
      if (hit && hit.dist <= 36) {
        let index = split.points.findIndex((tt) => Math.abs(tt - hit.t) < 0.04);
        if (index < 0) {
          const t = snapSplit(hit.t, -1);
          split.points.push(t);
          split.points.sort((a, b) => a - b);
          index = split.points.indexOf(t);
        }
        active = { tool: 'splitmove', index };
        split.loupe = { x: hit.x, y: hit.y };
        down = { x: ev.clientX, y: ev.clientY, line: null, shape: null, text: null };
        paint();
        return;
      }
      down = { x: ev.clientX, y: ev.clientY, line: null, shape: null, text: null };
      return;
    }
    down = { x: ev.clientX, y: ev.clientY, line: null, shape: null, text: null };
    const sizeGrip = hitLabeledGrip(p);
    if (sizeGrip) {
      selectedShape = sizeGrip.id;
      selectedEdge = null;
      selectedText = null;
      detail = 'shape';
      active = { tool: 'shapesize', id: sizeGrip.id, x0: p[0], y0: p[1], od: sizeGrip.d || 0.075, moved: false, origin: clone(doc) };
      paint();
      return;
    }
    const grip = hitTextGrip(p);
    if (grip) {
      selectedText = grip.id;
      selectedEdge = null;
      selectedShape = null;
      active = { tool: 'spin', id: grip.id, x0: p[0], y0: p[1], moved: false, origin: clone(doc) };
      return;
    }
    down = { x: ev.clientX, y: ev.clientY, line: hitEdge(p), shape: hitShape(p), text: hitText(p) };
    if (tool === 'fotopin') {
      active = { tool: 'fotopin', x0: p[0], y0: p[1] };
      return;
    }
    if (tool === 'erase') {
      const shape = hitShape(p);
      const shapeNear = shape && (isStamp(shape.kind) || shape.kind === 'fotopin') ? shape : null;
      const e = shapeNear ? null : hitEdge(p, 48);
      const stroke = e || shapeNear ? null : hitStroke(p);
      active = { tool: 'erase', hit: e?.id || shapeNear?.id || stroke?.id || null, kind: e ? 'edge' : shapeNear ? 'shape' : stroke ? 'stroke' : null, x0: p[0], y0: p[1], raw: [p[0], p[1]] };
      selectedEdge = e?.id || null;
      selectedShape = shapeNear?.id || null;
      selectedStroke = stroke?.id || null;
      selectedText = null;
      selectedNode = null;
      detail = shapeNear ? 'shape' : null;
      if (!e && !shapeNear && !stroke) msg = eraseRun ? 'Nichts an dieser Stelle.' : 'Linie oder Symbol antippen, dann den roten Knopf.';
      paint();
      return;
    }
    const t = hitText(p);
    const shapeHit = hitShape(p);
    const grabShape = (s) => {
      if (s.id !== selectedShape) sizeMode = false;
      selectedShape = s.id;
      selectedEdge = null;
      selectedText = null;
      selectedDim = null;
      selectedMarker = null;
      selectedStroke = null;
      const stamp = isStamp(s.kind);
      draggingSymbol = stamp;
      canvas.style.touchAction = 'none';
      active = { tool: 'shape', id: s.id, kind: s.kind, stamp, mode: s.kind === 'arrow' ? (arrowPart(s, p) || 'shaft') : 'move', x: p[0], y: p[1], x0: p[0], y0: p[1], ox: s.x, oy: s.y, ox2: s.x2, oy2: s.y2, moved: false, origin: clone(doc) };
      paint();
    };
    if (tool === 'dim') {
      const dim = hitDim(p);
      active = { tool: 'dim', x0: p[0], y0: p[1], raw: [p[0], p[1]], hit: dim?.id || null };
      return;
    }
    if (tool === 'marker') {
      const hit = hitMarker(p);
      if (hit) {
        clearPick();
        selectedMarker = hit.id;
        openForm('marker', hit.note || '');
        paint();
        return;
      }
      const next = addMarker(doc, p[0], p[1], '');
      const id = next.markers[next.markers.length - 1].id;
      commit(next).then(() => {
        selectedMarker = id;
        openForm('marker', '');
        paint();
      });
      return;
    }
    if (isStamp(tool)) {
      if (shapeHit) { grabShape(shapeHit); return; }
      active = { tool: 'symbol', kind: tool, x0: p[0], y0: p[1], raw: [p[0], p[1]] };
      return;
    }
    if (tool === 'rect' || tool === 'circle' || tool === 'arrow') {
      if (shapeHit) { grabShape(shapeHit); return; }
      if (tool === 'arrow') { active = { tool: 'arrow', x0: p[0], y0: p[1], raw: [p[0], p[1]] }; return; }
      active = { tool: 'symbol', kind: tool, x0: p[0], y0: p[1], raw: [p[0], p[1]] };
      return;
    }
    if (t && tool !== 'measure') {
      selectedText = t.id;
      selectedEdge = null;
      selectedShape = null;
      active = { tool: 'text', id: t.id, x: p[0], y: p[1], x0: p[0], y0: p[1], moved: false, origin: clone(doc) };
      return;
    }
    if (shapeHit && tool !== 'pen' && tool !== 'measure') { grabShape(shapeHit); return; }
    if (tool === 'measure') {
      if (!form.hidden && form.dataset.mode === 'measure') return;
      const e = hitEdge(p, 44, { preferShort: true });
      if (arm && e && e.id !== arm) {
        const next = setParallel(doc, arm, e.id);
        arm = null;
        selectedEdge = e.id;
        commit(next).then(() => refreshArea());
        return;
      }
      selectedEdge = e ? e.id : null;
      detail = null;
      if (!e) { selectedShape = null; selectedText = null; }
      if (e) { unit.value = e.measure?.unit || 'm'; openForm('measure', e.measure ? String(e.measure.value).replace('.', ',') : ''); }
      paint();
      return;
    }
    if (tool === 'text') {
      selectedText = null; form.dataset.pos = JSON.stringify(p); openForm('text-new', '');
      return;
    }
    if (tool === 'lock') {
      const cycle = cycleAt(doc, p[0], p[1]);
      if (!cycle) { msg = 'Keine geschlossene Fläche an dieser Stelle.'; paint(); return; }
      const fest = cycleIsFixed(doc, cycle.nodes);
      commit(setCycleFixed(doc, cycle.nodes, !fest)).then(() => {
        clearPick();
        msg = fest ? 'Fixierung gelöst. Die Linien lassen sich wieder ändern.' : 'Fläche fixiert. Die Linien bleiben stehen.';
        paint();
      });
      return;
    }
    const face = (tool === 'pen' || tool === 'line' || tool === 'free' || isStamp(tool)) ? null : hitFace(p);
    if (face) {
      active = { tool: 'face', sig: face.sig, x: p[0], y: p[1], dx: 0, dy: 0, moved: false, pole: { x: face.x, y: face.y } };
      const evu = face.ev;
      ann = evu.edgeNotes || [];
      msg = (evu.steps || [face.text]).join('\n');
      paint();
      return;
    }
    const glyph = hitAngle(p);
    if (glyph && tool !== 'line' && tool !== 'free') { active = { tool: 'angle', nodeId: glyph.id }; return; }
    if (tool === 'edit') {
      const dim = hitDim(p);
      if (dim) {
        clearPick();
        selectedDim = dim.id;
        detail = 'dim';
        active = { tool: 'movedim', id: dim.id, x: p[0], y: p[1], x0: p[0], y0: p[1], ox1: dim.x1, oy1: dim.y1, ox2: dim.x2, oy2: dim.y2, moved: false, origin: clone(doc) };
        paint();
        return;
      }
      const marker = hitMarker(p);
      if (marker) {
        clearPick();
        selectedMarker = marker.id;
        detail = 'marker';
        active = { tool: 'movemarker', id: marker.id, x: p[0], y: p[1], x0: p[0], y0: p[1], ox: marker.x, oy: marker.y, moved: false, origin: clone(doc) };
        paint();
        return;
      }
      const stroke = hitStroke(p);
      if (stroke && !hitEdge(p)) {
        clearPick();
        selectedStroke = stroke.id;
        detail = 'stroke';
        active = { tool: 'movestroke', id: stroke.id, x: p[0], y: p[1], x0: p[0], y0: p[1], moved: false, origin: clone(doc) };
        paint();
        return;
      }
      const grab = nearestNode(p, 30);
      const edge = hitEdge(p);
      if (grab && !nodeFixed(doc, grab.id)) {
        active = { tool: 'editwait', grab, x0: p[0], y0: p[1], raw: [p[0], p[1]], hitEdge: edge?.id || null };
        return;
      }
      selectedEdge = edge?.id || null;
      selectedNode = null;
      if (!edge) { detail = null; selectedShape = null; selectedText = null; }
      paint();
      return;
    }
    if (tool === 'pen') active = { tool: 'pen', points: [p] };
    else if (tool === 'line' || tool === 'free') {
      let grab = nearestNode(p, 30);
      if (grab && nodeFixed(doc, grab.id)) grab = null;
      const snap = snapTarget(doc, p[0], p[1], radiusNorm());
      const start = snap || { x: p[0], y: p[1] };
      active = { tool, start, end: start, angled: null, x0: p[0], y0: p[1], raw: [p[0], p[1]], grab, hitEdge: hitEdge(p)?.id || null, decided: null };
      showSnap(snap);
    } else if (tool === 'area') {
      const n = hitNode(p);
      const e = n ? null : hitEdge(p);
      if (n && !nodeFixed(doc, n.id)) { selectedNode = n.id; active = { tool: 'movenode', id: n.id, x: p[0], y: p[1], nx: n.x, ny: n.y, moved: false }; }
      else if (e) { selectedEdge = e.id; active = { tool: 'moveedge', id: e.id, x: p[0], y: p[1], dx: 0, dy: 0, moved: false }; }
      else {
        const hit = faceEvalAt(doc, p[0], p[1]);
        if (!hit) msg = 'Keine geschlossene Fläche an dieser Stelle.';
        else {
          ann = hit.ev.edgeNotes || [];
          const info = el.querySelector('#faceInfo');
          if (info) {
            info.hidden = false;
            info.textContent = hit.ev.steps.join(' · ');
          }
          msg = '';
        }
        paint();
      }
    }
  });
  canvas.addEventListener('pointermove', (ev) => {
    if (pointers.has(ev.pointerId)) pointers.set(ev.pointerId, { x: ev.clientX, y: ev.clientY });
    if ((hands === 'pinch' || pointers.size >= 2) && !active?.stamp) {
      if (hands !== 'pinch') beginPinch();
      else pinchApply();
      return;
    }
    if (active?.tool === 'pan') {
      const r = canvas.getBoundingClientRect();
      const kx = canvas.width / (r.width || 1);
      const ky = canvas.height / (r.height || 1);
      view.ox = active.ox + (ev.clientX - active.x) * kx;
      view.oy = active.oy + (ev.clientY - active.y) * ky;
      clampView();
      paint();
      return;
    }
    if (hands === 'hold' || !active) return;
    const p = norm(ev);
    if (active.tool === 'splitmove' && split) {
      const hit = projectSplit(p);
      if (hit) {
        split.points[active.index] = snapSplit(hit.t, active.index);
        split.loupe = { x: hit.x, y: hit.y };
      }
      paint();
      return;
    }
    if (active.tool === 'pen') {
      const last = active.points[active.points.length - 1];
      if (Math.hypot(p[0] - last[0], p[1] - last[1]) > 0.004) active.points.push(p);
      paint();
    } else if (active.tool === 'editwait') {
      active.raw = [p[0], p[1]];
      if (cssDist(active.x0, active.y0, p[0], p[1]) > 12) beginLengthDrag(active, bestEdge(active.grab, p, Math.PI));
      if (active.tool === 'dragend') updateLengthDrag(active, p);
    } else if (active.tool === 'erase') {
      active.raw = [p[0], p[1]];
    } else if (active.tool === 'symbol') {
      active.raw = [p[0], p[1]];
      const dragged = cssDist(active.x0, active.y0, p[0], p[1]) > 14;
      const y = dragged ? p[1] - px(46) : active.y0;
      const x = dragged ? p[0] : active.x0;
      active.place = placeSymbolPoint(x, y);
      active.loupe = dragged ? active.place : null;
      paint();
    } else if (active.tool === 'line' || active.tool === 'free') {
      active.raw = [p[0], p[1]];
      if (!active.decided && active.grab && cssDist(active.x0, active.y0, p[0], p[1]) > 12) {
        const info = bestEdge(active.grab, p, 24 * Math.PI / 180);
        if (info) beginLengthDrag(active, info);
        else active.decided = 'draw';
      }
      if (active.tool === 'dragend') { updateLengthDrag(active, p); return; }
      const placed = placeEnd(active.start, p[0], p[1], active.tool === 'free');
      active.end = placed.end;
      active.angled = placed.angled;
      showSnap(placed.mark);
      paint();
    } else if (active.tool === 'spin') {
      if (cssDist(active.x0, active.y0, p[0], p[1]) > 6) {
        if (!active.moved && active.origin) rememberUndo(active.origin);
        active.moved = true;
      }
      if (active.moved) {
        const t = (doc.texts || []).find((x) => x.id === active.id);
        if (t) {
          const iw = view.iw || 1, ih = view.ih || 1;
          const raw = Math.atan2((p[1] - t.y) * ih, (p[0] - t.x) * iw);
          t.ang = snapAngle(raw, angleGuides(t.x, t.y));
        }
        paint();
      }
    } else if (active.tool === 'text') {
      if (cssDist(active.x0, active.y0, p[0], p[1]) > 12) {
        if (!active.moved && active.origin) rememberUndo(active.origin);
        active.moved = true;
      }
      if (active.moved) { doc = moveText(doc, active.id, p[0], p[1]); paint(); }
    } else if (active.tool === 'shapesize') {
      if (cssDist(active.x0, active.y0, p[0], p[1]) > 6) {
        if (!active.moved && active.origin) rememberUndo(active.origin);
        active.moved = true;
      }
      if (active.moved) {
        const s = (doc.shapes || []).find((x) => x.id === active.id);
        const kx = pxPerNorm() || 1;
        if (s) {
          const dist = Math.hypot((p[0] - s.x) * kx, (p[1] - s.y) * (pxPerNormY() || 1));
          s.d = clampSymbolSize((dist / kx) * 1.5, s.kind);
        }
        paint();
      }
    } else if (active.tool === 'shape') {
      const s = (doc.shapes || []).find((x) => x.id === active.id);
      if (s && active.stamp) {
        if (!active.moved && active.origin) rememberUndo(active.origin);
        active.moved = true;
        const lift = px(12);
        s.x = clamp(active.ox + (p[0] - active.x));
        s.y = clamp(active.oy + (p[1] - active.y) - lift);
        paint();
      } else if (cssDist(active.x0, active.y0, p[0], p[1]) > 8) {
        if (!active.moved && active.origin) rememberUndo(active.origin);
        active.moved = true;
        if (s) {
          if (active.mode === 'tip') { s.x2 = p[0]; s.y2 = p[1]; }
          else if (active.mode === 'tail') { s.x = p[0]; s.y = p[1]; }
          else {
            s.x = active.ox + (p[0] - active.x);
            s.y = active.oy + (p[1] - active.y);
            if (s.kind === 'arrow') { s.x2 = active.ox2 + (p[0] - active.x); s.y2 = active.oy2 + (p[1] - active.y); }
          }
        }
        paint();
      }
    } else if (active.tool === 'dim') {
      active.raw = [p[0], p[1]];
      paint();
    } else if (active.tool === 'movedim') {
      if (cssDist(active.x0, active.y0, p[0], p[1]) > 8) {
        if (!active.moved && active.origin) rememberUndo(active.origin);
        active.moved = true;
      }
      if (active.moved) {
        const dim = (doc.dims || []).find((d) => d.id === active.id);
        if (dim) {
          const dx = p[0] - active.x, dy = p[1] - active.y;
          dim.x1 = active.ox1 + dx; dim.y1 = active.oy1 + dy;
          dim.x2 = active.ox2 + dx; dim.y2 = active.oy2 + dy;
        }
        paint();
      }
    } else if (active.tool === 'movemarker') {
      if (cssDist(active.x0, active.y0, p[0], p[1]) > 8) {
        if (!active.moved && active.origin) rememberUndo(active.origin);
        active.moved = true;
      }
      if (active.moved) {
        const marker = (doc.markers || []).find((m) => m.id === active.id);
        if (marker) { marker.x = p[0]; marker.y = p[1]; }
        paint();
      }
    } else if (active.tool === 'movestroke') {
      if (cssDist(active.x0, active.y0, p[0], p[1]) > 8) {
        if (!active.moved && active.origin) rememberUndo(active.origin);
        active.moved = true;
      }
      if (active.moved) {
        const base = (active.origin.strokes || []).find((s) => s.id === active.id);
        const stroke = (doc.strokes || []).find((s) => s.id === active.id);
        if (base && stroke) {
          const dx = p[0] - active.x, dy = p[1] - active.y;
          stroke.points = base.points.map((pt) => [pt[0] + dx, pt[1] + dy]);
        }
        paint();
      }
    } else if (active.tool === 'symbol' || active.tool === 'arrow') {
      active.raw = [p[0], p[1]];
      if (active.tool === 'arrow') paint();
    } else if (active.tool === 'face') {
      const dx = p[0] - active.x, dy = p[1] - active.y;
      if (Math.hypot(dx, dy) > 0.012) active.moved = true;
      if (active.moved) { active.dx = dx; active.dy = dy; paint(); }
    } else if (active.tool === 'movenode') {
      if (Math.hypot(p[0] - active.x, p[1] - active.y) > 0.012) active.moved = true;
      if (active.moved) { active.nx = p[0]; active.ny = p[1]; paint(); }
    } else if (active.tool === 'moveedge') {
      const dx = p[0] - active.x, dy = p[1] - active.y;
      if (Math.hypot(dx, dy) > 0.012) active.moved = true;
      if (active.moved) { active.dx = dx; active.dy = dy; paint(); }
    } else if (active.tool === 'dragend') {
      updateLengthDrag(active, p);
    }
  });
  const end = async () => {
    if (!active) return;
    const act = active; active = null; showSnap(null);
    if (act.tool === 'splitmove') {
      if (split) { split.loupe = null; split.points.sort((a, b) => a - b); }
      paint();
    } else if (act.tool === 'pen' && act.points.length >= 2) { doc.pen = pen; await commit(addStroke(doc, act.points, pen)); }
    else if (act.tool === 'editwait') {
      if (cssDist(act.x0, act.y0, act.raw[0], act.raw[1]) <= 12) {
        selectedEdge = act.hitEdge || doc.edges.find((e) => e.a === act.grab.id || e.b === act.grab.id)?.id || null;
        paint();
      }
    } else if (act.tool === 'erase') {
      const moved = cssDist(act.x0, act.y0, act.raw?.[0] ?? act.x0, act.raw?.[1] ?? act.y0) > 14;
      if (!moved && eraseRun && act.hit) {
        if (act.kind === 'stroke') {
          selectedStroke = null;
          await commit(deleteStroke(doc, act.hit));
          msg = 'Linie gelöscht. Weitere antippen oder Rückgängig.';
          paint();
        } else if (act.kind === 'shape') {
          selectedShape = null;
          detail = null;
          await commit(deleteShape(doc, act.hit));
          msg = 'Symbol gelöscht. Rückgängig stellt es wieder her.';
          paint();
        } else if (edgeById(doc, act.hit)) {
          selectedEdge = null;
          detail = null;
          await commit(deleteEdge(doc, act.hit));
          await refreshArea();
          msg = 'Linie gelöscht. Weitere antippen oder Rückgängig.';
          paint();
        } else paint();
      } else paint();
    } else if (act.tool === 'line' || act.tool === 'free') {
      const moved = cssDist(act.x0, act.y0, act.raw[0], act.raw[1]) > 12;
      if (!moved) {
        if (act.hitEdge) selectedEdge = act.hitEdge;
        else { selectedEdge = null; detail = null; selectedShape = null; selectedText = null; }
        paint();
        return;
      }
      const rights = act.tool === 'line' ? rightAtJoin(doc, act.start, act.end) : [];
      if (act.angled?.right) rights.push(act.angled.right);
      const next = addLine(doc, act.start, act.end, { free: act.tool === 'free', rights, color: lineColor, dash: lineDash });
      if (next.edges.length !== doc.edges.length || next.nodes.length !== doc.nodes.length || next.rights.length !== doc.rights.length) {
        await commit(next);
        await refreshArea();
      } else paint();
    }     else if (act.tool === 'text' && act.moved) await persist();
    else if (act.tool === 'spin') { if (act.moved) await persist(); else paint(); }
    else if (act.tool === 'text' && !act.moved) {
      selectedText = act.id;
      const t = (doc.texts || []).find((x) => x.id === act.id);
      if (t) openForm('text-edit', t.text);
      else paint();
    } else if (act.tool === 'dim') {
      const p = act.raw || [act.x0, act.y0];
      const moved = cssDist(act.x0, act.y0, p[0], p[1]) > 12;
      if (!moved) {
        if (act.hit) {
          clearPick();
          selectedDim = act.hit;
          const dim = (doc.dims || []).find((d) => d.id === act.hit);
          if (dim) {
            form.dataset.suggest = dim.value == null ? '' : fmtNum(dim.value);
            form.dataset.approx = dim.approx ? '1' : '';
            unit.value = dim.unit || 'm';
            openForm('dim', form.dataset.suggest);
          }
        }
        paint();
        return;
      }
      const suggested = suggestMeters(doc, act.x0, act.y0, p[0], p[1]);
      const approx = suggested != null;
      const next = addDim(doc, act.x0, act.y0, p[0], p[1], approx ? suggested : null, 'm', approx);
      const id = next.dims[next.dims.length - 1].id;
      await commit(next);
      clearPick();
      selectedDim = id;
      form.dataset.suggest = approx ? fmtNum(suggested) : '';
      form.dataset.approx = approx ? '1' : '';
      unit.value = 'm';
      openForm('dim', form.dataset.suggest);
      msg = approx ? 'Vorschlag als ca. Bestätigen oder einen genauen Wert eintragen.' : 'Maß eintragen, z. B. 3,45 m.';
      paint();
    } else if (act.tool === 'movedim' || act.tool === 'movemarker' || act.tool === 'movestroke') {
      if (act.moved) await persist();
      else if (act.tool === 'movedim') {
        const dim = (doc.dims || []).find((d) => d.id === act.id);
        if (dim) {
          form.dataset.suggest = dim.value == null ? '' : fmtNum(dim.value);
          form.dataset.approx = dim.approx ? '1' : '';
          unit.value = dim.unit || 'm';
          openForm('dim', form.dataset.suggest);
        }
      } else if (act.tool === 'movemarker') {
        const marker = (doc.markers || []).find((m) => m.id === act.id);
        if (marker) openForm('marker', marker.note || '');
      } else paint();
    } else if (act.tool === 'fotopin') {
      await setzeFotoPin(act.x0, act.y0);
    } else if (act.tool === 'shape' && !act.moved && act.kind === 'fotopin') {
      const pin = (doc.shapes || []).find((s) => s.id === act.id);
      oeffneFotoPin(pin);
    } else if (act.tool === 'symbol') {
      const raw = act.raw || [act.x0, act.y0];
      const dragged = cssDist(act.x0, act.y0, raw[0], raw[1]) > 14;
      if (dragged && (act.kind === 'rect' || act.kind === 'circle')) { paint(); return; }
      const spot = act.place || placeSymbolPoint(act.x0, act.y0);
      await commit(addShape(doc, symbolAt(act.kind, spot.x, spot.y)));
      selectedShape = doc.shapes?.[doc.shapes.length - 1]?.id || null;
      selectedEdge = null;
      selectedText = null;
      detail = null;
      sizeMode = false;
    } else if (act.tool === 'arrow') {
      const p = act.raw || [act.x0, act.y0];
      const dragged = cssDist(act.x0, act.y0, p[0], p[1]) > 14;
      let x2 = p[0], y2 = p[1];
      if (!dragged || Math.hypot(x2 - act.x0, y2 - act.y0) < 0.012) {
        const span = arrowSpan(view.iw || 1000, view.ih || 1400);
        x2 = act.x0 + span.dx;
        y2 = act.y0;
        if (x2 > 0.98) x2 = act.x0 - span.dx;
      }
      await commit(addShape(doc, { kind: 'arrow', x: act.x0, y: act.y0, x2, y2, color: lineColor, dash: false }));
      selectedShape = doc.shapes?.[doc.shapes.length - 1]?.id || null;
      selectedEdge = null;
      selectedText = null;
      detail = 'shape';
      paint();
    } else if ((act.tool === 'shape' || act.tool === 'shapesize') && act.moved) {
      draggingSymbol = false;
      await persist();
    }
    else if (act.tool === 'face' && act.moved) {
      const base = (doc.faceOffsets || []).find((f) => f.sig === act.sig) || { dx: 0, dy: 0 };
      await commit(setFaceOffset(doc, act.sig, (base.dx || 0) + act.dx, (base.dy || 0) + act.dy));
    } else if (act.tool === 'face') paint();
    else if (act.tool === 'angle') {
      const res = toggleRight(doc, act.nodeId);
      if (!res.error) { await commit(res.doc); await refreshArea(); }
    }     else if (act.tool === 'dragend' && act.moved && act.pos) {
      await commit(act.split ? moveSplitPoint(doc, act.nodeId, act.pos.x, act.pos.y) : placeEndpoint(doc, act.nodeId, act.pos));
      selectedEdge = edgeById(doc, act.edgeId) ? act.edgeId : null;
      await refreshArea();
    } else if (act.tool === 'movenode' && act.moved) { await commit(moveNode(doc, act.id, act.nx, act.ny)); await refreshArea(); }
    else if (act.tool === 'moveedge' && act.moved) { await commit(moveEdge(doc, act.id, act.dx, act.dy)); await refreshArea(); }
    else paint();
  };
  const release = async (ev) => {
    pointers.delete(ev.pointerId);
    if (hands === 'pinch' || hands === 'hold') {
      if (pointers.size >= 2) return;
      hands = pointers.size === 0 ? null : 'hold';
      pinchRef = null;
      active = null;
      showSnap(null);
      return;
    }
    if (pointers.size > 0) { beginPinch(); return; }
    const movedPx = down ? Math.hypot(ev.clientX - down.x, ev.clientY - down.y) : 0;
    const tap = !down || movedPx <= 14;
    const placing = tool === 'rect' || tool === 'circle' || tool === 'arrow' || tool === 'dim' || tool === 'marker' || isStamp(tool);
    const doubleShape = !down || tool === 'pen' || tool === 'measure' ? null : down.shape;
    const symbolGesture = down?.shape && isStamp(down.shape.kind);
    const tapZiel = doubleShape || lastTapHit?.shape || lastTapHit?.line || lastTapHit?.text || null;
    draggingSymbol = false;
    if (!symbolGesture && tool !== 'erase' && !split && tap && !(placing && !tapZiel) && Date.now() - lastTapAt < 360 && Math.hypot(ev.clientX - lastTapX, ev.clientY - lastTapY) < 32) {
      const textHit = !down || tool === 'measure' ? null : (down.text || lastTapHit?.text || null);
      const shapeHit = doubleShape || lastTapHit?.shape || null;
      const lineHit = down && tool !== 'text' ? (down.line || lastTapHit?.line || null) : null;
      active = null;
      showSnap(null);
      hands = null;
      lastTapAt = 0;
      if (textHit) {
        selectedText = textHit.id; selectedEdge = null; selectedShape = null; selectedNode = null; detail = 'text';
        openForm('text-edit', textHit.text);
        paint();
        return;
      }
      if (shapeHit) {
        selectedShape = shapeHit.id; selectedEdge = null; selectedText = null; selectedNode = null; detail = 'shape'; paint(); return;
      }
      if (lineHit) {
        selectedEdge = lineHit.id; selectedShape = null; selectedText = null; selectedNode = null; detail = 'line'; paint(); return;
      }
      detail = null;
      selectedEdge = null;
      selectedShape = null;
      selectedText = null;
      resetZoom();
      return;
    }
    if (tap) { lastTapAt = Date.now(); lastTapX = ev.clientX; lastTapY = ev.clientY; lastTapHit = down ? { line: down.line, shape: down.shape, text: down.text } : null; }
    hands = null;
    await end();
  };
  canvas.addEventListener('pointerup', release);
  canvas.addEventListener('pointercancel', release);
  canvas.addEventListener('touchstart', (ev) => ev.preventDefault(), { passive: false });
  canvas.addEventListener('touchmove', (ev) => ev.preventDefault(), { passive: false });
  el.querySelector('#drawZoom').onclick = (ev) => { ev.preventDefault(); ev.stopPropagation(); resetZoom(); };

  function lineMeters(edge) {
    if (!edge) return null;
    if (edge.measure && isFinite(+edge.measure.value)) return { value: +edge.measure.value, unit: edge.measure.unit || 'm', stored: true };
    const a = nodeById(doc, edge.a), b = nodeById(doc, edge.b);
    const meters = a && b ? suggestMeters(doc, a.x, a.y, b.x, b.y) : null;
    return meters == null ? null : { value: meters, unit: 'm', stored: false };
  }
  function projectSplit(p) {
    if (!split) return null;
    const e = edgeById(doc, split.edgeId);
    const a = nodeById(doc, e?.a), b = nodeById(doc, e?.b);
    if (!a || !b) return null;
    const dx = b.x - a.x, dy = b.y - a.y, l2 = dx * dx + dy * dy || 1;
    let t = ((p[0] - a.x) * dx + (p[1] - a.y) * dy) / l2;
    t = Math.min(0.97, Math.max(0.03, t));
    return { t, x: a.x + dx * t, y: a.y + dy * t, dist: Math.hypot((p[0] - (a.x + dx * t)) * (pxPerNorm() || 1), (p[1] - (a.y + dy * t)) * (pxPerNormY() || 1)) };
  }
  function snapSplit(t, self) {
    let next = Math.min(0.97, Math.max(0.03, t));
    if (snapOn) {
      const near = Math.round(next / 0.05) * 0.05;
      if (Math.abs(near - next) < 0.018) next = Math.min(0.97, Math.max(0.03, near));
    }
    if (split?.points.some((p, i) => i !== self && Math.abs(p - next) < 0.03)) return Math.min(0.97, Math.max(0.03, t));
    return next;
  }
  el.querySelector('#splitBar').addEventListener('click', async (ev) => {
    const b = ev.target.closest('button');
    if (!b || !split) return;
    if (b.id === 'split-cancel') { split = null; msg = ''; paint(); return; }
    if (b.dataset.splitDel != null) { split.points.splice(+b.dataset.splitDel, 1); paint(); return; }
    if (b.id === 'split-end') { split.fromEnd = !split.fromEnd; paint(); return; }
    if (b.id === 'split-mid') {
      const id = split.edgeId;
      split = null;
      await commit(splitEdgeAt(doc, id, 0.5));
      selectedEdge = id;
      detail = 'line';
      msg = 'In der Mitte geteilt.';
      await refreshArea();
      return;
    }
    if (b.id === 'split-ok') {
      if (!split.points.length) { msg = 'Zuerst einen Teilungspunkt setzen.'; paint(); return; }
      const id = split.edgeId;
      const pts = split.points.slice();
      const len = lineMeters(edgeById(doc, id));
      split = null;
      let next = doc;
      if (len && !len.stored) next = setMeasure(next, id, len.value, 'm');
      await commit(splitEdgeAtMany(next, id, pts));
      selectedEdge = id;
      detail = 'line';
      msg = 'Linie geteilt.';
      await refreshArea();
      return;
    }
    if (b.id === 'split-measure' || b.id === 'split-equal') {
      const form = el.querySelector('#splitForm');
      form.hidden = false;
      form.dataset.mode = b.id === 'split-equal' ? 'equal' : 'length';
      const input = el.querySelector('#splitInput');
      const len = lineMeters(edgeById(doc, split.edgeId));
      input.placeholder = form.dataset.mode === 'equal' ? 'Anzahl, z. B. 3' : (len ? '2,50 + 3,10 + Rest' : '30% + 40% oder 1:2');
      input.focus();
    }
  });
  el.querySelector('#splitForm').addEventListener('submit', (ev) => {
    ev.preventDefault();
    if (!split) return;
    const form = el.querySelector('#splitForm');
    const len = lineMeters(edgeById(doc, split.edgeId));
    const parsed = parseSplitInput(el.querySelector('#splitInput').value, { meters: form.dataset.mode === 'equal' ? null : len?.value ?? null, fromEnd: split.fromEnd, mode: form.dataset.mode || 'auto' });
    if (parsed.error) { msg = parsed.error; paint(); return; }
    split.points = parsed.ts;
    form.hidden = true;
    msg = 'Punkte prüfen und bei Bedarf ziehen, dann Fertig.';
    paint();
  });
  async function setzeFotoPin(x, y) {
    if (!fotos.length) { msg = 'Dieses Projekt hat noch keine Fotos.'; paint(); return; }
    const buttons = fotos.slice(0, 12).map((f, i) => ({ label: (f.caption || `Foto ${i + 1}`).slice(0, 42), value: f.id }));
    buttons.push({ label: 'Abbrechen', value: null });
    const wahl = await modal({ title: 'Foto für den Pin', html: '<p>Welches Projektfoto soll an dieser Stelle liegen?</p>', buttons });
    if (!wahl) return;
    const nr = (doc.shapes || []).filter((s) => s.kind === 'fotopin').reduce((m, s) => Math.max(m, +s.nr || 0), 0) + 1;
    await commit(addShape(doc, { kind: 'fotopin', x, y, d: 0.05, nr, photoId: wahl, symbol: true, text: String(nr) }));
    selectedShape = doc.shapes?.at(-1)?.id || null;
    detail = 'shape';
    msg = `Foto-Pin ${nr} gesetzt.`;
    paint();
  }
  function oeffneFotoPin(pin) {
    if (!pin) return;
    const da = fotos.some((f) => f.id === pin.photoId);
    if (!da) { msg = 'Das verknüpfte Foto ist nicht mehr vorhanden.'; paint(); return; }
    if (onOpenPhoto) onOpenPhoto(pin.photoId);
    else location.hash = `#/photo/${pin.photoId}`;
  }
  let schieben = false;
  function zoomUm(factor) {
    layout();
    userZoom = Math.min(maxZoom, Math.max(minZoom, userZoom * factor));
    const nx = (canvas.width / 2 - view.ox) / ((view.iw * view.s) || 1);
    const ny = (canvas.height / 2 - view.oy) / ((view.ih * view.s) || 1);
    view.s = view.s0 * userZoom;
    view.ox = canvas.width / 2 - nx * view.iw * view.s;
    view.oy = canvas.height / 2 - ny * view.ih * view.s;
    clampView();
    paint();
  }
  el.querySelector('#draw-pan').onclick = () => {
    schieben = !schieben;
    el.querySelector('#draw-pan').classList.toggle('on', schieben);
    msg = schieben ? 'Schieben: mit dem Finger die Skizze verschieben.' : '';
    paint();
  };
  el.querySelector('#draw-zoom-in').onclick = () => zoomUm(1.25);
  el.querySelector('#draw-zoom-out').onclick = () => zoomUm(0.8);
  el.querySelector('#draw-full').onclick = () => {
    if (document.fullscreenElement) document.exitFullscreen?.();
    else el.requestFullscreen?.();
  };
  el.querySelector('#draw-help').onclick = () => modal({
    title: 'Hilfe',
    html: '<p>Ein Finger zeichnet. Zwei Finger zoomen und schieben. „Schieben“ verschiebt die Skizze mit einem Finger. Zoom + und Zoom − ändern die Ansicht. Vollbild nutzt den ganzen Bildschirm. Foto einfügen legt ein Projektfoto ab. Foto-Pin setzt einen nummerierten Verweis auf ein Foto.</p>',
    buttons: [{ label: 'Schließen', value: null, cls: 'primary' }],
  });
  el.querySelector('#draw-photo-add').onclick = () => el.querySelector('#drawFotoInput').click();
  el.querySelector('#drawFotoInput').onchange = async () => {
    const file = el.querySelector('#drawFotoInput').files?.[0];
    el.querySelector('#drawFotoInput').value = '';
    const pid = sheet?.projectId || photo?.projectId || sketch?.projectId;
    if (!file || !pid) { msg = 'Foto konnte nicht eingefügt werden.'; paint(); return; }
    const blob = file;
    await db.put('photos', { id: uid(), projectId: pid, created: Date.now(), time: Date.now(), source: 'import', caption: file.name || 'Foto', original: blob, stamped: blob, thumb: blob, measure: emptyMeasure() });
    msg = 'Foto im Projekt gespeichert.';
    paint();
  };
  el.querySelector('#draw-pen').onclick = () => { tool = 'pen'; paint(); };
  el.querySelector('#draw-line').onclick = () => { tool = 'line'; lineDash = false; paint(); };
  el.querySelector('#draw-erase').onclick = () => {
    tool = 'erase';
    msg = eraseRun ? 'Radierer an: jede angetippte Linie wird gelöscht.' : 'Linie antippen. Der rote Knopf löscht die Auswahl.';
    paint();
  };
  el.querySelector('#draw-free').onclick = () => { tool = 'free'; lineDash = true; paint(); };
  el.querySelector('#draw-edit').onclick = () => { tool = 'edit'; paint(); };
  el.querySelector('#draw-text').onclick = () => { tool = 'text'; paint(); };
  el.querySelector('#draw-pin').onclick = () => {
    tool = 'fotopin';
    msg = fotos.length ? 'Foto-Pin: Stelle auf der Skizze antippen, dann das Foto wählen.' : 'Foto-Pin: Dieses Projekt hat noch keine Fotos.';
    paint();
  };
  el.querySelector('#lineNames').addEventListener('click', async (ev) => {
    const b = ev.target.closest('button'); if (!b) return;
    if (b.dataset.favDel) { favAsk = b.dataset.favDel; paint(); return; }
    if (b.dataset.favNo) { favAsk = ''; paint(); return; }
    if (b.dataset.favYes) {
      removeFavorite(localStorage, b.dataset.favYes);
      favAsk = '';
      paint();
      return;
    }
    if (!b.dataset.lineName) return;
    const id = selectedEdge;
    if (!id) return;
    const v = b.dataset.lineName;
    if (v === '__custom') {
      const cur = edgeById(doc, id);
      openForm('line-name', cur?.name || '');
      return;
    }
    favAsk = '';
    await commit(setEdgeName(doc, id, v === '__clear' ? '' : v));
  });
  el.querySelector('#penBar').addEventListener('click', async (ev) => {
    const b = ev.target.closest('button'); if (!b) return;
    if (b.id === 'btn-arrow-side') {
      const s = (doc.shapes || []).find((x) => x.id === selectedShape);
      if (s) await commit(patchShape(doc, s.id, { side: s.side === -1 ? 1 : -1 }));
      return;
    }
    if (b.dataset.favDel) { favAsk = b.dataset.favDel; paint(); return; }
    if (b.dataset.favNo) { favAsk = ''; paint(); return; }
    if (b.dataset.favYes) {
      removeFavorite(localStorage, b.dataset.favYes);
      favAsk = '';
      paint();
      return;
    }
    if (b.dataset.lineName) {
      const id = selectedEdge;
      if (!id) return;
      const v = b.dataset.lineName;
      if (v === '__custom') {
        const cur = edgeById(doc, id);
        openForm('line-name', cur?.name || '');
        return;
      }
      favAsk = '';
      await commit(setEdgeName(doc, id, v === '__clear' ? '' : v));
      return;
    }
    if (b.dataset.arrowLabel) {
      const s = (doc.shapes || []).find((x) => x.id === selectedShape);
      if (!s) return;
      const v = b.dataset.arrowLabel;
      if (v === '__custom') { openForm('arrow-text', s.text || ''); return; }
      await commit(patchShape(doc, s.id, { text: v === '__clear' ? '' : v }));
      return;
    }
    if (b.id === 'draw-dash') {
      const next = !(selectedShape ? (doc.shapes || []).find((s) => s.id === selectedShape)?.dash : selectedEdge ? edgeLook(edgeById(doc, selectedEdge) || {}).dash : lineDash);
      lineDash = next;
      if (selectedEdge) { await commit(setEdgeStyle(doc, selectedEdge, { dash: next })); await refreshArea(); return; }
      if (selectedShape) { await commit(patchShape(doc, selectedShape, { dash: next })); paint(); return; }
      paint();
      return;
    }
    if (b.dataset.w) { pen = { ...pen, width: +b.dataset.w }; rememberInk(); }
    if (b.dataset.c) {
      pen = { ...pen, color: b.dataset.c };
      lineColor = b.dataset.c;
      rememberInk();
      doc.pen = pen;
      if (selectedEdge) { await commit(setEdgeStyle(doc, selectedEdge, { color: b.dataset.c })); await refreshArea(); return; }
      if (selectedShape) { await commit(patchShape(doc, selectedShape, { color: b.dataset.c })); paint(); return; }
    }
    doc.pen = pen;
    persist();
    paint();
  });
  el.querySelector('#draw-measure').onclick = () => { tool = 'measure'; paint(); };
  el.querySelector('#draw-dim').onclick = () => { tool = 'dim'; symbolsOpen = false; msg = 'Maßkette: ersten Punkt antippen, dann den zweiten. Danach das Maß eintragen.'; paint(); };
  el.querySelector('#draw-symbols').onclick = () => { symbolsOpen = !symbolsOpen; paint(); };
  el.querySelector('#draw-scale').onclick = async () => {
    if (!selectedDim) { msg = 'Zuerst eine Maßkette mit festem Wert antippen.'; paint(); return; }
    const next = setScaleFromDim(doc, selectedDim);
    if (!next.scale || next.scale === doc.scale) {
      const dim = (doc.dims || []).find((d) => d.id === selectedDim);
      msg = dim?.approx ? 'ca.-Werte sind kein Maßstab. Einen genauen Wert eintragen.' : 'Für den Maßstab einen Wert eintragen.';
      paint();
      return;
    }
    await commit(next);
    msg = 'Maßstab gesetzt. Weitere Maße werden als ca. vorgeschlagen.';
    paint();
  };
  let sizeBase = null;
  function selectedLabeled() {
    return (doc.shapes || []).find((s) => s.id === selectedShape && LABELED_KINDS.has(s.kind)) || null;
  }
  async function resizeLabeled(nextD) {
    const s = selectedLabeled();
    if (!s) return;
    sizeBase = null;
    await commit(patchShape(doc, s.id, { d: clampSymbolSize(nextD, s.kind) }));
  }
  el.querySelector('#sym-smaller').onclick = () => {
    const s = selectedLabeled();
    if (s) resizeLabeled((s.d || 0.075) - 0.015);
  };
  el.querySelector('#sym-bigger').onclick = () => {
    const s = selectedLabeled();
    if (s) resizeLabeled((s.d || 0.075) + 0.015);
  };
  const openSize = (ev) => {
    ev.preventDefault();
    ev.stopPropagation();
    if (!selectedLabeled()) return;
    sizeMode = true;
    msg = 'Größe am Griff oder Regler ändern, dann Fertig.';
    paint();
  };
  const closeSize = (ev) => {
    ev.preventDefault();
    ev.stopPropagation();
    sizeMode = false;
    msg = '';
    paint();
  };
  el.querySelector('#btn-symbol-size').addEventListener('pointerup', openSize);
  el.querySelector('#sym-done').addEventListener('pointerup', closeSize);
  const sizeSlider = el.querySelector('#sym-size');
  sizeSlider.addEventListener('pointerdown', () => { sizeBase = clone(doc); });
  sizeSlider.addEventListener('input', () => {
    const s = selectedLabeled();
    if (!s || !sizeBase) return;
    doc = patchShape(sizeBase, s.id, { d: clampSymbolSize(+sizeSlider.value / 1000, s.kind) });
    paint();
  });
  sizeSlider.addEventListener('change', async () => {
    if (!sizeBase) return;
    const preview = doc;
    const before = sizeBase;
    sizeBase = null;
    const oldD = (before.shapes || []).find((s) => s.id === selectedShape)?.d;
    const newD = (preview.shapes || []).find((s) => s.id === selectedShape)?.d;
    if (oldD === newD) { doc = before; paint(); return; }
    doc = before;
    await commit(preview);
  });
  el.querySelector('#symbolBar').addEventListener('click', async (ev) => {
    const b = ev.target.closest('[data-sym]');
    if (!b) return;
    const kind = b.dataset.sym;
    tool = kind;
    if (FORM_TOOLS.some(([k]) => k === kind)) { paint(); return; }
    const n = (doc.shapes || []).length;
    const labeled = !!LABELED_SYMBOLS[kind];
    const slots = [[0.16, 0.2], [0.5, 0.2], [0.84, 0.2], [0.16, 0.58], [0.5, 0.58], [0.84, 0.58]];
    const slot = labeled ? slots[(doc.shapes || []).filter((s) => LABELED_KINDS.has(s.kind)).length % slots.length] : null;
    const x = slot ? slot[0] : 0.16 + (n % 5) * 0.16;
    const y = slot ? slot[1] : 0.22 + Math.floor(n / 5) * 0.2;
    const jx = 0;
    const jy = 0;
    if (kind === 'arrow') {
      const span = arrowSpan(view.iw || 1000, view.ih || 1400);
      let x2 = x + jx + span.dx;
      const y2 = y + jy;
      if (x2 > 0.96) x2 = x + jx - span.dx;
      await commit(addShape(doc, { kind: 'arrow', x: x + jx, y, x2, y2, color: lineColor, dash: false }));
    } else {
      await commit(addShape(doc, symbolAt(kind, x + jx, y + jy)));
    }
    clearPick();
    selectedShape = doc.shapes?.[doc.shapes.length - 1]?.id || null;
    paint();
  });
  el.querySelector('#draw-area').onclick = () => { tool = 'area'; paint(); };
  el.querySelector('#draw-lock').onclick = () => {
    tool = 'lock';
    msg = 'Geschlossene Fläche antippen. Nochmal antippen löst die Fixierung.';
    paint();
  };
  const aufmassBtn = el.querySelector('#draw-aufmass');
  if (aufmassBtn) aufmassBtn.onclick = () => { location.hash = `#/aufmass/${sheet.projectId}/${sheet.aufmass.form}?sheet=${sheet.id}`; };
  const modellBtn = el.querySelector('#draw-3d');
  if (modellBtn) modellBtn.onclick = () => { location.hash = `#/aufmass3d/${sheet.id}`; };
  const kiBtn = el.querySelector('#draw-ki');
  if (kiBtn) kiBtn.onclick = async () => {
    await persist();
    if (sheet) location.hash = `#/ki-aufbauten/sheet/${sheet.id}`;
    else if (photo) location.hash = `#/ki-aufbauten/photo/${photo.id}`;
  };
  const dachBtn = el.querySelector('#draw-dach');
  if (dachBtn) dachBtn.onclick = async () => {
    const form = dachform(doc.dachform?.id);
    if (!form) return;
    const felder = form.felder.map((f) => ({ name: f.key, label: f.unit ? `${f.label} (${f.unit})` : f.label, value: String(doc.dachform.masse?.[f.key] ?? f.wert).replace('.', ','), inputmode: 'decimal' }));
    const r = await modal({ title: form.name, html: '<p>Die Dachform wird aus diesen Maßen neu aufgebaut. Symbole und Texte bleiben an ihrer Stelle.</p>', fields: felder, buttons: [{ label: 'Abbrechen', value: null }, { label: 'Anpassen', value: 'ok', cls: 'primary' }] });
    if (!r) return;
    await commit(dachformAnpassen(doc, r));
  };
  async function loescheAuswahl() {
    if (selectedDim) { const id = selectedDim; selectedDim = null; await commit(deleteDim(doc, id)); return; }
    if (selectedMarker) { const id = selectedMarker; selectedMarker = null; await commit(deleteMarker(doc, id)); return; }
    if (selectedStroke) { const id = selectedStroke; selectedStroke = null; await commit(deleteStroke(doc, id)); return; }
    if (selectedText) { const id = selectedText; selectedText = null; detail = null; await commit(deleteText(doc, id)); return; }
    if (selectedShape) { const id = selectedShape; selectedShape = null; detail = null; await commit(deleteShape(doc, id)); return; }
    if (selectedEdge) {
      const id = selectedEdge;
      selectedEdge = null;
      detail = null;
      selectedNode = null;
      await commit(deleteEdge(doc, id));
      await refreshArea();
      msg = 'Linie gelöscht. Rückgängig stellt sie wieder her.';
      paint();
    }
  }
  el.querySelector('#draw-delete').onclick = () => loescheAuswahl();
  el.querySelector('#btn-erase-one').onclick = async () => {
    if (selectedStroke && !selectedEdge) {
      const id = selectedStroke;
      selectedStroke = null;
      await commit(deleteStroke(doc, id));
      msg = 'Linie gelöscht. Rückgängig stellt sie wieder her.';
      paint();
      return;
    }
    const id = selectedEdge;
    if (!id) return;
    selectedEdge = null;
    detail = null;
    selectedNode = null;
    await commit(deleteEdge(doc, id));
    await refreshArea();
    msg = 'Linie gelöscht. Rückgängig stellt sie wieder her.';
    paint();
  };
  el.querySelector('#btn-erase-shape').onclick = async () => {
    const id = selectedShape;
    if (!id) return;
    selectedShape = null;
    detail = null;
    await commit(deleteShape(doc, id));
    msg = 'Symbol gelöscht. Rückgängig stellt es wieder her.';
    paint();
  };
  el.querySelector('#btn-erase-run').onclick = () => {
    eraseRun = !eraseRun;
    tool = 'erase';
    msg = eraseRun ? 'Radierer an: jede angetippte Linie wird gelöscht. Rückgängig stellt sie einzeln wieder her.' : 'Radierer aus. Linie antippen, dann den roten Knopf.';
    paint();
  };
  el.querySelector('#btn-erase-part').onclick = async () => {
    const id = selectedEdge;
    if (!id) return;
    const next = deleteConnected(doc, id);
    if (next === doc) { msg = 'Das ist der einzige zusammenhängende Zug. Einzelne Linien löschen.'; paint(); return; }
    selectedEdge = null;
    detail = null;
    selectedNode = null;
    msg = 'Gebäudeteil gelöscht. Rückgängig stellt ihn wieder her.';
    await commit(next);
    await refreshArea();
  };
  el.querySelector('#edgePick').addEventListener('click', (ev) => {
    const b = ev.target.closest('[data-edge]');
    if (!b) return;
    const e = edgeById(doc, b.dataset.edge);
    if (!e) return;
    clearPick();
    selectedEdge = e.id;
    detail = null;
    tool = 'measure';
    unit.value = e.measure?.unit || 'm';
    openForm('measure', e.measure && e.measure.source !== 'derived' ? String(e.measure.value).replace('.', ',') : '');
    msg = 'Maß für die gewählte Strecke. Nachbarn bleiben unberührt.';
    paint();
  });
  el.querySelector('#draw-symbol-snap').onclick = () => {
    symbolSnap = !symbolSnap;
    try { localStorage.setItem('baudoku-symbol-snap', symbolSnap ? '1' : '0'); } catch { /* bleibt für diese Sitzung */ }
    msg = symbolSnap ? 'Symbole rasten an Linien und Punkten ein.' : 'Symbole liegen frei, ohne Einrasten.';
    paint();
  };
  el.querySelector('#draw-snap').onclick = () => {
    snapOn = !snapOn;
    try { localStorage.setItem('baudoku-snap', snapOn ? '1' : '0'); } catch { /* bleibt für diese Sitzung */ }
    msg = snapOn ? 'Einrasten an: gerade, 90° und 45°.' : 'Einrasten aus.';
    paint();
  };
  el.querySelector('#draw-undo').onclick = async () => {
    if (!undo.length) return;
    redo.push(clone(doc));
    doc = undo.pop();
    merkeVerlauf();
    clearPick();
    ann = [];
    await persist();
    await refreshArea();
  };
  el.querySelector('#draw-redo').onclick = async () => {
    if (!redo.length) return;
    undo.push(clone(doc));
    doc = redo.pop();
    merkeVerlauf();
    clearPick();
    ann = [];
    await persist();
    await refreshArea();
  };
  if (photoBtn) photoBtn.onclick = async () => { hidePhoto = !hidePhoto; await persist(); paint(); };
  el.querySelector('#drawBack').onclick = () => onBack();
  const TOOLS_KEY = 'baudoku-draw-tools';
  const escAttr = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  function labelChoices(currentRaw, attr) {
    const current = String(currentRaw || '').trim().toLowerCase();
    const chip = (label, value) => `<button type="button" ${attr}="${escAttr(value)}" class="${current && current === String(label).trim().toLowerCase() ? 'on' : ''}">${escAttr(label)}</button>`;
    const favs = readFavorites(localStorage).map((name) => {
      if (favAsk === name) {
        return `<span class="fav"><button type="button" data-fav-yes="${escAttr(name)}">Löschen?</button><button type="button" data-fav-no="1">Nein</button></span>`;
      }
      return `<span class="fav">${chip(name, name)}<button type="button" class="fav-x" data-fav-del="${escAttr(name)}" aria-label="Favorit ${escAttr(name)} löschen">×</button></span>`;
    }).join('');
    return `${LABEL_TEMPLATES.map((l) => chip(l, l)).join('')}${favs}${chip('Eigener Text…', '__custom')}${chip('Name entfernen', '__clear')}`;
  }
  let toolsOpen = true;
  try { toolsOpen = localStorage.getItem(TOOLS_KEY) !== 'closed'; } catch (e) { /* privater Modus */ }
  function toolLabel(kind) {
    const hit = SYMBOL_BUTTONS.find(([k]) => k === kind);
    if (hit) return hit[1];
    return { pen: 'Stift', line: 'Linie', erase: 'Linie löschen', free: 'Freie Linie', edit: 'Bearbeiten', rect: 'Quadrat', circle: 'Kreis', measure: 'Maß', dim: 'Maßkette', marker: 'Marker', scale: 'Maßstab', area: 'Fläche', lock: 'Fixieren', text: 'Text' }[kind] || 'Werkzeug';
  }
  function applyDock() {
    el.querySelector('.draw-tools').hidden = !toolsOpen;
    el.querySelector('.draw-history').hidden = !toolsOpen;
    el.querySelector('.draw-keep').hidden = toolsOpen;
    const grip = el.querySelector('#draw-grip');
    if (grip) { grip.hidden = !toolsOpen; grip.setAttribute('aria-expanded', toolsOpen ? 'true' : 'false'); }
    const fold = el.querySelector('#draw-fold');
    if (fold) fold.setAttribute('aria-expanded', toolsOpen ? 'true' : 'false');
    const activeName = el.querySelector('#draw-active');
    if (activeName) activeName.textContent = toolLabel(tool);
  }
  function setToolsOpen(open) {
    toolsOpen = !!open;
    try { localStorage.setItem(TOOLS_KEY, toolsOpen ? 'open' : 'closed'); } catch (e) { /* privater Modus */ }
    applyDock();
    paint();
  }
  el.querySelector('#draw-grip').onclick = () => setToolsOpen(false);
  el.querySelector('#draw-fold').onclick = () => setToolsOpen(false);
  el.querySelector('#draw-unfold').onclick = () => setToolsOpen(true);
  el.querySelector('#draw-home').onclick = () => onBack();
  el.querySelector('#draw-save').onclick = async () => {
    await persist();
    if (photo) {
      const ergebnis = await veroeffentlicheFoto();
      msg = ergebnis.art === 'neu' ? 'Als eigenes Foto gespeichert'
        : ergebnis.art === 'update' ? 'Vorhandene Zeichnung aktualisiert'
          : ergebnis.art === 'abbruch' ? 'Nicht geändert' : 'Gespeichert';
    } else msg = 'Gespeichert';
    paint();
  };
  applyDock();
  async function refreshArea() {
    ann = [];
    if (doc.skipFaces) { msg = ''; paint(); return; }
    const lines = [];
    for (const f of evaluateFaces(doc)) {
      lines.push(...(f.ev.steps || []));
      for (const n of f.ev.edgeNotes || []) ann.push(n);
    }
    msg = lines.join('\n');
    paint();
  }
  let roLock = false;
  const ro = new ResizeObserver(() => {
    if (roLock) return;
    const r = canvas.getBoundingClientRect();
    const key = `${Math.round(r.width)}x${Math.round(r.height)}`;
    if (canvas.dataset.box === key) return;
    canvas.dataset.box = key;
    roLock = true; try { paint(); } finally { roLock = false; }
  });
  ro.observe(el);
  if (symbolsResized) persist();
  paint();
  const api = {
    destroy() { ro.disconnect(); el.remove(); if (window.__baudoku.draw === api) window.__baudoku.draw = null; },
    count: () => (doc.seq || []).filter((s) => s.type === 'stroke' || s.type === 'edge').length,
    strokes() {
      return (doc.seq || []).filter((s) => s.type === 'stroke' || s.type === 'edge').map((s) => {
        if (s.type === 'stroke') { const st = doc.strokes.find((x) => x.id === s.id); return { tool: 'pen', n: st?.points.length || 0, color: st?.color || '', width: st?.width || 0 }; }
        return { tool: 'line', n: 2 };
      });
    },
    edges: () => doc.edges.length,
    fixedCount: () => (doc.edges || []).filter((e) => e.fixed).length,
    measureLabels() {
      const normals = outwardNormals(doc);
      const items = [];
      for (const e of doc.edges || []) {
        const a = nodeById(doc, e.a), b = nodeById(doc, e.b);
        if (!a || !b) continue;
        const lab = edgeLabelText(e, ann);
        if (!lab) continue;
        const n = normals.get(e.id);
        items.push({
          id: e.id, x1: a.x, y1: a.y, x2: b.x, y2: b.y,
          text: lab.text, textWidth: 0.055, font: 0.016,
          outX: n && !n.conflict ? n.x : undefined,
          outY: n && !n.conflict ? n.y : undefined,
        });
      }
      return layoutMeasureLabels(items).map((l) => ({ id: l.id, x: l.x, y: l.y, text: l.text, inside: pointInFace(doc, l.x, l.y) }));
    },
    edgeEnds: () => doc.edges.map((e) => { const a = nodeById(doc, e.a), b = nodeById(doc, e.b); const look = edgeLook(e); return { label: e.label, name: e.name || '', title: edgeTitle(e), measureText: namedMeasure(e), x1: a?.x, y1: a?.y, x2: b?.x, y2: b?.y, free: !!e.free, m: e.measure ? e.measure.value : null, unit: e.measure?.unit || null, color: look.color, dash: look.dash }; }),
    shapes: () => (doc.shapes || []).map((s) => ({ kind: s.kind, x: s.x, y: s.y, x2: s.x2, y2: s.y2, text: s.text || '', side: s.side === -1 ? -1 : 1, w: s.w, h: s.h, d: s.d, color: s.color, dash: !!s.dash, symbol: !!s.symbol, nr: s.nr || 0, photoId: s.photoId || '' })),
    legend: () => legendItems(doc).map((item) => item.name),
    dims: () => (doc.dims || []).map((d) => ({ ...d, text: dimCaption(d) })),
    markers: () => (doc.markers || []).map((m) => ({ ...m })),
    scaleOn: () => !!doc.scale,
    arrowLabels() {
      const z = userZoom || 1;
      const X = (nx) => view.ox + nx * view.iw * view.s;
      const Y = (ny) => view.oy + ny * view.ih * view.s;
      return (doc.shapes || []).filter((s) => s.kind === 'arrow' && s.text).map((s) => {
        const x1 = X(s.x), y1 = Y(s.y), x2 = X(s.x2 ?? s.x), y2 = Y(s.y2 ?? s.y);
        const font = Math.max(14, 16 * z);
        const place = arrowLabelPlace(x1, y1, x2, y2, s.side, font, 4 * z);
        const mx = (x1 + x2) / 2, my = (y1 + y2) / 2;
        return {
          text: s.text,
          side: s.side === -1 ? -1 : 1,
          ang: place.ang,
          mid: Math.hypot(place.x - mx, place.y - my),
          tail: Math.hypot(place.x - x1, place.y - y1),
          tip: Math.hypot(place.x - x2, place.y - y2),
          cross: (x2 - x1) * (place.y - my) - (y2 - y1) * (place.x - mx),
        };
      });
    },
    sheet: () => ({ w: view.iw || img.naturalWidth || img.width || 1, h: view.ih || img.naturalHeight || img.height || 1 }),
    toolsOpen: () => toolsOpen,
    nodes: () => doc.nodes.length,
    texts: () => (doc.texts || []).map((t) => ({ text: t.text, x: t.x, y: t.y, ang: t.ang || 0 })),
    attribution: () => doc.attribution || '',
    textGrip() {
      const t = (doc.texts || []).find((x) => x.id === selectedText);
      if (!t) return null;
      const g = textGripNorm(t);
      return { x: g[0], y: g[1], ang: t.ang || 0 };
    },
    faces: () => evaluateFaces(doc).map((f) => ({ text: f.text, x: f.x, y: f.y, ok: f.ok, free: f.free })),
    rights: () => (doc.rights || []).length,
    selected: () => !!selectedEdge,
    pen: () => ({ ...pen }),
    zoom: () => userZoom,
    clientPoint(nx, ny) {
      layout();
      const r = canvas.getBoundingClientRect();
      const cx = view.ox + nx * view.iw * view.s;
      const cy = view.oy + ny * view.ih * view.s;
      return { x: r.left + cx / canvas.width * r.width, y: r.top + cy / canvas.height * r.height };
    },
  };
  return api;
}
