// Aufmaß-Blatt: Dachmaße eintragen, abgeleitete Werte vorschlagen, 2D-Skizze erzeugen.
import { parseNum, fmtNum } from './util.js';
import { dachZeichnung, dachVorschau } from './dachformen.js';
import { flaecheAusSparren, sattelGesamt, sparrenAusLauf, flachFlaeche } from './dach-rechnen.js';
import { evaluateFaces, findCycles, nodeById, splitEdgeAtMany } from './plan.js';

const r2 = (n) => Math.round(n * 100) / 100;
const r1 = (n) => Math.round(n * 10) / 10;
const rad = (d) => d * Math.PI / 180;
const deg = (r) => r * 180 / Math.PI;

export const AUFMASS_FORMEN = [
  { id: 'satteldach', name: 'Satteldach', gruppe: 'Steildach', dachId: 'satteldach' },
  { id: 'walmdach', name: 'Walmdach', gruppe: 'Steildach', dachId: 'walmdach' },
  { id: 'krueppelwalm', name: 'Krüppelwalmdach', gruppe: 'Steildach', dachId: 'krueppelwalm' },
  { id: 'pultdach', name: 'Pultdach', gruppe: 'Steildach', dachId: 'pultdach' },
  { id: 'mansard', name: 'Mansarddach', gruppe: 'Steildach', dachId: 'mansard' },
  { id: 'winkeldach', name: 'Winkeldach (L-Form)', gruppe: 'Steildach', dachId: 'sattel-l' },
  { id: 'flach-rechteck', name: 'Flachdach (Rechteck)', gruppe: 'Flachdach', dachId: 'flach-rechteck' },
  { id: 'flach-l', name: 'Flachdach (L-Form)', gruppe: 'Flachdach', dachId: 'flach-l' },
];

const FELD = {
  trauflaenge: { key: 'trauflaenge', label: 'Trauflänge', unit: 'm' },
  laenge: { key: 'laenge', label: 'Gebäudelänge', unit: 'm' },
  breite: { key: 'breite', label: 'Gebäudebreite', unit: 'm' },
  sparren: { key: 'sparren', label: 'Sparrenlänge', unit: 'm' },
  first: { key: 'first', label: 'Firstlänge', unit: 'm' },
  grat: { key: 'grat', label: 'Grat', unit: 'm' },
  kehle: { key: 'kehle', label: 'Kehle', unit: 'm' },
  ortgang: { key: 'ortgang', label: 'Ortgang', unit: 'm' },
  traufhoehe: { key: 'traufhoehe', label: 'Gebäudehöhe / Traufhöhe', unit: 'm' },
  neigung: { key: 'neigung', label: 'Dachneigung', unit: '°', optional: true },
  ueberstand: { key: 'ueberstand', label: 'Dachüberstand', unit: 'm', optional: true },
  firsthoehe: { key: 'firsthoehe', label: 'Firsthöhe', unit: 'm', abgeleitet: true },
  dachflaeche: { key: 'dachflaeche', label: 'Dachfläche', unit: 'm²', abgeleitet: true },
  knick: { key: 'knick', label: 'Knickabstand', unit: 'm' },
  walm: { key: 'walm', label: 'Walmtiefe', unit: 'm' },
  schenkel: { key: 'schenkel', label: 'Schenkelbreite', unit: 'm' },
  steg: { key: 'steg', label: 'Stegbreite', unit: 'm' },
};

const FELDER = {
  satteldach: ['trauflaenge', 'breite', 'sparren', 'first', 'ortgang', 'traufhoehe', 'neigung', 'ueberstand', 'firsthoehe', 'dachflaeche'],
  walmdach: ['trauflaenge', 'breite', 'sparren', 'first', 'grat', 'traufhoehe', 'neigung', 'ueberstand', 'firsthoehe', 'dachflaeche'],
  krueppelwalm: ['trauflaenge', 'breite', 'sparren', 'first', 'grat', 'ortgang', 'walm', 'traufhoehe', 'neigung', 'ueberstand', 'firsthoehe', 'dachflaeche'],
  pultdach: ['trauflaenge', 'breite', 'sparren', 'first', 'ortgang', 'traufhoehe', 'neigung', 'ueberstand', 'firsthoehe', 'dachflaeche'],
  mansard: ['trauflaenge', 'breite', 'sparren', 'first', 'ortgang', 'knick', 'traufhoehe', 'neigung', 'ueberstand', 'firsthoehe', 'dachflaeche'],
  winkeldach: ['trauflaenge', 'breite', 'schenkel', 'steg', 'sparren', 'first', 'grat', 'kehle', 'ortgang', 'traufhoehe', 'neigung', 'ueberstand', 'firsthoehe', 'dachflaeche'],
  'flach-rechteck': ['trauflaenge', 'breite', 'traufhoehe', 'ueberstand', 'dachflaeche'],
  'flach-l': ['trauflaenge', 'breite', 'schenkel', 'steg', 'traufhoehe', 'ueberstand', 'dachflaeche'],
};

const STANDARD = {
  trauflaenge: 12, laenge: 12, breite: 8, sparren: 5.2, first: 12, grat: 6.1, kehle: 5.4,
  ortgang: 5.2, traufhoehe: 3, neigung: 35, ueberstand: 0.5, firsthoehe: 5.8, dachflaeche: 96,
  knick: 1.6, walm: 1.4, schenkel: 5, steg: 5,
};

export function aufmassForm(id) {
  return AUFMASS_FORMEN.find((f) => f.id === id) || null;
}

export function aufmassFelder(id) {
  return (FELDER[id] || []).map((k) => ({ ...FELD[k] }));
}

export function aufmassVorschau(id) {
  const form = aufmassForm(id);
  return form ? dachVorschau(form.dachId) : '';
}

export function zahl(v) {
  if (v == null || v === '') return null;
  const n = typeof v === 'number' ? v : parseNum(v);
  return Number.isFinite(n) ? n : null;
}

export function komma(n, d = 2) {
  if (n == null || !Number.isFinite(+n)) return '';
  return fmtNum(n, d);
}

function positiv(v) {
  const n = zahl(v);
  return n != null && n > 0 ? n : null;
}

function nichtNegativ(v) {
  const n = zahl(v);
  return n != null && n >= 0 ? n : null;
}

function lies(eingabe, key) {
  if (!eingabe) return null;
  if (key === 'ueberstand') return nichtNegativ(eingabe[key]);
  if (key === 'neigung') {
    const n = zahl(eingabe[key]);
    return n != null && n > 0 && n < 89 ? n : null;
  }
  return positiv(eingabe[key]);
}

function dachLauf(formId, breite) {
  if (formId === 'pultdach') return breite;
  return breite / 2;
}

function neigungAusSparren(sparren, lauf, ueberstand) {
  const weit = lauf + (ueberstand || 0);
  if (!(sparren > weit)) return null;
  return r1(deg(Math.acos(Math.min(0.999, weit / sparren))));
}

function sparrenAusNeigung(neigung, lauf, ueberstand) {
  return sparrenAusLauf(lauf, neigung, ueberstand);
}

function anstieg(lauf, neigung) {
  return r2(lauf * Math.tan(rad(neigung)));
}

function wahreLaenge(plan, hoehe) {
  return r2(Math.hypot(plan, hoehe || 0));
}

function kennzahlenLeer() {
  return { dachflaeche: null, traufhoehe: null, firsthoehe: null, neigung: null, grundflaeche: null };
}

export function ergaenzeAufmass(formId, eingabe = {}, manuell = []) {
  const fest = new Set(manuell || []);
  const werte = {};
  for (const f of aufmassFelder(formId)) {
    const v = lies(eingabe, f.key);
    if (v != null) werte[f.key] = v;
  }
  const nehmen = (key, wert) => {
    if (wert == null || !Number.isFinite(wert)) return;
    if (fest.has(key) && werte[key] != null) return;
    if (werte[key] == null) werte[key] = wert;
  };
  const setzen = (key, wert) => {
    if (wert == null || !Number.isFinite(wert)) return;
    if (fest.has(key) && werte[key] != null) return;
    werte[key] = wert;
  };

  const L = werte.trauflaenge ?? STANDARD.trauflaenge;
  const B = werte.breite ?? (formId === 'flach-l' || formId === 'winkeldach' ? 10 : STANDARD.breite);
  const H = werte.traufhoehe ?? STANDARD.traufhoehe;
  const U = werte.ueberstand ?? 0;
  nehmen('trauflaenge', L);
  nehmen('breite', B);
  nehmen('traufhoehe', H);

  if (formId === 'flach-rechteck' || formId === 'flach-l') {
    if (formId === 'flach-l') {
      nehmen('schenkel', Math.min(STANDARD.schenkel, L - 0.5));
      nehmen('steg', Math.min(STANDARD.steg, B - 0.5));
    }
    const S = werte.schenkel ?? STANDARD.schenkel;
    const T = werte.steg ?? STANDARD.steg;
    const grund = formId === 'flach-l' ? r2(L * B - (L - S) * (B - T)) : r2(L * B);
    const dach = formId === 'flach-rechteck'
      ? (flachFlaeche(L, B, U) ?? grund)
      : r2(grund + 2 * U * (L + B) + 4 * U * U);
    setzen('dachflaeche', dach);
    setzen('firsthoehe', H);
    return fertig(formId, werte, fest, { dachflaeche: werte.dachflaeche, traufhoehe: werte.traufhoehe, firsthoehe: werte.traufhoehe, neigung: 0, grundflaeche: grund });
  }

  if (formId === 'winkeldach') {
    nehmen('schenkel', Math.min(STANDARD.schenkel, L - 0.5));
    nehmen('steg', Math.min(STANDARD.steg, (werte.breite ?? 10) - 0.5));
  }
  if (formId === 'mansard') nehmen('knick', Math.min(STANDARD.knick, B / 2 - 0.3));
  if (formId === 'krueppelwalm') nehmen('walm', Math.min(STANDARD.walm, B / 2 - 0.2, L / 2 - 0.2));

  const lauf = dachLauf(formId, werte.breite ?? B);
  const sparrenFest = fest.has('sparren') && werte.sparren != null;
  const neigungFest = fest.has('neigung') && werte.neigung != null;
  let neigung = werte.neigung;
  let sparren = werte.sparren;
  if (sparrenFest && !neigungFest) {
    neigung = neigungAusSparren(sparren, lauf, werte.ueberstand ?? 0) ?? neigung ?? STANDARD.neigung;
  } else if (neigungFest && !sparrenFest) {
    sparren = sparrenAusNeigung(neigung, lauf, werte.ueberstand ?? 0) ?? sparren;
  } else if (!sparrenFest && !neigungFest) {
    if (sparren != null && neigung == null) neigung = neigungAusSparren(sparren, lauf, werte.ueberstand ?? 0);
    if (neigung == null) neigung = STANDARD.neigung;
    if (sparren == null) sparren = sparrenAusNeigung(neigung, lauf, werte.ueberstand ?? 0);
  }
  if (neigung == null) neigung = STANDARD.neigung;
  if (sparren == null) sparren = sparrenAusNeigung(neigung, lauf, werte.ueberstand ?? 0);
  setzen('neigung', neigung);
  setzen('sparren', sparren);
  neigung = werte.neigung ?? neigung;
  sparren = werte.sparren ?? sparren;

  let rise = anstieg(lauf, neigung);
  let firstH = r2((werte.traufhoehe ?? H) + rise);
  if (formId === 'mansard') {
    const K = werte.knick ?? Math.min(STANDARD.knick, (werte.breite ?? B) / 2 - 0.3);
    const unten = Math.max(neigung || 60, 40);
    const oben = Math.max(18, Math.min(35, unten * 0.5));
    const zK = K * Math.tan(rad(unten));
    rise = r2(zK + ((werte.breite ?? B) / 2 - K) * Math.tan(rad(oben)));
    firstH = r2((werte.traufhoehe ?? H) + rise);
  }
  setzen('firsthoehe', firstH);

  const ue = werte.ueberstand ?? 0;
  const lang = werte.trauflaenge ?? L;
  const breit = werte.breite ?? B;

  if (formId === 'satteldach' || formId === 'mansard') {
    setzen('first', lang);
    setzen('ortgang', werte.sparren ?? sparren);
  }
  if (formId === 'pultdach') {
    setzen('first', lang);
    setzen('ortgang', werte.sparren ?? sparren);
  }
  if (formId === 'walmdach') {
    const first = fest.has('first') && werte.first != null ? werte.first : Math.max(0.4, r2(lang - breit));
    setzen('first', first);
    const s = Math.max(0.1, (lang - (werte.first ?? first)) / 2);
    const planGrat = Math.hypot(s, breit / 2);
    setzen('grat', wahreLaenge(planGrat, rise));
  }
  if (formId === 'krueppelwalm') {
    const walm = werte.walm ?? STANDARD.walm;
    setzen('first', r2(Math.max(0.4, lang - 2 * walm)));
    setzen('grat', wahreLaenge(Math.hypot(walm, walm), rise * (walm / (breit / 2))));
    setzen('ortgang', r2((breit / 2 - walm) / Math.max(0.2, Math.cos(rad(neigung)))));
  }
  if (formId === 'winkeldach') {
    const S = werte.schenkel ?? STANDARD.schenkel;
    const T = werte.steg ?? STANDARD.steg;
    const Bw = werte.breite ?? 10;
    setzen('first', r2((Bw - T / 2) + (lang - S / 2)));
    const tH = T / 2, tV = S / 2;
    let Vx, Vy;
    if (tH <= tV) { Vx = S - tH; Vy = Bw - T / 2; }
    else { Vx = S / 2; Vy = (Bw - T) + tV; }
    const planKehle = Math.hypot(S - Vx, Vy - (Bw - T));
    setzen('kehle', wahreLaenge(planKehle, rise * (planKehle / Math.max(0.2, Math.min(S, T) / 2))));
    setzen('ortgang', werte.sparren ?? sparren);
    setzen('grat', wahreLaenge(Math.hypot(S / 2, T / 2), rise));
  }

  const spar = werte.sparren ?? sparren ?? lauf;
  let dach = 0;
  if (formId === 'satteldach' || formId === 'mansard') dach = sattelGesamt(lang, spar) ?? 0;
  else if (formId === 'pultdach') dach = flaecheAusSparren(lang, spar) ?? 0;
  else if (formId === 'walmdach') {
    const first = werte.first ?? Math.max(0.4, lang - breit);
    const trapez = ((lang + first) / 2) * spar;
    const dreieck = (breit * spar) / 2;
    dach = 2 * trapez + 2 * dreieck;
  } else if (formId === 'krueppelwalm') {
    dach = 2 * lang * spar - 2 * (werte.walm ?? STANDARD.walm) ** 2 / Math.max(0.2, Math.cos(rad(neigung)));
  } else if (formId === 'winkeldach') {
    const S = werte.schenkel ?? STANDARD.schenkel;
    const T = werte.steg ?? STANDARD.steg;
    const Bw = werte.breite ?? 10;
    const grund = lang * Bw - (lang - S) * (Bw - T);
    dach = grund / Math.max(0.2, Math.cos(rad(neigung)));
  }
  setzen('dachflaeche', r2(dach));

  const grund = formId === 'winkeldach'
    ? r2(lang * (werte.breite ?? 10) - (lang - (werte.schenkel ?? 5)) * ((werte.breite ?? 10) - (werte.steg ?? 5)))
    : r2(lang * breit);

  return fertig(formId, werte, fest, {
    dachflaeche: werte.dachflaeche,
    traufhoehe: werte.traufhoehe,
    firsthoehe: werte.firsthoehe,
    neigung: werte.neigung,
    grundflaeche: grund,
  });
}

function fertig(formId, werte, fest, kennzahlen) {
  return {
    form: formId,
    werte,
    manuell: [...fest],
    kennzahlen: { ...kennzahlenLeer(), ...kennzahlen },
    masse: zeichnungsMasse(formId, werte),
  };
}

export function zeichnungsMasse(formId, werte) {
  const L = positiv(werte.trauflaenge) || STANDARD.trauflaenge;
  const B = positiv(werte.breite) || (formId === 'winkeldach' || formId === 'flach-l' ? 10 : STANDARD.breite);
  const masse = { laenge: L, breite: B };
  if (formId === 'walmdach') masse.first = positiv(werte.first) || Math.max(0.4, L - B);
  if (formId === 'krueppelwalm') masse.walm = positiv(werte.walm) || Math.min(STANDARD.walm, B / 2 - 0.2, L / 2 - 0.2);
  if (formId === 'mansard') masse.knick = positiv(werte.knick) || Math.min(STANDARD.knick, B / 2 - 0.3);
  if (formId === 'winkeldach' || formId === 'flach-l') {
    masse.breite = positiv(werte.breite) || 10;
    masse.schenkel = positiv(werte.schenkel) || Math.min(5, L - 0.5);
    masse.steg = positiv(werte.steg) || Math.min(formId === 'flach-l' ? 4 : 5, masse.breite - 0.5);
  }
  return masse;
}

function knotenAufKanten(doc) {
  let next = doc;
  let geaendert = true;
  while (geaendert) {
    geaendert = false;
    for (const n of next.nodes || []) {
      for (const e of next.edges || []) {
        if (e.a === n.id || e.b === n.id) continue;
        const a = nodeById(next, e.a), b = nodeById(next, e.b);
        if (!a || !b) continue;
        const dx = b.x - a.x, dy = b.y - a.y, l2 = dx * dx + dy * dy || 1;
        const t = ((n.x - a.x) * dx + (n.y - a.y) * dy) / l2;
        if (t <= 0.02 || t >= 0.98) continue;
        if (Math.hypot(a.x + t * dx - n.x, a.y + t * dy - n.y) > 1e-4) continue;
        next = splitEdgeAtMany(next, e.id, [t], { lo: 0.02, hi: 0.98, gap: 0.01 });
        geaendert = true;
        break;
      }
      if (geaendert) break;
    }
  }
  return next;
}

function planFlaechen(doc) {
  const m = doc.scale?.metersPerNorm || 1;
  const regeln = [...(doc.regeln || [])];
  for (const cyc of findCycles(doc)) {
    const ids = cyc.nodes;
    const kanten = [];
    for (let i = 0; i < ids.length; i++) {
      const a = ids[i], b = ids[(i + 1) % ids.length];
      const e = doc.edges.find((x) => (x.a === a && x.b === b) || (x.a === b && x.b === a));
      if (e) kanten.push(e.id);
    }
    if (kanten.length < 3) continue;
    const key = kanten.slice().sort().join('|');
    if (regeln.some((r) => (r.kanten || []).slice().sort().join('|') === key)) continue;
    const area = r2(cyc.area * m * m);
    if (area > 0) regeln.push({ art: 'plan', area, kanten });
  }
  doc.regeln = regeln;
  return doc;
}

function regelFlaeche(doc, regel) {
  if (regel.art === 'plan') return +regel.area || 0;
  const kanten = (regel.kanten || []).map((id) => (doc.edges || []).find((e) => e.id === id)).filter(Boolean);
  const meter = (id) => kanten.find((e) => e.id === id)?.measure?.value || 0;
  if (regel.art === 'dreieck') return meter(regel.basis) * (regel.hoehe || 0) / 2;
  if (regel.art === 'trapez') {
    const [a, b] = regel.basis || [];
    return ((meter(a) + meter(b)) / 2) * (regel.hoehe || 0);
  }
  if (regel.art === 'rechteck' || regel.art === 'abzug') return meter(regel.breite) * (regel.hoehe || 0) - (regel.abzug || 0);
  return +regel.area || 0;
}

function gleicheAufmassSkizze(doc, formId, werte) {
  const spar = werte.sparren;
  const lang = werte.trauflaenge;
  if (spar > 0 && (formId === 'satteldach' || formId === 'mansard' || formId === 'pultdach' || formId === 'winkeldach' || formId === 'krueppelwalm')) {
    for (const e of doc.edges || []) {
      if (e.name === 'Ortgang' || e.name === 'Sparren') e.measure = { value: spar, unit: 'm' };
    }
  }
  const seite = formId === 'pultdach' ? flaecheAusSparren(lang, spar) : sattelGesamt(lang, spar);
  if ((formId === 'satteldach' || formId === 'mansard') && seite > 0 && (doc.regeln || []).length === 2) {
    const halb = r2(seite / 2);
    for (const regel of doc.regeln || []) regel.area = halb;
  } else if (formId === 'pultdach' && seite > 0 && (doc.regeln || []).length === 1) {
    for (const regel of doc.regeln || []) regel.area = seite;
  } else if (werte.dachflaeche > 0 && (doc.regeln || []).length) {
    const summe = doc.regeln.reduce((s, r) => s + regelFlaeche(doc, r), 0);
    if (summe > 0) {
      let rest = werte.dachflaeche;
      doc.regeln = doc.regeln.map((regel, i) => {
        const area = i === doc.regeln.length - 1 ? r2(rest) : r2(regelFlaeche(doc, regel) * werte.dachflaeche / summe);
        rest = r2(rest - area);
        return { art: 'plan', area, kanten: regel.kanten };
      });
    }
  }
  return doc;
}

export function aufmassZeichnung(formId, eingabe = {}, manuell = []) {
  const form = aufmassForm(formId);
  if (!form) return null;
  const stand = ergaenzeAufmass(formId, eingabe, manuell);
  const z = dachZeichnung(form.dachId, stand.masse);
  if (!z) return null;
  z.doc = planFlaechen(knotenAufKanten(z.doc));
  z.doc = gleicheAufmassSkizze(z.doc, formId, stand.werte);
  z.doc.aufmass = { form: formId, werte: { ...stand.werte }, manuell: [...stand.manuell] };
  z.doc.dachform = { id: form.dachId, masse: stand.masse };
  const flaechen = evaluateFaces(z.doc);
  const ohneMass = (z.doc.edges || []).some((e) => !e.measure || !Number.isFinite(+e.measure.value));
  const texte = flaechen.map((f) => f.text || (f.ev?.steps || []).join(' ')).join(' ');
  return {
    doc: z.doc,
    name: form.name,
    werte: stand.werte,
    manuell: stand.manuell,
    kennzahlen: stand.kennzahlen,
    masse: stand.masse,
    flaechen: flaechen.filter((f) => f.ok),
    vollstaendig: flaechen.length > 0 && flaechen.every((f) => f.ok && /m²/.test(f.text)) && !ohneMass && !/Maße fehlen|Maß fehlt/.test(texte),
  };
}

export function kennzahlenText(k) {
  const z = (n, d, u) => (n == null || !Number.isFinite(+n) ? '–' : `${fmtNum(n, d)} ${u}`);
  return [
    ['Gesamtdachfläche', z(k.dachflaeche, 2, 'm²')],
    ['Traufhöhe', z(k.traufhoehe, 2, 'm')],
    ['Firsthöhe', z(k.firsthoehe, 2, 'm')],
    ['Dachneigung', k.neigung == null ? '–' : `${fmtNum(k.neigung, 1)} °`],
  ];
}
