// Browser-Diktat für Notizen und Bildbeschreibungen. Es wird nichts versendet.
export function diktatMoeglich() {
  return typeof window !== 'undefined' && !!(window.SpeechRecognition || window.webkitSpeechRecognition);
}

export function diktatFehlertext(code) {
  if (code === 'not-allowed' || code === 'service-not-allowed') return 'Mikrofonzugriff wurde verweigert. Bitte in den Browser-Einstellungen erlauben.';
  if (code === 'no-speech') return 'Es wurde nichts gehört. Bitte erneut versuchen.';
  if (code === 'audio-capture') return 'Es wurde kein Mikrofon gefunden.';
  return 'Spracherkennung ist gerade nicht möglich.';
}

export function bindeDiktat(button, feld, melden) {
  if (!button || !feld) return () => {};
  let lauf = null;
  const stoppen = () => {
    if (!lauf) return;
    try { lauf.stop(); } catch { /* schon beendet */ }
    lauf = null;
    button.classList.remove('an');
    button.setAttribute('aria-pressed', 'false');
    button.textContent = 'Mikrofon';
  };
  button.setAttribute('aria-pressed', 'false');
  button.onclick = () => {
    if (lauf) { stoppen(); return; }
    const Erkennung = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!Erkennung) {
      melden?.('Spracherkennung wird von diesem Browser nicht unterstützt.');
      return;
    }
    const start = feld.value;
    const rec = new Erkennung();
    rec.lang = 'de-DE';
    rec.interimResults = true;
    rec.continuous = true;
    rec.onresult = (ev) => {
      let text = '';
      for (let i = 0; i < ev.results.length; i++) text += ev.results[i][0].transcript;
      feld.value = (start ? start.replace(/\s*$/, '') + ' ' : '') + text.trim();
      feld.dispatchEvent(new Event('input', { bubbles: true }));
    };
    rec.onerror = (ev) => {
      melden?.(diktatFehlertext(ev.error));
      stoppen();
    };
    rec.onend = () => {
      if (lauf === rec) stoppen();
    };
    try {
      rec.start();
      lauf = rec;
      button.classList.add('an');
      button.setAttribute('aria-pressed', 'true');
      button.textContent = 'Aufnahme läuft';
    } catch {
      melden?.('Spracherkennung konnte nicht gestartet werden.');
      stoppen();
    }
  };
  return stoppen;
}
