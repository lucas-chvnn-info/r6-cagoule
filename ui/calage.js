// Le décor colle-t-il aux joueurs ? Certaines maps existent en plusieurs versions, posées ailleurs dans le monde du jeu.
// Repère sûr : pendant la préparation, les défenseurs sont dans le bâtiment.

/** Étendue des murs, tous étages confondus : [x min, y min, x max, y max] en mètres */
function etendue(plan, decoder) {
  const b = [Infinity, Infinity, -Infinity, -Infinity];
  for (const n of plan.niveaux) {
    const [x0, y0, L, H] = n.zone || plan.zone, m = decoder(n.murs, plan.l * plan.h);
    for (let i = 0; i < m.length; i++) if (m[i]) {
      const x = x0 + ((i % plan.l) / plan.l) * L, y = y0 + H - (Math.floor(i / plan.l) / plan.h) * H;
      if (x < b[0]) b[0] = x;
      if (x > b[2]) b[2] = x;
      if (y < b[1]) b[1] = y;
      if (y > b[3]) b[3] = y;
    }
  }
  return b;
}

/** Vrai si l'équipe la plus présente dans le bâtiment pendant la préparation y passe au moins 60 % de son temps (sur 225 vraies manches : jamais moins de 89 %) */
export function decorColle(plan, vue, decoder) {
  if (plan.v !== 3) return true;
  const fin = (vue.chrono.find(([, v]) => v > 60)?.[0] ?? 0) * 10, parts = [[], []];
  const [a, b, c, d] = (plan.etendue ||= etendue(plan, decoder)), bas = plan.niveaux[0].z - 25, haut = plan.niveaux.at(-1).z + 45;
  for (const j of vue.joueurs) {
    let n = 0, dedans = 0;
    for (let i = 0; i < j.p.length && j.p[i] < fin; i += 5) {
      const [x, y, z] = [j.p[i + 1] / 10, j.p[i + 2] / 10, j.p[i + 3]];
      if (!x && !y) continue;
      n++;
      dedans += x > a - 1 && x < c + 1 && y > b - 1 && y < d + 1 && z > bas && z < haut;
    }
    if (n > 5) parts[j.equipe & 1].push(dedans / n);
  }
  // Trop peu de positions (replay commencé en cours de manche) : rien ne dit que le décor est faux
  if (parts[0].length + parts[1].length < 4) return true;
  return parts.some((p) => p.length && p.reduce((s, x) => s + x, 0) / p.length >= 0.6);
}

/** Secondes réelles de la manche → secondes de jeu : le chrono s'arrête un instant au passage à l'action et à la pose */
export function tempsDeJeu(reel, pauses = []) {
  let t = reel;
  for (const [e, perdu] of pauses || []) if (t > e) t = Math.max(e, t - perdu);
  return t;
}

/** Secondes de jeu → secondes réelles de la manche (l'inverse de tempsDeJeu) */
export const tempsReel = (t, pauses = []) => t + (pauses || []).reduce((s, [e, perdu]) => s + (t > e ? perdu : 0), 0);
