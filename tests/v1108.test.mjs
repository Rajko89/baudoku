import test from 'node:test';
import assert from 'node:assert/strict';
import { aufmassZeichnung, ergaenzeAufmass } from '../js/aufmass-blatt.js';
import { baueModell, projiziereSymbol, punktAufDach, skizzeZuMeter } from '../js/aufmass-3d.js';

const fest = ['trauflaenge', 'breite', 'traufhoehe', 'neigung', 'ueberstand'];

function skizze(form, werte, shapes) {
  const z = aufmassZeichnung(form, werte, Object.keys(werte));
  return { doc: { ...z.doc, shapes }, werte: z.werte, manuell: z.manuell };
}

function mitte(doc) {
  const xs = doc.nodes.map((n) => n.x), ys = doc.nodes.map((n) => n.y);
  return { x: (Math.min(...xs) + Math.max(...xs)) / 2, y: (Math.min(...ys) + Math.max(...ys)) / 2 };
}

test('Satteldach bekommt Dachrinne, Sockel und Standard-Fallrohre', () => {
  const stand = ergaenzeAufmass('satteldach', { trauflaenge: 12, breite: 8, traufhoehe: 3, neigung: 35, ueberstand: 0.4 }, fest);
  const modell = baueModell('satteldach', stand.werte, stand.manuell);
  assert.ok(modell.details.rinnen >= 2);
  assert.equal(modell.details.fallrohre, 4);
  assert.equal(modell.details.quelleFallrohr, 'standard');
  assert.ok(modell.faces.some((f) => f.art === 'rinne'));
  assert.ok(modell.faces.some((f) => f.art === 'fallrohr'));
  assert.ok(modell.faces.some((f) => f.art === 'sockel'));
  assert.ok(modell.struktur.length > 4);
  assert.ok(modell.kanten.some((k) => k.art === 'ortgang'));
  assert.ok(modell.kanten.some((k) => k.art === 'first'));
});

test('Flachdach bekommt Attika-Abschluss statt Traufrinne', () => {
  const modell = baueModell('flach-rechteck', { trauflaenge: 12, breite: 8, traufhoehe: 3 }, ['trauflaenge', 'breite', 'traufhoehe']);
  assert.equal(modell.details.rinnen, 0);
  assert.ok(modell.faces.some((f) => f.art === 'attika'));
  assert.ok(modell.faces.some((f) => f.art === 'rand'));
  assert.ok(modell.struktur.some((k) => k.art === 'bahn'));
  const dach = punktAufDach(modell.faces, 6, 4);
  assert.ok(dach && Math.abs(dach.z - modell.firstZ) < 0.05);
});

test('Skizzensymbole liegen auf der Dachhöhe von Sattel, Walm und Flachdach', () => {
  const formen = [
    ['satteldach', { trauflaenge: 12, breite: 8, traufhoehe: 3, neigung: 35, ueberstand: 0.4 }],
    ['walmdach', { trauflaenge: 12, breite: 8, first: 4, traufhoehe: 3, neigung: 30, ueberstand: 0.3 }],
    ['flach-rechteck', { trauflaenge: 12, breite: 8, traufhoehe: 3 }],
  ];
  for (const [form, werte] of formen) {
    const basis = skizze(form, werte, []);
    const c = mitte(basis.doc);
    const arten = ['kamin', 'velux', 'lichtkuppel', 'rwa', 'gaube', 'gully', 'sekurant'];
    const shapes = arten.map((kind, i) => ({ kind, x: c.x + (i - 3) * 0.02, y: c.y + 0.04 }));
    const gebaut = skizze(form, werte, shapes);
    const modell = baueModell(form, gebaut.werte, gebaut.manuell, gebaut.doc);
    assert.equal(modell.symbole.length, arten.length, form);
    for (const sym of modell.symbole) {
      assert.equal(sym.aufDach, true, form + ' ' + sym.kind);
      assert.ok(sym.z >= modell.traufZ - 0.05, form + ' ' + sym.kind + ' ' + sym.z);
      assert.ok(sym.z <= modell.firstZ + 0.2, form + ' ' + sym.kind);
      if (form === 'flach-rechteck') assert.ok(Math.abs(sym.z - modell.firstZ) < 0.08, sym.kind);
      if (form === 'satteldach') assert.ok(sym.z > modell.traufZ + 0.2, sym.kind + ' ' + sym.z);
    }
    assert.ok(modell.faces.some((f) => f.art === 'kamin'), form);
    assert.ok(modell.faces.some((f) => f.art === 'glas'), form);
    assert.ok(modell.faces.some((f) => f.art === 'kuppel'), form);
    assert.ok(modell.faces.some((f) => f.art === 'rwa'), form);
    assert.ok(modell.faces.some((f) => f.art === 'gaube'), form);
    assert.ok(modell.faces.some((f) => f.art === 'sekurant'), form);
  }
});

test('Regenfallrohr der Skizze ersetzt die Standard-Fallrohre', () => {
  const werte = { trauflaenge: 12, breite: 8, traufhoehe: 3, neigung: 35, ueberstand: 0.4 };
  const basis = skizze('satteldach', werte, []);
  const ys = basis.doc.nodes.map((n) => n.y);
  const xs = basis.doc.nodes.map((n) => n.x);
  const shape = { kind: 'regenfallrohr', x: Math.min(...xs) + 0.04, y: Math.min(...ys) + 0.01 };
  const gebaut = skizze('satteldach', werte, [shape]);
  const modell = baueModell('satteldach', gebaut.werte, gebaut.manuell, gebaut.doc);
  assert.equal(modell.details.quelleFallrohr, 'skizze');
  assert.equal(modell.details.fallrohre, 1);
  const lage = skizzeZuMeter(gebaut.doc, 'satteldach', gebaut.werte, shape.x, shape.y);
  assert.ok(lage.x > -0.2 && lage.x < 2.5, String(lage.x));
  assert.ok(lage.y > -0.2 && lage.y < 1.2, String(lage.y));
  const ohne = baueModell('satteldach', gebaut.werte, gebaut.manuell, { ...gebaut.doc, shapes: [] });
  assert.equal(ohne.details.quelleFallrohr, 'standard');
});

test('Projektion ohne Skizze bleibt für alte Aufrufe gültig', () => {
  const modell = baueModell('pultdach', { trauflaenge: 10, breite: 7, traufhoehe: 3, neigung: 20 }, ['trauflaenge', 'breite', 'traufhoehe', 'neigung']);
  assert.ok(modell.faces.length >= 5);
  assert.equal(modell.symbole.length, 0);
  const stand = ergaenzeAufmass('satteldach', { trauflaenge: 12, breite: 8, traufhoehe: 3, neigung: 35 }, ['trauflaenge', 'breite', 'traufhoehe', 'neigung']);
  const z = aufmassZeichnung('satteldach', stand.werte, stand.manuell);
  const sattel = baueModell('satteldach', stand.werte, stand.manuell);
  const proj = projiziereSymbol('satteldach', stand.werte, z.doc, { kind: 'kamin', x: 0.5, y: 0.5 }, sattel.faces);
  assert.ok(Math.abs(proj.z - sattel.firstZ) < 0.15);
  assert.equal(proj.aufDach, true);
});
