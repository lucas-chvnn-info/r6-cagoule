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

const vide = () => ({ manches: 0, connues: 0, gagnees: 0, kills: 0, morts: 0, multi: 0 });
function ajouter(l, m) {
  l.manches++;
  l.kills += m.kills;
  l.morts += m.mort ? 1 : 0;
  l.multi += m.kills >= 2 ? 1 : 0;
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

/** Fiche d'une map ou d'un opérateur : `cle` = 'map' | 'op' */
export function fiche(manches, cle, nom) {
  const l = manches.filter((m) => m[cle] === nom), camp = (a) => l.filter((m) => m.attaque === a);
  return { nom, total: total(l), attaque: total(camp(true)), defense: total(camp(false)), avec: grouper(l, (m) => m[cle === 'map' ? 'op' : 'map']) };
}
