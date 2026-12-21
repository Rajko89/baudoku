// Grundriss aus frei nutzbaren Liegenschaftsdiensten und Luftbild aus dem DOP.
// NRW bleibt der bisherige Abruf. Andere Länder nur, wenn der Dienst ohne Anmeldung antwortet.
import { emptyDoc, addLine, setMeasure, addText, addShape } from './plan.js';

export const KATASTER_WFS = 'https://www.wfs.nrw.de/geobasis/wfs_nw_alkis_vereinfacht';
export const DOP_WMS = 'https://www.wms.nrw.de/geobasis/wms_nw_dop';
export function istQuellenhinweis(text) {
  return /dl-de\/zero|Geobasis NRW|Datenlizenz Deutschland/i.test(String(text || ''));
}
export function ohneQuellenhinweis(text) {
  return String(text || '').split('\n').filter((line) => line.trim() && !istQuellenhinweis(line)).join('\n').trim();
}

export function meldung(code) {
  return {
    offline: 'Keine Verbindung. Der Katasterabruf braucht Internet.',
    dienst: 'Der Geodienst von Geobasis NRW ist gerade nicht erreichbar. Bitte später erneut versuchen.',
    ausserhalb: 'Kein Ort in Nordrhein-Westfalen gefunden. Der Abruf gilt nur für das amtliche Liegenschaftskataster NRW.',
    keinGebaeude: 'Zur Adresse wurde kein Gebäude im Liegenschaftskataster gefunden.',
    adresse: 'Bitte Straße, Hausnummer und Ort angeben.',
    luftbild: 'Das Luftbild konnte nicht geladen werden. Die Skizzen wurden trotzdem angelegt.',
  }[code] || 'Der Abruf ist fehlgeschlagen.';
}

function xml(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' }[c]));
}
export function normText(s) {
  return String(s || '').toLowerCase()
    .replace(/ß/g, 'ss').replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue')
    .replace(/straße/g, 'str').replace(/strasse/g, 'str').replace(/str\./g, 'str')
    .replace(/[^a-z0-9]/g, '');
}
export function parseHaus(s) {
  const m = String(s || '').trim().match(/^(\d+)\s*([a-zA-Z])?$/);
  if (!m) return null;
  return { n: String(+m[1]), suffix: (m[2] || '').toLowerCase() };
}
export function lageTeile(lage) {
  return String(lage || '').split(';').map((g) => g.trim()).filter(Boolean).map((g) => {
    const m = g.match(/^(.+?)\s+(\d.*)$/);
    if (!m) return { street: g.trim(), numbers: [] };
    const numbers = m[2].split(',').map((part) => parseHaus(part)).filter(Boolean);
    return { street: m[1].trim(), numbers };
  });
}
export function lagePasst(lage, street, house) {
  const want = parseHaus(house);
  const key = normText(street);
  if (!want || !key) return false;
  return lageTeile(lage).some((part) => normText(part.street) === key && part.numbers.some((n) => n.n === want.n && n.suffix === want.suffix));
}

function tag(chunk, name) {
  const m = chunk.match(new RegExp(`<${name}>([^<]*)</${name}>`));
  return m ? m[1].replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').trim() : '';
}
function ringFromXml(xmlChunk) {
  const lists = [...String(xmlChunk || '').matchAll(/<gml:posList>([^<]+)<\/gml:posList>/g)];
  return lists.map((m) => {
    const nums = m[1].trim().split(/\s+/).map(Number);
    const pts = [];
    for (let i = 0; i + 1 < nums.length; i += 2) if (isFinite(nums[i]) && isFinite(nums[i + 1])) pts.push([nums[i], nums[i + 1]]);
    if (pts.length > 1 && Math.hypot(pts[0][0] - pts[pts.length - 1][0], pts[0][1] - pts[pts.length - 1][1]) < 0.02) pts.pop();
    return pts;
  }).filter((r) => r.length >= 3);
}
export function parseFeatures(xmlText) {
  const text = String(xmlText || '');
  let parts = text.split(/<wfs:member>|<gml:featureMember>/).slice(1);
  if (!parts.length && /<gml:posList>/.test(text)) parts = [text];
  return parts.map((chunk) => {
    const polygons = chunk.split(/<gml:Polygon[\s>]/).slice(1);
    const rings = [];
    const source = polygons.length ? polygons : [chunk];
    for (const poly of source) {
      const exterior = poly.includes('<gml:exterior>') ? poly.split('<gml:exterior>')[1].split('</gml:exterior>')[0] : poly;
      ringFromXml(exterior).forEach((ring) => rings.push({ ring, hole: false }));
      poly.split('<gml:interior>').slice(1).forEach((hole) => {
        ringFromXml(hole.split('</gml:interior>')[0]).forEach((ring) => rings.push({ ring, hole: true }));
      });
    }
    return {
      oid: tag(chunk, 'oid'),
      funktion: tag(chunk, 'funktion'),
      lage: tag(chunk, 'lagebeztxt'),
      ags: tag(chunk, 'gmdschl') || tag(chunk, 'ags'),
      name: tag(chunk, 'name'),
      art: tag(chunk, 'art'),
      rings,
    };
  }).filter((f) => f.oid || f.name || f.rings.length);
}

function filterXml(typeName, inner) {
  return `<?xml version="1.0" encoding="UTF-8"?>
<wfs:GetFeature service="WFS" version="2.0.0" count="40"
  xmlns:wfs="http://www.opengis.net/wfs/2.0"
  xmlns:fes="http://www.opengis.net/fes/2.0"
  xmlns:ave="http://repository.gdi-de.org/schemas/adv/produkt/alkis-vereinfacht/2.0">
  <wfs:Query typeNames="${typeName}">
    <fes:Filter>${inner}</fes:Filter>
  </wfs:Query>
</wfs:GetFeature>`;
}
async function wfsPost(body, fetchImpl) {
  let res;
  try {
    res = await fetchImpl(KATASTER_WFS, { method: 'POST', headers: { 'Content-Type': 'text/plain' }, body });
  } catch (e) { throw new Error('dienst'); }
  if (!res.ok) throw new Error('dienst');
  return parseFeatures(await res.text());
}
export async function sucheGemeinden(ort, fetchImpl = fetch) {
  const name = String(ort || '').trim();
  if (name.length < 2) return [];
  const rows = await wfsPost(filterXml('ave:VerwaltungsEinheit', `<fes:PropertyIsLike wildCard="*" singleChar="?" escapeChar="!"><fes:ValueReference>ave:name</fes:ValueReference><fes:Literal>*${xml(name)}*</fes:Literal></fes:PropertyIsLike>`), fetchImpl);
  const key = normText(name);
  return rows.filter((r) => r.art === 'Gemeinde' && (normText(r.name) === key || normText(r.name).startsWith(key)));
}
export async function sucheGebaeude(ags, street, fetchImpl = fetch) {
  const streetXml = xml(String(street || '').trim());
  return wfsPost(filterXml('ave:GebaeudeBauwerk', `<fes:And><fes:PropertyIsEqualTo><fes:ValueReference>ave:gmdschl</fes:ValueReference><fes:Literal>${xml(ags)}</fes:Literal></fes:PropertyIsEqualTo><fes:PropertyIsLike wildCard="*" singleChar="?" escapeChar="!"><fes:ValueReference>ave:lagebeztxt</fes:ValueReference><fes:Literal>*${streetXml}*</fes:Literal></fes:PropertyIsLike></fes:And>`), fetchImpl);
}
export function bboxOf(rings) {
  let minE = Infinity, minN = Infinity, maxE = -Infinity, maxN = -Infinity;
  for (const ring of rings) for (const [e, n] of ring) {
    if (e < minE) minE = e; if (e > maxE) maxE = e; if (n < minN) minN = n; if (n > maxN) maxN = n;
  }
  return { minE, minN, maxE, maxN, w: maxE - minE, h: maxN - minN };
}
function kastenUrl(base, typeName, box, crs) {
  return `${base}?SERVICE=WFS&VERSION=2.0.0&REQUEST=GetFeature&TYPENAMES=${typeName}&COUNT=25&SRSNAME=EPSG:${crs}&BBOX=${box.minE},${box.minN},${box.maxE},${box.maxN},EPSG:${crs}`;
}
async function wfsKasten(base, typeName, box, crs, fetchImpl) {
  let res;
  try { res = await fetchImpl(kastenUrl(base, typeName, box, crs)); }
  catch (e) { throw new Error('dienst'); }
  if (!res.ok) throw new Error('dienst');
  return parseFeatures(await res.text());
}
export async function leseUmfeld(box, fetchImpl = fetch, land = null) {
  if (land?.wfs) {
    const load = async (typeName) => {
      try { return await wfsKasten(land.wfs, typeName, box, land.crs, fetchImpl); }
      catch (e) { return []; }
    };
    const flurName = land.flur ? (land.flurstueck || 'ave:Flurstueck') : '';
    const [gebaeude, flurstuecke] = await Promise.all([
      load(land.gebaeude),
      flurName ? load(flurName) : Promise.resolve([]),
    ]);
    return { gebaeude, flurstuecke };
  }
  const params = (typeName) => {
    const q = new URLSearchParams({
      SERVICE: 'WFS', VERSION: '2.0.0', REQUEST: 'GetFeature', TYPENAMES: typeName, COUNT: '25',
      SRSNAME: 'urn:ogc:def:crs:EPSG::25832',
      BBOX: `${box.minE},${box.minN},${box.maxE},${box.maxN},urn:ogc:def:crs:EPSG::25832`,
    });
    return `${KATASTER_WFS}?${q}`;
  };
  const load = async (typeName) => {
    try {
      const res = await fetchImpl(params(typeName));
      if (!res.ok) return [];
      return parseFeatures(await res.text());
    } catch (e) { return []; }
  };
  const [gebaeude, flurstuecke] = await Promise.all([load('ave:GebaeudeBauwerk'), load('ave:Flurstueck')]);
  return { gebaeude, flurstuecke };
}

function clipSeg(a, b, box) {
  let t0 = 0, t1 = 1;
  const dx = b[0] - a[0], dy = b[1] - a[1];
  const inside = (p, q, r) => {
    if (Math.abs(p) < 1e-12) return q >= 0;
    const t = q / p;
    if (p < 0) { if (t > t1) return false; if (t > t0) t0 = t; }
    else { if (t < t0) return false; if (t < t1) t1 = t; }
    return true;
  };
  if (!inside(-dx, a[0] - box.minE, 0)) return null;
  if (!inside(dx, box.maxE - a[0], 0)) return null;
  if (!inside(-dy, a[1] - box.minN, 0)) return null;
  if (!inside(dy, box.maxN - a[1], 0)) return null;
  return [[a[0] + t0 * dx, a[1] + t0 * dy], [a[0] + t1 * dx, a[1] + t1 * dy]];
}
export function kanten(ring) {
  const out = [];
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i], b = ring[(i + 1) % ring.length];
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (len >= 0.2) out.push({ a, b, len });
  }
  return out;
}
export function rahmen(main, extras) {
  const base = bboxOf([main]);
  const reach = 18;
  const near = [main];
  for (const ring of extras) {
    const keep = ring.filter((p) => p[0] >= base.minE - reach && p[0] <= base.maxE + reach && p[1] >= base.minN - reach && p[1] <= base.maxN + reach);
    if (keep.length) near.push(keep);
  }
  const box = bboxOf(near);
  const pad = Math.max(8, 0.14 * Math.max(box.w, box.h));
  const span = Math.max(box.w, box.h) + pad * 2;
  const cx = (box.minE + box.maxE) / 2, cy = (box.minN + box.maxN) / 2;
  const originE = cx - span / 2, originN = cy + span / 2;
  const inner = 0.74, ox = 0.13, oy = 0.08;
  return {
    span, inner,
    metersPerNorm: span / inner,
    clip: { minE: originE, minN: cy - span / 2, maxE: originE + span, maxN: originN },
    toNorm([e, n]) { return [ox + ((e - originE) / span) * inner, oy + ((originN - n) / span) * inner]; },
  };
}
export function katasterPlan({ flur = false, nachbarn = false, luftbild = false, measured = false } = {}) {
  const teile = [];
  if (flur) teile.push('Flurstück');
  if (nachbarn) teile.push('Nachbargebäude');
  if (luftbild) teile.push('Luftbild');
  if (!teile.length) {
    return { doppelt: false, label: measured ? 'mit Näherungsmaßen' : 'blanko', meldung: 'Skizze angelegt.' };
  }
  const label = teile.length > 1 ? 'Komplett' : `mit ${teile[0]}`;
  return { doppelt: true, label, meldung: `2 Skizzen erstellt (${label} + Blanko)` };
}

export function katasterSkizzen({ adresse = '', main, holes = [], extras = [], flur = false, nachbarn = false, luftbild = false, measured = false, attribution = '' } = {}) {
  const plan = katasterPlan({ flur, nachbarn, luftbild, measured });
  const bau = (mitExtras) => {
    const doc = grundrissDokument({ main, holes, extras: mitExtras ? extras : [], measured, adresse, attribution });
    if (measured) doc.katasterNaeherung = true;
    return doc;
  };
  if (!plan.doppelt) {
    const title = measured ? `${adresse} mit Näherungsmaßen` : `${adresse} blanko`;
    return { ...plan, sketches: [{ rolle: 'haupt', title, doc: bau(false), hintergrund: false }] };
  }
  return {
    ...plan,
    sketches: [
      { rolle: 'haupt', title: `${adresse} · ${plan.label}`, doc: bau(true), hintergrund: !!luftbild },
      { rolle: 'blanko', title: `${adresse} · Blanko`, doc: bau(false), hintergrund: false },
    ],
  };
}

export function grundrissDokument({ main, holes = [], extras = [], measured = false, adresse = '', attribution = '' }) {
  const view = rahmen(main, extras.map((e) => e.ring));
  let doc = emptyDoc();
  const addRing = (ring, { color, dash, measuredRing }) => {
    for (const edge of kanten(ring)) {
      const a = view.toNorm(edge.a), b = view.toNorm(edge.b);
      doc = addLine(doc, { x: a[0], y: a[1] }, { x: b[0], y: b[1] }, { plain: true, quiet: true, color, dash });
      if (!measuredRing) continue;
      doc = setMeasure(doc, doc.edges[doc.edges.length - 1].id, edge.len, 'm');
    }
  };
  addRing(main, { color: '#111111', dash: false, measuredRing: measured });
  for (const hole of holes) addRing(hole, { color: '#111111', dash: false, measuredRing: measured });
  for (const extra of extras) {
    for (const edge of kanten(extra.ring)) {
      const clipped = clipSeg(edge.a, edge.b, view.clip);
      if (!clipped) continue;
      if (Math.hypot(clipped[1][0] - clipped[0][0], clipped[1][1] - clipped[0][1]) < 0.4) continue;
      const a = view.toNorm(clipped[0]), b = view.toNorm(clipped[1]);
      doc = addLine(doc, { x: a[0], y: a[1] }, { x: b[0], y: b[1] }, { plain: true, quiet: true, color: extra.color, dash: !!extra.dash });
    }
  }
  doc = addShape(doc, { kind: 'arrow', x: 0.86, y: 0.16, x2: 0.86, y2: 0.045, color: '#111111', text: '', north: true });
  doc = addText(doc, 0.9, 0.07, 'N');
  if (adresse) doc = addText(doc, 0.04, attribution ? 0.9 : 0.94, adresse);
  doc.scale = { metersPerNorm: view.metersPerNorm };
  doc.skipFaces = true;
  if (attribution) doc.attribution = attribution;
  return doc;
}

export function luftbildAusschnitt(ring) {
  const box = bboxOf([ring]);
  const pad = Math.max(12, 0.35 * Math.max(box.w, box.h));
  const minE = box.minE - pad, minN = box.minN - pad, maxE = box.maxE + pad, maxN = box.maxN + pad;
  const mw = maxE - minE, mh = maxN - minN;
  const long = Math.max(mw, mh);
  const ppm = Math.min(8, 1400 / long);
  return { minE, minN, maxE, maxN, width: Math.max(2, Math.round(mw * ppm)), height: Math.max(2, Math.round(mh * ppm)) };
}
export function luftbildUmPunkt(e, n, span = 90) {
  const minE = e - span / 2, minN = n - span / 2, maxE = e + span / 2, maxN = n + span / 2;
  const ppm = Math.min(8, 1400 / span);
  const width = Math.max(2, Math.round(span * ppm));
  return { minE, minN, maxE, maxN, width, height: width };
}
export function luftbildUrl(box, land) {
  const q = new URLSearchParams({
    SERVICE: 'WMS', VERSION: '1.3.0', REQUEST: 'GetMap', LAYERS: land?.layer || 'nw_dop_rgb', STYLES: '',
    CRS: `EPSG:${land?.crs || '25832'}`, BBOX: [box.minE, box.minN, box.maxE, box.maxN].map((n) => n.toFixed(3)).join(','),
    WIDTH: String(box.width), HEIGHT: String(box.height), FORMAT: 'image/jpeg',
  });
  return `${land?.dop || DOP_WMS}?${q}`;
}
export function flugInfoUrl(box, land) {
  if (land && !land.info) return '';
  const layer = land?.info || 'nw_dop_utm_info';
  const cx = (box.minE + box.maxE) / 2, cy = (box.minN + box.maxN) / 2;
  const q = new URLSearchParams({
    SERVICE: 'WMS', VERSION: '1.3.0', REQUEST: 'GetFeatureInfo', LAYERS: layer,
    QUERY_LAYERS: layer, CRS: `EPSG:${land?.crs || '25832'}`,
    BBOX: [cx - 20, cy - 20, cx + 20, cy + 20].map((n) => n.toFixed(2)).join(','),
    WIDTH: '101', HEIGHT: '101', I: '50', J: '50', INFO_FORMAT: 'text/plain',
  });
  return `${land?.dop || DOP_WMS}?${q}`;
}
export function parseFlugdatum(text) {
  const m = String(text || '').match(/Bildflugdatum\s*=\s*'(\d{2})\.(\d{2})\.(\d{4})'/);
  if (!m) return null;
  return Date.UTC(+m[3], +m[2] - 1, +m[1], 10, 0, 0);
}
export function pixelAufBild(box, e, n) {
  return [
    ((e - box.minE) / (box.maxE - box.minE)) * box.width,
    ((box.maxN - n) / (box.maxN - box.minN)) * box.height,
  ];
}

// Nur Dienste, die ohne Anmeldung und ohne Schlüssel per CORS antworten.
// attribution bleibt leer, wo die Capabilities keine Namensnennung verlangen.
export const LAENDER = {
  NW: { code: 'NW', name: 'Nordrhein-Westfalen', crs: '25832', zone: 32, gebaeude: 'ave:GebaeudeBauwerk', flur: true, dop: DOP_WMS, layer: 'nw_dop_rgb', info: 'nw_dop_utm_info', attribution: '' },
  HH: { code: 'HH', name: 'Hamburg', wfs: 'https://geodienste.hamburg.de/WFS_HH_ALKIS_vereinfacht', crs: '25832', zone: 32, gebaeude: 'ave:GebaeudeBauwerk', flur: true, dop: 'https://geodienste.hamburg.de/wms_dop_zeitreihe_belaubt', layer: 'dop_zeitreihe_belaubt', attribution: 'Quelle: Freie und Hansestadt Hamburg, LGV · dl-de/by-2-0' },
  BE: { code: 'BE', name: 'Berlin', wfs: 'https://gdi.berlin.de/services/wfs/alkis_gebaeude', crs: '25832', zone: 32, gebaeude: 'alkis_gebaeude:gebaeude', flur: false, dop: 'https://gdi.berlin.de/services/wms/truedop_2024', layer: 'truedop_2024', attribution: '' },
  BB: { code: 'BB', name: 'Brandenburg', wfs: 'https://isk.geobasis-bb.de/ows/alkis_vereinf_wfs', crs: '25832', zone: 32, gebaeude: 'ave:GebaeudeBauwerk', flur: true, dop: 'https://isk.geobasis-bb.de/mapproxy/dop20c/service/wms', layer: 'bebb_dop20c', attribution: 'Quelle: LGB Brandenburg · dl-de/by-2-0' },
  HB: { code: 'HB', name: 'Bremen', wfs: 'https://geodienste.bremen.de/wfs_alkis_hausumringe', crs: '25832', zone: 32, gebaeude: 'app:hausumringe', flur: false, dop: '', layer: '', attribution: '' },
  BW: { code: 'BW', name: 'Baden-Württemberg', wfs: 'https://owsproxy.lgl-bw.de/owsproxy/wfs/WFS_LGL-BW_ALKIS', crs: '25832', zone: 32, gebaeude: 'nora:v_al_gebaeude', flur: false, dop: '', layer: '', attribution: 'Quelle: LGL Baden-Württemberg · dl-de/by-2-0' },
  BY: { code: 'BY', name: 'Bayern', wfs: '', crs: '25832', zone: 32, gebaeude: '', flur: false, dop: 'https://geoservices.bayern.de/od/wms/dop/v1/dop20', layer: 'by_dop20c', attribution: 'Quelle: Bayerische Vermessungsverwaltung · CC BY 4.0' },
  HE: { code: 'HE', name: 'Hessen', wfs: 'https://www.gds.hessen.de/wfs2/aaa-suite/cgi-bin/alkis/vereinf/wfs', crs: '25832', zone: 32, gebaeude: 'ave:GebaeudeBauwerk', flur: true, dop: 'https://www.gds-srv.hessen.de/cgi-bin/lika-services/ogc-free-images.ows', layer: 'he_dop_rgb', attribution: '' },
  MV: { code: 'MV', name: 'Mecklenburg-Vorpommern', wfs: 'https://www.geodaten-mv.de/dienste/alkis_wfs_sf', crs: '25833', zone: 33, gebaeude: 'adv:AX_Gebaeude', flur: false, dop: 'https://www.geodaten-mv.de/dienste/adv_dop', layer: 'mv_dop', attribution: '' },
  NI: { code: 'NI', name: 'Niedersachsen', wfs: 'https://opendata.lgln.niedersachsen.de/doorman/noauth/alkis_wfs_einfach', crs: '25832', zone: 32, gebaeude: 'ave:GebaeudeBauwerk', flur: true, dop: 'https://opendata.lgln.niedersachsen.de/doorman/noauth/dop_wms', layer: 'ni_dop20', attribution: '' },
  RP: { code: 'RP', name: 'Rheinland-Pfalz', wfs: '', crs: '25832', zone: 32, gebaeude: '', flur: false, dop: '', layer: '', attribution: '' },
  SL: { code: 'SL', name: 'Saarland', wfs: '', crs: '25832', zone: 32, gebaeude: '', flur: false, dop: '', layer: '', attribution: '' },
  SN: { code: 'SN', name: 'Sachsen', wfs: 'https://geodienste.sachsen.de/aaa/public_alkis/vereinf/wfs', crs: '25833', zone: 33, gebaeude: 'ave:GebaeudeBauwerk', flur: true, dop: 'https://geodienste.sachsen.de/wms_geosn_dop-rgb/guest', layer: 'sn_dop_020', attribution: 'Quelle: GeoSN · dl-de/by-2-0' },
  ST: { code: 'ST', name: 'Sachsen-Anhalt', wfs: '', crs: '25832', zone: 32, gebaeude: '', flur: false, dop: '', layer: '', attribution: '' },
  SH: { code: 'SH', name: 'Schleswig-Holstein', wfs: '', crs: '25832', zone: 32, gebaeude: '', flur: false, dop: 'https://service.gdi-sh.de/WMS_SH_DOP20col_OpenGBD', layer: 'sh_dop20_rgb', attribution: 'Quelle: LVermGeo SH · CC BY 4.0' },
  TH: { code: 'TH', name: 'Thüringen', wfs: 'https://www.geoproxy.geoportal-th.de/geoproxy/services/adv_alkis_wfs', crs: '25832', zone: 32, gebaeude: 'ave:GebaeudeBauwerk', flur: true, dop: 'https://www.geoproxy.geoportal-th.de/geoproxy/services/DOP', layer: 'th_dop', attribution: 'Quelle: GDI-Th · CC BY 4.0' },
};
const LAND_NAMEN = [
  ['Sachsen-Anhalt', 'ST'],
  ['Schleswig-Holstein', 'SH'],
  ['Mecklenburg-Vorpommern', 'MV'],
  ['Nordrhein-Westfalen', 'NW'],
  ['Rheinland-Pfalz', 'RP'],
  ['Baden-Württemberg', 'BW'],
  ['Niedersachsen', 'NI'],
  ['Brandenburg', 'BB'],
  ['Thüringen', 'TH'],
  ['Sachsen', 'SN'],
  ['Saarland', 'SL'],
  ['Hamburg', 'HH'],
  ['Berlin', 'BE'],
  ['Bremen', 'HB'],
  ['Bayern', 'BY'],
  ['Hessen', 'HE'],
];
export function landAus(address) {
  if (!address) return null;
  const bits = [address.state, address.city, address.town, address.village, address.municipality, address.state_district].filter(Boolean).join(' | ');
  for (const [name, code] of LAND_NAMEN) if (bits.includes(name)) return LAENDER[code];
  return null;
}
export function hinweisKeinDienst(name) {
  return `Für ${name} sind leider keine freien Katasterdaten verfügbar.`;
}
export function hinweisNurLuft(name) {
  return `Für ${name} gibt es ein freies Luftbild, aber keinen freien Gebäudeumriss.`;
}
export function hinweisNurUmriss(name) {
  return `Für ${name} gibt es einen freien Gebäudeumriss. Ein freies Luftbild ist dort nicht verfügbar.`;
}
export async function geokodiere(text, fetchImpl = fetch) {
  const url = 'https://nominatim.openstreetmap.org/search?' + new URLSearchParams({
    q: text, format: 'json', addressdetails: '1', limit: '1', countrycodes: 'de',
  });
  let res;
  try { res = await fetchImpl(url, { headers: { Accept: 'application/json' } }); }
  catch (e) { throw new Error('offline'); }
  if (!res.ok) throw new Error('dienst');
  const rows = await res.json();
  return rows[0] || null;
}
export function utmAusWgs(lon, lat, zone) {
  const a = 6378137;
  const f = 1 / 298.257223563;
  const k0 = 0.9996;
  const e2 = f * (2 - f);
  const ep2 = e2 / (1 - e2);
  const lon0 = (zone * 6 - 183) * Math.PI / 180;
  const latr = lat * Math.PI / 180;
  const lonr = lon * Math.PI / 180;
  const sin = Math.sin(latr);
  const cos = Math.cos(latr);
  const tan = Math.tan(latr);
  const N = a / Math.sqrt(1 - e2 * sin * sin);
  const T = tan * tan;
  const C = ep2 * cos * cos;
  const A = (lonr - lon0) * cos;
  const e4 = e2 * e2;
  const e6 = e4 * e2;
  const M = a * ((1 - e2 / 4 - 3 * e4 / 64 - 5 * e6 / 256) * latr
    - (3 * e2 / 8 + 3 * e4 / 32 + 45 * e6 / 1024) * Math.sin(2 * latr)
    + (15 * e4 / 256 + 45 * e6 / 1024) * Math.sin(4 * latr)
    - (35 * e6 / 3072) * Math.sin(6 * latr));
  const east = k0 * N * (A + (1 - T + C) * A ** 3 / 6 + (5 - 18 * T + T * T + 72 * C - 58 * ep2) * A ** 5 / 120) + 500000;
  const north = k0 * (M + N * tan * (A * A / 2 + (5 - T + 9 * C + 4 * C * C) * A ** 4 / 24 + (61 - 58 * T + T * T + 600 * C - 330 * ep2) * A ** 6 / 720));
  return { e: east, n: north };
}
export function punktInRing(ring, e, n) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const xi = ring[i][0], yi = ring[i][1], xj = ring[j][0], yj = ring[j][1];
    if ((yi > n) !== (yj > n) && e < ((xj - xi) * (n - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}
function ringFlaeche(ring) {
  let a = 0;
  for (let i = 0; i < ring.length; i++) {
    const p = ring[i], q = ring[(i + 1) % ring.length];
    a += p[0] * q[1] - q[0] * p[1];
  }
  return Math.abs(a) / 2;
}
function schwerpunkt(ring) {
  let e = 0, n = 0;
  for (const p of ring) { e += p[0]; n += p[1]; }
  return [e / ring.length, n / ring.length];
}
function gebaeudeTrifft(feature, e, n) {
  const aussen = feature.rings.filter((r) => !r.hole);
  const loecher = feature.rings.filter((r) => r.hole);
  if (!aussen.some((r) => punktInRing(r.ring, e, n))) return false;
  if (loecher.some((r) => punktInRing(r.ring, e, n))) return false;
  return true;
}
export async function gebaeudeUmPunkt(land, e, n, fetchImpl = fetch) {
  const pad = 40;
  const box = { minE: e - pad, minN: n - pad, maxE: e + pad, maxN: n + pad };
  const rows = await wfsKasten(land.wfs, land.gebaeude, box, land.crs, fetchImpl);
  const solid = rows.filter((g) => g.rings.some((r) => !r.hole && r.ring.length >= 3));
  const innen = solid.filter((g) => gebaeudeTrifft(g, e, n));
  innen.sort((a, b) => ringFlaeche(a.rings.find((r) => !r.hole).ring) - ringFlaeche(b.rings.find((r) => !r.hole).ring));
  let treffer = innen.slice(0, 8);
  if (!treffer.length) {
    let best = null;
    let dist = 30;
    for (const g of solid) {
      const c = schwerpunkt(g.rings.find((r) => !r.hole).ring);
      const d = Math.hypot(c[0] - e, c[1] - n);
      if (d < dist) { dist = d; best = g; }
    }
    if (best) treffer = [best];
  }
  return { treffer, umfeld: solid };
}
