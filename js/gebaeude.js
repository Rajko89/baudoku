// Feste Checkliste je Projekt. Leere Felder bleiben leer und werden nicht als Notiz gespeichert.

export const GEBAEUDE_FELDER = [
  { key: 'traufhoehe', label: 'Traufhöhe', unit: 'm', decimal: true },
  { key: 'firsthoehe', label: 'Firsthöhe', unit: 'm', decimal: true },
  { key: 'sparrenlaenge', label: 'Sparrenlänge', unit: 'm', decimal: true },
  { key: 'dachneigung', label: 'Dachneigung', unit: '°', decimal: true },
  { key: 'dachueberstand', label: 'Dachüberstand', unit: 'm', decimal: true },
  { key: 'dachform', label: 'Dachform/Eindeckung', unit: '', decimal: false },
  { key: 'weitere', label: 'Weitere Angaben', unit: '', decimal: false, lang: true },
];

export function leeresGebaeude() {
  return Object.fromEntries(GEBAEUDE_FELDER.map((f) => [f.key, '']));
}

export function gebaeudeAus(project) {
  const gespeichert = project?.gebaeude && typeof project.gebaeude === 'object' ? project.gebaeude : {};
  const aus = leeresGebaeude();
  for (const f of GEBAEUDE_FELDER) {
    const wert = gespeichert[f.key];
    aus[f.key] = wert == null ? '' : String(wert);
  }
  return aus;
}

export function gebaeudeZeilen(project) {
  const werte = gebaeudeAus(project);
  return GEBAEUDE_FELDER.filter((f) => werte[f.key].trim()).map((f) => ({
    label: f.label,
    wert: werte[f.key].trim(),
    einheit: f.unit,
  }));
}
