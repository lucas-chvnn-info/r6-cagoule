// tirs.js : une balle qui touche quelqu'un derrière un mur cassable y a forcément percé un trou.
// Le replay ne donne pas ces trous : la ligne entre le tireur et sa victime les place, avec leur hauteur.
import { OEIL, regardLu } from './yeux.js';

/** coups : [{ t, tireur, victime, tete }] ; niveaux : [{ z, zone, murs, cassables }] ; trous : déjà connus.
 *  Un mur plein sur la ligne : la place est trop incertaine, rien n'est percé.
 *  Renvoie [{ t, etage, x, y, dx, dy, demi, bas, haut, brut }], hauteurs au-dessus de l'étage. */
export function meurtrieres(coups, joueurs, niveaux, { zone, l, h }, trous, etatJoueur) {
  const out = [], trajets = new Map(joueurs.map((j) => [j.pseudo, j]));
  const place = (n, t) => { const j = trajets.get(n), s = j && etatJoueur(j.p, t * 10); return s && !s.age && (s.x || s.y) ? { x: s.x / 10, y: s.y / 10, z: s.z / 10, bas: regardLu(j.r, t)?.bas || 0 } : null; };
  for (const c of coups) {
    const a = place(c.tireur, c.t), b = place(c.victime, c.t);
    if (!a || !b) continue;
    const etage = niveaux.reduce((e, n, i) => (a.z >= n.z - 0.6 ? i : e), 0), n = niveaux[etage], [x0, y0, L, H] = n.zone || zone, cm = L / l;
    const d = Math.hypot(b.x - a.x, b.y - a.y), ux = (b.x - a.x) / d, uy = (b.y - a.y) / d;
    if (d < 1 || Math.abs(b.z - a.z) > 1.2) continue;
    const murs = [];
    let ici = null, plein = false;
    for (let q = 0.3; q < d - 0.3 && !plein; q += cm / 3) {
      const X = a.x + ux * q, Y = a.y + uy * q, i = Math.floor((X - x0) / cm), j = Math.floor((y0 + H - Y) / cm), k = j * l + i;
      const mur = i >= 0 && j >= 0 && i < l && j < h && (n.cassables[k] || n.murs[k]);
      if (!mur) { ici = null; continue; }
      if (trous.some((o) => o.etage === etage && o.t <= c.t && Math.abs((X - o.x) * o.dx + (Y - o.y) * o.dy) < o.demi + 0.1 && Math.abs((X - o.x) * o.dy - (Y - o.y) * o.dx) < 0.45)) { ici = null; continue; }
      if (!n.cassables[k]) { plein = true; break; }
      if (!ici) murs.push(ici = { de: q });
      ici.a = q;
    }
    if (plein) continue;
    for (const m of murs) {
      if (m.a - m.de > 0.9) continue; // tir le long du mur : pas une traversée
      const q = (m.de + m.a) / 2, x = a.x + ux * q, y = a.y + uy * q, za = a.z + OEIL - a.bas, zb = b.z + (c.tete ? 1.6 : 1.25) - b.bas, milieu = za + ((zb - za) * q) / d - n.z;
      const deja = out.find((o) => o.etage === etage && Math.hypot(o.x - x, o.y - y) < 0.3);
      if (deja) { deja.bas = Math.min(deja.bas, milieu - 0.16); deja.haut = Math.max(deja.haut, milieu + 0.16); deja.demi = 0.28; continue; }
      out.push({ t: c.t - 0.1, etage, x, y, dx: -uy, dy: ux, demi: 0.2, bas: milieu - 0.16, haut: milieu + 0.16, brut: 1 });
    }
  }
  return out;
}

/** Impacts qui restent dans les murs : une marque par balle qui n'a touché personne.
 *  `vision` : jusqu'où va une balle (vision.js) ; `trous` : passages ouverts, chacun à son heure ; `zs` : hauteur de chaque étage.
 *  Renvoie [{ t, etage, x, y, z, a }] triés, `z` au-dessus de l'étage, `a` : sens de la balle */
export function impactsDe(joueurs, coups, zs, vision, trous, etatJoueur, portee = 30) {
  const out = [];
  for (const j of joueurs) for (let i = 0; i < (j.f || []).length; i += 2) {
    const t = j.f[i] / 100, s = etatJoueur(j.p, t * 10), lu = regardLu(j.r, t);
    if (!s || !lu || s.age || !(s.x || s.y) || coups.some((c) => c.tireur === j.pseudo && Math.abs(c.t - t) < 0.09)) continue;
    const x = s.x / 10, y = s.y / 10, etage = zs.reduce((e, z, n) => (s.z / 10 >= z - 0.6 ? n : e), 0), d = vision(etage, x, y, lu.a, portee, trous.filter((o) => o.t <= t));
    const z = s.z / 10 - zs[etage] + OEIL - lu.bas + Math.tan(lu.p) * d;
    // Trop loin, dans le sol ou le plafond : pas de marque
    if (d < portee && z > 0.05 && z < 2.6) out.push({ t, etage, x: x + Math.cos(lu.a) * d, y: y + Math.sin(lu.a) * d, z, a: lu.a });
  }
  return out.sort((a, b) => a.t - b.t);
}
