// Où tu tues et où tu meurs sur une map de R6, toutes parties confondues, sur le plan vu du dessus.
import { planDe } from './maps.js';

const RAYON = 28, HAUTEUR = 18; // décimètres : même coin de pièce, même étage

/** Regroupe les points proches, du groupe le plus fourni au moins fourni. `points` : [{ kill, moi: [x, y, z] }] */
export function regrouper(points, rayon = RAYON) {
  const n = points.length, voisins = points.map(() => []), libre = points.map(() => true);
  for (let i = 0; i < n; i++) for (let j = i; j < n; j++) {
    const a = points[i], b = points[j];
    if (a.kill === b.kill && Math.abs(a.moi[2] - b.moi[2]) <= HAUTEUR && Math.hypot(a.moi[0] - b.moi[0], a.moi[1] - b.moi[1]) <= rayon) { voisins[i].push(j); if (i !== j) voisins[j].push(i); }
  }
  const compte = voisins.map((v) => v.length), groupes = [];
  for (;;) {
    let m = -1;
    for (let i = 0; i < n; i++) if (libre[i] && (m < 0 || compte[i] > compte[m])) m = i;
    if (m < 0) break;
    const membres = voisins[m].filter((i) => libre[i]);
    for (const i of membres) { libre[i] = false; for (const j of voisins[i]) compte[j]--; }
    const moyenne = (k) => membres.reduce((s, i) => s + points[i].moi[k], 0) / membres.length;
    groupes.push({ kill: points[m].kill, centre: [moyenne(0), moyenne(1), moyenne(2)], points: membres.map((i) => points[i]) });
  }
  return groupes;
}

/** Points d'une map selon les filtres ; chacun garde sa manche (opérateur, camp) */
export function pointsDe(manches, { map, camp = '', genre = '' }) {
  return manches
    .filter((m) => m.map === map && (!camp || m.attaque === (camp === 'attaque')))
    .flatMap((m) => m.lieux.filter((l) => !genre || l.kill === (genre === 'kill')).map((l) => ({ ...l, operateur: m.operateur, attaque: m.attaque, partie: m.partie, manche: m.manche, date: m.date_ms })));
}

/** « 5 morts ici », en quelques mots : opérateur le plus joué, têtes, moment */
export function resumer(g) {
  const n = g.points.length, compte = {};
  for (const p of g.points) if (p.operateur) compte[p.operateur] = (compte[p.operateur] || 0) + 1;
  const [op, fois] = Object.entries(compte).sort((a, b) => b[1] - a[1])[0] || [], tetes = g.points.filter((p) => p.headshot).length, attaque = g.points.filter((p) => p.attaque).length;
  return {
    titre: `${n} ${g.kill ? 'kill' : 'mort'}${n > 1 ? 's' : ''} ici`,
    details: [
      n > 1 && attaque === n ? 'Toujours en attaque' : n > 1 && attaque === 0 ? 'Toujours en défense' : n > 1 ? `${attaque} en attaque, ${n - attaque} en défense` : g.points[0].attaque ? 'En attaque' : 'En défense',
      op && (fois > 1 ? `${fois} fois avec ${op}` : n === 1 ? `Avec ${op}` : ''),
      tetes && `${tetes} dans la tête`,
    ].filter(Boolean),
  };
}

/** Étage d'un point (décimètres). Hors du bâtiment à cet étage, il est dehors : on le montre avec le rez-de-chaussée */
export function etageDe(plan, [x, y, z]) {
  const l = plan?.etages;
  if (!l) return 0;
  const i = Math.max(0, l.findLastIndex((n) => n.z <= z + 10)), [a, b, c, d] = l[i].cadre;
  return x / 10 >= a - 1 && x / 10 <= c + 1 && y / 10 >= b - 1 && y / 10 <= d + 1 ? i : l.findIndex((n) => n.rdc);
}

const image = (fichier, [x, y, l, h], plus) => `<image href="cartes/${fichier}" x="${x}" y="${-(y + h)}" width="${l}" height="${h}" preserveAspectRatio="none" ${plus}/>`;
/** Les bords gauche et droit de la photo se fondent dans le fond de la page (m) */
const FONDU = 8;
// Seulement pour la vraie carte : celle de l'accueil a son propre fondu, et un dégradé du même nom dans une page cachée ne se dessine pas
const bords = ([x, y, l, h]) => `<defs><linearGradient id="ch-fondu"><stop stop-color="#131418"/><stop offset="1" stop-color="#131418" stop-opacity="0"/></linearGradient></defs>`
  + [`translate(${x - 0.2} ${-(y + h)})`, `translate(${x + l + 0.2} ${-(y + h)}) scale(-1 1)`].map((t) => `<rect width="${FONDU}" height="${h}" fill="url(#ch-fondu)" transform="${t}"/>`).join('');
const n1 = (v) => (v / 10).toFixed(2);

/** Dessine le plan dans `boite` (en mètres, le nord en haut). surChoix(groupe | null) quand un endroit est choisi. `decor` : vue d'accueil, sans rien à cliquer. */
export function creerChaleur(boite, { map, points, surChoix, decor = false }) {
  const plan = planDe(map), etages = plan?.etages || [null], parEtage = etages.map(() => []);
  for (const p of points) parEtage[etageDe(plan, p.moi)].push(p);
  const groupes = parEtage.map((l) => regrouper(l)), max = Math.max(1, ...groupes.flat().map((g) => g.points.length));
  // Cadre : le bâtiment, et ce qui se passe autour
  const x = [], y = [];
  for (const n of plan?.etages || []) { x.push(n.cadre[0], n.cadre[2]); y.push(n.cadre[1], n.cadre[3]); }
  if (!decor || !plan) for (const p of points) { x.push(p.moi[0] / 10); y.push(p.moi[1] / 10); }
  if (!x.length) x.push(0, 40), y.push(0, 30);
  const [a, b, c, d] = [Math.min(...x) - 3, Math.min(...y) - 3, Math.max(...x) + 3, Math.max(...y) + 3];
  let etage = parEtage.reduce((m, l, i) => (l.length > parEtage[m].length ? i : m), points.length ? 0 : Math.max(0, etages.findIndex((n) => n?.rdc))), choisi = null;

  function dessiner() {
    const n = etages[etage], u = Math.max(c - a, d - b) / 60; // la taille des ronds suit celle du cadre
    const fond = plan ? image(plan.dehors, plan.zone, `class="ch-dehors${n.rdc ? '' : ' loin'}"`) + image(n.img, n.zone, `style="filter:brightness(${(n.lumiere * 1.15).toFixed(2)})"`) + (decor ? '' : bords(plan.zone)) : '';
    const rond = (p) => `<circle class="ch-point" cx="${n1(p.moi[0])}" cy="${n1(-p.moi[1])}" r="${(0.55 * u).toFixed(2)}"/>`;
    const traits = (g) => g.points.filter((p) => p.lui).map((p) => `<path class="ch-trait" d="M${n1(p.moi[0])} ${n1(-p.moi[1])}L${n1(p.lui[0])} ${n1(-p.lui[1])}" stroke-width="${(0.2 * u).toFixed(2)}"/><circle class="ch-lui" cx="${n1(p.lui[0])}" cy="${n1(-p.lui[1])}" r="${(0.42 * u).toFixed(2)}"/>`).join('');
    const dessin = groupes[etage].map((g, i) => {
      const k = g.points.length, r = (1 + 0.9 * Math.sqrt(k / max)) * u, titre = resumer(g).titre;
      return `<g class="ch-groupe ${g.kill ? 'kill' : 'mort'}${choisi ? (choisi === g ? ' actif' : ' efface') : ''}"${decor ? '' : ` data-groupe="${i}" tabindex="0" role="button" aria-pressed="${choisi === g}" aria-label="${titre}"`}>${decor ? '' : `<title>${titre}</title>`}${choisi === g ? traits(g) : ''}${g.points.map(rond).join('')}${k > 1 && !decor ? `<circle class="ch-rond" cx="${n1(g.centre[0])}" cy="${n1(-g.centre[1])}" r="${r.toFixed(2)}"/><text x="${n1(g.centre[0])}" y="${n1(-g.centre[1])}" font-size="${(r * 1.05).toFixed(2)}" dy=".36em">${k}</text>` : ''}</g>`;
    });
    // L'endroit choisi par-dessus les autres
    if (choisi) dessin.push(...dessin.splice(groupes[etage].indexOf(choisi), 1));
    boite.innerHTML = `<svg class="ch-plan" viewBox="${a.toFixed(1)} ${(-d).toFixed(1)} ${(c - a).toFixed(1)} ${(d - b).toFixed(1)}"${decor ? ' aria-hidden="true"' : ` role="group" aria-label="Plan de ${map}"`}>${fond}${dessin.join('')}</svg>`;
  }
  function choisir(i) {
    const g = groupes[etage][i];
    choisi = choisi === g ? null : g;
    dessiner();
    boite.querySelector(`[data-groupe="${i}"]`)?.focus({ preventScroll: true });
    surChoix?.(choisi);
  }
  const cible = (e) => e.target.closest('[data-groupe]')?.dataset.groupe;
  boite.onclick = decor ? null : (e) => { const i = cible(e); if (i != null) choisir(i); else if (choisi) choisir(groupes[etage].indexOf(choisi)); };
  boite.onkeydown = decor ? null : (e) => { const i = cible(e); if (i != null && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); choisir(i); } };
  dessiner();
  return {
    etages: parEtage.map((l) => l.length),
    get etage() { return etage; },
    monter(i) { etage = i; choisi = null; dessiner(); surChoix?.(null); },
    detruire() { boite.innerHTML = ''; boite.onclick = boite.onkeydown = null; },
  };
}
