// son3d.js : les tirs, les explosions et les pas de la manche, à l'oreille. Des bruits fabriqués ici (souffle filtré), pas ceux du jeu.
// Plus un tir est loin, plus il est faible et sourd ; dans les yeux d'un joueur, il vient du bon côté.
import { regardLu } from './yeux.js';

const PORTEE = 45;

/** Tirs partis entre `de` et `a` (secondes), dans l'ordre : [{ t, i, arme }], `i` = rang du joueur */
export function tirsEntre(joueurs, de, a) {
  const out = [];
  joueurs.forEach((j, i) => {
    const f = j.f || [];
    let x = 0, y = f.length / 2;
    while (x < y) { const m = (x + y) >> 1; if (f[m * 2] <= de * 100) x = m + 1; else y = m; }
    for (; x * 2 < f.length && f[x * 2] <= a * 100; x++) out.push({ t: f[x * 2] / 100, i, arme: f[x * 2 + 1] });
  });
  return out.sort((p, q) => p.t - q.t);
}

/** Force (0 à 1), côté (-1 gauche, 1 droite) et clarté (0 sourd, 1 net) d'un tir. `oreille` : { x, y, z, a } en mètres et radians, `a` null vu d'en haut */
export function entendre(tir, oreille, portee = PORTEE) {
  const dx = tir.x - oreille.x, dy = tir.y - oreille.y, d = Math.hypot(dx, dy, (tir.z - oreille.z) * 1.8);
  if (d > portee) return null;
  const pres = 1 - d / portee, cote = oreille.a == null || d < 0.5 ? 0 : -Math.sin(Math.atan2(dy, dx) - oreille.a) * Math.min(1, d / 3);
  return { force: 0.12 + 0.88 * pres * pres, cote: cote * 0.85, clarte: pres * pres };
}

const PORTEE_PAS = 16;
/** Pas des joueurs, déduits de leurs déplacements (le replay ne les donne pas). À appeler à chaque image : renvoie [{ i, x, y, z, force }],
 *  force de 0,15 (marche lente) à 1 (course). `place(i, t)` : place en mètres ou null */
export function creerPas() {
  const chemin = [];
  return (n, place, de, a) => {
    const out = [];
    for (let i = 0; i < n; i++) {
      const p = place(i, a), q = place(i, de), r = place(i, a - 0.3);
      if (!p || !q || !r) { chemin[i] = 0; continue; }
      const v = Math.hypot(p.x - r.x, p.y - r.y) / 0.3;
      // Presque immobile, ou transporté d'un coup (caméra, saut du replay) : aucun pas
      if (v < 0.9 || v > 9) { chemin[i] = 0; continue; }
      const foulee = 0.55 + 0.26 * v;
      chemin[i] = (chemin[i] || 0) + Math.hypot(p.x - q.x, p.y - q.y);
      if (chemin[i] < foulee) continue;
      chemin[i] %= foulee;
      out.push({ i, x: p.x, y: p.y, z: p.z, force: Math.max(0.15, Math.min(1, (v - 1) / 3.2)) });
    }
    return out;
  };
}

/** `contexte` : remplacé dans les essais par un rendu hors ligne */
export function creerSon(contexte = () => new AudioContext()) {
  let ctx = null, bruit = null, sortie = null, limite = null, film = null, avant = null, coupe = false;
  function preparer() {
    if (ctx) return;
    ctx = contexte();
    bruit = ctx.createBuffer(1, ctx.sampleRate * 0.4, ctx.sampleRate);
    const d = bruit.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    // Beaucoup de tirs à la fois ne doivent jamais saturer
    limite = ctx.createDynamicsCompressor();
    sortie = ctx.createGain();
    sortie.gain.value = 0.32;
    sortie.connect(limite).connect(ctx.destination);
  }
  function tirer(quand, s, arme) {
    const g = ctx.createGain(), f = ctx.createBiquadFilter(), p = ctx.createStereoPanner(), n = ctx.createBufferSource(), duree = 0.09 + 0.16 * (1 - s.clarte);
    f.type = 'lowpass';
    f.frequency.value = 350 + 5200 * s.clarte * (arme ? 1.25 : 1);
    p.pan.value = s.cote;
    g.gain.setValueAtTime(s.force, quand);
    g.gain.exponentialRampToValueAtTime(0.001, quand + duree);
    n.buffer = bruit;
    n.playbackRate.value = (arme ? 1.25 : 1) * (0.94 + Math.random() * 0.12);
    n.connect(f).connect(g).connect(p).connect(sortie);
    n.start(quand, Math.random() * 0.1, duree + 0.02);
    // Le coup sourd de la détonation
    const o = ctx.createOscillator(), h = ctx.createGain();
    o.frequency.setValueAtTime(arme ? 190 : 150, quand);
    o.frequency.exponentialRampToValueAtTime(45, quand + 0.08);
    h.gain.setValueAtTime(s.force * 0.7, quand);
    h.gain.exponentialRampToValueAtTime(0.001, quand + 0.1);
    o.connect(h).connect(p);
    o.start(quand);
    o.stop(quand + 0.11);
  }
  /** Charge ou grenade : un grondement grave, plus long qu'un tir */
  function exploser(quand, s, force) {
    const g = ctx.createGain(), f = ctx.createBiquadFilter(), p = ctx.createStereoPanner(), n = ctx.createBufferSource(), o = ctx.createOscillator(), h = ctx.createGain(), k = s.force * (0.8 + force);
    f.type = 'lowpass';
    f.frequency.setValueAtTime(500 + 3500 * s.clarte, quand);
    f.frequency.exponentialRampToValueAtTime(110, quand + 0.7);
    p.pan.value = s.cote * 0.8;
    g.gain.setValueAtTime(k, quand);
    g.gain.exponentialRampToValueAtTime(0.001, quand + 1.7);
    n.buffer = bruit;
    n.loop = true;
    n.playbackRate.value = 0.7;
    n.connect(f).connect(g).connect(p).connect(sortie);
    n.start(quand);
    n.stop(quand + 1.75);
    o.frequency.setValueAtTime(95, quand);
    o.frequency.exponentialRampToValueAtTime(28, quand + 0.35);
    h.gain.setValueAtTime(k * 1.3, quand);
    h.gain.exponentialRampToValueAtTime(0.001, quand + 0.5);
    o.connect(h).connect(p);
    o.start(quand);
    o.stop(quand + 0.52);
  }
  /** Un pas : talon sourd puis frottement bref */
  function marcher(quand, s, force) {
    const g = ctx.createGain(), f = ctx.createBiquadFilter(), p = ctx.createStereoPanner(), n = ctx.createBufferSource(), k = s.force * force * 1.7;
    f.type = 'lowpass';
    f.frequency.value = (420 + 1300 * s.clarte) * (0.85 + Math.random() * 0.3);
    p.pan.value = s.cote;
    g.gain.setValueAtTime(0.0001, quand);
    g.gain.exponentialRampToValueAtTime(Math.max(0.0002, k), quand + 0.008);
    g.gain.exponentialRampToValueAtTime(0.0001, quand + 0.11);
    n.buffer = bruit;
    n.playbackRate.value = 0.5 + Math.random() * 0.12;
    n.connect(f).connect(g).connect(p).connect(sortie);
    n.start(quand, Math.random() * 0.1, 0.12);
  }
  const pas = creerPas();
  return {
    /** À chaque image de la lecture. `place(i, t)` : où est le joueur ; `oreille(t)` : d'où on écoute */
    suivre(joueurs, t, { joue, vitesse, place, oreille, moi = -1, explosions = [] }) {
      const de = avant;
      avant = t;
      // En pause, au ralenti ou après un saut : rien
      if (coupe || !joue || vitesse > 2 || de == null || t <= de || t - de > 0.8) return;
      const l = tirsEntre(joueurs, de, t), fort = explosions.filter((x) => x.t > de && x.t <= t), marche = pas(joueurs.length, place, de, t);
      if (!l.length && !fort.length && !marche.length) return;
      preparer();
      if (ctx.state === 'suspended') ctx.resume().catch(() => {});
      const o = oreille(t);
      if (!o) return;
      for (const x of l.slice(0, 12)) {
        const q = place(x.i, x.t), s = q && entendre(q, o);
        if (s) tirer(ctx.currentTime + Math.max(0, (x.t - de) / vitesse), s, x.arme);
      }
      for (const x of marche) {
        // Ses propres pas s'entendent moins que ceux qui approchent
        const s = entendre(x, o, PORTEE_PAS);
        if (s) marcher(ctx.currentTime, s, x.force * (x.i === moi ? 0.4 : 1));
      }
      for (const x of fort) {
        const s = entendre(x, o, 80);
        if (s) exploser(ctx.currentTime + Math.max(0, (x.t - de) / vitesse), s, x.force);
      }
    },
    couper(oui) { coupe = oui; avant = null; },
    /** Le son en piste, pour un film de la 3D ; null si l'ordinateur n'a pas de son */
    piste() {
      try {
        preparer();
        ctx.resume?.().catch(() => {});
        if (film) limite.disconnect(film);
        film = ctx.createMediaStreamDestination();
        limite.connect(film);
        return film.stream.getAudioTracks()[0] || null;
      } catch { return null; }
    },
    fermer() { ctx?.close().catch(() => {}); ctx = null; },
  };
}

/** Oreille d'un joueur dont on a les yeux */
export const oreilleDe = (j, s, t) => (s ? { x: s.x / 10, y: s.y / 10, z: s.z / 10, a: regardLu(j.r, t)?.a ?? (s.r >= 0 ? (s.r * Math.PI) / 180 : null) } : null);
