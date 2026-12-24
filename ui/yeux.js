// À travers les yeux d'un joueur : où est sa tête et où il regarde, à partir de ses trajets et de ses tirs.

/** Hauteur des yeux d'un opérateur debout (m) */
export const OEIL = 1.62;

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
 * Regard vertical (radians). Le replay ne le donne pas : il est connu quand le joueur touche quelqu'un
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

/** Regard horizontal recentré sur la victime au moment du tir : l'écart du replay (quelques degrés) disparaît */
export function viser(cibles, t, regard) {
  let r = regard, fort = 0;
  for (const c of cibles) {
    const k = poids(t - c.t), e = Math.atan2(Math.sin(c.a - regard), Math.cos(c.a - regard));
    if (k > fort && Math.abs(e) < 0.35) { fort = k; r = regard + e * k; }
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
