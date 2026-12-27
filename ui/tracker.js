// Calculs du tracker, à partir de l'historique local (r6_historique) et des manches relues (r6_lieux). Rien d'affiché ici.

const connue = (r) => !!r && r.nous !== r.eux;
const gagnee = (r) => r.nous > r.eux;
export const ratio = (k, m) => (m ? k / m : k);

/** Moyenne glissante, partie après partie, de la plus ancienne à la plus récente : [{ date_ms, kd, victoires, n }]. `n` = parties dans la fenêtre. */
export function progression(parties, fenetre = 10) {
  const l = parties.filter((p) => connue(p.resultat) && !p.resultat.partiel).sort((a, b) => a.date_ms - b.date_ms);
  return l.map((p, i) => {
    const f = l.slice(Math.max(0, i - fenetre + 1), i + 1).map((x) => x.resultat);
    return { date_ms: p.date_ms, map: p.map, n: f.length, kd: ratio(f.reduce((t, r) => t + r.kills, 0), f.reduce((t, r) => t + r.morts, 0)), victoires: f.filter(gagnee).length / f.length };
  }).filter((x) => x.n >= Math.min(5, fenetre));
}

/** Points classés de la dernière saison connue, avec l'écart depuis le début et le plus haut */
export function courbePoints(points) {
  const saison = points.at(-1)?.saison, l = points.filter((p) => p.saison === saison);
  if (!l.length) return null;
  return { saison, points: l, ecart: l.at(-1).points - l[0].points, haut: Math.max(...l.map((p) => p.points)), bas: Math.min(...l.map((p) => p.points)) };
}

/** Séries de victoires et de défaites : en cours (positif : victoires) et records */
export function series(parties) {
  let courante = 0, victoires = 0, defaites = 0;
  for (const p of parties.filter((x) => connue(x.resultat)).sort((a, b) => a.date_ms - b.date_ms)) {
    const g = gagnee(p.resultat);
    courante = g ? Math.max(0, courante) + 1 : Math.min(0, courante) - 1;
    victoires = Math.max(victoires, courante);
    defaites = Math.max(defaites, -courante);
  }
  return { courante, victoires, defaites };
}

/** Records d'une partie suivie en entier : { kills, kd, degats }, chacun avec sa partie */
export function records(parties) {
  const l = parties.filter((p) => p.resultat && !p.resultat.partiel && p.resultat.manches >= 4);
  if (!l.length) return null;
  const mieux = (f) => l.reduce((a, b) => (f(b.resultat) > f(a.resultat) ? b : a));
  return { kills: mieux((r) => r.kills), kd: mieux((r) => ratio(r.kills, r.morts)), degats: mieux((r) => r.degats) };
}

/** Moments de la journée où tu gagnes le plus : [{ nom, jouees, gagnees }], seulement les tranches jouées */
export function parMoment(parties) {
  const t = [['Matin', 6, 12], ['Après-midi', 12, 18], ['Soir', 18, 23], ['Nuit', 23, 30]].map(([nom, de, a]) => ({ nom, de, a, jouees: 0, gagnees: 0 }));
  for (const p of parties.filter((x) => connue(x.resultat))) {
    let h = new Date(p.date_ms).getHours();
    if (h < 6) h += 24;
    const x = t.find((y) => h >= y.de && h < y.a);
    x.jouees++;
    x.gagnees += gagnee(p.resultat);
  }
  return t.filter((x) => x.jouees).map(({ nom, jouees, gagnees }) => ({ nom, jouees, gagnees }));
}

/** Tes manches connues une par une : { partie, date_ms, map, op, kills, mort, gagnee, attaque } */
export function manchesJouees(parties) {
  return parties.flatMap((p) => (p.resultat?.detail || []).map((d) => ({ ...d, partie: p.partie, date_ms: p.date_ms, map: p.map })));
}

const vide = () => ({ manches: 0, connues: 0, gagnees: 0, kills: 0, morts: 0, multi: 0, suivies: 0, degats: 0, soins: 0 });
function ajouter(l, m) {
  l.manches++;
  l.kills += m.kills;
  l.morts += m.mort ? 1 : 0;
  l.multi += m.kills >= 2 ? 1 : 0;
  // Dégâts et soins : seulement les manches où ils ont été notés (depuis la 1.17)
  if (m.degats != null) { l.suivies++; l.degats += m.degats; l.soins += m.soins || 0; }
  if (m.gagnee != null) { l.connues++; l.gagnees += m.gagnee ? 1 : 0; }
}
export function total(manches) {
  const l = vide();
  for (const m of manches) ajouter(l, m);
  return l;
}
/** Regroupe des manches : clé → chiffres, le plus joué d'abord */
export function grouper(manches, cle) {
  const o = new Map();
  for (const m of manches) {
    const c = cle(m);
    if (!c) continue;
    if (!o.has(c)) o.set(c, { nom: c, ...vide() });
    ajouter(o.get(c), m);
  }
  return [...o.values()].sort((a, b) => b.manches - a.manches || a.nom.localeCompare(b.nom));
}

/** Prochaine division : { rang, reste, victoires }. `victoires` : estimées d'après tes gains habituels, null si on n'en a pas assez vu.
 *  Un écart de plus de 60 points couvre plusieurs parties : il ne dit rien du gain d'une victoire. */
export function prochainRang(points) {
  const d = points.at(-1);
  if (!d?.rang || d.rang >= 36) return null;
  const reste = 100 - (((d.points % 100) + 100) % 100);
  const ecarts = points.slice(1).map((p, i) => (p.saison === points[i].saison ? p.points - points[i].points : 0));
  const gains = ecarts.filter((x) => x > 0 && x <= 60).slice(-15).sort((a, b) => a - b);
  return { rang: d.rang + 1, reste, victoires: gains.length >= 3 ? Math.ceil(reste / gains[gains.length >> 1]) : null };
}

/** Parties de l'historique qui correspondent : `issue` 'v' | 'd' | 'mvp', `map`, `joueur` (morceau de pseudo, avec ou contre toi) */
export function filtrerParties(parties, { issue = '', map = '', joueur = '' } = {}) {
  const qui = joueur.trim().toLowerCase();
  if (!issue && !map && !qui) return parties;
  return parties.filter((p) => {
    const r = p.resultat;
    if (map && p.map !== map) return false;
    if (issue === 'mvp' ? !estMvp(p) : issue && !(connue(r) && gagnee(r) === (issue === 'v'))) return false;
    return !qui || (p.joueurs || []).some((j) => j.pseudo.toLowerCase().includes(qui));
  });
}

/** Scores d'une partie, les meilleurs d'abord : kills, puis dégâts, puis le moins de morts */
/** Modes de jeu, comme on les lit */
export const MODES = { flex: 'Classée flex', solo_duo: 'Classée solo/duo', classee: 'Classée', rapide: 'Partie rapide', normale: 'Non classée', perso: 'Partie perso' };

/** Ce qu'un joueur a fait dans une partie passée : « 9 / 4 / 2 », null si son score n'a pas été gardé */
export function sonScore(partie, profil) {
  const s = partie.resultat?.scores?.find((x) => x.profil === profil?.toLowerCase());
  return s ? `${s.kills} / ${s.morts} / ${s.assists}` : null;
}

export const classer = (scores = []) => [...scores].sort((a, b) => b.kills - a.kills || b.degats - a.degats || a.morts - b.morts);
/** As-tu fait le plus de kills des dix joueurs ? */
export const estMvp = (p) => { const l = classer(p.resultat?.scores)[0]; return !!l?.kills && l.profil === p.moi; };

/** Bilan avec un autre joueur : { avec, contre } = { parties, jouees, gagnees } */
export function face(parties, profil) {
  const r = { avec: { parties: 0, jouees: 0, gagnees: 0 }, contre: { parties: 0, jouees: 0, gagnees: 0 } }, cle = profil.toLowerCase();
  for (const p of parties) {
    const j = p.joueurs?.find((x) => x.profil.toLowerCase() === cle);
    if (!j) continue;
    const l = r[j.avec ? 'avec' : 'contre'];
    l.parties++;
    if (connue(p.resultat)) { l.jouees++; l.gagnees += gagnee(p.resultat) ? 1 : 0; }
  }
  return r;
}

/** Adversaires recroisés au moins `min` fois : [{ profil, pseudo, parties, jouees, gagnees }], le plus croisé d'abord.
 *  Les noms cachés (« pseudo:… ») sont laissés de côté : rien ne dit que c'est la même personne. */
export function rivaux(parties, min = 3) {
  const o = new Map();
  for (const p of [...parties].sort((a, b) => a.date_ms - b.date_ms)) for (const j of p.joueurs || []) {
    if (j.avec || !j.profil || j.profil.startsWith('pseudo:')) continue;
    const r = o.get(j.profil) || { profil: j.profil, parties: 0, jouees: 0, gagnees: 0 };
    r.pseudo = j.pseudo;
    r.parties++;
    if (connue(p.resultat)) { r.jouees++; r.gagnees += gagnee(p.resultat) ? 1 : 0; }
    o.set(j.profil, r);
  }
  return [...o.values()].filter((r) => r.parties >= min && r.jouees).sort((a, b) => b.parties - a.parties || a.pseudo.localeCompare(b.pseudo));
}

/** Activité des `semaines` dernières semaines, du lundi au dimanche : [[{ date, futur, jouees, gagnees, connues }] × 7] */
export function calendrier(parties, semaines = 16, maintenant = new Date()) {
  const cle = (d) => `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`, jours = new Map();
  for (const p of parties) {
    const c = cle(new Date(p.date_ms)), j = jours.get(c) || { jouees: 0, gagnees: 0, connues: 0 };
    j.jouees++;
    if (connue(p.resultat)) { j.connues++; j.gagnees += gagnee(p.resultat) ? 1 : 0; }
    jours.set(c, j);
  }
  const debut = new Date(maintenant.getFullYear(), maintenant.getMonth(), maintenant.getDate() - ((maintenant.getDay() + 6) % 7) - 7 * (semaines - 1));
  return Array.from({ length: semaines }, (_, s) => Array.from({ length: 7 }, (_, i) => {
    const date = new Date(debut.getFullYear(), debut.getMonth(), debut.getDate() + 7 * s + i);
    return { date, futur: date > maintenant, jouees: 0, gagnees: 0, connues: 0, ...jours.get(cle(date)) };
  }));
}

/** Opérateurs joués dans chaque camp : { attaque, defense }, deux ensembles de noms */
export function joueEn(manches) {
  const noms = (a) => new Set(manches.filter((m) => m.attaque === a && m.op).map((m) => m.op));
  return { attaque: noms(true), defense: noms(false) };
}

/** Fiche d'une map ou d'un opérateur : `cle` = 'map' | 'op' */
export function fiche(manches, cle, nom) {
  const l = manches.filter((m) => m[cle] === nom), camp = (a) => l.filter((m) => m.attaque === a);
  return { nom, total: total(l), attaque: total(camp(true)), defense: total(camp(false)), avec: grouper(l, (m) => m[cle === 'map' ? 'op' : 'map']) };
}

/** Parties des derniers jours : '7', '30', ou '' pour toutes */
export const dansPeriode = (parties, jours, maintenant = Date.now()) => (jours ? parties.filter((p) => p.date_ms >= maintenant - Number(jours) * 864e5) : parties);

/** Parties d'un classement : 'flex', 'solo_duo', ou '' pour toutes. Les parties dont on ne sait pas le classement ne sont que dans « toutes ». */
export const duMode = (parties, mode) => (mode ? parties.filter((p) => p.mode === mode) : parties);

/** Points d'un classement : ceux du solo/duo, sinon ceux de la flex */
export const pointsDuMode = (points, mode) => points.filter((p) => !!p.solo === (mode === 'solo_duo'));

/** Une manche dure au moins ça : sert à savoir si une partie était finie à un moment donné */
const MANCHE_MS = 3 * 6e4;
/** Points gagnés ou perdus à chaque partie classée : Map partie → écart. Ubisoft ne le donne pas : c'est l'écart entre deux relevés,
 *  gardé seulement s'il n'y a qu'une partie possible entre les deux et que le signe va avec le résultat. */
export function gains(parties, points) {
  const out = new Map(), finies = parties.filter((p) => ['flex', 'solo_duo', 'classee'].includes(p.mode) || !p.mode)
    .map((p) => ({ p, fin: p.date_ms + Math.max(0, (p.resultat ? p.resultat.nous + p.resultat.eux : 1) - 1) * MANCHE_MS }))
    .sort((a, b) => a.fin - b.fin);
  // Première partie finie après `ms` (recherche par moitiés : jusqu'à 3000 parties et 3000 relevés)
  const apres = (ms) => { let g = 0, d = finies.length; while (g < d) { const m = (g + d) >> 1; if (finies[m].fin > ms) d = m; else g = m + 1; } return g; };
  for (const mode of ['flex', 'solo_duo']) {
    const l = pointsDuMode(points, mode).sort((a, b) => a.ms - b.ms);
    for (let i = 1; i < l.length; i++) {
      const [a, b] = [l[i - 1], l[i]];
      if (a.saison !== b.saison) continue;
      const entre = finies.slice(apres(a.ms), apres(b.ms)).filter((x) => x.p.mode === mode || !['flex', 'solo_duo'].includes(x.p.mode));
      const ecart = b.points - a.points, p = entre[0]?.p;
      if (entre.length === 1 && p.mode === mode && ecart && connue(p.resultat) && gagnee(p.resultat) === ecart > 0) out.set(p.partie, ecart);
    }
  }
  return out;
}

/** Points d'une session, par classement : [{ mode, points }]. Un classement n'y est que si toutes ses parties sont connues. */
export function pointsSession(session, ecarts) {
  return ['flex', 'solo_duo'].map((mode) => ({ mode, l: duMode(session, mode) })).filter(({ l }) => l.length && l.every((p) => ecarts.has(p.partie)))
    .map(({ mode, l }) => ({ mode, points: l.reduce((t, p) => t + ecarts.get(p.partie), 0) }));
}

/** Même forme que r6_bilan (moteur), mais pour n'importe quelle liste de parties */
export function bilanDe(parties) {
  const ligne = (nom) => ({ nom, jouees: 0, connues: 0, gagnees: 0, kills: 0, morts: 0, manches: 0 });
  const maps = new Map(), ops = new Map(), attaque = ligne(''), defense = ligne(''), forme = [];
  const prendre = (m, nom) => { if (!m.has(nom)) m.set(nom, ligne(nom)); return m.get(nom); };
  const l = parties.filter((p) => p.resultat).sort((a, b) => a.date_ms - b.date_ms);
  for (const p of l) {
    const r = p.resultat, sue = connue(r), joues = r.operateurs || [];
    if (sue) forme.push(gagnee(r));
    if (p.map) {
      const m = prendre(maps, p.map);
      m.jouees++;
      if (sue) { m.connues++; m.gagnees += gagnee(r) ? 1 : 0; }
      if (!r.partiel) { m.kills += r.kills; m.morts += r.morts; m.manches += joues.length; }
    }
    const complet = r.detail?.length === joues.length;
    joues.forEach((op, i) => {
      const d = complet && r.detail[i].op === op ? r.detail[i] : null;
      const compter = (x) => {
        x.jouees++;
        if (!d) return;
        x.manches++;
        x.kills += d.kills;
        x.morts += d.mort ? 1 : 0;
        if (d.gagnee != null) { x.connues++; x.gagnees += d.gagnee ? 1 : 0; }
      };
      if (op) compter(prendre(ops, op));
      if (d?.attaque === true) compter(attaque);
      else if (d?.attaque === false) compter(defense);
    });
  }
  const ranger = (m) => [...m.values()].sort((a, b) => b.jouees - a.jouees || a.nom.localeCompare(b.nom));
  return { maps: ranger(maps), operateurs: ranger(ops), attaque, defense, forme: forme.slice(-20), parties: l.length };
}

/** Tes chiffres dans chaque classement : { flex, solo_duo }, d'après tes parties ; null s'il en manque un des deux */
export function parClassement(parties) {
  const de = (mode) => {
    const l = duMode(parties, mode).filter((p) => connue(p.resultat)), entieres = l.filter((p) => !p.resultat.partiel);
    const somme = (f) => entieres.reduce((t, p) => t + f(p.resultat), 0), manches = somme((r) => r.manches);
    return { parties: l.length, victoires: l.filter((p) => gagnee(p.resultat)).length / l.length, kd: ratio(somme((r) => r.kills), somme((r) => r.morts)), kills: manches ? somme((r) => r.kills) / manches : 0 };
  };
  const r = { flex: de('flex'), solo_duo: de('solo_duo') };
  return r.flex.parties && r.solo_duo.parties ? r : null;
}

const SANS_RANG = { rang: 0, points: 0, kills: 0, morts: 0, victoires: 0, defaites: 0, abandons: 0 };
/** Classement entre toi et tes coéquipiers réguliers : par points, puis KD ; les non classés à la fin. `mode` 'solo_duo' : ce classement-là, sinon la flex */
export function classement(joueurs, mode = '') {
  return joueurs.filter((j) => j.stats).map((j) => (mode === 'solo_duo' ? { ...j, stats: { ...j.stats, ...(j.stats.solo_duo || SANS_RANG), classe: !!j.stats.solo_duo?.rang } } : j)).map((j) => {
    const s = j.stats, n = s.victoires + s.defaites + s.abandons;
    return { ...j, kd: ratio(s.kills, s.morts), parties: n, victoires: n ? s.victoires / n : null, points: s.classe && s.rang ? s.points : 0 };
  }).sort((a, b) => b.points - a.points || b.stats.rang - a.stats.rang || b.kd - a.kd);
}

/** Toi face à un autre joueur : [{ nom, toi, lui, mieux }] avec mieux = 'toi' | 'lui' | '' */
export function comparer(toi, lui) {
  if (!toi || !lui) return [];
  const n = (s) => s.victoires + s.defaites + s.abandons, duel = (nom, a, b, format) => ({ nom, toi: format(a), lui: format(b), mieux: format(a) === format(b) ? '' : a > b ? 'toi' : 'lui' });
  const l = [];
  if (toi.classe && lui.classe && toi.rang && lui.rang) l.push(duel('Points', toi.points, lui.points, String));
  l.push(duel('KD', ratio(toi.kills, toi.morts), ratio(lui.kills, lui.morts), (x) => x.toFixed(2)));
  if (n(toi) && n(lui)) {
    l.push(duel('Victoires', toi.victoires / n(toi), lui.victoires / n(lui), (x) => `${Math.round(100 * x)} %`));
    l.push(duel('Kills par partie', toi.kills / n(toi), lui.kills / n(lui), (x) => x.toFixed(1)));
  }
  return l;
}

/** Clips faits pendant une partie. La date d'une partie est la fin de sa première manche ; celle d'un clip, son enregistrement.
 *  La partie suivante ferme la fenêtre, et un clip dont le nom porte une autre map est écarté. */
export function clipsDe(p, parties, clips) {
  const suivante = Math.min(Infinity, ...parties.filter((x) => x.date_ms > p.date_ms).map((x) => x.date_ms)), maps = new Set(parties.map((x) => x.map).filter(Boolean));
  const debut = p.date_ms - 3 * 6e4, fin = Math.min(p.date_ms + 60 * 6e4, suivante - 3 * 6e4);
  return clips.filter((c) => {
    const quand = c.date * 1000, map = c.nom.split(' · ').find((x) => maps.has(x));
    return quand >= debut && quand < fin && /rainbow six/i.test(c.jeu) && (!map || !p.map || map === p.map);
  }).sort((a, b) => a.date - b.date);
}

/** Tes duels contre chaque opérateur adverse : [{ nom, kills, morts, n, taux }], du plus croisé au moins croisé.
 *  `manches` : r6_lieux ; `min` duels au moins, sinon le chiffre ne dit rien */
export function contreOperateurs(manches, min = 4) {
  const o = new Map();
  for (const m of manches) for (const l of m.lieux || []) {
    if (!l.op) continue;
    const x = o.get(l.op) || { nom: l.op, kills: 0, morts: 0 };
    x[l.kill ? 'kills' : 'morts']++;
    o.set(l.op, x);
  }
  return [...o.values()].map((x) => ({ ...x, n: x.kills + x.morts, taux: x.kills / (x.kills + x.morts) })).filter((x) => x.n >= min).sort((a, b) => b.n - a.n || a.nom.localeCompare(b.nom));
}

/** « 1F Kitchen<br/>1F Cafeteria » → { etage: '1F', nom: 'Kitchen · Cafeteria' } */
export function nomSite(texte) {
  const l = String(texte || '').split('<br/>').map((x) => x.trim().match(/^((?:B|S|\d)?\d?F?)\s+(.+)$/) || [x, '', x.trim()]), etages = [...new Set(l.map((x) => x[1]))];
  return { etage: etages.length === 1 ? etages[0] : '', nom: l.map((x) => (etages.length === 1 ? x[2] : `${x[1]} ${x[2]}`.trim())).join(' · ') };
}
/** Tes résultats par site sur une map : [{ site, etage, nom, attaque: { n, gagnees }, defense: { n, gagnees } }], les plus joués d'abord */
export function parSite(lieux, map) {
  const o = {};
  for (const m of lieux) {
    if (m.map !== map || !m.site || m.attaque == null || m.faits?.gagnee == null) continue;
    const x = (o[m.site] ||= { site: m.site, ...nomSite(m.site), attaque: { n: 0, gagnees: 0 }, defense: { n: 0, gagnees: 0 } })[m.attaque ? 'attaque' : 'defense'];
    x.n++;
    x.gagnees += m.faits.gagnee ? 1 : 0;
  }
  return Object.values(o).sort((a, b) => b.defense.n + b.attaque.n - a.defense.n - a.attaque.n || a.nom.localeCompare(b.nom));
}
