// La manche en 3D : maquette de la map (cartes/*.json), joueurs, gadgets, tirs et morts, en WebGL sans bibliothèque.
// Ne dessine que quand quelque chose bouge ; tout est libéré à la fermeture.

import { programmeGl } from './gl.js';
import { creerCarte, adoucir, contour } from './carte3d.js';
import { decorColle } from './calage.js';
import { operateur, couche, armeEnMain, pistoletEnMain, VITRE, HAUSSE } from './corps3d.js';
import { armeA, ballesA } from './arme.js';
import { ambianceDe, TON } from './ambiances.js';
import { vieA } from './vie.js';
import { creerFinesse } from './finesse.js';
import { impactsDe } from './tirs.js';
import { DUREE, dessinerEffet, dessinerExplosion, dessinerFumee, effetsDe, etaler, explosionsDe, fumeesDe, volutes } from './explosions.js';
import { interceptee, placeVol, trainee } from './vols.js';
import { regardAt, regardLu, tirsRecents, tangage, viser, ciblesDe, OEIL, COUCHE, PENCHE, BASCULE, BASCULE_ARME } from './yeux.js';

const escV = (t) => String(t ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
/** Nom de fichier d'une map dans cartes/ */
export const slug = (m) => (m || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

/** Maps qui ont leur décor dans cartes/ */
export const AVEC_DECOR = new Set(['bank', 'border', 'chalet', 'clubhouse', 'coastline', 'consulate', 'fortress', 'kafe', 'kanal', 'lair', 'nighthaven-labs', 'oregon', 'outback', 'villa']);

/* ---------- Matrices (colonnes d'abord, comme WebGL) ---------- */
export const mul = (a, b) => {
  const o = new Float32Array(16);
  for (let c = 0; c < 4; c++) for (let l = 0; l < 4; l++) o[c * 4 + l] = a[l] * b[c * 4] + a[4 + l] * b[c * 4 + 1] + a[8 + l] * b[c * 4 + 2] + a[12 + l] * b[c * 4 + 3];
  return o;
};
export const perspective = (fov, aspect, pres, loin) => {
  const f = 1 / Math.tan(fov / 2), d = 1 / (pres - loin);
  return new Float32Array([f / aspect, 0, 0, 0, 0, f, 0, 0, 0, 0, (loin + pres) * d, -1, 0, 0, 2 * loin * pres * d, 0]);
};
export const norme = (v) => { const n = Math.hypot(...v) || 1; return v.map((x) => x / n); };
export const croix = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
export const point = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const regarder = (oeil, cible, roulis = 0) => {
  const z = norme([oeil[0] - cible[0], oeil[1] - cible[1], oeil[2] - cible[2]]);
  const d = norme(croix([0, 0, 1], z)), h = croix(z, d), c = Math.cos(roulis), s = Math.sin(roulis);
  const x = d.map((v, i) => v * c - h[i] * s), y = h.map((v, i) => v * c + d[i] * s);
  return new Float32Array([x[0], y[0], z[0], 0, x[1], y[1], z[1], 0, x[2], y[2], z[2], 0, -point(x, oeil), -point(y, oeil), -point(z, oeil), 1]);
};

/* ---------- Maquette ---------- */
/** Plages (nombre de 0, nombre de 1, ...) en varints → une case par octet */
export function decoder(texte, taille) {
  const o = atob(texte), m = new Uint8Array(taille);
  let i = 0, p = 0, plein = 0;
  while (i < o.length) {
    let n = 0, d = 0, c;
    do { c = o.charCodeAt(i++); n += (c & 127) * 2 ** d; d += 7; } while (c & 128);
    if (plein) m.fill(1, p, p + n);
    p += n;
    plein ^= 1;
  }
  return m;
}

/** Map sans maquette : une ébauche tirée des trajets de la manche */
export function planDepuis(vue) {
  const pas = 2.5, pts = [];
  for (const j of vue.joueurs) for (let i = 5; i < j.p.length; i += 5) {
    const [t0, x0, y0, z0] = j.p.slice(i - 5, i), [t, x, y, z] = j.p.slice(i, i + 4);
    const d = Math.hypot(x - x0, y - y0);
    if (t - t0 > 16 || d > 30 || (!x && !y)) continue;
    for (let k = 0; k <= d; k += 1) pts.push([x0 + ((x - x0) * k) / (d || 1), y0 + ((y - y0) * k) / (d || 1), z0 + ((z - z0) * k) / (d || 1)]);
  }
  if (!pts.length) return null;
  // Niveaux : altitudes les plus fréquentes, espacées d'au moins 2 m
  const histo = new Map();
  for (const p of pts) { const k = Math.round(p[2] / 5) * 5; histo.set(k, (histo.get(k) || 0) + 1); }
  const niveaux = [];
  for (const [k, n] of [...histo].sort((a, b) => b[1] - a[1])) if (n > pts.length * 0.03 && niveaux.every((z) => Math.abs(z - k) >= 20)) niveaux.push(k);
  const min = (i) => pts.reduce((m, p) => Math.min(m, p[i]), 1e9), max = (i) => pts.reduce((m, p) => Math.max(m, p[i]), -1e9);
  const x0 = Math.floor(min(0) / pas) - 4, y0 = Math.floor(min(1) / pas) - 4, l = Math.ceil(max(0) / pas) - x0 + 5, h = Math.ceil(max(1) / pas) - y0 + 5;
  const couches = niveaux.sort((a, b) => a - b).map((z) => ({ z, type: 'sol', m: new Uint8Array(l * h) }));
  for (const p of pts) {
    const c = couches.reduce((m, k) => (Math.abs(k.z - p[2]) < Math.abs(m.z - p[2]) ? k : m), couches[0]);
    const x = Math.floor(p[0] / pas) - x0, y = Math.floor(p[1] / pas) - y0;
    for (let b = -2; b <= 2; b++) for (let a = -2; a <= 2; a++) if (a * a + b * b < 6) c.m[(y + b) * l + x + a] = 1;
  }
  return { pas, x0, y0, l, h, couches, ebauche: true };
}

const plans = new Map();
export async function chargerPlan(map, vue) {
  const nom = slug(map);
  if (nom && !plans.has(nom)) {
    const r = await fetch(`cartes/${nom}.json`).then((x) => (x.ok ? x.json() : null)).catch(() => null);
    if (r?.couches) r.couches.forEach((c) => (c.m = decoder(c.d, r.l * r.h)));
    if (r) r.nom = nom;
    plans.set(nom, r);
  }
  const plan = plans.get(nom);
  if (!plan || !vue?.joueurs) return plan || (vue ? planDepuis(vue) : null);
  // Décor qui ne colle pas aux joueurs (autre version de la map) : l'ébauche de la manche plutôt qu'un décor faux
  return decorColle(plan, vue, decoder) ? plan : planDepuis(vue);
}

/* ---------- Trajets ---------- */
/** À terre, un joueur rampe : le replay le dit par son état, pas par sa posture */
const aTerre = (lu, pv, t) => (lu && vieA(pv, t)?.terre ? { ...lu, accroupi: 0, couche: 1, vise: 0, bas: COUCHE } : lu);

/** Où est un joueur à `t` (dixièmes) : position lissée, regard, et depuis combien de temps on ne l'a plus vu */
export function etatJoueur(p, t) {
  const n = p.length / 5;
  if (!n || t < p[0]) return null;
  let a = 0, b = n - 1;
  while (a < b) { const m = (a + b + 1) >> 1; if (p[m * 5] <= t) a = m; else b = m - 1; }
  const i = a * 5, j = i + 5;
  if (j >= p.length) return { x: p[i + 1], y: p[i + 2], z: p[i + 3], r: p[i + 4], age: t - p[i] };
  const dt = p[j] - p[i], saut = Math.hypot(p[j + 1] - p[i + 1], p[j + 2] - p[i + 2]) > 12 + dt * 9;
  if (dt > 20 || saut) return { x: p[i + 1], y: p[i + 2], z: p[i + 3], r: p[i + 4], age: dt > 20 ? t - p[i] : 0 };
  const k = (t - p[i]) / dt, mix = (o) => p[i + o] + (p[j + o] - p[i + o]) * k;
  const r0 = p[i + 4], r1 = p[j + 4];
  return { x: mix(1), y: mix(2), z: mix(3), r: r0 < 0 ? r1 : r1 < 0 ? r0 : r0 + (((r1 - r0 + 540) % 360) - 180) * k, age: 0 };
}

/**
 * Phase de chaque saut du chrono, d'après sa valeur et non son rang : un trou dans le replay fait aussi un saut.
 * L'action commence au premier chrono de plus d'une minute ; ensuite, 45 s ou moins = désamorceur posé.
 */
export function phases(sauts) {
  const debut = sauts.findIndex(([, v]) => v > 60);
  return sauts.map(([t, v], i) => ({ t, v, phase: debut < 0 || i < debut ? 'Préparation' : i > debut && v >= 43 && v <= 45 ? 'Désamorceur posé' : 'Action' }));
}
export const debutAction = (sauts) => phases(sauts).find((p) => p.phase === 'Action')?.t ?? 0;
export const poses = (sauts) => phases(sauts).filter((p) => p.phase === 'Désamorceur posé').map((p) => p.t);

/** Chrono affiché en jeu à `t` secondes : préparation, action, désamorceur */
export function chronoA(sauts, t) {
  let i = 0;
  while (i + 1 < sauts.length && sauts[i + 1][0] <= t) i++;
  if (!sauts.length) return { texte: '', phase: '' };
  const s = Math.max(0, Math.ceil(sauts[i][1] - (t - sauts[i][0])));
  return { texte: `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`, phase: phases(sauts)[i].phase };
}

/* ---------- Formes ---------- */
function losange() {
  const o = [], h = 0.34, r = 0.24, c = [[r, 0], [0, r], [-r, 0], [0, -r]];
  for (let i = 0; i < 4; i++) for (const s of [1, -1]) {
    const a = [...c[i], 0], b = [...c[(i + 1) % 4], 0], n = norme([a[0] + b[0], a[1] + b[1], s * r]);
    o.push(...a, ...n, ...b, ...n, 0, 0, s * h, ...n);
  }
  return new Float32Array(o);
}

const VS_SOL = `#version 300 es
in vec2 p; uniform mat4 vp; uniform vec4 zone; uniform float z; out vec2 uv; out vec2 m;
void main(){ uv = p; m = zone.xy + p * zone.zw; gl_Position = vp * vec4(m, z, 1.); }`;
const FS_SOL = `#version 300 es
precision highp float; in vec2 uv; in vec2 m; uniform sampler2D t; uniform vec3 c; uniform vec3 bord; uniform float a; out vec4 o;
void main(){ float v = texture(t, uv).r, w = max(fwidth(v), .012), k = smoothstep(.5 - w, .5 + w, v); if (k < .01) discard;
 vec2 g = abs(fract(m / 2. - .5) - .5) / max(fwidth(m / 2.), vec2(1e-4)); float q = 1. - min(min(g.x, g.y), 1.);
 float l = 1. - smoothstep(.5, .5 + max(w * 2.5, .12), v);
 o = vec4(mix(c * (1. + q * .22), bord, l * .75), a * k); }`;
const VS_MUR = `#version 300 es
in vec4 p; uniform mat4 vp; uniform float z; uniform float h; out float k;
void main(){ k = p.z; gl_Position = vp * vec4(p.xy, z + p.z * h, 1.); }`;
const FS_MUR = `#version 300 es
precision highp float; in float k; uniform vec3 c; uniform float a; out vec4 o;
void main(){ o = vec4(c, a * (.75 - .68 * k + .5 * smoothstep(.95, 1., k))); }`;
const VS_OBJ = `#version 300 es
in vec3 p; in vec3 n; uniform mat4 vp; uniform vec4 pos; uniform float t; uniform vec2 marche; uniform vec2 arme; uniform vec3 pose; out vec3 nn; out float mat; out vec3 lp; out vec3 w;
// Marche : les jambes se balancent depuis la hanche, le pied qui avance se lève
void main(){ float c = cos(pos.w), s = sin(pos.w); mat2 r = mat2(c, s, -s, c); nn = vec3(r * n.xy, n.z); mat = length(n); lp = p; vec3 q = p;
 float j = clamp((.92 - p.z) / .92, 0., 1.) * marche.y, f = marche.x + (p.y > 0. ? 0. : 3.14159); q.x += sin(f) * j; q.z += max(0., cos(f)) * j * .35;
 // Arme : baissée tant que le joueur ne vise pas (arme.y), puis tout le buste suit son regard vertical (arme.x)
 float b = arme.y * smoothstep(.08, .3, p.x) * step(1.1, p.z); q.xz = vec2(.05, 1.4) + mat2(cos(b), -sin(b), sin(b), cos(b)) * (q.xz - vec2(.05, 1.4));
 float h = arme.x * smoothstep(1.02, 1.25, p.z); q.xz = vec2(0., 1.25) + mat2(cos(h), sin(h), -sin(h), cos(h)) * (q.xz - vec2(0., 1.25));
 q.y -= pose.z * .22 * smoothstep(.85, 1.6, p.z);
 // Accroupi : les jambes se plient, le buste descend ; couché : à plat ventre, l'arme devant lui
 float cu = clamp(p.z / .92, 0., 1.); q.z -= pose.x * .3 * cu; q.x += pose.x * sin(cu * 3.14159) * .2 * (p.y > 0. ? 1. : .35);
 float av = smoothstep(.12, .34, p.x) * step(1., p.z); vec3 ventre = mix(vec3(p.z - 1.45, p.y * 1.1, .2 - p.x * .55 + max(0., p.z - 1.45) * .8), vec3(p.x + .1, p.y, p.z - 1.02), av); q = mix(q, ventre, pose.y);
 w = vec3(pos.xy + r * q.xy * t, pos.z + q.z * t); gl_Position = vp * vec4(w, 1.); }`;
const FS_OBJ = `#version 300 es
precision highp float; in vec3 nn; in float mat; in vec3 lp; in vec3 w; uniform vec4 c; uniform float uni; uniform float tenue; uniform vec3 oeil; out vec4 o;${TON}
float hz(vec3 p){ return fract(sin(dot(p, vec3(127.1, 311.7, 74.7))) * 43758.5); }
float bruit(vec3 p){ vec3 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f); vec2 e = vec2(1., 0.);
 return mix(mix(mix(hz(i), hz(i + e.xyy), f.x), mix(hz(i + e.yxy), hz(i + e.xxy), f.x), f.y), mix(mix(hz(i + e.yyx), hz(i + e.xyx), f.x), mix(hz(i + e.yxx), hz(i + 1.), f.x), f.y), f.z); }
void main(){ vec3 n = normalize(nn); float l = .5 + .5 * max(dot(n, normalize(vec3(.35, -.5, .8))), 0.); float r = pow(1. - abs(n.z), 3.) * .1;
 vec3 m = mat > .75 || uni > .5 ? c.rgb * .92 : mat > .35 ? mix(vec3(.16, .17, .2), c.rgb, .1) : vec3(.3, .31, .34);
 if (tenue > 1.5) {
  // L'arme en main : polymère noir, métal, gants et manches, avec un reflet chaud venu d'en haut
  vec3 v = normalize(-w), s = normalize(vec3(-.45, .5, .85)), b = normalize(vec3(-.8, -.5, .1)); float usure = bruit(lp * 70.), fin = bruit(lp * 400.), brillant = 26., eclat = .32;
  if (mat > .75) { m = mix(vec3(.2, .21, .19), vec3(.31, .3, .25), smoothstep(.42, .58, bruit(lp * 26.))); m = mix(m, c.rgb, .12); m *= .82 + .36 * fin; eclat = .03; }
  else if (mat > .35) { m = vec3(.062, .062, .066) * (.85 + .3 * usure + .25 * fin); }
  else if (mat > .18) { m = vec3(.17, .165, .16) * (.8 + .4 * usure); eclat = .7; brillant = 48.; }
  else { m = mix(vec3(.2, .175, .15), vec3(.15, .13, .115), usure) * (.88 + .24 * fin); eclat = .1; brillant = 12.; }
  float dif = max(dot(n, s), 0.), rebond = max(dot(n, b), 0.), sp = pow(max(dot(n, normalize(s + v)), 0.), brillant), rim = pow(1. - max(dot(n, v), 0.), 3.);
  o = vec4((m * (.38 + 1.15 * dif + .32 * rebond) + vec3(1., .86, .66) * (sp * eclat + rim * .07)) * teinte, 1.); return;
 }
 if (tenue > .5) {
  // De près : treillis à motifs, brassards et bande du casque à la couleur de l'équipe, liseré de lumière
  vec3 k = lp * 11.; float a = bruit(k), b = bruit(k * 1.7 + 7.), tissu = .92 + .16 * bruit(lp * 90.);
  if (mat > .75) {
   m = mix(vec3(.25, .27, .25), vec3(.35, .35, .3), smoothstep(.45, .55, a)); m = mix(m, vec3(.16, .17, .17), smoothstep(.6, .68, b)); m = mix(m, c.rgb, .1);
   float bras = step(.2, abs(lp.y)) * smoothstep(1.255, 1.265, lp.z) * (1. - smoothstep(1.325, 1.335, lp.z)), casque = smoothstep(1.7, 1.705, lp.z) * (1. - smoothstep(1.735, 1.74, lp.z));
   m = mix(m, c.rgb * .85, max(bras, casque));
  }
  m *= tissu; float bord = pow(1. - abs(dot(n, normalize(oeil - w))), 3.);
  o = vec4(ton(m * (l * 1.25)) + c.rgb * bord * .2, c.a); return;
 }
 o = vec4(m * l + r * (.3 + m), c.a); }`;
const VS_CIEL = `#version 300 es
in vec2 p; uniform vec4 vue; uniform vec2 champ; out vec3 d;
void main(){ vec2 q = p * 2. - 1.; float c = cos(vue.x), s = sin(vue.x), cp = cos(vue.y), sp = sin(vue.y); vec3 av = vec3(c * cp, s * cp, sp), dr = vec3(s, -c, 0.), ha = cross(dr, av); d = av + dr * q.x * champ.x + ha * q.y * champ.y; gl_Position = vec4(q, 0., 1.); }`;
// Crépuscule : lueur à l'horizon, nuages légers, sol sombre au loin
const FS_CIEL = `#version 300 es
precision highp float; in vec3 d; out vec4 o;
float h(vec2 p){ return fract(sin(dot(p, vec2(41.3, 289.1))) * 43758.5); }
float bruit(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f); return mix(mix(h(i), h(i + vec2(1., 0.)), f.x), mix(h(i + vec2(0., 1.)), h(i + 1.), f.x), f.y); }
void main(){ vec3 r = normalize(d); float z = r.z; vec3 haut = vec3(.13, .17, .27), bas = vec3(.5, .47, .5), c = mix(bas, haut, pow(clamp(z, 0., 1.), .45));
 vec2 q = r.xy / max(.06, z) * 1.3; float n = bruit(q) * .55 + bruit(q * 2.3) * .3 + bruit(q * 5.1) * .15; c = mix(c, vec3(.62, .6, .64), smoothstep(.45, .85, n) * smoothstep(.02, .3, z) * .4);
 c = mix(c, vec3(.13, .14, .16), smoothstep(.012, -.03, z)); o = vec4(c, 1.); }`;
const VS_LIBRE = `#version 300 es
in vec3 p; in vec4 c; uniform mat4 vp; out vec4 k; void main(){ k = c; gl_Position = vp * vec4(p, 1.); }`;
const FS_LIBRE = `#version 300 es
precision mediump float; in vec4 k; out vec4 o; void main(){ o = k; }`;

// Plus près, les images du sol deviennent floues
const DIST_MIN = 14, DIST_MAX = 190, FOV_YEUX = 1.08;

const COULEURS = { moi: [1, 1, 1], allie: [0.36, 0.6, 1], ennemi: [1, 0.36, 0.42] };

// Gardée d'une manche à l'autre : le PC, lui, ne change pas
const finesse = creerFinesse();

/**
 * Ouvre la vue 3D dans `boite`. options : { vue, plan, icone(op), surTemps(t), debutA }
 * `cadre` : points [x, y, z] (décimètres) à montrer au départ ; `peindre(outils)` : dessin en plus, à chaque image ;
 * `molette` faux : zoom à la molette seulement après un clic dans la scène (la page garde son défilement).
 * `tourner` : la caméra tourne doucement, seulement quand l'app est au premier plan (30 images par seconde).
 * Renvoie { aller(t), lire(bool), detruire(), ... } ; t en secondes de jeu écoulées.
 */
export function creerVue3d(boite, { vue, plan, icone, surTemps, surLecture, debutA = 0, cadre = null, peindre = null, molette = true, principal = null, tourner = false, surImage, leger = false }) {
  boite.innerHTML = '<canvas class="v3-canvas"></canvas><div class="v3-etiquettes" aria-hidden="true"></div>';
  const toile = boite.querySelector('canvas'), etiquettes = boite.querySelector('.v3-etiquettes');
  const gl = toile.getContext('webgl2', { antialias: true, alpha: true, premultipliedAlpha: false, powerPreference: 'low-power' });
  if (!gl) throw new Error('La 3D n\'est pas disponible sur ce PC.');
  // Compilés en arrière-plan : rien n'est dessiné tant qu'ils ne sont pas tous prêts
  const programmes = [];
  const programme = (v, f, attributs = ['p']) => {
    const o = programmeGl(gl, v, f, attributs);
    o.a = (n) => attributs.indexOf(n);
    programmes.push(o);
    return o;
  };
  const pSol = programme(VS_SOL, FS_SOL), pMur = programme(VS_MUR, FS_MUR), pObj = programme(VS_OBJ, FS_OBJ, ['p', 'n']), pLibre = programme(VS_LIBRE, FS_LIBRE, ['p', 'c']), pCiel = programme(VS_CIEL, FS_CIEL);
  const tableau = (donnees, champs) => {
    const v = gl.createVertexArray(), b = gl.createBuffer();
    gl.bindVertexArray(v);
    gl.bindBuffer(gl.ARRAY_BUFFER, b);
    if (donnees) gl.bufferData(gl.ARRAY_BUFFER, donnees, gl.STATIC_DRAW);
    const pas = champs.reduce((s, c) => s + c[1], 0) * 4;
    let o = 0;
    for (const [loc, n] of champs) { if (loc >= 0) { gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, n, gl.FLOAT, false, pas, o); } o += n * 4; }
    return { v, b, n: donnees ? (donnees.length * 4) / pas : 0 };
  };
  const carre = tableau(new Float32Array([0, 0, 1, 0, 0, 1, 1, 1]), [[pSol.a('p'), 2]]);
  const debout = operateur(), objet = (f) => tableau(f, [[pObj.a('p'), 3], [pObj.a('n'), 3]]);
  const gPion = objet(debout), gTombe = objet(couche(debout));
  let gArme = null, gPistolet = null;
  const gLosange = tableau(losange(), [[pObj.a('p'), 3], [pObj.a('n'), 3]]);
  const libre = tableau(null, [[pLibre.a('p'), 3], [pLibre.a('c'), 4]]);

  // Couches de la map : une texture par sol, des murs translucides le long des contours
  const vraie = plan?.v === 3 ? creerCarte(gl, plan, { programme, tableau, decoder, leger, redessiner: () => dessiner() }) : null;
  // Murs ouverts par les charges, au fil de la manche
  const trous = vraie ? vraie.trous(vue, etatJoueur) : [], ouverts = () => trous.filter((x) => x.t <= e.t);
  const explosions = explosionsDe(vue.gadgets), fumees = fumeesDe(vue.gadgets), effets = effetsDe(vue.effets);
  // Impacts de balles dans les murs : calculés au premier regard par les yeux d'un joueur
  let impacts = null;
  const pas = plan?.pas ? plan.pas / 10 : 0.25;
  const zone = plan?.couches ? [plan.x0 * pas, plan.y0 * pas, plan.l * pas, plan.h * pas] : [0, 0, 1, 1];
  const couches = (plan?.couches || []).map((c) => {
    const f = adoucir(c.m, plan.l, plan.h), t = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, plan.l, plan.h, 0, gl.RED, gl.UNSIGNED_BYTE, Uint8Array.from(f, (x) => Math.round(x * 255)));
    for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
    let murs = null;
    if (c.type === 'sol') {
      const s = contour(f, plan.l, plan.h), o = new Float32Array((s.length / 4) * 24), X = (x) => zone[0] + (x + 0.5) * pas, Y = (y) => zone[1] + (y + 0.5) * pas;
      for (let i = 0, k = 0; i < s.length; i += 4) for (const [q, h] of [[0, 0], [2, 0], [2, 1], [0, 0], [2, 1], [0, 1]]) { o[k++] = X(s[i + q]); o[k++] = Y(s[i + q + 1]); o[k++] = h; o[k++] = 0; }
      murs = tableau(o, [[pMur.a('p'), 4]]);
    }
    return { z: c.z / 10, type: c.type, t, murs };
  });
  // Étages : niveaux de sol regroupés (moins de 2,2 m d'écart = même étage)
  const surface = new Map();
  (plan?.couches || []).forEach((c) => c.type === 'sol' && surface.set(c.z / 10, c.m.reduce((s, x) => s + x, 0)));
  const etages = [];
  for (const [z, n] of [...surface].sort((a, b) => b[1] - a[1])) if (n > 1200 && etages.every((e) => Math.abs(e - z) >= 2.2)) etages.push(z);
  if (vraie) etages.push(...vraie.niveaux);
  etages.sort((a, b) => a - b);
  const etageDe = (z) => etages.reduce((m, e, i) => (z >= e - 1.2 ? i : m), 0);

  const camp = (pseudo) => { const m = vue.joueurs.find((j) => j.pseudo === vue.moi), j = vue.joueurs.find((x) => x.pseudo === pseudo); return !j ? 'ennemi' : j === m ? 'moi' : m && j.equipe === m.equipe ? 'allie' : 'ennemi'; };
  // Coups de feu qui ont touché : ni gaz, ni explosion
  const balles = (vue.coups || []).filter((c) => !c.par);
  const joueurs = vue.joueurs.map((j) => {
    const mort = vue.morts.find((m) => m.victime === j.pseudo), c = camp(j.pseudo), e = document.createElement('button');
    e.className = `v3-joueur ${c}`;
    e.tabIndex = -1;
    e.innerHTML = `${icone(j.operateur || '')}<span>${escV(c === 'moi' ? 'Toi' : j.pseudo)}</span>`;
    e.addEventListener('click', () => voirParLesYeux(j.pseudo));
    etiquettes.append(e);
    return { ...j, camp: c, mort: mort?.t ?? Infinity, e };
  });
  const gadgets = vue.gadgets.filter((g) => g.fin[0] || g.fin[1]).map((g) => {
    const e = document.createElement('span'), c = camp(g.joueur);
    e.className = `v3-gadget ${c}`;
    e.textContent = g.nom;
    etiquettes.append(e);
    // Une grenade n'est plus là après son explosion
    return { ...g, camp: c, e, disparait: g.boum ?? g.fini ?? Infinity, stop: interceptee(g) };
  });

  const e = {
    t: debutA, joue: false, vitesse: 1, dernier: 0, demande: 0, etage: -1, suivi: null, ecart: 0, ecartVoulu: 0, noms: true,
    vus: null, auto: null, yeux: null, tete: [0, 0], fov: FOV_YEUX, autre: 0, cible: [0, 0, 0], dist: 60, tour: -0.6, pente: 0.95, vCible: null, vDist: null, survol: null, detruit: false,
  };
  // Cadre de départ : l'endroit où se passe l'action (positions des 10 joueurs pendant la phase d'action)
  function recentrer(doux = true) {
    if (vraie && !cadre && (joueurs.length || tourner) && toile.clientWidth) return cadrerBatiment(doux);
    const xs = [], ys = [], zs = [], depuis = debutAction(vue.chrono) * 10;
    for (const j of vue.joueurs) for (let i = 0; i < j.p.length; i += 5) if (j.p[i] >= depuis && (j.p[i + 1] || j.p[i + 2])) { xs.push(j.p[i + 1]); ys.push(j.p[i + 2]); zs.push(j.p[i + 3]); }
    for (const c of cadre || []) { xs.push(c[0]); ys.push(c[1]); zs.push(c[2]); }
    if (!xs.length) return;
    const q = (l, k) => l.sort((a, b) => a - b)[Math.floor((l.length - 1) * k)] / 10;
    const [xa, xb, ya, yb] = [q(xs, 0.06), q(xs, 0.94), q(ys, 0.06), q(ys, 0.94)];
    e.vCible = [(xa + xb) / 2, (ya + yb) / 2, q(zs, 0.5)];
    e.vDist = Math.min(120, Math.max(26, Math.max(xb - xa, yb - ya) * 1.25));
    if (!doux) { e.cible = [...e.vCible]; e.dist = e.vDist; e.vCible = e.vDist = null; }
    e.suivi = null;
    dessiner();
  }
  /** Tout le bâtiment, plus les joueurs proches, entre les panneaux de l'écran */
  function cadrerBatiment(doux) {
    const L = toile.clientWidth, H = toile.clientHeight, grand = L > 900;
    // L'étage où ça se passe, ou tout le bâtiment quand les étages sont écartés
    const moi = joueurs.find((j) => j.camp === 'moi'), ici = moi && etatJoueur(moi.p, Math.min(e.t, moi.mort) * 10), n0 = e.etage >= 0 ? e.etage : e.auto ?? (ici ? etageDe(ici.z / 10) : tourner && principal != null ? etageDe(principal) : vraie.rdc);
    const [xa, ya, xb, yb] = e.ecartVoulu ? vraie.emprises.reduce((a, b) => [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[2], b[2]), Math.max(a[3], b[3])]) : vraie.emprises[n0];
    const [g, d, h, b] = tourner ? [18, 18, 14, 48] : grand ? [215, 215, 90, 140] : [16, 16, 34, 16];
    const haut = (i) => vraie.niveaux[i] + (e.ecartVoulu ? i * 9 : 0), pts = [];
    for (const z of e.ecartVoulu ? [haut(0), haut(vraie.niveaux.length - 1) + 1.5] : [haut(n0), haut(n0) + 1.5]) for (const x of [xa, xb]) for (const y of [ya, yb]) pts.push([x, y, z]);
    for (const j of joueurs) { const s = e.t < j.mort && etatJoueur(j.p, e.t * 10); if (s && (s.x || s.y) && s.x / 10 > xa - 14 && s.x / 10 < xb + 14 && s.y / 10 > ya - 14 && s.y / 10 < yb + 14) pts.push([s.x / 10, s.y / 10, s.z / 10 + 2]); }
    // Au départ, le plus long côté du bâtiment dans la largeur de l'écran, un peu de biais
    if (!doux) { e.tour = (xb - xa >= (yb - ya) * 0.9 ? -Math.PI / 2 : 0) + 0.3; e.pente = 1.02; }
    const c = [(xa + xb) / 2, (ya + yb) / 2, vraie.niveaux[n0]], ct = Math.cos(e.tour), st = Math.sin(e.tour), sp = Math.sin(e.pente), cp = Math.cos(e.pente);
    let dist = 90;
    for (let n = 0; n < 14; n++) {
      const vp = mul(perspective(0.75, L / H, 0.5, 600), regarder([c[0] + ct * cp * dist, c[1] + st * cp * dist, c[2] + sp * dist], c));
      let [x0, x1, y0, y1] = [1e9, -1e9, 1e9, -1e9];
      for (const [x, y, z] of pts) {
        const w = Math.max(0.1, vp[3] * x + vp[7] * y + vp[11] * z + vp[15]), u = ((vp[0] * x + vp[4] * y + vp[8] * z + vp[12]) / w + 1) * 0.5 * L, q = (1 - (vp[1] * x + vp[5] * y + vp[9] * z + vp[13]) / w) * 0.5 * H;
        x0 = Math.min(x0, u); x1 = Math.max(x1, u); y0 = Math.min(y0, q); y1 = Math.max(y1, q);
      }
      const k = (2 * Math.tan(0.375) * dist) / H, dx = ((x0 + x1) / 2 - (g + L - d) / 2) * k, dy = (((y0 + y1) / 2 - (h + H - b) / 2) * k) / Math.max(0.3, sp);
      c[0] += -st * dx + ct * dy;
      c[1] += ct * dx + st * dy;
      dist = Math.min(DIST_MAX, Math.max(DIST_MIN, dist * Math.max((x1 - x0) / (L - g - d), (y1 - y0) / (H - h - b))));
    }
    e.vCible = c;
    e.vDist = dist;
    if (!doux) { e.cible = [...c]; e.dist = dist; e.vCible = e.vDist = null; }
    if (e.suivi) boite.dispatchEvent(new CustomEvent('suivi', { detail: null }));
    e.suivi = null;
    dessiner();
  }
  function suivre(pseudo) {
    // À travers les yeux : un clic sur un autre joueur passe dans sa tête
    if (e.yeux) return voirParLesYeux(pseudo === e.yeux ? null : pseudo);
    e.suivi = e.suivi === pseudo ? null : pseudo;
    if (e.suivi) e.vDist = Math.min(e.dist, 38);
    boite.dispatchEvent(new CustomEvent('suivi', { detail: e.suivi }));
    dessiner();
  }

  /** À travers les yeux d'un joueur (null : retour à la vue d'en haut, en le suivant) */
  function voirParLesYeux(pseudo) {
    const j = joueurs.find((x) => x.pseudo === pseudo), avant = e.yeux;
    e.yeux = j ? pseudo : null;
    e.tete = [0, 0];
    e.vue = null;
    e.cibles = j ? ciblesDe(vue, pseudo, etatJoueur) : [];
    if (j) { e.suivi = pseudo; gArme ||= objet(armeEnMain()); gPistolet ||= objet(pistoletEnMain()); }
    else if (avant) { e.suivi = avant; e.vDist = 38; const s = etatJoueur(joueurs.find((x) => x.pseudo === avant).p, e.t * 10); if (s) { e.cible = [s.x / 10, s.y / 10, s.z / 10]; e.dist = 24; } }
    boite.classList.toggle('v3-yeux', !!j);
    boite.dispatchEvent(new CustomEvent('yeux', { detail: e.yeux }));
    boite.dispatchEvent(new CustomEvent('suivi', { detail: e.suivi }));
    dessiner();
  }

  /* ---------- Souris : tourner, déplacer (clic droit ou Maj), zoomer ---------- */
  const doigts = new Map(), calme = matchMedia('(prefers-reduced-motion: reduce)').matches;
  let attente = 0;
  // En pause dès qu'une fenêtre ou une partie en 3D passe devant ; `veille` relance quand elle se ferme
  const libreDevant = () => !document.querySelector('.revoir, .fenetre:not([hidden])');
  const tourne = () => tourner && !calme && !document.hidden && document.hasFocus() && libreDevant();
  let ecartDoigts = 0;
  toile.addEventListener('contextmenu', (x) => x.preventDefault());
  toile.addEventListener('pointerdown', (x) => { toile.setPointerCapture(x.pointerId); doigts.set(x.pointerId, [x.clientX, x.clientY]); ecartDoigts = 0; });
  const lever = (x) => { doigts.delete(x.pointerId); ecartDoigts = 0; };
  toile.addEventListener('pointerup', lever);
  toile.addEventListener('pointercancel', lever);
  toile.addEventListener('pointermove', (x) => {
    const avant = doigts.get(x.pointerId);
    if (!avant) return survoler(x);
    const dx = x.clientX - avant[0], dy = x.clientY - avant[1];
    doigts.set(x.pointerId, [x.clientX, x.clientY]);
    if (e.yeux) {
      // Tourner la tête ; elle revient dans l'axe une fois la souris relâchée
      const k = e.fov / toile.clientHeight;
      e.tete = [e.tete[0] + dx * k, Math.max(-1.2, Math.min(1.2, e.tete[1] + dy * k))];
      return dessiner();
    }
    if (doigts.size === 2) {
      const [a, b] = [...doigts.values()], d = Math.hypot(a[0] - b[0], a[1] - b[1]);
      if (ecartDoigts) e.dist = Math.min(DIST_MAX, Math.max(DIST_MIN, (e.dist * ecartDoigts) / d));
      ecartDoigts = d;
    } else if (x.buttons & 2 || x.shiftKey) {
      const k = e.dist / toile.clientHeight, c = Math.cos(e.tour), s = Math.sin(e.tour);
      e.cible[0] += (-dx * -s - dy * -c * -1) * k;
      e.cible[1] += (-dx * c - dy * -s * -1) * k;
      // On ne se perd pas hors de la map
      if (vraie) { const [a, b, l, h] = plan.zone; e.cible[0] = Math.min(a + l, Math.max(a, e.cible[0])); e.cible[1] = Math.min(b + h, Math.max(b, e.cible[1])); }
      e.vCible = null;
      if (e.suivi) suivre(e.suivi);
    } else {
      e.tour -= dx * 0.006;
      e.pente = Math.min(1.55, Math.max(0.12, e.pente + dy * 0.006));
    }
    dessiner();
  });
  let molettePrise = molette;
  const lacher = () => (molettePrise = false);
  if (!molette) {
    toile.addEventListener('pointerdown', () => (molettePrise = true));
    boite.addEventListener('pointerleave', lacher);
  }
  toile.addEventListener('wheel', (x) => { if (!molettePrise) return; x.preventDefault(); if (e.yeux) { e.fov = Math.min(1.3, Math.max(0.35, e.fov * Math.exp(x.deltaY * 0.0009))); return dessiner(); } e.vDist = Math.min(DIST_MAX, Math.max(DIST_MIN, (e.vDist ?? e.dist) * Math.exp(x.deltaY * 0.0011))); dessiner(); }, { passive: false });
  function survoler(x) {
    const r = toile.getBoundingClientRect(), mx = x.clientX - r.left, my = x.clientY - r.top;
    let m = null, d = 18;
    for (const g of gadgets) if (g.ecran) { const k = Math.hypot(g.ecran[0] - mx, g.ecran[1] - my); if (k < d) { d = k; m = g; } }
    if (m !== e.survol) { e.survol = m; dessiner(); }
  }

  const taille = new ResizeObserver(() => dessiner());
  taille.observe(boite);
  function dessiner() { if (!e.demande && !e.detruit) e.demande = requestAnimationFrame(image); }

  // Un étage est écarté des autres d'autant plus que la vue « étages écartés » est ouverte
  const leve = (z) => z + (etages.length > 1 ? etageDe(z) * e.ecart * 9 : 0);

  function image(maintenant) {
    e.demande = 0;
    if (e.detruit || !toile.clientWidth) return;
    if (!programmes.every((o) => o.pret())) return dessiner();
    if (e.joue && e.dernier && !boite.closest('.filme')) finesse.mesurer(maintenant - e.dernier);
    const dt = Math.min(0.1, (maintenant - (e.dernier || maintenant)) / 1000);
    e.dernier = maintenant;
    let encore = false;
    if (e.joue) {
      e.t = Math.min(vue.duree, e.t + dt * e.vitesse);
      if (e.t >= vue.duree) lire(false);
      surTemps?.(e.t);
      encore = e.joue;
    }
    // Décor de l'accueil : la caméra va et vient doucement autour de la meilleure vue
    if (tourne() && !doigts.size) { e.balance = (e.balance || 0) + dt * 0.22; e.tour += Math.cos(e.balance) * 0.22 * 0.32 * dt; }
    // Mouvements doux de la caméra et des étages
    const doux = 1 - Math.exp(-dt * 7);
    if (Math.abs(e.ecartVoulu - e.ecart) > 0.002) { e.ecart += (e.ecartVoulu - e.ecart) * doux; encore = true; } else e.ecart = e.ecartVoulu;
    const etats = joueurs.map((j) => (e.t >= j.mort ? { ...etatJoueur(j.p, j.mort * 10), mort: true } : etatJoueur(j.p, e.t * 10)));
    if (e.suivi) { const s = etats[joueurs.findIndex((j) => j.pseudo === e.suivi)]; if (s && s.x != null) e.vCible = [s.x / 10, s.y / 10, leve(s.z / 10) + 0.8]; }
    if (e.vCible) { let r = 0; for (let i = 0; i < 3; i++) { const d = e.vCible[i] - e.cible[i]; e.cible[i] += d * doux; r += Math.abs(d); } if (r < 0.02) { if (!e.suivi) e.vCible = null; } else encore = true; }
    if (e.vDist != null) { e.dist += (e.vDist - e.dist) * doux; if (Math.abs(e.vDist - e.dist) < 0.05) e.vDist = null; else encore = true; }

    const px = Math.min(2, devicePixelRatio || 1) * finesse.k, L = toile.clientWidth, H = toile.clientHeight;
    if (toile.width !== Math.round(L * px) || toile.height !== Math.round(H * px)) { toile.width = Math.round(L * px); toile.height = Math.round(H * px); }
    gl.viewport(0, 0, toile.width, toile.height);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    // Yeux : la caméra est la tête du joueur ; à sa mort, elle recule un peu au-dessus de lui
    const iYeux = e.yeux ? joueurs.findIndex((j) => j.pseudo === e.yeux) : -1, sY = etats[iYeux]?.x != null ? etats[iYeux] : null;
    let vueYeux = null;
    if (sY) {
      const jy = joueurs[iYeux], fin = Math.min(e.t, jy.mort), lu = aTerre(regardLu(jy.r, fin), jy.pv, fin), g = lu ? lu.a : regardAt(jy.p, fin * 10, etatJoueur), v = e.vue, but = { x: sY.x / 10, y: sY.y / 10, z: leve(sY.z / 10), a: g == null ? v?.a ?? 0 : viser(e.cibles, fin, g, lu ? 0.08 : 0.35), p: lu ? lu.p : tangage(e.cibles, fin), vise: lu && !sY.mort ? lu.vise : 0, bas: lu ? lu.bas : 0, penche: lu && !sY.mort ? lu.penche * (1 - lu.couche) : 0, k: sY.mort ? 1 : 0 };
      if (vraie) [but.x, but.y] = vraie.place(but.x, but.y, etageDe(sY.z / 10));
      // Saut dans le temps ou premier affichage : la caméra y est tout de suite
      if (!v || Math.hypot(but.x - v.x, but.y - v.y) > 4 || !e.joue) e.vue = { ...but, pas: v?.pas || 0, v: 0 };
      else {
        const m = 1 - Math.exp(-dt * 14 * Math.max(1, e.vitesse)), d = Math.hypot(but.x - v.x, but.y - v.y) * m;
        for (const c of ['x', 'y', 'z', 'p', 'vise', 'bas', 'penche']) v[c] += (but[c] - v[c]) * m;
        v.a += Math.atan2(Math.sin(but.a - v.a), Math.cos(but.a - v.a)) * m;
        v.k += (but.k - v.k) * (1 - Math.exp(-dt * 2.2));
        v.pas += d * 2.1; // balancement des pas
        v.v += ((dt ? d / dt : 0) - v.v) * m;
      }
      if (!doigts.size && (e.tete[0] || e.tete[1])) { const r = Math.exp(-dt * 3); e.tete = Math.hypot(...e.tete) < 0.004 ? [0, 0] : e.tete.map((x) => x * r); encore = true; }
      const w = e.vue, a = w.a + e.tete[0], p = Math.max(-1.4, Math.min(1.4, w.p + e.tete[1] - w.k * 0.75)), marche = Math.min(1, w.v / 3) * (1 - w.k), recul = w.k * 3.2;
      const cote = w.penche * PENCHE, o = [w.x - Math.cos(a) * recul + Math.sin(a) * cote, w.y - Math.sin(a) * recul - Math.cos(a) * cote, w.z + OEIL - w.bas + Math.sin(w.pas * 2) * 0.022 * marche + w.k * 1.1];
      vueYeux = { o, a, p, marche: marche * (1 - w.vise * 0.6), pas: w.pas, k: w.k, vise: w.vise, penche: w.penche, sol: w.z, haut: null };
    }
    const cp = Math.cos(e.pente), oeil = vueYeux ? vueYeux.o : [e.cible[0] + Math.cos(e.tour) * cp * e.dist, e.cible[1] + Math.sin(e.tour) * cp * e.dist, e.cible[2] + Math.sin(e.pente) * e.dist];
    const champ = e.fov * (1 - 0.2 * (vueYeux?.vise || 0)); // l'arme épaulée resserre la vue, comme dans le jeu
    const vp = vueYeux
      ? mul(perspective(champ, L / H, 0.06, 400), regarder(oeil, [oeil[0] + Math.cos(vueYeux.a) * Math.cos(vueYeux.p), oeil[1] + Math.sin(vueYeux.a) * Math.cos(vueYeux.p), oeil[2] + Math.sin(vueYeux.p)], vueYeux.penche * BASCULE))
      : mul(perspective(0.75, L / H, 0.5, 600), regarder(oeil, e.cible));
    const ecran = (x, y, z) => { const w = vp[3] * x + vp[7] * y + vp[11] * z + vp[15]; return w < (vueYeux ? 0.3 : 0.1) ? null : [((vp[0] * x + vp[4] * y + vp[8] * z + vp[12]) / w + 1) * 0.5 * L, (1 - (vp[1] * x + vp[5] * y + vp[9] * z + vp[13]) / w) * 0.5 * H, w]; };

    // Étage visé : choisi, ou celui du joueur suivi ; ceux du dessus s'effacent
    // Décor réel : les étages sont opaques, on montre donc d'office celui où ça se passe (toi, sinon le plus de vivants)
    let action = null;
    if (vraie && e.etage < 0 && !e.suivi && e.ecart < 0.05 && e.ecartVoulu === 0 && joueurs.length) {
      const la = (i) => etats[i] && etats[i].x != null && !etats[i].mort, moi = joueurs.findIndex((j) => j.camp === 'moi');
      if (moi >= 0 && la(moi)) action = etageDe(etats[moi].z / 10);
      else { const n = etages.map(() => 0); joueurs.forEach((_, i) => la(i) && n[etageDe(etats[i].z / 10)]++); action = n.indexOf(Math.max(...n)); }
      // Dans un escalier, on ne change d'étage qu'une fois arrivé
      if (e.auto == null || action === e.auto) { e.auto = action; e.autre = 0; } else { e.autre += dt; if (e.autre > 0.5 || !e.joue) { e.auto = action; e.autre = 0; } }
      action = e.auto;
    }
    const vise = vueYeux ? etageDe(vueYeux.sol) : e.etage >= 0 ? e.etage : action != null ? action : e.suivi && e.ecart < 0.05 ? etageDe((etats[joueurs.findIndex((j) => j.pseudo === e.suivi)]?.z ?? 0) / 10) : etages.length;
    const voir = (z) => { const k = etageDe(z); return k > vise ? 0.07 : k < vise && vise < etages.length ? 0.55 : 1; };

    if (vueYeux) {
      gl.disable(gl.DEPTH_TEST);
      gl.disable(gl.BLEND);
      gl.useProgram(pCiel.p);
      gl.uniform4f(pCiel.u.vue, vueYeux.a, vueYeux.p, 0, 0);
      gl.uniform2f(pCiel.u.champ, Math.tan(champ / 2) * (L / H), Math.tan(champ / 2));
      gl.bindVertexArray(carre.v);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    }
    gl.enable(gl.BLEND);
    gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.LEQUAL);
    if (vraie) {
      // Le sous-sol ne se montre que si on le regarde (ou étages écartés) : sinon il percerait le terrain
      const coupe = vise === etages.length && principal != null && e.ecartVoulu === 0 ? etageDe(principal) : vise;
      const buts = etages.map((_, k) => (k > coupe || (k < vraie.rdc && coupe >= vraie.rdc && e.ecartVoulu === 0) ? 0 : 1));
      if (!e.vus) e.vus = buts;
      e.vus = e.vus.map((v, k) => { const q = v + (buts[k] - v) * doux; if (Math.abs(buts[k] - q) < 0.01) return buts[k]; encore = true; return q; });
      if (vueYeux) {
        // Dans un escalier, l'étage du dessus apparaît et le plafond s'efface
        const n = vise, sol = etages[n], monte = Math.max(0, Math.min(1, (vueYeux.sol - sol - 1.1) / 0.3));
        vraie.dessiner(vp, leve, etages.map((_, k) => (k === n ? 1 : k === n + 1 && monte > 0 ? 1 : k < n && k >= vraie.rdc ? 1 : k < n && n === vraie.rdc ? 0 : k < n ? 1 : 0)), { etage: n, plafond: 1 - monte, oeil: oeil[2] }, ouverts(), e.t);
      } else vraie.dessiner(vp, leve, e.vus, null, ouverts(), e.t);
    }
    // Sols puis murs, du bas vers le haut
    for (const c of couches) {
      const z = leve(c.z), v = voir(c.z), n = etages.length > 1 ? etageDe(c.z) / (etages.length - 1) : 0.5, rare = c.type === 'rare';
      gl.depthMask(v > 0.5);
      gl.useProgram(pSol.p);
      gl.uniformMatrix4fv(pSol.u.vp, false, vp);
      gl.uniform4fv(pSol.u.zone, zone);
      gl.uniform1f(pSol.u.z, z - (rare ? 0.02 : 0));
      gl.uniform3f(pSol.u.c, 0.1 + n * 0.085, 0.12 + n * 0.105, 0.17 + n * 0.155);
      if (c.type === 'marche') gl.uniform3f(pSol.u.bord, 0.55, 0.62, 0.8); else gl.uniform3f(pSol.u.bord, 0.24, 0.42, 0.85);
      gl.uniform1f(pSol.u.a, v * (rare ? 0.4 : 0.9));
      gl.bindTexture(gl.TEXTURE_2D, c.t);
      gl.bindVertexArray(carre.v);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      if (c.murs) {
        gl.depthMask(false);
        gl.useProgram(pMur.p);
        gl.uniformMatrix4fv(pMur.u.vp, false, vp);
        gl.uniform1f(pMur.u.z, z);
        gl.uniform1f(pMur.u.h, 1.1);
        gl.uniform3f(pMur.u.c, 0.34, 0.54, 1);
        gl.uniform1f(pMur.u.a, v * 0.34);
        gl.bindVertexArray(c.murs.v);
        gl.drawArrays(gl.TRIANGLES, 0, c.murs.n);
      }
    }

    // Traînées, champs de vision, tirs, croix des morts : triangles calculés à chaque image
    const tri = [];
    const quad = (a, b, c, d, k, ka = k) => { for (const [p, q] of [[a, k], [b, ka], [c, ka], [a, k], [c, ka], [d, k]]) tri.push(...p, ...q); };
    const ruban = (a, b, l, k, ka) => { const u = norme([b[1] - a[1], a[0] - b[0], 0]).map((x) => x * l); quad([a[0] - u[0], a[1] - u[1], a[2]], [b[0] - u[0], b[1] - u[1], b[2]], [b[0] + u[0], b[1] + u[1], b[2]], [a[0] + u[0], a[1] + u[1], a[2]], k, ka); };
    const percesIci = ouverts();
    joueurs.forEach((j, i) => {
      const s = etats[i], c = COULEURS[j.camp];
      if (!s || s.x == null || (vueYeux && i === iYeux)) return;
      const v = voir(s.z / 10);
      if (vueYeux) {
        // Ombre au sol
        const X = s.x / 10, Y = s.y / 10, Z = leve(s.z / 10) + 0.025, R = s.mort ? 0.75 : 0.5;
        for (let k = 0; k < 20; k++) { const a = (k / 20) * 6.2832, b = ((k + 1) / 20) * 6.2832; tri.push(X, Y, Z, 0, 0, 0, 0.5, X + Math.cos(a) * R, Y + Math.sin(a) * R, Z, 0, 0, 0, 0, X + Math.cos(b) * R, Y + Math.sin(b) * R, Z, 0, 0, 0, 0); }
        return;
      }
      if (!s.mort) {
        // Socle lumineux : le joueur se repère d'un coup d'œil
        const X = s.x / 10, Y = s.y / 10, Z = leve(s.z / 10) + 0.05, R = 0.75 * Math.max(1, e.dist / 58), f = s.age > 20 ? 0.4 : 1;
        for (let k = 0; k < 24; k++) {
          const a = (k / 24) * 6.2832, b = ((k + 1) / 24) * 6.2832, ca = Math.cos(a), sa = Math.sin(a), cb = Math.cos(b), sb = Math.sin(b);
          tri.push(X, Y, Z, ...c, 0.1 * v * f, X + ca * R, Y + sa * R, Z, ...c, 0.35 * v * f, X + cb * R, Y + sb * R, Z, ...c, 0.35 * v * f);
          quad([X + ca * R, Y + sa * R, Z], [X + cb * R, Y + sb * R, Z], [X + cb * R * 1.16, Y + sb * R * 1.16, Z], [X + ca * R * 1.16, Y + sa * R * 1.16, Z], [...c, 0.9 * v * f]);
        }
        // Traînée des 6 dernières secondes
        let avant = null;
        for (let k = 0; k <= 24; k++) {
          const q = etatJoueur(j.p, e.t * 10 - 60 + k * 2.5);
          const pt = q && !q.age ? [q.x / 10, q.y / 10, leve(q.z / 10) + 0.06] : null;
          if (pt && avant && Math.hypot(pt[0] - avant[0], pt[1] - avant[1]) < 4) ruban(avant, pt, 0.07, [...c, (k / 24) * 0.5 * v], [...c, ((k + 1) / 24) * 0.5 * v]);
          avant = pt;
        }
        if (s.r >= 0 && !s.age) {
          // Champ de vision, arrêté par les murs ; plus loin pour le joueur suivi
          const z = leve(s.z / 10) + 0.05, o = [s.x / 10, s.y / 10, z], R = !vraie ? 5.5 : e.suivi === j.pseudo ? 16 : 9, fort = 0.32 * v, N = vraie ? 36 : 8, etage = etageDe(s.z / 10);
          let avant = null;
          for (let k = 0; k <= N; k++) {
            const a = ((s.r - 34 + (k * 68) / N) * Math.PI) / 180, d = vraie ? vraie.vision(etage, o[0], o[1], a, R, percesIci) : R, pt = [o[0] + Math.cos(a) * d, o[1] + Math.sin(a) * d, z, ...c, fort * (1 - d / R)];
            if (avant) tri.push(...o, ...c, fort, ...avant, ...pt);
            avant = pt;
          }
        }
      } else {
        const [x, y, z] = [s.x / 10, s.y / 10, leve(s.z / 10) + 0.07], k = [...c, 0.85 * v], r = 0.42;
        ruban([x - r, y - r, z], [x + r, y + r, z], 0.08, k, k);
        ruban([x - r, y + r, z], [x + r, y - r, z], 0.08, k, k);
      }
    });
    // Bout du canon du joueur dont on a les yeux : à droite, puis devant l'œil quand il vise
    const canonYeux = () => { const w = 0.11 * (1 - vueYeux.vise), c = Math.cos(vueYeux.a), q = Math.sin(vueYeux.a); return [oeil[0] + c * 0.9 + q * w, oeil[1] + q * 0.9 - c * w, oeil[2] - 0.13 + 0.05 * vueYeux.vise]; };
    if (vueYeux && vraie) {
      impacts ||= impactsDe(vue.joueurs, balles, vraie.niveaux, vraie.vision, trous, etatJoueur);
      const perce = (m) => percesIci.some((o) => o.etage === m.etage && Math.abs((m.x - o.x) * o.dx + (m.y - o.y) * o.dy) < o.demi && Math.abs((m.x - o.x) * o.dy - (m.y - o.y) * o.dx) < 0.45);
      for (const m of impacts) {
        if (m.t > e.t) break;
        const d = Math.hypot(m.x - oeil[0], m.y - oeil[1]);
        if (d > 16 || perce(m)) continue;
        const cx = Math.cos(m.a), cy = Math.sin(m.a), b = [m.x - cx * 0.07, m.y - cy * 0.07, leve(vraie.niveaux[m.etage]) + m.z], fort = Math.min(1, (16 - d) / 5);
        for (const [r, c1, c2] of [[0.042, [0.78, 0.74, 0.68, 0.5 * fort], [0.78, 0.74, 0.68, 0]], [0.015, [0.03, 0.03, 0.035, 0.95 * fort], [0.05, 0.05, 0.05, 0.55 * fort]]])
          for (let n = 0; n < 9; n++) { const q = (x) => [b[0] - cy * Math.cos(x) * r, b[1] + cx * Math.cos(x) * r, b[2] + Math.sin(x) * r]; tri.push(...b, ...c1, ...q(n * 0.69813), ...c2, ...q((n + 1) * 0.69813), ...c2); }
      }
    }
    // Tous les tirs, même ratés : l'éclair au bout du canon et la balle jusqu'au premier mur
    joueurs.forEach((j, i) => {
      const s = etats[i], lu = j.f?.length && s?.x != null && !s.mort ? regardLu(j.r, e.t) : null;
      if (!lu) return;
      for (const age of tirsRecents(j.f, e.t, vueYeux ? 0.1 : 0.2)) {
        const k = 1 - age / (vueYeux ? 0.1 : 0.2), moi = vueYeux && i === iYeux, h = Math.cos(lu.p), v = Math.sin(lu.p), [cx, cy] = [Math.cos(lu.a), Math.sin(lu.a)];
        const z = leve(s.z / 10) + (vueYeux ? OEIL - 0.12 : 1.4) - lu.bas, o = moi ? canonYeux() : [s.x / 10 + cx * 0.55, s.y / 10 + cy * 0.55, z];
        if (!moi) {
          const r = (vueYeux ? 0.14 : 0.34) + 0.16 * k, flamme = [1, 0.93, 0.7, k], bord = [1, 0.5, 0.1, 0];
          for (let n = 0; n < 6; n++) { const u = (n / 6) * 6.2832, w = ((n + 1) / 6) * 6.2832, p = (x) => [o[0] - cy * Math.cos(x) * r, o[1] + cx * Math.cos(x) * r, o[2] + Math.sin(x) * r], q = (x) => [o[0] + Math.cos(x) * r, o[1] + Math.sin(x) * r, o[2]]; for (const g of [p, q]) tri.push(...o, ...flamme, ...g(u), ...bord, ...g(w), ...bord); }
        }
        // Une balle qui touche quelqu'un est dessinée plus bas, jusqu'à sa victime
        if (balles.some((c) => c.tireur === j.pseudo && Math.abs(e.t - age - c.t) < 0.09)) continue;
        const loin = Math.max(0.6, vraie ? vraie.vision(etageDe(s.z / 10), s.x / 10, s.y / 10, lu.a, 30, percesIci) : 12), fin = Math.min(loin, v < -0.02 ? (o[2] - leve(s.z / 10)) * h / -v : loin), bout = [o[0] + cx * fin, o[1] + cy * fin, o[2] + (v / Math.max(0.2, h)) * fin];
        ruban(o, bout, vueYeux ? 0.006 : 0.03, [1, 0.88, 0.55, 0.25 * k], [1, 0.92, 0.7, 0.8 * k]);
        // Étincelle sur le mur : ronde, à peu près de la même taille à l'écran de près et de loin
        const r = vueYeux ? 0.012 * Math.max(1, Math.hypot(bout[0] - oeil[0], bout[1] - oeil[1])) * (1 + age * 4) : 0.1 + age * 0.6, b = bout.map((x, n) => x - [cx, cy, 0][n] * 0.04);
        for (let n = 0; n < 8; n++) { const q = (x) => [b[0] - cy * Math.cos(x) * r, b[1] + cx * Math.cos(x) * r, b[2] + Math.sin(x) * r]; tri.push(...b, 1, 0.9, 0.65, k, ...q(n * 0.7854), 1, 0.6, 0.2, 0, ...q((n + 1) * 0.7854), 1, 0.6, 0.2, 0); }
      }
    });
    // Objets en vol : leur traînée
    for (const g of gadgets) if (g.vol && e.t >= g.t && e.t * 100 < g.vol[g.vol.length - 4] + 40) {
      const l = trainee(g.vol, e.t, vueYeux ? 0.4 : 0.8, 14), co = COULEURS[g.camp];
      if (l.length > 1 && voir(l[0][2]) === 1) for (let n = 1; n < l.length; n++) { const p = (q) => [q[0], q[1], leve(q[2]) + 0.05]; ruban(p(l[n - 1]), p(l[n]), (vueYeux ? 0.025 : 0.16) * (0.3 + (0.7 * n) / l.length), [...co, (0.95 * (n - 1)) / l.length], [...co, (0.95 * n) / l.length]); }
    }
    for (const f of fumees) if (e.t >= f.t && e.t < f.fin && (vueYeux || voir(f.z) === 1)) dessinerFumee(tri, f, (f.l ??= volutes((a) => (vraie ? vraie.vision(etageDe(f.z), f.x, f.y, a, 4, trous.filter((o) => o.t <= f.t)) : 4))), leve(f.z), e.t, oeil);
    for (const f of effets) if (e.t >= f.t && e.t < f.fin && (vueYeux || voir(f.z) === 1)) dessinerEffet(tri, f.pret ? f : Object.assign(etaler(f, (a) => (vraie ? vraie.vision(etageDe(f.z), f.x, f.y, a, 4, trous.filter((o) => o.t <= f.t)) : 4)), { pret: true }), leve(f.z), e.t, oeil);
    for (const x of explosions) if (e.t >= x.t && e.t - x.t < DUREE && voir(x.z)) dessinerExplosion(tri, ruban, x, leve(x.z), e.t - x.t, oeil);
    for (const c of balles) {
      const age = e.t - c.t;
      if (age < 0 || age > 0.7) continue;
      const a = joueurs.findIndex((j) => j.pseudo === c.tireur), b = joueurs.findIndex((j) => j.pseudo === c.victime);
      const s = etats[a], q = etats[b];
      if (!s || !q || s.x == null || q.x == null) continue;
      const k = 1 - age / 0.7, co = COULEURS[joueurs[a].camp], bas = (i, t) => regardLu(joueurs[i].r, t)?.bas || 0;
      const canon = vueYeux && a === iYeux ? canonYeux() : [s.x / 10, s.y / 10, leve(s.z / 10) + 1.4 - bas(a, e.t)];
      const touche = [q.x / 10, q.y / 10, leve(q.z / 10) + (c.tete ? 1.62 : 1.25) - bas(b, c.t)];
      ruban(canon, touche, vueYeux ? 0.014 : 0.05, [...co, k], [...co, k]);
      if (vueYeux) { ruban([canon[0], canon[1], canon[2]], [touche[0], touche[1], touche[2] + 0.03], 0.006, [1, 0.95, 0.8, k], [1, 0.95, 0.8, k]); continue; }
      const R = 0.4 + age * 1.8, z = leve(q.z / 10) + 0.09;
      for (let n = 0; n < 20; n++) { const u = (n / 20) * 6.2832, w = ((n + 1) / 20) * 6.2832, X = q.x / 10, Y = q.y / 10; quad([X + Math.cos(u) * R, Y + Math.sin(u) * R, z], [X + Math.cos(w) * R, Y + Math.sin(w) * R, z], [X + Math.cos(w) * (R + 0.12), Y + Math.sin(w) * (R + 0.12), z], [X + Math.cos(u) * (R + 0.12), Y + Math.sin(u) * (R + 0.12), z], [...co, k]); }
    }
    // Dessin ajouté (carte de chaleur) : lumière qui s'additionne, là où les points se superposent
    if (peindre) {
      const lumiere = [];
      const reste = peindre({ tri: lumiere, ruban: (a, b, l, k, ka) => { const garde = tri.length; ruban(a, b, l, k, ka); lumiere.push(...tri.splice(garde)); }, leve, voir, ecran, dt, etageDe, taille: [L, H] });
      if (reste) encore = true;
      if (lumiere.length) {
        gl.depthMask(false);
        if (vraie) gl.disable(gl.DEPTH_TEST);
        gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE, gl.ONE, gl.ONE);
        gl.useProgram(pLibre.p);
        gl.uniformMatrix4fv(pLibre.u.vp, false, vp);
        gl.bindVertexArray(libre.v);
        gl.bindBuffer(gl.ARRAY_BUFFER, libre.b);
        gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(lumiere), gl.DYNAMIC_DRAW);
        gl.drawArrays(gl.TRIANGLES, 0, lumiere.length / 7);
        gl.enable(gl.DEPTH_TEST);
        gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      }
    }
    if (tri.length) {
      gl.depthMask(false);
      gl.useProgram(pLibre.p);
      gl.uniformMatrix4fv(pLibre.u.vp, false, vp);
      gl.bindVertexArray(libre.v);
      gl.bindBuffer(gl.ARRAY_BUFFER, libre.b);
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(tri), gl.DYNAMIC_DRAW);
      gl.drawArrays(gl.TRIANGLES, 0, tri.length / 7);
    }

    // Personnages et gadgets
    gl.useProgram(pObj.p);
    gl.uniformMatrix4fv(pObj.u.vp, false, vp);
    gl.uniform1f(pObj.u.uni, 1);
    gl.depthMask(true);
    gl.bindVertexArray(gLosange.v);
    for (const g of gadgets) {
      const age = e.t - g.t;
      g.ecran = null;
      g.e.hidden = true;
      if (g.stop && e.t > g.disparait && e.t < g.disparait + 1.6 && voir(g.fin[2] / 10) > 0.5) {
        const p = ecran(g.fin[0] / 10, g.fin[1] / 10, leve(g.fin[2] / 10) + 0.3);
        if (p) { g.e.hidden = false; g.e.textContent = `${g.nom} interceptée`; g.e.style.transform = `translate(${p[0]}px, ${p[1] - 14}px) translate(-50%, -100%)`; }
      }
      if (age < 0 || e.t > g.disparait) continue;
      if (g.stop) g.e.textContent = g.nom;
      const vole = placeVol(g.vol, e.t), [px, py, pz] = vole ?? g.fin.map((x) => x / 10);
      const v = voir(pz), z = leve(pz) + (vole ? 0.05 : 0.3), choisi = e.survol === g;
      gl.uniform4f(pObj.u.pos, px, py, z, g.t);
      // Par les yeux d'un joueur, un gadget tout proche ne doit pas remplir l'écran
      const pres = vueYeux ? Math.min(1, Math.max(0.12, Math.hypot(px - oeil[0], py - oeil[1], z - oeil[2]) / 6)) : 1;
      gl.uniform1f(pObj.u.t, pres * (vueYeux ? (vole ? 0.22 : 0.45) : choisi ? 1.7 : vole ? 1.1 : 1) * (vole ? 1 : 0.7 + 0.8 * Math.max(0, 1 - age / 0.6)));
      gl.uniform4f(pObj.u.c, ...COULEURS[g.camp], v < 0.5 ? 0.1 : 0.9);
      gl.drawArrays(gl.TRIANGLES, 0, gLosange.n);
      if (v > 0.5) g.ecran = ecran(px, py, z);
      if (g.ecran && (choisi || (age < 2.2 && e.joue))) { g.e.hidden = false; g.e.style.transform = `translate(${g.ecran[0]}px, ${g.ecran[1] - 14}px) translate(-50%, -100%)`; }
    }
    gl.uniform1f(pObj.u.uni, 0);
    gl.uniform1f(pObj.u.tenue, vueYeux ? 1 : 0);
    gl.uniform3fv(pObj.u.oeil, oeil);
    gl.uniform3fv(pObj.u.teinte, ambianceDe(plan?.nom).teinte);
    joueurs.forEach((j, i) => {
      const s = etats[i];
      j.e.hidden = true;
      if (!s || s.x == null || (vueYeux && i === iYeux && vueYeux.k < 0.25)) return;
      const v = vueYeux ? 1 : voir(s.z / 10), perdu = s.age > 20, z = leve(s.z / 10), suivi = e.suivi === j.pseudo;
      const grand = vueYeux ? 1 : Math.max(1, e.dist / 58), forme = s.mort ? gTombe : gPion;
      let haut = 2;
      gl.bindVertexArray(forme.v);
      if (s.mort) {
        gl.uniform4f(pObj.u.pos, s.x / 10, s.y / 10, z, ((s.r < 0 ? 0 : s.r) * Math.PI) / 180);
        gl.uniform1f(pObj.u.t, grand);
        gl.uniform4f(pObj.u.c, ...COULEURS[j.camp].map((x) => x * 0.55), v < 0.5 ? 0.08 : 0.9);
        gl.drawArrays(gl.TRIANGLES, 0, forme.n);
      } else {
        gl.uniform4f(pObj.u.pos, s.x / 10, s.y / 10, z, ((s.r < 0 ? 0 : s.r) * Math.PI) / 180);
        // Pas : la phase suit la distance parcourue, l'ampleur la vitesse
        const q = etatJoueur(j.p, e.t * 10 - 2), vit = q ? Math.hypot(s.x - q.x, s.y - q.y) / 2 : 0, d = j.vuA ? Math.hypot(s.x - j.vuA[0], s.y - j.vuA[1]) / 10 : 0;
        j.vuA = [s.x, s.y];
        j.phase = (j.phase || 0) + (d < 1 ? d * 4.2 : 0);
        gl.uniform2f(pObj.u.marche, j.phase, Math.min(0.34, vit * 0.09));
        const lu = aTerre(regardLu(j.r, e.t), j.pv, e.t);
        gl.uniform2f(pObj.u.arme, lu ? lu.p : 0, lu ? 0.55 * (1 - lu.vise) * (1 - lu.couche) : 0);
        gl.uniform3f(pObj.u.pose, lu ? lu.accroupi : 0, lu ? lu.couche : 0, lu ? lu.penche : 0);
        haut -= lu ? lu.bas : 0;
        // De loin, les pions grossissent pour rester lisibles
        gl.uniform1f(pObj.u.t, grand);
        // Derrière un étage ou un mur : visible en transparence
        gl.depthFunc(gl.GREATER);
        gl.depthMask(false);
        gl.uniform1f(pObj.u.uni, 1);
        gl.uniform4f(pObj.u.c, ...COULEURS[j.camp], v < 0.5 ? 0.08 : vueYeux ? 0.16 : 0.3);
        gl.drawArrays(gl.TRIANGLES, 0, gPion.n);
        gl.uniform1f(pObj.u.uni, 0);
        gl.depthFunc(gl.LEQUAL);
        gl.depthMask(true);
        gl.uniform4f(pObj.u.c, ...COULEURS[j.camp], v < 0.5 ? 0.14 : perdu ? 0.5 : 1);
        gl.drawArrays(gl.TRIANGLES, 0, gPion.n);
      }
      gl.uniform2f(pObj.u.marche, 0, 0);
      gl.uniform2f(pObj.u.arme, 0, 0);
      gl.uniform3f(pObj.u.pose, 0, 0, 0);
      const p = e.noms || suivi ? ecran(s.x / 10, s.y / 10, z + (s.mort ? 0.5 : haut * grand)) : null;
      if (!p || p[0] < -40 || p[0] > L + 40 || p[1] < -20 || p[1] > H + 40) return;
      j.e.hidden = false;
      j.e.className = `v3-joueur ${j.camp}${s.mort ? ' mort' : ''}${perdu ? ' perdu' : ''}${suivi ? ' suivi' : ''}${p[2] > 125 ? ' loin' : ''}`;
      j.e.style.opacity = v < 0.5 ? 0.25 : '';
      j.e.style.zIndex = s.mort ? 0 : Math.round(1000 - p[2]);
      j.e.style.transform = `translate(${p[0]}px, ${p[1]}px) translate(-50%, -100%)`;
      if (surImage) j.vu = { nom: j.camp === 'moi' ? 'Toi' : j.pseudo, camp: j.camp, x: p[0], y: p[1], mort: s.mort, opacite: v < 0.5 ? 0.25 : 1 };
    });
    // L'arme du joueur, par-dessus tout, balancée par ses pas
    const enMain = vueYeux && armeA(joueurs[iYeux], e.t);
    if (vueYeux && vueYeux.k < 0.05 && !(enMain?.range > 0.99)) {
      const m = vueYeux.marche, r = joueurs[iYeux].f?.length ? 1 - (tirsRecents(joueurs[iYeux].f, e.t, 0.16)[0] ?? 0.16) / 0.16 : balles.reduce((x, c) => (c.tireur === e.yeux && e.t >= c.t && e.t - c.t < 0.16 ? Math.max(x, 1 - (e.t - c.t) / 0.16) : x), 0);
      // Rangée ou sortie : l'arme passe sous l'écran ; rechargement : elle s'abaisse et bascule
      const petit = enMain?.dessin === 3, plein = enMain ? ballesA(joueurs[iYeux], petit ? 1 : 0, e.t)?.recharge || 0 : 0, geste = Math.min(1, Math.sin(plein * Math.PI) * 1.6), bas = (enMain?.range || 0) * 0.4 + geste * 0.045;
      gl.clear(gl.DEPTH_BUFFER_BIT);
      gl.uniform1f(pObj.u.tenue, 2);
      gl.uniformMatrix4fv(pObj.u.vp, false, mul(perspective(0.95, L / H, 0.02, 5), regarder([0, 0, 0], [1, 0, 0], -vueYeux.penche * BASCULE_ARME - geste * 0.4)));
      // En visée, la vitre du viseur vient devant l'œil
      const w = vueYeux.vise * vueYeux.vise * (3 - 2 * vueYeux.vise);
      gl.uniform4f(pObj.u.pos, -r * (0.045 - 0.025 * w) - w * 0.2, Math.sin(vueYeux.pas) * 0.012 * m * (1 - w * 0.8) + w * 0.115, -Math.abs(Math.cos(vueYeux.pas)) * 0.012 * m * (1 - w * 0.8) + r * 0.008 * (1 - w) + w * (0.155 - (petit ? HAUSSE : VITRE)) - bas, 0);
      gl.uniform1f(pObj.u.t, 1);
      gl.uniform4f(pObj.u.c, ...COULEURS[joueurs[iYeux].camp].map((x, k) => x * 0.22 + [0.2, 0.21, 0.23][k]), 1);
      const forme = petit ? gPistolet : gArme;
      gl.bindVertexArray(forme.v);
      gl.drawArrays(gl.TRIANGLES, 0, forme.n);
    }
    surImage?.(toile);
    if (vueYeux && Math.abs(vueYeux.k - (sY.mort ? 1 : 0)) > 0.01 && e.joue) encore = true;
    if (encore) dessiner();
    else if (tourne()) attente = setTimeout(dessiner, 33);
    else e.dernier = 0;
  }

  function lire(oui) {
    if (oui && e.t >= vue.duree - 0.1) e.t = debutAction(vue.chrono);
    e.joue = oui;
    e.dernier = 0;
    surLecture?.(oui);
    dessiner();
  }
  const perte = (x) => x.preventDefault();
  toile.addEventListener('webglcontextlost', perte);
  const reveil = () => dessiner();
  const veille = new MutationObserver(reveil);
  if (tourner) {
    addEventListener('focus', reveil);
    veille.observe(document.body, { childList: true });
    document.querySelectorAll('.fenetre').forEach((f) => veille.observe(f, { attributeFilter: ['hidden'] }));
  }
  recentrer(false);
  return {
    etages,
    recentrer: () => recentrer(true),
    redessiner: dessiner,
    /** Amène doucement la caméra sur un point (mètres) */
    viser(p, dist) { e.vCible = [...p]; if (dist) e.vDist = dist; dessiner(); },
    aller(t) { e.t = Math.min(vue.duree, Math.max(0, t)); surTemps?.(e.t); dessiner(); },
    caler(t) { e.t = Math.min(vue.duree, Math.max(0, t)); dessiner(); },
    lire,
    suivre,
    yeux: voirParLesYeux,
    get dansLesYeux() { return e.yeux; },
    /** Regard du joueur dont on a les yeux, en mètres et radians */
    get regard() {
      const j = e.yeux && joueurs.find((x) => x.pseudo === e.yeux), t = j && Math.min(e.t, j.mort), s = j && etatJoueur(j.p, t * 10), lu = j && regardLu(j.r, t);
      return s ? { x: s.x / 10, y: s.y / 10, a: lu ? lu.a : regardAt(j.p, t * 10, etatJoueur) ?? 0, vise: lu?.vise || 0, accroupi: lu?.accroupi || 0, couche: lu?.couche || 0, etage: etageDe(s.z / 10) } : null;
    },
    etage(i) { e.etage = i; dessiner(); },
    ecarter(oui) { e.ecartVoulu = oui ? 1 : 0; if (vraie && !cadre && joueurs.length) recentrer(); dessiner(); },
    camera(tour, pente, dist) { if (tour != null) e.tour = tour; if (pente != null) e.pente = pente; if (dist != null) e.dist = dist; dessiner(); },
    vitesse(v) { e.vitesse = v; },
    noms(oui) { e.noms = oui; dessiner(); },
    /** Noms affichés à l'écran, pour le film */
    get noms3d() { return joueurs.filter((j) => !j.e.hidden && j.vu).map((j) => j.vu); },
    get t() { return e.t; },
    /** D'où on écoute la manche vue d'en haut : l'endroit regardé, un peu au-dessus */
    get oreille() { return { x: e.cible[0], y: e.cible[1], z: e.cible[2] + e.dist * 0.12, a: null }; },
    get joue() { return e.joue; },
    get suivi() { return e.suivi; },
    detruire() {
      e.detruit = true;
      vraie?.detruire();
      cancelAnimationFrame(e.demande);
      clearTimeout(attente);
      removeEventListener('focus', reveil);
      veille.disconnect();
      taille.disconnect();
      toile.removeEventListener('webglcontextlost', perte);
      // Le cadre reste d'une scène à l'autre : son écouteur gardait toute la scène fermée en mémoire
      boite.removeEventListener('pointerleave', lacher);
      gl.getExtension('WEBGL_lose_context')?.loseContext();
      // Une scène plus récente a pu prendre la place : on n'efface que la sienne
      if (toile.parentElement === boite) boite.innerHTML = '';
    },
  };
}
