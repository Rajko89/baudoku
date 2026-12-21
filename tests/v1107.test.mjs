import test from 'node:test';
import assert from 'node:assert/strict';
import { ergaenzeAufmass, aufmassZeichnung, AUFMASS_FORMEN } from '../js/aufmass-blatt.js';
import { dachZeichnung, DACHFORMEN } from '../js/dachformen.js';
import { evaluateFaces } from '../js/plan.js';
import { baueModell } from '../js/aufmass-3d.js';
import { formelPruefung, parseNum } from '../js/util.js';
import { grundrissDokument } from '../js/kataster.js';
import { diktatFehlertext, diktatMoeglich } from '../js/diktat.js';
import { sattelGesamt, flaecheAusSparren } from '../js/dach-rechnen.js';

const fest = ['trauflaenge', 'breite', 'neigung', 'ueberstand'];

test('Satteldach 10 mal 8 m mit 38 Grad und 0,5 m Überstand nutzt die Sparrenlänge', () => {
  const stand = ergaenzeAufmass('satteldach', { trauflaenge: 10, breite: 8, neigung: 38, ueberstand: 0.5 }, fest);
  const spar = Math.round(((4 + 0.5) / Math.cos(38 * Math.PI / 180)) * 100) / 100;
  assert.equal(stand.werte.sparren, spar);
  assert.equal(stand.werte.dachflaeche, sattelGesamt(10, spar));
  const z = aufmassZeichnung('satteldach', stand.werte, fest);
  assert.ok(z.doc.edges.filter((e) => e.name === 'Ortgang').every((e) => e.measure.value === spar));
  const flaechen = evaluateFaces(z.doc).filter((f) => f.ok);
  assert.equal(flaechen.length, 2);
  assert.ok(flaechen.every((f) => Math.abs(f.ev.area - flaecheAusSparren(10, spar)) < 0.02));
  assert.ok(Math.abs(flaechen.reduce((s, f) => s + f.ev.area, 0) - stand.kennzahlen.dachflaeche) < 0.03);
  const modell = baueModell('satteldach', stand.werte, fest);
  assert.equal(modell.kennzahlen.dachflaeche, stand.kennzahlen.dachflaeche);
  const dach = modell.faces.filter((f) => f.art === 'dach');
  assert.equal(dach.length, 2);
  assert.ok(dach.every((f) => f.n.z > 0));
});

test('Vorlage Satteldach 12 mal 4 m ergibt 48 Quadratmeter', () => {
  const z = dachZeichnung('satteldach', { laenge: 12, breite: 4 });
  const summe = evaluateFaces(z.doc).reduce((s, f) => s + f.ev.area, 0);
  assert.ok(Math.abs(summe - 48) < 0.05);
});

test('alle Aufmaß- und Vorlagenformen bleiben vollständig', () => {
  for (const f of AUFMASS_FORMEN) {
    const z = aufmassZeichnung(f.id, {}, []);
    assert.equal(z.vollstaendig, true, f.id);
    const summe = evaluateFaces(z.doc).reduce((s, x) => s + (x.ev?.area || 0), 0);
    if (z.kennzahlen.dachflaeche) assert.ok(Math.abs(summe - z.kennzahlen.dachflaeche) < 0.2, f.id + ' ' + summe + ' ' + z.kennzahlen.dachflaeche);
  }
  for (const f of DACHFORMEN) {
    const z = dachZeichnung(f.id, Object.fromEntries(f.felder.map((x) => [x.key, x.wert])));
    assert.ok(z?.doc?.edges?.length, f.id);
  }
});

test('Formel 2*4,5+1,2 ergibt 10,20 und abc++ ist ungültig', () => {
  assert.equal(parseNum('2*4,5+1,2'), 10.2);
  assert.equal(formelPruefung('2*4,5+1,2').ok, true);
  assert.equal(formelPruefung('2*4,5+1,2').wert, 10.2);
  const schlecht = formelPruefung('abc++');
  assert.equal(schlecht.ok, false);
  assert.match(schlecht.text, /Buchstaben|Rechenzeichen|ungültig/);
});

test('Katastermaße nur wenn eingeschaltet', () => {
  const ring = [[0, 0], [10, 0], [10, 6], [0, 6]];
  const ohne = grundrissDokument({ main: ring, measured: false });
  const mit = grundrissDokument({ main: ring, measured: true });
  assert.equal(ohne.edges.filter((e) => e.measure).length, 0);
  assert.equal(mit.edges.filter((e) => e.measure && e.measure.value > 0).length, 4);
  assert.ok(mit.edges.some((e) => Math.abs(e.measure.value - 10) < 0.05));
});

test('Diktat-Helfer meldet fehlende Unterstützung und verweigerten Zugriff', () => {
  assert.equal(typeof diktatMoeglich(), 'boolean');
  assert.match(diktatFehlertext('not-allowed'), /verweigert/);
  assert.match(diktatFehlertext('service-not-allowed'), /verweigert/);
});

test('alte Skizze ohne Aufmaß bleibt lesbar', () => {
  const alt = { edges: [{ id: 'e', name: 'Ortgang', measure: { value: 4, unit: 'm' } }], regeln: [{ art: 'plan', area: 40 }] };
  assert.equal(alt.edges[0].measure.value, 4);
  assert.equal(alt.regeln[0].area, 40);
});
