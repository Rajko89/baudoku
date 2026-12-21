// Leichtes 3D-Gebäudemodell ohne externe Bibliothek. Canvas, offline nutzbar.
import { ergaenzeAufmass, aufmassForm, zeichnungsMasse } from './aufmass-blatt.js';
import { nordVektor, ausrichtungText } from './mengen.js';

const r2 = (n) => Math.round(n * 100) / 100;

function v(x, y, z) { return { x, y, z }; }
function sub(a, b) { return v(a.x - b.x, a.y - b.y, a.z - b.z); }
function cross(a, b) { return v(a.y * b.z - a.z * b.y, a.z * b.x - a.x * b.z, a.x * b.y - a.y * b.x); }
function dot(a, b) { return a.x * b.x + a.y * b.y + a.z * b.z; }
function len(a) { return Math.hypot(a.x, a.y, a.z) || 1; }
function norm(a) { const l = len(a); return v(a.x / l, a.y / l, a.z / l); }

function face(pts, art) {
  let punkte = pts;
  let n = punkte.length >= 3 ? norm(cross(sub(punkte[1], punkte[0]), sub(punkte[2], punkte[0]))) : v(0, 0, 1);
  if ((art === 'dach' || art === 'giebel') && n.z < 0) {
    punkte = [...punkte].reverse();
    n = norm(cross(sub(punkte[1], punkte[0]), sub(punkte[2], punkte[0])));
  }
  return { pts: punkte, art, n };
}

function wand(a, b, h) {
  return face([v(a[0], a[1], 0), v(b[0], b[1], 0), v(b[0], b[1], h), v(a[0], a[1], h)], 'wand');
}

function kante(a, b, art) {
  return { a, b, art };
}

function rechteckWaende(L, B, H) {
  return [
    wand([0, 0], [L, 0], H),
    wand([L, 0], [L, B], H),
    wand([L, B], [0, B], H),
    wand([0, B], [0, 0], H),
  ];
}

function lUmriss(L, B, S, T) {
  return [[0, 0], [S, 0], [S, B - T], [L, B - T], [L, B], [0, B]];
}

function lWaende(L, B, S, T, H) {
  const p = lUmriss(L, B, S, T);
  return p.map((a, i) => wand(a, p[(i + 1) % p.length], H));
}

function sattelDach(L, B, H, rise, U) {
  const zT = H;
  const y0 = -U, y1 = B + U, x0 = -U, x1 = L + U;
  const firstZ = H + rise;
  const links = [
    face([v(x0, y0, zT), v(x1, y0, zT), v(x1, B / 2, firstZ), v(x0, B / 2, firstZ)], 'dach'),
    face([v(x0, y1, zT), v(x1, y1, zT), v(x1, B / 2, firstZ), v(x0, B / 2, firstZ)], 'dach'),
  ];
  const giebel = [
    face([v(0, 0, H), v(0, B, H), v(0, B / 2, firstZ)], 'giebel'),
    face([v(L, 0, H), v(L, B / 2, firstZ), v(L, B, H)], 'giebel'),
  ];
  const kanten = [
    kante(v(x0, B / 2, firstZ), v(x1, B / 2, firstZ), 'first'),
    kante(v(x0, y0, zT), v(x1, y0, zT), 'traufe'),
    kante(v(x0, y1, zT), v(x1, y1, zT), 'traufe'),
    kante(v(x0, y0, zT), v(x0, B / 2, firstZ), 'ortgang'),
    kante(v(x0, y1, zT), v(x0, B / 2, firstZ), 'ortgang'),
    kante(v(x1, y0, zT), v(x1, B / 2, firstZ), 'ortgang'),
    kante(v(x1, y1, zT), v(x1, B / 2, firstZ), 'ortgang'),
  ];
  return { faces: [...links, ...giebel], kanten, firstZ };
}

function pultDach(L, B, H, rise, U) {
  const zT = H;
  const zF = H + rise;
  const x0 = -U, x1 = L + U, y0 = -U, y1 = B + U;
  const dach = face([v(x0, y1, zT), v(x1, y1, zT), v(x1, y0, zF), v(x0, y0, zF)], 'dach');
  const giebelL = face([v(0, 0, H), v(0, B, H), v(0, 0, zF)], 'giebel');
  const giebelR = face([v(L, 0, H), v(L, 0, zF), v(L, B, H)], 'giebel');
  const hoch = face([v(0, 0, H), v(L, 0, H), v(L, 0, zF), v(0, 0, zF)], 'wand');
  return {
    faces: [dach, giebelL, giebelR, hoch],
    kanten: [
      kante(v(x0, y0, zF), v(x1, y0, zF), 'first'),
      kante(v(x0, y1, zT), v(x1, y1, zT), 'traufe'),
    ],
    firstZ: zF,
  };
}

function walmDach(L, B, first, H, rise, U) {
  const F = Math.min(L - 0.2, Math.max(0.2, first));
  const s = (L - F) / 2;
  const zT = H, zF = H + rise;
  const x0 = -U, x1 = L + U, y0 = -U, y1 = B + U;
  const rl = v(s, B / 2, zF), rr = v(L - s, B / 2, zF);
  const faces = [
    face([v(x0, y0, zT), v(x1, y0, zT), rr, rl], 'dach'),
    face([v(x1, y1, zT), v(x0, y1, zT), rl, rr], 'dach'),
    face([v(x0, y0, zT), rl, v(x0, y1, zT)], 'dach'),
    face([v(x1, y0, zT), v(x1, y1, zT), rr], 'dach'),
  ];
  const kanten = [
    kante(rl, rr, 'first'),
    kante(v(x0, y0, zT), rl, 'grat'),
    kante(v(x0, y1, zT), rl, 'grat'),
    kante(v(x1, y0, zT), rr, 'grat'),
    kante(v(x1, y1, zT), rr, 'grat'),
  ];
  return { faces, kanten, firstZ: zF };
}

function krueppelDach(L, B, walm, H, rise) {
  const kw = Math.min(walm, B / 2 - 0.2, L / 2 - 0.2);
  const zF = H + rise;
  const zK = H + rise * (1 - kw / (B / 2 || 1));
  const rl = v(kw, B / 2, zF), rr = v(L - kw, B / 2, zF);
  const faces = [
    face([v(0, 0, H), v(L, 0, H), rr, rl], 'dach'),
    face([v(L, B, H), v(0, B, H), rl, rr], 'dach'),
    face([v(0, B / 2 - kw, zK), rl, v(0, B / 2 + kw, zK)], 'dach'),
    face([v(L, B / 2 - kw, zK), v(L, B / 2 + kw, zK), rr], 'dach'),
    face([v(0, 0, H), v(0, B, H), v(0, B / 2 + kw, zK), v(0, B / 2 - kw, zK)], 'giebel'),
    face([v(L, 0, H), v(L, B / 2 - kw, zK), v(L, B / 2 + kw, zK), v(L, B, H)], 'giebel'),
  ];
  return {
    faces,
    kanten: [
      kante(rl, rr, 'first'),
      kante(v(0, B / 2 - kw, zK), rl, 'grat'),
      kante(v(0, B / 2 + kw, zK), rl, 'grat'),
      kante(v(L, B / 2 - kw, zK), rr, 'grat'),
      kante(v(L, B / 2 + kw, zK), rr, 'grat'),
    ],
    firstZ: zF,
  };
}

function mansardDach(L, B, knick, H, neigung) {
  const K = Math.min(knick, B / 2 - 0.3);
  const unten = Math.max(neigung || 60, 40);
  const oben = Math.max(18, Math.min(35, unten * 0.5));
  const zK = H + K * Math.tan(unten * Math.PI / 180);
  const zF = zK + (B / 2 - K) * Math.tan(oben * Math.PI / 180);
  const faces = [
    face([v(0, 0, H), v(L, 0, H), v(L, K, zK), v(0, K, zK)], 'dach'),
    face([v(0, K, zK), v(L, K, zK), v(L, B / 2, zF), v(0, B / 2, zF)], 'dach'),
    face([v(L, B, H), v(0, B, H), v(0, B - K, zK), v(L, B - K, zK)], 'dach'),
    face([v(L, B - K, zK), v(0, B - K, zK), v(0, B / 2, zF), v(L, B / 2, zF)], 'dach'),
    face([v(0, 0, H), v(0, B, H), v(0, B - K, zK), v(0, B / 2, zF), v(0, K, zK)], 'giebel'),
    face([v(L, 0, H), v(L, K, zK), v(L, B / 2, zF), v(L, B - K, zK), v(L, B, H)], 'giebel'),
  ];
  return {
    faces,
    kanten: [
      kante(v(0, B / 2, zF), v(L, B / 2, zF), 'first'),
      kante(v(0, K, zK), v(L, K, zK), 'knick'),
      kante(v(0, B - K, zK), v(L, B - K, zK), 'knick'),
    ],
    firstZ: zF,
  };
}

function winkelDach(L, B, S, T, H, rise) {
  const zF = H + rise;
  const kreuzX = S / 2, kreuzY = B - T / 2;
  const tH = T / 2, tV = S / 2;
  let Vx, Vy;
  if (tH <= tV) { Vx = S - tH; Vy = B - T / 2; }
  else { Vx = S / 2; Vy = (B - T) + tV; }
  const top = v(kreuzX, 0, zF);
  const kreuz = v(kreuzX, kreuzY, zF);
  const recht = v(L, kreuzY, zF);
  const tal = v(Vx, Vy, H + rise * 0.15);
  const faces = [
    face([v(0, 0, H), v(S, 0, H), top], 'dach'),
    face([v(0, 0, H), top, kreuz, v(0, B, H)], 'dach'),
    face([v(0, B, H), kreuz, v(S, B, H)], 'dach'),
    face([v(S, B, H), kreuz, recht, v(L, B, H)], 'dach'),
    face([v(L, B, H), recht, v(L, B - T, H)], 'dach'),
    face([v(L, B - T, H), recht, kreuz, tal, v(S, B - T, H)], 'dach'),
    face([v(S, 0, H), v(S, B - T, H), tal, kreuz, top], 'dach'),
    face([v(0, 0, H), v(0, B, H), v(0, B / 2, zF)], 'giebel'),
    face([v(L, B - T, H), v(L, kreuzY, zF), v(L, B, H)], 'giebel'),
  ];
  return {
    faces,
    kanten: [
      kante(top, kreuz, 'first'),
      kante(kreuz, recht, 'first'),
      kante(v(S, B - T, H), tal, 'kehle'),
    ],
    firstZ: zF,
  };
}

function flachDach(umriss, H, U) {
  const dick = 0.18;
  const z = H + dick;
  const faces = [face(umriss.map((p) => v(p[0], p[1], z)), 'dach')];
  for (let i = 0; i < umriss.length; i++) {
    const a = umriss[i], b = umriss[(i + 1) % umriss.length];
    faces.push(face([v(a[0], a[1], H), v(b[0], b[1], H), v(b[0], b[1], z), v(a[0], a[1], z)], 'attika'));
  }
  if (U > 0) {
    faces.push(face(umriss.map((p) => v(p[0], p[1], H + 0.02)), 'dach'));
  }
  return { faces, kanten: umriss.map((a, i) => kante(v(a[0], a[1], z), v(umriss[(i + 1) % umriss.length][0], umriss[(i + 1) % umriss.length][1], z), 'attika')), firstZ: z };
}

export function baueModell(formId, eingabe = {}, manuell = [], skizze = null) {
  const form = aufmassForm(formId);
  if (!form) return null;
  const stand = ergaenzeAufmass(formId, eingabe, manuell);
  const w = stand.werte;
  const L = w.trauflaenge, B = w.breite, H = w.traufhoehe;
  const rise = Math.max(0, (w.firsthoehe || H) - H);
  const U = w.ueberstand || 0;
  let faces = [];
  let kanten = [];
  let firstZ = w.firsthoehe || H;
  if (formId === 'flach-rechteck') {
    faces = rechteckWaende(L, B, H);
    const dach = flachDach([[0, 0], [L, 0], [L, B], [0, B]], H, U);
    faces.push(...dach.faces); kanten = dach.kanten; firstZ = dach.firstZ;
  } else if (formId === 'flach-l') {
    const S = w.schenkel, T = w.steg;
    faces = lWaende(L, B, S, T, H);
    const dach = flachDach(lUmriss(L, B, S, T), H, U);
    faces.push(...dach.faces); kanten = dach.kanten; firstZ = dach.firstZ;
  } else if (formId === 'winkeldach') {
    const S = w.schenkel, T = w.steg;
    faces = lWaende(L, B, S, T, H);
    const dach = winkelDach(L, B, S, T, H, rise);
    faces.push(...dach.faces); kanten = dach.kanten; firstZ = dach.firstZ;
  } else {
    faces = rechteckWaende(L, B, H);
    let dach;
    if (formId === 'pultdach') dach = pultDach(L, B, H, rise, U);
    else if (formId === 'walmdach') dach = walmDach(L, B, w.first, H, rise, U);
    else if (formId === 'krueppelwalm') dach = krueppelDach(L, B, w.walm, H, rise);
    else if (formId === 'mansard') dach = mansardDach(L, B, w.knick, H, w.neigung);
    else dach = sattelDach(L, B, H, rise, U);
    faces.push(...dach.faces); kanten = dach.kanten; firstZ = dach.firstZ;
  }
  const boden = formId === 'flach-l' || formId === 'winkeldach'
    ? face(lUmriss(L, B, w.schenkel, w.steg).map((p) => v(p[0], p[1], 0)).reverse(), 'boden')
    : face([v(0, 0, 0), v(0, B, 0), v(L, B, 0), v(L, 0, 0)], 'boden');
  faces.unshift(boden);
  const basis = {
    form: formId,
    werte: stand.werte,
    faces,
    kanten,
    traufZ: H,
    firstZ,
  };
  const detail = ergaenzeDetails(basis, skizze);
  faces = detail.faces;
  kanten = detail.kanten;
  const zs = faces.flatMap((f) => f.pts.map((p) => p.z));
  const xs = faces.flatMap((f) => f.pts.map((p) => p.x));
  const ys = faces.flatMap((f) => f.pts.map((p) => p.y));
  return {
    form: formId,
    name: form.name,
    faces,
    kanten,
    kennzahlen: stand.kennzahlen,
    werte: stand.werte,
    box: {
      minX: Math.min(...xs), maxX: Math.max(...xs),
      minY: Math.min(...ys), maxY: Math.max(...ys),
      minZ: Math.min(...zs), maxZ: Math.max(...zs),
    },
    firstZ: r2(firstZ),
    traufZ: r2(H),
    flach: formId.startsWith('flach'),
    symbole: detail.symbole,
    details: detail.details,
    struktur: detail.struktur,
  };
}

const SYMBOL_ARTEN = new Set(['kamin', 'velux', 'fenster', 'gaube', 'lichtkuppel', 'rwa', 'dachausstieg', 'gully', 'sekurant', 'luefter', 'regenfallrohr']);

function inPolyXY(pts, x, y) {
  let drin = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const a = pts[i], b = pts[j];
    if ((a.y > y) !== (b.y > y) && x < (b.x - a.x) * (y - a.y) / ((b.y - a.y) || 1e-9) + a.x) drin = !drin;
  }
  return drin;
}

function hoeheAufFlaeche(f, x, y) {
  const p = f.pts[0];
  if (Math.abs(f.n.z) < 1e-6) return null;
  return p.z - (f.n.x * (x - p.x) + f.n.y * (y - p.y)) / f.n.z;
}

export function punktAufDach(faces, x, y) {
  let best = null;
  for (const f of faces || []) {
    if (f.art !== 'dach' || f.pts.length < 3) continue;
    if (!inPolyXY(f.pts, x, y)) continue;
    const z = hoeheAufFlaeche(f, x, y);
    if (z == null || !Number.isFinite(z)) continue;
    if (!best || z >= best.z - 1e-6) best = { x, y, z, n: f.n };
  }
  return best;
}

function dachRahmen(doc, formId, werte) {
  const nodes = doc?.nodes || [];
  if (nodes.length >= 2) {
    const xs = nodes.map((n) => n.x), ys = nodes.map((n) => n.y);
    return { minX: Math.min(...xs), maxX: Math.max(...xs), minY: Math.min(...ys), maxY: Math.max(...ys) };
  }
  const masse = zeichnungsMasse(formId, werte || {});
  const bw = masse.laenge, bh = masse.breite;
  const fit = 0.64 / Math.max(bw, bh);
  return {
    minX: (1 - bw * fit) / 2,
    maxX: (1 - bw * fit) / 2 + bw * fit,
    minY: (1 - bh * fit) / 2,
    maxY: (1 - bh * fit) / 2 + bh * fit,
  };
}

export function skizzeZuMeter(doc, formId, werte, nx, ny) {
  const rahmen = dachRahmen(doc, formId, werte);
  const L = werte.trauflaenge || werte.laenge || 12;
  const B = werte.breite || 8;
  const tx = (nx - rahmen.minX) / Math.max(1e-6, rahmen.maxX - rahmen.minX);
  const ty = (ny - rahmen.minY) / Math.max(1e-6, rahmen.maxY - rahmen.minY);
  return { x: tx * L, y: ty * B };
}

export function projiziereSymbol(formId, werte, doc, shape, faces) {
  const lage = skizzeZuMeter(doc, formId, werte, shape.x, shape.y);
  const dach = punktAufDach(faces, lage.x, lage.y);
  return { kind: shape.kind, x: lage.x, y: lage.y, z: dach ? dach.z : null, n: dach?.n || null, aufDach: !!dach };
}

function kasten(cx, cy, z0, z1, sx, sy, art) {
  const x0 = cx - sx / 2, x1 = cx + sx / 2, y0 = cy - sy / 2, y1 = cy + sy / 2;
  return [
    face([v(x0, y0, z1), v(x1, y0, z1), v(x1, y1, z1), v(x0, y1, z1)], art),
    face([v(x0, y0, z0), v(x0, y1, z0), v(x1, y1, z0), v(x1, y0, z0)], art),
    face([v(x0, y0, z0), v(x1, y0, z0), v(x1, y0, z1), v(x0, y0, z1)], art),
    face([v(x1, y0, z0), v(x1, y1, z0), v(x1, y1, z1), v(x1, y0, z1)], art),
    face([v(x1, y1, z0), v(x0, y1, z0), v(x0, y1, z1), v(x1, y1, z1)], art),
    face([v(x0, y1, z0), v(x0, y0, z0), v(x0, y0, z1), v(x0, y1, z1)], art),
  ];
}

function dachLage(n) {
  const nn = n && Math.hypot(n.x, n.y, n.z) > 0.2 ? norm(n) : v(0, 0, 1);
  let tx = v(1, 0, 0);
  if (Math.abs(dot(tx, nn)) > 0.92) tx = v(0, 1, 0);
  const u = norm(cross(nn, tx));
  const w = norm(cross(nn, u));
  return { n: nn, u, w };
}

function flachAufDach(p, lage, du, dw, art) {
  const { u, w, n } = lage;
  const o = v(p.x + n.x * 0.03, p.y + n.y * 0.03, p.z + n.z * 0.03);
  const pt = (a, b) => v(o.x + u.x * a + w.x * b, o.y + u.y * a + w.y * b, o.z + u.z * a + w.z * b);
  return face([pt(-du, -dw), pt(du, -dw), pt(du, dw), pt(-du, dw)], art);
}

function koerperAufDach(p, lage, du, dw, hoehe, art) {
  const { u, w, n } = lage;
  const unten = (a, b) => v(p.x + u.x * a + w.x * b, p.y + u.y * a + w.y * b, p.z + u.z * a + w.z * b);
  const oben = (a, b) => v(unten(a, b).x + n.x * hoehe, unten(a, b).y + n.y * hoehe, unten(a, b).z + n.z * hoehe);
  return [
    face([oben(-du, -dw), oben(du, -dw), oben(du, dw), oben(-du, dw)], art),
    face([unten(-du, -dw), unten(du, -dw), oben(du, -dw), oben(-du, -dw)], art),
    face([unten(du, -dw), unten(du, dw), oben(du, dw), oben(du, -dw)], art),
    face([unten(du, dw), unten(-du, dw), oben(-du, dw), oben(du, dw)], art),
    face([unten(-du, dw), unten(-du, -dw), oben(-du, -dw), oben(-du, dw)], art),
  ];
}

function symbolFaces(sym) {
  const p = v(sym.x, sym.y, sym.z);
  const lage = dachLage(sym.n);
  const kind = sym.kind;
  if (kind === 'kamin') {
    return [
      ...kasten(p.x, p.y, p.z - 0.05, p.z + 1.05, 0.55, 0.55, 'kamin'),
      ...kasten(p.x, p.y, p.z + 1.05, p.z + 1.22, 0.72, 0.72, 'kaminkopf'),
    ];
  }
  if (kind === 'velux' || kind === 'fenster') {
    return [
      flachAufDach(p, lage, 0.55, 0.78, 'rahmen'),
      flachAufDach(v(p.x + lage.n.x * 0.03, p.y + lage.n.y * 0.03, p.z + lage.n.z * 0.03), lage, 0.42, 0.62, 'glas'),
    ];
  }
  if (kind === 'gaube') {
    const { u, w, n } = lage;
    const fuss = 0.7, tief = 0.55, hoch = 0.85;
    const ecke = (a, b, h) => v(p.x + u.x * a + w.x * b + n.x * h, p.y + u.y * a + w.y * b + n.y * h, p.z + u.z * a + w.z * b + n.z * h);
    return [
      face([ecke(-fuss, -tief, 0), ecke(fuss, -tief, 0), ecke(fuss, -tief, hoch), ecke(-fuss, -tief, hoch)], 'gaube'),
      face([ecke(-fuss, tief, 0), ecke(-fuss, -tief, 0), ecke(-fuss, -tief, hoch), ecke(-fuss, tief, hoch * 0.55)], 'gaube'),
      face([ecke(fuss, -tief, 0), ecke(fuss, tief, 0), ecke(fuss, tief, hoch * 0.55), ecke(fuss, -tief, hoch)], 'gaube'),
      face([ecke(-fuss, -tief, hoch), ecke(fuss, -tief, hoch), ecke(fuss, tief, hoch * 0.55), ecke(-fuss, tief, hoch * 0.55)], 'dach'),
      flachAufDach(v(p.x - u.x * tief * 0.15, p.y - u.y * tief * 0.15, p.z + 0.28), lage, 0.28, 0.22, 'glas'),
    ];
  }
  if (kind === 'lichtkuppel' || kind === 'rwa') {
    return [
      ...koerperAufDach(p, lage, 0.62, 0.62, 0.2, kind === 'rwa' ? 'rwa' : 'kranz'),
      flachAufDach(v(p.x + lage.n.x * 0.2, p.y + lage.n.y * 0.2, p.z + lage.n.z * 0.2), lage, 0.52, 0.52, 'kuppel'),
    ];
  }
  if (kind === 'dachausstieg') {
    return [
      ...koerperAufDach(p, lage, 0.42, 0.5, 0.12, 'rahmen'),
      flachAufDach(v(p.x + lage.n.x * 0.12, p.y + lage.n.y * 0.12, p.z + lage.n.z * 0.12), lage, 0.34, 0.4, 'deckel'),
    ];
  }
  if (kind === 'gully') return [flachAufDach(p, lage, 0.22, 0.22, 'gully'), flachAufDach(p, lage, 0.1, 0.1, 'gullyinnen')];
  if (kind === 'sekurant') return kasten(p.x, p.y, p.z, p.z + 0.28, 0.08, 0.08, 'sekurant');
  if (kind === 'luefter') {
    return [
      ...kasten(p.x, p.y, p.z, p.z + 0.42, 0.16, 0.16, 'luefter'),
      ...kasten(p.x, p.y, p.z + 0.42, p.z + 0.52, 0.28, 0.28, 'luefter'),
    ];
  }
  return [];
}

function rinneEntlang(a, b, mitte) {
  const dx = b.x - a.x, dy = b.y - a.y;
  const len = Math.hypot(dx, dy) || 1;
  let ox = -dy / len, oy = dx / len;
  const mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2;
  if ((mx - mitte.x) * ox + (my - mitte.y) * oy < 0) { ox = -ox; oy = -oy; }
  const r = 0.14;
  const innenA = v(a.x, a.y, a.z - 0.02), innenB = v(b.x, b.y, b.z - 0.02);
  const aussenA = v(a.x + ox * r * 1.6, a.y + oy * r * 1.6, a.z - 0.02);
  const aussenB = v(b.x + ox * r * 1.6, b.y + oy * r * 1.6, b.z - 0.02);
  const bodenA = v(a.x + ox * r * 0.8, a.y + oy * r * 0.8, a.z - r);
  const bodenB = v(b.x + ox * r * 0.8, b.y + oy * r * 0.8, b.z - r);
  return [
    face([innenA, innenB, bodenB, bodenA], 'rinne'),
    face([bodenA, bodenB, aussenB, aussenA], 'rinne'),
    face([innenA, aussenA, v(aussenA.x, aussenA.y, aussenA.z + 0.04), v(innenA.x, innenA.y, innenA.z + 0.04)], 'rinne'),
    face([aussenB, innenB, v(innenB.x, innenB.y, innenB.z + 0.04), v(aussenB.x, aussenB.y, aussenB.z + 0.04)], 'rinne'),
  ];
}

function fallrohrFaces(x, y, zOben) {
  const faces = kasten(x, y, 0.28, Math.max(0.5, zOben - 0.06), 0.16, 0.16, 'fallrohr');
  faces.push(...kasten(x, y, Math.max(0.5, zOben - 0.28), zOben + 0.02, 0.2, 0.2, 'fallrohr'));
  return faces;
}

function naechsteWand(x, y, L, B, umriss) {
  const ring = umriss || [[0, 0], [L, 0], [L, B], [0, B]];
  let best = null;
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i], b = ring[(i + 1) % ring.length];
    const dx = b[0] - a[0], dy = b[1] - a[1];
    const l2 = dx * dx + dy * dy || 1;
    const t = Math.max(0.04, Math.min(0.96, ((x - a[0]) * dx + (y - a[1]) * dy) / l2));
    const px = a[0] + dx * t, py = a[1] + dy * t;
    const d = Math.hypot(px - x, py - y);
    if (!best || d < best.d) best = { x: px, y: py, d };
  }
  return best;
}

function traufKanten(faces) {
  const kanten = [];
  for (const f of faces) {
    if (f.art !== 'dach' || f.pts.length < 3) continue;
    const minZ = Math.min(...f.pts.map((p) => p.z));
    for (let i = 0; i < f.pts.length; i++) {
      const a = f.pts[i], b = f.pts[(i + 1) % f.pts.length];
      if (Math.abs(a.z - minZ) < 0.04 && Math.abs(b.z - minZ) < 0.04 && Math.hypot(a.x - b.x, a.y - b.y) > 0.3) {
        kanten.push({ a, b });
      }
    }
  }
  return kanten;
}

function sockelFaces(umriss) {
  const faces = [];
  const h = 0.28;
  for (let i = 0; i < umriss.length; i++) {
    const a = umriss[i], b = umriss[(i + 1) % umriss.length];
    faces.push(face([v(a[0], a[1], 0), v(b[0], b[1], 0), v(b[0], b[1], h), v(a[0], a[1], h)], 'sockel'));
  }
  return faces;
}

function strukturLinien(faces, flach) {
  const linien = [];
  for (const f of faces) {
    if (f.art !== 'dach' || f.pts.length < 3) continue;
    const xs = f.pts.map((p) => p.x), ys = f.pts.map((p) => p.y);
    const minX = Math.min(...xs), maxX = Math.max(...xs), minY = Math.min(...ys), maxY = Math.max(...ys);
    if (flach) {
      for (let y = minY + 0.7; y < maxY - 0.2; y += 0.9) {
        const a = punktAufDach([f], minX + 0.15, y), b = punktAufDach([f], maxX - 0.15, y);
        if (a && b) linien.push({ a: v(a.x, a.y, a.z + 0.01), b: v(b.x, b.y, b.z + 0.01), art: 'bahn' });
      }
    } else {
      const schritt = 0.38;
      for (let y = minY + schritt; y < maxY - 0.08; y += schritt) {
        let start = null;
        for (let x = minX; x <= maxX; x += 0.2) {
          const p = inPolyXY(f.pts, x, y) ? { x, y, z: hoeheAufFlaeche(f, x, y) } : null;
          if (p && p.z != null) {
            if (!start) start = p;
          } else if (start) {
            linien.push({ a: v(start.x, start.y, start.z + 0.012), b: v(x - 0.2, y, (hoeheAufFlaeche(f, x - 0.2, y) || start.z) + 0.012), art: 'ziegel' });
            start = null;
          }
        }
        if (start) linien.push({ a: v(start.x, start.y, start.z + 0.012), b: v(maxX, y, (hoeheAufFlaeche(f, maxX, y) || start.z) + 0.012), art: 'ziegel' });
      }
    }
  }
  return linien;
}

function attikaAbschluss(umriss, H) {
  const z = H + 0.2;
  return umriss.map((a, i) => {
    const b = umriss[(i + 1) % umriss.length];
    return face([v(a[0], a[1], z), v(b[0], b[1], z), v(b[0], b[1], z + 0.05), v(a[0], a[1], z + 0.05)], 'rand');
  });
}

function ergaenzeDetails(basis, skizze) {
  const w = basis.werte;
  const L = w.trauflaenge, B = w.breite, H = w.traufhoehe;
  const flach = basis.form.startsWith('flach');
  const umriss = basis.form === 'flach-l' || basis.form === 'winkeldach'
    ? lUmriss(L, B, w.schenkel, w.steg)
    : [[0, 0], [L, 0], [L, B], [0, B]];
  const mitte = { x: L / 2, y: B / 2 };
  const faces = [...basis.faces, ...sockelFaces(umriss)];
  const kanten = [...basis.kanten];
  let rinnen = 0;
  if (flach) {
    faces.push(...attikaAbschluss(umriss, H));
  } else {
    for (const k of traufKanten(basis.faces)) {
      faces.push(...rinneEntlang(k.a, k.b, mitte));
      rinnen += 1;
    }
  }
  const shapes = (skizze?.shapes || []).filter((s) => SYMBOL_ARTEN.has(s.kind));
  const symbole = [];
  const fallrohre = [];
  for (const shape of shapes) {
    const proj = projiziereSymbol(basis.form, w, skizze, shape, basis.faces);
    if (shape.kind === 'regenfallrohr') {
      const wand = naechsteWand(proj.x, proj.y, L, B, umriss);
      if (wand) {
        const dx = wand.x - L / 2, dy = wand.y - B / 2, len = Math.hypot(dx, dy) || 1;
        fallrohre.push({ x: wand.x + dx / len * 0.1, y: wand.y + dy / len * 0.1, quelle: 'skizze' });
      }
      symbole.push({ ...proj, kind: 'regenfallrohr', wand });
      continue;
    }
    if (!proj.aufDach) continue;
    symbole.push(proj);
    faces.push(...symbolFaces(proj));
  }
  if (!fallrohre.length && !flach) {
    const ecken = umriss;
    for (const e of ecken) {
      const dx = e[0] - L / 2, dy = e[1] - B / 2, len = Math.hypot(dx, dy) || 1;
      fallrohre.push({ x: e[0] + dx / len * 0.1, y: e[1] + dy / len * 0.1, quelle: 'standard' });
    }
  } else if (!fallrohre.length && flach) {
    fallrohre.push({ x: umriss[0][0], y: umriss[0][1], quelle: 'standard' });
    fallrohre.push({ x: umriss[2][0], y: umriss[2][1], quelle: 'standard' });
  }
  for (const rohr of fallrohre) faces.push(...fallrohrFaces(rohr.x, rohr.y, H));
  return {
    faces,
    kanten,
    symbole,
    struktur: strukturLinien(basis.faces, flach),
    details: { rinnen, fallrohre: fallrohre.length, sockel: true, quelleFallrohr: fallrohre[0]?.quelle || 'keine' },
  };
}

function farbe(art, licht, flach) {
  const t = Math.max(0.28, Math.min(1, licht));
  if (art === 'dach') return flach
    ? `rgb(${Math.round(150 * t)},${Math.round(154 * t)},${Math.round(148 * t)})`
    : `rgb(${Math.round(168 * t)},${Math.round(72 * t)},${Math.round(48 * t)})`;
  if (art === 'giebel') return `rgb(${Math.round(214 * t)},${Math.round(196 * t)},${Math.round(168 * t)})`;
  if (art === 'attika' || art === 'rand') return `rgb(${Math.round(168 * t)},${Math.round(176 * t)},${Math.round(184 * t)})`;
  if (art === 'boden') return `rgb(${Math.round(90 * t)},${Math.round(110 * t)},${Math.round(86 * t)})`;
  if (art === 'sockel') return `rgb(${Math.round(120 * t)},${Math.round(112 * t)},${Math.round(102 * t)})`;
  if (art === 'rinne' || art === 'fallrohr') return `rgb(${Math.round(92 * t)},${Math.round(108 * t)},${Math.round(120 * t)})`;
  if (art === 'kamin' || art === 'kaminkopf') return `rgb(${Math.round(150 * t)},${Math.round(78 * t)},${Math.round(58 * t)})`;
  if (art === 'glas' || art === 'kuppel') return `rgb(${Math.round(120 * t)},${Math.round(168 * t)},${Math.round(196 * t)})`;
  if (art === 'rahmen' || art === 'deckel' || art === 'kranz') return `rgb(${Math.round(70 * t)},${Math.round(78 * t)},${Math.round(86 * t)})`;
  if (art === 'rwa') return `rgb(${Math.round(196 * t)},${Math.round(64 * t)},${Math.round(42 * t)})`;
  if (art === 'gaube') return `rgb(${Math.round(206 * t)},${Math.round(190 * t)},${Math.round(168 * t)})`;
  if (art === 'gully' || art === 'gullyinnen') return `rgb(${Math.round(90 * t)},${Math.round(110 * t)},${Math.round(128 * t)})`;
  if (art === 'sekurant') return `rgb(${Math.round(46 * t)},${Math.round(140 * t)},${Math.round(70 * t)})`;
  if (art === 'luefter') return `rgb(${Math.round(180 * t)},${Math.round(64 * t)},${Math.round(52 * t)})`;
  return `rgb(${Math.round(226 * t)},${Math.round(214 * t)},${Math.round(196 * t)})`;
}

export const PDF_ANSICHTEN = [
  { id: 'vorne-links', titel: 'Schräg von vorne links', yaw: -0.85, pitch: 0.46, dist: 1 },
  { id: 'hinten-rechts', titel: 'Schräg von hinten rechts', yaw: Math.PI + 0.85, pitch: 0.46, dist: 1 },
];

function mitteVon(modell) {
  const b = modell.box;
  return v((b.minX + b.maxX) / 2, (b.minY + b.maxY) / 2, (b.minZ + b.maxZ) / 2);
}

function spannweiteVon(modell) {
  const b = modell.box;
  return Math.max(b.maxX - b.minX, b.maxY - b.minY, b.maxZ - b.minZ, 4);
}

function kameraPunktVon(modell, cam, p) {
  const m = mitteVon(modell);
  let x = p.x - m.x, y = p.y - m.y, z = p.z - m.z;
  const cy = Math.cos(cam.yaw), sy = Math.sin(cam.yaw);
  const x1 = x * cy - y * sy, y1 = x * sy + y * cy;
  const cp = Math.cos(cam.pitch), sp = Math.sin(cam.pitch);
  const y2 = y1 * cp - z * sp, z2 = y1 * sp + z * cp;
  return v(x1, y2, z2);
}

export function maleModell(ctx, modell, cam, w, h) {
  if (!ctx || !modell) return;
  const mitte = mitteVon(modell);
  const proj = (p) => {
    const q = kameraPunktVon(modell, cam, p);
    const scale = (Math.min(w, h) * 0.52) / (spannweiteVon(modell) * (cam.dist || 1));
    return {
      x: w / 2 + (q.x + (cam.panX || 0)) * scale,
      y: h / 2 - (q.z + (cam.panY || 0)) * scale,
      d: q.y,
    };
  };
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.fillStyle = '#d9e2ea';
  ctx.fillRect(0, 0, w, h);
  const licht = norm(v(0.45, -0.7, 0.85));
  const flaechen = modell.faces.map((f) => {
    const pts = f.pts.map((p) => proj(p));
    const depth = pts.reduce((s, p) => s + p.d, 0) / pts.length;
    const n = kameraPunktVon(modell, { ...cam, panX: 0, panY: 0 }, v(f.n.x + mitte.x, f.n.y + mitte.y, f.n.z + mitte.z));
    const nn = norm(v(n.x, n.y, n.z));
    const hell = 0.42 + 0.58 * Math.max(0, Math.abs(nn.x * licht.x + nn.z * licht.z) + Math.max(0, -nn.y) * 0.2);
    return { pts, depth, art: f.art, hell };
  }).sort((a, b) => b.depth - a.depth);
  for (const f of flaechen) {
    if (f.pts.length < 3) continue;
    ctx.beginPath();
    ctx.moveTo(f.pts[0].x, f.pts[0].y);
    for (let i = 1; i < f.pts.length; i++) ctx.lineTo(f.pts[i].x, f.pts[i].y);
    ctx.closePath();
    ctx.fillStyle = farbe(f.art, f.hell, modell.flach);
    ctx.fill();
    ctx.strokeStyle = 'rgba(31,41,51,.28)';
    ctx.lineWidth = Math.max(0.8, w / 900);
    ctx.stroke();
  }
  ctx.lineWidth = Math.max(1, w / 780);
  for (const k of modell.struktur || []) {
    const a = proj(k.a), b = proj(k.b);
    ctx.beginPath();
    ctx.moveTo(a.x, a.y);
    ctx.lineTo(b.x, b.y);
    ctx.strokeStyle = k.art === 'bahn' ? 'rgba(70,78,74,.45)' : 'rgba(92,42,32,.38)';
    ctx.stroke();
  }
  ctx.lineWidth = Math.max(1.6, w / 420);
  for (const k of modell.kanten || []) {
    const a = proj(k.a), b = proj(k.b);
    ctx.beginPath();
    ctx.moveTo(a.x, a.y);
    ctx.lineTo(b.x, b.y);
    ctx.strokeStyle = k.art === 'first' || k.art === 'kehle' ? '#1c4f86' : k.art === 'ortgang' ? '#3d4a57' : k.art === 'traufe' ? '#4d5d6b' : '#1f2933';
    ctx.stroke();
  }
  maleKompass(ctx, modell, cam, w, h);
}

function maleKompass(ctx, modell, cam, w, h) {
  const nord = nordVektor(modell?.ausrichtung);
  if (!nord) return;
  const cy = Math.cos(cam.yaw), sy = Math.sin(cam.yaw);
  const sx = nord.x * cy - nord.y * sy;
  const sy2 = nord.x * sy + nord.y * cy;
  const ang = Math.atan2(sx, -sy2);
  const cx = w - Math.max(36, w * 0.08);
  const cy0 = Math.max(36, h * 0.1);
  const r = Math.max(16, Math.min(w, h) * 0.045);
  ctx.save();
  ctx.translate(cx, cy0);
  ctx.beginPath();
  ctx.arc(0, 0, r + 6, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(255,255,255,.92)';
  ctx.fill();
  ctx.strokeStyle = '#1f2933';
  ctx.lineWidth = Math.max(1, w / 700);
  ctx.stroke();
  ctx.rotate(ang);
  ctx.beginPath();
  ctx.moveTo(0, -r);
  ctx.lineTo(r * 0.38, r * 0.72);
  ctx.lineTo(0, r * 0.38);
  ctx.lineTo(-r * 0.38, r * 0.72);
  ctx.closePath();
  ctx.fillStyle = '#c92a2a';
  ctx.fill();
  ctx.rotate(-ang);
  ctx.fillStyle = '#1f2933';
  ctx.font = `700 ${Math.max(11, r * 0.7)}px sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('N', 0, -r - 10);
  ctx.restore();
  const label = ausrichtungText(modell.ausrichtung);
  if (label && label !== 'Keine Angabe') {
    ctx.font = `600 ${Math.max(11, w / 70)}px sans-serif`;
    ctx.textAlign = 'right';
    ctx.fillStyle = '#1f2933';
    ctx.fillText(label, cx + r + 6, cy0 + r + 16);
  }
}

export function renderModell(modell, ansicht = {}, groesse = {}) {
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(groesse.width || 1400));
  canvas.height = Math.max(1, Math.round(groesse.height || 1000));
  const cam = { yaw: 0.7, pitch: 0.48, dist: 1, panX: 0, panY: 0, ...ansicht };
  maleModell(canvas.getContext('2d'), modell, cam, canvas.width, canvas.height);
  return canvas;
}

export function mount3d(canvas, modell) {
  const ctx = canvas.getContext('2d');
  const cam = modell?.form === 'pultdach'
    ? { yaw: 2.35, pitch: 0.42, dist: 1.05, panX: 0, panY: 0 }
    : { yaw: 0.7, pitch: 0.48, dist: 1, panX: 0, panY: 0 };
  let live = modell;
  let raf = 0;
  const pointers = new Map();
  let lastPinch = 0;
  let lastMid = null;

  function groesse() {
    const r = canvas.getBoundingClientRect();
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const w = Math.max(1, Math.round(r.width * dpr));
    const h = Math.max(1, Math.round(r.height * dpr));
    if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
    return { w, h, dpr };
  }

  function zeichnen() {
    if (!live) return;
    const { w, h } = groesse();
    maleModell(ctx, live, cam, w, h);
  }

  function loop() { zeichnen(); raf = 0; }
  function anfordern() { if (!raf) raf = requestAnimationFrame(loop); }

  function punkt(ev) {
    const r = canvas.getBoundingClientRect();
    return { x: ev.clientX - r.left, y: ev.clientY - r.top };
  }

  function onDown(ev) {
    canvas.setPointerCapture?.(ev.pointerId);
    pointers.set(ev.pointerId, punkt(ev));
    lastPinch = 0; lastMid = null;
  }
  function onMove(ev) {
    if (!pointers.has(ev.pointerId)) return;
    const jetzt = punkt(ev);
    const vorher = pointers.get(ev.pointerId);
    pointers.set(ev.pointerId, jetzt);
    const alle = [...pointers.values()];
    if (alle.length === 1) {
      const dx = jetzt.x - vorher.x, dy = jetzt.y - vorher.y;
      if (ev.shiftKey || ev.buttons === 2) {
        cam.panX += dx * 0.01 * cam.dist;
        cam.panY -= dy * 0.01 * cam.dist;
      } else {
        cam.yaw += dx * 0.01;
        cam.pitch = Math.max(0.08, Math.min(1.35, cam.pitch + dy * 0.01));
      }
    } else if (alle.length >= 2) {
      const a = alle[0], b = alle[1];
      const dist = Math.hypot(a.x - b.x, a.y - b.y);
      const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
      if (lastPinch) {
        cam.dist = Math.max(0.82, Math.min(2.4, cam.dist * (lastPinch / (dist || 1))));
        if (lastMid) {
          cam.panX += (mid.x - lastMid.x) * 0.01 * cam.dist;
          cam.panY -= (mid.y - lastMid.y) * 0.01 * cam.dist;
        }
      }
      lastPinch = dist;
      lastMid = mid;
    }
    anfordern();
  }
  function onUp(ev) {
    pointers.delete(ev.pointerId);
    lastPinch = 0; lastMid = null;
  }
  function onWheel(ev) {
    ev.preventDefault();
    cam.dist = Math.max(0.82, Math.min(2.4, cam.dist * (ev.deltaY > 0 ? 1.08 : 0.92)));
    anfordern();
  }
  function onContext(ev) { ev.preventDefault(); }

  canvas.style.touchAction = 'none';
  canvas.addEventListener('pointerdown', onDown);
  canvas.addEventListener('pointermove', onMove);
  canvas.addEventListener('pointerup', onUp);
  canvas.addEventListener('pointercancel', onUp);
  canvas.addEventListener('wheel', onWheel, { passive: false });
  canvas.addEventListener('contextmenu', onContext);
  const ro = new ResizeObserver(() => anfordern());
  ro.observe(canvas);
  anfordern();

  return {
    setModell(neu) { live = neu; anfordern(); },
    kamera: () => ({ ...cam }),
    destroy() {
      ro.disconnect();
      if (raf) cancelAnimationFrame(raf);
      canvas.removeEventListener('pointerdown', onDown);
      canvas.removeEventListener('pointermove', onMove);
      canvas.removeEventListener('pointerup', onUp);
      canvas.removeEventListener('pointercancel', onUp);
      canvas.removeEventListener('wheel', onWheel);
      canvas.removeEventListener('contextmenu', onContext);
    },
  };
}
