import test from 'node:test';
import assert from 'node:assert/strict';
import {
  parseGeminiJson, parseAufbautenAntwort, parseSkizzeAntwort, dachformAusText,
  klemme01, drehePunkt, punktVonOben, punktAufFlaeche, flaechenListe,
  setzeAufbauten, grundskizzeAusKi, geminiFehler, zaehleTreffer, geminiKoerper,
  ladeKiEinstellungen, KI_MODELL_STANDARD, KI_MODELLE, KI_SPEICHER,
  KI_MAX_FOTOS, komprimierungFuer, typAus, promptAufbauten, promptSkizze, symbolFuer, fuehreDublettenZusammen,
} from '../js/ki.js';
import { dachZeichnung } from '../js/dachformen.js';
import { evaluateFaces } from '../js/plan.js';

test('Gemini-JSON liest auch Codezäune und lehnt leere Antworten ab', () => {
  assert.deepEqual(parseGeminiJson('```json\n{"ok":true}\n```'), { ok: true });
  assert.throws(() => parseGeminiJson(''), /leer/);
  assert.throws(() => parseGeminiJson('kein json'), /JSON/);
  assert.throws(() => parseAufbautenAntwort('{'), /JSON/);
});

test('Aufbauten werden gemappt, Grenzwerte geklemmt und Unbekanntes verworfen', () => {
  const treffer = parseAufbautenAntwort({
    aufbauten: [
      { typ: 'VELUX', x: -0.2, y: 1.4, beschreibung: 'Fenster', konfidenz: 1.7 },
      { typ: 'Schornstein', x: 0.5, y: 0.5 },
      { typ: 'unbekannt', x: 0.2, y: 0.2 },
      { typ: 'gaube', x: 'x', y: 0.2 },
    ],
  });
  assert.equal(treffer.length, 2);
  assert.equal(treffer[0].typ, 'velux');
  assert.equal(treffer[0].x, 0);
  assert.equal(treffer[0].y, 1);
  assert.equal(treffer[0].konfidenz, 1);
  assert.equal(treffer[1].typ, 'kamin');
  assert.equal(klemme01('0,2'), null);
  assert.match(zaehleTreffer(treffer), /1× VELUX Fenster/);
});

test('Dachform-Erkennung und Grundskizze mit Symbolen', () => {
  assert.equal(dachformAusText('Krüppelwalmdach'), 'krueppelwalm');
  assert.equal(dachformAusText('Flachdach L-Form'), 'flach-l');
  assert.equal(dachformAusText('Winkeldach'), 'winkeldach');
  const stand = parseSkizzeAntwort({ dachform: 'Satteldach', verhaeltnis: { laenge: 12, breite: 8 }, aufbauten: [{ typ: 'kamin', x: 0.5, y: 0.4 }] });
  assert.equal(stand.dachform, 'satteldach');
  const ohne = grundskizzeAusKi(stand, null);
  assert.equal(ohne.hatMass, false);
  assert.ok(ohne.doc.edges.every((e) => !e.measure));
  assert.equal(ohne.doc.skipFaces, true);
  assert.ok(ohne.doc.shapes.some((s) => s.kind === 'kamin'));
  assert.ok(!JSON.stringify(ohne.doc).includes('Maße fehlen'));
  const mit = grundskizzeAusKi(stand, 12);
  assert.equal(mit.hatMass, true);
  assert.ok(mit.doc.edges.some((e) => e.measure && e.measure.value === 12));
  assert.throws(() => parseSkizzeAntwort({ dachform: 'Zeltlager' }), /Dachform/);
});

test('Koordinaten von oben und je Dachfläche landen auf der Skizze', () => {
  const doc = dachZeichnung('satteldach', { laenge: 12, breite: 8 }).doc;
  const oben = punktVonOben(doc, 0, 0, 0);
  const rahmenMin = Math.min(...doc.nodes.map((n) => n.x));
  assert.ok(Math.abs(oben.x - rahmenMin) < 1e-6);
  const gedreht = drehePunkt(0, 0, 90);
  assert.deepEqual(gedreht, { x: 0, y: 1 });
  const flaechen = flaechenListe(doc);
  assert.ok(flaechen.length >= 2);
  const p = punktAufFlaeche(doc, 1, 0.5, 0.5);
  const face = evaluateFaces(doc)[0];
  assert.ok(Math.hypot(p.x - face.x, p.y - face.y) < 0.35);
  const next = setzeAufbauten(doc, [{ typ: 'velux', x: 0.4, y: 0.3, foto: 0 }], { art: 'boden', fotoFlaechen: [1] });
  assert.equal(next.shapes.length, 1);
  assert.equal(next.shapes[0].kind, 'velux');
  assert.equal(doc.shapes?.length || 0, 0);
});

test('Fehlertexte und Anfragekörper bleiben deutsch und ohne Schlüssel im Prompt', () => {
  assert.match(geminiFehler({ online: false }), /Internet/);
  assert.match(geminiFehler({ status: 429 }), /viele Anfragen/);
  assert.match(geminiFehler({ status: 403 }), /Schlüssel/);
  const body = geminiKoerper('Hallo', [{ mime: 'image/jpeg', data: 'abc' }]);
  assert.equal(body.generationConfig.responseMimeType, 'application/json');
  assert.equal(body.generationConfig.temperature, undefined);
  assert.equal(body.contents[0].parts[1].inline_data.data, 'abc');
});

test('altes Gemini-Modell wird auf gemini-3.5-flash-lite umgestellt', () => {
  assert.equal(KI_MODELL_STANDARD, 'gemini-3.5-flash-lite');
  assert.deepEqual(KI_MODELLE, ['gemini-3.5-flash-lite', 'gemini-3.6-flash', 'gemini-3.8-flash']);
  const data = new Map();
  const speicher = {
    getItem: (k) => (data.has(k) ? data.get(k) : null),
    setItem: (k, v) => data.set(k, String(v)),
  };
  speicher.setItem(KI_SPEICHER, JSON.stringify({ key: 'lokal', model: 'gemini-2.5-flash' }));
  assert.equal(ladeKiEinstellungen(speicher).model, 'gemini-3.5-flash-lite');
  assert.equal(JSON.parse(speicher.getItem(KI_SPEICHER)).model, 'gemini-3.5-flash-lite');
  speicher.setItem(KI_SPEICHER, JSON.stringify({ key: 'lokal', model: 'gemini-2.0-flash' }));
  assert.equal(ladeKiEinstellungen(speicher).model, 'gemini-3.5-flash-lite');
  speicher.setItem(KI_SPEICHER, JSON.stringify({ key: 'lokal', model: 'gemini-3.6-flash' }));
  assert.equal(ladeKiEinstellungen(speicher).model, 'gemini-3.6-flash');
});

test('404 und andere HTTP-Fehler nennen Status und Google-Detail ohne Schlüssel', () => {
  const text = JSON.stringify({ error: { message: 'models/gemini-2.5-flash is not found for key=AIzaSyDummyKeyValue123' } });
  const msg = geminiFehler({ status: 404, text });
  assert.match(msg, /nicht verfügbar/);
  assert.match(msg, /gemini-3\.5-flash-lite/);
  assert.match(msg, /HTTP 404/);
  assert.match(msg, /not found/);
  assert.doesNotMatch(msg, /AIzaSyDummyKeyValue123/);
  const andere = geminiFehler({ status: 400, text: JSON.stringify({ error: { message: 'Invalid JSON payload' } }) });
  assert.match(andere, /HTTP 400/);
  assert.match(andere, /Invalid JSON payload/);
});

test('bis zu 12 Fotos, stärkere Kompression und neue Symbol-Aliase', () => {
  assert.equal(KI_MAX_FOTOS, 12);
  assert.deepEqual(komprimierungFuer(4), { maxKante: 1280, qualitaet: 0.82 });
  assert.deepEqual(komprimierungFuer(6), { maxKante: 1024, qualitaet: 0.76 });
  assert.deepEqual(komprimierungFuer(9), { maxKante: 896, qualitaet: 0.72 });
  assert.deepEqual(komprimierungFuer(12), { maxKante: 896, qualitaet: 0.72 });
  assert.equal(typAus('Ablauf'), 'gully');
  assert.equal(typAus('Gully'), 'gully');
  assert.equal(typAus('RWA Lichtkuppel'), 'rwa');
  assert.equal(typAus('Sekuranten'), 'sekurant');
  assert.equal(typAus('Regenfallrohr'), 'regenfallrohr');
  assert.equal(symbolFuer('gully', 0.2, 0.3).kind, 'gully');
  assert.equal(symbolFuer('gully', 0.2, 0.3).text, 'Ablauf');
  assert.equal(symbolFuer('rwa', 0.2, 0.3).d, 0.035);
  assert.equal(symbolFuer('regenfallrohr', 0.2, 0.3).d, 0.018);
  const zusammen = fuehreDublettenZusammen([
    { typ: 'kamin', x: 0.5, y: 0.5, konfidenz: 0.4 },
    { typ: 'kamin', x: 0.52, y: 0.49, konfidenz: 0.9 },
    { typ: 'velux', x: 0.2, y: 0.2, konfidenz: 0.8 },
  ]);
  assert.equal(zusammen.length, 2);
  assert.equal(zusammen.find((t) => t.typ === 'kamin').konfidenz, 0.9);
  assert.match(promptAufbauten({ art: 'oben' }), /gemeinsam/);
  assert.match(promptAufbauten({ art: 'oben' }), /nicht doppelt/);
  assert.match(promptSkizze(), /allen Ansichten/);
  assert.match(promptSkizze(), /regenfallrohr/);
});
