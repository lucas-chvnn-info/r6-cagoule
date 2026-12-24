// Calculs du tableau en jeu (Ctrl+X). Rien d'affiché ici.
import { grouper, manchesJouees, ratio } from './tracker.js';

export const MODES = { flex: 'Classée flex', solo_duo: 'Classée solo/duo', classee: 'Classée', rapide: 'Partie rapide', normale: 'Non classée', perso: 'Partie perso' };

/** Rang à montrer selon le mode : celui du solo/duo dans une partie solo/duo. `connus` : la source donne ce classement ;
 *  un joueur qui ne l'a pas n'y est donc pas classé. Sinon, celui de la flex. `flex` garde le rang de la flex pour la fiche. */
export function rangPour(s, mode, connus = false) {
  if (!s || mode !== 'solo_duo') return s;
  if (s.solo_duo) return { ...s, place: 0, ...s.solo_duo, flex: { rang: s.rang, points: s.points } };
  return connus ? { ...s, rang: 0, points: 0, place: 0, pic_saison: 0, flex: { rang: s.rang, points: s.points } } : s;
}

/** Partie classée finie : 4 manches gagnées, ou 5 après 3 – 3 */
const finie = (b) => Math.max(b.nous, b.eux) >= (b.manche > 6 ? 5 : 4);

/** Modes joués en 4 manches gagnantes, trois par camp : hors d'eux (partie rapide, perso, évènement), la suite n'est pas prévisible */
const REGLES = new Set(['flex', 'solo_duo', 'classee', 'normale']);

/** Résultat d'une partie finie : true gagnée, false perdue, null si elle continue ou si le mode a d'autres règles */
export const resultat = (b) => (b && REGLES.has(b.mode) && finie(b) ? b.nous > b.eux : null);

/** Manche suivante : { manche, attaque } ; attaque null si on ne peut pas le savoir (première prolongation). null si la partie est finie.
 *  Trois manches par camp, puis on change à chaque prolongation. */
export function prochaine(manches) {
  const b = manches.at(-1);
  if (!b || !REGLES.has(b.mode) || finie(b)) return null;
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

/** Parmi leurs opérateurs, celui contre qui tu perds le plus de duels d'habitude (4 duels, 2 morts de plus que de kills au moins), sinon null */
export function beteNoire(prises, duels) {
  const l = duels.filter((d) => d.n >= 4 && d.morts - d.kills >= 2 && prises.some((o) => o.nom === d.nom));
  return l.sort((a, b) => a.taux - b.taux || b.n - a.n)[0] || null;
}

/** L'adversaire qui vous fait le plus mal : nettement devant (2 kills de plus que le suivant), sinon personne */
export function menace(ennemis, cumul) {
  const l = ennemis.map((j) => ({ pseudo: j.pseudo, kills: cumul[j.pseudo]?.k || 0 })).sort((a, b) => b.kills - a.kills);
  return l[0]?.kills >= 3 && l[0].kills >= (l[1]?.kills || 0) + 2 ? l[0] : null;
}

const kdSaison = (s) => (s && s.kills + s.morts >= 100 ? ratio(s.kills, s.morts) : null);
/** Avant la première manche : l'adversaire au KD de saison nettement au-dessus (1,3 au moins, 0,15 de plus que le suivant), sinon personne */
export function favori(ennemis, ubisoft) {
  const l = ennemis.map((j) => ({ pseudo: j.pseudo, kd: kdSaison(ubisoft[j.pseudo]) })).filter((x) => x.kd != null).sort((a, b) => b.kd - a.kd);
  return l[0]?.kd >= 1.3 && l[0].kd >= (l[1]?.kd || 0) + 0.15 ? l[0] : null;
}

/** Petit niveau et gros KD : peut-être le deuxième compte d'un bon joueur. Un indice, pas une preuve. */
export const petitCompte = (s) => !!s?.niveau && s.niveau < 100 && kdSaison(s) >= 1.4;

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

/** « Tué par X · 12 m · dans ton dos · sans riposte », ou null si tu as survécu. Le tueur vient du dernier coup reçu. */
export function phraseMort(b) {
  const x = b.ma_mort;
  if (!x) return null;
  const fatal = coupFatal(b, b.moi), tueur = fatal?.tireur || null, d = [];
  if (fatal?.par) return { tueur, detail: fatal.par };
  if (x.arme) d.push(x.arme);
  if (x.distance != null) d.push(`${x.distance} m`);
  if (x.angle != null) d.push(x.angle > 110 ? 'dans ton dos' : x.angle >= 45 ? 'sur ton côté' : 'face à toi'); // comme `coteMort` de moments.js
  if (x.recharge) d.push('tu rechargeais');
  else if (x.balles === 0) d.push('sans riposte');
  return { tueur, detail: d.join(' · ') };
}

/** Coup qui a tué ce joueur dans la manche : celui du fil des kills, sinon le dernier (être mis à terre puis achevé fait deux coups à 0) */
export function coupFatal(m, victime) {
  const l = (m.coups || []).filter((c) => c.final && c.victime === victime);
  return l.find((c) => c.certitude === 'feed') || l.at(-1);
}

/** Toi contre un adversaire dans cette partie, d'après les coups lus : { kills, morts, donnes, recus } */
export function duel(manches, pseudo) {
  const r = { kills: 0, morts: 0, donnes: 0, recus: 0 };
  for (const m of manches) {
    for (const c of m.coups || []) {
      if (c.tireur === m.moi && c.victime === pseudo) r.donnes += c.degats;
      else if (c.tireur === pseudo && c.victime === m.moi) r.recus += c.degats;
    }
    if (coupFatal(m, pseudo)?.tireur === m.moi) r.kills++;
    if (coupFatal(m, m.moi)?.tireur === pseudo) r.morts++;
  }
  return r;
}

/** Chaque manche d'un joueur : [{ manche, operateur, kills, mort, degats, gagnee }] ; `gagnee` de son point de vue */
export function sesManches(manches, pseudo) {
  return manches.flatMap((m) => {
    const j = m.joueurs.find((x) => x.pseudo === pseudo), moi = m.joueurs.find((x) => x.pseudo === m.moi);
    if (!j) return [];
    return [{ manche: m.manche, operateur: j.operateur, ...(j.arme && { arme: j.arme }), kills: j.kills, mort: j.mort, degats: j.inflige, gagnee: m.gagnee == null || !moi ? null : j.equipe === moi.equipe ? m.gagnee : !m.gagnee }];
  });
}

/** Ce qu'il joue dans cette partie : opérateur et arme, le plus pris d'abord : [{ operateur, arme, fois, kills, degats }] */
export function sesArmes(manches, pseudo) {
  const o = new Map();
  for (const m of sesManches(manches, pseudo)) {
    if (!m.operateur && !m.arme) continue;
    const cle = `${m.operateur}|${m.arme || ''}`, x = o.get(cle) || { operateur: m.operateur, arme: m.arme || null, fois: 0, kills: 0, degats: 0 };
    x.fois++; x.kills += m.kills; x.degats += m.degats;
    o.set(cle, x);
  }
  return [...o.values()].sort((a, b) => b.fois - a.fois || b.kills - a.kills || b.degats - a.degats);
}

/** Empreinte d'une réponse du moteur : la même si seul l'ordre des clés change (il varie d'un appel à l'autre) */
export const empreinte = (x) => JSON.stringify(x, (_, v) => (v && typeof v === 'object' && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => (a < b ? -1 : 1))) : v));
