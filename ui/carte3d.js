// Décor des maps dans la vue 3D : vrais sols vus du dessus, murs en relief, terrain extérieur avec ses hauteurs.
// Données : cartes/<map>.json (v3) et cartes/<map>-<n>.avif (0 = extérieur, 1… = étages du bas vers le haut), -mini.webp pour les vignettes.

import { heureBoum } from './vols.js';
import { traversees } from './passages.js';
import { creerVision } from './vision.js';
import { meurtrieres } from './tirs.js';
import { boiseries, portesDe } from './portes.js';
import { ambianceDe, MATIERES, PLAFONDS, PAROI, TON } from './ambiances.js';

export const HAUTEUR_MUR = 1.5;
/** Meubles (zones jamais traversées dans les replays) : à hauteur de table, plus bas vus du dessus où les murs sont coupés */
const HAUTEUR_MEUBLE = 0.8, MEUBLE_MAQUETTE = 0.55;

/** Flou léger : donne des bords nets et lisses une fois seuillé à 0,5 (sol et murs suivent le même contour) */
export function adoucir(m, l, h) {
  const a = new Float32Array(l * h), b = new Float32Array(l * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < l; x++) { const i = y * l + x; a[i] = (2 * m[i] + (x ? m[i - 1] : 0) + (x < l - 1 ? m[i + 1] : 0)) / 4; }
  for (let y = 0; y < h; y++) for (let x = 0; x < l; x++) { const i = y * l + x; b[i] = (2 * a[i] + (y ? a[i - l] : 0) + (y < h - 1 ? a[i + l] : 0)) / 4; }
  return b;
}

/** Contour à 0,5 (marching squares) : segments [x1, y1, x2, y2] en cases */
export function contour(f, l, h) {
  const s = [];
  const e = (a, b) => (0.5 - a) / (b - a);
  for (let y = 0; y < h - 1; y++)
    for (let x = 0; x < l - 1; x++) {
      const a = f[y * l + x], b = f[y * l + x + 1], c = f[(y + 1) * l + x + 1], d = f[(y + 1) * l + x];
      const k = (a > 0.5) | ((b > 0.5) << 1) | ((c > 0.5) << 2) | ((d > 0.5) << 3);
      if (!k || k === 15) continue;
      const B = () => [x + e(a, b), y], D = () => [x + 1, y + e(b, c)], H = () => [x + e(d, c), y + 1], G = () => [x, y + e(a, d)];
      const t = { 1: [G, B], 2: [B, D], 3: [G, D], 4: [D, H], 5: [G, B, D, H], 6: [B, H], 7: [G, H], 8: [H, G], 9: [H, B], 10: [B, D, H, G], 11: [H, D], 12: [D, G], 13: [D, B], 14: [B, G] }[k];
      for (let i = 0; i < t.length; i += 2) s.push(...t[i](), ...t[i + 1]());
    }
  return s;
}

/**
 * Côtés des murs le long d'un contour (segments en cases) : les bouts alignés ne font qu'une face.
 * Rend [x, y, k, ombre] par sommet : k = 0 au pied et 1 en haut ; l'ombre dépend de l'orientation.
 */
export function cotes(s) {
  const l = [], colonnes = new Map(), egal = (a, b) => Math.abs(a - b) < 1e-4;
  let rang = null;
  for (let i = 0; i < s.length; i += 4) {
    let [x1, y1, x2, y2] = [s[i], s[i + 1], s[i + 2], s[i + 3]];
    if (egal(y1, y2)) {
      if (x1 > x2) [x1, x2] = [x2, x1];
      if (rang && egal(rang[1], y1) && egal(rang[2], x1)) rang[2] = x2;
      else l.push((rang = [x1, y1, x2, y2]));
    } else if (egal(x1, x2)) {
      if (y1 > y2) [y1, y2] = [y2, y1];
      const cle = Math.round(x1 * 1000), c = colonnes.get(cle);
      if (c && egal(c[3], y1)) c[3] = y2;
      else { const n = [x1, y1, x2, y2]; colonnes.set(cle, n); l.push(n); }
    } else l.push([x1, y1, x2, y2]);
  }
  const o = new Float32Array(l.length * 24);
  let k = 0;
  for (const [x1, y1, x2, y2] of l) {
    const ombre = 0.62 + 0.38 * Math.abs(x2 - x1) / (Math.hypot(x2 - x1, y2 - y1) || 1);
    for (const [x, y, h] of [[x1, y1, 0], [x2, y2, 0], [x2, y2, 1], [x1, y1, 0], [x2, y2, 1], [x1, y1, 1]]) { o[k++] = x + 0.5; o[k++] = y + 0.5; o[k++] = h; o[k++] = ombre; }
  }
  return o;
}

/** Intérieur du bâtiment : ce que le dehors n'atteint pas. Portes et fenêtres (2 m) sont bouchées ; si le dehors entre encore, les ouvertures plus larges aussi. */
export function interieur(m, l, h) {
  for (const R of [2, 3, 4]) { const f = remplir(m, l, h, R); if (f.part > 0.4) return f; }
  return () => true;
}
function remplir(m, l, h, R, pas = 6) {
  const L = Math.ceil(l / pas) + 12, H = Math.ceil(h / pas) + 12;
  const etaler = (g) => { const o = new Uint8Array(L * H); for (let y = R; y < H - R; y++) for (let x = R; x < L - R; x++) if (g[y * L + x]) for (let j = -R; j <= R; j++) o.fill(1, (y + j) * L + x - R, (y + j) * L + x + R + 1); return o; };
  const murs = new Uint8Array(L * H);
  for (let y = 0; y < h; y++) for (let x = 0; x < l; x++) if (m[y * l + x]) murs[(Math.floor(y / pas) + 6) * L + Math.floor(x / pas) + 6] = 1;
  const ferme = etaler(murs), dehors = new Uint8Array(L * H), pile = [0];
  dehors[0] = 1;
  while (pile.length) {
    const i = pile.pop(), x = i % L;
    for (const [n, ok] of [[i - 1, x > 0], [i + 1, x < L - 1], [i - L, i >= L], [i + L, i < L * (H - 1)]]) if (ok && !dehors[n] && !ferme[n]) { dehors[n] = 1; pile.push(n); }
  }
  const bord = etaler(dehors);
  const f = (x, y) => { const i = (Math.floor(y / pas) + 6) * L + Math.floor(x / pas) + 6; return !(bord[i] || dehors[i]); };
  // Part de l'intérieur dans le rectangle des murs
  let [a, b, c, d, n] = [L, H, 0, 0, 0];
  murs.forEach((v, i) => { if (v) { a = Math.min(a, i % L); c = Math.max(c, i % L); b = Math.min(b, (i / L) | 0); d = Math.max(d, (i / L) | 0); } });
  for (let i = 0; i < murs.length; i++) n += !(bord[i] || dehors[i]);
  f.part = c > a ? n / ((c - a + 1) * (d - b + 1)) : 0;
  return f;
}

/** Hauteurs du terrain adoucies : sans cela, le sol fait des bosses et étire le décor */
export function lisser({ l, h, pas, z }, passes = 3) {
  let a = Float32Array.from(z);
  for (let n = 0; n < passes; n++) {
    const b = new Float32Array(a.length);
    for (let y = 0; y < h; y++) for (let x = 0; x < l; x++) {
      let s = 0, c = 0;
      for (let j = Math.max(0, y - 1); j <= Math.min(h - 1, y + 1); j++) for (let i = Math.max(0, x - 1); i <= Math.min(l - 1, x + 1); i++) { s += a[j * l + i]; c++; }
      b[y * l + x] = s / c;
    }
    a = b;
  }
  return { l, h, pas, z: a };
}

/** Terrain : grille de hauteurs (dm) → triangles [x, y, z] en mètres, coordonnées de l'image comprises dans x et y */
export function relief({ l, h, pas, z }, [x0, y0, L, H]) {
  const o = new Float32Array((l - 1) * (h - 1) * 18);
  let k = 0;
  const point = (i, j) => { o[k++] = x0 + Math.min(L, (i + 0.5) * pas); o[k++] = y0 + H - Math.min(H, (j + 0.5) * pas); o[k++] = z[j * l + i] / 10; };
  for (let j = 0; j < h - 1; j++) for (let i = 0; i < l - 1; i++) for (const [a, b] of [[0, 0], [1, 0], [1, 1], [0, 0], [1, 1], [0, 1]]) point(i + a, j + b);
  return o;
}

const VS_TEXTURE = `#version 300 es
in vec3 p; uniform mat4 vp; uniform vec4 zone; uniform float dz; out vec2 uv; out vec3 m;
void main(){ m = p; uv = vec2((p.x - zone.x) / zone.z, 1. - (p.y - zone.y) / zone.w); gl_Position = vp * vec4(p.xy, p.z + dz, 1.); }`;
// Sol : ombre portée des murs (lumière venue d'en haut à gauche), ombre douce à leur pied. Dehors : plus sombre, pour que le bâtiment ressorte.
const FS_TEXTURE = `#version 300 es
precision highp float; in vec2 uv; in vec3 m; uniform sampler2D t; uniform sampler2D plan; uniform float a; uniform float dehors; uniform float pret; uniform float expo; uniform vec4 zone; uniform float pres; uniform float fond; out vec4 o;
uniform int nh; uniform vec4 trappe[8];
float bord(){ float d = 9.; for (int i = 0; i < nh; i++) { vec2 e = abs(m.xy - trappe[i].xy) - trappe[i].zw; d = min(d, max(e.x, e.y)); } return d; }
float hz(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5); }
float grain(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f); return mix(mix(hz(i), hz(i + vec2(1., 0.)), f.x), mix(hz(i + vec2(0., 1.)), hz(i + 1.), f.x), f.y); }
float mur(vec2 q, float n){ vec2 g = textureLod(plan, q, n).rg; return g.r + g.g; }
uniform vec4 ciel;
uniform sampler2D meuble; uniform float dessus;${TON}
void main(){ float mb = texture(meuble, uv).r; if (dessus > .5 && mb < .5) discard; vec2 ec = abs(m.xy - ciel.xy); if (ec.x < ciel.z && ec.y < ciel.w) discard; float trou = bord(); if (trou < 0. && fond < .5) discard; vec4 c = texture(t, uv); float k = c.a * a; if (k < .02) discard;
 vec3 x = clamp(c.rgb + (c.rgb - texture(t, uv, 1.5).rgb) * .3, 0., 1.);
 if (pres > .5) { float w = max(fwidth(m.x), fwidth(m.y));
  // Autour des bâtiments, l'image d'origine est noire : le terrain prend la teinte des alentours, une passerelle ou un toit celle du béton
  float vide = 1. - smoothstep(.03, .1, max(c.r, max(c.g, c.b)));
  // Agrandi, un contour s'étale sur plusieurs pixels de l'image : on trouve ses deux côtés et on resserre le passage de l'un à l'autre
  vec2 texel = 1. / vec2(textureSize(t, 0)); float net = smoothstep(.6, .25, w / (zone.w * texel.y));
  if (net > 0.) {
   const vec3 L = vec3(.3, .59, .11); vec2 e = texel * 1.8;
   vec2 g = vec2(dot(textureLod(t, uv + vec2(e.x, 0.), 0.).rgb - textureLod(t, uv - vec2(e.x, 0.), 0.).rgb, L), dot(textureLod(t, uv + vec2(0., e.y), 0.).rgb - textureLod(t, uv - vec2(0., e.y), 0.).rgb, L)); float force = length(g);
   if (force > .06) {
    vec2 d = g / force * texel * 2.5; vec3 A = textureLod(t, uv - d, 0.).rgb, B = textureLod(t, uv + d, 0.).rgb, AB = B - A; float q = clamp(dot(c.rgb - A, AB) / max(dot(AB, AB), 1e-4), 0., 1.);
    x = mix(x, mix(A, B, smoothstep(.3, .7, q)), net * smoothstep(.06, .22, force));
   }
  }
  x *= 1. + (grain(m.xy * 31.) - .5) * .3 * smoothstep(.05, .008, w) + (grain(m.xy * 150.) - .5) * .28 * smoothstep(.012, .002, w);
  if (dehors > .5) x = mix(x, textureLod(t, uv, 8.).rgb * (.7 + .3 * grain(m.xy * 3.) + .15 * grain(m.xy * 23.)), vide);
  else x = mix(x, vec3(.3, .3, .31) * (.8 + .3 * grain(m.xy * 1.3) + .15 * grain(m.xy * 23.)), vide * (1. - smoothstep(.1, .4, textureLod(plan, uv, 3.).b))); }
 vec2 metre = 1. / zone.zw, pas = vec2(-.62, -.78) * metre; float ombre = 0.;
 for (int i = 1; i <= 7; i++) { float d = float(i) * .15; ombre = max(ombre, smoothstep(.3, .75, mur(uv + pas * d, .6 + d * 1.6)) * (1. - d * .62)); }
 float pied = clamp(mur(uv, 3.) * .5 + mur(uv, 4.6) * .4, 0., .55);
 // Au pied des meubles, une ombre ; leur dessus prend mieux la lumière
 pied = dessus > .5 ? pied * .4 : min(.62, pied + .5 * smoothstep(.05, .6, textureLod(meuble, uv, 2.6).r) + .22 * textureLod(meuble, uv - vec2(.16, .2) / zone.zw, 2.).r);
 float gris = dot(x, vec3(.3, .59, .11));
 vec3 n = normalize(cross(dFdx(m), dFdy(m))); float l = .7 + .3 * abs(dot(n, normalize(vec3(.35, -.45, .82))));
 vec3 ext = mix(vec3(gris) * vec3(.92, .98, 1.08), x, .72) * .62 * l + .012, sol = pow(x, vec3(.8)) * expo; sol = mix(vec3(dot(sol, vec3(.3, .59, .11))), sol, 1. - .45 * clamp(expo - 1., 0., 1.)); sol = sol / (1. + max(vec3(0.), sol - .75) * .6);
 float dedans = (1. - dehors) * smoothstep(.15, .85, textureLod(plan, uv, 3.).b);
 vec2 b = min(uv, 1. - uv); k *= mix(1., smoothstep(0., .12, min(b.x, b.y)), dehors);
 vec3 fini = mix(ext, sol * (1. - .42 * ombre), dedans) * (1. - pied); fini = mix(vec3(.42, .27, .14) * (.55 + .45 * smoothstep(0., .05, trou)), fini, smoothstep(.09, .11, trou)); if (trou < 0.) fini = vec3(.03, .03, .04) + .05 * smoothstep(-.8, 0., trou);
 if (pres > .5) { vec2 s = (fract(m.xy / 3.6) - .5) * 3.; fini *= mix(1., .7 + .55 * exp(-dot(s, s) * .8), dedans); fini = ton(mix(vec3(dot(fini, vec3(.3, .59, .11))), fini, .72)); }
 o = vec4(mix(vec3(.13, .14, .17), fini, pret), k); }`;
const VS_BLOC = `#version 300 es
in vec4 p; uniform mat4 vp; uniform vec4 zone; uniform vec2 cases; uniform float z; uniform float h; out float k; out float s; out vec2 uv; out vec2 m;
void main(){ k = p.z; s = p.w; uv = p.xy / cases; m = vec2(zone.x + uv.x * zone.z, zone.y + zone.w - uv.y * zone.w); gl_Position = vp * vec4(m, z + p.z * h, 1.); }`;
// Côté d'un mur : plâtre (ou planches) éclairé par la pièce qu'il borde, plus sombre au pied
const FS_BLOC = `#version 300 es
precision highp float; in float k; in float s; in vec2 uv; in vec2 m; uniform sampler2D t; uniform sampler2D plan; uniform vec4 zone; uniform vec3 c; uniform float a; uniform float bois; uniform float expo; uniform float pret; uniform vec2 voie; uniform float pres; uniform float haut; uniform vec4 trou[24]; uniform vec4 axe[24]; uniform int nt; uniform int genre; uniform vec4 bas; uniform float z; uniform float h; uniform float base; out vec4 o;
float hz(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5); }
float grain(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f); return mix(mix(hz(i), hz(i + vec2(1., 0.)), f.x), mix(hz(i + vec2(0., 1.)), hz(i + 1.), f.x), f.y); }${TON}${PAROI}
void main(){ float brule = 0.;
 for (int i = 0; i < nt; i++) {
  // Mur ouvert par une charge : bord déchiqueté et noirci
  vec2 e = m - trou[i].xy; float long_ = dot(e, axe[i].xy), y = k * haut; if (abs(dot(e, vec2(-axe[i].y, axe[i].x))) > .4) continue;
  float bord = max(max(abs(long_) - trou[i].z, y - trou[i].w), axe[i].w - y) + axe[i].z * ((grain(vec2(long_, y) * 6.) - .5) * .1 + (grain(vec2(long_, y) * 23.) - .5) * .07);
  if (bord < 0.) discard; brule = max(brule, axe[i].z * (1. - smoothstep(0., .3, bord)));
 }
 vec2 px = 1. / vec2(textureSize(plan, 0)) * 2.;
 vec2 g = vec2(dot(textureLod(plan, uv + vec2(px.x, 0.), 1.).rg - textureLod(plan, uv - vec2(px.x, 0.), 1.).rg, voie), dot(textureLod(plan, uv + vec2(0., px.y), 1.).rg - textureLod(plan, uv - vec2(0., px.y), 1.).rg, voie));
 vec2 n = length(g) > .001 ? -normalize(g * zone.wz) : vec2(0.); vec2 q = uv + n * .75 / zone.zw;
 float piece = smoothstep(.2, .8, textureLod(plan, q, 2.).b);
 vec3 sol = pow(textureLod(t, q, 5.).rgb, vec3(.8)) * expo * pret; float lum = dot(sol, vec3(.3, .59, .11));
 vec3 lumiere = mix(vec3(.36, .39, .45), vec3(.36) + mix(vec3(lum), sol, .6) * .95, piece);
 // Une pièce très claire n'efface pas le grain des murs : au-delà de 0,7 la lumière monte de moins en moins, sans jamais atteindre 1
 float fort = max(lumiere.r, max(lumiere.g, lumiere.b)); if (fort > .7) lumiere *= (.7 + .25 * (1. - exp(-(fort - .7) / .25))) / fort;
 vec3 matiere = c;
 if (bois > 1.5) matiere *= pres > .5 ? .86 + .24 * grain(vec2(m.x * 60. + m.y * 60., k * haut * 4.)) : 1.;
 else if (bois > .5) { float u = (abs(n.x) > abs(n.y) ? m.y : m.x) / .24, f = fract(u); matiere *= .84 + .22 * fract(sin(floor(u) * 12.99) * 43758.5); matiere *= 1. - .55 * (1. - smoothstep(.0, .09, min(f, 1. - f))); }
 else if (pres < .5) matiere *= 1. - .35 * (1. - smoothstep(.06, .085, k)) * smoothstep(.0, .02, k);
 if (pres > .5) {
  // De près : la matière de la map, un soubassement, plinthe et corniche, usure, et des appliques qui éclairent le mur
  float u = abs(n.x) > abs(n.y) ? m.y : m.x, y = k * h + (z - base), w = max(length(fwidth(m)), fwidth(y));
  if (bois < 1.5) {
   matiere = paroi(bois > .5 ? 5 : genre, matiere, vec2(u, y), w);
   if (bas.a > .5) { float sb = 1. - smoothstep(1.04 - w, 1.04 + w, y); vec3 pan = grille(bas.rgb, vec2(u, y - .16), vec2(.62, .86), 0., .02, .55, .1, w); matiere = mix(matiere, pan, sb); matiere = mix(matiere, bas.rgb * 1.35, smoothstep(.035 + w, .035, abs(y - 1.04))); }
   matiere *= .84 + .2 * grain(vec2(u, y) * 1.3) + .1 * (grain(vec2(u, y) * 34.) - .5) * smoothstep(.02, .004, w);
   matiere *= 1. - .22 * smoothstep(.55, .85, grain(vec2(u * .9, y * .5) + 9.)) * smoothstep(1.6, .2, y);
   vec3 bord_ = bas.a > .5 ? bas.rgb : matiere * .5;
   matiere = mix(matiere, bord_ * .8, 1. - smoothstep(.13 - w, .13 + w, y)); matiere = mix(matiere, bord_ * 1.1, smoothstep(haut - .12 - w, haut - .12 + w, y) * .85);
   matiere *= 1. - .5 * smoothstep(.022 + w, .0, abs(y - .13)) - .35 * smoothstep(.02 + w, .0, abs(y - haut + .12));
  }
  float s_ = (fract(u / 3.4) - .5) * 3.4, dy = y - 1.95, cone = exp(-s_ * s_ / (.1 + dy * dy * .55)) * exp(-abs(dy) * .75);
  lumiere = mix(vec3(dot(lumiere, vec3(.3, .59, .11))), lumiere, .35); lumiere = mix(vec3(.5), lumiere, .42) * (1.02 + .2 * smoothstep(.1, haut * .9, y)) + vec3(.95, .8, .58) * cone * .55 * piece;
 }
 matiere *= 1. - .8 * brule;
 vec3 fin = matiere * lumiere * mix(.8, 1.12, s) * mix(pres > .5 ? .78 : .62, 1.05, smoothstep(0., .85, k)); o = vec4(pres > .5 ? ton(fin * 1.12) : fin, a); }`;
// Côté d'un meuble : la couleur de son bord, plus sombre vers le sol, avec le chant du plateau et une plinthe
const FS_MEUBLE = `#version 300 es
precision highp float; in float k; in float s; in vec2 uv; in vec2 m; uniform sampler2D t; uniform sampler2D meuble; uniform vec4 zone; uniform float a; uniform float expo; uniform float pret; uniform float pres; uniform float haut; out vec4 o;
float hz(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5); }${TON}
void main(){ vec2 e = 2. / vec2(textureSize(meuble, 0));
 vec2 g = vec2(textureLod(meuble, uv + vec2(e.x, 0.), 1.).r - textureLod(meuble, uv - vec2(e.x, 0.), 1.).r, textureLod(meuble, uv + vec2(0., e.y), 1.).r - textureLod(meuble, uv - vec2(0., e.y), 1.).r);
 vec2 d = length(g) > .001 ? normalize(g) : vec2(0.), q = uv + d * .16 / zone.zw;
 vec3 c = pow(mix(textureLod(t, q, 1.5).rgb, textureLod(t, q, 4.5).rgb, .55), vec3(.8)) * expo * pret; c = c / (1. + max(vec3(0.), c - .7) * .7);
 float y = k * haut, w = fwidth(y), u = abs(d.x) > abs(d.y) ? m.y : m.x;
 float l = .6 + .16 * dot(d, vec2(-.5, -.8)); l *= mix(.5, 1., smoothstep(0., haut * .8, y));
 l *= 1. + .3 * smoothstep(haut - .05 - w, haut - .05 + w, y) - .45 * smoothstep(.02 + w, 0., abs(y - haut + .055)) * step(w, .03); l *= mix(.6, 1., smoothstep(.07 - w, .07 + w, y));
 if (pres > .5) { float f = abs(fract(u / .62) - .5) * .62, v = fwidth(u); l *= 1. - .4 * smoothstep(.008 + v, 0., .31 - f) * step(v, .03) * step(y, haut - .06); l *= .95 + .1 * hz(vec2(floor(u * 90.), floor(y * 14.))); }
 o = vec4(pres > .5 ? ton(c * l) : c * l, a); }`;
// Dessus des murs : découpé dans le plan flouté, donc lisse même en biais ; arête un peu plus claire
const FS_DESSUS = `#version 300 es
precision highp float; in vec2 uv; in vec3 m; uniform sampler2D plan; uniform vec4 voie; uniform vec3 c; uniform float a; uniform vec4 trou[24]; uniform vec4 axe[24]; uniform int nt; out vec4 o;
void main(){ for (int i = 0; i < nt; i++) { vec2 e = m.xy - trou[i].xy; if (abs(dot(e, vec2(-axe[i].y, axe[i].x))) < .4 && abs(dot(e, axe[i].xy)) < trou[i].z) discard; }
 float v = dot(texture(plan, uv), voie), w = clamp(fwidth(v), .02, .5), k = smoothstep(.5 - w, .5 + w, v) * a; if (k < .05) discard; float bord = 1. - smoothstep(.55, .95, v); o = vec4(c * (.9 + .14 * bord), k); }`;

// Plafond : dalles, et un néon toutes les trois dalles
const FS_PLAFOND = `#version 300 es
precision highp float; in vec2 uv; in vec3 m; uniform sampler2D plan; uniform float a; uniform int genre; uniform vec3 c; out vec4 o;
uniform int nh; uniform vec4 trappe[8];
float bord(){ float d = 9.; for (int i = 0; i < nh; i++) { vec2 e = abs(m.xy - trappe[i].xy) - trappe[i].zw; d = min(d, max(e.x, e.y)); } return d; }
uniform vec4 ciel;${TON}${PAROI}
void main(){ vec2 ec = abs(m.xy - ciel.xy); if (ec.x < ciel.z && ec.y < ciel.w) discard; vec4 q = textureLod(plan, uv, 2.); if (q.b * a < .05) discard;
 float w = max(fwidth(m.x), fwidth(m.y)); vec2 s = (fract(m.xy / 3.6) - .5) * 3.6; float d2 = dot(s, s); vec3 k = c;
 if (genre == 0) k = grille(c, m.xy, vec2(.6), 0., .012, .45, .08, w);
 else if (genre == 2) k = grille(c, m.xy, vec2(4., .14), .5, .005, .4, .3, w);
 else if (genre == 1) {
  // Poutres tous les 1,8 m, un flanc éclairé et l'autre dans l'ombre
  k = grille(c * 1.05, m.xy, vec2(5., .2), .5, .005, .5, .25, w); float p = (fract(m.x / 1.8) - .5) * 1.8, b = abs(p) - .13;
  k *= 1. - .5 * smoothstep(.4, 0., b); k = mix(c * (.62 + .25 * cel(vec2(floor(m.y * 1.4), floor(m.x / 1.8)))), k, smoothstep(-w, w, b)); k *= 1. + .5 * smoothstep(.02 + w, 0., abs(p + .13)) - .4 * smoothstep(.02 + w, 0., abs(p - .13)); }
 k *= .5 + vec3(1., .86, .62) * exp(-d2 * 1.1) * 1.05; float r = sqrt(d2), rond = genre == 0 ? max(abs(s.x) - .28, abs(s.y) - .28) + .1 : r;
 k = mix(k, vec3(.12), smoothstep(.135 + w, .135, rond)); k = mix(k, vec3(1.5, 1.3, 1.), smoothstep(.1 + w, .1, rond));
 float trou = bord(); k = trou < 0. ? vec3(.035, .035, .045) + .05 * smoothstep(-.9, 0., trou) : mix(vec3(.42, .27, .14), k, smoothstep(.09, .11, trou));
 k *= 1. - .5 * clamp(textureLod(plan, uv, 3.5).r + textureLod(plan, uv, 3.5).g, 0., 1.); o = vec4(ton(k), smoothstep(.1, .5, q.b) * a); }`;

// Toit, vu d'au-dessus : lés de bitume gravillonné, bord plus clair
const FS_TOIT = `#version 300 es
precision highp float; in vec2 uv; in vec3 m; uniform sampler2D plan; uniform float a; out vec4 o;
float hz(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5); }
float grain(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f); return mix(mix(hz(i), hz(i + vec2(1., 0.)), f.x), mix(hz(i + vec2(0., 1.)), hz(i + 1.), f.x), f.y); }
uniform vec4 ciel;
void main(){ vec2 ec = abs(m.xy - ciel.xy); if (ec.x < ciel.z && ec.y < ciel.w) discard; vec4 q = textureLod(plan, uv, 2.); float plein = clamp(q.r + q.g + q.b, 0., 1.); if (plein * a < .4) discard;
 float w = max(fwidth(m.x), fwidth(m.y)), le = m.y / 1.05, f = abs(fract(le) - .5), l = fwidth(le);
 vec3 k = vec3(.2, .205, .22) * (.82 + .3 * grain(m.xy * .35) + .12 * hz(vec2(floor(le), 3.)));
 k *= 1. + (grain(m.xy * 42.) - .5) * .5 * smoothstep(.04, .006, w); k *= 1. - .35 * smoothstep(.47 - l, .49 + l, f) * smoothstep(.3, .05, l);
 k = mix(vec3(.34, .345, .36), k, smoothstep(.55, .95, textureLod(plan, uv, 3.5).b + textureLod(plan, uv, 3.5).r + textureLod(plan, uv, 3.5).g)); o = vec4(k, a); }`;

// Couleurs : côtés puis dessus
const CADRE = [0.44, 0.33, 0.25], MUR = [[0.8, 0.79, 0.78], [0.72, 0.74, 0.78]], CASSABLE = [[0.92, 0.63, 0.36], [0.76, 0.52, 0.29]], VITRE = [0.55, 0.78, 0.95], APPUI = 0.42;

/** Éloigne un point (cases) des murs à moins de `r` cases : l'œil ne doit pas finir dans la cloison que le joueur longe */
export function degager(m, l, h, x, y, r) {
  for (let n = 0; n < 4; n++) {
    let ax = 0, ay = 0, pire = 0;
    for (let j = Math.max(0, Math.floor(y - r)); j <= Math.min(h - 1, y + r); j++) for (let i = Math.max(0, Math.floor(x - r)); i <= Math.min(l - 1, x + r); i++) {
      if (!m[j * l + i]) continue;
      const dx = x - i - 0.5, dy = y - j - 0.5, d = Math.hypot(dx, dy);
      if (d >= r || d < 1e-6) continue;
      const k = r - d;
      ax += (dx / d) * k; ay += (dy / d) * k; pire = Math.max(pire, k);
    }
    const a = Math.hypot(ax, ay);
    if (!pire || a < 1e-6) break;
    x += (ax / a) * pire; y += (ay / a) * pire;
  }
  return [x, y];
}

// Ce qui ouvre un mur cassable : demi-largeur et hauteur du trou (m), délai avant l'explosion (s)
export const BRECHES = {
  'Charge exothermique': [1.15, 2.15, 5], 'S.E.L.M.A.': [0.7, 2, 4], 'X-KAIROS': [0.65, 1.9, 3], 'Charge de brèche lourde': [0.95, 2.15, 5], 'Charge de brèche M120': [0.9, 2.05, 1.6],
  'Charge de brèche': [0.6, 2.1, 3], 'Lance explosive LV': [0.6, 1.9, 2.5], 'Grenade à impact': [0.55, 1.9, 0.5],
};
export const MAX_TROUS = 24;
/** Hauteur du sol au-dessus de l'étage près d'un point (pièces surélevées) : celle des joueurs qui y passent */
function solAutour(joueurs, x, y, z) {
  const l = [];
  for (const { p } of joueurs) for (let i = 0; i < p.length; i += 5) {
    const d = p[i + 3] / 10 - z;
    if (d > -0.6 && d < 2 && Math.abs(p[i + 1] / 10 - x) < 2.5 && Math.abs(p[i + 2] / 10 - y) < 2.5) l.push(d);
  }
  return l.length ? Math.max(0, l.sort((a, b) => a - b)[l.length >> 1]) : 0;
}
/** Murs ouverts pendant la manche : une charge posée à moins de 70 cm d'un mur cassable, jamais ailleurs.
 *  niveaux : [{ z, cassables }] (cases de 0 ou 1). Renvoie [{ t, etage, x, y, demi, haut, dx, dy }], le mur suivant (dx, dy). */
export function trousDe(gadgets, niveaux, { zone, l, h }, joueurs = [], morts = []) {
  const out = [];
  /** Mur du masque le plus proche d'un point : [x, y, dx, dy, distance], collé au mur et dans son sens */
  const murPres = (etage, quoi, x, y) => {
    const masque = niveaux[etage][quoi], [x0, y0, L, H] = niveaux[etage].zone || zone, r = Math.ceil((1.2 / L) * l), m = L / l;
    const i0 = ((x - x0) / L) * l, j0 = ((y0 + H - y) / H) * h, cases = [];
    for (let j = Math.floor(j0 - r); j <= j0 + r; j++) for (let i = Math.floor(i0 - r); i <= i0 + r; i++) if (i >= 0 && j >= 0 && i < l && j < h && masque[j * l + i]) cases.push([x0 + (i + 0.5) * m, y0 + H - (j + 0.5) * m]);
    if (!cases.length) return null;
    const loin = (c) => Math.hypot(c[0] - x, c[1] - y), pres = cases.reduce((a, c) => (loin(c) < loin(a) ? c : a));
    // Sens du mur : axe principal des cases autour du point touché
    const ici = cases.filter((c) => Math.hypot(c[0] - pres[0], c[1] - pres[1]) < 0.75), cx = ici.reduce((s, c) => s + c[0], 0) / ici.length, cy = ici.reduce((s, c) => s + c[1], 0) / ici.length;
    let xx = 0, yy = 0, xy = 0;
    for (const c of ici) { const a = c[0] - cx, d = c[1] - cy; xx += a * a; yy += d * d; xy += a * d; }
    const a = 0.5 * Math.atan2(2 * xy, xx - yy), dx = Math.cos(a), dy = Math.sin(a), le = (x - cx) * dx + (y - cy) * dy;
    return [cx + le * dx, cy + le * dy, dx, dy, loin(pres)];
  };
  for (const g of gadgets) {
    const b = BRECHES[g.nom];
    if (!b || !g.fin || !(g.fin[0] || g.fin[1]) || heureBoum(g, 1) === Infinity) continue;
    const z = g.fin[2] / 10, etage = niveaux.reduce((e, n, i) => (z >= n.z - 0.6 ? i : e), 0), mur = murPres(etage, 'cassables', g.fin[0] / 10, g.fin[1] / 10);
    if (!mur || mur[4] > 0.7) continue;
    const [px, py, dx, dy] = mur;
    // Deux charges au même endroit : un seul trou, le plus tôt et le plus large
    const deja = out.find((t) => t.etage === etage && Math.hypot(t.x - px, t.y - py) < 0.5);
    if (deja) { deja.t = Math.min(deja.t, heureBoum(g, b[2])); deja.demi = Math.max(deja.demi, b[0]); continue; }
    out.push({ t: heureBoum(g, b[2]), etage, x: px, y: py, demi: b[0], haut: b[1] + solAutour(joueurs, px, py, niveaux[etage].z), dx, dy, brut: 1 });
  }
  // Un joueur passe à travers : porte absente du plan (ouverte depuis toujours) ou mur cassable ouvert autrement
  for (const v of niveaux[0]?.murs ? traversees(joueurs, morts, niveaux, { zone, l, h }) : []) {
    const t = v.souple ? v.t - 0.4 : -1, deja = out.find((o) => o.etage === v.etage && Math.abs((v.x - o.x) * o.dx + (v.y - o.y) * o.dy) < o.demi - 0.15 && Math.abs((v.x - o.x) * o.dy - (v.y - o.y) * o.dx) < 0.5);
    if (deja) { deja.t = Math.min(deja.t, t); continue; }
    // Le mur est en travers du chemin : dans un angle, seul le sens du joueur est sûr
    let [px, py, dx, dy] = murPres(v.etage, v.souple ? 'cassables' : 'murs', v.x, v.y) ?? [v.x, v.y, -v.vy, v.vx];
    if (Math.abs(dx * v.vx + dy * v.vy) > 0.8) [px, py, dx, dy] = [v.x, v.y, -v.vy, v.vx];
    out.push({ t, etage: v.etage, x: px, y: py, demi: v.souple ? 0.6 : 0.5, haut: 2.1 + solAutour(joueurs, px, py, niveaux[v.etage].z), dx, dy, brut: v.souple ? 1 : 0 });
  }
  return out.sort((a, b) => a.t - b.t);
}

const MAX_TRAPPES = 8;
/** Trappes ouvertes pendant la manche : quelqu'un tombe à travers, ou une charge de brèche est posée dessus (ou dessous).
 *  niveaux : [{ z, trappes: [[x, y, demi-largeur, demi-hauteur]] }], en mètres. Renvoie [{ t, etage, place }] */
export function trappesDe(vue, niveaux) {
  const out = new Map(), ouvrir = (etage, place, t) => { const deja = out.get(place); if (!deja || t < deja.t) out.set(place, { t, etage, place }); };
  const pres = (x, y, bas, haut, marge, t) => niveaux.forEach((n, etage) => { for (const p of n.trappes || []) if (n.z >= bas && n.z <= haut && Math.abs(x - p[0]) < p[2] + marge && Math.abs(y - p[1]) < p[3] + marge) ouvrir(etage, p, t); });
  for (const { p } of vue.joueurs) for (let a = 0; a + 5 < p.length; a += 5) {
    // Chute : 2 m de descente en 1,2 s, presque à la verticale, depuis un sol à cette hauteur
    if (a && p[a - 2] - p[a + 3] > 3) continue;
    let b = a;
    while (b + 5 < p.length && p[b + 5] - p[a] <= 12) b += 5;
    if (p[a + 3] - p[b + 3] < 20 || !(p[a + 1] || p[a + 2]) || !(p[b + 1] || p[b + 2]) || Math.hypot(p[b + 1] - p[a + 1], p[b + 2] - p[a + 2]) > 25) continue;
    pres((p[a + 1] + p[b + 1]) / 20, (p[a + 2] + p[b + 2]) / 20, p[a + 3] / 10 - 1.2, p[a + 3] / 10 + 1.2, 0.5, p[a] / 10 - 0.3);
  }
  for (const g of vue.gadgets || []) {
    const b = BRECHES[g.nom];
    if (b && g.fin && (g.fin[0] || g.fin[1]) && heureBoum(g, 1) < Infinity) pres(g.fin[0] / 10, g.fin[1] / 10, g.fin[2] / 10 - 0.7, g.fin[2] / 10 + 0.7, 0.15, heureBoum(g, b[2]));
  }
  return [...out.values()].sort((a, b) => a.t - b.t);
}

/** Prépare le décor pour un contexte WebGL ; `redessiner` est appelé quand une image arrive */
export function creerCarte(gl, plan, { programme, tableau, decoder, redessiner, dossier = 'cartes/', leger = false }) {
  const pToit = programme(VS_TEXTURE, FS_TOIT), pPlafond = programme(VS_TEXTURE, FS_PLAFOND), pTexture = programme(VS_TEXTURE, FS_TEXTURE), pBloc = programme(VS_BLOC, FS_BLOC), pMeuble = programme(VS_BLOC, FS_MEUBLE), pDessus = programme(VS_TEXTURE, FS_DESSUS), { zone, l, h } = plan, aniso = gl.getExtension('EXT_texture_filter_anisotropic');
  const style = ambianceDe(plan.nom), rdcStyle = Math.max(0, plan.niveaux.findIndex((n) => n.rdc));
  let vivant = true;
  const reglerTexture = () => {
    for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
    if (aniso) gl.texParameterf(gl.TEXTURE_2D, aniso.TEXTURE_MAX_ANISOTROPY_EXT, Math.min(8, gl.getParameter(aniso.MAX_TEXTURE_MAX_ANISOTROPY_EXT)));
  };
  const texture = (fichier) => {
    const t = { t: gl.createTexture(), pret: 0 };
    gl.bindTexture(gl.TEXTURE_2D, t.t);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([34, 36, 44, 0]));
    const poser = (im) => {
      if (!vivant || gl.isContextLost()) return;
      gl.bindTexture(gl.TEXTURE_2D, t.t);
      gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, im);
      gl.generateMipmap(gl.TEXTURE_2D);
      reglerTexture();
      t.pret = 1;
      redessiner();
    };
    // Chargée au premier affichage de l'étage et décodée hors du fil de l'interface : grande image, sans à-coup
    t.charger = () => {
      t.charger = null;
      fetch(dossier + fichier).then((r) => r.blob()).then((b) => createImageBitmap(b, leger ? { premultiplyAlpha: 'none', resizeWidth: 1024, resizeQuality: 'high' } : { premultiplyAlpha: 'none' })).then((im) => { poser(im); im.close(); }).catch(() => {
        const im = new Image();
        im.onload = () => poser(im);
        im.src = dossier + fichier;
      });
    };
    return t;
  };
  const plaine = ([x0, y0, L, H]) => tableau(new Float32Array([x0, y0, 0, x0 + L, y0, 0, x0 + L, y0 + H, 0, x0, y0, 0, x0 + L, y0 + H, 0, x0, y0 + H, 0]), [[pTexture.a('p'), 3]]);
  const premier = plan.niveaux.findIndex((n) => n.rdc);
  const niveaux = plan.niveaux.map((n, rang) => {
    // Chaque étage a sa zone : les images sont en perspective, plus un étage est haut, plus il y paraît grand
    const [x0, y0, L, H] = n.zone || zone;
    const masques = [n.murs, n.cassables, n.fenetres || ''].map((texte) => decoder(texte, l * h)), champs = masques.map((m) => adoucir(m, l, h)), dedans = rang < premier ? () => true : interieur(masques[0].map((v, i) => v | masques[1][i] | masques[2][i]), l, h);
    // Étendue de l'étage (mètres) : sert à cadrer la caméra
    const bat = [Infinity, Infinity, -Infinity, -Infinity];
    const [murs, cassables, fenetres] = champs.map((f) => cotes(contour(f, l, h)));
    for (let i = 0; i < murs.length; i += 24) { const x = x0 + (murs[i] / l) * L, y = y0 + H - (murs[i + 1] / h) * H; bat[0] = Math.min(bat[0], x); bat[1] = Math.min(bat[1], y); bat[2] = Math.max(bat[2], x); bat[3] = Math.max(bat[3], y); }
    const rg = new Uint8Array(l * h * 4), p = gl.createTexture();
    for (let i = 0; i < l * h; i++) { rg[i * 4] = champs[0][i] * 255; rg[i * 4 + 1] = champs[1][i] * 255; rg[i * 4 + 2] = dedans(i % l, (i / l) | 0) ? 255 : 0; rg[i * 4 + 3] = champs[2][i] * 255; }
    gl.bindTexture(gl.TEXTURE_2D, p);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, l, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, rg);
    gl.generateMipmap(gl.TEXTURE_2D);
    reglerTexture();
    const meubles = n.meubles ? decoder(n.meubles, l * h) : null, champ = meubles && adoucir(meubles, l, h), tm = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, tm);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, champ ? l : 1, champ ? h : 1, 0, gl.RED, gl.UNSIGNED_BYTE, champ ? Uint8Array.from(champ, (x) => x * 255) : new Uint8Array(1));
    gl.generateMipmap(gl.TEXTURE_2D);
    reglerTexture();
    const plein = new Uint8Array(l * h);
    for (let i = 0; i < plein.length; i++) plein[i] = masques[0][i] | masques[1][i] | masques[2][i];
    return { z: n.z / 10, trappes: n.trappes, ciel: n.ciel, zone: [x0, y0, L, H], plat: plaine([x0, y0, L, H]), rdc: n.rdc, plein, masques, tm, meubles: tableau(champ ? cotes(contour(champ, l, h)) : new Float32Array(0), [[pMeuble.a('p'), 4]]), emprise: bat[0] < bat[2] ? bat : [x0, y0, x0 + L, y0 + H], t: texture(n.img), plan: p, murs: tableau(murs, [[pBloc.a('p'), 4]]), cassables: tableau(cassables, [[pBloc.a('p'), 4]]), fenetres: tableau(fenetres, [[pBloc.a('p'), 4]]), expo: n.expo || 1.1 };
  });
  const dehors = { t: texture(plan.exterieur), g: tableau(relief(lisser(plan.terrain), zone), [[pTexture.a('p'), 3]]) };
  const rdc = Math.max(0, niveaux.findIndex((n) => n.rdc)), sansMeuble = { tm: gl.createTexture() };
  gl.bindTexture(gl.TEXTURE_2D, sansMeuble.tm);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, 1, 1, 0, gl.RED, gl.UNSIGNED_BYTE, new Uint8Array(1));
  gl.generateMipmap(gl.TEXTURE_2D);

  /** Linteaux et encadrements des portes d'un étage, calculés à la première vue par les yeux */
  let joueurs = [];
  const encadrer = (n, haut) => {
    if (n.portes) return n.portes;
    const [x0, y0, L, H] = n.zone, portes = portesDe(n.masques[0].map((v, i) => v | n.masques[1][i] | n.masques[2][i]), l, h, L / l);
    const sols = portes.map((p) => solAutour(joueurs, x0 + ((p.x0 + p.x1) / 2 / l) * L, y0 + H - ((p.y0 + p.y1) / 2 / h) * H, n.z)).map((s) => (s > 0.3 ? s : 0));
    const b = boiseries(portes, haut, L / l, sols), poser = (d) => tableau(d, [[pBloc.a('p'), 4]]);
    return (n.portes = { linteaux: poser(b.linteaux), cadres: poser(b.cadres) });
  };

  /** visibles : opacité voulue de chaque niveau (0 à 1) */
  let trappes = [];
  /** Cour à ciel ouvert (`ciel` du plan : x, y, demi-largeur, demi-hauteur) : ni sol d'étage, ni plafond, ni toit */
  const ouvrirCiel = (o, n) => gl.uniform4fv(o.u.ciel, n?.ciel || [0, 0, -1, -1]);
  function dessiner(vp, leve, visibles, dedans = null, trous = [], t = 0) {
    const trouer = (o, etage) => {
      const l = trappes.filter((x) => x.etage === etage && x.t <= t).slice(0, MAX_TRAPPES);
      gl.uniform1i(o.u.nh, l.length);
      if (l.length) gl.uniform4fv(o.u['trappe[0]'] ?? o.u.trappe, l.flatMap((x) => x.place));
    };
    // Trous d'un étage, pour ses murs cassables seulement (`liste` vide : rien n'est ouvert)
    const percer = (o, liste) => {
      gl.uniform1i(o.u.nt, liste.length);
      if (!liste.length) return;
      gl.uniform4fv(o.u['trou[0]'] ?? o.u.trou, liste.flatMap((t) => [t.x, t.y, t.demi, t.haut]));
      gl.uniform4fv(o.u['axe[0]'] ?? o.u.axe, liste.flatMap((t) => [t.dx, t.dy, t.brut, t.bas ?? -1]));
    };
    const plaque = (o, champ, g, dz, a, ici) => {
      gl.useProgram(o.p);
      gl.uniformMatrix4fv(o.u.vp, false, vp);
      gl.uniform4fv(o.u.zone, ici);
      gl.uniform1f(o.u.dz, dz);
      gl.uniform1f(o.u.a, a);
      gl.uniform1i(o.u.plan, 1);
      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_2D, champ);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindVertexArray(g.v);
    };
    const image = (t, champ, g, dz, a, ici, dehors, expo = 1.1, etage = -1, dessus = 0) => {
      plaque(pTexture, champ, g, dz, a, ici);
      trouer(pTexture, etage);
      ouvrirCiel(pTexture, niveaux[etage]);
      gl.uniform1f(pTexture.u.fond, (visibles[etage - 1] ?? 0) < 0.02 ? 1 : 0); // rien dessous : trou sombre
      gl.uniform1f(pTexture.u.dehors, dehors);
      gl.uniform1f(pTexture.u.expo, expo);
      gl.uniform1f(pTexture.u.pret, t.pret);
      gl.uniform1f(pTexture.u.pres, dedans ? 1 : 0);
      gl.uniform3fv(pTexture.u.teinte, style.teinte);
      gl.uniform1i(pTexture.u.meuble, 2);
      gl.uniform1f(pTexture.u.dessus, dessus);
      gl.activeTexture(gl.TEXTURE2);
      gl.bindTexture(gl.TEXTURE_2D, (niveaux[etage] ?? sansMeuble).tm);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, t.t);
      gl.drawArrays(gl.TRIANGLES, 0, g.n);
    };
    // Le terrain d'abord, puis sa profondeur est oubliée : il ne cache jamais un joueur ni le sous-sol
    dehors.t.charger?.();
    if (dehors.t.pret) {
      const n = niveaux[rdc];
      gl.depthMask(true);
      image(dehors.t, n.plan, dehors.g, leve(n.z) - n.z - 0.2, 0.65 + 0.35 * visibles[rdc], n.zone, 1);
      gl.clear(gl.DEPTH_BUFFER_BIT);
    }
    niveaux.forEach((n, i) => {
      const a = visibles[i], z = leve(n.z);
      if (a < 0.02) return;
      // À travers les yeux : murs jusqu'au plafond, appuis et linteaux à leur vraie hauteur
      const suivant = niveaux[i + 1]?.z, haut = dedans ? Math.min(4.2, Math.max(2.5, suivant != null ? suivant - n.z : 3)) : HAUTEUR_MUR, appui = dedans ? 0.95 : APPUI, linteau = dedans ? 2.15 : HAUTEUR_MUR;
      n.t.charger?.();
      gl.depthMask(a > 0.6);
      image(n.t, n.plan, n.plat, z, a, n.zone, 0, n.expo, i);
      if (n.meubles.n && n.t.pret) {
        const hm = dedans ? HAUTEUR_MEUBLE : MEUBLE_MAQUETTE;
        image(n.t, n.plan, n.plat, z + hm, a, n.zone, 0, n.expo, i, 1);
        gl.useProgram(pMeuble.p);
        gl.uniformMatrix4fv(pMeuble.u.vp, false, vp);
        gl.uniform4fv(pMeuble.u.zone, n.zone);
        gl.uniform2f(pMeuble.u.cases, l, h);
        gl.uniform1i(pMeuble.u.meuble, 2);
        for (const [k, v] of [['z', z], ['h', hm], ['haut', hm], ['a', a], ['expo', n.expo], ['pret', n.t.pret], ['pres', dedans ? 1 : 0]]) gl.uniform1f(pMeuble.u[k], v);
        gl.uniform3fv(pMeuble.u.teinte, style.teinte);
        gl.bindVertexArray(n.meubles.v);
        gl.drawArrays(gl.TRIANGLES, 0, n.meubles.n);
      }
      gl.useProgram(pBloc.p);
      gl.uniformMatrix4fv(pBloc.u.vp, false, vp);
      gl.uniform4fv(pBloc.u.zone, n.zone);
      gl.uniform2f(pBloc.u.cases, l, h);
      gl.uniform1i(pBloc.u.plan, 1);
      gl.uniform1f(pBloc.u.expo, n.expo);
      gl.uniform1f(pBloc.u.pret, n.t.pret);
      gl.uniform1f(pBloc.u.pres, dedans ? 1 : 0);
      gl.uniform1f(pBloc.u.haut, haut);
      // Par les yeux, les murs prennent la matière et la couleur de la map ; un mur cassable reste en planches
      const [matiere, ton, bas] = i < rdcStyle ? style.cave : style.murs, mur = dedans ? ton : MUR[0], planche = dedans ? ton.map((x, k) => x * 0.45 + [0.5, 0.31, 0.17][k] * 0.55) : CASSABLE[0];
      gl.uniform1i(pBloc.u.genre, MATIERES[matiere]);
      gl.uniform4fv(pBloc.u.bas, bas ? [...bas, 1] : [0, 0, 0, 0]);
      gl.uniform3fv(pBloc.u.teinte, style.teinte);
      gl.uniform1f(pBloc.u.base, z);
      const cote = (g, couleur, voie, bois, bas, sommet, opacite) => {
        if (!g.n) return;
        gl.uniform3fv(pBloc.u.c, couleur);
        gl.uniform2fv(pBloc.u.voie, voie);
        gl.uniform1f(pBloc.u.bois, bois);
        gl.uniform1f(pBloc.u.z, z + bas);
        gl.uniform1f(pBloc.u.h, sommet - bas);
        gl.uniform1f(pBloc.u.a, a * opacite);
        gl.bindVertexArray(g.v);
        gl.drawArrays(gl.TRIANGLES, 0, g.n);
      };
      // Les impacts de balles (`bas`) ne se voient que de l'intérieur ; les grands trous passent d'abord
      const tous = trous.filter((t) => t.etage === i), grands = tous.filter((t) => t.bas == null), ouverts = (dedans ? [...grands, ...tous.filter((t) => t.bas != null)] : grands).slice(0, MAX_TROUS);
      percer(pBloc, ouverts);
      cote(n.murs, mur, [1, 0], 0, 0, haut, 1);
      cote(n.cassables, planche, [0, 1], 1, 0, haut, 1);
      percer(pBloc, []);
      cote(n.fenetres, mur, [0, 0], 0, 0, appui, 1);
      if (dedans) {
        cote(n.fenetres, mur, [0, 0], 0, linteau, haut, 1);
        const p = encadrer(n, haut);
        cote(p.linteaux, mur, [0, 0], 0, 0, haut, 1);
        cote(p.cadres, CADRE, [0, 0], 2, 0, haut, 1);
      }
      const dessus = (hauteur, voie, couleur, opacite, perces = []) => {
        plaque(pDessus, n.plan, n.plat, z + hauteur, a * opacite, n.zone);
        percer(pDessus, perces);
        gl.uniform4fv(pDessus.u.voie, voie);
        gl.uniform3fv(pDessus.u.c, couleur);
        gl.drawArrays(gl.TRIANGLES, 0, n.plat.n);
      };
      if (dedans) {
        // Dernier étage, œil au-dessus : le toit, sinon les pièces se verraient comme dans une maison de poupée
        if (i === dedans.etage && suivant == null && dedans.oeil > z + haut + 0.2) { plaque(pToit, n.plan, n.plat, z + haut + 0.02, 1, n.zone); ouvrirCiel(pToit, n); gl.drawArrays(gl.TRIANGLES, 0, n.plat.n); }
        else if (i === dedans.etage && dedans.plafond > 0.02) { plaque(pPlafond, n.plan, n.plat, z + haut, dedans.plafond, n.zone); gl.uniform1i(pPlafond.u.genre, PLAFONDS[style.plafond[0]]); gl.uniform3fv(pPlafond.u.c, style.plafond[1]); gl.uniform3fv(pPlafond.u.teinte, style.teinte); trouer(pPlafond, i + 1); ouvrirCiel(pPlafond, niveaux[i + 1] || n); gl.drawArrays(gl.TRIANGLES, 0, n.plat.n); }
      } else {
        dessus(HAUTEUR_MUR, [1, 0, 0, 0], MUR[1], 1, grands);
        dessus(HAUTEUR_MUR, [0, 1, 0, 0], CASSABLE[1], 1, grands);
      }
      if (!n.fenetres.n) return;
      dessus(appui, [0, 0, 0, 1], dedans ? (bas || ton).map((x) => x * 0.62) : MUR[1], 1);
      // Vitres : en dernier, sans cacher ce qu'il y a derrière
      gl.depthMask(false);
      gl.useProgram(pBloc.p);
      cote(n.fenetres, VITRE, [0, 0], 0, appui, linteau, dedans ? 0.1 : 0.2);
      if (!dedans) dessus(HAUTEUR_MUR, [0, 0, 0, 1], VITRE, 0.35);
    });
    gl.depthMask(true);
  }
  /** Place de l'œil à l'étage i, à au moins 28 cm des murs (mètres) ; un écart de plus de 90 cm n'est pas suivi */
  const place = (x, y, i) => {
    const [x0, y0, L, H] = niveaux[i].zone;
    const [a, b] = degager(niveaux[i].plein, l, h, ((x - x0) / L) * l, ((y0 + H - y) / H) * h, (0.28 / L) * l), X = x0 + (a / l) * L, Y = y0 + H - (b / h) * H;
    return Math.hypot(X - x, Y - y) < 0.9 ? [X, Y] : [x, y];
  };
  /** Portes et murs ouverts de la manche ; l'œil peut ensuite y passer */
  const trous = (vue, etatJoueur) => {
    joueurs = vue.joueurs;
    trappes = trappesDe(vue, niveaux);
    const etages = niveaux.map((n) => ({ z: n.z, zone: n.zone, murs: n.masques[0], cassables: n.masques[1], fenetres: n.masques[2] })), l1 = trousDe(vue.gadgets || [], etages, plan, vue.joueurs, vue.morts);
    for (const t of l1) for (let u = -t.demi; u <= t.demi; u += 0.06) for (let v = -0.4; v <= 0.4; v += 0.06) {
      const [x0, y0, L, H] = niveaux[t.etage].zone;
      const i = Math.floor(((t.x + u * t.dx - v * t.dy - x0) / L) * l), j = Math.floor(((y0 + H - t.y - u * t.dy - v * t.dx) / H) * h);
      if (i >= 0 && j >= 0 && i < l && j < h) niveaux[t.etage].plein[j * l + i] = 0;
    }
    return [...l1, ...meurtrieres((vue.coups || []).filter((c) => !c.par).map((c) => ({ ...c, tete: c.tete || vue.morts.some((m) => m.headshot && m.victime === c.victime && Math.abs(m.t - c.t) < 0.3) })), vue.joueurs, etages, plan, l1, etatJoueur)];
  };
  const vision = creerVision(niveaux.map((n) => ({ zone: n.zone, murs: n.masques[0], cassables: n.masques[1] })), plan);
  return { place, trous, vision, niveaux: niveaux.map((n) => n.z), rdc, emprises: niveaux.map((n) => n.emprise), dessiner, detruire() { vivant = false; } };
}
