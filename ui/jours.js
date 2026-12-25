// jours.js : les clips et les parties rangés par jour

/** Type de multi-kill d'après le nom du clip (« 3K · Ace · … ») */
/** Ce que dit la tuile d'un clip, d'après son résumé : « R4-C · 2 têtes · 28 m » */
export const detailsCourts = (r) => (r ? [r.ouverture ? '1er kill' : '', r.armes?.slice(0, 2).join(' + '), r.tetes ? `${r.tetes} tête${r.tetes > 1 ? 's' : ''}` : '', r.loin ? `${r.loin} m` : ''].filter(Boolean).join(' · ') : '');

/** Le clip contient-il ce qui est cherché : nom, jeu, arme, joueur tué, « clutch », « premier kill » */
export const texteClip = (c) => [c.nom, c.jeu, ...(c.court?.armes || []), c.court?.site?.replace('<br/>', ' '), c.court?.clutch ? 'clutch' : '', c.court?.ouverture ? '1er kill premier kill' : '', ...(c.marqueurs || []).map((m) => m.detail)].join(' ').toLowerCase();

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

function grouper(liste, quand, ici) {
  const jours = [];
  for (const x of liste) {
    const nom = nomJour(new Date(quand(x)), ici);
    if (jours.at(-1)?.nom !== nom) jours.push({ nom, l: [] });
    jours.at(-1).l.push(x);
  }
  return jours;
}

/** Parties (déjà triées) groupées par jour : { nom, parties, v, d, kd (null sans kill ni mort lus), points (null si aucun écart connu) } */
export function partiesParJour(parties, ecarts = new Map(), ici = new Date()) {
  return grouper(parties, (p) => p.date_ms, ici).map(({ nom, l }) => {
    const r = l.map((p) => p.resultat).filter(Boolean), lus = r.filter((x) => !x.partiel), somme = (c) => lus.reduce((t, x) => t + x[c], 0), e = l.map((p) => ecarts.get(p.partie)).filter((x) => x != null);
    return { nom, parties: l, v: r.filter((x) => x.nous > x.eux).length, d: r.filter((x) => x.nous < x.eux).length, kd: somme('kills') + somme('morts') ? somme('kills') / Math.max(1, somme('morts')) : null, points: e.length ? e.reduce((a, b) => a + b, 0) : null };
  });
}

/** Clips (déjà triés) groupés par jour : { nom, resume : « 3 clips · 1 ACE », clips } */
export function parJour(clips, ici = new Date()) {
  return grouper(clips, (c) => c.date * 1000, ici).map(({ nom, l: clips }) => {
    const j = { nom, clips }, multi = ['ACE', '4K', '3K'].map((g) => [g, j.clips.filter((c) => genreClip(c) === g).length]).filter(([, n]) => n).map(([g, n]) => `${n} ${g}`);
    return { ...j, resume: [`${j.clips.length} clip${j.clips.length > 1 ? 's' : ''}`, ...multi].join(' · ') };
  });
}
