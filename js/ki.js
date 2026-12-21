// Lokale Gemini-Anbindung: Schlüssel bleibt auf dem Gerät, Auswertung und Skizzenlage.
import { evaluateFaces, nodeById, addShape } from './plan.js';
import { dachZeichnung } from './dachformen.js';
const SYMBOL_LABEL = {
  velux: 'VELUX Fenster', gaube: 'Gaube', kamin: 'Kamin', lichtkuppel: 'Lichtkuppel', dachausstieg: 'Dachausstieg',
  gully: 'Ablauf', rwa: 'RWA Lichtkuppel', sekurant: 'Sekuranten', regenfallrohr: 'Regenfallrohr',
};
const TINY_KI = new Set(['gully', 'regenfallrohr', 'sekurant']);

export const KI_SPEICHER = 'baudoku-ki';
export const KI_MODELL_STANDARD = 'gemini-3.5-flash-lite';
export const KI_MODELLE = ['gemini-3.5-flash-lite', 'gemini-3.6-flash', 'gemini-3.8-flash'];
export const KI_MAX_FOTOS = 12;
const KI_MODELLE_ALT = new Set(['gemini-2.5-flash', 'gemini-2.0-flash']);
export const KI_TYPEN = {
  velux: 'VELUX Fenster',
  gaube: 'Gaube',
  kamin: 'Kamin',
  lichtkuppel: 'Lichtkuppel',
  dachausstieg: 'Dachausstieg',
  gully: 'Ablauf',
  rwa: 'RWA Lichtkuppel',
  sekurant: 'Sekuranten',
  regenfallrohr: 'Regenfallrohr',
};
export const KI_DACHFORMEN = {
  satteldach: { id: 'satteldach', name: 'Satteldach' },
  walmdach: { id: 'walmdach', name: 'Walmdach' },
  krueppelwalm: { id: 'krueppelwalm', name: 'Krüppelwalmdach' },
  pultdach: { id: 'pultdach', name: 'Pultdach' },
  mansard: { id: 'mansard', name: 'Mansarddach' },
  winkeldach: { id: 'sattel-l', name: 'Winkeldach (L-Form)' },
  'flach-rechteck': { id: 'flach-rechteck', name: 'Flachdach (Rechteck)' },
  'flach-l': { id: 'flach-l', name: 'Flachdach (L-Form)' },
};

const TYP_ALIAS = {
  velux: 'velux', v: 'velux', dachfenster: 'velux', 'velux fenster': 'velux', fenster_dach: 'velux',
  gaube: 'gaube', g: 'gaube', dachgaube: 'gaube',
  kamin: 'kamin', schornstein: 'kamin', esse: 'kamin',
  lichtkuppel: 'lichtkuppel', kuppel: 'lichtkuppel',
  dachausstieg: 'dachausstieg', da: 'dachausstieg', ausstieg: 'dachausstieg',
  gully: 'gully', ablauf: 'gully', dachablauf: 'gully',
  rwa: 'rwa', 'rwa lichtkuppel': 'rwa', rwalichtkuppel: 'rwa',
  sekurant: 'sekurant', sekuranten: 'sekurant',
  regenfallrohr: 'regenfallrohr', fallrohr: 'regenfallrohr', regenrohr: 'regenfallrohr',
};

export function komprimierungFuer(anzahl) {
  const n = Number(anzahl) || 0;
  if (n >= 9) return { maxKante: 896, qualitaet: 0.72 };
  if (n >= 5) return { maxKante: 1024, qualitaet: 0.76 };
  return { maxKante: 1280, qualitaet: 0.82 };
}

export function ladeKiEinstellungen(speicher = globalThis.localStorage) {
  try {
    const roh = JSON.parse(speicher?.getItem(KI_SPEICHER) || '{}');
    const key = String(roh.key || '');
    let model = String(roh.model || KI_MODELL_STANDARD);
    if (KI_MODELLE_ALT.has(model)) {
      model = KI_MODELL_STANDARD;
      if (speicher) speicher.setItem(KI_SPEICHER, JSON.stringify({ key, model }));
    }
    return { key, model };
  } catch {
    return { key: '', model: KI_MODELL_STANDARD };
  }
}

export function speichereKiEinstellungen({ key, model }, speicher = globalThis.localStorage) {
  const stand = { key: String(key || '').trim(), model: String(model || KI_MODELL_STANDARD).trim() || KI_MODELL_STANDARD };
  speicher.setItem(KI_SPEICHER, JSON.stringify(stand));
  return stand;
}

export function loescheKiSchluessel(speicher = globalThis.localStorage) {
  const stand = ladeKiEinstellungen(speicher);
  return speichereKiEinstellungen({ key: '', model: stand.model }, speicher);
}

export function klemme01(n) {
  const v = Number(n);
  if (!Number.isFinite(v)) return null;
  return Math.min(1, Math.max(0, v));
}

export function parseGeminiJson(text) {
  let s = String(text || '').trim();
  if (!s) throw new Error('Die KI-Antwort war leer.');
  const zaun = s.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (zaun) s = zaun[1].trim();
  const start = s.indexOf('{');
  const ende = s.lastIndexOf('}');
  if (start < 0 || ende <= start) throw new Error('Die KI-Antwort war kein gültiges JSON.');
  try { return JSON.parse(s.slice(start, ende + 1)); }
  catch { throw new Error('Die KI-Antwort war kein gültiges JSON.'); }
}

export function typAus(wert) {
  const k = String(wert || '').trim().toLowerCase().replace(/[_-]+/g, ' ');
  return TYP_ALIAS[k] || TYP_ALIAS[k.replace(/\s+/g, '')] || (KI_TYPEN[k] ? k : null);
}

export function parseAufbauten(liste) {
  const out = [];
  for (const roh of Array.isArray(liste) ? liste : []) {
    const typ = typAus(roh?.typ || roh?.type || roh?.art);
    const x = klemme01(roh?.x);
    const y = klemme01(roh?.y);
    if (!typ || x == null || y == null) continue;
    const konfidenz = Number(roh?.konfidenz ?? roh?.confidence);
    out.push({
      typ,
      name: KI_TYPEN[typ],
      x, y,
      beschreibung: String(roh?.beschreibung || roh?.description || '').slice(0, 120),
      konfidenz: Number.isFinite(konfidenz) ? Math.min(1, Math.max(0, konfidenz)) : null,
      foto: Number.isFinite(+roh?.foto) ? Math.max(0, Math.round(+roh.foto)) : 0,
      flaeche: Number.isFinite(+roh?.flaeche) ? Math.max(1, Math.round(+roh.flaeche)) : null,
    });
  }
  return out;
}

export function parseAufbautenAntwort(raw) {
  const data = typeof raw === 'string' ? parseGeminiJson(raw) : raw;
  if (!data || typeof data !== 'object') throw new Error('Die KI-Antwort war ungültig.');
  return fuehreDublettenZusammen(parseAufbauten(data.aufbauten || data.objects || data.treffer));
}

export function fuehreDublettenZusammen(treffer, abstand = 0.08) {
  const out = [];
  for (const t of treffer || []) {
    const nah = out.find((o) => o.typ === t.typ && Math.hypot(o.x - t.x, o.y - t.y) <= abstand && (o.flaeche == null || t.flaeche == null || o.flaeche === t.flaeche));
    if (!nah) { out.push({ ...t }); continue; }
    if ((t.konfidenz || 0) > (nah.konfidenz || 0)) Object.assign(nah, t);
  }
  return out;
}

export function dachformAusText(wert) {
  const s = String(wert || '').trim().toLowerCase()
    .replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/ß/g, 'ss');
  if (!s) return null;
  if (/flach/.test(s) && /l[\s-]?form|winkel|lform/.test(s)) return 'flach-l';
  if (/flach/.test(s)) return 'flach-rechteck';
  if (/winkel|l[\s-]?form|lform/.test(s)) return 'winkeldach';
  if (/krueppel|kruppel/.test(s)) return 'krueppelwalm';
  if (/walm/.test(s)) return 'walmdach';
  if (/pult/.test(s)) return 'pultdach';
  if (/mansard/.test(s)) return 'mansard';
  if (/sattel/.test(s)) return 'satteldach';
  return KI_DACHFORMEN[s] ? s : null;
}

export function parseSkizzeAntwort(raw) {
  const data = typeof raw === 'string' ? parseGeminiJson(raw) : raw;
  if (!data || typeof data !== 'object') throw new Error('Die KI-Antwort war ungültig.');
  const dachform = dachformAusText(data.dachform || data.dachForm || data.form);
  if (!dachform) throw new Error('Die Dachform in der KI-Antwort ist unbekannt.');
  let laenge = Number(data.verhaeltnis?.laenge ?? data.laenge ?? data.ratio);
  let breite = Number(data.verhaeltnis?.breite ?? data.breite ?? 1);
  if (!Number.isFinite(laenge) || laenge <= 0) laenge = 1.5;
  if (!Number.isFinite(breite) || breite <= 0) breite = 1;
  return {
    dachform,
    name: KI_DACHFORMEN[dachform].name,
    verhaeltnis: { laenge, breite, wert: laenge / breite },
    aufbauten: fuehreDublettenZusammen(parseAufbauten(data.aufbauten || data.objects)),
  };
}

export function geminiText(antwort) {
  const parts = antwort?.candidates?.[0]?.content?.parts || [];
  return parts.map((p) => p.text || '').join('\n').trim();
}

function googleDetail(text) {
  try {
    const data = JSON.parse(String(text || ''));
    const msg = String(data?.error?.message || '').replace(/key=[^&\s"']+/gi, 'key=…').replace(/AIza[0-9A-Za-z_\-]{8,}/g, '…').trim();
    return msg.slice(0, 180);
  } catch {
    return '';
  }
}

export function geminiFehler({ status, online = true, text = '' } = {}) {
  if (!online) return 'Keine Internetverbindung. Die KI-Erkennung braucht Netz. Alle anderen Funktionen bleiben offline nutzbar.';
  const detail = googleDetail(text);
  const zusatz = [status ? `HTTP ${status}` : '', detail].filter(Boolean).join(' · ');
  const mit = (satz) => (zusatz ? `${satz} ${zusatz}` : satz);
  if (status === 404) return mit('Das Modell ist nicht verfügbar (HTTP 404). Bitte ein aktuelles Modell wie gemini-3.5-flash-lite wählen.');
  if (status === 400 && /API key|API_KEY|invalid/i.test(text)) return mit('Der API-Schlüssel wurde abgelehnt. Bitte in den KI-Einstellungen prüfen.');
  if (status === 401 || status === 403) return mit('Der API-Schlüssel wurde abgelehnt. Bitte in den KI-Einstellungen prüfen.');
  if (status === 429) return mit('Zu viele Anfragen. Bitte kurz warten und erneut versuchen.');
  if (status >= 500) return mit('Der Gemini-Dienst ist gerade nicht erreichbar. Bitte später erneut versuchen.');
  if (status) return mit('Die KI-Anfrage ist fehlgeschlagen. Bitte Schlüssel, Modell und Netz prüfen.');
  return 'Die KI-Anfrage ist fehlgeschlagen.';
}

export function geminiKoerper(prompt, bilder) {
  return {
    contents: [{
      parts: [
        { text: prompt },
        ...bilder.map((b) => ({ inline_data: { mime_type: b.mime || 'image/jpeg', data: b.data } })),
      ],
    }],
    generationConfig: { responseMimeType: 'application/json' },
  };
}

export async function frageGemini({ key, model, prompt, bilder, fetchFn = fetch, online = true }) {
  if (!online) throw new Error(geminiFehler({ online: false }));
  if (!key) throw new Error('Bitte zuerst einen Gemini-API-Schlüssel in den KI-Einstellungen speichern.');
  const modell = String(model || KI_MODELL_STANDARD).trim() || KI_MODELL_STANDARD;
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(modell)}:generateContent?key=${encodeURIComponent(key)}`;
  let res;
  try {
    res = await fetchFn(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(geminiKoerper(prompt, bilder || [])) });
  } catch {
    throw new Error(geminiFehler({ online: false }));
  }
  const text = await res.text();
  if (!res.ok) throw new Error(geminiFehler({ status: res.status, text, online: true }));
  let json;
  try { json = JSON.parse(text); } catch { throw new Error('Die KI-Antwort konnte nicht gelesen werden.'); }
  const inhalt = geminiText(json);
  if (!inhalt) throw new Error('Die KI-Antwort war leer.');
  return inhalt;
}

export async function testeVerbindung(einst, fetchFn = fetch, online = true) {
  const text = await frageGemini({
    key: einst.key, model: einst.model, fetchFn, online,
    prompt: 'Antworte nur mit diesem JSON: {"ok":true}',
    bilder: [],
  });
  const data = parseGeminiJson(text);
  if (data.ok !== true) throw new Error('Die Verbindung antwortet, aber nicht im erwarteten Format.');
  return true;
}

export function promptAufbauten({ art, flaechen = [] }) {
  const lage = art === 'boden'
    ? `Die Fotos sind vom Boden, jeweils eine Dachfläche. Ordne jedes Objekt der genannten Fläche zu. ${flaechen.map((f, i) => `Foto ${i + 1}: Fläche ${f}`).join('; ')}.`
    : 'Das Foto ist eine Draufsicht von oben. x=0 links, x=1 rechts, y=0 oben, y=1 unten auf dem Bild.';
  return `Du bist ein Dachdecker-Assistent. Werte alle mitgeschickten Fotos gemeinsam aus verschiedenen Perspektiven aus.
Erkenne nur diese Aufbauten mit genau diesen typ-Werten: velux, gaube, kamin, lichtkuppel, dachausstieg, gully, rwa, sekurant, regenfallrohr.
gully ist der Ablauf, rwa die RWA-Lichtkuppel, sekurant die Sekuranten, regenfallrohr das Regenfallrohr.
${lage}
Wenn derselbe Aufbau auf mehreren Fotos zu sehen ist, führe ihn zu einem Treffer zusammen und zähle ihn nicht doppelt.
Für jedes Objekt: typ, x und y zwischen 0 und 1, kurze beschreibung, konfidenz 0 bis 1, foto (0-basiert), flaeche (1-basiert, falls bekannt).
Antworte nur mit JSON: {"aufbauten":[{"typ":"velux","x":0.3,"y":0.4,"beschreibung":"...","konfidenz":0.8,"foto":0,"flaeche":1}]}`;
}

export function promptSkizze() {
  return `Du bist ein Dachdecker-Assistent. Werte alle mitgeschickten Fotos gemeinsam aus verschiedenen Perspektiven aus.
Leite Dachform und Seitenverhältnis aus allen Ansichten zusammen ab, nicht nur aus einem einzelnen Foto.
Erlaubte Werte für dachform: satteldach, walmdach, krueppelwalm, pultdach, mansard, winkeldach, flach-rechteck, flach-l.
Schätze das Seitenverhältnis Länge zu Breite nur als Verhältnis, keine erfundenen Metermaße.
Erkenne Aufbauten mit genau diesen typ-Werten: velux, gaube, kamin, lichtkuppel, dachausstieg, gully, rwa, sekurant, regenfallrohr.
gully ist der Ablauf, rwa die RWA-Lichtkuppel, sekurant die Sekuranten, regenfallrohr das Regenfallrohr.
Wenn derselbe Aufbau auf mehreren Fotos zu sehen ist, führe ihn zu einem Treffer zusammen und zähle ihn nicht doppelt.
x,y zwischen 0 und 1 auf der Draufsicht (x links nach rechts, y oben nach unten).
Antworte nur mit JSON: {"dachform":"satteldach","verhaeltnis":{"laenge":1.5,"breite":1},"aufbauten":[{"typ":"kamin","x":0.5,"y":0.4,"beschreibung":"...","konfidenz":0.7}]}`;
}

export function drehePunkt(x, y, grad) {
  const g = ((Number(grad) || 0) % 360 + 360) % 360;
  if (g === 90) return { x: y, y: 1 - x };
  if (g === 180) return { x: 1 - x, y: 1 - y };
  if (g === 270) return { x: 1 - y, y: x };
  return { x, y };
}

export function dachRahmen(doc) {
  const xs = [], ys = [];
  for (const n of doc.nodes || []) { xs.push(n.x); ys.push(n.y); }
  if (!xs.length) return { minX: 0.18, minY: 0.18, maxX: 0.82, maxY: 0.82 };
  return { minX: Math.min(...xs), minY: Math.min(...ys), maxX: Math.max(...xs), maxY: Math.max(...ys) };
}

export function flaechenListe(doc) {
  return evaluateFaces(doc).map((f, i) => ({
    nr: i + 1,
    sig: f.sig,
    x: f.x,
    y: f.y,
    nodes: f.nodes,
    text: f.text || '',
    name: `Fläche ${i + 1}`,
  }));
}

function punktInPoly(poly, x, y) {
  let c = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const yi = poly[i].y, yj = poly[j].y, xi = poly[i].x, xj = poly[j].x;
    if (((yi > y) !== (yj > y)) && (x < (xj - xi) * (y - yi) / ((yj - yi) || 1e-12) + xi)) c = !c;
  }
  return c;
}

export function punktVonOben(doc, x, y, drehung = 0) {
  const p = drehePunkt(klemme01(x) ?? 0.5, klemme01(y) ?? 0.5, drehung);
  const r = dachRahmen(doc);
  return { x: r.minX + p.x * (r.maxX - r.minX), y: r.minY + p.y * (r.maxY - r.minY) };
}

export function punktAufFlaeche(doc, flaecheNr, x, y) {
  const flaechen = flaechenListe(doc);
  const face = flaechen[(Math.max(1, flaecheNr || 1) - 1)] || flaechen[0];
  if (!face) return punktVonOben(doc, x, y, 0);
  const poly = face.nodes.map((id) => nodeById(doc, id)).filter(Boolean);
  const xs = poly.map((p) => p.x), ys = poly.map((p) => p.y);
  const minX = Math.min(...xs), maxX = Math.max(...xs), minY = Math.min(...ys), maxY = Math.max(...ys);
  let px = minX + (klemme01(x) ?? 0.5) * (maxX - minX || 1);
  let py = minY + (klemme01(y) ?? 0.5) * (maxY - minY || 1);
  if (poly.length >= 3 && !punktInPoly(poly, px, py)) {
    px = face.x; py = face.y;
  }
  return { x: px, y: py };
}

export function symbolFuer(typ, x, y) {
  const farbe = typ === 'gully' ? '#4dabf7' : typ === 'regenfallrohr' ? '#1864ab' : typ === 'sekurant' ? '#2b8a3e' : '#111111';
  return { kind: typ, x, y, d: TINY_KI.has(typ) ? 0.018 : 0.035, text: SYMBOL_LABEL[typ] || KI_TYPEN[typ] || typ, color: farbe, symbol: true };
}

export function setzeAufbauten(doc, treffer, { art = 'oben', drehung = 0, fotoFlaechen = [] } = {}) {
  let next = doc;
  for (const t of treffer || []) {
    const flaeche = t.flaeche || fotoFlaechen[t.foto] || null;
    const p = art === 'boden' && flaeche ? punktAufFlaeche(next, flaeche, t.x, t.y) : punktVonOben(next, t.x, t.y, drehung);
    next = addShape(next, symbolFuer(t.typ, p.x, p.y));
  }
  return next;
}

export function zaehleTreffer(treffer) {
  const n = {};
  for (const t of treffer || []) n[t.typ] = (n[t.typ] || 0) + 1;
  return Object.entries(n).map(([typ, c]) => `${c}× ${KI_TYPEN[typ] || typ}`).join(', ') || 'Keine Aufbauten erkannt';
}

function masseLeeren(doc) {
  const d = JSON.parse(JSON.stringify(doc));
  for (const e of d.edges || []) delete e.measure;
  d.skipFaces = true;
  d.kiOhneMass = true;
  return d;
}

export function grundskizzeAusKi(antwort, referenz = null) {
  const stand = typeof antwort.dachform === 'string' && antwort.verhaeltnis ? antwort : parseSkizzeAntwort(antwort);
  const form = KI_DACHFORMEN[stand.dachform];
  const ratio = Math.min(3, Math.max(0.4, stand.verhaeltnis.wert || 1.5));
  const hatMass = Number.isFinite(+referenz) && +referenz > 0;
  const laenge = hatMass ? +referenz : 12;
  const breite = Math.max(3, laenge / ratio);
  const masse = { laenge, breite };
  if (form.id === 'walmdach') masse.first = Math.max(0.4, laenge - breite);
  if (form.id === 'sattel-l' || form.id === 'flach-l') { masse.schenkel = Math.min(5, laenge * 0.45); masse.steg = Math.min(5, breite * 0.45); masse.breite = Math.max(breite, 6); }
  const z = dachZeichnung(form.id, masse);
  if (!z) throw new Error('Die erkannte Dachform konnte nicht gezeichnet werden.');
  let doc = hatMass ? z.doc : masseLeeren(z.doc);
  doc = setzeAufbauten(doc, stand.aufbauten, { art: 'oben', drehung: 0 });
  doc.ki = { dachform: stand.dachform, geschaetzt: !hatMass, referenz: hatMass ? +referenz : null };
  return { doc, name: form.name, dachform: stand.dachform, hatMass, aufbauten: stand.aufbauten, verhaeltnis: stand.verhaeltnis };
}

export async function komprimiereBild(quelle, maxKante = 1280, qualitaet = 0.82) {
  const blob = quelle instanceof Blob ? quelle : await (await fetch(quelle)).blob();
  const url = URL.createObjectURL(blob);
  try {
    const img = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = url; });
    const k = Math.min(1, maxKante / Math.max(img.naturalWidth || img.width, img.naturalHeight || img.height));
    const c = document.createElement('canvas');
    c.width = Math.max(1, Math.round((img.naturalWidth || img.width) * k));
    c.height = Math.max(1, Math.round((img.naturalHeight || img.height) * k));
    c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
    const out = await new Promise((res) => c.toBlob(res, 'image/jpeg', qualitaet));
    const buf = new Uint8Array(await out.arrayBuffer());
    let bin = '';
    for (let i = 0; i < buf.length; i += 0x8000) bin += String.fromCharCode(...buf.subarray(i, i + 0x8000));
    return { mime: 'image/jpeg', data: btoa(bin), blob: out, width: c.width, height: c.height };
  } finally { URL.revokeObjectURL(url); }
}
