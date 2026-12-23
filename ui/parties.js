// Page « Parties » : les parties dont les replays sont encore sur le PC, à revoir en 3D.

/** « Match-2026-12-16_00-37-20-14364 » → date en ms (nom donné par le jeu, heure du PC), sinon null */
export function dateDossier(nom) {
  const m = /^Match-(\d{4})-(\d\d)-(\d\d)_(\d\d)-(\d\d)-(\d\d)/.exec(nom);
  return m ? new Date(m[1], m[2] - 1, m[3], m[4], m[5], m[6]).getTime() : null;
}

export const issue = (r) => (!r ? '' : r.nous > r.eux ? 'gagnee' : r.nous < r.eux ? 'perdue' : '');

/** Dossiers de replays + historique de l'app → parties à revoir, la plus récente d'abord. Un dossier inconnu de l'historique reste visible. */
export function aRevoir(dossiers, parties) {
  const connues = new Map(parties.map((p) => [p.partie, p]));
  return [...new Set(dossiers)]
    .map((partie) => connues.get(partie) || { partie, date_ms: dateDossier(partie) || 0, map: null, resultat: null })
    .sort((a, b) => b.date_ms - a.date_ms);
}

/** Historique de l'app et replays encore sur le PC : les parties jouées sans le suivi en font partie */
export function fusionner(dossiers, parties) {
  const connues = new Set(parties.map((p) => p.partie));
  return [...parties, ...aRevoir(dossiers.filter((d) => !connues.has(d) && dateDossier(d)), [])].sort((a, b) => b.date_ms - a.date_ms);
}

/** Partie inconnue du tracker, complétée par ce que dit son replay (r6_partie_lue) */
export function completer(p, lu) {
  if (!lu) return p;
  const score = lu.nous != null && lu.eux != null && lu.nous + lu.eux > 0;
  return { ...p, map: p.map || lu.map, mode: p.mode || lu.mode, resultat: p.resultat || (score ? { nous: lu.nous, eux: lu.eux, manches: lu.manches, operateurs: [lu.operateur], partiel: true } : null), operateur: lu.operateur };
}

export const filtrer = (liste, { map = '', issue: i = '' } = {}) => liste.filter((p) => (!map || p.map === map) && (!i || issue(p.resultat) === i));
