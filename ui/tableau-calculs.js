// Calculs du tableau en jeu (Ctrl+X). Rien d'affiché ici.
import { grouper, manchesJouees, ratio } from './tracker.js';
import { bilan, derniereSession } from './accueil.js';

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

/** Par où l'adversaire arrive quand tu défends : [{ nom, fois }], le lieu le plus choisi d'abord */
export function leursArrivees(manches) {
  const o = new Map();
  for (const m of manches) {
    const moi = m.joueurs.find((j) => j.pseudo === m.moi);
    if (!moi || m.attaque !== false) continue;
    for (const j of m.joueurs) if (j.equipe !== moi.equipe && j.arrivee) o.set(j.arrivee, (o.get(j.arrivee) || 0) + 1);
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

/** Parties classées communes à deux joueurs, d'après l'heure de fin de chacune : { ensemble, contre } */
export function communes(a, b) {
  const l = new Map(a?.matchs || []), r = { ensemble: 0, contre: 0 };
  for (const [t, issue] of b?.matchs || []) if (l.has(t)) r[l.get(t) === issue ? 'ensemble' : 'contre']++;
  return r;
}

/** Une couleur par groupe ; le tien a toujours la première */
export const COULEURS = ['#ff5caa', '#2dd4bf', '#ffb020', '#a78bfa', '#a3e635'];

/** Qui joue ensemble : { pseudo: { id, couleur, avec: [{ pseudo, n }] } }. Ton groupe est écrit dans le replay ; pour les autres, il faut
 *  2 parties dans la même équipe, vues par toi ou dans leurs historiques, et rarement l'un contre l'autre.
 *  Les liens les plus forts d'abord : un lien 4 fois plus faible que les leurs ne réunit pas deux duos, et en solo/duo un groupe s'arrête à 2. */
export function groupesDe(b, rencontres, stats = {}) {
  const parent = new Map(b.joueurs.map((j) => [j.pseudo, j.pseudo])), racine = (x) => (parent.get(x) === x ? x : racine(parent.get(x))), paires = [];
  const mien = (j) => j.lien === 3 || j.lien === 5 || j.pseudo === b.moi;
  b.joueurs.forEach((j, i) => {
    for (const k of b.joueurs.slice(i + 1)) {
      if (k.equipe !== j.equipe) continue;
      const c = communes(stats[j.pseudo], stats[k.pseudo]), n = Math.max(rencontres[j.pseudo]?.ensemble?.[k.pseudo] ?? 0, c.ensemble), squad = mien(j) && mien(k) && (j.lien === 3 || k.lien === 3);
      // Un coéquipier que le replay dit hors de ton groupe
      if (!squad && ((mien(j) && k.lien === 2) || (mien(k) && j.lien === 2))) continue;
      if (!squad && (n < 2 || c.contre * 3 > n)) continue;
      paires.push([j.pseudo, k.pseudo, n, squad]);
    }
  });
  const fort = (x) => Math.max(0, ...paires.filter((p) => p.includes(x)).map((p) => p[2])), taille = (x) => b.joueurs.filter((j) => racine(j.pseudo) === racine(x)).length;
  for (const [x, y, n, squad] of [...paires].sort((p, q) => q[3] - p[3] || q[2] - p[2])) {
    if (!squad && (n * 4 < Math.min(fort(x), fort(y)) || (b.mode === 'solo_duo' && taille(x) + taille(y) > 2))) continue;
    if (racine(x) !== racine(y)) parent.set(racine(x), racine(y));
  }
  const membres = new Map(), out = {};
  for (const j of [...b.joueurs].sort((x, y) => mien(y) - mien(x))) membres.set(racine(j.pseudo), [...(membres.get(racine(j.pseudo)) || []), j.pseudo]);
  [...membres.values()].filter((m) => m.length > 1).forEach((m, id) => {
    for (const x of m) out[x] = { id, couleur: COULEURS[id % COULEURS.length], avec: m.filter((y) => y !== x).map((y) => ({ pseudo: y, n: paires.find((p) => p.includes(x) && p.includes(y))?.[2] || 0 })).sort((p, q) => q.n - p.n) };
  });
  return out;
}

/** Sa forme en classé, si sa dernière partie date de moins de 3 jours : { texte, detail, bien } ou null.
 *  4 de suite, sinon 7 victoires ou 7 défaites sur 10. */
export function forme(s, maintenant = Date.now()) {
  const l = s?.matchs || [];
  if (l.length < 4 || maintenant - l[0][0] > 3 * 864e5) return null;
  const change = l.findIndex((m) => m[1] !== l[0][1]), suite = change < 0 ? l.length : change, bien = l[0][1] > 0, dix = l.slice(0, 10), v = dix.filter((m) => m[1] > 0).length;
  if (suite >= 4) return { texte: `${bien ? 'En feu' : 'En chute'} ×${suite}`, detail: `${suite} ${bien ? 'victoires' : 'défaites'} de suite en classé`, bien };
  if (dix.length < 10 || (v < 7 && v > 3)) return null;
  return { texte: v >= 7 ? 'En forme' : 'En chute', detail: `${v} victoires sur ses 10 dernières classées`, bien: v >= 7 };
}

/** Toi sur cette map, d'après ton historique (sans la partie en cours) : { gagnees, perdues }, null si jamais jouée */
export function toiSur(parties, map, enCours) {
  const l = parties.filter((p) => p.map === map && p.partie !== enCours && p.resultat && p.resultat.nous !== p.resultat.eux), gagnees = l.filter((p) => p.resultat.nous > p.resultat.eux).length;
  return l.length ? { gagnees, perdues: l.length - gagnees } : null;
}

/** Tes 3 meilleurs opérateurs dans un camp sur cette map : [{ nom, kd, manches }]. 3 manches au moins, et 1 de KD ou ta moyenne
 *  dans ce camp ; peu de manches pèsent moins. */
export function tesMeilleurs(parties, map, attaque) {
  const camp = manchesJouees(parties).filter((m) => m.attaque === attaque), t = camp.reduce((a, m) => ({ k: a.k + m.kills, d: a.d + (m.mort ? 1 : 0) }), { k: 0, d: 0 }), base = ratio(t.k, t.d);
  const note = (o) => (o.kills + 4 * base) / (o.morts + 4);
  return grouper(camp.filter((m) => m.map === map), (m) => m.op).filter((o) => o.manches >= 3 && ratio(o.kills, o.morts) >= Math.min(1, base)).sort((a, b) => note(b) - note(a)).slice(0, 3).map((o) => ({ nom: o.nom, kd: ratio(o.kills, o.morts), manches: o.manches }));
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

/** Chaque manche d'un joueur : [{ manche, operateur, kills, mort, degats, gagnee }] ; `gagnee` de son point de vue.
 *  Kills d'après le compteur du jeu quand deux manches de suite l'ont (il crédite celui qui met à terre, le fil des kills parfois celui qui achève). */
export function sesManches(manches, pseudo) {
  let avant = { manche: 0, kills: 0 };
  return manches.flatMap((m) => {
    const j = m.joueurs.find((x) => x.pseudo === pseudo), moi = m.joueurs.find((x) => x.pseudo === m.moi);
    if (!j) return [];
    const total = j.partie?.kills, ecart = m.manche === avant.manche + 1 ? total - avant.kills : -1, kills = ecart >= 0 && ecart <= 5 ? ecart : j.kills;
    avant = total == null ? { manche: -1 } : { manche: m.manche, kills: total };
    return [{ manche: m.manche, operateur: j.operateur, ...(j.arme && { arme: j.arme }), kills, mort: j.mort, degats: j.inflige, gagnee: m.gagnee == null || !moi ? null : j.equipe === moi.equipe ? m.gagnee : !m.gagnee }];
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

/**
 * Qui bannir face à ces joueurs : dans chaque camp, l'agent qui pèse le plus parmi leurs préférés de la saison.
 * `liste` : leurs agents ({ att, def } ou rien). Un agent compte s'il est joué par 2 adversaires, ou par un seul qui
 * domine avec (KD de 1,3 ou plus sur 30 manches). Rien tant que moins de 3 adversaires sont connus.
 */
export function aBannir(liste) {
  const connus = liste.filter((a) => a?.att?.length || a?.def?.length);
  if (connus.length < 3) return [];
  return ['def', 'att'].flatMap((camp) => {
    const m = new Map();
    for (const a of connus) for (const { nom, manches, kd } of a[camp] || []) {
      if (manches < 10) continue;
      const x = m.get(nom) || { nom, camp, joueurs: 0, manches: 0, somme: 0, poids: 0, fort: false };
      x.joueurs++; x.manches += manches; x.somme += kd * manches;
      x.poids += (Math.min(manches, 60) / 60) * Math.max(0.1, kd - 0.4);
      x.fort ||= kd >= 1.3 && manches >= 30;
      m.set(nom, x);
    }
    const x = [...m.values()].filter((o) => o.joueurs >= 2 || o.fort).sort((a, b) => b.poids - a.poids)[0];
    return x ? [{ nom: x.nom, camp, joueurs: x.joueurs, manches: x.manches, kd: x.somme / x.manches }] : [];
  });
}

/** Ce qu'un joueur a fait dans une partie passée : « 9 / 4 / 2 », null si son score n'a pas été gardé */
export function sonScore(partie, profil) {
  const s = partie.resultat?.scores?.find((x) => x.profil === profil?.toLowerCase());
  return s ? `${s.kills} / ${s.morts} / ${s.assists}` : null;
}

export const PARTI = '<em class="marque grise" title="A quitté la partie">Parti</em>';
/** Dernière manche, avec les joueurs partis : le jeu garde leur pseudo mais plus leur profil ni leur agent.
 *  Leur profil et leur dernier agent viennent des manches d'avant, et `parti` les marque. */
export function avecPartis(manches) {
  const b = manches.at(-1);
  if (!b?.joueurs.some((j) => !j.profil)) return b;
  return { ...b, joueurs: b.joueurs.map((j) => {
    const avant = j.profil ? null : manches.findLast((m) => m.joueurs.some((x) => x.pseudo === j.pseudo && x.profil))?.joueurs.find((x) => x.pseudo === j.pseudo);
    return avant ? { ...j, profil: avant.profil, operateur: j.operateur || avant.operateur, parti: !j.operateur } : j;
  }) };
}

/** Niveau moyen d'une équipe : { rang, saison, kd, joueurs }, d'après les chiffres de ses joueurs (`l` : { rang, saison, kills, morts } ou rien).
 *  Rang et KD sont null sous 3 joueurs connus ; un KD ne compte qu'à partir de 50 kills et morts. */
export function niveauEquipe(l) {
  const classes = l.filter((s) => s?.rang), duels = l.filter((s) => s && s.kills + s.morts >= 50), moyenne = (x) => x.reduce((t, v) => t + v, 0) / x.length;
  return {
    rang: classes.length >= 3 ? Math.round(moyenne(classes.map((s) => s.rang))) : null, saison: classes[0]?.saison ?? 0,
    kd: duels.length >= 3 ? moyenne(duels.map((s) => s.kills / Math.max(1, s.morts))) : null, joueurs: duels.length,
  };
}

/** Le plus de kills de la partie, puis de dégâts, puis le moins de morts ; null si personne n'a tué. `cumul` : pseudo → { k, d, donnes } */
export function mvp(cumul) {
  const [nom, c] = Object.entries(cumul).sort(([, a], [, b]) => b.k - a.k || b.donnes - a.donnes || a.d - b.d)[0] || [];
  return c?.k ? nom : null;
}

/** Record battu dans la partie finie `partie` : « 14 kills » ou « 1620 dégâts », avec l'ancien ; null sinon, ou avec moins de 10 parties suivies.
 *  `toi` : { k, donnes }. Les kills passent avant les dégâts. */
export function record(parties, partie, toi) {
  const l = parties.filter((p) => p.partie !== partie && p.resultat && !p.resultat.partiel);
  if (l.length < 10 || !toi) return null;
  const haut = (cle) => Math.max(...l.map((p) => p.resultat[cle] || 0)), kills = haut('kills'), degats = haut('degats');
  if (toi.k > kills) return { texte: `${toi.k} kills`, avant: kills };
  return toi.donnes > degats ? { texte: `${toi.donnes} dégâts`, avant: degats } : null;
}

/** Ta soirée, partie finie comprise : { gagnees, perdues } ; null si c'est la première. `gagnee` : issue de la partie `partie` */
export function soiree(parties, partie, gagnee, maintenant = Date.now()) {
  const l = derniereSession([{ partie, date_ms: maintenant, resultat: { nous: gagnee ? 1 : 0, eux: gagnee ? 0 : 1 } }, ...parties.filter((p) => p.partie !== partie)]);
  const { gagnees, perdues } = bilan(l);
  return l.length > 1 ? { gagnees, perdues } : null;
}

/** Empreinte d'une réponse du moteur : la même si seul l'ordre des clés change (il varie d'un appel à l'autre) */
export const empreinte = (x) => JSON.stringify(x, (_, v) => (v && typeof v === 'object' && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => (a < b ? -1 : 1))) : v));

/** Tes deux meilleurs sites à défendre, parmi ceux que le jeu propose encore : 3 manches au moins, la moitié gagnée au moins */
export function sitesAChoisir(sites) {
  const note = (s) => (s.gagnees + 1) / (s.jouees + 2);
  return (sites || []).filter((s) => !s.bloque && s.jouees >= 3 && s.gagnees * 2 >= s.jouees).sort((a, b) => note(b) - note(a)).slice(0, 2);
}

/** Sites où ils ne seront pas quand tu attaques à la manche `n` : ceux qu'ils ont déjà gagnés dans cette moitié de la partie
 *  ne leur sont plus proposés (94 manches vérifiées, aucune exception). `lieux` : tes manches de la partie. */
export function sitesExclus(lieux, n) {
  const moitie = (x) => Math.floor((x - 1) / 3);
  return [...new Set((lieux || []).filter((m) => m.site && m.attaque && m.faits?.gagnee === false && m.manche < n && moitie(m.manche) === moitie(n)).map((m) => m.site))];
}

/** Le site qu'ils vont sans doute défendre : le plus joué de la map, parmi ceux qu'ils ont encore. Juste 83 fois sur 104 (80 %)
 *  dans de vraies parties. `joues` : [[site, manches]], le plus joué d'abord ; rien sans 6 manches connues. */
export function siteProbable(joues, exclus) {
  if ((joues || []).reduce((t, [, n]) => t + n, 0) < 6) return null;
  return joues.find(([site]) => !exclus.includes(site))?.[0] || null;
}
