// Ce qu'un joueur a en main dans un replay : arme, balles, rechargement.

/** Dernière suite de `pas` nombres dont le temps (centièmes de seconde) ne dépasse pas `t` : sa place, ou -1 */
function placeA(l, pas, t) {
  let a = 0, b = (l?.length || 0) / pas;
  while (a < b) { const m = (a + b) >> 1; if (l[m * pas] <= t * 100) a = m + 1; else b = m; }
  return (a - 1) * pas;
}

/**
 * Arme à `t` secondes, ou null si le replay ne l'a pas dit.
 * `main` : 2 principale, 3 secondaire, 0 rien, 1 et 4 gadgets ; `dessin` : l'arme à montrer (2 ou 3) ;
 * `range` : de 0 (levée) à 1 (rangée)
 */
export function armeA(j, t) {
  const a = j?.a, i = placeA(a, 2, t);
  if (!a?.length || i < 0) return null;
  const main = a[i + 1], arme = main === 2 || main === 3, dt = t - a[i] / 100;
  let dessin = main;
  for (let k = i; !(dessin === 2 || dessin === 3) && k >= 0; k -= 2) dessin = a[k + 1];
  const lisse = (x) => { const k = Math.max(0, Math.min(1, x)); return k * k * (3 - 2 * k); };
  return { main, dessin: dessin === 3 ? 3 : 2, range: arme ? 1 - lisse(dt / 0.28) : lisse(dt / 0.22) };
}

/** Balles de l'arme `k` (0 principale, 1 secondaire) à `t` : { chargeur, reserve, recharge }, `recharge` de 0 à 1 puis 0 */
export function ballesA(j, k, t) {
  const b = j?.b;
  for (let i = placeA(b, 5, t); i >= 0; i -= 5) {
    if (b[i + 1] !== k) continue;
    let recharge = 0;
    if (b[i + 4]) {
      let d = i, f = i;
      for (let x = i; x >= 0; x -= 5) if (b[x + 1] === k) { if (!b[x + 4]) break; d = x; }
      for (f = i; f < b.length && (b[f + 1] !== k || b[f + 4]); f += 5);
      const debut = b[d] / 100, fin = f < b.length ? b[f] / 100 : debut + 2.5;
      recharge = Math.max(0.01, Math.min(1, (t - debut) / Math.max(0.3, fin - debut)));
    }
    return { chargeur: b[i + 2], reserve: b[i + 3], recharge };
  }
  return null;
}
