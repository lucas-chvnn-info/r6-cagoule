// Calculs du tableau en jeu (Ctrl+X). Rien d'affiché ici.
import { grouper, manchesJouees, ratio } from './tracker.js';

export const MODES = { flex: 'Classée flex', solo_duo: 'Classée solo/duo', classee: 'Classée', rapide: 'Partie rapide', normale: 'Non classée', perso: 'Partie perso' };

/** Rang à montrer selon le mode : celui du solo/duo dans une partie solo/duo. `connus` : la source donne ce classement ;
 *  un joueur qui ne l'a pas n'y est donc pas classé. Sinon, celui de la flex. `flex` garde le rang de la flex pour la fiche. */
export function rangPour(s, mode, connus = false) {
  if (!s || mode !== 'solo_duo') return s;
  if (s.solo_duo) return { ...s, ...s.solo_duo, flex: { rang: s.rang, points: s.points } };
  return connus ? { ...s, rang: 0, points: 0, pic_saison: 0, flex: { rang: s.rang, points: s.points } } : s;
}

/** Partie classée finie : 4 manches gagnées, ou 5 après 3 – 3 */
const finie = (b) => Math.max(b.nous, b.eux) >= (b.manche > 6 ? 5 : 4);

/** Manche suivante : { manche, attaque } ; attaque null si on ne peut pas le savoir (première prolongation). null si la partie est finie.
 *  Trois manches par camp, puis on change à chaque prolongation. */
export function prochaine(manches) {
  const b = manches.at(-1);
  if (!b || finie(b)) return null;
  const n = b.manche, meme = n < 3 || (n > 3 && n < 6);
  return { manche: n + 1, attaque: b.attaque == null || n === 6 ? null : meme ? b.attaque : !b.attaque };
}

/** Opérateurs que l'adversaire a joués quand tu attaquais (`attaque` vrai : leurs défenseurs) : [{ nom, fois }], les plus joués d'abord */
export function leursOperateurs(manches, attaque) {
  const o = new Map();
  for (const m of manches) {
    const moi = m.joueurs.find((j) => j.pseudo === m.moi);
    if (!moi || m.attaque !== attaque) continue;
    for (const j of m.joueurs) if (j.equipe !== moi.equipe && j.operateur) o.set(j.operateur, (o.get(j.operateur) || 0) + 1);
  }
  return [...o].map(([nom, fois]) => ({ nom, fois })).sort((a, b) => b.fois - a.fois || a.nom.localeCompare(b.nom));
}

/** L'adversaire qui vous fait le plus mal : nettement devant (2 kills de plus que le suivant), sinon personne */
export function menace(ennemis, cumul) {
  const l = ennemis.map((j) => ({ pseudo: j.pseudo, kills: cumul[j.pseudo]?.k || 0 })).sort((a, b) => b.kills - a.kills);
  return l[0]?.kills >= 3 && l[0].kills >= (l[1]?.kills || 0) + 2 ? l[0] : null;
}

/** Toi sur cette map, d'après ton historique (sans la partie en cours) : { gagnees, perdues }, null si jamais jouée */
export function toiSur(parties, map, enCours) {
  const l = parties.filter((p) => p.map === map && p.partie !== enCours && p.resultat && p.resultat.nous !== p.resultat.eux), gagnees = l.filter((p) => p.resultat.nous > p.resultat.eux).length;
  return l.length ? { gagnees, perdues: l.length - gagnees } : null;
}

/** Tes 3 meilleurs opérateurs dans un camp sur cette map : [{ nom, kd, manches }]. 3 manches au moins ; peu de manches pèsent moins. */
export function tesMeilleurs(parties, map, attaque) {
  const camp = manchesJouees(parties).filter((m) => m.attaque === attaque), t = camp.reduce((a, m) => ({ k: a.k + m.kills, d: a.d + (m.mort ? 1 : 0) }), { k: 0, d: 0 }), base = ratio(t.k, t.d);
  const note = (o) => (o.kills + 4 * base) / (o.morts + 4);
  return grouper(camp.filter((m) => m.map === map), (m) => m.op).filter((o) => o.manches >= 3).sort((a, b) => note(b) - note(a)).slice(0, 3).map((o) => ({ nom: o.nom, kd: ratio(o.kills, o.morts), manches: o.manches }));
}

/** Première mort de chaque manche : { nous, eux } = premiers kills de chaque équipe, { proie } = l'adversaire tombé en premier
 *  au moins 2 fois, et plus souvent que les autres : { pseudo, fois }, sinon null */
export function premiersKills(manches) {
  let nous = 0, eux = 0;
  const premiers = new Map();
  for (const m of manches) {
    const moi = m.joueurs.find((j) => j.pseudo === m.moi), mort = [...(m.feed || [])].sort((a, b) => a[0] - b[0])[0]?.[1], lui = m.joueurs.find((j) => j.pseudo === mort);
    if (!moi || !lui) continue;
    if (lui.equipe === moi.equipe) eux++;
    else { nous++; premiers.set(mort, (premiers.get(mort) || 0) + 1); }
  }
  const [un, deux] = [...premiers].sort((a, b) => b[1] - a[1]);
  return { nous, eux, proie: un && un[1] >= 2 && un[1] > (deux?.[1] || 0) ? { pseudo: un[0], fois: un[1] } : null };
}
