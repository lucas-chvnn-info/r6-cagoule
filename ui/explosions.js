// explosions.js : charges de brèche et grenades à impact, à l'heure où leur mur s'ouvre (boule de feu, éclats, poussière) ;
// nuages des fumigènes ; et gaz, flammes et essaims, à l'heure et sous la forme lues dans le replay.
import { BRECHES } from './carte3d.js';
import { heureBoum, interceptee } from './vols.js';

// Grenades et pièges : [délai si l'heure n'est pas lue (null : rien sans elle), force, genre]
const GRENADES = { 'C4': [null, 1], 'Claymore': [null, 0.8], 'Piège EDD': [null, 0.6], 'Charge à fragmentation': [null, 0.9], 'Volcán': [null, 0.9], 'Mine Grzmot': [null, 0.4, 'eclair'], 'Candela': [null, 0.45, 'eclair'], 'Grenade KS79 Lifeline': [null, 0.55], 'Grenade à fragmentation': [3.4, 0.95], 'Grenade incapacitante': [2.3, 0.45, 'eclair'], 'Grenade IEM': [1, 0.35, 'iem'] };

export const DUREE = 2.4;

/** [{ t, x, y, z, force }] dans l'ordre (mètres, secondes ; force 0,5 à 1) ; deux charges posées ensemble n'en font qu'une */
export function explosionsDe(gadgets) {
  const out = [];
  for (const g of gadgets || []) {
    const b = BRECHES[g.nom], n = GRENADES[g.nom];
    // Interceptée : une étincelle, sans explosion
    if (interceptee(g) && g.fin) { out.push({ t: g.fini, x: g.fin[0] / 10, y: g.fin[1] / 10, z: g.fin[2] / 10, force: 0.15, genre: 'stop' }); continue; }
    if (!(b || n) || !g.fin || !(g.fin[0] || g.fin[1])) continue;
    if (n?.[0] === null && g.boum == null) continue;
    const e = { t: heureBoum(g, b ? b[2] : n[0]), x: g.fin[0] / 10, y: g.fin[1] / 10, z: g.fin[2] / 10, force: b ? Math.min(1, b[0] / 1.15) : n[1] };
    if (e.t === Infinity) continue;
    if (n?.[2]) e.genre = n[2];
    if (!out.some((o) => Math.abs(o.t - e.t) < 0.3 && Math.hypot(o.x - e.x, o.y - e.y, o.z - e.z) < 1)) out.push(e);
  }
  return out.sort((a, b) => a.t - b.t);
}

const hasard = (n) => { const x = Math.sin(n * 127.1 + 3.7) * 43758.5453; return x - Math.floor(x); };

// Fumigènes : [secondes entre le lancer et l'ouverture, durée du nuage].
const FUMEES = { 'Grenade fumigène': [2.5, 10], 'Carreau fumigène': [0.6, 10] };
const RAYON = 2.5;

/** [{ t, fin, x, y, z }] : le nuage s'ouvre à `t` et se dissipe à `fin` */
export function fumeesDe(gadgets) {
  return (gadgets || []).filter((g) => FUMEES[g.nom] && heureBoum(g, 1) < Infinity && g.fin && (g.fin[0] || g.fin[1])).map((g) => { const t = heureBoum(g, FUMEES[g.nom][0]); return { t, fin: t + FUMEES[g.nom][1], x: g.fin[0] / 10, y: g.fin[1] / 10, z: g.fin[2] / 10 }; });
}

/** Volutes d'un nuage : [dx, dy, dz, rayon, gris], arrêtées par les murs. `libre(angle)` : mètres libres dans cette direction */
export function volutes(libre) {
  return Array.from({ length: 34 }, (_, n) => {
    const a = n * 2.39996, r = 0.55 + 0.5 * hasard(n + 200), loin = Math.max(0, Math.min(RAYON * Math.sqrt((n + 0.5) / 34), libre(a) - r * 0.8)), haut = 0.35 + hasard(n + 220) * 1.7 * (1 - 0.35 * (loin / RAYON));
    return [Math.cos(a) * loin, Math.sin(a) * loin, haut, r, 0.5 + 0.13 * hasard(n + 240) + 0.09 * haut];
  });
}

/** Triangles d'un nuage de fumée à `t` secondes, des volutes les plus lointaines aux plus proches */
export function dessinerFumee(tri, f, l, z, t, oeil) {
  if (t < f.t || t > f.fin) return;
  const ouvre = Math.min(1, (t - f.t) / 1.1), k = Math.min(1, (f.fin - t) / 2) * ouvre, g = 0.35 + 0.65 * (1 - (1 - ouvre) ** 2);
  const p = l.map((v, n) => { const c = [f.x + v[0] * g + Math.sin(t * 0.5 + n) * 0.07, f.y + v[1] * g + Math.cos(t * 0.45 + n * 2) * 0.07, z + v[2] * g + Math.sin(t * 0.6 + n * 3) * 0.05]; return { c, v, d: Math.hypot(c[0] - oeil[0], c[1] - oeil[1], c[2] - oeil[2]) }; }).sort((a, b) => b.d - a.d);
  for (const { c, v, d } of p) {
    const a = 0.62 * k * Math.min(1, Math.max(0, (d - 0.25) / 0.6)), gris = [v[4], v[4] * 1.01, v[4] * 1.04];
    disque(tri, repere(c, oeil), c, v[3] * (0.8 + 0.35 * g), [...gris, a], [...gris, 0], a * 0.8);
  }
}

// Effets lus dans le replay : genre, rayon, volutes si le jeu donne peu de points
const EFFETS = { 'Grenade à gaz': ['gaz', 2.8], 'Shumikha': ['feu', 1.7], 'Carreau asphyxiant': ['feu', 2.4], 'Ruche Kawan': ['essaim', 3] };

/** [{ genre, t, fin, x, y, z, l }] : `l`, volutes placées sur les points du volume que le jeu a rempli */
export function effetsDe(effets) {
  return (effets || []).filter((e) => EFFETS[e.nom]).map((e) => {
    const [genre, rayon] = EFFETS[e.nom], n = Math.floor(e.points.length / 3), garde = Math.min(genre === 'feu' ? 26 : 38, n), l = [];
    for (let k = 0; k < garde; k++) {
      const i = Math.floor(((k + 0.5) * n) / garde) * 3, h = (q) => hasard(k * 7 + q);
      l.push([e.points[i] / 10 + (h(1) - 0.5) * 0.4, e.points[i + 1] / 10 + (h(2) - 0.5) * 0.4, e.points[i + 2] / 10, 0.6 + 0.35 * h(3), h(4)]);
    }
    return { genre, rayon, nom: e.nom, joueur: e.joueur, t: e.t, fin: e.fin, x: e.ici[0] / 10, y: e.ici[1] / 10, z: e.ici[2] / 10, l };
  });
}

/** Volutes de secours, sur un disque arrêté par les murs, quand le jeu donne trop peu de points */
export function etaler(f, libre) {
  for (let n = 0; f.l.length < 18; n++) {
    const a = n * 2.39996, loin = Math.max(0, Math.min(f.rayon * Math.sqrt((n + 0.5) / 18), libre(a) - 0.4));
    f.l.push([Math.cos(a) * loin, Math.sin(a) * loin, 0.1, 0.55 + 0.3 * hasard(n + 300), hasard(n + 320)]);
  }
  return f;
}

/** Triangles d'un effet à `t` secondes ; `z` : hauteur affichée de son centre */
export function dessinerEffet(tri, f, z, t, oeil) {
  if (t < f.t || t > f.fin) return;
  const k = Math.min(1, (t - f.t) / 0.7) * Math.min(1, (f.fin - t) / 1.2), g = 0.4 + 0.6 * Math.min(1, (t - f.t) / 0.7);
  const p = f.l.map((v, n) => { const w = f.genre === 'essaim' ? 0.22 : 0.08, c = [f.x + v[0] * g + Math.sin(t * 0.7 + n) * w, f.y + v[1] * g + Math.cos(t * 0.6 + n * 2) * w, z + v[2] * g]; return { c, v, n, d: Math.hypot(c[0] - oeil[0], c[1] - oeil[1], c[2] - oeil[2]) }; }).sort((a, b) => b.d - a.d);
  for (const { c, v, n, d } of p) {
    const pres = k * Math.min(1, Math.max(0, (d - 0.25) / 0.6)), vers = repere(c, oeil);
    if (f.genre === 'gaz') {
      const o = 0.75 + 0.25 * v[4], a = 0.42 * pres;
      disque(tri, vers, c, v[3] * 1.15, [0.66 * o, 0.7 * o, 0.24 * o, a], [0.5 * o, 0.56 * o, 0.18 * o, 0], a * 0.8);
    } else if (f.genre === 'feu') {
      // Langues de feu au sol, qui montent et s'effilent
      const sol = c[2] - v[2] * g;
      for (let q = 0; q < 3; q++) {
        const m = (t * (1.1 + 0.5 * v[4]) + q / 3 + v[4]) % 1, r = v[3] * (0.62 - 0.42 * m), u = [c[0] + Math.sin(t * 5 + n + q) * 0.07 * m, c[1] + Math.cos(t * 4 + n * 2) * 0.07 * m, sol + 0.08 + m * 0.85];
        disque(tri, vers, u, r, [1, 0.8 - 0.45 * m, 0.3 - 0.25 * m, 0.6 * pres * (1 - m)], [0.95, 0.25, 0.03, 0]);
      }
    } else {
      disque(tri, vers, c, v[3], [0.12, 0.13, 0.15, 0.13 * pres], [0.12, 0.13, 0.15, 0]);
      for (let q = 0; q < 7; q++) {
        const h = (x) => hasard(n * 31 + q * 5 + x), a = t * (2 + 3 * h(1)) + h(2) * 6.28, r = 0.15 + 0.4 * h(3), u = [c[0] + Math.cos(a) * r, c[1] + Math.sin(a) * r, c[2] + Math.sin(a * 1.7) * 0.35 + h(4) * 0.4];
        disque(tri, vers, u, 0.028, [0.95, 0.72, 0.2, 0.95 * pres], [0.4, 0.28, 0.05, 0.3 * pres]);
      }
    }
  }
}

/** Droite et haut d'un disque tourné vers l'œil */
function repere(c, oeil) {
  const v = [c[0] - oeil[0], c[1] - oeil[1], c[2] - oeil[2]], d = Math.hypot(...v) || 1, plat = Math.hypot(v[0], v[1]) || 1e-3;
  return [[v[1] / plat, -v[0] / plat, 0], [(-v[2] * v[0]) / plat / d, (-v[2] * v[1]) / plat / d, plat / d]];
}
/** Disque de couleur `c` au centre, `bord` au bord ; `coeur` : opacité à mi-rayon, pour un nuage plus plein */
function disque(tri, [dr, ha], [cx, cy, cz], r, c, bord, coeur = null) {
  const p = (n, r) => { const a = (n / 12) * 6.2832, s = Math.sin(a) * r, k = Math.cos(a) * r; return [cx + dr[0] * k + ha[0] * s, cy + dr[1] * k + ha[1] * s, cz + ha[2] * s]; };
  for (let n = 0; n < 12; n++) {
    if (coeur == null) { tri.push(cx, cy, cz, ...c, ...p(n, r), ...bord, ...p(n + 1, r), ...bord); continue; }
    const m = [c[0], c[1], c[2], coeur], [a, b, d, e] = [p(n, r / 2), p(n + 1, r / 2), p(n, r), p(n + 1, r)];
    tri.push(cx, cy, cz, ...c, ...a, ...m, ...b, ...m, ...a, ...m, ...d, ...bord, ...e, ...bord, ...a, ...m, ...e, ...bord, ...b, ...m);
  }
}

/** Triangles d'une explosion vue de `oeil`, ajoutés à `tri` (x, y, z, r, v, b, a). `age` en secondes, `z` : hauteur affichée. */
export function dessinerExplosion(tri, ruban, x, z, age, oeil) {
  if (age < 0 || age > DUREE) return;
  // Disques tournés vers l'œil
  const vers = repere([x.x, x.y, z], oeil), d = Math.hypot(x.x - oeil[0], x.y - oeil[1], z - oeil[2]), rond = (cx, cy, cz, r, c, bord) => disque(tri, vers, [cx, cy, cz], r, c, bord);
  // Incapacitante et IEM : un éclair blanc ou bleu, sans feu ni poussière
  if (x.genre) {
    if (x.genre === 'stop') { if (age < 0.3) rond(x.x, x.y, z, 0.25 + 1.6 * age, [0.7, 0.9, 1, 1 - age / 0.3], [0.3, 0.6, 1, 0]); return; }
    const k = (1 - age / 0.45) ** 2, c = x.genre === 'iem' ? [0.35, 0.65, 1] : [1, 1, 1];
    if (age < 0.45) { rond(x.x, x.y, z, 2.6 + 3 * age, [...c, 0.55 * k], [...c, 0]); rond(x.x, x.y, z, 0.7 + 2 * age, [1, 1, 1, k], [...c, 0]); }
    return;
  }
  const f = x.force, pres = Math.min(1, Math.max(0, (d - 0.7) / 1.5));
  // Poussière : des volutes qui s'écartent, montent et s'effacent
  const reste = (1 - age / DUREE) ** 1.4 * Math.min(1, age * 7) * pres;
  for (let n = 0; n < 10; n++) {
    const a = hasard(n) * 6.2832, loin = (0.3 + hasard(n + 20) * 1.5) * f * Math.sqrt(age + 0.05), gris = 0.42 + hasard(n + 40) * 0.16;
    rond(x.x + Math.cos(a) * loin, x.y + Math.sin(a) * loin, z + (hasard(n + 60) - 0.35) * 0.9 * f + age * 0.18, (0.55 + 0.95 * Math.sqrt(age)) * (0.7 + 0.5 * hasard(n + 80)) * f, [gris, gris * 0.94, gris * 0.86, 0.5 * reste], [gris, gris * 0.94, gris * 0.86, 0]);
  }
  // Éclats, qui retombent
  if (age < 0.7) for (let n = 0; n < 14; n++) {
    const a = hasard(n + 100) * 6.2832, w = (3 + 6 * hasard(n + 120)) * f, m = 1 + 3 * hasard(n + 140), ou = (t) => [x.x + Math.cos(a) * w * t, x.y + Math.sin(a) * w * t, z + m * t - 4.9 * t * t], k = 1 - age / 0.7;
    ruban(ou(Math.max(0, age - 0.035)), ou(age), 0.018, [1, 0.6, 0.2, 0], [1, 0.8, 0.45, 0.9 * k]);
  }
  // Boule de feu
  if (age < 0.32) {
    const k = 1 - age / 0.32, r = (0.75 + 3.4 * age) * f;
    rond(x.x, x.y, z, r * 2.2, [1, 0.6, 0.2, 0.75 * k * pres], [1, 0.3, 0.05, 0]);
    for (let n = 0; n < 6; n++) { const a = hasard(n + 160) * 6.2832; rond(x.x + Math.cos(a) * r * 0.7, x.y + Math.sin(a) * r * 0.7, z + (hasard(n + 170) - 0.3) * r, r * (0.45 + 0.4 * hasard(n + 180)), [1, 0.72, 0.28, 0.85 * k], [0.95, 0.3, 0.05, 0]); }
    rond(x.x, x.y, z, r, [1, 0.95, 0.75, k], [1, 0.6, 0.15, 0]);
  }
}
