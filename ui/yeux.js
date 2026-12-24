// À travers les yeux d'un joueur : où est sa tête et où il regarde, à partir de ses trajets et de ses tirs.

/** Hauteur des yeux d'un opérateur debout (m) */
export const OEIL = 1.62;
/** Penché : décalage de la tête (m), bascule de la vue et de l'arme (radians), d'après de vrais clips */
export const PENCHE = 0.2, BASCULE = 0.21, BASCULE_ARME = 0.15;
/** De combien les yeux descendent, accroupi puis couché : mesuré sur les tirs à la tête de vraies parties */
export const ACCROUPI = 0.3, COUCHE = 1.15;

/** Regard horizontal lissé (degrés) : moyenne des directions autour de `t` (dixièmes de seconde) */
export function regardAt(p, t, etatJoueur, largeur = 1.6) {
  let x = 0, y = 0;
  for (let k = -3; k <= 3; k++) {
    const s = etatJoueur(p, t + (k / 3) * largeur);
    if (!s || s.r < 0) continue;
    const w = 1 - Math.abs(k) / 4.5, a = (s.r * Math.PI) / 180;
    x += Math.cos(a) * w; y += Math.sin(a) * w;
  }
  return x || y ? Math.atan2(y, x) : null;
}

/**
 * Regard vertical (radians) pour les manches rangées avant la 1.40, sans `r` : connu quand le joueur touche quelqu'un
 * (la balle part de ses yeux vers la victime) ; entre deux tirs, il revient à l'horizontale.
 * `cibles` : [{ t, dz, d }] en secondes et mètres, triées
 */
const poids = (e) => { const w = e < 0 ? Math.max(0, 1 + e / 0.7) : Math.max(0, 1 - e / 0.9); return w * w * (3 - 2 * w); };
export function tangage(cibles, t) {
  let v = 0;
  for (const c of cibles) {
    const k = poids(t - c.t), a = Math.atan2(c.dz, Math.max(1, c.d));
    if (Math.abs(a * k) > Math.abs(v)) v = a * k;
  }
  return Math.max(-0.9, Math.min(0.9, v));
}

/**
 * Regard lu dans le replay (manches rangées depuis la 1.40) à `t` secondes : { a, p } en radians, `vise` de 0 à 1.
 * `r` : suites de 4 nombres (centièmes de seconde, cap et hauteur en dixièmes de degré, tenue : 0 debout, 1 accroupi, 2 couché, + 4 arme épaulée, + 8 penché à gauche, + 16 à droite)
 * `accroupi` et `couche` de 0 à 1, `bas` : de combien les yeux descendent
 */
export function regardLu(r, t) {
  const n = (r?.length || 0) / 4, c = t * 100;
  if (!n || c < r[0] - 50) return null;
  let a = 0, b = n - 1;
  while (a < b) { const m = (a + b + 1) >> 1; if (r[m * 4] <= c) a = m; else b = m - 1; }
  const i = a * 4, j = Math.min(i + 4, r.length - 4), rad = Math.PI / 1800;
  // Un joueur immobile n'est noté que toutes les 1,5 s : son regard tourne juste avant le point suivant, pas pendant tout ce temps
  const dt = r[j] - r[i], k = dt > 0 ? Math.max(0, Math.min(1, dt <= 30 ? (c - r[i]) / dt : 1 - (r[j] - c) / 12)) : 0;
  const tourne = ((r[j + 1] - r[i + 1] + 5400) % 3600) - 1800;
  const passe = (f) => { const x = f(r[i + 3]); return x + (f(r[j + 3]) - x) * k; }, accroupi = passe((x) => +((x & 3) === 1)), couche = passe((x) => +((x & 3) === 2));
  return { a: (r[i + 1] + tourne * k) * rad, p: (r[i + 2] + (r[j + 2] - r[i + 2]) * k) * rad, vise: passe((x) => +!!(x & 4)), penche: passe((x) => (x & 16 ? 1 : x & 8 ? -1 : 0)), accroupi, couche, bas: accroupi * ACCROUPI + couche * COUCHE };
}

/** Regard horizontal recentré sur la victime au moment du tir : l'écart du replay (quelques degrés) disparaît */
export function viser(cibles, t, regard, ecart = 0.35) {
  let r = regard, fort = 0;
  for (const c of cibles) {
    const k = poids(t - c.t), e = Math.atan2(Math.sin(c.a - regard), Math.cos(c.a - regard));
    if (k > fort && Math.abs(e) < ecart) { fort = k; r = regard + e * k; }
  }
  return r;
}

/** Coups portés par un joueur, vus de ses yeux : hauteur et distance de chaque victime */
export function ciblesDe(vue, pseudo, etatJoueur) {
  const trajet = (n) => vue.joueurs.find((j) => j.pseudo === n)?.p, moi = trajet(pseudo);
  if (!moi) return [];
  return (vue.coups || []).filter((c) => c.tireur === pseudo).map((c) => {
    const a = etatJoueur(moi, c.t * 10), b = trajet(c.victime) && etatJoueur(trajet(c.victime), c.t * 10);
    return a && b ? { t: c.t, dz: (b.z - a.z) / 10 + (c.tete || vue.morts.some((m) => m.victime === c.victime && m.headshot && Math.abs(m.t - c.t) < 0.3) ? 1.6 : 1.25) - OEIL, d: Math.hypot(b.x - a.x, b.y - a.y) / 10, a: Math.atan2(b.y - a.y, b.x - a.x) } : null;
  }).filter(Boolean).sort((a, b) => a.t - b.t);
}

/** Tirs d'un joueur dans les `duree` secondes avant `t`, du plus récent au plus ancien : leurs âges.
 *  `f` : suites de 2 nombres (centièmes de seconde, arme), triées */
export function tirsRecents(f, t, duree) {
  const c = t * 100, out = [];
  let a = 0, b = (f?.length || 0) / 2;
  while (a < b) { const m = (a + b) >> 1; if (f[m * 2] <= c) a = m + 1; else b = m; }
  for (let i = a - 1; i >= 0 && c - f[i * 2] <= duree * 100; i--) out.push((c - f[i * 2]) / 100);
  return out;
}
