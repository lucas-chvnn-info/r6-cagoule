// vols.js : trajets des objets lancés (grenades, gadgets), lus dans le replay. `vol` : par 4, centième de seconde puis x, y, z en centimètres.

/** Heure où une grenade explose ou s'ouvre : lue dans le replay, sinon `delai` secondes après le lancer */
export const heureBoum = (g, delai) => (g.boum != null && g.boum >= g.t && g.boum - g.t < 8 ? g.boum : g.t + delai);

/** Place (mètres) de l'objet à `t` secondes ; null avant le lancer et une fois arrivé */
export function placeVol(vol, t) {
  const c = t * 100;
  if (!vol?.length || c < vol[0] || c >= vol[vol.length - 4]) return null;
  let i = 0;
  while (vol[i + 4] <= c) i += 4;
  const k = (c - vol[i]) / Math.max(1, vol[i + 4] - vol[i]);
  return [1, 2, 3].map((n) => (vol[i + n] + (vol[i + 4 + n] - vol[i + n]) * k) / 100);
}

/** Traînée derrière l'objet : ses places des `duree` dernières secondes, de la plus vieille à maintenant */
export function trainee(vol, t, duree = 0.4, pas = 8) {
  const l = [];
  for (let n = pas; n >= 0; n--) { const p = placeVol(vol, t - (duree * n) / pas); if (p) l.push(p); }
  return l;
}
