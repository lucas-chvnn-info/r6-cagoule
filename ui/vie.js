// vie.js : les PV d'un joueur à un moment de la manche, lus dans le replay.

/** `serie` : suites de 3 nombres (centièmes de seconde, PV, 1 = à terre). Null pour une manche rangée avant la 1.42.
 *  `touche` : de 1 à 0 dans la demi-seconde qui suit une perte de PV */
export function vieA(serie, t) {
  if (!serie?.length) return null;
  const c = t * 100;
  let i = 0;
  while (i + 3 < serie.length && serie[i + 3] <= c) i += 3;
  const pv = serie[i + 1], perdu = i > 0 && pv < serie[i - 2];
  return { pv, max: Math.max(serie[1], pv), terre: serie[i + 2] === 1, touche: perdu ? Math.max(0, 1 - (c - serie[i]) / 50) : 0 };
}
