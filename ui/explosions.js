// explosions.js : charges de brèche et grenades à impact, à l'heure où leur mur s'ouvre. Boule de feu, éclats, puis poussière.
import { BRECHES } from './carte3d.js';

export const DUREE = 2.4;

/** [{ t, x, y, z, force }] dans l'ordre (mètres, secondes ; force 0,5 à 1) ; deux charges posées ensemble n'en font qu'une */
export function explosionsDe(gadgets) {
  const out = [];
  for (const g of gadgets || []) {
    const b = BRECHES[g.nom];
    if (!b || !g.fin || !(g.fin[0] || g.fin[1])) continue;
    const e = { t: g.t + b[2], x: g.fin[0] / 10, y: g.fin[1] / 10, z: g.fin[2] / 10, force: Math.min(1, b[0] / 1.15) };
    if (!out.some((o) => Math.abs(o.t - e.t) < 0.3 && Math.hypot(o.x - e.x, o.y - e.y, o.z - e.z) < 1)) out.push(e);
  }
  return out.sort((a, b) => a.t - b.t);
}

const hasard = (n) => { const x = Math.sin(n * 127.1 + 3.7) * 43758.5453; return x - Math.floor(x); };

/** Triangles d'une explosion vue de `oeil`, ajoutés à `tri` (x, y, z, r, v, b, a). `age` en secondes, `z` : hauteur affichée. */
export function dessinerExplosion(tri, ruban, x, z, age, oeil) {
  if (age < 0 || age > DUREE) return;
  // Disques tournés vers l'œil
  const v = [x.x - oeil[0], x.y - oeil[1], z - oeil[2]], d = Math.hypot(...v) || 1, plat = Math.hypot(v[0], v[1]) || 1e-3;
  const dr = [v[1] / plat, -v[0] / plat, 0], ha = [(-v[2] * v[0]) / plat / d, (-v[2] * v[1]) / plat / d, plat / d];
  const disque = (cx, cy, cz, r, c, bord) => {
    const p = (a) => { const s = Math.sin(a) * r, k = Math.cos(a) * r; return [cx + dr[0] * k + ha[0] * s, cy + dr[1] * k + ha[1] * s, cz + ha[2] * s]; };
    for (let n = 0; n < 12; n++) tri.push(cx, cy, cz, ...c, ...p((n / 12) * 6.2832), ...bord, ...p(((n + 1) / 12) * 6.2832), ...bord);
  };
  const f = x.force, pres = Math.min(1, Math.max(0, (d - 0.7) / 1.5));
  // Poussière : des volutes qui s'écartent, montent et s'effacent
  const reste = (1 - age / DUREE) ** 1.4 * Math.min(1, age * 7) * pres;
  for (let n = 0; n < 10; n++) {
    const a = hasard(n) * 6.2832, loin = (0.3 + hasard(n + 20) * 1.5) * f * Math.sqrt(age + 0.05), gris = 0.42 + hasard(n + 40) * 0.16;
    disque(x.x + Math.cos(a) * loin, x.y + Math.sin(a) * loin, z + (hasard(n + 60) - 0.35) * 0.9 * f + age * 0.18, (0.55 + 0.95 * Math.sqrt(age)) * (0.7 + 0.5 * hasard(n + 80)) * f, [gris, gris * 0.94, gris * 0.86, 0.5 * reste], [gris, gris * 0.94, gris * 0.86, 0]);
  }
  // Éclats, qui retombent
  if (age < 0.7) for (let n = 0; n < 14; n++) {
    const a = hasard(n + 100) * 6.2832, w = (3 + 6 * hasard(n + 120)) * f, m = 1 + 3 * hasard(n + 140), ou = (t) => [x.x + Math.cos(a) * w * t, x.y + Math.sin(a) * w * t, z + m * t - 4.9 * t * t], k = 1 - age / 0.7;
    ruban(ou(Math.max(0, age - 0.035)), ou(age), 0.018, [1, 0.6, 0.2, 0], [1, 0.8, 0.45, 0.9 * k]);
  }
  // Boule de feu
  if (age < 0.32) {
    const k = 1 - age / 0.32, r = (0.75 + 3.4 * age) * f;
    disque(x.x, x.y, z, r * 2.2, [1, 0.6, 0.2, 0.75 * k * pres], [1, 0.3, 0.05, 0]);
    for (let n = 0; n < 6; n++) { const a = hasard(n + 160) * 6.2832; disque(x.x + Math.cos(a) * r * 0.7, x.y + Math.sin(a) * r * 0.7, z + (hasard(n + 170) - 0.3) * r, r * (0.45 + 0.4 * hasard(n + 180)), [1, 0.72, 0.28, 0.85 * k], [0.95, 0.3, 0.05, 0]); }
    disque(x.x, x.y, z, r, [1, 0.95, 0.75, k], [1, 0.6, 0.15, 0]);
  }
}
