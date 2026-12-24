// Moments clés d'une manche de Rainbow Six, pour y sauter dans le lecteur 3D. Sans page : testé avec Node.
import { etatJoueur, poses } from './vue3d.js';
import { regardLu } from './yeux.js';

const VENGEANCE_S = 10;
// Du plus au moins important : sert à choisir quand il y en a trop
const POIDS = { clutch: 6, multi: 5, flick: 4.5, mort: 4, balle: 3.5, venge: 3, premier: 2, pose: 1 };

const FLICK = 45;
/** Ce qu'un kill a d'exceptionnel, d'après le regard et les tirs du tueur : `flick`, l'angle tourné dans la demi-seconde avant
 *  la première balle qui touche (1 % des kills), ou `balle` : une seule balle tirée, en pleine tête (4 %). null sinon. */
export function exploit(vue, m) {
  const a = vue.joueurs.find((j) => j.pseudo === m.tueur), b = vue.joueurs.find((j) => j.pseudo === m.victime);
  if (!a?.f?.length || !b || a.equipe === b.equipe) return null;
  if (m.par) return null;
  const coups = (vue.coups || []).filter((c) => !c.par && c.tireur === m.tueur && c.victime === m.victime && c.t > m.t - 6 && c.t <= m.t + 0.05);
  if (!coups.length) return null;
  const ecart = (t) => {
    const g = regardLu(a.r, t), p = etatJoueur(a.p, t * 10), q = etatJoueur(b.p, t * 10);
    if (!g || !p || !q || p.age > 1 || q.age > 1) return null; // la victime vient parfois de tomber
    const w = Math.atan2(q.y - p.y, q.x - p.x) - g.a;
    return (Math.abs(Math.atan2(Math.sin(w), Math.cos(w))) * 180) / Math.PI;
  };
  const t0 = Math.min(...coups.map((c) => c.t)), fin = ecart(t0), angle = Math.max(0, ...[0.2, 0.3, 0.4, 0.5, 0.6].map((d) => ecart(t0 - d) ?? 0));
  if (fin != null && fin <= 10 && angle >= FLICK) return { genre: 'flick', angle: Math.round(angle) };
  const tirs = a.f.filter((x, i) => i % 2 === 0 && x / 100 >= m.t - 3 && x / 100 <= m.t + 0.05).length;
  return m.headshot && tirs === 1 && coups.length === 1 ? { genre: 'balle' } : null;
}

/** vue : manche rejouée ; max : nombre gardé. Renvoie [{ t, genre, titre, joueur }] dans l'ordre du temps. */
export function momentsCles(vue, max = 6) {
  const equipe = new Map(vue.joueurs.map((j) => [j.pseudo, j.equipe])), moi = vue.moi, mienne = equipe.get(moi);
  const adverse = (m) => equipe.has(m.tueur) && equipe.has(m.victime) && equipe.get(m.tueur) !== equipe.get(m.victime);
  const kills = vue.morts.filter(adverse), l = [];
  const nom = (p) => (p === moi ? 'Toi' : p);
  if (kills[0]) l.push({ t: kills[0].t, genre: 'premier', titre: `Premier sang : ${nom(kills[0].tueur)}`, joueur: kills[0].tueur });

  // Plusieurs kills : dès 2 pour toi, dès 3 pour les autres
  for (const p of equipe.keys()) {
    const k = kills.filter((m) => m.tueur === p);
    if (k.length >= (p === moi ? 2 : 3)) l.push({ t: k[0].t, genre: 'multi', titre: `${k.length >= 5 ? 'Ace' : `${k.length} kills`} : ${nom(p)}`, joueur: p });
  }

  // Exploits : les flicks de tout le monde, tes kills d'une seule balle
  for (const m of kills) {
    const x = exploit(vue, m);
    if (x?.genre === 'flick') l.push({ t: m.t, genre: 'flick', titre: `Flick de ${x.angle}° : ${nom(m.tueur)}`, joueur: m.tueur });
    else if (x && m.tueur === moi) l.push({ t: m.t, genre: 'balle', titre: 'Une balle, une tête : Toi', joueur: moi });
  }

  // Dernier de son équipe contre au moins deux adversaires
  const vivants = new Map(equipe), vus = new Set();
  for (const m of vue.morts) {
    vivants.delete(m.victime);
    for (const e of new Set(equipe.values())) {
      const siens = [...vivants].filter((v) => v[1] === e), autres = vivants.size - siens.length;
      if (siens.length !== 1 || autres < 2 || vus.has(e)) continue;
      vus.add(e);
      const gagne = vue.gagnee != null && mienne != null && vue.gagnee === (e === mienne);
      l.push({ t: m.t, genre: 'clutch', titre: `1 contre ${autres}${gagne ? ' gagné' : ''} : ${nom(siens[0][0])}`, joueur: siens[0][0] });
    }
  }

  const mort = vue.morts.find((m) => m.victime === moi);
  if (mort) {
    const venge = adverse(mort) && kills.find((m) => m.victime === mort.tueur && m.t >= mort.t && m.t - mort.t <= VENGEANCE_S);
    l.push({ t: mort.t, genre: 'mort', titre: venge ? `Ta mort, vengée par ${venge.tueur}` : 'Ta mort', joueur: moi, vu: adverse(mort) ? mort.tueur : null });
  }
  const sauve = kills.find((m) => m.tueur === moi && kills.some((a) => a.tueur === m.victime && a.victime !== moi && a.t <= m.t && m.t - a.t <= VENGEANCE_S));
  if (sauve) l.push({ t: sauve.t, genre: 'venge', titre: 'Tu venges un coéquipier', joueur: moi });
  const [pose] = poses(vue.chrono);
  if (pose != null) l.push({ t: pose, genre: 'pose', titre: 'Désamorceur posé', joueur: null });

  return l.sort((a, b) => POIDS[b.genre] - POIDS[a.genre]).slice(0, max).sort((a, b) => a.t - b.t);
}

/** Résumé d'une partie : les passages à enchaîner, chacun vu par les yeux d'un joueur.
 *  Tes kills par les tiens, ta mort par ceux de ton tueur, et les séries des autres.
 *  vues : [{ manche, vue }] ; renvoie [{ manche, de, a, yeux, titre }] dans l'ordre de la partie */
export function resumePartie(vues, max = 14) {
  const l = [];
  for (const { manche, vue } of vues) {
    const equipe = new Map(vue.joueurs.map((j) => [j.pseudo, j.equipe])), moi = equipe.has(vue.moi) ? vue.moi : null;
    const adverse = (m) => equipe.has(m.tueur) && equipe.has(m.victime) && equipe.get(m.tueur) !== equipe.get(m.victime);
    const kills = vue.morts.filter(adverse).sort((a, b) => a.t - b.t), mort = moi && vue.morts.find((m) => m.victime === moi);
    for (const p of equipe.keys()) {
      const series = [];
      for (const k of kills.filter((m) => m.tueur === p)) {
        const s = series.at(-1);
        if (s && k.t - s.at(-1).t <= 7) s.push(k); else series.push([k]);
      }
      for (const s of series) {
        // Les autres : seulement leurs belles séries
        if (p !== moi && s.length < (moi ? 3 : 2)) continue;
        const n = s.length, fin = s.at(-1).t + 1.4;
        l.push({ manche, de: Math.max(0, s[0].t - 3.5), a: p === moi && mort && mort.t > s.at(-1).t ? Math.min(fin, mort.t) : fin, yeux: p, titre: p === moi ? (n >= 5 ? 'Ace !' : n > 1 ? `Tes ${n} kills` : `${{ flick: 'Ton flick sur', balle: 'Une balle, une tête :' }[exploit(vue, s[0])?.genre] || 'Tu élimines'} ${s[0].victime}`) : `${n >= 5 ? 'Ace' : `${n} kills`} de ${p}`, poids: (p === moi ? 3 : 1) + n * 2 });
      }
    }
    if (mort) l.push({ manche, de: Math.max(0, mort.t - 4), a: mort.t + 1.4, yeux: adverse(mort) ? mort.tueur : moi, titre: adverse(mort) ? `Ta mort, vue par ${mort.tueur}` : 'Ta mort', poids: 4 });
  }
  return l.sort((a, b) => b.poids - a.poids).slice(0, max).sort((a, b) => a.manche - b.manche || a.de - b.de).map(({ poids: _, ...x }) => x);
}

/** De quel côté est venue la mort : mêmes limites dans le tracker, « Mes morts » et la fenêtre de fin de manche */
export const coteMort = (angle) => (angle > 110 ? 'dans ton dos' : angle >= 45 ? 'sur ton côté' : 'face à toi');

/** Comment tu es mort, lu dans le replay, avec les mesures de `lieux_r6.rs` : distance (m), angle entre ton regard et le tueur quand
 *  il te touche pour la première fois (null s'il ne te visait pas : piège, grenade), et tes balles tirées vers lui pendant le duel */
export function commentMort(vue, m) {
  const a = vue.joueurs.find((j) => j.pseudo === m.victime), b = vue.joueurs.find((j) => j.pseudo === m.tueur);
  if (!a?.p?.length || !b?.p?.length) return null;
  // Un joueur immobile n'est noté que de loin en loin : sa place reste juste (contrôlé jusqu'à 15 s)
  const place = (j, t) => { const q = etatJoueur(j.p, t * 10); return q && q.age <= 150 ? q : null; };
  const ecart = (de, vers, t) => {
    const g = regardLu(de.r, t), p = place(de, t), q = place(vers, t);
    if (!g || !p || !q) return null;
    const w = Math.atan2(q.y - p.y, q.x - p.x) - g.a;
    return (Math.abs(Math.atan2(Math.sin(w), Math.cos(w))) * 180) / Math.PI;
  };
  const p = place(a, m.t - 0.2), q = place(b, m.t - 0.2);
  if (!p || !q) return null;
  const coups = (vue.coups || []).filter((c) => !c.par && c.tireur === m.tueur && c.victime === m.victime && c.t <= m.t + 0.1).map((c) => c.t);
  const premier = (max) => Math.min(...coups.filter((t) => t >= m.t - max)), t = Math.min(m.t, premier(4)) - 0.2, duel = premier(6), vise = ecart(b, a, t);
  return {
    distance: Math.hypot(q.x - p.x, q.y - p.y, q.z - p.z) / 10,
    angle: vise != null && vise < 30 ? ecart(a, b, t) : null,
    balles: a.f?.length && Number.isFinite(duel) ? a.f.filter((x, i) => i % 2 === 0 && x / 100 >= duel - 2 && x / 100 <= m.t + 0.05 && ecart(a, b, x / 100) < 12).length : null,
  };
}

/** Toutes tes morts d'une partie, vues par ton tueur ; même forme que `resumePartie`, avec un `detail` court */
export function mortsPartie(vues) {
  const l = [];
  for (const { manche, vue } of vues) {
    const camp = (p) => vue.joueurs.find((j) => j.pseudo === p)?.equipe, m = vue.morts.find((x) => x.victime === vue.moi);
    if (!m || camp(vue.moi) == null) continue;
    const tueur = camp(m.tueur) != null && m.tueur !== vue.moi ? m.tueur : null, c = tueur && commentMort(vue, m), d = [];
    if (m.par) d.push(m.par);
    else if (c) {
      d.push(`${Math.round(c.distance)} m`);
      if (c.angle != null) d.push(coteMort(c.angle));
      if (c.balles != null) d.push(c.balles ? 'tu as tiré' : 'sans riposte');
    }
    l.push({ manche, de: Math.max(0, m.t - 5), a: m.t + 1.4, yeux: tueur || vue.moi, titre: tueur ? `Tué par ${tueur}` : 'Ta mort', detail: d.join(' · ') });
  }
  return l;
}

/** Kills ou morts d'un même endroit, venus de parties différentes : une mort par les yeux du tueur, un kill par les tiens.
 *  vues : [{ manche, vue, point }], `point` de la carte de chaleur ({ kill, t, sous }) ; même forme que `resumePartie`, avec `sous` */
export function passagesLieu(vues) {
  const l = [];
  for (const { manche, vue, point } of vues) {
    const camp = (p) => vue.joueurs.find((j) => j.pseudo === p)?.equipe, moi = vue.moi;
    // Le tracker garde la seconde entière du kill
    const m = vue.morts.filter((x) => (point.kill ? x.tueur : x.victime) === moi && x.tueur !== x.victime && Math.abs(Math.floor(x.t) - point.t) <= 1).sort((a, b) => Math.abs(a.t - point.t) - Math.abs(b.t - point.t))[0];
    if (!m) continue;
    const tueur = camp(m.tueur) != null ? m.tueur : null, c = point.kill || !tueur ? null : commentMort(vue, m);
    l.push({ manche, de: Math.max(0, m.t - (point.kill ? 3.5 : 5)), a: m.t + 1.4, yeux: tueur || moi, titre: point.kill ? `Ton kill sur ${m.victime}` : tueur ? `Tué par ${tueur}` : 'Ta mort', sous: [point.sous, c?.angle != null && coteMort(c.angle)].filter(Boolean).join(' · ') });
  }
  return l;
}

/** « 8 morts · 2 dans ton dos · 4 sans riposte · 1 par un gadget », d'après les passages de `mortsPartie` */
export function bilanMorts(l) {
  const n = (mot) => l.filter((x) => x.detail?.includes(mot)).length;
  return [`${l.length} mort${l.length > 1 ? 's' : ''}`, ...['dans ton dos', 'sur ton côté', 'sans riposte'].map((mot) => n(mot) && `${n(mot)} ${mot}`)].filter(Boolean).join(' · ');
}
