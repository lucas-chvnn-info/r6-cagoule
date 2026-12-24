// finesse.js : si la 3D rame, elle se dessine un peu moins finement. Elle ne remonte pas toute seule, pour ne pas osciller.
const FENETRE = 40, LENT = 24, MIN = 0.6;
const mediane = (l) => [...l].sort((a, b) => a - b)[l.length >> 1];

/** `mesurer(ms)` : durée de chaque image d'une lecture continue ; renvoie la finesse à utiliser, de 1 à 0,6 */
export function creerFinesse() {
  let k = 1, avant = null, fini = false, l = [];
  return {
    get k() { return k; },
    mesurer(ms) {
      // Une pause ou une fenêtre cachée n'est pas une lenteur
      if (fini || !(ms > 0) || ms > 250) return k;
      l.push(ms);
      if (l.length < FENETRE) return k;
      const m = mediane(l);
      l = [];
      // Moins fin n'a rien changé : ce n'est pas la carte graphique qui freine, on rend la netteté
      if (avant && m > avant.m * 0.93) { k = avant.k; fini = true; return k; }
      avant = null;
      if (m > LENT) { if (k <= MIN) fini = true; else { avant = { m, k }; k = Math.max(MIN, k * 0.8); } }
      return k;
    },
  };
}
