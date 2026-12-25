// Ton impact dans les manches de Rainbow Six : manches utiles, premier sang, morts vengées, clutchs.

/** manches : r6_lieux ; camp : '' | 'attaque' | 'defense'. Rien sous 10 manches : les pourcentages ne voudraient rien dire. */
export function impact(manches, camp = '') {
  const l = manches.filter((m) => m.faits && (!camp || m.attaque === (camp === 'attaque'))).map((m) => m.faits), n = l.length;
  if (n < 10) return null;
  const compte = (f) => l.filter(f).length, morts = compte((f) => f.mort), clutchs = l.filter((f) => f.clutch), gagnes = clutchs.filter((f) => f.gagnee);
  // Part de manches gagnées quand tu fais le premier kill, et quand tu tombes en premier ; null sous 8 manches
  const gagnees = (v) => { const x = l.filter((f) => f.premier === v && f.gagnee != null); return x.length >= 8 ? x.filter((f) => f.gagnee).length / x.length : null; };
  // Manches où ton équipe a eu au moins deux joueurs de plus (ou de moins) : part gagnée ; null sous 8 manches
  const ecart = (cle) => { const x = l.filter((f) => f[cle] >= 2 && f.gagnee != null), g = x.filter((f) => f.gagnee).length; return x.length >= 8 ? { n: x.length, gagnees: g, part: g / x.length } : null; };
  return {
    manches: n, avance: ecart('avance'), retard: ecart('retard'),
    utiles: compte((f) => f.kills || !f.mort || f.vengee) / n,
    survie: 1 - morts / n,
    kills: l.reduce((t, f) => t + f.kills, 0) / n,
    premier: { faits: compte((f) => f.premier === true), subis: compte((f) => f.premier === false), gagnees: [gagnees(true), gagnees(false)] },
    vengees: { n: compte((f) => f.vengee), morts }, venges: l.reduce((t, f) => t + f.venges, 0),
    clutchs: { gagnes: gagnes.length, total: clutchs.length, record: Math.max(0, ...gagnes.map((f) => f.clutch)) },
  };
}
/** Moyennes des autres joueurs, mesurées sur 2 025 manches de vraies parties classées (décembre 2026) */
export const MOYENNES = { utiles: 0.62, kills: 0.69, survie: 0.3, vengees: 0.13, recharge: 0.09 };
/** Un seul conseil, le plus net ; rien si aucun chiffre ne se détache de la moyenne */
export function conseilImpact(i) {
  if (!i || i.manches < 25) return null;
  const { faits, subis } = i.premier;
  if (subis >= 6 && subis > faits * 1.5) return 'Tu tombes souvent en premier : laisse passer un coéquipier ou un drone avant d\'entrer.';
  if (i.manches >= 40 && i.survie < 0.22) return `Tu survis à ${Math.round(100 * i.survie)} % des manches, contre ${100 * MOYENNES.survie} % en moyenne : une fois ton kill fait, change de place.`;
  if (i.vengees.morts >= 40 && i.vengees.n / i.vengees.morts < 0.06) return 'Tes morts sont rarement vengées : reste assez près d\'un coéquipier pour qu\'il puisse tirer derrière toi.';
  if (faits >= 6 && faits > subis * 1.5) return 'Tu ouvres très bien les manches : prends les premiers duels.';
  return null;
}

const PREPARATION = 45, TRANCHE = 30, TRANCHES = 6;
/** Kills et morts par tranche de 30 s d'action (la préparation ne compte pas ; tout ce qui dépasse 3 min va dans la dernière). null sous 20. */
export function parTemps(manches, camp = '') {
  const l = Array.from({ length: TRANCHES }, (_, i) => ({ de: i * TRANCHE, a: (i + 1) * TRANCHE, kills: 0, morts: 0 }));
  for (const m of manches) {
    if (camp && m.attaque !== (camp === 'attaque')) continue;
    for (const x of m.lieux) l[Math.max(0, Math.min(TRANCHES - 1, Math.floor((x.t - PREPARATION) / TRANCHE)))][x.kill ? 'kills' : 'morts']++;
  }
  return l.reduce((t, x) => t + x.kills + x.morts, 0) >= 20 ? l : null;
}
const minutes = (s) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
export const nomTranche = (x) => `${minutes(x.de)} – ${minutes(x.a)}`;
/** La tranche où tu perds nettement plus de duels que tu n'en gagnes, sinon rien */
export function conseilTemps(l) {
  const pire = l?.filter((x) => x.morts >= 8 && x.morts > x.kills * 1.5).sort((a, b) => b.morts - b.kills - (a.morts - a.kills))[0];
  return pire ? `Tu perds surtout tes duels entre ${minutes(pire.de)} et ${minutes(pire.a)} d'action : joue plus prudent à ce moment-là.` : null;
}

const PORTEES = [[0, 5, 'Moins de 5 m'], [5, 10, '5 à 10 m'], [10, 20, '10 à 20 m'], [20, Infinity, 'Plus de 20 m']];
/** Tes duels : gagnés et perdus selon la distance, et où tu regardais quand tu es tombé. null sous 20 duels. */
export function duels(manches, camp = '') {
  const l = manches.filter((m) => !camp || m.attaque === (camp === 'attaque')).flatMap((m) => m.lieux);
  const loin = (x) => Math.hypot(...[0, 1, 2].map((k) => x.moi[k] - x.lui[k])) / 10;
  // Un étage d'écart (2,6 m) et moins de 12 m à plat : à travers le sol, une trappe ou un escalier. Compté à part des distances.
  const etage = (x) => Math.abs(x.moi[2] - x.lui[2]) > 26 && Math.hypot(x.moi[0] - x.lui[0], x.moi[1] - x.lui[1]) < 120;
  const places = l.filter((x) => x.lui && !x.par).map((x) => ({ kill: x.kill, d: etage(x) ? -1 : loin(x) }));
  if (places.length < 20) return null;
  const vertical = places.filter((x) => x.d < 0).length >= 5 ? [[-1, 0, 'Entre étages']] : [];
  const portees = [...PORTEES, ...vertical].map(([de, a, nom]) => { const p = places.filter((x) => x.d >= de && x.d < a); return { nom, kills: p.filter((x) => x.kill).length, morts: p.filter((x) => !x.kill).length }; });
  const cote = (kill) => { const v = l.filter((x) => x.kill === kill && x.angle != null).map((x) => x.angle); return { n: v.length, face: v.filter((a) => a < 45).length, cote: v.filter((a) => a >= 45 && a <= 110).length, dos: v.filter((a) => a > 110).length }; };
  // Gadgets qui ont tué, du plus fréquent au plus rare : [['C4', 3], …]
  const par = (kill) => Object.entries(l.filter((x) => x.kill === kill && x.par).reduce((o, x) => ({ ...o, [x.par]: (o[x.par] || 0) + 1 }), {})).sort((a, b) => b[1] - a[1]);
  return { portees, morts: cote(false), kills: cote(true), gadgets: { kills: par(true), morts: par(false) } };
}
/** Un seul conseil sur les duels, seulement s'il est net */
export function conseilDuels(d) {
  if (!d) return null;
  const { morts: m } = d;
  if (m.n >= 20 && (m.dos + m.cote) / m.n >= 0.35) return `${Math.round((100 * (m.dos + m.cote)) / m.n)} % de tes morts viennent du côté ou de dos : couvre tes flancs avant d'avancer.`;
  const taux = (x) => x.kills / (x.kills + x.morts), sur = d.portees.filter((x) => x.kills + x.morts >= 12);
  if (sur.length < 2) return null;
  const tri = [...sur].sort((a, b) => taux(a) - taux(b)), pire = tri[0], mieux = tri.at(-1);
  // L'écart doit dépasser nettement le hasard : 9 – 6 contre 12 – 15 ne veut rien dire
  const n = (x) => x.kills + x.morts, p = (mieux.kills + pire.kills) / (n(mieux) + n(pire)), hasard = Math.sqrt(p * (1 - p) * (1 / n(mieux) + 1 / n(pire)));
  if (taux(mieux) - taux(pire) < Math.max(0.15, 1.8 * hasard) || taux(pire) >= 0.5) return null;
  return `Tu gagnes surtout tes duels « ${mieux.nom.toLowerCase()} », beaucoup moins « ${pire.nom.toLowerCase()} » : choisis ta distance.`;
}

const mediane = (l) => { const t = [...l].sort((a, b) => a - b), m = t.length >> 1; return t.length ? (t.length % 2 ? t[m] : (t[m - 1] + t[m]) / 2) : null; };
/** Ta visée : distance entre ta mire et l'ennemi une demi-seconde avant tes duels gagnés (degrés), comparée aux autres joueurs
 *  de tes parties, et arme épaulée ou non au premier coup. null sous 15 kills mesurés. */
export function visee(manches, camp = '') {
  const m = manches.filter((x) => !camp || x.attaque === (camp === 'attaque')), l = m.flatMap((x) => x.lieux), deg = (x) => (x == null ? null : x / 10);
  const kills = l.filter((x) => x.kill && x.mire != null).map((x) => x.mire), morts = l.filter((x) => !x.kill && x.mire != null).map((x) => x.mire), autres = m.flatMap((x) => x.mires || []);
  if (kills.length < 15) return null;
  const part = (kill) => { const v = l.filter((x) => x.kill === kill && x.vise != null); return v.length >= 10 ? { n: v.length, part: v.filter((x) => x.vise).length / v.length } : null; };
  // Balles tirées vers l'ennemi pendant le duel ; une balle au moins pour un kill (0 : la rafale visait à côté, hors cône)
  const bk = l.filter((x) => x.kill && x.balles).map((x) => x.balles), bm = l.filter((x) => !x.kill && x.balles != null).map((x) => x.balles), e = m.flatMap((x) => x.echanges || []).filter((x) => x[0]);
  const zero = (t) => t.filter((x) => !x).length / t.length;
  const balles = bk.length >= 15 ? { n: bk.length, toi: mediane(bk), autres: e.length >= 30 ? mediane(e.map((x) => x[0])) : null } : null;
  const surpris = bm.length >= 15 ? { n: bm.length, toi: zero(bm), autres: e.length >= 30 ? zero(e.map((x) => x[1])) : null } : null;
  const nb = (f) => l.filter((x) => x.kill && f(x)).length, exploits = { balle: nb((x) => x.seule), flick: nb((x) => x.flick) };
  return { exploits, balles, surpris, n: kills.length, toi: deg(mediane(kills)), morts: morts.length >= 10 ? deg(mediane(morts)) : null, autres: autres.length >= 30 ? deg(mediane(autres)) : null, epaule: { kills: part(true), morts: part(false) } };
}
export function conseilVisee(v) {
  if (!v) return null;
  if (v.epaule.morts?.n >= 20 && v.epaule.morts.part < 0.45) return `Dans ${Math.round(100 * (1 - v.epaule.morts.part))} % de tes duels perdus, ton arme n'était pas épaulée : vise avant d'ouvrir un angle.`;
  if (v.surpris?.n >= 25 && v.surpris.autres != null && v.surpris.toi > v.surpris.autres + 0.12) return `Dans ${Math.round(100 * v.surpris.toi)} % de tes morts, tu n'as pas tiré une balle vers ton tueur : drone ou écoute avant d'avancer.`;
  if (v.autres && v.n >= 25 && v.toi > v.autres * 1.25) return 'Ta mire part de plus loin que celle des autres : garde-la à hauteur de tête, là où l\'ennemi va apparaître.';
  if (v.autres && v.n >= 25 && v.toi < v.autres * 0.8) return 'Très bon placement : ta mire est déjà presque sur l\'ennemi avant le duel.';
  return null;
}

/** Tes armes : manches où elle a tiré, kills et morts avec elle en main, têtes, dégâts par manche ; celles qui te tuent ; morts en
 *  rechargeant. null sous 10 kills et morts où l'arme est connue. */
export function mesArmes(manches, camp = '') {
  const l = manches.filter((m) => !camp || m.attaque === (camp === 'attaque')), o = {}, elles = {};
  const de = (nom) => (o[nom] ||= { nom, manches: 0, kills: 0, morts: 0, tetes: 0, tirs: 0, touches: 0, degats: 0 });
  let morts = 0, recharge = 0;
  for (const m of l) {
    for (const a of m.armes || []) { const x = de(a.nom); x.manches++; x.tirs += a.tirs; x.touches += a.touches; x.degats += a.degats; }
    for (const x of m.lieux) {
      if (x.arme) { const a = de(x.arme); a[x.kill ? 'kills' : 'morts']++; if (x.kill && x.headshot) a.tetes++; }
      if (x.kill || !m.armes?.length) continue;
      morts++;
      if (x.recharge) recharge++;
      if (x.sienne) elles[x.sienne] = (elles[x.sienne] || 0) + 1;
    }
  }
  const armes = Object.values(o).sort((a, b) => b.kills - a.kills || b.manches - a.manches || a.nom.localeCompare(b.nom));
  if (armes.reduce((t, a) => t + a.kills + a.morts, 0) < 10) return null;
  return { armes, elles: Object.entries(elles).sort((a, b) => b[1] - a[1]), morts, recharge };
}
/** Pour chaque agent joué avec plusieurs armes au choix : laquelle te réussit. Les secondaires ne comptent pas ; deux armes tirées dans la même manche (manches lues
 *  avant ce détail) ne sont pas un choix. `mieux` seulement avec 8 manches de chaque et 20 % de dégâts d'écart, kills d'accord. */
export function armesParAgent(manches, camp = '') {
  const agents = {};
  for (const m of manches) {
    if (!m.operateur || !m.armes?.length || (camp && m.attaque !== (camp === 'attaque'))) continue;
    const a = (agents[m.operateur] ||= { armes: {}, ensemble: new Set() });
    for (const x of m.armes.filter((z) => !z.secondaire)) {
      const y = (a.armes[x.nom] ||= { nom: x.nom, manches: 0, kills: 0, degats: 0 });
      y.manches++; y.degats += x.degats;
      y.kills += m.lieux.filter((k) => k.kill && k.arme === x.nom).length;
      for (const z of m.armes) if (z !== x) a.ensemble.add(`${x.nom}|${z.nom}`);
    }
  }
  const l = [];
  for (const [operateur, a] of Object.entries(agents)) {
    const toutes = Object.values(a.armes).filter((x) => x.manches >= 3).sort((x, y) => y.manches - x.manches), choix = [];
    for (const x of toutes) if (choix.every((y) => !a.ensemble.has(`${x.nom}|${y.nom}`))) choix.push(x);
    if (choix.length < 2) continue;
    const d = (x) => x.degats / x.manches, k = (x) => x.kills / x.manches;
    const surs = choix.filter((x) => x.manches >= 8).sort((x, y) => d(y) - d(x));
    const mieux = surs.length > 1 && d(surs[0]) >= 1.2 * d(surs[1]) && k(surs[0]) >= k(surs[1]) ? surs[0].nom : null;
    l.push({ operateur, manches: choix.reduce((t, x) => t + x.manches, 0), armes: choix.sort((x, y) => d(y) - d(x)), mieux });
  }
  return l.sort((a, b) => !!b.mieux - !!a.mieux || b.manches - a.manches);
}

export function conseilArmes(a) {
  if (!a) return null;
  if (a.recharge >= 6 && a.recharge / a.morts >= 0.13) return `${Math.round((100 * a.recharge) / a.morts)} % de tes morts arrivent pendant que tu recharges, contre ${100 * MOYENNES.recharge} % en moyenne : mets-toi à couvert avant, ou sors ton arme secondaire.`;
  const l = a.armes.filter((x) => x.kills + x.morts >= 15).map((x) => ({ x, t: x.kills / (x.kills + x.morts) })).sort((p, q) => q.t - p.t);
  if (l.length < 2 || l[0].t - l.at(-1).t < 0.15) return null;
  return `Tu gagnes bien plus de duels avec ${l[0].x.nom} qu'avec ${l.at(-1).x.nom}.`;
}

/** Ce qu'il faut retenir d'une partie : [{ texte, bien }], 4 bons points et 3 mauvais au plus. `manches` : r6_lieux de cette partie. */
export function retenir(manches) {
  const f = manches.map((m) => m.faits).filter(Boolean), l = manches.flatMap((m) => m.lieux || []), kills = l.filter((x) => x.kill), morts = l.filter((x) => !x.kill);
  const s = (n, un, des = `${un}s`) => `${n} ${n > 1 ? des : un}`, fois = (n) => (n > 1 ? ` ${n} fois` : '');
  const clutch = Math.max(0, ...f.filter((x) => x.clutch && x.gagnee).map((x) => x.clutch)), gros = Math.max(0, ...f.map((x) => x.kills));
  const premiers = f.filter((x) => x.premier === true).length, tombe = f.filter((x) => x.premier === false).length, venges = f.reduce((t, x) => t + x.venges, 0);
  const loin = Math.round(Math.max(0, ...kills.filter((x) => x.lui && !x.par).map((x) => Math.hypot(...[0, 1, 2].map((k) => x.moi[k] - x.lui[k])) / 10)));
  const armes = {};
  for (const x of kills) if (x.arme && !x.par) armes[x.arme] = (armes[x.arme] || 0) + 1;
  const [arme, avec] = Object.entries(armes).sort((a, b) => b[1] - a[1])[0] || [];
  const recharge = morts.filter((x) => x.recharge).length, muet = morts.filter((x) => x.balles === 0 && !x.par).length, flicks = kills.filter((x) => x.flick).length, seules = kills.filter((x) => x.seule).length;
  // Mesuré sur 224 manches : deux joueurs de plus, 93 % de gagnées ; deux de moins, 14 %
  const remontees = f.filter((x) => x.retard >= 2 && x.gagnee === true && !x.clutch).length, gachees = f.filter((x) => x.avance >= 2 && x.gagnee === false).length;
  const bien = [clutch && `Clutch 1 contre ${clutch}`, remontees && s(remontees, 'remontée à deux de moins', 'remontées à deux de moins'), gros >= 5 ? 'Ace' : gros >= 3 && `${gros} kills en une manche`, premiers && s(premiers, 'premier kill', 'premiers kills'), avec >= 3 && `${avec} kills au ${arme}`,
    venges >= 2 && `${venges} coéquipiers vengés`, flicks && s(flicks, 'flick'), seules && s(seules, 'tir parfait', 'tirs parfaits'), loin >= 20 && `Kill à ${loin} m`];
  // Tombé en premier une manche sur dix, une mort sur onze en rechargeant, une sur deux sans riposter : c'est normal
  const mal = [gachees && `Avance de deux joueurs perdue${fois(gachees)}`, tombe >= 2 && `Tombé en premier${fois(tombe)}`, recharge >= 2 && `Mort en rechargeant${fois(recharge)}`, muet >= 3 && muet >= morts.length * 0.6 && `${muet} morts sans riposter`];
  return [...bien.filter(Boolean).slice(0, 4).map((texte) => ({ texte, bien: true })), ...mal.filter(Boolean).map((texte) => ({ texte, bien: false }))];
}

// Ce qu'un objectif peut viser : la mesure, la moyenne des autres, le sens du progrès, et son poids dans le choix
const VISEES = [
  { genre: 'survie', moyenne: MOYENNES.survie, sens: 1, poids: 1, de: (m) => ({ v: m.filter((x) => !x.faits.mort).length, n: m.length }), dire: (x) => `Survivre à ${x} % des manches` },
  { genre: 'utiles', moyenne: MOYENNES.utiles, sens: 1, poids: 1, de: (m) => ({ v: m.filter(({ faits: f }) => f.kills || !f.mort || f.vengee).length, n: m.length }), dire: (x) => `Utile dans ${x} % des manches` },
  { genre: 'premier', moyenne: 0.09, sens: -1, poids: 0.7, de: (m) => ({ v: m.filter((x) => x.faits.premier === false).length, n: m.length }), si: (m) => m.filter((x) => x.faits.premier === false).length > m.filter((x) => x.faits.premier).length, dire: (x) => `Mort en premier : ${x} % au plus` },
  { genre: 'recharge', moyenne: MOYENNES.recharge, sens: -1, poids: 0.5, de: (m) => { const l = m.flatMap((x) => x.lieux).filter((x) => !x.kill); return { v: l.filter((x) => x.recharge).length, n: l.length }; }, dire: (x) => `Mort en rechargeant : ${x} % au plus` },
];
/** Objectif de la semaine : à mi-chemin entre toi (tes 200 dernières manches avant lundi) et la moyenne, sur ton point le plus faible.
 *  Il ne bouge donc pas de la semaine. null sans assez de manches, ou si rien n'est nettement sous la moyenne.
 *  { genre, texte, cible, avant, valeur (null si rien cette semaine), manches, part (0 à 1), fait } */
export function objectif(manches, lundiMs) {
  const l = manches.filter((m) => m.faits).sort((a, b) => b.date_ms - a.date_ms), avant = l.filter((m) => m.date_ms < lundiMs).slice(0, 200), semaine = l.filter((m) => m.date_ms >= lundiMs);
  if (avant.length < 40) return null;
  const taux = (g, m) => { const { v, n } = g.de(m); return n ? v / n : null; };
  const choix = VISEES.filter((g) => !g.si || g.si(avant)).map((g) => ({ g, v: taux(g, avant) })).filter((x) => x.v != null)
    .map((x) => ({ ...x, ecart: (x.g.sens * (x.g.moyenne - x.v)) / x.g.moyenne })).filter((x) => x.ecart >= 0.12).sort((a, b) => b.ecart * b.g.poids - a.ecart * a.g.poids)[0];
  if (!choix) return null;
  const { g, v } = choix, cible = Math[g.sens > 0 ? 'ceil' : 'floor'](50 * (v + g.moyenne)), t = taux(g, semaine), valeur = t == null ? null : Math.round(100 * t);
  const tenu = valeur != null && g.sens * (valeur - cible) >= 0;
  return { genre: g.genre, texte: g.dire(cible), cible, avant: Math.round(100 * v), valeur, manches: semaine.length, part: valeur == null ? 0 : tenu ? 1 : g.sens > 0 ? valeur / cible : cible / valeur, fait: tenu && semaine.length >= 15 };
}
