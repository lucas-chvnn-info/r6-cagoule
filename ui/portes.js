// portes.js : repère les portes d'un étage dans le plan des murs, pour leur donner un linteau et un encadrement.
// Une porte est un vide court entre deux vrais murs, pas plus profond que l'épaisseur d'un mur, libre des deux côtés.

const HAUTEUR_PORTE = 2.12;

/** plein : cases de 0 ou 1 ; cm : taille d'une case (m). Renvoie [{ x0, y0, x1, y1, couche }] en cases, `couche` = mur est-ouest */
export function portesDe(plein, l, h, cm) {
  // Un poteau n'est pas un mur : le bloc plein autour d'une case fait-il au moins `mini` cases ?
  const mur = (depart) => {
    const vus = new Set([depart]), pile = [depart];
    while (pile.length && vus.size < mini) {
      const k = pile.pop(), x = k % l;
      for (const [n, ok] of [[k - 1, x > 0], [k + 1, x < l - 1], [k - l, k >= l], [k + l, k < l * (h - 1)]]) if (ok && plein[n] && !vus.has(n)) { vus.add(n); pile.push(n); }
    }
    return vus.size >= mini;
  };
  const mini = Math.round(1.2 / (cm * cm)), de = Math.floor(0.6 / cm), a = Math.ceil(2.1 / cm), jeu = Math.max(1, Math.round(0.14 / cm)), fond = Math.ceil(0.62 / cm), libre = Math.ceil(0.5 / cm), out = [];
  for (const couche of [true, false]) {
    const [N, M] = couche ? [l, h] : [h, l], at = (u, v) => (couche ? v * l + u : u * l + v);
    let ouverts = [];
    const finir = (g) => {
      if (g.v1 - g.v0 > fond) return;
      const u = Math.floor((g.u0 + g.u1) / 2), v = (g.v0 + g.v1) >> 1;
      for (let k = 1; k <= libre; k++) if (g.v0 - k < 0 || g.v1 - 1 + k >= M || plein[at(u, g.v0 - k)] || plein[at(u, g.v1 - 1 + k)]) return;
      let [i, j] = [u, u];
      while (i > 0 && !plein[at(i, v)]) i--;
      while (j < N - 1 && !plein[at(j, v)]) j++;
      if (!mur(at(i, v)) || !mur(at(j, v))) return;
      out.push(couche ? { x0: g.u0, x1: g.u1, y0: g.v0, y1: g.v1, couche } : { x0: g.v0, x1: g.v1, y0: g.u0, y1: g.u1, couche });
    };
    for (let v = 0; v < M; v++) {
      const suite = [];
      let vide = -1;
      for (let u = 0; u < N; u++) {
        if (!plein[at(u, v)]) { if (vide < 0) vide = u; continue; }
        if (vide > 0 && u - vide >= de && u - vide <= a) {
          const g = ouverts.find((o) => Math.abs(o.u0 - vide) <= jeu && Math.abs(o.u1 - u) <= jeu);
          if (g) { g.v1 = v + 1; g.u0 = Math.min(g.u0, vide); g.u1 = Math.max(g.u1, u); suite.push(g); } else suite.push({ u0: vide, u1: u, v0: v, v1: v + 1 });
        }
        vide = -1;
      }
      for (const g of ouverts) if (!suite.includes(g)) finir(g);
      ouverts = suite;
    }
    ouverts.forEach(finir);
  }
  return out;
}

/** Points [x, y, k, ombre] des linteaux et des encadrements (k = 1 au plafond). sols[i] : hauteur du sol à la porte i (m) */
export function boiseries(portes, haut, cm, sols = []) {
  const linteaux = [], cadres = [];
  const boite = (o, x0, y0, x1, y1, bas, sommet) => {
    const [a, b] = [bas / haut, sommet / haut], face = (p, q, r, s, ombre) => { for (const v of [p, q, r, p, r, s]) o.push(...v, ombre); };
    face([x0, y0, a], [x1, y0, a], [x1, y0, b], [x0, y0, b], 1);
    face([x0, y1, a], [x1, y1, a], [x1, y1, b], [x0, y1, b], 1);
    face([x0, y0, a], [x0, y1, a], [x0, y1, b], [x0, y0, b], 0.62);
    face([x1, y0, a], [x1, y1, a], [x1, y1, b], [x1, y0, b], 0.62);
    face([x0, y0, a], [x1, y0, a], [x1, y1, a], [x0, y1, a], 0.4);
  };
  portes.forEach((p, i) => {
    const sol = sols[i] || 0, tete = sol + HAUTEUR_PORTE, b = 0.07 / cm, d = 0.025 / cm;
    if (tete > haut - 0.15) return;
    boite(linteaux, p.x0, p.y0, p.x1, p.y1, tete, haut);
    // Encadrement : deux montants et une traverse, qui dépassent un peu du mur
    const [u0, u1, v0, v1] = p.couche ? [p.x0, p.x1, p.y0 - d, p.y1 + d] : [p.y0, p.y1, p.x0 - d, p.x1 + d];
    const poser = (a0, a1, bas, sommet) => (p.couche ? boite(cadres, a0, v0, a1, v1, bas, sommet) : boite(cadres, v0, a0, v1, a1, bas, sommet));
    poser(u0 - b * 0.4, u0 + b * 0.6, 0, tete);
    poser(u1 - b * 0.6, u1 + b * 0.4, 0, tete);
    poser(u0 - b * 0.4, u1 + b * 0.4, tete - 0.07, tete + 0.02);
  });
  return { linteaux: new Float32Array(linteaux), cadres: new Float32Array(cadres) };
}
