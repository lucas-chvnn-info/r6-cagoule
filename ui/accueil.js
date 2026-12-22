// Accueil : calculs à partir de tes parties de Rainbow Six (r6_session). Rien n'est affiché ici.

/** Victoires, défaites et KD ; les parties relues après coup (score seul) ne comptent pas dans le KD */
export function bilan(parties) {
  const r = parties.map((p) => p.resultat).filter(Boolean), entiers = r.filter((x) => !x.partiel);
  const somme = (k) => entiers.reduce((t, x) => t + (x[k] || 0), 0), kills = somme('kills'), morts = somme('morts');
  return {
    parties: r.length, gagnees: r.filter((x) => x.nous > x.eux).length, perdues: r.filter((x) => x.nous < x.eux).length,
    kills, morts, kd: entiers.length ? kills / Math.max(1, morts) : null,
  };
}

/** Dernière session, la plus récente partie d'abord : moins de 3 h entre deux débuts de partie */
export function derniereSession(parties, ecartMs = 3 * 3600e3) {
  const l = parties.filter((p) => p.resultat).sort((a, b) => b.date_ms - a.date_ms);
  const fin = l.findIndex((p, i) => i && l[i - 1].date_ms - p.date_ms > ecartMs);
  return fin < 0 ? l : l.slice(0, fin);
}

/** Lundi 0 h de la semaine de `maintenant`, moins `recul` semaines */
export function lundi(recul = 0, maintenant = new Date()) {
  const d = new Date(maintenant);
  d.setHours(0, 0, 0, 0);
  d.setDate(d.getDate() - ((d.getDay() + 6) % 7) - 7 * recul);
  return d;
}

/** Semaine du lundi au dimanche ; les jours suivent le calendrier (changements d'heure compris) */
export function semaine(parties, recul = 0, maintenant = new Date()) {
  const bornes = [...Array(8)].map((_, i) => { const d = lundi(recul, maintenant); d.setDate(d.getDate() + i); return d; });
  const jours = bornes.slice(0, 7).map((date, i) => {
    const l = parties.filter((p) => p.resultat && p.date_ms >= date.getTime() && p.date_ms < bornes[i + 1].getTime());
    return { date, futur: date > maintenant, aujourdhui: maintenant >= date && maintenant < bornes[i + 1], liste: l, ...bilan(l) };
  });
  return { debut: bornes[0], fin: bornes[7], jours, parties: jours.flatMap((j) => j.liste) };
}

/** Avancée dans la division (100 points chacune) : { part, reste } ; Champion (36) n'a plus rien au-dessus */
export function progresRang(id, points) {
  if (!id) return { part: 0, reste: null };
  if (id >= 36) return { part: 1, reste: null };
  const p = ((Number(points) || 0) % 100 + 100) % 100;
  return { part: p / 100, reste: 100 - p };
}
