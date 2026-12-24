// vision.js : jusqu'où porte le regard d'un joueur, d'après les murs du plan et les trous de la manche.
// Sert au dessin seulement : beaucoup de kills partent à travers des murs percés que le replay ne donne pas (38 % de lignes libres
// sur 1 000 vrais kills), donc rien ici ne permet d'affirmer qui voyait qui.

/** niveaux : [{ zone, murs, cassables }] ; renvoie (étage, x, y, direction, max, trous ouverts) → distance libre en mètres */
export function creerVision(niveaux, { zone, l, h }) {
  return (etage, x, y, a, max, trous = []) => {
    const n = niveaux[etage], [x0, y0, L, H] = n.zone || zone, cm = L / l, dx = Math.cos(a), dy = Math.sin(a);
    // Le joueur colle parfois un mur : les 30 premiers centimètres ne comptent pas
    for (let d = 0.3; d < max; d += cm * 0.8) {
      const X = x + dx * d, Y = y + dy * d, i = Math.floor((X - x0) / cm), j = Math.floor((y0 + H - Y) / cm);
      if (i < 0 || j < 0 || i >= l || j >= h) return max;
      if (!n.murs[j * l + i] && !n.cassables[j * l + i]) continue;
      if (trous.some((o) => o.etage === etage && Math.abs((X - o.x) * o.dx + (Y - o.y) * o.dy) < o.demi && Math.abs((X - o.x) * o.dy - (Y - o.y) * o.dx) < 0.45)) continue;
      return d;
    }
    return max;
  };
}
