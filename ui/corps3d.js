// Formes 3D des personnages : opérateur avec son arme, et l'arme vue à travers ses yeux.
// Sommets : x (devant), y (gauche), z (haut) en mètres, puis la normale ; sa longueur dit la matière :
// 1 = couleur du camp, 0,5 = équipement sombre, 0,25 = arme, 0,12 = gants (arme en main seulement).

const TENUE = 1, SOMBRE = 0.5, ARME = 0.25, GANT = 0.12;
const long = (v) => Math.hypot(...v) || 1;
const unite = (v) => { const n = long(v); return v.map((x) => x / n); };
const croix = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];

/** Membre arrondi de a à b, rayons ra et rb ; `plat` écrase l'épaisseur devant-derrière */
function capsule(o, a, b, ra, rb, matiere, plat = 1, N = 12) {
  const axe = unite(b.map((x, i) => x - a[i])), u = unite(croix(axe, Math.abs(axe[0]) > 0.9 ? [0, 1, 0] : [1, 0, 0])), v = croix(axe, u), L = long(b.map((x, i) => x - a[i]));
  const anneaux = [];
  for (let i = 0; i <= 3; i++) { const t = -Math.PI / 2 + (i / 3) * (Math.PI / 2); anneaux.push([Math.sin(t) * ra, Math.cos(t) * ra]); }
  for (let i = 0; i <= 3; i++) { const t = (i / 3) * (Math.PI / 2); anneaux.push([L + Math.sin(t) * rb, Math.cos(t) * rb]); }
  const s = ([h, r], k) => {
    const c = Math.cos((k / N) * 2 * Math.PI) * r, d = Math.sin((k / N) * 2 * Math.PI) * r;
    const e = [0, 1, 2].map((i) => u[i] * c + v[i] * d);
    e[0] *= plat;
    return [0, 1, 2].map((i) => a[i] + axe[i] * h + e[i]);
  };
  for (let i = 0; i < anneaux.length - 1; i++) for (let k = 0; k < N; k++) {
    const p = [s(anneaux[i], k), s(anneaux[i], k + 1), s(anneaux[i + 1], k + 1), s(anneaux[i + 1], k)];
    const cote = (q, h) => { const c = [0, 1, 2].map((j) => a[j] + axe[j] * Math.min(L, Math.max(0, h))); return unite(q.map((x, j) => x - c[j])).map((x) => x * matiere); };
    const n = [cote(p[0], anneaux[i][0]), cote(p[1], anneaux[i][0]), cote(p[2], anneaux[i + 1][0]), cote(p[3], anneaux[i + 1][0])];
    for (const j of [0, 1, 2, 0, 2, 3]) o.push(...p[j], ...n[j]);
  }
}
/** Boîte droite : centre, dimensions */
function boite(o, [x, y, z], [l, w, h], matiere) {
  const f = [[[1, 0, 0], [0, 1, 0], [0, 0, 1]], [[-1, 0, 0], [0, 1, 0], [0, 0, 1]], [[0, 1, 0], [1, 0, 0], [0, 0, 1]], [[0, -1, 0], [1, 0, 0], [0, 0, 1]], [[0, 0, 1], [1, 0, 0], [0, 1, 0]], [[0, 0, -1], [1, 0, 0], [0, 1, 0]]];
  for (const [n, u, v] of f) for (const [a, b] of [[-1, -1], [1, -1], [1, 1], [-1, -1], [1, 1], [-1, 1]])
    o.push(x + ((n[0] + u[0] * a + v[0] * b) * l) / 2, y + ((n[1] + u[1] * a + v[1] * b) * w) / 2, z + ((n[2] + u[2] * a + v[2] * b) * h) / 2, ...n.map((c) => c * matiere));
}

/** Contour arrondi : N points [y, z] autour de (cy, cz) */
const arrondi = (cy, cz, l, h, N = 40, n = 5) => Array.from({ length: N }, (_, i) => { const a = (i / N) * 2 * Math.PI, c = Math.cos(a), s = Math.sin(a); return [cy + Math.sign(c) * Math.abs(c) ** (2 / n) * l, cz + Math.sign(s) * Math.abs(s) ** (2 / n) * h]; });
/** Cadre ouvert entre deux contours, de x0 à x1 : on voit au travers */
function cadre(o, dehors, dedans, x0, x1, matiere) {
  const face = (p, n) => { for (const j of [0, 1, 2, 0, 2, 3]) o.push(...p[j], ...n.map((c) => c * matiere)); };
  dehors.forEach((a, i) => {
    const k = (i + 1) % dehors.length, b = dehors[k], c = dedans[k], d = dedans[i], n = unite([0, b[1] - a[1], a[0] - b[0]]), m = unite([0, d[1] - c[1], c[0] - d[0]]);
    face([[x0, ...a], [x0, ...b], [x0, ...c], [x0, ...d]], [-1, 0, 0]);
    face([[x1, ...a], [x1, ...b], [x1, ...c], [x1, ...d]], [1, 0, 0]);
    face([[x0, ...a], [x1, ...a], [x1, ...b], [x0, ...b]], n);
    face([[x0, ...d], [x1, ...d], [x1, ...c], [x0, ...c]], m);
  });
}
/** Centre de la vitre du viseur, au-dessus de l'axe de l'arme (mètres) */
export const VITRE = 0.102;
/** Viseur holographique : capot épais, fenêtre large, boîtier vissé */
function holographique(o, [x, y, z]) {
  cadre(o, arrondi(y, z + 0.098, 0.038, 0.04), arrondi(y, z + VITRE, 0.0275, 0.0235), x, x + 0.045, SOMBRE);
  cadre(o, arrondi(y, z + VITRE, 0.031, 0.027), arrondi(y, z + VITRE, 0.0265, 0.0225), x - 0.004, x + 0.002, ARME);
  boite(o, [x + 0.045, y, z + 0.053], [0.1, 0.078, 0.03], SOMBRE);
  boite(o, [x + 0.04, y, z + 0.03], [0.085, 0.066, 0.034], SOMBRE);
  boite(o, [x + 0.03, y + 0.042, z + 0.052], [0.05, 0.01, 0.02], ARME);
  for (const c of [-1, 1]) {
    boite(o, [x + 0.02, y + c * 0.037, z + 0.075], [0.04, 0.008, 0.045], SOMBRE);
    capsule(o, [x - 0.006, y + c * 0.026, z + 0.055], [x - 0.003, y + c * 0.026, z + 0.055], 0.0038, 0.0042, ARME, 1, 12);
    capsule(o, [x - 0.004, y + c * 0.022, z + 0.03], [x - 0.001, y + c * 0.022, z + 0.03], 0.0036, 0.004, ARME, 1, 12);
  }
}

/** Fusil d'assaut, crosse à l'origine, canon vers l'avant ; `fin` : détails visibles de près */
function fusil(o, [x, y, z], fin = false) {
  const N = fin ? 14 : 8;
  // Crosse, boîtier en deux parties, poignée, chargeur courbé
  boite(o, [x + 0.05, y, z - 0.015], [0.16, 0.03, 0.05], SOMBRE);
  boite(o, [x - 0.02, y, z - 0.035], [0.03, 0.036, 0.125], SOMBRE);
  capsule(o, [x + 0.1, y, z + 0.005], [x + 0.2, y, z + 0.005], 0.016, 0.016, ARME, 1, N);
  boite(o, [x + 0.31, y, z + 0.012], [0.25, 0.042, 0.042], ARME);
  boite(o, [x + 0.3, y, z - 0.026], [0.2, 0.036, 0.04], SOMBRE);
  capsule(o, [x + 0.235, y, z - 0.045], [x + 0.205, y, z - 0.125], 0.02, 0.022, SOMBRE, 1, N);
  capsule(o, [x + 0.335, y, z - 0.05], [x + 0.35, y, z - 0.12], 0.024, 0.024, SOMBRE, 1, N);
  capsule(o, [x + 0.35, y, z - 0.12], [x + 0.38, y, z - 0.19], 0.024, 0.025, SOMBRE, 1, N);
  // Garde-main, rail, canon et frein de bouche
  capsule(o, [x + 0.44, y, z + 0.006], [x + 0.66, y, z + 0.006], 0.029, 0.026, SOMBRE, 1, N);
  capsule(o, [x + 0.66, y, z + 0.008], [x + 0.8, y, z + 0.008], 0.0095, 0.0095, ARME, 1, N);
  capsule(o, [x + 0.79, y, z + 0.008], [x + 0.84, y, z + 0.008], 0.0155, 0.0155, SOMBRE, 1, N);
  if (!fin) { boite(o, [x + 0.31, y, z + 0.06], [0.08, 0.036, 0.05], SOMBRE); return; }
  for (let k = 0; k < 15; k++) boite(o, [x + 0.2 + k * 0.031, y, z + 0.039], [0.017, 0.022, 0.01], SOMBRE);
  boite(o, [x + 0.3, y - 0.0225, z + 0.012], [0.07, 0.003, 0.02], SOMBRE);
  holographique(o, [x + 0.3, y, z]);
}

/** Opérateur debout, arme en main, tourné vers +x */
export function operateur() {
  const o = [];
  for (const c of [-1, 1]) {
    const pied = 0.11 * c, avance = c > 0 ? 0.07 : -0.07;
    capsule(o, [avance, pied, 0.09], [avance * 0.6, pied * 0.95, 0.5], 0.062, 0.078, TENUE);
    capsule(o, [avance * 0.6, pied * 0.95, 0.5], [0, pied * 0.85, 0.92], 0.085, 0.105, TENUE);
    capsule(o, [avance - 0.05, pied, 0.05], [avance + 0.13, pied * 1.1, 0.045], 0.05, 0.043, SOMBRE);
    capsule(o, [avance * 0.6 + 0.05, pied * 0.95, 0.49], [avance * 0.6 + 0.055, pied * 0.95, 0.55], 0.058, 0.055, SOMBRE);
  }
  capsule(o, [0, 0, 0.94], [0.01, 0, 1.08], 0.165, 0.17, SOMBRE, 0.72);
  capsule(o, [0.01, 0, 1.1], [0.02, 0, 1.36], 0.175, 0.2, TENUE, 0.68);
  // Gilet, poches et sac
  boite(o, [0.03, 0, 1.24], [0.29, 0.31, 0.32], SOMBRE);
  for (const y of [-0.1, 0, 0.1]) boite(o, [0.19, y, 1.13], [0.06, 0.08, 0.12], SOMBRE);
  boite(o, [-0.17, 0, 1.25], [0.12, 0.26, 0.3], SOMBRE);
  // Tête, visière et casque
  capsule(o, [0.03, 0, 1.46], [0.04, 0, 1.52], 0.062, 0.062, SOMBRE);
  capsule(o, [0.045, 0, 1.6], [0.04, 0, 1.66], 0.098, 0.102, SOMBRE);
  capsule(o, [0.02, 0, 1.68], [0.015, 0, 1.7], 0.13, 0.125, TENUE);
  boite(o, [0.125, 0, 1.64], [0.05, 0.16, 0.055], ARME);
  for (const y of [-0.115, 0.115]) capsule(o, [0.02, y, 1.62], [0.02, y * 1.06, 1.62], 0.045, 0.04, SOMBRE, 1, 8);
  // Bras : la main droite à la poignée, la gauche sous le canon
  const epaule = (c) => [0.02, 0.21 * c, 1.39], D = [0.33, -0.07, 1.33], G = [0.6, -0.03, 1.38];
  for (const [e, coude, main] of [[epaule(-1), [0.13, -0.27, 1.17], D], [epaule(1), [0.28, 0.2, 1.2], G]]) {
    capsule(o, e, coude, 0.075, 0.058, TENUE);
    capsule(o, coude, main, 0.055, 0.04, TENUE);
    capsule(o, main, [main[0] + 0.05, main[1], main[2] + 0.02], 0.042, 0.038, SOMBRE, 1, 8);
  }
  fusil(o, [0.13, -0.07, 1.42]);
  return new Float32Array(o);
}

/** Corps au sol : l'opérateur couché sur le dos, sans son arme en main */
export function couche(debout) {
  const o = new Float32Array(debout.length);
  for (let i = 0; i < o.length; i += 6) { o[i] = debout[i + 2] - 0.85; o[i + 1] = debout[i + 1]; o[i + 2] = Math.max(0.02, debout[i] * 0.55 + 0.17); o[i + 3] = debout[i + 5]; o[i + 4] = debout[i + 4]; o[i + 5] = debout[i + 3]; }
  return o;
}

/** Hauteur des organes de visée du pistolet, au-dessus de son axe (mètres) */
export const HAUSSE = 0.036;
/** Pistolet tenu à deux mains, vu à travers les yeux */
export function pistoletEnMain() {
  const o = [], x = 0.4, y = -0.115, z = -0.155;
  // Culasse striée, carcasse, canon, pontet, poignée
  boite(o, [x + 0.085, y, z + 0.014], [0.19, 0.027, 0.028], ARME);
  for (let k = 0; k < 6; k++) boite(o, [x + 0.003 + k * 0.007, y, z + 0.014], [0.003, 0.029, 0.022], SOMBRE);
  boite(o, [x + 0.085, y, z - 0.009], [0.165, 0.025, 0.02], SOMBRE);
  capsule(o, [x + 0.17, y, z + 0.014], [x + 0.186, y, z + 0.014], 0.0075, 0.0075, SOMBRE, 1, 12);
  boite(o, [x + 0.075, y, z - 0.044], [0.05, 0.009, 0.004], SOMBRE);
  boite(o, [x + 0.1, y, z - 0.031], [0.004, 0.009, 0.028], SOMBRE);
  capsule(o, [x + 0.028, y, z - 0.015], [x + 0.002, y, z - 0.105], 0.0165, 0.0185, SOMBRE, 1, 14);
  for (const c of [-1, 1]) boite(o, [x + 0.002, y + c * 0.0075, z + 0.031], [0.008, 0.006, 0.01], SOMBRE);
  boite(o, [x + 0.168, y, z + 0.031], [0.008, 0.0042, 0.01], ARME);
  // Deux avant-bras qui se rejoignent, mains serrées sur la poignée
  capsule(o, [0.04, -0.33, -0.42], [x - 0.055, y - 0.035, z - 0.09], 0.052, 0.035, TENUE, 1, 18);
  capsule(o, [x - 0.055, y - 0.032, z - 0.088], [x + 0.01, y - 0.012, z - 0.045], 0.035, 0.03, GANT, 1, 16);
  capsule(o, [0.08, 0.2, -0.44], [x - 0.03, y + 0.06, z - 0.105], 0.053, 0.035, TENUE, 1, 18);
  capsule(o, [x - 0.03, y + 0.057, z - 0.103], [x + 0.03, y + 0.026, z - 0.062], 0.034, 0.028, GANT, 1, 16);
  for (let k = 0; k < 4; k++) capsule(o, [x + 0.05, y + 0.028, z - 0.034 - k * 0.0195], [x + 0.046, y - 0.026, z - 0.036 - k * 0.0195], 0.0108, 0.0098, GANT, 1, 10);
  capsule(o, [x + 0.01, y + 0.021, z - 0.012], [x + 0.07, y + 0.019, z - 0.004], 0.0098, 0.0085, GANT, 1, 10);
  return new Float32Array(o);
}

/** Arme et avant-bras vus à travers les yeux (origine : l'œil, x devant) */
export function armeEnMain() {
  const o = [], y = -0.115, z = -0.155;
  fusil(o, [0.12, y, z], true);
  // Main droite sur la poignée, main gauche sous le garde-main : manche, poignet, gant, doigts
  capsule(o, [0.02, -0.3, -0.42], [0.25, y - 0.03, z - 0.135], 0.052, 0.036, TENUE, 1, 18);
  capsule(o, [0.24, y - 0.032, z - 0.14], [0.3, y - 0.018, z - 0.1], 0.038, 0.034, GANT, 1, 16);
  capsule(o, [0.3, y - 0.02, z - 0.1], [0.335, y - 0.012, z - 0.07], 0.031, 0.026, GANT, 1, 16);
  for (let k = 0; k < 3; k++) capsule(o, [0.355, y - 0.03, z - 0.068 - k * 0.021], [0.37, y + 0.018, z - 0.07 - k * 0.021], 0.0115, 0.0105, GANT, 1, 10);
  capsule(o, [0.14, 0.19, -0.46], [0.53, y + 0.062, z - 0.085], 0.055, 0.036, TENUE, 1, 18);
  capsule(o, [0.52, y + 0.064, z - 0.085], [0.6, y + 0.04, z - 0.052], 0.035, 0.029, GANT, 1, 16);
  capsule(o, [0.6, y + 0.038, z - 0.046], [0.665, y + 0.024, z - 0.036], 0.027, 0.022, GANT, 1, 16);
  for (let k = 0; k < 4; k++) capsule(o, [0.596 + k * 0.024, y + 0.036, z - 0.012], [0.602 + k * 0.024, y - 0.026, z - 0.026], 0.0104, 0.0092, GANT, 1, 10);
  capsule(o, [0.575, y + 0.042, z - 0.012], [0.635, y + 0.036, z + 0.016], 0.0108, 0.0092, GANT, 1, 10);
  return new Float32Array(o);
}
