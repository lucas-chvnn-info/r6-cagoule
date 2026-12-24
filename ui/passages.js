// passages.js : là où un joueur traverse un mur dessiné, il y a une porte ou un trou.
// Les plans n'ont pas toutes les portes, et le replay ne dit pas quels murs sont cassés : les déplacements, si.

/** Le chemin par les cases libres, de `a` à `b`, est-il court ? Alors le joueur a seulement frôlé un mur ou un angle. */
function frole(bouche, l, h, a, b, max, rayon) {
  const W = 2 * rayon + 1, ox = a[0] - rayon, oy = a[1] - rayon, but = (b[1] - oy) * W + b[0] - ox, vu = new Uint8Array(W * W);
  let file = [rayon * W + rayon];
  vu[file[0]] = 1;
  for (let pas = 0; file.length && pas <= max; pas++) {
    const suite = [];
    for (const w of file) {
      if (w === but) return true;
      const x = w % W, y = (w / W) | 0;
      for (const [nx, ny] of [[x + 1, y], [x - 1, y], [x, y + 1], [x, y - 1]]) {
        const v = ny * W + nx, i = nx + ox, j = ny + oy;
        if (nx < 0 || ny < 0 || nx >= W || ny >= W || vu[v] || i < 0 || j < 0 || i >= l || j >= h || bouche(j * l + i)) continue;
        vu[v] = 1;
        suite.push(v);
      }
    }
    file = suite;
  }
  return false;
}

/** Murs traversés pendant une manche. niveaux : [{ z, zone, murs, cassables, fenetres }] (cases de 0 ou 1).
 *  Renvoie [{ t, etage, x, y, vx, vy, larg, souple, joueur }] : milieu de la traversée (mètres), sens du joueur, `souple` = mur cassable. */
export function traversees(joueurs, morts, niveaux, { zone, l, h }) {
  const out = [];
  joueurs.forEach(({ pseudo, p }, joueur) => {
    const fin = (morts.find((m) => m.victime === pseudo)?.t ?? Infinity) * 10;
    let dans = null, avant = null;
    const oublier = () => { dans = null; avant = null; };
    for (let i = 5; i < p.length && p[i] <= fin; i += 5) {
      const z = p[i + 3] / 10, etage = niveaux.reduce((e, n, k) => (z >= n.z - 0.6 ? k : e), 0), n = niveaux[etage], [x0, y0, L, H] = n.zone || zone, cm = L / l, X = (x) => (x / 10 - x0) / cm, Y = (y) => (y0 + H - y / 10) / cm;
      const ax = X(p[i - 4]), ay = Y(p[i - 3]), dx = X(p[i + 1]) - ax, dy = Y(p[i + 2]) - ay, d = Math.hypot(dx, dy);
      // Saut dans le temps, place inconnue, escalier ou rappel : on ne sait pas
      if (p[i] - p[i - 5] > 6 || d * cm > 2.2 || !(p[i + 1] || p[i + 2]) || !(p[i - 4] || p[i - 3]) || z - n.z > 1.3 || z - n.z < -0.55 || Math.abs(p[i + 3] - p[i - 2]) > 3) { oublier(); continue; }
      const bouche = (k) => n.murs[k] || n.cassables[k] || n.fenetres?.[k];
      for (let q = 0; q < d; q += 0.4) {
        const x = ax + (dx * q) / d, y = ay + (dy * q) / d, a = Math.floor(x), b = Math.floor(y), k = b * l + a;
        if (a < 1 || b < 1 || a >= l - 1 || b >= h - 1) { oublier(); continue; }
        if (dans && dans.etage !== etage) oublier();
        if (bouche(k)) {
          dans ??= { etage, de: avant, c: [], souple: false, vitre: false };
          dans.c.push([x, y]);
          if (n.fenetres?.[k]) dans.vitre = true; else if (n.cassables[k]) dans.souple = true;
          continue;
        }
        if (dans?.de && !dans.vitre) {
          const [u, v] = dans.de, larg = Math.hypot(x - u, y - v) * cm;
          if (larg < 1.3 && !frole(bouche, l, h, [Math.floor(u), Math.floor(v)], [a, b], Math.max(1.4, larg * 2.2) / cm, Math.ceil(2.2 / cm))) {
            const m = dans.c[dans.c.length >> 1], w = Math.hypot(x - u, y - v) || 1;
            out.push({ t: p[i] / 10, etage, x: x0 + m[0] * cm, y: y0 + H - m[1] * cm, vx: (x - u) / w, vy: -(y - v) / w, larg, souple: dans.souple, joueur });
          }
        }
        dans = null;
        avant = [x, y];
      }
    }
  });
  return out.sort((a, b) => a.t - b.t);
}
