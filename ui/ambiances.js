// Ambiance de chaque map par les yeux d'un joueur : matière et couleur des murs, plafond, teinte de la lumière.
// Relevé à l'œil sur de vraies parties. Un seul style par étage type : le replay ne dit pas de quoi est fait chaque mur.

export const MATIERES = { platre: 0, pierre: 1, brique: 2, blocs: 3, panneaux: 4, planches: 5 };
export const PLAFONDS = { dalles: 0, poutres: 1, lattes: 2, lisse: 3 };

const BOIS = [0.36, 0.2, 0.11], CREME = [0.74, 0.64, 0.5], BETON = [0.52, 0.49, 0.44];
/** cave et murs : [matière, couleur, soubassement ou null] ; plafond : [genre, couleur] ; teinte : lumière */
const STYLES = {
  bank: { cave: ['blocs', [0.6, 0.55, 0.46], null], murs: ['platre', [0.8, 0.68, 0.52], [0.3, 0.2, 0.14]], plafond: ['lisse', [0.72, 0.62, 0.48]], teinte: [1.036, 0.988, 0.916] },
  border: { cave: ['brique', [0.5, 0.27, 0.19], null], murs: ['platre', [0.68, 0.49, 0.28], [0.36, 0.25, 0.16]], plafond: ['lattes', [0.44, 0.3, 0.18]], teinte: [1.048, 0.982, 0.892] },
  chalet: { cave: ['pierre', [0.42, 0.38, 0.33], null], murs: ['pierre', [0.5, 0.42, 0.33], BOIS], plafond: ['poutres', [0.42, 0.26, 0.15]], teinte: [1.036, 0.982, 0.928] },
  clubhouse: { cave: ['blocs', BETON, null], murs: ['panneaux', [0.6, 0.52, 0.4], null], plafond: ['poutres', [0.4, 0.33, 0.22]], teinte: [1.03, 0.988, 0.904] },
  coastline: { cave: ['platre', CREME, null], murs: ['platre', [0.76, 0.64, 0.52], [0.42, 0.12, 0.17]], plafond: ['poutres', [0.62, 0.53, 0.42]], teinte: [1.042, 0.982, 0.928] },
  consulate: { cave: ['blocs', [0.56, 0.49, 0.39], null], murs: ['platre', [0.74, 0.62, 0.45], [0.4, 0.25, 0.14]], plafond: ['dalles', [0.52, 0.47, 0.4]], teinte: [1.03, 0.988, 0.922] },
  fortress: { cave: ['pierre', [0.55, 0.45, 0.33], null], murs: ['platre', [0.66, 0.48, 0.36], [0.3, 0.2, 0.15]], plafond: ['poutres', [0.42, 0.29, 0.2]], teinte: [1.042, 0.976, 0.916] },
  kafe: { cave: ['blocs', [0.6, 0.53, 0.42], null], murs: ['planches', [0.46, 0.27, 0.15], [0.3, 0.17, 0.1]], plafond: ['lattes', [0.44, 0.3, 0.19]], teinte: [1.048, 0.982, 0.898] },
  kanal: { cave: ['blocs', [0.55, 0.5, 0.42], null], murs: ['platre', [0.64, 0.56, 0.47], [0.19, 0.25, 0.32]], plafond: ['dalles', [0.5, 0.42, 0.33]], teinte: [1.036, 0.982, 0.922] },
  lair: { cave: ['panneaux', [0.64, 0.57, 0.47], [0.52, 0.42, 0.22]], murs: ['panneaux', [0.68, 0.59, 0.48], null], plafond: ['lisse', [0.3, 0.29, 0.29]], teinte: [1.03, 0.988, 0.928] },
  'nighthaven-labs': { cave: ['panneaux', [0.56, 0.6, 0.64], null], murs: ['panneaux', [0.68, 0.71, 0.73], [0.17, 0.33, 0.42]], plafond: ['lisse', [0.5, 0.54, 0.58]], teinte: [0.97, 1, 1.03] },
  oregon: { cave: ['brique', [0.48, 0.27, 0.2], null], murs: ['platre', [0.68, 0.54, 0.38], [0.52, 0.37, 0.22]], plafond: ['lattes', [0.48, 0.32, 0.19]], teinte: [1.036, 0.988, 0.91] },
  outback: { cave: ['blocs', [0.7, 0.6, 0.42], [0.3, 0.42, 0.17]], murs: ['platre', [0.66, 0.39, 0.25], [0.44, 0.23, 0.14]], plafond: ['lisse', [0.54, 0.47, 0.39]], teinte: [1.03, 0.988, 0.928] },
  villa: { cave: ['pierre', [0.48, 0.4, 0.3], null], murs: ['planches', [0.6, 0.47, 0.35], BOIS], plafond: ['poutres', [0.36, 0.24, 0.16]], teinte: [1.048, 0.976, 0.904] },
};
const DEFAUT = { cave: ['blocs', BETON, null], murs: ['platre', CREME, null], plafond: ['dalles', [0.5, 0.46, 0.4]], teinte: [1.03, 0.988, 0.928] };

export const ambianceDe = (nom) => STYLES[nom] || DEFAUT;

/** Rendu commun de la vue par les yeux : contraste, teinte de la map, lointains plus sombres */
export const TON = `
uniform vec3 teinte;
vec3 ton(vec3 c){ float d = 1. / gl_FragCoord.w; c = max(c, 0.) * teinte; c = mix(c, c * vec3(.62, .57, .52), 1. - exp(-d * .045)); c = pow(c, vec3(1.14)) * 1.36; return c / (1. + max(vec3(0.), c - .72) * .8); }`;

/** Matières des murs : p en mètres (le long du mur, hauteur), w = taille d'un pixel */
export const PAROI = `
float cel(vec2 p){ return fract(sin(dot(p, vec2(41.7, 289.3))) * 43758.5); }
vec3 grille(vec3 c, vec2 p, vec2 t, float decal, float joint, float ton_, float force, float w){
 float r = floor(p.y / t.y); vec2 q = vec2(p.x / t.x + decal * mod(r, 2.), p.y / t.y), i = vec2(floor(q.x), r), f = fract(q) * t, b = min(f, t - f);
 float net = smoothstep(t.y * .5, t.y * .12, w), j = 1. - smoothstep(joint, joint + max(w, joint * .5), min(b.x, b.y));
 vec3 k = c * (1. + (cel(i) - .5) * force * net);
 k *= 1. + net * (.16 * smoothstep(joint * 3.5, joint, t.y - f.y) - .2 * smoothstep(joint * 3.5, joint, f.y));
 return mix(k, c * ton_, j * net); }
vec3 paroi(int g, vec3 c, vec2 p, float w){
 if (g == 1) { float r = floor(p.y / .15); p.x += cel(vec2(r, 3.)) * .5; p.y += sin(p.x * 9. + r) * .008; vec3 q = grille(c, p, vec2(.34 + .3 * cel(vec2(r, 7.)), .15), .37, .007, .6, .5, w); return q * (.86 + .28 * cel(floor(p * vec2(60., 90.))) * step(w, .012) + .14 * step(.012, w)); }
 if (g == 2) return grille(c, p, vec2(.23, .078), .5, .006, 1.35, .42, w);
 if (g == 3) return grille(c, p, vec2(.42, .21), .5, .006, .62, .12, w);
 if (g == 4) { vec3 k = grille(c, p, vec2(1.25, 1.42), 0., .016, .38, .1, w); vec2 f = abs(fract(p / vec2(1.25, 1.42)) - .5) * vec2(1.25, 1.42) - vec2(.55, .635); return k * (1. - .5 * smoothstep(.009 + w, .008, length(f))); }
 if (g == 5) return grille(c, p.yx, vec2(9., .17), 0., .004, .4, .26, w);
 return c; }`;
