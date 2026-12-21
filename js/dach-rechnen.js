// Eine gemeinsame Dachrechnung für Live-Anzeige, Skizze, 3D und PDF.
const r2 = (n) => Math.round(n * 100) / 100;

export function sparrenAusLauf(lauf, neigung, ueberstand = 0) {
  const c = Math.cos((neigung * Math.PI) / 180);
  if (!(c > 0.05) || !(lauf > 0)) return null;
  return r2((lauf + (ueberstand || 0)) / c);
}

export function flaecheAusSparren(trauflaenge, sparren) {
  if (!(trauflaenge > 0) || !(sparren > 0)) return null;
  return r2(trauflaenge * sparren);
}

export function sattelSeite(trauflaenge, sparren) {
  return flaecheAusSparren(trauflaenge, sparren);
}

export function sattelGesamt(trauflaenge, sparren) {
  const seite = sattelSeite(trauflaenge, sparren);
  return seite == null ? null : r2(seite * 2);
}
