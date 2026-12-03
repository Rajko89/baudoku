import { test } from 'node:test';
import assert from 'node:assert/strict';
import { landAus, LAENDER, hinweisKeinDienst, hinweisNurLuft, utmAusWgs, punktInRing, grundrissDokument, luftbildUrl, istQuellenhinweis, gebaeudeUmPunkt } from '../js/kataster.js';

test('Bundesland aus der Geokodierung, Sachsen vor Sachsen-Anhalt nicht verwechseln', () => {
  assert.equal(landAus({ city: 'Hamburg' }).code, 'HH');
  assert.equal(landAus({ city: 'Berlin' }).code, 'BE');
  assert.equal(landAus({ state: 'Freie Hansestadt Bremen', city: 'Bremen' }).code, 'HB');
  assert.equal(landAus({ state: 'Sachsen-Anhalt' }).code, 'ST');
  assert.equal(landAus({ state: 'Sachsen' }).code, 'SN');
  assert.equal(landAus({ state: 'Nordrhein-Westfalen' }).code, 'NW');
  assert.equal(landAus({ state: 'Bayern' }).code, 'BY');
  assert.equal(LAENDER.NW.attribution, '');
  assert.equal(LAENDER.BE.attribution, '');
  assert.equal(LAENDER.HE.attribution, '');
  assert.match(LAENDER.HH.attribution, /LGV/);
  assert.match(LAENDER.BY.attribution, /CC BY 4\.0/);
  assert.match(hinweisKeinDienst('Saarland'), /Für Saarland sind leider keine freien Katasterdaten verfügbar/);
  assert.match(hinweisNurLuft('Bayern'), /keinen freien Gebäudeumriss/);
  assert.equal(LAENDER.RP.gebaeude, '');
  assert.equal(LAENDER.RP.dop, '');
  assert.equal(LAENDER.ST.dop, '');
  assert.equal(LAENDER.SH.gebaeude, '');
  assert.ok(LAENDER.SH.dop);
});

test('UTM folgt der Zone, Hamburg 32 und Dresden 33', () => {
  const p = utmAusWgs(9.993, 53.551, 32);
  assert.ok(Math.abs(p.e - 565788) < 2, p.e);
  assert.ok(Math.abs(p.n - 5934026) < 2, p.n);
  const ost = utmAusWgs(13.7373, 51.0504, 33);
  assert.ok(Math.abs(ost.e - 411494) < 2, ost.e);
  assert.ok(Math.abs(ost.n - 5656188) < 2, ost.n);
});

test('Punkt im Ring und daneben', () => {
  const ring = [[0, 0], [10, 0], [10, 10], [0, 10]];
  assert.equal(punktInRing(ring, 5, 5), true);
  assert.equal(punktInRing(ring, 15, 5), false);
});

test('Pflichtangabe steht nur im attribution-Feld, die Adresse bleibt der Text', () => {
  const ring = [[0, 0], [10, 0], [10, 10], [0, 10]];
  const doc = grundrissDokument({ main: ring, adresse: 'Mönckebergstraße 1', attribution: LAENDER.HH.attribution });
  assert.equal(doc.attribution, LAENDER.HH.attribution);
  assert.equal(doc.texts.some((t) => istQuellenhinweis(t.text)), false);
  assert.match(doc.texts.map((t) => t.text).join(' '), /Mönckebergstraße 1/);
  const leer = grundrissDokument({ main: ring, adresse: 'Gerstenkamp 14' });
  assert.equal(leer.attribution, undefined);
});

test('Luftbild-URL bleibt für NRW der DOP und übernimmt Ebene und CRS', () => {
  const box = { minE: 1, minN: 2, maxE: 3, maxN: 4, width: 10, height: 10 };
  const nrw = luftbildUrl(box);
  assert.match(nrw, /wms_nw_dop/);
  assert.match(nrw, /nw_dop_rgb/);
  assert.match(nrw, /25832/);
  const hh = luftbildUrl(box, LAENDER.HH);
  assert.match(hh, /wms_dop_zeitreihe_belaubt/);
  assert.match(hh, /dop_zeitreihe_belaubt/);
  assert.match(luftbildUrl(box, LAENDER.SN), /25833/);
});

test('Gebäude am Punkt kommt aus dem Kasten', async () => {
  const xml = `<wfs:FeatureCollection><wfs:member><x><oid>A</oid><gml:Polygon><gml:exterior><gml:posList>0 0 20 0 20 20 0 20 0 0</gml:posList></gml:exterior></gml:Polygon></x></wfs:member><wfs:member><x><oid>B</oid><gml:Polygon><gml:exterior><gml:posList>100 100 110 100 110 110 100 110 100 100</gml:posList></gml:exterior></gml:Polygon></x></wfs:member></wfs:FeatureCollection>`;
  const fetchImpl = async (url) => {
    assert.match(url, /example\.test/);
    assert.match(url, /ave:GebaeudeBauwerk/);
    return { ok: true, text: async () => xml };
  };
  const fund = await gebaeudeUmPunkt({ wfs: 'https://example.test/wfs', gebaeude: 'ave:GebaeudeBauwerk', crs: '25832' }, 5, 5, fetchImpl);
  assert.equal(fund.treffer.length, 1);
  assert.equal(fund.treffer[0].oid, 'A');
  assert.equal(fund.umfeld.length, 2);
});
