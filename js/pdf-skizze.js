// PDF-Skizze im Browser lesen. Es geht nichts an einen Server.
// Vektorlinien werden zu Baudoku-Kanten. Raster, Maßhilfslinien, Winkelhaken
// und Eckpunkte bleiben draußen. Ein Scan ohne Vektoren wird nicht erfunden.

import { emptyDoc, addLine, addText, setMeasure, setEdgeName, nodeById } from './plan.js';

const MIN_LAENGE = 16;

export async function skizzeAusPdf(input) {
  try {
    const buf = input instanceof Uint8Array ? input : new Uint8Array(input);
    if (buf.length < 8 || new TextDecoder('latin1').decode(buf.subarray(0, 5)) !== '%PDF-') {
      return { ok: false, message: 'Das ist keine PDF-Datei.' };
    }
    const text = new TextDecoder('latin1').decode(buf);
    if (/\/Encrypt\b/.test(text)) {
      return { ok: false, message: 'Diese PDF ist geschützt und kann hier nicht gelesen werden.' };
    }
    const objs = objekte(text, buf);
    const seiten = [...objs.values()].filter((o) => /\/Type\s*\/Page(?!s)/.test(o.dict));
    if (!seiten.length) return { ok: false, message: 'Die PDF-Datei enthält keine Seite.' };
    const seite = seiten[0];
    const inhalt = await inhaltDerSeite(seite, objs);
    const fonts = await schriftKarten(seite, objs);
    const gelesen = zeichne(inhalt, fonts);
    const linien = struktur(gelesen.segs);
    if (!linien.length) {
      const bild = jpegAus(objs);
      return {
        ok: false,
        message: 'In dieser PDF sind keine sauberen Vektorlinien. Ein Scan kann nicht automatisch nachgezeichnet werden.',
        image: bild,
      };
    }
    const gebaut = baue(linien, gelesen.texte);
    if (seiten.length > 1) gebaut.hinweis = [gebaut.hinweis, 'Es wurde nur die erste Seite gelesen.'].filter(Boolean).join(' ');
    return { ok: true, ...gebaut };
  } catch {
    return { ok: false, message: 'Die PDF konnte nicht gelesen werden.' };
  }
}

function objekte(text, buf) {
  const zahlen = new Map();
  for (const m of text.matchAll(/(\d+)\s+0\s+obj\s+(-?\d+(?:\.\d+)?)\s+endobj/g)) zahlen.set(+m[1], +m[2]);
  const map = new Map();
  let i = 0;
  while (i < text.length) {
    const rel = text.slice(i).search(/\d+\s+\d+\s+obj\b/);
    if (rel < 0) break;
    i += rel;
    const kopf = text.slice(i).match(/^(\d+)\s+(\d+)\s+obj\b/);
    let p = i + kopf[0].length;
    const streamAt = text.indexOf('stream', p);
    const endobj = text.indexOf('endobj', p);
    if (streamAt !== -1 && streamAt < endobj) {
      const dict = text.slice(p, streamAt);
      let sp = streamAt + 6;
      if (text[sp] === '\r') sp++;
      if (text[sp] === '\n') sp++;
      const len = laenge(dict, zahlen);
      const dataEnd = len != null ? sp + len : text.indexOf('endstream', sp);
      map.set(+kopf[1], { dict, bytes: buf.subarray(sp, Math.max(sp, dataEnd)) });
      const ende = text.indexOf('endobj', dataEnd);
      i = (ende < 0 ? dataEnd : ende) + 6;
    } else {
      map.set(+kopf[1], { dict: text.slice(p, endobj), bytes: null });
      i = endobj + 6;
    }
  }
  return map;
}

function laenge(dict, zahlen) {
  const direkt = dict.match(/\/Length\s+(\d+)\b/);
  if (direkt && !/\/Length\s+\d+\s+\d+\s+R/.test(dict)) return +direkt[1];
  const indirekt = dict.match(/\/Length\s+(\d+)\s+\d+\s+R/);
  if (indirekt && zahlen.has(+indirekt[1])) return zahlen.get(+indirekt[1]);
  return null;
}

async function inhaltDerSeite(seite, objs) {
  const refs = refsNach(seite.dict, 'Contents');
  const teile = [];
  for (const id of refs) {
    const o = objs.get(id);
    if (!o?.bytes) continue;
    teile.push(await entpacke(o.dict, o.bytes));
  }
  return teile.map((b) => new TextDecoder('latin1').decode(b)).join('\n');
}

function refsNach(dict, key) {
  const wert = wertNach(dict, key);
  if (!wert) return [];
  const ziel = wert.startsWith('<<') ? wert : wert;
  return [...ziel.matchAll(/(\d+)\s+\d+\s+R/g)].map((m) => +m[1]);
}

function wertNach(dict, key) {
  const i = dict.search(new RegExp(`/${key}(?![A-Za-z0-9])`));
  if (i < 0) return '';
  let p = i + key.length + 1;
  while (dict[p] === ' ' || dict[p] === '\n' || dict[p] === '\r' || dict[p] === '\t') p++;
  if (dict[p] === '[') {
    const end = dict.indexOf(']', p);
    return end < 0 ? '' : dict.slice(p, end + 1);
  }
  if (dict.startsWith('<<', p)) {
    let tiefe = 0;
    for (let j = p; j < dict.length - 1; j++) {
      if (dict.startsWith('<<', j)) { tiefe++; j++; continue; }
      if (dict.startsWith('>>', j)) {
        tiefe--;
        if (tiefe === 0) return dict.slice(p, j + 2);
        j++;
      }
    }
    return '';
  }
  const m = dict.slice(p).match(/^\d+\s+\d+\s+R/);
  return m ? m[0] : '';
}

async function entpacke(dict, bytes) {
  const filter = [...dict.matchAll(/\/(ASCII85Decode|FlateDecode|DCTDecode|ASCIIHexDecode)\b/g)].map((m) => m[1]);
  let data = bytes;
  for (const f of filter) {
    if (f === 'ASCII85Decode') data = ascii85(data);
    else if (f === 'ASCIIHexDecode') data = asciihex(data);
    else if (f === 'FlateDecode') data = await inflate(data);
    else if (f === 'DCTDecode') return data;
  }
  return data;
}

function ascii85(bytes) {
  let s = new TextDecoder('latin1').decode(bytes).replace(/^<~/, '').replace(/~\>[\s\S]*$/, '');
  s = s.replace(/\s+/g, '');
  const out = [];
  for (let i = 0; i < s.length;) {
    if (s[i] === 'z') { out.push(0, 0, 0, 0); i++; continue; }
    const chunk = s.slice(i, i + 5);
    if (chunk.length < 2) break;
    i += chunk.length;
    let value = 0;
    for (let k = 0; k < 5; k++) value = value * 85 + ((k < chunk.length ? chunk.charCodeAt(k) : 117) - 33);
    const n = chunk.length - 1;
    for (let k = 0; k < n; k++) out.push((value >>> (24 - 8 * k)) & 255);
  }
  return Uint8Array.from(out);
}

function asciihex(bytes) {
  const s = new TextDecoder('latin1').decode(bytes).replace(/[^0-9A-Fa-f]/g, '');
  const out = [];
  for (let i = 0; i + 1 < s.length; i += 2) out.push(parseInt(s.slice(i, i + 2), 16));
  return Uint8Array.from(out);
}

async function inflate(bytes) {
  let last = null;
  for (const fmt of ['deflate', 'deflate-raw']) {
    try {
      const ds = new DecompressionStream(fmt);
      const stream = new Blob([bytes]).stream().pipeThrough(ds);
      const out = new Uint8Array(await new Response(stream).arrayBuffer());
      if (out.length) return out;
    } catch (e) { last = e; }
  }
  throw last || new Error('Flate');
}

async function schriftKarten(seite, objs) {
  const karten = new Map();
  let fontDict = wertNach(seite.dict, 'Font');
  if (!fontDict) {
    const res = wertNach(seite.dict, 'Resources');
    if (res.startsWith('<<')) fontDict = wertNach(res, 'Font');
    else if (/\d+\s+\d+\s+R/.test(res)) {
      const id = +res.match(/(\d+)/)[1];
      fontDict = wertNach(objs.get(id)?.dict || '', 'Font');
    }
  }
  if (/\d+\s+\d+\s+R/.test(fontDict) && !fontDict.includes('<<')) {
    const id = +fontDict.match(/(\d+)/)[1];
    fontDict = objs.get(id)?.dict || '';
  }
  for (const m of fontDict.matchAll(/\/([A-Za-z0-9+_.-]+)\s+(\d+)\s+\d+\s+R/g)) {
    const font = objs.get(+m[2]);
    if (!font) continue;
    const uni = font.dict.match(/\/ToUnicode\s+(\d+)\s+\d+\s+R/);
    if (!uni) continue;
    const strom = objs.get(+uni[1]);
    if (!strom?.bytes) continue;
    try {
      const klar = new TextDecoder('latin1').decode(await entpacke(strom.dict, strom.bytes));
      karten.set(m[1], cmap(klar));
    } catch { /* ohne Tabelle bleiben die lesbaren Zeichen */ }
  }
  return karten;
}

function cmap(text) {
  const map = new Map();
  for (const block of text.matchAll(/beginbfchar([\s\S]*?)endbfchar/g)) {
    for (const z of block[1].matchAll(/<([0-9A-Fa-f]+)>\s*<([0-9A-Fa-f]+)>/g)) {
      const uni = parseInt(z[2], 16);
      if (uni) map.set(parseInt(z[1], 16), String.fromCodePoint(uni));
    }
  }
  for (const block of text.matchAll(/beginbfrange([\s\S]*?)endbfrange/g)) {
    for (const z of block[1].matchAll(/<([0-9A-Fa-f]+)>\s*<([0-9A-Fa-f]+)>\s*(?:<([0-9A-Fa-f]+)>|\[([\s\S]*?)\])/g)) {
      const von = parseInt(z[1], 16);
      const bis = parseInt(z[2], 16);
      if (z[3]) {
        let uni = parseInt(z[3], 16);
        for (let c = von; c <= bis; c++, uni++) if (uni) map.set(c, String.fromCodePoint(uni));
      } else {
        const liste = [...z[4].matchAll(/<([0-9A-Fa-f]+)>/g)];
        liste.forEach((e, i) => {
          const uni = parseInt(e[1], 16);
          if (uni) map.set(von + i, String.fromCodePoint(uni));
        });
      }
    }
  }
  return map;
}

function zeichne(src, fonts) {
  const tokens = lex(src);
  const segs = [];
  const texte = [];
  let ctm = [1, 0, 0, 1, 0, 0];
  let tm = [1, 0, 0, 1, 0, 0];
  let stroke = [0, 0, 0];
  let fill = [0, 0, 0];
  let font = '';
  let fontSize = 12;
  let inText = false;
  const stack = [];
  const gs = [];
  let path = [];
  let sub = null;
  const save = () => gs.push({ ctm: ctm.slice(), tm: tm.slice(), stroke: stroke.slice(), fill: fill.slice(), font, fontSize });
  const restore = () => {
    const g = gs.pop();
    if (!g) return;
    ctm = g.ctm; tm = g.tm; stroke = g.stroke; fill = g.fill; font = g.font; fontSize = g.fontSize;
  };
  const punkt = (x, y) => ({ x: ctm[0] * x + ctm[2] * y + ctm[4], y: ctm[1] * x + ctm[3] * y + ctm[5] });
  const move = (x, y) => { sub = { pts: [punkt(x, y)], curved: false }; path.push(sub); };
  const line = (x, y) => { if (!sub) move(x, y); else sub.pts.push(punkt(x, y)); };
  const malen = (streichen) => {
    if (streichen && dunkel(stroke)) {
      for (const s of path) {
        if (s.curved) continue;
        for (let i = 1; i < s.pts.length; i++) {
          const a = s.pts[i - 1], b = s.pts[i];
          if (Math.hypot(b.x - a.x, b.y - a.y) >= MIN_LAENGE) segs.push({ x1: a.x, y1: a.y, x2: b.x, y2: b.y });
        }
      }
    }
    path = [];
    sub = null;
  };
  const nums = (n) => {
    const a = [];
    while (a.length < n && typeof stack.at(-1) === 'number') a.push(stack.pop());
    while (a.length < n) a.push(0);
    return a.reverse();
  };
  for (let i = 0; i < tokens.length; i++) {
    const tok = tokens[i];
    if (tok.t === 'num') { stack.push(tok.v); continue; }
    if (tok.t === 'name' || tok.t === 'str') { stack.push(tok); continue; }
    const op = tok.v;
    if (op === 'q') { save(); continue; }
    if (op === 'Q') { restore(); malen(false); continue; }
    if (op === 'cm') { ctm = mal(ctm, nums(6)); continue; }
    if (op === 'rg') { fill = nums(3); continue; }
    if (op === 'RG') { stroke = nums(3); continue; }
    if (op === 'g') { fill = grau(nums(1)[0]); continue; }
    if (op === 'G') { stroke = grau(nums(1)[0]); continue; }
    if (op === 'w' || op === 'J' || op === 'j' || op === 'M' || op === 'Tc' || op === 'Tw' || op === 'Tz' || op === 'TL' || op === 'i' || op === 'ca' || op === 'CA') { nums(1); continue; }
    if (op === 'm') { const [x, y] = nums(2); move(x, y); continue; }
    if (op === 'l') { const [x, y] = nums(2); line(x, y); continue; }
    if (op === 'c') {
      const n = nums(6);
      if (!sub) move(n[4], n[5]);
      else { sub.curved = true; sub.pts = [punkt(n[4], n[5])]; }
      continue;
    }
    if (op === 'v' || op === 'y') { nums(4); if (sub) sub.curved = true; continue; }
    if (op === 'h') { if (sub?.pts.length) sub.pts.push(sub.pts[0]); continue; }
    if (op === 're') {
      const [x, y, w, h] = nums(4);
      move(x, y); line(x + w, y); line(x + w, y + h); line(x, y + h); line(x, y);
      continue;
    }
    if (op === 'n' || op === 'W' || op === 'W*') { if (op === 'n') malen(false); continue; }
    if (op === 'S') { malen(true); continue; }
    if (op === 's') { if (sub?.pts.length) sub.pts.push(sub.pts[0]); malen(true); continue; }
    if (op === 'f' || op === 'f*') { malen(false); continue; }
    if (op === 'B' || op === 'B*' || op === 'b' || op === 'b*') {
      if (op === 'b' || op === 'b*') { if (sub?.pts.length) sub.pts.push(sub.pts[0]); }
      malen(true);
      continue;
    }
    if (op === 'BT') { inText = true; tm = [1, 0, 0, 1, 0, 0]; continue; }
    if (op === 'ET') { inText = false; continue; }
    if (op === 'Tm') { tm = nums(6); continue; }
    if (op === 'Td' || op === 'TD') { nums(2); continue; }
    if (op === 'T*') continue;
    if (op === 'Tf') {
      const size = stack.pop();
      const name = stack.pop();
      if (typeof size === 'number') fontSize = size;
      if (name?.t === 'name') font = name.v;
      continue;
    }
    if (op === 'Tj' || op === "'" ) {
      const s = stack.pop();
      if (s?.t === 'str' && inText) texte.push(textAn(s.v, ctm, tm, fontSize, font, fonts));
      continue;
    }
    if (op === 'TJ') { stack.length = 0; continue; }
    if (op === 'd' || op === 'sc' || op === 'SC' || op === 'scn' || op === 'SCN') { stack.length = 0; continue; }
    if (op === 'BI') {
      while (i < tokens.length && tokens[i].v !== 'EI') i++;
      stack.length = 0;
      continue;
    }
  }
  return { segs, texte };
}

function textAn(raw, ctm, tm, fontSize, font, fonts) {
  const m = mal(ctm, tm);
  const map = fonts.get(font);
  let s = '';
  for (let i = 0; i < raw.length; i++) {
    const c = raw.charCodeAt(i);
    if (map?.has(c)) s += map.get(c);
    else if (c >= 32 && c < 127) s += raw[i];
    else if (c === 0x96 || c === 0x97) s += '–';
    else if (c === 0xdf) s += 'ß';
    else if (c === 0xa0) s += ' ';
    else s += ' ';
  }
  s = s.replace(/\s+/g, ' ').trim();
  const groesse = fontSize * (Math.hypot(m[0], m[1]) || 1);
  return { x: m[4], y: m[5], size: groesse, text: s };
}

function lex(src) {
  const out = [];
  let i = 0;
  while (i < src.length) {
    const c = src[i];
    if (c === ' ' || c === '\n' || c === '\r' || c === '\t' || c === '\f') { i++; continue; }
    if (c === '%') { while (i < src.length && src[i] !== '\n') i++; continue; }
    if (c === '(') {
      let j = i + 1, str = '';
      while (j < src.length) {
        if (src[j] === '\\') {
          const n = src[j + 1];
          if (n >= '0' && n <= '7') {
            let oct = n, k = 2;
            while (k < 4 && src[j + k] >= '0' && src[j + k] <= '7') { oct += src[j + k]; k++; }
            str += String.fromCharCode(parseInt(oct, 8));
            j += k;
            continue;
          }
          const map = { n: '\n', r: '\r', t: '\t', b: '\b', f: '\f', '(': '(', ')': ')', '\\': '\\' };
          str += map[n] ?? n ?? '';
          j += 2;
          continue;
        }
        if (src[j] === ')') { j++; break; }
        str += src[j++];
      }
      out.push({ t: 'str', v: str });
      i = j;
      continue;
    }
    if (c === '[' || c === ']') { out.push({ t: 'op', v: c }); i++; continue; }
    if (c === '<' && src[i + 1] === '<') { out.push({ t: 'op', v: '<<' }); i += 2; continue; }
    if (c === '>' && src[i + 1] === '>') { out.push({ t: 'op', v: '>>' }); i += 2; continue; }
    if (c === '<') {
      let j = i + 1, hex = '';
      while (j < src.length && src[j] !== '>') hex += src[j++];
      let str = '';
      const clean = hex.replace(/\s+/g, '');
      for (let k = 0; k + 1 < clean.length; k += 2) str += String.fromCharCode(parseInt(clean.slice(k, k + 2), 16));
      out.push({ t: 'str', v: str });
      i = j + 1;
      continue;
    }
    if (c === '/') {
      let j = i + 1;
      while (j < src.length && !' \n\r\t\f/[]()<>%'.includes(src[j])) j++;
      out.push({ t: 'name', v: src.slice(i + 1, j) });
      i = j;
      continue;
    }
    if (c === '-' || c === '+' || c === '.' || (c >= '0' && c <= '9')) {
      let j = i + 1;
      while (j < src.length && /[\d.]/.test(src[j])) j++;
      const v = parseFloat(src.slice(i, j));
      if (Number.isFinite(v)) { out.push({ t: 'num', v }); i = j; continue; }
    }
    let j = i + 1;
    while (j < src.length && !' \n\r\t\f/[]()<>%'.includes(src[j])) j++;
    out.push({ t: 'op', v: src.slice(i, j) });
    i = j;
  }
  return out;
}

function mal(m, n) {
  const [a, b, c, d, e, f] = m;
  const [a2, b2, c2, d2, e2, f2] = n;
  return [a * a2 + c * b2, b * a2 + d * b2, a * c2 + c * d2, b * c2 + d * d2, a * e2 + c * f2 + e, b * e2 + d * f2 + f];
}
function grau(v) { return [v, v, v]; }
function dunkel(rgb) {
  const [r, g, b] = rgb;
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b);
  if (b > 0.45 && b > r + 0.15 && b > g + 0.08) return false;
  if (g > 0.4 && g > r + 0.15 && g > b + 0.08) return false;
  if (mx - mn < 0.12 && mn > 0.55) return false;
  return mx < 0.45;
}

function struktur(segs) {
  let list = segs.map((s) => ({ ...s }));
  for (let guard = 0; guard < 40; guard++) {
    let hit = null;
    for (let i = 0; i < list.length && !hit; i++) {
      for (const p of [{ x: list[i].x1, y: list[i].y1 }, { x: list[i].x2, y: list[i].y2 }]) {
        for (let j = 0; j < list.length; j++) {
          if (i === j) continue;
          const o = aufStrecke(p, list[j], 2.4);
          if (o) { hit = { j, o }; break; }
        }
        if (hit) break;
      }
    }
    if (!hit) break;
    const s = list[hit.j];
    list.splice(hit.j, 1, { x1: s.x1, y1: s.y1, x2: hit.o.x, y2: hit.o.y }, { x1: hit.o.x, y1: hit.o.y, x2: s.x2, y2: s.y2 });
  }
  const punkte = [];
  const canon = (x, y) => {
    let p = punkte.find((q) => Math.hypot(q.x - x, q.y - y) < 1.6);
    if (!p) { p = { x, y }; punkte.push(p); }
    return p;
  };
  const gesehen = new Set();
  const aus = [];
  for (const s of list) {
    const a = canon(s.x1, s.y1), b = canon(s.x2, s.y2);
    if (Math.hypot(a.x - b.x, a.y - b.y) < 6) continue;
    const key = [[a.x, a.y], [b.x, b.y]].map((pt) => pt.map((n) => Math.round(n * 10) / 10).join(':')).sort().join('|');
    if (gesehen.has(key)) continue;
    gesehen.add(key);
    aus.push({ x1: a.x, y1: a.y, x2: b.x, y2: b.y });
  }
  return aus;
}

function aufStrecke(p, s, tol) {
  const dx = s.x2 - s.x1, dy = s.y2 - s.y1;
  const l2 = dx * dx + dy * dy;
  if (l2 < 1) return null;
  const t = ((p.x - s.x1) * dx + (p.y - s.y1) * dy) / l2;
  if (t <= 0.02 || t >= 0.98) return null;
  const x = s.x1 + t * dx, y = s.y1 + t * dy;
  if (Math.hypot(x - p.x, y - p.y) > tol) return null;
  return { t, x, y };
}

function baue(linien, texte) {
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const s of linien) {
    minX = Math.min(minX, s.x1, s.x2); minY = Math.min(minY, s.y1, s.y2);
    maxX = Math.max(maxX, s.x1, s.x2); maxY = Math.max(maxY, s.y1, s.y2);
  }
  const bw = Math.max(1, maxX - minX), bh = Math.max(1, maxY - minY);
  const fit = 0.72 / Math.max(bw, bh);
  const ox = (1 - bw * fit) / 2, oy = (1 - bh * fit) / 2;
  const q = (n) => Math.round(n * 1e6) / 1e6;
  const mapX = (x) => q(ox + (x - minX) * fit);
  const mapY = (y) => q(oy + (maxY - y) * fit);
  let doc = emptyDoc();
  const gemacht = [];
  for (const s of linien) {
    const vorher = doc.edges.length;
    doc = addLine(doc, { x: mapX(s.x1), y: mapY(s.y1) }, { x: mapX(s.x2), y: mapY(s.y2) }, { plain: true, color: '#111111' });
    if (doc.edges.length > vorher) gemacht.push({ id: doc.edges.at(-1).id, s });
  }
  const masse = texte.map(massText).filter(Boolean);
  const rest = gemacht.slice();
  const treffer = [];
  for (const m of masse) {
    let best = null, bd = 90;
    for (const e of rest) {
      const d = abstand(m, e.s);
      if (d < bd) { bd = d; best = e; }
    }
    if (!best) continue;
    rest.splice(rest.indexOf(best), 1);
    treffer.push({ id: best.id, s: best.s, m });
    doc = setMeasure(doc, best.id, m.value, 'm');
    if (m.name) doc = setEdgeName(doc, best.id, m.name);
  }
  doc = rechteWinkel(doc);
  let hinweis = '';
  if (treffer.length) {
    const lang = treffer.reduce((a, b) => (pdfLen(b.s) > pdfLen(a.s) ? b : a));
    const a = nodeById(doc, doc.edges.find((e) => e.id === lang.id).a);
    const b = nodeById(doc, doc.edges.find((e) => e.id === lang.id).b);
    const norm = Math.hypot(a.x - b.x, a.y - b.y) || 1;
    doc.scale = { metersPerNorm: lang.m.value / norm };
    const h = median(treffer.filter((t) => Math.abs(t.s.x2 - t.s.x1) >= Math.abs(t.s.y2 - t.s.y1)).map((t) => pdfLen(t.s) / t.m.value));
    const v = median(treffer.filter((t) => Math.abs(t.s.y2 - t.s.y1) > Math.abs(t.s.x2 - t.s.x1)).map((t) => pdfLen(t.s) / t.m.value));
    if (h && v && (Math.max(h, v) / Math.min(h, v) > 1.15)) {
      hinweis = 'Maße übernommen. Breite und Höhe der Vorlage sind unterschiedlich maßstäblich; es gelten die eingetragenen Zahlen.';
    }
  }
  const ueberschrift = texte.filter((t) => t.text && !massText(t)).sort((a, b) => b.size - a.size || b.y - a.y);
  const title = (ueberschrift[0]?.text || '').slice(0, 80);
  const subtitle = ueberschrift.find((t) => t !== ueberschrift[0] && t.size <= (ueberschrift[0]?.size || 99));
  if (subtitle?.text && subtitle.size >= 8) doc = addText(doc, 0.08, 0.05, subtitle.text.slice(0, 80));
  return { doc, title, hinweis };
}

function massText(t) {
  const m = String(t.text || '').match(/(\d{1,4}(?:[.,]\d{1,3})?)\s*m\b/i);
  if (!m) return null;
  const value = parseFloat(m[1].replace(',', '.'));
  if (!Number.isFinite(value) || value <= 0) return null;
  const wort = String(t.text).match(/([A-Za-zÄÖÜäöüß]{3,})\s+\d/);
  const name = wort ? wort[1].charAt(0).toUpperCase() + wort[1].slice(1).toLowerCase() : '';
  return { ...t, value, name };
}
function pdfLen(s) { return Math.hypot(s.x2 - s.x1, s.y2 - s.y1); }
function abstand(t, s) {
  const dx = s.x2 - s.x1, dy = s.y2 - s.y1;
  const l2 = dx * dx + dy * dy || 1;
  let u = ((t.x - s.x1) * dx + (t.y - s.y1) * dy) / l2;
  u = Math.max(0, Math.min(1, u));
  return Math.hypot(t.x - (s.x1 + u * dx), t.y - (s.y1 + u * dy));
}
function median(xs) {
  const a = xs.filter((n) => n > 0).sort((p, q) => p - q);
  if (!a.length) return 0;
  return a[Math.floor(a.length / 2)];
}
function rechteWinkel(doc) {
  const d = JSON.parse(JSON.stringify(doc));
  d.rights = d.rights || [];
  for (const n of d.nodes) {
    const es = d.edges.filter((e) => e.a === n.id || e.b === n.id);
    for (let i = 0; i < es.length; i++) {
      for (let j = i + 1; j < es.length; j++) {
        const v1 = richtung(d, n, es[i]);
        const v2 = richtung(d, n, es[j]);
        if (Math.abs(v1.x * v2.x + v1.y * v2.y) < 0.2) {
          const key = [es[i].id, es[j].id].sort().join('|');
          if (d.rights.some((r) => r.node === n.id && [r.e1, r.e2].sort().join('|') === key)) continue;
          d.rights.push({ id: 'r' + (d.next++), node: n.id, e1: es[i].id, e2: es[j].id, fromSnap: true });
        }
      }
    }
  }
  return d;
}
function richtung(doc, n, e) {
  const o = nodeById(doc, e.a === n.id ? e.b : e.a);
  const dx = o.x - n.x, dy = o.y - n.y, l = Math.hypot(dx, dy) || 1;
  return { x: dx / l, y: dy / l };
}

function jpegAus(objs) {
  for (const o of objs.values()) {
    if (!/\/Subtype\s*\/Image/.test(o.dict) || !/\/DCTDecode/.test(o.dict) || !o.bytes?.length) continue;
    return o.bytes;
  }
  return null;
}
