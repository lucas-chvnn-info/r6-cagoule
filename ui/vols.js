// vols.js : trajets des objets lancés (grenades, gadgets), lus dans le replay. `vol` : par 4, centième de seconde puis x, y, z en centimètres.

/** Moment du lâcher : premier déplacement à plus de 5 m/s (une grenade peut rester longtemps en main) ; null si l'objet ne vole pas */
export function lacher(vol) {
  for (let i = 4; i < (vol?.length || 0); i += 4) {
    const dt = Math.max(1, vol[i] - vol[i - 4]);
    if (dt < 20 && Math.hypot(vol[i + 1] - vol[i - 3], vol[i + 2] - vol[i - 2], vol[i + 3] - vol[i - 1]) / dt > 5) return vol[i - 4] / 100;
  }
  return null;
}

/** Heure où une grenade explose ou s'ouvre : lue dans le replay si elle suit le lâcher de près, sinon `delai` secondes après lui */
export function heureBoum(g, delai) {
  const de = lacher(g.vol) ?? g.t;
  return g.boum != null && g.boum >= g.t && g.boum - de < 7 ? g.boum : de + delai;
}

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
