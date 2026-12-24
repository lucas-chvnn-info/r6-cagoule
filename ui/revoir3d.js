// Revoir une manche en 3D : plein écran façon spectateur (joueurs des deux camps, chrono, barre de temps, étages)
import { creerVue3d, chargerPlan, chronoA, debutAction, poses } from './vue3d.js';
import { momentsCles } from './moments.js';
import { tempsDeJeu, tempsReel } from './calage.js';

const esc = (t) => String(t ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const VITESSES = [1, 2, 4, 0.5];
const S = {
  lire: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5.5v13l11-6.5z"/></svg>',
  pause: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5v14M16 5v14"/></svg>',
  fermer: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>',
  etages: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3l9 4.5-9 4.5-9-4.5z"/><path d="M3 12l9 4.5 9-4.5M3 16.5L12 21l9-4.5"/></svg>',
  haut: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 7l9-4 9 4-9 4z"/><path d="M12 21v-7M9 17l3-3 3 3"/></svg>',
  video: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="6" width="13" height="12" rx="2"/><path d="M16 10.5l5-3v9l-5-3"/></svg>',
  centrer: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5"/><circle cx="12" cy="12" r="2.5"/></svg>',
};

let ouvert = null;

/** titre : texte ; manches : numéros ; charger(n) → Promise<Vue> ; premiere : manche ouverte ; debut : seconde de départ ;
 *  video(n) → Promise<{ src, origine, pauses, duree }|null> : la vraie vidéo de la manche, si elle a été gardée */
export async function ouvrirRevoir({ titre, manches, charger, premiere, debut, icone, video }) {
  fermerRevoir();
  const boite = document.createElement('div');
  boite.className = 'revoir';
  boite.setAttribute('role', 'dialog');
  boite.setAttribute('aria-modal', 'true');
  boite.setAttribute('aria-label', 'Revoir la manche en 3D');
  boite.innerHTML = `
    <video class="rv-video" playsinline hidden></video>
    <div class="v3-scene rv-scene"></div>
    <button class="rv-agrandir" title="Voir la 3D en grand" aria-label="Voir la 3D en grand"></button>
    <div class="rv-haut">
      <div class="rv-titre"><strong></strong><div class="rv-ligne"><div class="rv-manches" role="tablist"></div><button class="rv-basculer" title="Ta vraie vidéo du round, ou la 3D" hidden>${S.video}<span></span></button></div><small class="rv-note" title="Plan dessiné d'après les déplacements des joueurs : l'app n'a pas de décor pour cette version de la map" hidden>Plan simplifié</small></div>
      <div class="rv-chrono"><b></b><small></small></div>
      <button class="rv-bouton rv-fermer" title="Fermer (Échap)" aria-label="Fermer">${S.fermer}</button>
    </div>
    <div class="rv-equipe rv-nous"></div><div class="rv-equipe rv-eux"></div>
    <div class="rv-yeux" hidden>
      <i class="rv-mire"></i><i class="rv-touche"></i><i class="rv-degats"></i>
      <div class="rv-qui"><span></span><div><b></b><small></small></div><button class="rv-bouton rv-dessus" title="Vue du dessus (Échap)" aria-label="Vue du dessus">${S.haut}</button></div>
    </div>
    <div class="rv-feed" aria-hidden="true"></div>
    <div class="rv-etages"></div>
    <div class="rv-moments" aria-label="Moments clés"></div>
    <div class="rv-bas">
      <button class="rv-bouton rv-lire" title="Lecture (Espace)" aria-label="Lecture">${S.lire}</button>
      <button class="rv-bouton rv-vitesse" title="Vitesse">1×</button>
      <div class="rv-temps"><div class="rv-prepa"></div><div class="rv-passe"></div><div class="rv-reperes"></div>
        <input type="range" min="0" max="100" step="0.1" value="0" aria-label="Moment de la manche"></div>
    </div>
    <div class="rv-attente"><span class="rv-roue"></span><p>Lecture du replay…</p></div>`;
  document.body.append(boite);
  const $ = (q) => boite.querySelector(q);
  const etat = { vue3d: null, vue: null, vitesse: 0, manche: null, demande: 0, focus: document.activeElement };
  $('.rv-titre strong').textContent = titre;
  requestAnimationFrame(() => boite.classList.add('visible'));

  // Ta vraie vidéo : quand elle est à l'écran, c'est elle qui mène ; la 3D suit dans un coin
  const film = $('.rv-video');
  let image = 0;
  const enVideo = () => boite.classList.contains('video');
  const tempsFilm = () => tempsDeJeu(etat.film.origine + film.currentTime, etat.film.pauses);
  const suivreFilm = () => {
    if (!enVideo() || !etat.vue3d) return;
    const t = Math.min(etat.vue.duree, tempsFilm());
    etat.vue3d.caler(t);
    temps(t);
    if (!film.paused) image = requestAnimationFrame(suivreFilm);
  };
  function montrerVideo(oui) {
    const v = etat.vue3d;
    if (!v || !etat.film || oui === enVideo()) return;
    const joue = oui ? v.joue : !film.paused, t = v.t;
    v.lire(false);
    if (oui) {
      if (v.dansLesYeux) v.yeux(null);
      if (v.suivi !== etat.vue.moi) v.suivre(etat.vue.moi);
    } else film.pause();
    boite.classList.toggle('video', oui);
    film.hidden = !oui;
    if (!oui) v.suivre(etat.vue.moi);
    boite.querySelectorAll('.rv-joueur').forEach((b) => b.classList.toggle('suivi', oui && b.dataset.joueur === etat.vue.moi));
    if (oui) { film.playbackRate = VITESSES[etat.vitesse]; allerA(t); }
    lire(joue);
  }
  const boutonLire = (oui) => { const b = $('.rv-lire'); b.innerHTML = oui ? S.pause : S.lire; b.title = oui ? 'Pause (Espace)' : 'Lecture (Espace)'; };
  for (const x of ['play', 'pause', 'ended']) film.addEventListener(x, () => { if (!enVideo()) return; boutonLire(!film.paused); cancelAnimationFrame(image); suivreFilm(); });
  film.addEventListener('seeked', () => { cancelAnimationFrame(image); suivreFilm(); });
  film.addEventListener('error', () => { if (!enVideo()) return; montrerVideo(false); etat.film = null; $('.rv-basculer').hidden = true; });
  film.addEventListener('click', () => lire(film.paused));
  // Commandes communes à la vidéo et à la 3D
  function lire(oui) { if (!enVideo()) return etat.vue3d.lire(oui); if (oui) film.play().catch(() => {}); else film.pause(); }
  const enLecture = () => (enVideo() ? !film.paused : etat.vue3d.joue);
  function allerA(t) {
    const x = Math.min(etat.vue.duree, Math.max(0, t));
    if (!enVideo()) return etat.vue3d.aller(x);
    film.currentTime = Math.min(Math.max(0, tempsReel(x, etat.film.pauses) - etat.film.origine), Math.max(0, (film.duration || etat.film.duree) - 0.05));
  }

  const curseur = $('input');
  function temps(t) {
    const v = etat.vue;
    if (!v) return;
    curseur.value = t;
    $('.rv-passe').style.width = `${(t / v.duree) * 100}%`;
    const c = chronoA(v.chrono, t);
    if ($('.rv-chrono b').textContent !== c.texte) $('.rv-chrono b').textContent = c.texte;
    $('.rv-chrono small').textContent = c.phase;
    $('.rv-chrono').classList.toggle('pose', c.phase === 'Désamorceur posé');
    // Joueurs tombés et kills déjà faits
    boite.querySelectorAll('.rv-joueur').forEach((e) => {
      const n = e.dataset.joueur, mort = v.morts.some((m) => m.victime === n && m.t <= t), k = v.morts.filter((m) => m.tueur === n && m.t <= t).length;
      e.classList.toggle('mort', mort);
      const z = e.querySelector('.rv-kills');
      if (z.dataset.n !== String(k)) { z.dataset.n = k; z.innerHTML = '<i></i>'.repeat(k); }
    });
    const feed = v.morts.filter((m) => m.t <= t && t - m.t < 7).map((m) => `<div><span class="${campDe(m.tueur)}">${esc(m.tueur)}</span>${m.headshot ? '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="7"/><circle cx="12" cy="12" r="2"/><path d="M12 2v4M12 18v4M2 12h4M18 12h4"/></svg>' : '<svg viewBox="0 0 24 24"><path d="M5 12h13M13 6l6 6-6 6"/></svg>'}<span class="${campDe(m.victime)}">${esc(m.victime)}</span></div>`).join('');
    boite.querySelectorAll('.rv-moments button').forEach((b) => b.classList.toggle('actif', t >= b.dataset.moment - 4 && t < Number(b.dataset.moment) + 3));
    if (etat.vue3d?.dansLesYeux) viseur(t);
    const f = $('.rv-feed');
    if (f.dataset.h !== feed) { f.dataset.h = feed; f.innerHTML = feed; }
  }
  /** Marqueur de touche et écran rouge, comme en jeu */
  function viseur(t) {
    const v = etat.vue, n = etat.vue3d.dansLesYeux, coup = (f, duree) => (v.coups || []).reduce((x, c) => (f(c) && t >= c.t && t - c.t < duree ? Math.max(x, 1 - (t - c.t) / duree) : x), 0);
    const tue = v.morts.some((m) => m.tueur === n && t >= m.t - 0.05 && t - m.t < 0.45);
    $('.rv-touche').style.opacity = tue ? 1 : coup((c) => c.tireur === n, 0.3);
    $('.rv-touche').classList.toggle('kill', tue);
    const mort = v.morts.find((m) => m.victime === n && m.t <= t);
    $('.rv-degats').style.opacity = mort ? 0.55 : coup((c) => c.victime === n, 0.8) * 0.9;
    $('.rv-mire').style.opacity = mort ? 0 : '';
    const texte = mort ? `Éliminé par ${mort.tueur}` : v.joueurs.find((j) => j.pseudo === n)?.operateur || '';
    if ($('.rv-qui small').textContent !== texte) $('.rv-qui small').textContent = texte;
  }
  const campDe = (p) => {
    const v = etat.vue, moi = v.joueurs.find((j) => j.pseudo === v.moi), j = v.joueurs.find((x) => x.pseudo === p);
    return p === v.moi ? 'moi' : moi && j?.equipe === moi.equipe ? 'allie' : 'ennemi';
  };

  async function ouvrirManche(n) {
    const demande = ++etat.demande;
    etat.manche = n;
    $('.rv-manches').innerHTML = manches.length > 1 ? manches.map((m) => `<button role="tab" aria-selected="${m === n}" class="${m === n ? 'actif' : ''}" data-manche="${m}" title="Manche ${m}">${m}</button>`).join('') : '';
    const attente = $('.rv-attente');
    attente.hidden = false;
    attente.classList.remove('erreur');
    attente.querySelector('p').textContent = 'Lecture du replay…';
    try {
      const [vue, gardee] = await Promise.all([charger(n), video ? video(n) : null]);
      const plan = await chargerPlan(vue.map, vue);
      if (demande !== etat.demande || !boite.isConnected) return;
      const suite = enVideo();
      boite.classList.remove('video');
      film.pause();
      film.hidden = true;
      etat.film = gardee;
      if (gardee) film.src = gardee.src; else film.removeAttribute('src');
      $('.rv-basculer').hidden = !gardee;
      etat.vue3d?.detruire();
      etat.vue = vue;
      curseur.max = vue.duree;
      const action = debutAction(vue.chrono);
      // Partie jamais suivie par le tracker : le replay, lui, connaît la map
      if (vue.map) $('.rv-titre strong').textContent = titre.replace(/^Rainbow Six(?= ·|$)/, vue.map);
      $('.rv-prepa').style.width = `${(action / vue.duree) * 100}%`;
      const moi = vue.joueurs.find((j) => j.pseudo === vue.moi), nous = vue.joueurs.filter((j) => j.equipe === (moi?.equipe ?? 0)), eux = vue.joueurs.filter((j) => !nous.includes(j));
      const carte = (j) => `<button class="rv-joueur ${campDe(j.pseudo)}" data-joueur="${esc(j.pseudo)}" title="Voir à travers les yeux de ${esc(j.pseudo === vue.moi ? 'ton opérateur' : j.pseudo)}${j.operateur ? ` (${esc(j.operateur)})` : ''}">${icone(j.operateur || '')}<span><b>${esc(j.pseudo === vue.moi ? 'Toi' : j.pseudo)}</b><small>${esc(j.operateur || '')}</small></span><em class="rv-kills"></em></button>`;
      $('.rv-nous').innerHTML = nous.map(carte).join('');
      $('.rv-eux').innerHTML = eux.map(carte).join('');
      $('.rv-reperes').innerHTML = vue.morts.map((m) => `<button class="${campDe(m.tueur)}" style="left:${(m.t / vue.duree) * 100}%" data-t="${m.t}" title="${esc(m.tueur)} tue ${esc(m.victime)}${m.headshot ? ' (tête)' : ''}" aria-label="${esc(m.tueur)} tue ${esc(m.victime)}"></button>`).join('')
        + poses(vue.chrono).map((t) => `<i class="pose" style="left:${(t / vue.duree) * 100}%" title="Désamorceur posé"></i>`).join('');
      $('.rv-moments').innerHTML = momentsCles(vue).map((m) => `<button class="${m.genre}" data-moment="${m.t}" data-qui="${esc(m.joueur || '')}" title="Voir ce moment"><i></i>${esc(m.titre)}</button>`).join('');
      const scene = $('.rv-scene');
      const v3 = creerVue3d(scene, { vue, plan, icone, surTemps: temps, surLecture: (oui) => enVideo() || boutonLire(oui), debutA: n === premiere && debut != null ? debut : action });
      etat.vue3d = v3;
      v3.vitesse(VITESSES[etat.vitesse]);
      scene.addEventListener('suivi', (x) => boite.querySelectorAll('.rv-joueur').forEach((b) => b.classList.toggle('suivi', b.dataset.joueur === x.detail)));
      const surYeux = (n2) => {
        const j = vue.joueurs.find((x) => x.pseudo === n2), q = $('.rv-qui');
        $('.rv-yeux').hidden = !j;
        boite.classList.toggle('yeux', !!j);
        if (!j) return;
        q.className = `rv-qui ${campDe(n2)}`;
        q.querySelector('span').innerHTML = icone(j.operateur || '');
        q.querySelector('b').textContent = n2 === vue.moi ? 'Toi' : n2;
        viseur(v3.t);
      };
      scene.addEventListener('yeux', (x) => surYeux(x.detail));
      // Même joueur d'une manche à l'autre
      surYeux(null);
      if (etat.yeux && vue.joueurs.some((j) => j.pseudo === etat.yeux)) v3.yeux(etat.yeux);
      // Étages : du plus haut au plus bas, comme dans la réalité
      $('.rv-etages').innerHTML = (v3.etages.length > 1 ? v3.etages.map((z, i) => `<button data-etage="${i}" title="Étage ${i + 1} seul">${i + 1}</button>`).reverse().join('') + `<button data-ecart class="rv-ecart" title="Écarter les étages" aria-pressed="false">${S.etages}</button>` : '') + `<button data-centrer title="Recentrer">${S.centrer}</button>`;
      temps(v3.t);
      attente.hidden = true;
      if (suite && gardee) montrerVideo(true);
      $('.rv-note').hidden = !!plan && !plan.ebauche;
      if (!matchMedia('(prefers-reduced-motion: reduce)').matches && debut == null) setTimeout(() => etat.vue3d === v3 && lire(true), 500);
    } catch (e) {
      if (demande !== etat.demande) return;
      attente.classList.add('erreur');
      attente.querySelector('p').textContent = String(e?.message || e);
    }
  }

  boite.addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    const v = etat.vue3d;
    if (b.classList.contains('rv-fermer')) return fermerRevoir();
    if (b.dataset.manche) { etat.yeux = v?.dansLesYeux || null; return ouvrirManche(Number(b.dataset.manche)); }
    if (!v) return;
    if (b.classList.contains('rv-basculer')) montrerVideo(!enVideo());
    else if (b.classList.contains('rv-agrandir')) montrerVideo(false);
    else if (b.classList.contains('rv-lire')) lire(!enLecture());
    else if (b.classList.contains('rv-vitesse')) {
      etat.vitesse = (etat.vitesse + 1) % VITESSES.length;
      b.textContent = `${String(VITESSES[etat.vitesse]).replace('.', ',')}×`;
      v.vitesse(VITESSES[etat.vitesse]);
      film.playbackRate = VITESSES[etat.vitesse];
    } else if (b.classList.contains('rv-joueur')) {
      // Toi : la vraie vidéo si elle a été gardée ; les autres : à travers leurs yeux, en 3D
      if (b.dataset.joueur === etat.vue.moi && etat.film) return montrerVideo(!enVideo());
      montrerVideo(false);
      v.yeux(v.dansLesYeux === b.dataset.joueur ? null : b.dataset.joueur);
    }
    else if (b.classList.contains('rv-dessus')) v.yeux(null);
    else if (b.dataset.moment) {
      if (enVideo()) { /* la vidéo reste sur toi */ }
      else if (b.dataset.qui && v.dansLesYeux) { if (v.dansLesYeux !== b.dataset.qui) v.yeux(b.dataset.qui); }
      else if (b.dataset.qui && !boite.querySelector(`.rv-joueur.suivi[data-joueur="${CSS.escape(b.dataset.qui)}"]`)) v.suivre(b.dataset.qui);
      allerA(Number(b.dataset.moment) - 4);
      lire(true);
    } else if (b.dataset.t) allerA(Number(b.dataset.t) - 3);
    else if (b.dataset.etage) {
      const actif = b.classList.toggle('actif');
      boite.querySelectorAll('[data-etage]').forEach((x) => x !== b && x.classList.remove('actif'));
      v.etage(actif ? Number(b.dataset.etage) : -1);
    } else if ('ecart' in b.dataset) {
      const oui = b.classList.toggle('actif');
      b.setAttribute('aria-pressed', oui);
      v.ecarter(oui);
    } else if ('centrer' in b.dataset) v.recentrer();
  });
  curseur.addEventListener('input', () => etat.vue3d && allerA(Number(curseur.value)));
  const touche = (e) => {
    const v = etat.vue3d;
    e.stopPropagation(); // les raccourcis du lecteur de clips, dessous, ne bougent pas
    if (e.key === 'Escape') return v?.dansLesYeux ? v.yeux(null) : enVideo() ? montrerVideo(false) : fermerRevoir();
    if (!v) return;
    if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
      // Joueur suivant ou précédent, dans l'ordre des deux équipes
      e.preventDefault();
      const l = [...boite.querySelectorAll('.rv-joueur')].map((x) => x.dataset.joueur), i = l.indexOf(v.dansLesYeux);
      montrerVideo(false);
      return v.yeux(l[i < 0 ? 0 : (i + (e.key === 'ArrowDown' ? 1 : l.length - 1)) % l.length]);
    }
    if (e.key === ' ') { e.preventDefault(); lire(!enLecture()); }
    else if (e.key === 'ArrowLeft') { e.preventDefault(); allerA(v.t - 5); }
    else if (e.key === 'ArrowRight') { e.preventDefault(); allerA(v.t + 5); }
  };
  document.addEventListener('keydown', touche, true);
  // App réduite dans la barre : la lecture s'arrête
  const cache = () => document.hidden && etat.vue3d && lire(false);
  document.addEventListener('visibilitychange', cache);
  ouvert = () => {
    document.removeEventListener('keydown', touche, true);
    document.removeEventListener('visibilitychange', cache);
    etat.demande++;
    cancelAnimationFrame(image);
    film.pause();
    film.removeAttribute('src');
    film.load();
    etat.vue3d?.detruire();
    boite.classList.remove('visible');
    setTimeout(() => boite.remove(), 220);
    etat.focus?.focus?.();
  };
  await ouvrirManche(premiere ?? manches[0]);
}

export function fermerRevoir() {
  ouvert?.();
  ouvert = null;
}
