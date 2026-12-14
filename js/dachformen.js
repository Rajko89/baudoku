// Draufsichten der gängigen Dachformen, selbst aus den Maßen aufgebaut.
// Quellen im Bericht: Fertighauskaufen-Report, dach.de, VELUX Magazin, Wikipedia „Dachform“.

import { emptyDoc, addLine, setMeasure, setEdgeName, evaluateFaces, outwardNormals, nodeById, fmtNum, layoutMeasureLabels, loeseBeschriftung } from './plan.js';

function r2(n) { return Math.round(n * 100) / 100; }
function hip(dx, dy) { return r2(Math.hypot(dx, dy)); }

function modell() {
  const knoten = [];
  const kanten = [];
  const rechte = [];
  const regeln = [];
  const p = (x, y) => { const id = 'p' + knoten.length; knoten.push({ id, x, y }); return id; };
  const k = (a, b, name, mass) => {
    if (a === b) return null;
    const lage = name === 'Grat' || name === 'Kehle' ? 'innen' : '';
    const e = { a, b, name, mass: r2(mass), lage };
    kanten.push(e);
    return e;
  };
  const recht = (knotenId, nachbarA, nachbarB) => rechte.push({ knoten: knotenId, a: nachbarA, b: nachbarB });
  const flaeche = (liste, spec) => {
    const ks = (liste || []).filter(Boolean);
    if (ks.length >= 3) regeln.push({ kanten: ks, ...spec });
  };
  return { knoten, kanten, rechte, regeln, p, k, recht, flaeche };
}

function satteldach(m) {
  const L = m.laenge, B = m.breite, g = modell();
  const tl = g.p(0, 0), tr = g.p(L, 0), br = g.p(L, B), bl = g.p(0, B);
  const rl = g.p(0, B / 2), rr = g.p(L, B / 2);
  g.k(tl, tr, 'Traufe', L); g.k(bl, br, 'Traufe', L); g.k(rl, rr, 'First', L);
  g.k(tl, rl, 'Ortgang', B / 2); g.k(rl, bl, 'Ortgang', B / 2);
  g.k(tr, rr, 'Ortgang', B / 2); g.k(rr, br, 'Ortgang', B / 2);
  g.recht(tl, tr, rl); g.recht(tr, tl, rr); g.recht(bl, br, rl); g.recht(br, bl, rr);
  g.recht(rl, tl, rr); g.recht(rl, bl, rr); g.recht(rr, tr, rl); g.recht(rr, br, rl);
  return g;
}

function walmdach(m) {
  const L = m.laenge, B = m.breite;
  let F = m.first == null ? Math.max(0.4, L - B) : m.first;
  F = Math.min(L - 0.2, Math.max(0.2, F));
  const s = (L - F) / 2, g = modell();
  const tl = g.p(0, 0), tr = g.p(L, 0), br = g.p(L, B), bl = g.p(0, B);
  const rl = g.p(s, B / 2), rr = g.p(L - s, B / 2);
  const grat = hip(s, B / 2);
  const oben = g.k(tl, tr, 'Traufe', L), unten = g.k(bl, br, 'Traufe', L);
  const links = g.k(tl, bl, 'Traufe', B), rechts = g.k(tr, br, 'Traufe', B);
  const first = g.k(rl, rr, 'First', F);
  const g1 = g.k(tl, rl, 'Grat', grat), g2 = g.k(bl, rl, 'Grat', grat);
  const g3 = g.k(tr, rr, 'Grat', grat), g4 = g.k(br, rr, 'Grat', grat);
  g.flaeche([links, g1, g2], { art: 'dreieck', basis: links, hoehe: s });
  g.flaeche([rechts, g3, g4], { art: 'dreieck', basis: rechts, hoehe: s });
  g.flaeche([oben, g3, first, g1], { art: 'trapez', basis: [oben, first], hoehe: B / 2 });
  g.flaeche([unten, g4, first, g2], { art: 'trapez', basis: [unten, first], hoehe: B / 2 });
  g.recht(tl, tr, bl); g.recht(tr, tl, br); g.recht(bl, tl, br); g.recht(br, tr, bl);
  return g;
}

function krueppelwalm(m) {
  const L = m.laenge, B = m.breite;
  const kw = Math.min(m.walm ?? Math.min(B * 0.18, L * 0.12), B / 2 - 0.2, L / 2 - 0.2);
  const g = modell();
  const tl = g.p(0, 0), tr = g.p(L, 0), br = g.p(L, B), bl = g.p(0, B);
  const p1 = g.p(0, B / 2 - kw), p2 = g.p(0, B / 2 + kw);
  const q1 = g.p(L, B / 2 - kw), q2 = g.p(L, B / 2 + kw);
  const rl = g.p(kw, B / 2), rr = g.p(L - kw, B / 2);
  const grat = hip(kw, kw);
  const oben = g.k(tl, tr, 'Traufe', L), unten = g.k(bl, br, 'Traufe', L);
  const oL = g.k(tl, p1, 'Ortgang', B / 2 - kw), uL = g.k(p2, bl, 'Ortgang', B / 2 - kw);
  const oR = g.k(tr, q1, 'Ortgang', B / 2 - kw), uR = g.k(q2, br, 'Ortgang', B / 2 - kw);
  const giebelL = g.k(p1, p2, 'Giebel', kw * 2), giebelR = g.k(q1, q2, 'Giebel', kw * 2);
  const first = g.k(rl, rr, 'First', L - 2 * kw);
  const g1 = g.k(p1, rl, 'Grat', grat), g2 = g.k(p2, rl, 'Grat', grat);
  const g3 = g.k(q1, rr, 'Grat', grat), g4 = g.k(q2, rr, 'Grat', grat);
  g.flaeche([giebelL, g1, g2], { art: 'dreieck', basis: giebelL, hoehe: kw });
  g.flaeche([giebelR, g3, g4], { art: 'dreieck', basis: giebelR, hoehe: kw });
  g.flaeche([oben, oR, g3, first, g1, oL], { art: 'abzug', breite: oben, hoehe: B / 2, abzug: kw * kw });
  g.flaeche([unten, uR, g4, first, g2, uL], { art: 'abzug', breite: unten, hoehe: B / 2, abzug: kw * kw });
  g.recht(tl, tr, p1); g.recht(bl, br, p2); g.recht(tr, tl, q1); g.recht(br, bl, q2);
  return g;
}

function zeltdach(m) {
  const L = m.laenge, B = m.breite, g = modell();
  const d = Math.abs(L - B);
  if (d < 0.05) {
    const c = g.p(L / 2, B / 2);
    const tl = g.p(0, 0), tr = g.p(L, 0), br = g.p(L, B), bl = g.p(0, B);
    const grat = hip(L / 2, B / 2);
    const e1 = g.k(tl, tr, 'Traufe', L), e2 = g.k(tr, br, 'Traufe', B), e3 = g.k(br, bl, 'Traufe', L), e4 = g.k(bl, tl, 'Traufe', B);
    const h1 = g.k(tl, c, 'Grat', grat), h2 = g.k(tr, c, 'Grat', grat), h3 = g.k(br, c, 'Grat', grat), h4 = g.k(bl, c, 'Grat', grat);
    g.flaeche([e1, h1, h2], { art: 'dreieck', basis: e1, hoehe: B / 2 });
    g.flaeche([e2, h2, h3], { art: 'dreieck', basis: e2, hoehe: L / 2 });
    g.flaeche([e3, h3, h4], { art: 'dreieck', basis: e3, hoehe: B / 2 });
    g.flaeche([e4, h4, h1], { art: 'dreieck', basis: e4, hoehe: L / 2 });
    g.recht(tl, tr, bl); g.recht(tr, tl, br); g.recht(br, tr, bl); g.recht(bl, tl, br);
    return g;
  }
  return walmdach({ ...m, first: d });
}

function pultdach(m) {
  const L = m.laenge, B = m.breite, g = modell();
  const tl = g.p(0, 0), tr = g.p(L, 0), br = g.p(L, B), bl = g.p(0, B);
  g.k(tl, tr, 'First', L); g.k(bl, br, 'Traufe', L);
  g.k(tl, bl, 'Ortgang', B); g.k(tr, br, 'Ortgang', B);
  g.recht(tl, tr, bl); g.recht(tr, tl, br); g.recht(bl, tl, br); g.recht(br, tr, bl);
  return g;
}

function versetztesPult(m) {
  const L = m.laenge, B = m.breite;
  const v = Math.min(L - 0.4, Math.max(0.4, m.versatz ?? L * 0.55));
  const g = modell();
  const tl = g.p(0, 0), tm = g.p(v, 0), tr = g.p(L, 0);
  const bl = g.p(0, B), bm = g.p(v, B), br = g.p(L, B);
  g.k(tl, tm, 'First', v); g.k(tm, tr, 'First', L - v);
  g.k(bl, bm, 'Traufe', v); g.k(bm, br, 'Traufe', L - v);
  g.k(tl, bl, 'Ortgang', B); g.k(tr, br, 'Ortgang', B);
  g.k(tm, bm, 'Versatz', B);
  g.recht(tl, tm, bl); g.recht(tr, tm, br); g.recht(bl, bm, tl); g.recht(br, bm, tr);
  g.recht(tm, tl, bm); g.recht(tm, tr, bm); g.recht(bm, bl, tm); g.recht(bm, br, tm);
  return g;
}

function flachRechteck(m) {
  const L = m.laenge, B = m.breite, g = modell();
  const tl = g.p(0, 0), tr = g.p(L, 0), br = g.p(L, B), bl = g.p(0, B);
  g.k(tl, tr, 'Attika', L); g.k(bl, br, 'Attika', L);
  g.k(tl, bl, 'Attika', B); g.k(tr, br, 'Attika', B);
  g.recht(tl, tr, bl); g.recht(tr, tl, br); g.recht(bl, tl, br); g.recht(br, tr, bl);
  return g;
}

function flachL(m) {
  const L = m.laenge, B = m.breite;
  const S = Math.min(m.schenkel, L - 0.4), T = Math.min(m.steg, B - 0.4);
  const g = modell();
  const a = g.p(0, 0), b = g.p(S, 0), c = g.p(S, B - T), d = g.p(L, B - T), e = g.p(L, B), f = g.p(0, B);
  g.k(a, b, 'Attika', S); g.k(b, c, 'Attika', B - T); g.k(c, d, 'Attika', L - S);
  g.k(d, e, 'Attika', T); g.k(e, f, 'Attika', L); g.k(f, a, 'Attika', B);
  g.recht(a, b, f); g.recht(b, a, c); g.recht(c, b, d); g.recht(d, c, e); g.recht(e, d, f); g.recht(f, e, a);
  return g;
}

function flachU(m) {
  const L = m.laenge, B = m.breite;
  const S = Math.min(m.schenkel, L / 2 - 0.3), T = Math.min(m.steg, B - 0.4);
  const g = modell();
  const a = g.p(0, 0), b = g.p(S, 0), c = g.p(S, B - T), d = g.p(L - S, B - T);
  const e = g.p(L - S, 0), f = g.p(L, 0), h = g.p(L, B), i = g.p(0, B);
  g.k(a, b, 'Attika', S); g.k(b, c, 'Attika', B - T); g.k(c, d, 'Attika', L - 2 * S);
  g.k(d, e, 'Attika', B - T); g.k(e, f, 'Attika', S); g.k(f, h, 'Attika', B);
  g.k(h, i, 'Attika', L); g.k(i, a, 'Attika', B);
  [a, b, c, d, e, f, h, i].forEach((n, idx, arr) => {
    const prev = arr[(idx + arr.length - 1) % arr.length];
    const next = arr[(idx + 1) % arr.length];
    g.recht(n, prev, next);
  });
  return g;
}

function flachT(m) {
  const L = m.laenge, B = m.breite;
  const S = Math.min(m.schenkel, L - 0.4), T = Math.min(m.steg, B - 0.4);
  const x0 = (L - S) / 2, g = modell();
  const a = g.p(0, 0), b = g.p(L, 0), c = g.p(L, T), d = g.p(x0 + S, T);
  const e = g.p(x0 + S, B), f = g.p(x0, B), h = g.p(x0, T), i = g.p(0, T);
  g.k(a, b, 'Attika', L); g.k(b, c, 'Attika', T); g.k(c, d, 'Attika', (L - S) / 2);
  g.k(d, e, 'Attika', B - T); g.k(e, f, 'Attika', S); g.k(f, h, 'Attika', B - T);
  g.k(h, i, 'Attika', (L - S) / 2); g.k(i, a, 'Attika', T);
  [a, b, c, d, e, f, h, i].forEach((n, idx, arr) => g.recht(n, arr[(idx + arr.length - 1) % arr.length], arr[(idx + 1) % arr.length]));
  return g;
}

function mansard(m) {
  const L = m.laenge, B = m.breite;
  const K = Math.min(m.knick ?? B * 0.22, B / 2 - 0.3);
  const g = modell();
  const tl = g.p(0, 0), tr = g.p(L, 0), br = g.p(L, B), bl = g.p(0, B);
  const a = g.p(0, K), b = g.p(L, K), c = g.p(0, B - K), d = g.p(L, B - K);
  const rl = g.p(0, B / 2), rr = g.p(L, B / 2);
  g.k(tl, tr, 'Traufe', L); g.k(bl, br, 'Traufe', L);
  g.k(a, b, 'Knick', L); g.k(c, d, 'Knick', L); g.k(rl, rr, 'First', L);
  g.k(tl, a, 'Ortgang', K); g.k(a, rl, 'Ortgang', B / 2 - K); g.k(rl, c, 'Ortgang', B / 2 - K); g.k(c, bl, 'Ortgang', K);
  g.k(tr, b, 'Ortgang', K); g.k(b, rr, 'Ortgang', B / 2 - K); g.k(rr, d, 'Ortgang', B / 2 - K); g.k(d, br, 'Ortgang', K);
  g.recht(tl, tr, a); g.recht(tr, tl, b); g.recht(bl, br, c); g.recht(br, bl, d);
  g.recht(a, tl, b); g.recht(a, rl, b); g.recht(b, tr, a); g.recht(b, rr, a);
  g.recht(rl, a, rr); g.recht(rl, c, rr); g.recht(rr, b, rl); g.recht(rr, d, rl);
  g.recht(c, rl, d); g.recht(c, bl, d); g.recht(d, rr, c); g.recht(d, br, c);
  return g;
}

function mansardwalm(m) {
  const basis = walmdach(m);
  const L = m.laenge, B = m.breite;
  let F = m.first == null ? Math.max(0.4, L - B) : m.first;
  F = Math.min(L - 0.2, Math.max(0.2, F));
  const s = (L - F) / 2;
  const t = 0.42;
  const ecken = [[0, 0], [L, 0], [L, B], [0, B]];
  const first = [[s, B / 2], [L - s, B / 2], [L - s, B / 2], [s, B / 2]];
  const g = modell();
  const map = new Map(basis.knoten.map((n) => [n.id, g.p(n.x, n.y)]));
  for (const kante of basis.kanten) g.k(map.get(kante.a), map.get(kante.b), kante.name, kante.mass);
  for (const recht of basis.rechte) g.recht(map.get(recht.knoten), map.get(recht.a), map.get(recht.b));
  const knick = ecken.map((e, i) => g.p(e[0] + (first[i][0] - e[0]) * t, e[1] + (first[i][1] - e[1]) * t));
  for (let i = 0; i < 4; i++) g.k(knick[i], knick[(i + 1) % 4], 'Knick', hip(knick[(i + 1) % 4] && 0, 0) || 0);
  const punkte = knick.map((id) => g.knoten.find((n) => n.id === id));
  for (let i = 0; i < 4; i++) {
    const a = punkte[i], b = punkte[(i + 1) % 4];
    g.kanten[g.kanten.length - 4 + i].mass = hip(b.x - a.x, b.y - a.y);
  }
  return g;
}

function sattelGaube(m) {
  const L = m.laenge, B = m.breite;
  const gB = Math.min(m.gaubenbreite ?? L * 0.28, L - 0.6);
  const gT = Math.min(m.gaubentiefe ?? B * 0.28, B / 2 - 0.3);
  const g = satteldach(m);
  const x0 = (L - gB) / 2, x1 = x0 + gB;
  const yFront = B, yRueck = B - gT;
  const h = modell();
  const map = new Map();
  for (const n of g.knoten) map.set(n.id, h.p(n.x, n.y));
  const unten = g.kanten.find((k) => k.name === 'Traufe' && g.knoten.find((n) => n.id === k.a).y > B / 2);
  const links = g.knoten.find((n) => n.x === 0 && n.y === B);
  const rechts = g.knoten.find((n) => n.x === L && n.y === B);
  const kanten = g.kanten.filter((k) => k !== unten);
  for (const k of kanten) h.k(map.get(k.a), map.get(k.b), k.name, k.mass);
  const bl = map.get(links.id), br = map.get(rechts.id);
  const gl = h.p(x0, B), gr = h.p(x1, B);
  h.k(bl, gl, 'Traufe', x0); h.k(gr, br, 'Traufe', L - x1); h.k(gl, gr, 'Gaube', gB);
  const g1 = h.p(x0, yRueck), g2 = h.p(x1, yRueck);
  h.k(gl, g1, 'Gaube', gT); h.k(gr, g2, 'Gaube', gT); h.k(g1, g2, 'Gaube', gB);
  h.k(h.p(x0 + gB / 2, yRueck), h.p(x0 + gB / 2, yFront), 'First', gT);
  for (const recht of g.rechte) {
    if (g.knoten.find((n) => n.id === recht.knoten).y === B && (recht.a === links.id || recht.b === links.id || recht.a === rechts.id || recht.b === rechts.id)) continue;
    if ([recht.knoten, recht.a, recht.b].every((id) => map.has(id))) h.recht(map.get(recht.knoten), map.get(recht.a), map.get(recht.b));
  }
  return h;
}

function lSattel(m, mitWalm) {
  const L = m.laenge, B = m.breite;
  const S = Math.min(m.schenkel, L - 0.5), T = Math.min(m.steg, B - 0.5);
  const g = modell();
  const A = g.p(0, 0), Bp = g.p(S, 0), C = g.p(S, B - T), D = g.p(L, B - T), E = g.p(L, B), F = g.p(0, B);
  g.k(A, Bp, 'Traufe', S); g.k(Bp, C, 'Ortgang', B - T); g.k(C, D, 'Traufe', L - S);
  g.k(D, E, 'Ortgang', T); g.k(E, F, 'Traufe', L); g.k(F, A, 'Ortgang', B);
  const tH = T / 2, tV = S / 2;
  let Vx, Vy;
  if (tH <= tV) { Vx = S - tH; Vy = B - T / 2; }
  else { Vx = S / 2; Vy = (B - T) + tV; }
  const topY = mitWalm ? Math.min(S, T) * 0.35 : 0;
  const endX = mitWalm ? L - Math.min(S, T) * 0.35 : L;
  const kreuzX = S / 2, kreuzY = B - T / 2;
  const top = g.p(kreuzX, topY);
  const rechtEnd = g.p(endX, kreuzY);
  const kreuz = g.p(kreuzX, kreuzY);
  g.k(top, kreuz, 'First', r2(kreuzY - topY));
  g.k(kreuz, rechtEnd, 'First', r2(endX - kreuzX));
  const tal = g.p(Vx, Vy);
  g.k(C, tal, 'Kehle', hip(S - Vx, Vy - (B - T)));
  if (mitWalm) {
    g.k(A, top, 'Grat', hip(kreuzX, topY));
    g.k(Bp, top, 'Grat', hip(S - kreuzX, topY));
    g.k(D, rechtEnd, 'Grat', hip(L - endX, T / 2));
    g.k(E, rechtEnd, 'Grat', hip(L - endX, T / 2));
  } else {
    g.k(A, top, 'Ortgang', S / 2);
    g.k(Bp, top, 'Ortgang', S / 2);
    g.k(D, rechtEnd, 'Ortgang', T / 2);
    g.k(E, rechtEnd, 'Ortgang', T / 2);
  }
  g.recht(A, Bp, F); g.recht(Bp, A, C); g.recht(C, Bp, D); g.recht(D, C, E); g.recht(E, D, F); g.recht(F, E, A);
  return g;
}

function kreuzdach(m) {
  const L = m.laenge, B = m.breite, g = modell();
  const tl = g.p(0, 0), tr = g.p(L, 0), br = g.p(L, B), bl = g.p(0, B), c = g.p(L / 2, B / 2);
  g.k(tl, tr, 'Traufe', L); g.k(bl, br, 'Traufe', L); g.k(tl, bl, 'Traufe', B); g.k(tr, br, 'Traufe', B);
  g.k(g.p(0, B / 2), c, 'First', L / 2); g.k(c, g.p(L, B / 2), 'First', L / 2);
  g.k(g.p(L / 2, 0), c, 'First', B / 2); g.k(c, g.p(L / 2, B), 'First', B / 2);
  g.recht(tl, tr, bl); g.recht(tr, tl, br); g.recht(bl, tl, br); g.recht(br, tr, bl);
  return g;
}

function quergiebel(m) {
  const L = m.laenge, B = m.breite;
  const Q = Math.min(m.quer ?? L * 0.28, L - 0.8);
  const x0 = (L - Q) / 2, x1 = x0 + Q, mid = L / 2, yR = B / 2;
  const g = modell();
  const tl = g.p(0, 0), tr = g.p(L, 0), br = g.p(L, B), bl = g.p(0, B);
  const rl = g.p(0, yR), r0 = g.p(x0, yR), rm = g.p(mid, yR), r1 = g.p(x1, yR), rr = g.p(L, yR);
  const b0 = g.p(x0, B), bm = g.p(mid, B), b1 = g.p(x1, B);
  const oben = g.k(tl, tr, 'Traufe', L);
  const oL = g.k(tl, rl, 'Ortgang', yR), uL = g.k(rl, bl, 'Ortgang', yR);
  const oR = g.k(tr, rr, 'Ortgang', yR), uR = g.k(rr, br, 'Ortgang', yR);
  const f0 = g.k(rl, r0, 'First', x0), f1 = g.k(r0, rm, 'First', mid - x0);
  const f2 = g.k(rm, r1, 'First', x1 - mid), f3 = g.k(r1, rr, 'First', L - x1);
  const t0 = g.k(bl, b0, 'Traufe', x0), t1 = g.k(b0, bm, 'Traufe', mid - x0);
  const t2 = g.k(bm, b1, 'Traufe', x1 - mid), t3 = g.k(b1, br, 'Traufe', L - x1);
  const kL = g.k(r0, b0, 'Kehle', yR), kR = g.k(r1, b1, 'Kehle', yR);
  const qF = g.k(rm, bm, 'First', yR);
  g.recht(tl, tr, rl); g.recht(tr, tl, rr); g.recht(rl, tl, r0); g.recht(rr, tr, r1);
  g.recht(bl, b0, rl); g.recht(br, b1, rr); g.recht(b0, bl, r0); g.recht(b1, br, r1);
  g.recht(r0, rl, b0); g.recht(b0, bl, r0); g.recht(r1, rr, b1); g.recht(b1, br, r1);
  g.recht(rm, r0, bm); g.recht(bm, b0, rm);
  g.flaeche([oben, oR, f3, f2, f1, f0, oL], { art: 'rechteck', breite: oben, hoehe: yR });
  g.flaeche([f0, kL, t0, uL], { art: 'rechteck', breite: t0, hoehe: yR });
  g.flaeche([f3, uR, t3, kR], { art: 'rechteck', breite: t3, hoehe: yR });
  g.flaeche([f1, qF, t1, kL], { art: 'rechteck', breite: t1, hoehe: yR });
  g.flaeche([f2, kR, t2, qF], { art: 'rechteck', breite: t2, hoehe: yR });
  return g;
}

function grabendach(m) {
  const g = satteldach(m);
  for (const k of g.kanten) {
    if (k.name === 'First') { k.name = 'Kehle'; k.lage = 'innen'; }
    else if (k.name === 'Traufe') k.name = 'First';
  }
  return g;
}

function sheddach(m) {
  const L = m.laenge, B = m.breite, n = Math.max(2, Math.min(6, m.felder || 3));
  const g = modell();
  const teil = B / n;
  for (let i = 0; i < n; i++) {
    const y0 = i * teil, y1 = (i + 1) * teil;
    const a = g.p(0, y0), b = g.p(L, y0), c = g.p(L, y1), d = g.p(0, y1);
    g.k(a, b, i === 0 ? 'First' : 'Stoß', L);
    g.k(d, c, 'Traufe', L);
    g.k(a, d, 'Ortgang', teil); g.k(b, c, 'Ortgang', teil);
    g.recht(a, b, d); g.recht(b, a, c); g.recht(d, c, a); g.recht(c, d, b);
  }
  return g;
}

function tonne(m, nameMitte) {
  const g = satteldach(m);
  for (const k of g.kanten) if (k.name === 'First') k.name = nameMitte;
  return g;
}

function turmdach(m) {
  return zeltdach({ laenge: m.seite, breite: m.seite });
}

function garage(m) {
  const L = m.laenge, B = m.breite, g = modell();
  const tl = g.p(0, 0), tm = g.p(L / 2, 0), tr = g.p(L, 0);
  const bl = g.p(0, B), bm = g.p(L / 2, B), br = g.p(L, B);
  g.k(tl, tm, 'Attika', L / 2); g.k(tm, tr, 'Attika', L / 2);
  g.k(bl, bm, 'Attika', L / 2); g.k(bm, br, 'Attika', L / 2);
  g.k(tl, bl, 'Attika', B); g.k(tr, br, 'Attika', B);
  g.k(tm, bm, 'Fuge', B);
  g.recht(tl, tm, bl); g.recht(tr, tm, br); g.recht(bl, bm, tl); g.recht(br, bm, tr);
  g.recht(tm, tl, bm); g.recht(tm, tr, bm); g.recht(bm, bl, tm); g.recht(bm, br, tm);
  return g;
}

function tSattel(m) {
  const L = m.laenge, B = m.breite;
  const S = Math.min(m.schenkel, L - 0.6), T = Math.min(m.steg, B - 0.5);
  const x0 = (L - S) / 2, x1 = x0 + S, mid = L / 2, yR = T / 2;
  const g = modell();
  const a = g.p(0, 0), b = g.p(L, 0), c = g.p(L, T), d = g.p(x1, T);
  const e = g.p(x1, B), st = g.p(mid, B), f = g.p(x0, B), h = g.p(x0, T), i = g.p(0, T);
  const rl = g.p(0, yR), r0 = g.p(x0, yR), rj = g.p(mid, yR), r1 = g.p(x1, yR), rr = g.p(L, yR);
  const oben = g.k(a, b, 'Traufe', L);
  const oL = g.k(a, rl, 'Ortgang', yR), uL = g.k(rl, i, 'Ortgang', yR);
  const oR = g.k(b, rr, 'Ortgang', yR), uR = g.k(rr, c, 'Ortgang', yR);
  const innL = g.k(i, h, 'Traufe', x0), innR = g.k(d, c, 'Traufe', L - x1);
  const stL = g.k(h, f, 'Ortgang', B - T), stR = g.k(d, e, 'Ortgang', B - T);
  const bL = g.k(f, st, 'Traufe', mid - x0), bR = g.k(st, e, 'Traufe', x1 - mid);
  const f0 = g.k(rl, r0, 'First', x0), f1 = g.k(r0, rj, 'First', mid - x0);
  const f2 = g.k(rj, r1, 'First', x1 - mid), f3 = g.k(r1, rr, 'First', L - x1);
  const senk = g.k(r0, h, '', yR);
  const senkR = g.k(r1, d, '', yR);
  const kL = g.k(h, rj, 'Kehle', hip(mid - x0, yR));
  const kR = g.k(d, rj, 'Kehle', hip(x1 - mid, yR));
  const sL = g.k(rj, st, 'First', B - yR);
  g.recht(a, b, rl); g.recht(b, a, rr); g.recht(rl, a, r0); g.recht(rr, b, r1);
  g.recht(i, h, rl); g.recht(c, d, rr); g.recht(h, i, r0); g.recht(d, c, r1);
  g.recht(r0, rl, h); g.recht(r1, rr, d);
  g.recht(f, st, h); g.recht(e, d, st); g.recht(st, f, rj);
  g.flaeche([oben, oR, f3, f2, f1, f0, oL], { art: 'rechteck', breite: oben, hoehe: yR });
  g.flaeche([f0, senk, innL, uL], { art: 'rechteck', breite: innL, hoehe: yR });
  g.flaeche([f3, uR, innR, senkR], { art: 'rechteck', breite: innR, hoehe: yR });
  g.flaeche([f1, kL, senk], { art: 'dreieck', basis: f1, hoehe: yR, recht: true });
  g.flaeche([f2, senkR, kR], { art: 'dreieck', basis: f2, hoehe: yR, recht: true });
  g.flaeche([kL, sL, bL, stL], { art: 'trapez', basis: [stL, sL], hoehe: mid - x0 });
  g.flaeche([kR, stR, bR, sL], { art: 'trapez', basis: [stR, sL], hoehe: x1 - mid });
  return g;
}

export const DACHFORMEN = [
  { id: 'satteldach', name: 'Satteldach', gruppe: 'Steildach', felder: [{ key: 'laenge', label: 'Länge', unit: 'm', wert: 12 }, { key: 'breite', label: 'Breite', unit: 'm', wert: 8 }], bauen: satteldach },
  { id: 'walmdach', name: 'Walmdach', gruppe: 'Steildach', felder: [{ key: 'laenge', label: 'Länge', unit: 'm', wert: 12 }, { key: 'breite', label: 'Breite', unit: 'm', wert: 8 }, { key: 'first', label: 'Firstlänge', unit: 'm', wert: 4 }], bauen: walmdach },
  { id: 'krueppelwalm', name: 'Krüppelwalmdach', gruppe: 'Steildach', felder: [{ key: 'laenge', label: 'Länge', unit: 'm', wert: 12 }, { key: 'breite', label: 'Breite', unit: 'm', wert: 8 }, { key: 'walm', label: 'Walmtiefe', unit: 'm', wert: 1.4 }], bauen: krueppelwalm },
  { id: 'zeltdach', name: 'Zeltdach', gruppe: 'Steildach', felder: [{ key: 'laenge', label: 'Länge', unit: 'm', wert: 8 }, { key: 'breite', label: 'Breite', unit: 'm', wert: 8 }], bauen: zeltdach },
  { id: 'pultdach', name: 'Pultdach', gruppe: 'Steildach', felder: [{ key: 'laenge', label: 'Länge', unit: 'm', wert: 10 }, { key: 'breite', label: 'Breite', unit: 'm', wert: 6 }], bauen: pultdach },
  { id: 'versetztes-pult', name: 'Versetztes Pultdach', gruppe: 'Steildach', felder: [{ key: 'laenge', label: 'Länge', unit: 'm', wert: 12 }, { key: 'breite', label: 'Breite', unit: 'm', wert: 8 }, { key: 'versatz', label: 'Versatz', unit: 'm', wert: 6.6 }], bauen: versetztesPult },
  { id: 'mansard', name: 'Mansarddach', gruppe: 'Steildach', felder: [{ key: 'laenge', label: 'Länge', unit: 'm', wert: 12 }, { key: 'breite', label: 'Breite', unit: 'm', wert: 8 }, { key: 'knick', label: 'Knickabstand', unit: 'm', wert: 1.6 }], bauen: mansard },
  { id: 'mansardwalm', name: 'Mansardwalmdach', gruppe: 'Steildach', felder: [{ key: 'laenge', label: 'Länge', unit: 'm', wert: 12 }, { key: 'breite', label: 'Breite', unit: 'm', wert: 8 }, { key: 'first', label: 'Firstlänge', unit: 'm', wert: 4 }], bauen: mansardwalm },
  { id: 'sattel-gaube', name: 'Satteldach mit Gaube', gruppe: 'Steildach', felder: [{ key: 'laenge', label: 'Länge', unit: 'm', wert: 12 }, { key: 'breite', label: 'Breite', unit: 'm', wert: 8 }, { key: 'gaubenbreite', label: 'Gaubenbreite', unit: 'm', wert: 3 }, { key: 'gaubentiefe', label: 'Gaubentiefe', unit: 'm', wert: 2 }], bauen: sattelGaube },
  { id: 'sattel-l', name: 'Satteldach L-Form', gruppe: 'Steildach', felder: [{ key: 'laenge', label: 'Länge', unit: 'm', wert: 12 }, { key: 'breite', label: 'Breite', unit: 'm', wert: 10 }, { key: 'schenkel', label: 'Schenkelbreite', unit: 'm', wert: 5 }, { key: 'steg', label: 'Stegbreite', unit: 'm', wert: 5 }], bauen: (m) => lSattel(m, false) },
  { id: 'walm-l', name: 'Walmdach L-Form', gruppe: 'Steildach', felder: [{ key: 'laenge', label: 'Länge', unit: 'm', wert: 12 }, { key: 'breite', label: 'Breite', unit: 'm', wert: 10 }, { key: 'schenkel', label: 'Schenkelbreite', unit: 'm', wert: 5 }, { key: 'steg', label: 'Stegbreite', unit: 'm', wert: 5 }], bauen: (m) => lSattel(m, true) },
  { id: 'sattel-t', name: 'Satteldach T-Form', gruppe: 'Steildach', felder: [{ key: 'laenge', label: 'Länge', unit: 'm', wert: 12 }, { key: 'breite', label: 'Breite', unit: 'm', wert: 10 }, { key: 'schenkel', label: 'Stielbreite', unit: 'm', wert: 4 }, { key: 'steg', label: 'Riegelbreite', unit: 'm', wert: 4 }], bauen: tSattel },
  { id: 'quergiebel', name: 'Satteldach mit Quergiebel', gruppe: 'Steildach', felder: [{ key: 'laenge', label: 'Länge', unit: 'm', wert: 12 }, { key: 'breite', label: 'Breite', unit: 'm', wert: 8 }, { key: 'quer', label: 'Giebelbreite', unit: 'm', wert: 3.2 }], bauen: quergiebel },
  { id: 'kreuzdach', name: 'Kreuzdach', gruppe: 'Steildach', felder: [{ key: 'laenge', label: 'Länge', unit: 'm', wert: 10 }, { key: 'breite', label: 'Breite', unit: 'm', wert: 10 }], bauen: kreuzdach },
  { id: 'fusswalm', name: 'Fußwalmdach', gruppe: 'Steildach', felder: [{ key: 'laenge', label: 'Länge', unit: 'm', wert: 12 }, { key: 'breite', label: 'Breite', unit: 'm', wert: 8 }, { key: 'first', label: 'Firstlänge', unit: 'm', wert: 9 }], bauen: walmdach },
  { id: 'turmdach', name: 'Turmdach', gruppe: 'Steildach', felder: [{ key: 'seite', label: 'Seitenlänge', unit: 'm', wert: 6 }], bauen: turmdach },
  { id: 'flach-rechteck', name: 'Flachdach rechteckig', gruppe: 'Flachdach', felder: [{ key: 'laenge', label: 'Länge', unit: 'm', wert: 12 }, { key: 'breite', label: 'Breite', unit: 'm', wert: 8 }], bauen: flachRechteck },
  { id: 'flach-l', name: 'Flachdach L-Form', gruppe: 'Flachdach', felder: [{ key: 'laenge', label: 'Länge', unit: 'm', wert: 12 }, { key: 'breite', label: 'Breite', unit: 'm', wert: 10 }, { key: 'schenkel', label: 'Schenkelbreite', unit: 'm', wert: 5 }, { key: 'steg', label: 'Stegbreite', unit: 'm', wert: 4 }], bauen: flachL },
  { id: 'flach-u', name: 'Flachdach U-Form', gruppe: 'Flachdach', felder: [{ key: 'laenge', label: 'Länge', unit: 'm', wert: 12 }, { key: 'breite', label: 'Breite', unit: 'm', wert: 10 }, { key: 'schenkel', label: 'Schenkelbreite', unit: 'm', wert: 3 }, { key: 'steg', label: 'Stegbreite', unit: 'm', wert: 4 }], bauen: flachU },
  { id: 'flach-t', name: 'Flachdach T-Form', gruppe: 'Flachdach', felder: [{ key: 'laenge', label: 'Länge', unit: 'm', wert: 12 }, { key: 'breite', label: 'Breite', unit: 'm', wert: 10 }, { key: 'schenkel', label: 'Stielbreite', unit: 'm', wert: 4 }, { key: 'steg', label: 'Riegelbreite', unit: 'm', wert: 4 }], bauen: flachT },
  { id: 'garage', name: 'Doppelgarage Flachdach', gruppe: 'Flachdach', felder: [{ key: 'laenge', label: 'Länge', unit: 'm', wert: 6 }, { key: 'breite', label: 'Breite', unit: 'm', wert: 6 }], bauen: garage },
  { id: 'graben', name: 'Grabendach', gruppe: 'Sonderformen', felder: [{ key: 'laenge', label: 'Länge', unit: 'm', wert: 12 }, { key: 'breite', label: 'Breite', unit: 'm', wert: 8 }], bauen: grabendach },
  { id: 'shed', name: 'Sheddach', gruppe: 'Sonderformen', felder: [{ key: 'laenge', label: 'Länge', unit: 'm', wert: 16 }, { key: 'breite', label: 'Breite', unit: 'm', wert: 12 }, { key: 'felder', label: 'Felder', unit: '', wert: 3, ganz: true, min: 2, max: 6 }], bauen: sheddach },
  { id: 'tonne', name: 'Tonnendach', gruppe: 'Sonderformen', felder: [{ key: 'laenge', label: 'Länge', unit: 'm', wert: 12 }, { key: 'breite', label: 'Breite', unit: 'm', wert: 8 }], bauen: (m) => tonne(m, 'Scheitel') },
  { id: 'bogen', name: 'Bogendach', gruppe: 'Sonderformen', felder: [{ key: 'laenge', label: 'Länge', unit: 'm', wert: 12 }, { key: 'breite', label: 'Breite', unit: 'm', wert: 7 }], bauen: (m) => tonne(m, 'Scheitel') },
];

export function dachform(id) { return DACHFORMEN.find((f) => f.id === id) || null; }

export function masseLesen(form, eingabe) {
  const aus = {};
  for (const f of form.felder) {
    let v = eingabe && eingabe[f.key] != null && eingabe[f.key] !== '' ? Number(String(eingabe[f.key]).replace(',', '.')) : f.wert;
    if (!Number.isFinite(v) || v <= 0) v = f.wert;
    if (f.min) v = Math.max(f.min, v);
    if (f.max) v = Math.min(f.max, v);
    if (f.ganz) v = Math.round(v);
    aus[f.key] = v;
  }
  return aus;
}

function q(n) { return Math.round(n * 1e6) / 1e6; }

export function dachZeichnung(id, eingabe) {
  const form = dachform(id);
  if (!form) return null;
  const masse = masseLesen(form, eingabe);
  const modell = form.bauen(masse);
  const xs = modell.knoten.map((n) => n.x), ys = modell.knoten.map((n) => n.y);
  const minX = Math.min(...xs), maxX = Math.max(...xs), minY = Math.min(...ys), maxY = Math.max(...ys);
  const bw = Math.max(0.01, maxX - minX), bh = Math.max(0.01, maxY - minY);
  const fit = 0.64 / Math.max(bw, bh);
  const ox = (1 - bw * fit) / 2, oy = (1 - bh * fit) / 2;
  const pos = new Map(modell.knoten.map((n) => [n.id, { x: q(ox + (n.x - minX) * fit), y: q(oy + (n.y - minY) * fit) }]));
  let doc = emptyDoc();
  for (const kante of modell.kanten) {
    if (!pos.get(kante.a) || !pos.get(kante.b)) continue;
    if (Math.hypot(pos.get(kante.a).x - pos.get(kante.b).x, pos.get(kante.a).y - pos.get(kante.b).y) < 1e-4) continue;
    const vorher = doc.edges.length;
    doc = addLine(doc, pos.get(kante.a), pos.get(kante.b), { plain: true, color: '#111111' });
    if (doc.edges.length === vorher) continue;
    const idKante = doc.edges.at(-1).id;
    doc = setMeasure(doc, idKante, kante.mass, 'm');
    if (kante.name) doc = setEdgeName(doc, idKante, kante.name);
    const e = doc.edges.find((x) => x.id === idKante);
    if (e) {
      e.dachform = true;
      if (kante.lage) e.lage = kante.lage;
    }
    kante.docId = idKante;
  }
  doc.regeln = (modell.regeln || []).map((r) => ({
    art: r.art,
    hoehe: r.hoehe,
    abzug: r.abzug || 0,
    kanten: r.kanten.map((k0) => k0.docId).filter(Boolean),
    basis: Array.isArray(r.basis) ? r.basis.map((k0) => k0 && k0.docId).filter(Boolean) : (r.basis && r.basis.docId),
    breite: r.breite && r.breite.docId,
  })).filter((r) => r.kanten.length >= 3);
  const nahe = (p) => p && doc.nodes.find((n) => Math.hypot(n.x - p.x, n.y - p.y) < 1e-4);
  const kanteZwischen = (a, b) => {
    const na = nahe(a), nb = nahe(b);
    if (!na || !nb) return null;
    return doc.edges.find((e) => (e.a === na.id && e.b === nb.id) || (e.a === nb.id && e.b === na.id));
  };
  for (const recht of modell.rechte) {
    const n = nahe(pos.get(recht.knoten));
    const e1 = kanteZwischen(pos.get(recht.knoten), pos.get(recht.a));
    const e2 = kanteZwischen(pos.get(recht.knoten), pos.get(recht.b));
    if (!n || !e1 || !e2 || e1.id === e2.id) continue;
    const key = [e1.id, e2.id].sort().join('|');
    if ((doc.rights || []).some((r) => r.node === n.id && [r.e1, r.e2].sort().join('|') === key)) continue;
    doc.rights.push({ id: 'r' + (doc.next++), node: n.id, e1: e1.id, e2: e2.id, fromSnap: true });
  }
  doc.dachform = { id, masse };
  doc.scale = { metersPerNorm: 1 / fit };
  return { doc, name: form.name, masse, breite: bw, hoehe: bh };
}

export function kantenBeschriftung(doc, X, Y, textBreite, font, faceFont, z = 1) {
  const normals = outwardNormals(doc);
  const items = [];
  for (const e of doc.edges || []) {
    const a = nodeById(doc, e.a), b = nodeById(doc, e.b);
    if (!a || !b || !e.measure || !isFinite(+e.measure.value)) continue;
    const mass = `${fmtNum(e.measure.value)} ${e.measure.unit || 'm'}`;
    const voll = e.name ? `${e.name} ${mass}` : mass;
    const x1 = X(a.x), y1 = Y(a.y), x2 = X(b.x), y2 = Y(b.y);
    const len = Math.hypot(x2 - x1, y2 - y1) || 1;
    const innen = e.lage === 'innen';
    let text = voll;
    let schrift = font;
    if (innen ? textBreite(voll, font) > len * 0.9 : textBreite(voll, font) > len * 0.55) text = mass;
    if (!innen && textBreite(text, schrift) > len * 0.72) schrift = Math.max(11, font - 4);
    const n = normals.get(e.id);
    let outX = n && !n.conflict ? X(a.x + n.x) - X(a.x) : undefined;
    let outY = n && !n.conflict ? Y(a.y + n.y) - Y(a.y) : undefined;
    let ziel = null;
    const rand = (x, y) => {
      let best = Infinity;
      for (const k of doc.edges || []) {
        if (k === e || (k.name !== 'Traufe' && k.name !== 'Attika' && k.name !== 'Ortgang')) continue;
        const p = nodeById(doc, k.a), q = nodeById(doc, k.b);
        if (!p || !q) continue;
        const dx = q.x - p.x, dy = q.y - p.y, l2 = dx * dx + dy * dy || 1;
        let t = ((x - p.x) * dx + (y - p.y) * dy) / l2;
        t = Math.max(0, Math.min(1, t));
        best = Math.min(best, Math.hypot(p.x + t * dx - x, p.y + t * dy - y));
      }
      return best;
    };
    if (innen) {
      const mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2;
      const nx = -(b.y - a.y), ny = b.x - a.x;
      const nl = Math.hypot(nx, ny) || 1;
      const ux = nx / nl, uy = ny / nl;
      const dPlus = rand(mx + ux * 0.04, my + uy * 0.04);
      const dMinus = rand(mx - ux * 0.04, my - uy * 0.04);
      const sign = dPlus >= dMinus ? 1 : -1;
      const scale = X(1) - X(0);
      outX = sign * ux * scale;
      outY = sign * uy * (Y(1) - Y(0));
      ziel = rand(a.x, a.y) <= rand(b.x, b.y) ? a : b;
    }
    items.push({
      id: e.id, x1, y1, x2, y2, text, textWidth: textBreite(text, schrift), font: schrift, color: '#1c7ed6',
      kurz: text !== mass ? mass : '', kurzWidth: text !== mass ? textBreite(mass, schrift) : 0,
      innen: false, entlang: true, vorlage: true, knapp: !innen,
      nachX: ziel ? X(ziel.x) : undefined, nachY: ziel ? Y(ziel.y) : undefined,
      outX, outY,
    });
  }
  const drin = (poly, x, y) => {
    let c = false;
    for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
      const yi = poly[i][1], yj = poly[j][1], xi = poly[i][0], xj = poly[j][0];
      if (((yi > y) !== (yj > y)) && (x < (xj - xi) * (y - yi) / ((yj - yi) || 1e-12) + xi)) c = !c;
    }
    return c;
  };
  const flaechen = evaluateFaces(doc).filter((f) => f.text).map((f) => {
    const poly = f.nodes.map((id) => nodeById(doc, id)).filter(Boolean).map((n) => [X(n.x), Y(n.y)]);
    let groesse = faceFont;
    let w = textBreite(f.text, groesse) + 16 * z;
    let h = Math.max(18 * z, groesse + 12 * z);
    const cx = X(f.x), cy = Y(f.y) - 2 * z;
    const passt = (bw, bh) => [[-bw / 2, -bh / 2], [bw / 2, -bh / 2], [bw / 2, bh / 2], [-bw / 2, bh / 2]].every(([dx, dy]) => drin(poly, cx + dx, cy + dy));
    while (groesse > 10 && !passt(w, h)) {
      groesse -= 1;
      w = textBreite(f.text, groesse) + 12 * z;
      h = Math.max(16 * z, groesse + 10 * z);
    }
    return { id: f.sig, x: cx, y: cy, w, h, text: f.text, ok: f.ok, font: groesse, poly };
  });
  const linien = (doc.edges || []).map((e) => {
    const a = nodeById(doc, e.a), b = nodeById(doc, e.b);
    return a && b ? { id: e.id, name: e.name || '', x1: X(a.x), y1: Y(a.y), x2: X(b.x), y2: Y(b.y) } : null;
  }).filter(Boolean);
  return { items, flaechen, linien };
}

export function beschriftungsKonflikte(doc, breite = 340) {
  const tw = (text, font) => Math.ceil(String(text).length * font * 0.54);
  const X = (n) => n * breite, Y = (n) => n * breite;
  const gebaut = kantenBeschriftung(doc, X, Y, tw, 15, 16, 1);
  return loeseBeschriftung(layoutMeasureLabels(gebaut.items), gebaut.flaechen, gebaut.linien).paare || [];
}

export function dachVorschau(id) {
  const form = dachform(id);
  const masse = masseLesen(form, null);
  const modell = form.bauen(masse);
  const xs = modell.knoten.map((n) => n.x), ys = modell.knoten.map((n) => n.y);
  const minX = Math.min(...xs), minY = Math.min(...ys), maxX = Math.max(...xs), maxY = Math.max(...ys);
  const w = Math.max(0.01, maxX - minX), h = Math.max(0.01, maxY - minY);
  const pad = Math.max(w, h) * 0.08;
  const sw = Math.max(w, h) * 0.035;
  const linien = modell.kanten.map((k) => {
    const a = modell.knoten.find((n) => n.id === k.a), b = modell.knoten.find((n) => n.id === k.b);
    const beton = k.name === 'First' || k.name === 'Scheitel' || k.name === 'Kehle';
    return `<line x1="${a.x}" y1="${a.y}" x2="${b.x}" y2="${b.y}" stroke="${beton ? '#1c7ed6' : '#1f2933'}" stroke-width="${sw}" stroke-linecap="round"/>`;
  }).join('');
  return `<svg viewBox="${minX - pad} ${minY - pad} ${w + 2 * pad} ${h + 2 * pad}" aria-hidden="true">${linien}</svg>`;
}

export function dachformAnpassen(doc, eingabe) {
  if (!doc?.dachform?.id) return doc;
  const neu = dachZeichnung(doc.dachform.id, eingabe);
  if (!neu) return doc;
  neu.doc.shapes = doc.shapes || [];
  neu.doc.texts = doc.texts || [];
  neu.doc.strokes = doc.strokes || [];
  neu.doc.dims = doc.dims || [];
  neu.doc.markers = doc.markers || [];
  return neu.doc;
}
