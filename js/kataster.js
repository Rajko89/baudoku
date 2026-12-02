// Grundriss aus dem amtlichen Liegenschaftskataster NRW und Luftbild aus dem DOP.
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
  return String(xmlText || '').split(/<wfs:member>/).slice(1).map((chunk) => {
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
export async function leseUmfeld(box, fetchImpl = fetch) {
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
export function grundrissDokument({ main, holes = [], extras = [], measured = false, adresse = '' }) {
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
  if (adresse) doc = addText(doc, 0.04, 0.94, adresse);
  doc.scale = { metersPerNorm: view.metersPerNorm };
  doc.skipFaces = true;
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
export function luftbildUrl(box) {
  const q = new URLSearchParams({
    SERVICE: 'WMS', VERSION: '1.3.0', REQUEST: 'GetMap', LAYERS: 'nw_dop_rgb', STYLES: '',
    CRS: 'EPSG:25832', BBOX: [box.minE, box.minN, box.maxE, box.maxN].map((n) => n.toFixed(3)).join(','),
    WIDTH: String(box.width), HEIGHT: String(box.height), FORMAT: 'image/jpeg',
  });
  return `${DOP_WMS}?${q}`;
}
export function flugInfoUrl(box) {
  const cx = (box.minE + box.maxE) / 2, cy = (box.minN + box.maxN) / 2;
  const q = new URLSearchParams({
    SERVICE: 'WMS', VERSION: '1.3.0', REQUEST: 'GetFeatureInfo', LAYERS: 'nw_dop_utm_info',
    QUERY_LAYERS: 'nw_dop_utm_info', CRS: 'EPSG:25832',
    BBOX: [cx - 20, cy - 20, cx + 20, cy + 20].map((n) => n.toFixed(2)).join(','),
    WIDTH: '101', HEIGHT: '101', I: '50', J: '50', INFO_FORMAT: 'text/plain',
  });
  return `${DOP_WMS}?${q}`;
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
