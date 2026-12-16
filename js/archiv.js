export function istArchiv(p) {
  return p?.archiv === true;
}

export function sichtbareProjekte(projects, { archiv = false, suche = '' } = {}) {
  const q = String(suche || '').trim().toLowerCase();
  return (projects || []).filter((p) => istArchiv(p) === archiv && (!q || [p.name, p.kunde, p.adresse, p.bvnr, p.notiz].join(' ').toLowerCase().includes(q)));
}
