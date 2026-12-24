// Revoir une manche en 3D : plein écran façon spectateur (joueurs des deux camps, chrono, barre de temps, étages)
import { vieA } from './vie.js';
import { hudHtml, majHud, nomEtage } from './hud3d.js';
import { armeA } from './arme.js';
import { creerVue3d, chargerPlan, chronoA, debutAction, etatJoueur, poses } from './vue3d.js';
import { explosionsDe } from './explosions.js';
import { creerSon, oreilleDe } from './son3d.js';
import { bilanMorts, momentsCles, mortsPartie, passagesLieu, resumePartie } from './moments.js';
import { filmer } from './film3d.js';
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
  son: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 9.5v5h3.5L12 18.5v-13L7.5 9.5z"/><path class="ondes" d="M15.5 9a4.2 4.2 0 0 1 0 6M18 6.5a7.8 7.8 0 0 1 0 11"/><path class="croix" d="M16 9.5l5 5M21 9.5l-5 5"/></svg>',
  filmer: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9"/><circle class="plein" cx="12" cy="12" r="4"/></svg>',
  centrer: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5"/><circle cx="12" cy="12" r="2.5"/></svg>',
};

let ouvert = null;

/** titre : texte ; manches : numéros ; charger(n) → Promise<Vue> ; premiere : manche ouverte ; debut : seconde de départ ;
 *  garder({ octets, ext, nom }) : range un film de la 3D ;
 *  video(n) → Promise<{ src, origine, pauses, duree }|null> : la vraie vidéo de la manche, si elle a été gardée */
export async function ouvrirRevoir({ titre, manches, charger, premiere, debut, icone, video, garder, points }) {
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
      <div class="rv-titre"><strong></strong><div class="rv-ligne"><div class="rv-manches" role="tablist"></div><button class="rv-basculer" title="Ta vraie vidéo du round, ou la 3D" hidden>${S.video}<span></span></button><button class="rv-resumer" title="Tes kills par tes yeux, tes morts par ceux de tes tueurs : toute la partie s'enchaîne">${S.lire}Résumé</button><button class="rv-resumer" data-genre="morts" title="Toutes tes morts de la partie, vues par ceux qui t'ont tué">${S.lire}Mes morts</button></div><small class="rv-note" title="Plan dessiné d'après les déplacements des joueurs : l'app n'a pas de décor pour cette version de la map" hidden>Plan simplifié</small><small class="rv-note rv-bilan" hidden></small></div>
      <div class="rv-chrono"><b></b><small></small></div>
      <button class="rv-bouton rv-fermer" title="Fermer (Échap)" aria-label="Fermer">${S.fermer}</button>
    </div>
    <div class="rv-equipe rv-nous"></div><div class="rv-equipe rv-eux"></div>
    <div class="rv-yeux" hidden>
      <i class="rv-ombre"></i><i class="rv-mire"></i><i class="rv-touche"></i><i class="rv-degats"></i>
      <div class="hd">${hudHtml}</div>
      <div class="rv-qui"><span></span><div><b></b><small></small></div><button class="rv-bouton rv-dessus" title="Vue du dessus (Échap)" aria-label="Vue du dessus">${S.haut}</button></div>
    </div>
    <div class="rv-resume" hidden><div class="rv-parts"></div><div class="rv-legende"><small></small><b></b></div></div>
    <div class="rv-feed" aria-hidden="true"></div>
    <div class="rv-etages"></div>
    <div class="rv-moments" aria-label="Moments clés"></div>
    <div class="rv-bas">
      <button class="rv-bouton rv-lire" title="Lecture (Espace)" aria-label="Lecture">${S.lire}</button>
      <button class="rv-bouton rv-vitesse" title="Vitesse">1×</button>
      <button class="rv-bouton rv-son" aria-label="Son des tirs">${S.son}</button>
      <div class="rv-temps"><div class="rv-prepa"></div><div class="rv-passe"></div><div class="rv-reperes"></div>
        <input type="range" min="0" max="100" step="0.1" value="0" aria-label="Moment de la manche"></div>
      <button class="rv-bouton rv-filmer" title="Filmer la 3D : une vidéo à partager (le résumé en entier, ou ce que tu regardes)" aria-label="Filmer la 3D" hidden>${S.filmer}</button>
    </div>
    <div class="rv-attente"><span class="rv-roue"></span><p>Lecture du replay…</p></div>`;
  document.body.append(boite);
  const $ = (q) => boite.querySelector(q);
  const lues = new Map();
  const lireVue = (n) => { if (!lues.has(n)) lues.set(n, charger(n).catch((e) => { lues.delete(n); throw e; })); return lues.get(n); };
  const etat = { resume: null, vue3d: null, vue: null, vitesse: 0, manche: null, demande: 0, focus: document.activeElement };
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

  // Passages d'un endroit : `manches` n'y est qu'un numéro d'ordre, un seul bouton les rejoue
  const sousTitre = (x) => x.sous || `Manche ${x.manche}${x.detail ? ` · ${x.detail}` : ''}`;
  if (points) {
    $('.rv-resumer[data-genre]').remove();
    Object.assign($('.rv-resumer'), { innerHTML: `${S.lire}Revoir`, title: 'Rejouer tous ces passages' }).dataset.genre = 'passages';
  }

  /* Film de la 3D : pendant un résumé il s'arrête avec lui, sinon au deuxième clic */
  $('.rv-filmer').hidden = !garder || typeof MediaRecorder === 'undefined';
  function image3d(toile) {
    const f = etat.film3d, v = etat.vue3d;
    if (!f || !v || !etat.vue) return;
    const t = v.t, c = chronoA(etat.vue.chrono, t), yeux = v.dansLesYeux, x = etat.resume?.l[etat.resume.i], nom = (p) => (p === etat.vue.moi ? 'Toi' : p);
    f.image({
      toile, noms: v.noms3d, titre: points ? titre : `${etat.vue.map || titre} · Manche ${etat.manche}`, chrono: c.texte, phase: c.phase,
      legende: x?.titre || (yeux ? nom(yeux) : ''), sous: x ? sousTitre(x) : yeux ? 'Vu par' : '',
      feed: etat.vue.morts.filter((m) => m.t <= t && t - m.t < 7).map((m) => ({ tueur: nom(m.tueur), victime: nom(m.victime), campT: campDe(m.tueur), campV: campDe(m.victime), tete: m.headshot })),
      rouge: yeux ? Number($('.rv-degats').style.opacity) || 0 : 0, touche: yeux ? Number($('.rv-touche').style.opacity) || 0 : 0, kill: $('.rv-touche').classList.contains('kill'), mire: yeux && $('.rv-mire').style.opacity !== '0',
    });
  }
  function lancerFilm() {
    montrerVideo(false);
    try { etat.film3d = Object.assign(filmer($('.v3-canvas').height, son.piste()), { resume: !!etat.resume, nom: `${etat.vue.map || 'Rainbow Six'} · ${etat.resume ? (etat.resume.genre === 'morts' ? 'Mes morts en 3D' : 'Résumé 3D') : `Manche ${etat.manche} en 3D`}` }); }
    catch (e) { return garder({ erreur: e.message }); }
    boite.classList.add('filme');
    $('.rv-filmer').title = 'Arrêter et garder la vidéo';
    if (etat.resume) allerPart(0); else lire(true);
  }
  async function arreterFilm() {
    const f = etat.film3d;
    if (!f) return;
    etat.film3d = null;
    boite.classList.remove('filme');
    $('.rv-filmer').title = 'Filmer la 3D';
    const { octets, ext } = await f.finir();
    if (octets.length > 20000) garder({ octets, ext, nom: f.nom });
  }

  /* Résumé de la partie : les passages s'enchaînent, d'une manche à l'autre et d'un joueur à l'autre */
  async function lancerResume(genre = 'resume') {
    if (etat.film3d && !etat.film3d.resume) etat.film3d.resume = true;
    const attente = $('.rv-attente'), demande = ++etat.demande;
    etat.vue3d?.lire(false);
    film.pause();
    attente.hidden = false;
    attente.classList.remove('erreur');
    const vues = [];
    for (const n of manches) {
      attente.querySelector('p').textContent = `Préparation du résumé… ${vues.length + 1} / ${manches.length}`;
      const vue = await lireVue(n).catch(() => null);
      if (demande !== etat.demande || !boite.isConnected) return;
      if (vue) vues.push({ manche: n, vue });
    }
    attente.hidden = true;
    const l = points ? passagesLieu(vues.map((x) => ({ ...x, point: points[x.manche - 1] }))) : genre === 'morts' ? mortsPartie(vues) : resumePartie(vues);
    if (!l.length) return ouvrirManche(etat.manche);
    etat.resume = { l, i: -1, prete: false, genre };
    boite.querySelectorAll('.rv-resumer').forEach((b) => b.classList.toggle('actif', (b.dataset.genre || 'resume') === genre));
    boite.classList.add('resume');
    $('.rv-bilan').hidden = genre !== 'morts';
    $('.rv-bilan').textContent = genre === 'morts' ? bilanMorts(l) : '';
    $('.rv-resume').hidden = false;
    $('.rv-parts').innerHTML = l.map((x, i) => `<button data-part="${i}" title="${esc(`${x.sous || `Manche ${x.manche}`} · ${x.titre}`)}" style="flex:${(x.a - x.de).toFixed(1)}"><i></i></button>`).join('');
    allerPart(0);
  }
  async function allerPart(i) {
    const r = etat.resume;
    if (!r) return;
    if (i >= r.l.length) return finirResume();
    const x = r.l[i];
    Object.assign(r, { i, prete: false });
    etat.film3d?.pause(true);
    if (etat.manche !== x.manche || !etat.vue3d) await ouvrirManche(x.manche);
    if (etat.resume !== r || r.i !== i || !etat.vue3d) return;
    $('.rv-legende small').textContent = sousTitre(x);
    $('.rv-legende b').textContent = x.titre;
    boite.querySelectorAll('.rv-parts i').forEach((e, k) => { e.style.width = k < i ? '100%' : '0'; });
    // Ta vraie vidéo si elle a été gardée, sinon ses yeux en 3D
    const vraie = x.yeux === etat.vue.moi && etat.film && !etat.film3d;
    if (vraie) montrerVideo(true);
    else {
      montrerVideo(false);
      if (etat.vue3d.dansLesYeux !== x.yeux) etat.vue3d.yeux(x.yeux);
    }
    allerA(x.de);
    r.prete = true;
    etat.film3d?.pause(false);
    lire(true);
  }
  function finirResume() {
    if (!etat.resume) return;
    if (etat.film3d?.resume) arreterFilm();
    etat.resume = null;
    boite.querySelectorAll('.rv-resumer').forEach((b) => b.classList.remove('actif'));
    $('.rv-bilan').hidden = true;
    boite.classList.remove('resume');
    $('.rv-resume').hidden = true;
    if (etat.vue3d) lire(false);
  }

  const curseur = $('input');
  // Les tirs, à l'oreille ; ta vraie vidéo a déjà son propre son
  const son = creerSon();
  function reglerSon(oui) {
    const b = $('.rv-son');
    son.couper(!oui);
    b.classList.toggle('muet', !oui);
    b.setAttribute('aria-pressed', oui);
    b.title = oui ? 'Couper le son' : 'Entendre les tirs, les pas et les explosions';
  }
  reglerSon(localStorage.getItem('son3d') !== '0');
  function ecouter(t) {
    const v = etat.vue, v3 = etat.vue3d, place = (i, x) => { const s = etatJoueur(v.joueurs[i].p, x * 10); return s && (s.x || s.y) ? { x: s.x / 10, y: s.y / 10, z: s.z / 10 } : null; };
    son.suivre(v.joueurs, t, {
      joue: v3.joue && !enVideo(), vitesse: VITESSES[etat.vitesse], place, explosions: (v.explosions ??= explosionsDe(v.gadgets)), moi: v.joueurs.findIndex((j) => j.pseudo === v3.dansLesYeux),
      oreille: (x) => { const j = v3.dansLesYeux && v.joueurs.find((q) => q.pseudo === v3.dansLesYeux); return (j && oreilleDe(j, etatJoueur(j.p, x * 10), x)) || v3.oreille; },
    });
  }
  function temps(t) {
    const v = etat.vue;
    if (!v) return;
    if (etat.vue3d) ecouter(t);
    const r = etat.resume, x = r?.l[r.i];
    if (r?.prete && t >= x.de - 0.5) {
      boite.querySelectorAll('.rv-parts i')[r.i].style.width = `${Math.min(100, Math.max(0, ((t - x.de) / (x.a - x.de)) * 100))}%`;
      if (t >= Math.min(x.a, v.duree - 0.05)) { r.prete = false; setTimeout(() => etat.resume === r && allerPart(r.i + 1), 0); }
    }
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
      // PV exacts, écrits dans le replay ; « À terre » remplace l'opérateur
      const vie = vieA(v.joueurs.find((j) => j.pseudo === n)?.pv, t), barre = e.querySelector('.rv-pv'), nom = e.querySelector('small');
      if (barre && vie) {
        const pv = mort ? 0 : vie.pv, texte = !mort && vie.terre ? 'À terre' : nom.dataset.op;
        barre.firstChild.style.width = `${(pv / vie.max) * 100}%`;
        barre.className = `rv-pv${!mort && pv <= vie.max * 0.35 ? ' bas' : ''}`;
        barre.title = `${pv} PV`;
        e.classList.toggle('terre', !mort && vie.terre);
        e.style.setProperty('--touche', mort ? 0 : vie.touche.toFixed(2));
        if (nom.textContent !== texte) nom.textContent = texte;
      }
      if (z.dataset.n !== String(k)) { z.dataset.n = k; z.innerHTML = '<i></i>'.repeat(k); }
    });
    const feed = v.morts.filter((m) => m.t <= t && t - m.t < 7).map((m) => `<div>${icone(opDe(m.tueur))}<span class="${campDe(m.tueur)}">${esc(m.tueur)}</span>${m.par ? `<em>${esc(m.par)}</em>` : m.headshot ? '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="7"/><circle cx="12" cy="12" r="2"/><path d="M12 2v4M12 18v4M2 12h4M18 12h4"/></svg>' : '<svg viewBox="0 0 24 24"><path d="M5 12h13M13 6l6 6-6 6"/></svg>'}<span class="${campDe(m.victime)}">${esc(m.victime)}</span>${icone(opDe(m.victime))}</div>`).join('');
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
    const v3 = etat.vue3d, r = v3.regard;
    $('.rv-mire').classList.toggle('vise', !!r && r.vise > 0.6 && ![0, 1, 3, 4].includes(armeA(v.joueurs.find((j) => j.pseudo === n), t)?.main));
    majHud($('.hd'), {
      vue: v, pseudo: n, t, regard: r, camp: campDe, etage: r && etat.rdc != null ? nomEtage(r.etage, etat.rdc) : '',
      allies: v.joueurs.filter((j) => j.pseudo !== n && (campDe(j.pseudo) === 'ennemi') === (campDe(n) === 'ennemi') && !v.morts.some((m) => m.victime === j.pseudo && m.t <= t)).map((j) => etatJoueur(j.p, t * 10)).filter((s) => s && (s.x || s.y)).map((s) => [s.x / 10, s.y / 10]),
    });
    const texte = mort ? `Éliminé par ${mort.tueur}` : v.joueurs.find((j) => j.pseudo === n)?.operateur || '';
    if ($('.rv-qui small').textContent !== texte) $('.rv-qui small').textContent = texte;
  }
  const opDe = (p) => etat.vue.joueurs.find((j) => j.pseudo === p)?.operateur || '';
  const campDe = (p) => {
    const v = etat.vue, moi = v.joueurs.find((j) => j.pseudo === v.moi), j = v.joueurs.find((x) => x.pseudo === p);
    return p === v.moi ? 'moi' : moi && j?.equipe === moi.equipe ? 'allie' : 'ennemi';
  };

  async function ouvrirManche(n) {
    const demande = ++etat.demande;
    etat.manche = n;
    $('.rv-manches').innerHTML = manches.length > 1 && !points ? manches.map((m) => `<button role="tab" aria-selected="${m === n}" class="${m === n ? 'actif' : ''}" data-manche="${m}" title="Manche ${m}">${m}</button>`).join('') : '';
    const attente = $('.rv-attente');
    attente.hidden = false;
    attente.classList.remove('erreur');
    attente.querySelector('p').textContent = 'Lecture du replay…';
    try {
      const [vue, gardee] = await Promise.all([lireVue(n), video ? video(n) : null]);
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
      const carte = (j) => `<button class="rv-joueur ${campDe(j.pseudo)}" data-joueur="${esc(j.pseudo)}" title="Voir à travers les yeux de ${esc(j.pseudo === vue.moi ? 'ton opérateur' : j.pseudo)}${j.operateur ? ` (${esc(j.operateur)})` : ''}">${icone(j.operateur || '')}<span><b>${esc(j.pseudo === vue.moi ? 'Toi' : j.pseudo)}</b><small data-op="${esc(j.operateur || '')}">${esc(j.operateur || '')}</small>${j.pv?.length ? '<i class="rv-pv"><i></i></i>' : ''}</span><em class="rv-kills"></em></button>`;
      $('.rv-nous').innerHTML = nous.map(carte).join('');
      $('.rv-eux').innerHTML = eux.map(carte).join('');
      $('.rv-reperes').innerHTML = vue.morts.map((m) => `<button class="${campDe(m.tueur)}" style="left:${(m.t / vue.duree) * 100}%" data-t="${m.t}" title="${esc(m.tueur)} tue ${esc(m.victime)}${m.par ? ` (${esc(m.par)})` : m.headshot ? ' (tête)' : ''}" aria-label="${esc(m.tueur)} tue ${esc(m.victime)}"></button>`).join('')
        + poses(vue.chrono).map((t) => `<i class="pose" style="left:${(t / vue.duree) * 100}%" title="Désamorceur posé"></i>`).join('');
      $('.rv-moments').innerHTML = momentsCles(vue).map((m) => `<button class="${m.genre}" data-moment="${m.t}" data-qui="${esc(m.joueur || '')}"${m.vu ? ` data-vu="${esc(m.vu)}"` : ''} title="${m.vu ? `Vue par ${esc(m.vu)}` : 'Voir ce moment'}"><i></i>${esc(m.titre)}</button>`).join('');
      const scene = $('.rv-scene');
      const v3 = creerVue3d(scene, { vue, plan, icone, surTemps: temps, surImage: garder ? image3d : null, surLecture: (oui) => { if (!enVideo()) boutonLire(oui); if (!etat.resume) etat.film3d?.pause(!oui); }, debutA: n === premiere && debut != null ? debut : action });
      etat.vue3d = v3;
      etat.rdc = plan?.niveaux ? Math.max(0, plan.niveaux.findIndex((x) => x.rdc)) : null;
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
      if (!etat.resume && etat.yeux && vue.joueurs.some((j) => j.pseudo === etat.yeux)) v3.yeux(etat.yeux);
      // Étages : du plus haut au plus bas, comme dans la réalité
      $('.rv-etages').innerHTML = (v3.etages.length > 1 ? v3.etages.map((z, i) => `<button data-etage="${i}" title="Étage ${i + 1} seul">${i + 1}</button>`).reverse().join('') + `<button data-ecart class="rv-ecart" title="Écarter les étages" aria-pressed="false">${S.etages}</button>` : '') + `<button data-centrer title="Recentrer">${S.centrer}</button>`;
      temps(v3.t);
      attente.hidden = true;
      if (suite && gardee && !etat.resume) montrerVideo(true);
      $('.rv-note').hidden = !!plan && !plan.ebauche;
      if (!matchMedia('(prefers-reduced-motion: reduce)').matches && debut == null && !etat.resume) setTimeout(() => etat.vue3d === v3 && lire(true), 500);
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
    if (b.classList.contains('rv-son')) { const oui = b.classList.contains('muet'); try { localStorage.setItem('son3d', oui ? '1' : '0'); } catch {} return reglerSon(oui); }
    if (b.classList.contains('rv-resumer')) { const genre = b.dataset.genre || 'resume', meme = etat.resume?.genre === genre; if (etat.resume) finirResume(); return meme ? undefined : lancerResume(genre); }
    if (b.classList.contains('rv-filmer')) { if (etat.film3d) { if (etat.film3d.resume) finirResume(); return arreterFilm(); } return etat.vue3d && lancerFilm(); }
    if (b.dataset.part) return allerPart(Number(b.dataset.part));
    // Toute autre commande que la lecture et la vitesse reprend la main sur le résumé
    if (!b.matches('.rv-lire, .rv-vitesse, .rv-basculer, .rv-agrandir')) finirResume();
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
      // Ta mort : par les yeux de celui qui t'a eu
      if (b.dataset.vu) { montrerVideo(false); v.yeux(b.dataset.vu); }
      else if (enVideo()) { /* la vidéo reste sur toi */ }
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
  curseur.addEventListener('input', () => finirResume());
  curseur.addEventListener('input', () => etat.vue3d && allerA(Number(curseur.value)));
  const touche = (e) => {
    const v = etat.vue3d;
    e.stopPropagation(); // les raccourcis du lecteur de clips, dessous, ne bougent pas
    if (e.key === 'Escape' && etat.resume) return finirResume();
    if (etat.resume && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) { e.preventDefault(); return allerPart(Math.max(0, etat.resume.i + (e.key === 'ArrowRight' ? 1 : -1))); }
    if (etat.resume && e.key.startsWith('Arrow')) finirResume();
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
    etat.resume = null;
    arreterFilm();
    cancelAnimationFrame(image);
    film.pause();
    film.removeAttribute('src');
    film.load();
    son.fermer();
    etat.vue3d?.detruire();
    boite.classList.remove('visible');
    setTimeout(() => boite.remove(), 220);
    etat.focus?.focus?.();
  };
  if (points) await lancerResume('passages'); else await ouvrirManche(premiere ?? manches[0]);
}

export function fermerRevoir() {
  ouvert?.();
  ouvert = null;
}
