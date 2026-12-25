// Coach R6 : quelques conseils tirés de tes propres parties. Calcul pur, prudent avec les petits nombres :
// une map jouée 3 fois ne donne jamais un conseil.
import { regrouper } from './chaleur.js';
import { contreOperateurs, nomSite, parSite } from './tracker.js';

const PAUSE_MS = 2 * 36e5, LONGUE = 5, SUITE_MIN = 8, ECART = 0.12;

const PARTIES_MIN = 5, MANCHES_MIN = 8, CAMP_MIN = 15, MORTS_MIN = 3;
/** Taux ramené vers ta moyenne quand il y a peu de parties : 1 sur 5 pèse moins que 4 sur 20 */
const prudent = (gagnees, total, moyen, poids) => (gagnees + poids * moyen) / (total + poids);
const s = (n, mot) => `${n} ${mot}${n > 1 ? 's' : ''}`;

/** Ce qui se passe après deux défaites de suite, ou quand la session s'allonge. Un conseil au plus, sinon rien.
 *  Deux parties à plus de 2 h d'écart ne sont pas de la même session. */
export function conseilSession(parties) {
  const l = parties.filter((p) => p.resultat && p.resultat.nous !== p.resultat.eux).sort((a, b) => a.date_ms - b.date_ms);
  const apres = [], fraiches = [], tard = [], tot = [];
  let rang = 0, defaites = 0, avant = -Infinity;
  for (const p of l) {
    if (p.date_ms - avant > PAUSE_MS) rang = defaites = 0;
    const g = p.resultat.nous > p.resultat.eux;
    rang++;
    (defaites >= 2 ? apres : fraiches).push(g);
    (rang >= LONGUE ? tard : tot).push(g);
    defaites = g ? 0 : defaites + 1;
    avant = p.date_ms;
  }
  const taux = (x) => x.filter(Boolean).length / x.length, pct = (x) => `${Math.round(100 * taux(x))} %`;
  const net = (a, b) => a.length >= SUITE_MIN && b.length >= SUITE_MIN && prudent(a.filter(Boolean).length, a.length, taux(b), 4) <= taux(b) - ECART;
  if (net(apres, fraiches)) return { genre: 'pause', titre: 'Fais une pause après 2 défaites', detail: `${pct(apres)} de victoires ensuite, contre ${pct(fraiches)} sinon` };
  if (net(tard, tot)) return { genre: 'pause', titre: `Arrête-toi après ${LONGUE - 1} parties`, detail: `${pct(tard)} de victoires ensuite, contre ${pct(tot)} avant` };
  return null;
}

/** `bilan` : r6_bilan ; `manches` : r6_lieux ; `parties` : r6_historique. Renvoie [{ genre, titre, detail, map?, points?, operateur? }], 4 au plus. */
export function conseils(bilan, manches = [], parties = []) {
  const session = conseilSession(parties), out = session ? [session] : [], maps = (bilan?.maps || []).filter((m) => m.connues >= PARTIES_MIN);
  const connues = maps.reduce((t, m) => t + m.connues, 0), moyen = connues ? maps.reduce((t, m) => t + m.gagnees, 0) / connues : 0.5;
  if (maps.length >= 3) {
    const tri = maps.map((m) => ({ m, v: prudent(m.gagnees, m.connues, moyen, 4) })).sort((a, b) => a.v - b.v);
    const pire = tri[0], mieux = tri.at(-1), dire = ({ m }) => `${s(m.gagnees, 'victoire')} sur ${s(m.connues, 'partie')}`;
    if (pire.v <= moyen - 0.08) out.push({ genre: 'ban', titre: `Bannis ${pire.m.nom}`, detail: dire(pire), map: pire.m.nom });
    if (mieux.v >= moyen + 0.08) out.push({ genre: 'map', titre: `Garde ${mieux.m.nom}`, detail: dire(mieux), map: mieux.m.nom });
  }
  // L'endroit où tu meurs le plus souvent, toutes maps confondues
  const parMap = {};
  for (const m of manches) for (const l of m.lieux) if (!l.kill) (parMap[m.map] ||= []).push({ ...l, attaque: m.attaque });
  let piege = null;
  for (const [map, points] of Object.entries(parMap)) {
    const g = points.length >= MORTS_MIN ? regrouper(points)[0] : null;
    if (g && g.points.length >= MORTS_MIN && g.points.length > (piege?.n || 0)) piege = { map, n: g.points.length, centre: g.centre, camp: g.points.every((p) => p.attaque) ? ' en attaque' : g.points.every((p) => p.attaque === false) ? ' en défense' : '' };
  }
  if (piege) out.push({ genre: 'mort', titre: `Change d'endroit sur ${piege.map}`, detail: `${piege.n} morts au même endroit${piege.camp}`, map: piege.map, centre: piege.centre });
  // En défense, le site qui te réussit ou te coûte le plus : là, vous avez le choix
  const site = conseilSite(manches);
  if (site) out.push(site);
  // Opérateur le plus rentable
  const ops = (bilan?.operateurs || []).filter((o) => o.manches >= MANCHES_MIN), total = ops.reduce((t, o) => ({ k: t.k + o.kills, m: t.m + o.morts }), { k: 0, m: 0 });
  if (ops.length >= 3 && total.m) {
    const base = total.k / total.m, note = (o) => (o.kills + 6 * base) / (o.morts + 6), o = ops.reduce((a, b) => (note(b) > note(a) ? b : a));
    if (note(o) >= base * 1.12) out.push({ genre: 'operateur', titre: `Prends ${o.nom} plus souvent`, detail: `KD ${(o.kills / Math.max(1, o.morts)).toFixed(2)} sur ${s(o.manches, 'manche')}`, operateur: o.nom });
  }
  // L'opérateur adverse contre qui tu perds nettement tes duels
  const noire = contreOperateurs(manches, 6).filter((x) => x.morts - x.kills >= 4).sort((x, y) => x.taux - y.taux || y.n - x.n)[0];
  if (noire) out.push({ genre: 'duel', titre: `Méfie-toi de ${noire.nom}`, detail: `${s(noire.kills, 'kill')} pour ${s(noire.morts, 'mort')}`, operateur: noire.nom });
  const a = bilan?.attaque, d = bilan?.defense;
  if (a?.connues >= CAMP_MIN && d?.connues >= CAMP_MIN) {
    const x = (100 * a.gagnees) / a.connues, y = (100 * d.gagnees) / d.connues;
    if (Math.abs(x - y) >= 10) out.push({ genre: 'camp', titre: `Travaille ${x < y ? "l'attaque" : 'la défense'}`, detail: `${Math.round(Math.min(x, y))} % de manches gagnées, contre ${Math.round(Math.max(x, y))} % ${x < y ? 'en défense' : 'en attaque'}` });
  }
  return out.slice(0, 5);
}

const SITE_MIN = 5;
function conseilSite(manches) {
  const l = [...new Set(manches.map((m) => m.map))].flatMap((map) => parSite(manches, map).filter((x) => x.defense.n).map((x) => ({ map, nom: x.nom, ...x.defense })));
  const n = l.reduce((t, x) => t + x.n, 0), moyen = n ? l.reduce((t, x) => t + x.gagnees, 0) / n : 0.5;
  const choix = l.filter((x) => x.n >= SITE_MIN).map((x) => ({ ...x, ecart: prudent(x.gagnees, x.n, moyen, 4) - moyen })).sort((a, b) => Math.abs(b.ecart) - Math.abs(a.ecart))[0];
  if (!choix || Math.abs(choix.ecart) < 0.15) return null;
  return { genre: 'site', titre: `${choix.ecart > 0 ? 'Défends' : 'Évite'} ${choix.nom.split(' · ')[0]}`, detail: `${choix.map} : ${s(choix.gagnees, 'défense')} gagnée${choix.gagnees > 1 ? 's' : ''} sur ${choix.n}`, map: choix.map };
}
