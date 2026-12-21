import test from 'node:test';
import assert from 'node:assert/strict';
import {
  parseGeminiJson, parseAufbautenAntwort, parseSkizzeAntwort, dachformAusText,
  klemme01, drehePunkt, punktVonOben, punktAufFlaeche, flaechenListe,
  setzeAufbauten, grundskizzeAusKi, geminiFehler, zaehleTreffer, geminiKoerper,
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
  assert.equal(body.contents[0].parts[1].inline_data.data, 'abc');
});
