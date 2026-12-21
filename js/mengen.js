// Mengen- und Stückliste aus Skizzen und Aufmaß, ohne alte Dokumente zu verändern.
import { ergaenzeAufmass } from './aufmass-blatt.js';
import { evaluateFaces } from './plan.js';

const r2 = (n) => Math.round((+n + Number.EPSILON) * 100) / 100;

export const SYMBOL_STUECK = {
  kamin: 'Kamin',
  velux: 'VELUX',
  fenster: 'Fenster',
  gaube: 'Gaube',
  lichtkuppel: 'Lichtkuppel',
  rwa: 'RWA',
  dachausstieg: 'Dachausstieg',
  gully: 'Ablauf',
  sekurant: 'Sekurant',
  luefter: 'Lüfter',
  regenfallrohr: 'Regenfallrohr',
};

const LINIEN_REIHEN = ['First', 'Traufe', 'Ortgang', 'Kehle', 'Grat', 'Dachrinne', 'Wandanschluss'];

function add(map, key, wert) {
  if (!key || !Number.isFinite(wert) || wert <= 0) return;
  map.set(key, r2((map.get(key) || 0) + wert));
}

function kantenLaenge(doc) {
  const map = new Map();
  const massstab = +doc?.scale?.metersPerNorm || 0;
  for (const e of doc?.edges || []) {
    const name = (e.name || 'Linie').trim() || 'Linie';
    const gemessen = +e.measure?.value;
    if (Number.isFinite(gemessen) && gemessen > 0) { add(map, name, gemessen); continue; }
    if (!massstab) continue;
    const a = (doc.nodes || []).find((n) => n.id === e.a);
    const b = (doc.nodes || []).find((n) => n.id === e.b);
    if (!a || !b) continue;
    add(map, name, Math.hypot(b.x - a.x, b.y - a.y) * massstab);
  }
  return map;
}

function symbolZaehler(shapes) {
  const map = new Map();
  for (const s of shapes || []) {
    const name = SYMBOL_STUECK[s.kind];
    if (!name || s.kind === 'fotopin') continue;
    map.set(name, (map.get(name) || 0) + 1);
  }
  return map;
}

function flaechenDerSkizze(doc) {
  if (!doc || doc.skipFaces) return 0;
  return evaluateFaces(doc).reduce((s, f) => s + (f.ok ? (+f.ev?.area || 0) : 0), 0);
}

export function mengenListe({ sheets = [], sketches = [], fotos = [] } = {}) {
  const flaechen = new Map();
  const linien = new Map();
  const symbole = new Map();
  for (const sh of sheets || []) {
    const titel = sh.title || 'Skizze';
    if (sh.aufmass?.form) {
      const stand = ergaenzeAufmass(sh.aufmass.form, sh.aufmass.werte || {}, sh.aufmass.manuell || []);
      add(flaechen, titel, +stand.kennzahlen?.dachflaeche || 0);
    } else {
      add(flaechen, titel, flaechenDerSkizze(sh.doc));
    }
    for (const [name, wert] of kantenLaenge(sh.doc)) add(linien, name, wert);
    for (const [name, n] of symbolZaehler(sh.doc?.shapes)) symbole.set(name, (symbole.get(name) || 0) + n);
  }
  for (const sk of sketches || []) {
    const titel = sk.title || 'Flächenskizze';
    let summe = 0;
    for (const f of sk.faces || []) {
      if (f.isComposite) continue;
      const wert = +f.area ?? +f.qm;
      if (Number.isFinite(wert) && wert > 0) summe += wert;
    }
    add(flaechen, titel, summe);
    for (const e of sk.edges || []) {
      const name = e.role || e.name || 'Kante';
      add(linien, name, +e.length || +e.lfm || 0);
    }
  }
  for (const foto of fotos || []) {
    const doc = foto.doc || foto.markup?.doc;
    for (const [name, n] of symbolZaehler(doc?.shapes)) symbole.set(name, (symbole.get(name) || 0) + n);
    for (const [name, wert] of kantenLaenge(doc)) add(linien, name, wert);
  }
  const sortiert = (map, reihe) => [...map.entries()]
    .map(([name, menge]) => ({ name, menge: r2(menge) }))
    .sort((a, b) => {
      const ia = reihe.indexOf(a.name), ib = reihe.indexOf(b.name);
      if (ia !== -1 || ib !== -1) return (ia === -1 ? 99 : ia) - (ib === -1 ? 99 : ib);
      return a.name.localeCompare(b.name, 'de');
    });
  const zeilen = [
    ...sortiert(flaechen, []).map((z) => ({ kategorie: 'Dachfläche', ...z, einheit: 'm²' })),
    ...sortiert(linien, LINIEN_REIHEN).map((z) => ({ kategorie: 'Linie', ...z, einheit: 'lfm' })),
    ...sortiert(symbole, Object.values(SYMBOL_STUECK)).map((z) => ({ kategorie: 'Symbol', ...z, einheit: 'Stück' })),
  ];
  return { flaechen: sortiert(flaechen, []), linien: sortiert(linien, LINIEN_REIHEN), symbole: sortiert(symbole, Object.values(SYMBOL_STUECK)), zeilen, leer: zeilen.length === 0 };
}

export function deZahl(n, stellen = 2) {
  return Number(n).toLocaleString('de-DE', { minimumFractionDigits: stellen, maximumFractionDigits: stellen });
}

export function mengenCsv(liste) {
  const zeilen = ['Kategorie;Bezeichnung;Menge;Einheit'];
  for (const z of liste?.zeilen || []) {
    const menge = z.einheit === 'Stück' ? String(z.menge) : deZahl(z.menge);
    zeilen.push([z.kategorie, z.name, menge, z.einheit].map((t) => String(t).replaceAll(';', ',')).join(';'));
  }
  return `\uFEFF${zeilen.join('\r\n')}\r\n`;
}

export function stueck(n, eins, viele) {
  const k = Math.abs(Number(n) || 0);
  return `${k} ${k === 1 ? eins : viele}`;
}

export function istFlaechenskizze(sheet) {
  return !!(sheet?.aufmassPos || sheet?.title === 'Flächenskizze');
}

export function skizzenZaehler(sheets, sketches) {
  const flaeche = (sketches || []).length + (sheets || []).filter(istFlaechenskizze).length;
  const frei = (sheets || []).filter((s) => !s.aufmass && !istFlaechenskizze(s)).length;
  return { flaeche, frei };
}

export function berlinDatum(jetzt = new Date()) {
  return new Intl.DateTimeFormat('de-DE', { timeZone: 'Europe/Berlin', day: '2-digit', month: '2-digit', year: 'numeric' }).format(jetzt);
}

export const DACHAUSRICHTUNG = [
  ['', 'Keine Angabe'],
  ['N', 'Nord (N)'],
  ['NO', 'Nord-Ost (NO)'],
  ['O', 'Ost (O)'],
  ['SO', 'Süd-Ost (SO)'],
  ['S', 'Süd (S)'],
  ['SW', 'Süd-West (SW)'],
  ['W', 'West (W)'],
  ['NW', 'Nord-West (NW)'],
];

const GRAD = { N: 0, NO: 45, O: 90, SO: 135, S: 180, SW: 225, W: 270, NW: 315 };

export function ausrichtungText(code) {
  return DACHAUSRICHTUNG.find(([k]) => k === code)?.[1] || '';
}

/** Nordrichtung im Gebäudemodell. Die Traufseite y = 0 schaut in die gewählte Himmelsrichtung. */
export function nordVektor(code) {
  const grad = GRAD[code];
  if (grad == null) return null;
  const rad = grad * Math.PI / 180;
  return { x: -Math.sin(rad), y: -Math.cos(rad) };
}
