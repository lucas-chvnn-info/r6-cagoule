// clips-jours.js : les clips rangés par jour

/** Type de multi-kill d'après le nom du clip (« 3K · Ace · … ») */
export const genreClip = (c) => c.nom.match(/^(2K|3K|4K|ACE)\b/)?.[1] || '';

/** Valeurs et leur nombre, les plus fréquentes d'abord : [['Rainbow Six Siege', 12], …] */
export function parFrequence(l) {
  const n = new Map();
  for (const x of l) n.set(x, (n.get(x) || 0) + 1);
  return [...n].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
}

/** « Aujourd'hui », « Hier », sinon « Lundi 22 décembre » (avec l'année si ce n'est pas celle-ci) */
export function nomJour(date, ici = new Date()) {
  const minuit = (d) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime(), ecart = Math.round((minuit(ici) - minuit(date)) / 86400000);
  if (ecart === 0) return "Aujourd'hui";
  if (ecart === 1) return 'Hier';
  const t = date.toLocaleDateString('fr-CH', { weekday: 'long', day: 'numeric', month: 'long', ...(date.getFullYear() === ici.getFullYear() ? {} : { year: 'numeric' }) });
  return t[0].toUpperCase() + t.slice(1);
}

/** Clips (déjà triés) groupés par jour : { nom, resume : « 3 clips · 1 ACE », clips } */
export function parJour(clips, ici = new Date()) {
  const jours = [];
  for (const c of clips) {
    const nom = nomJour(new Date(c.date * 1000), ici);
    if (jours.at(-1)?.nom !== nom) jours.push({ nom, clips: [] });
    jours.at(-1).clips.push(c);
  }
  return jours.map((j) => {
    const multi = ['ACE', '4K', '3K'].map((g) => [g, j.clips.filter((c) => genreClip(c) === g).length]).filter(([, n]) => n).map(([g, n]) => `${n} ${g}`);
    return { ...j, resume: [`${j.clips.length} clip${j.clips.length > 1 ? 's' : ''}`, ...multi].join(' · ') };
  });
}
