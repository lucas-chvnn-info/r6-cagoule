// Décor des maps dans la vue 3D : vrais sols vus du dessus, murs en relief, terrain extérieur avec ses hauteurs.
// Données : cartes/<map>.json (v3) et cartes/<map>-<n>.avif (0 = extérieur, 1… = étages du bas vers le haut), -mini.webp pour les vignettes.

export const HAUTEUR_MUR = 1.5;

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
precision highp float; in vec2 uv; in vec3 m; uniform sampler2D t; uniform sampler2D plan; uniform float a; uniform float dehors; uniform float pret; uniform float expo; uniform vec4 zone; out vec4 o;
float mur(vec2 q, float n){ vec2 g = textureLod(plan, q, n).rg; return g.r + g.g; }
void main(){ vec4 c = texture(t, uv); float k = c.a * a; if (k < .02) discard;
 vec3 x = clamp(c.rgb + (c.rgb - texture(t, uv, 1.5).rgb) * .3, 0., 1.);
 vec2 metre = 1. / zone.zw, pas = vec2(-.62, -.78) * metre; float ombre = 0.;
 for (int i = 1; i <= 7; i++) { float d = float(i) * .15; ombre = max(ombre, smoothstep(.3, .75, mur(uv + pas * d, .6 + d * 1.6)) * (1. - d * .62)); }
 float pied = clamp(mur(uv, 3.) * .5 + mur(uv, 4.6) * .4, 0., .55);
 float gris = dot(x, vec3(.3, .59, .11));
 vec3 n = normalize(cross(dFdx(m), dFdy(m))); float l = .7 + .3 * abs(dot(n, normalize(vec3(.35, -.45, .82))));
 vec3 ext = mix(vec3(gris) * vec3(.92, .98, 1.08), x, .72) * .62 * l + .012, sol = pow(x, vec3(.8)) * expo; sol = mix(vec3(dot(sol, vec3(.3, .59, .11))), sol, 1. - .45 * clamp(expo - 1., 0., 1.)); sol = sol / (1. + max(vec3(0.), sol - .75) * .6);
 float dedans = (1. - dehors) * smoothstep(.15, .85, textureLod(plan, uv, 3.).b);
 vec2 b = min(uv, 1. - uv); k *= mix(1., smoothstep(0., .12, min(b.x, b.y)), dehors);
 o = vec4(mix(vec3(.13, .14, .17), mix(ext, sol * (1. - .42 * ombre), dedans) * (1. - pied), pret), k); }`;
const VS_BLOC = `#version 300 es
in vec4 p; uniform mat4 vp; uniform vec4 zone; uniform vec2 cases; uniform float z; uniform float h; out float k; out float s; out vec2 uv; out vec2 m;
void main(){ k = p.z; s = p.w; uv = p.xy / cases; m = vec2(zone.x + uv.x * zone.z, zone.y + zone.w - uv.y * zone.w); gl_Position = vp * vec4(m, z + p.z * h, 1.); }`;
// Côté d'un mur : plâtre (ou planches) éclairé par la pièce qu'il borde, plus sombre au pied
const FS_BLOC = `#version 300 es
precision highp float; in float k; in float s; in vec2 uv; in vec2 m; uniform sampler2D t; uniform sampler2D plan; uniform vec4 zone; uniform vec3 c; uniform float a; uniform float bois; uniform float expo; uniform float pret; uniform vec2 voie; out vec4 o;
void main(){ vec2 px = 1. / vec2(textureSize(plan, 0)) * 2.;
 vec2 g = vec2(dot(textureLod(plan, uv + vec2(px.x, 0.), 1.).rg - textureLod(plan, uv - vec2(px.x, 0.), 1.).rg, voie), dot(textureLod(plan, uv + vec2(0., px.y), 1.).rg - textureLod(plan, uv - vec2(0., px.y), 1.).rg, voie));
 vec2 n = length(g) > .001 ? -normalize(g * zone.wz) : vec2(0.); vec2 q = uv + n * .75 / zone.zw;
 float piece = smoothstep(.2, .8, textureLod(plan, q, 2.).b);
 vec3 sol = pow(textureLod(t, q, 5.).rgb, vec3(.8)) * expo * pret; float lum = dot(sol, vec3(.3, .59, .11));
 vec3 lumiere = mix(vec3(.36, .39, .45), vec3(.36) + mix(vec3(lum), sol, .6) * .95, piece);
 vec3 matiere = c;
 if (bois > .5) { float u = (abs(n.x) > abs(n.y) ? m.y : m.x) / .24, f = fract(u); matiere *= .84 + .22 * fract(sin(floor(u) * 12.99) * 43758.5); matiere *= 1. - .55 * (1. - smoothstep(.0, .09, min(f, 1. - f))); }
 else matiere *= 1. - .35 * (1. - smoothstep(.06, .085, k)) * smoothstep(.0, .02, k);
 o = vec4(matiere * lumiere * mix(.8, 1.12, s) * mix(.62, 1.05, smoothstep(0., .85, k)), a); }`;
// Dessus des murs : découpé dans le plan flouté, donc lisse même en biais ; arête un peu plus claire
const FS_DESSUS = `#version 300 es
precision highp float; in vec2 uv; in vec3 m; uniform sampler2D plan; uniform vec4 voie; uniform vec3 c; uniform float a; out vec4 o;
void main(){ float v = dot(texture(plan, uv), voie), w = clamp(fwidth(v), .02, .5), k = smoothstep(.5 - w, .5 + w, v) * a; if (k < .05) discard; float bord = 1. - smoothstep(.55, .95, v); o = vec4(c * (.9 + .14 * bord), k); }`;

// Couleurs : côtés puis dessus
const MUR = [[0.8, 0.79, 0.78], [0.72, 0.74, 0.78]], CASSABLE = [[0.92, 0.63, 0.36], [0.76, 0.52, 0.29]], VITRE = [0.55, 0.78, 0.95], APPUI = 0.42;

/** Prépare le décor pour un contexte WebGL ; `redessiner` est appelé quand une image arrive */
export function creerCarte(gl, plan, { programme, tableau, decoder, redessiner, dossier = 'cartes/' }) {
  const pTexture = programme(VS_TEXTURE, FS_TEXTURE), pBloc = programme(VS_BLOC, FS_BLOC), pDessus = programme(VS_TEXTURE, FS_DESSUS), { zone, l, h } = plan, aniso = gl.getExtension('EXT_texture_filter_anisotropic');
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
      fetch(dossier + fichier).then((r) => r.blob()).then((b) => createImageBitmap(b, { premultiplyAlpha: 'none' })).then((im) => { poser(im); im.close(); }).catch(() => {
        const im = new Image();
        im.onload = () => poser(im);
        im.src = dossier + fichier;
      });
    };
    return t;
  };
  const [x0, y0, L, H] = zone;
  const plat = tableau(new Float32Array([x0, y0, 0, x0 + L, y0, 0, x0 + L, y0 + H, 0, x0, y0, 0, x0 + L, y0 + H, 0, x0, y0 + H, 0]), [[pTexture.a('p'), 3]]);
  const premier = plan.niveaux.findIndex((n) => n.rdc);
  const niveaux = plan.niveaux.map((n, rang) => {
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
    return { z: n.z / 10, rdc: n.rdc, emprise: bat[0] < bat[2] ? bat : [x0, y0, x0 + L, y0 + H], t: texture(n.img), plan: p, murs: tableau(murs, [[pBloc.a('p'), 4]]), cassables: tableau(cassables, [[pBloc.a('p'), 4]]), fenetres: tableau(fenetres, [[pBloc.a('p'), 4]]), expo: n.expo || 1.1 };
  });
  const dehors = { t: texture(plan.exterieur), g: tableau(relief(lisser(plan.terrain), zone), [[pTexture.a('p'), 3]]) };
  const rdc = Math.max(0, niveaux.findIndex((n) => n.rdc));

  /** visibles : opacité voulue de chaque niveau (0 à 1) */
  function dessiner(vp, leve, visibles) {
    const plaque = (o, champ, g, dz, a) => {
      gl.useProgram(o.p);
      gl.uniformMatrix4fv(o.u.vp, false, vp);
      gl.uniform4fv(o.u.zone, zone);
      gl.uniform1f(o.u.dz, dz);
      gl.uniform1f(o.u.a, a);
      gl.uniform1i(o.u.plan, 1);
      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_2D, champ);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindVertexArray(g.v);
    };
    const image = (t, champ, g, dz, a, dehors, expo = 1.1) => {
      plaque(pTexture, champ, g, dz, a);
      gl.uniform1f(pTexture.u.dehors, dehors);
      gl.uniform1f(pTexture.u.expo, expo);
      gl.uniform1f(pTexture.u.pret, t.pret);
      gl.bindTexture(gl.TEXTURE_2D, t.t);
      gl.drawArrays(gl.TRIANGLES, 0, g.n);
    };
    // Le terrain d'abord, puis sa profondeur est oubliée : il ne cache jamais un joueur ni le sous-sol
    dehors.t.charger?.();
    if (dehors.t.pret) {
      const n = niveaux[rdc];
      gl.depthMask(true);
      image(dehors.t, n.plan, dehors.g, leve(n.z) - n.z - 0.2, 0.65 + 0.35 * visibles[rdc], 1);
      gl.clear(gl.DEPTH_BUFFER_BIT);
    }
    niveaux.forEach((n, i) => {
      const a = visibles[i], z = leve(n.z);
      if (a < 0.02) return;
      n.t.charger?.();
      gl.depthMask(a > 0.6);
      image(n.t, n.plan, plat, z, a, 0, n.expo);
      gl.useProgram(pBloc.p);
      gl.uniformMatrix4fv(pBloc.u.vp, false, vp);
      gl.uniform4fv(pBloc.u.zone, zone);
      gl.uniform2f(pBloc.u.cases, l, h);
      gl.uniform1i(pBloc.u.plan, 1);
      gl.uniform1f(pBloc.u.expo, n.expo);
      gl.uniform1f(pBloc.u.pret, n.t.pret);
      const cote = (g, couleur, voie, bois, bas, haut, opacite) => {
        if (!g.n) return;
        gl.uniform3fv(pBloc.u.c, couleur);
        gl.uniform2fv(pBloc.u.voie, voie);
        gl.uniform1f(pBloc.u.bois, bois);
        gl.uniform1f(pBloc.u.z, z + bas);
        gl.uniform1f(pBloc.u.h, haut - bas);
        gl.uniform1f(pBloc.u.a, a * opacite);
        gl.bindVertexArray(g.v);
        gl.drawArrays(gl.TRIANGLES, 0, g.n);
      };
      cote(n.murs, MUR[0], [1, 0], 0, 0, HAUTEUR_MUR, 1);
      cote(n.cassables, CASSABLE[0], [0, 1], 1, 0, HAUTEUR_MUR, 1);
      cote(n.fenetres, MUR[0], [0, 0], 0, 0, APPUI, 1);
      const dessus = (hauteur, voie, couleur, opacite) => {
        plaque(pDessus, n.plan, plat, z + hauteur, a * opacite);
        gl.uniform4fv(pDessus.u.voie, voie);
        gl.uniform3fv(pDessus.u.c, couleur);
        gl.drawArrays(gl.TRIANGLES, 0, plat.n);
      };
      dessus(HAUTEUR_MUR, [1, 0, 0, 0], MUR[1], 1);
      dessus(HAUTEUR_MUR, [0, 1, 0, 0], CASSABLE[1], 1);
      if (!n.fenetres.n) return;
      dessus(APPUI, [0, 0, 0, 1], MUR[1], 1);
      // Vitres : en dernier, sans cacher ce qu'il y a derrière
      gl.depthMask(false);
      gl.useProgram(pBloc.p);
      cote(n.fenetres, VITRE, [0, 0], 0, APPUI, HAUTEUR_MUR, 0.2);
      dessus(HAUTEUR_MUR, [0, 0, 0, 1], VITRE, 0.35);
    });
    gl.depthMask(true);
  }
  return { niveaux: niveaux.map((n) => n.z), rdc, emprises: niveaux.map((n) => n.emprise), dessiner, detruire() { vivant = false; } };
}
