import { lignesSuivi, rediger, suivi } from './diagnostic.js';
import { resumerSemaine, dessinerSemaineCarte } from './carte-semaine.js';
import { bilan, derniereSession, lundi, semaine, progresRang } from './accueil.js';
import { conseils } from './coach.js';
import { fondMap, planDe } from './maps.js';
import { ouvrirRounds } from './video-rounds.js';
import { clipsDe, contreOperateurs, estMvp, filtrerParties, duMode, gains, pointsSession, parClassement, pointsDuMode, bilanDe, calendrier, classement, comparer as comparerJoueurs, courbePoints, dansPeriode, face, fiche, joueEn, manchesJouees, parMoment, prochainRang, progression, rivaux, records, series, parSite, nomSite } from './tracker.js';
import { MODES, sonScore } from './tableau-calculs.js';
import { equipeHtml, placeEquipe } from './equipe.js';
import { choisir, nomSaison, profilHtml, saisonEnCours, saisonsDe, saisonsHtml } from './profil.js';
import { detailsCourts, genreClip, texteClip, parFrequence, parJour, partiesParJour } from './jours.js';
import { armesHtml, viseeHtml, calendrierHtml, cartesMaps, comparaison, contreHtml, detailPartie, dessinerCourbe, deuxClassements, faceHtml, faitsMarquants, ficheHtml, mvpHtml, duelsHtml, graphiqueTemps, partiesMap, pointsProgres, pointsRang, rangCourbe, rivauxHtml, tableauClassement, tableOperateurs } from './tracker-vues.js';
import { nouveautesDepuis } from './nouveautes.js';
import { completer, fusionner } from './parties.js';
import { choisirMoments, trierClips } from './bestof.js';
import { creerChaleur, pointsDe, resumer } from './chaleur.js';
import { NIVEAUX, calculer, comparer, resumerR6 } from './trophees.js';
import { creerTrophees3d } from './trophees3d.js';
import { detailKill, exploit, situations } from './exploit.js';
import { MOYENNES, objectif, mesArmes, armesParAgent, conseilArmes, visee, conseilVisee, impact, conseilImpact, conseilTemps, conseilDuels, duels, parTemps } from './impact.js';
import { agentsSaisonHtml, rappelCle } from './agents-saison.js';

const { invoke } = window.__TAURI__.core;
const { listen } = window.__TAURI__.event;

const $ = (sel) => document.querySelector(sel);
const esc = (t) => String(t ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const Go = 1024 ** 3;
const duree = (s) => (s >= 3600 ? `${Math.floor(s / 3600)} h ${String(Math.floor((s % 3600) / 60)).padStart(2, '0')}` : `${Math.max(1, Math.round(s / 60))} min`);

let etat = {};
let profils = [];
let reglages = null;

function toast(texte, duree = 4000) {
  const t = $('#toast');
  t.textContent = texte;
  t.hidden = false;
  clearTimeout(toast.minuteur);
  toast.minuteur = setTimeout(() => (t.hidden = true), duree);
}

async function appel(cmd, args, bouton) {
  bouton?.classList.add('chargement');
  try {
    return await invoke(cmd, args);
  } catch (e) {
    toast(`Erreur : ${e}`, 7000);
    throw e;
  } finally {
    bouton?.classList.remove('chargement');
  }
}

// L'app en arrière-plan : les animations de décor s'arrêtent
const sommeil = () => document.documentElement.classList.toggle('endormi', document.hidden || !document.hasFocus());
for (const e of ['focus', 'blur']) addEventListener(e, sommeil);
document.addEventListener('visibilitychange', sommeil);

// Navigation
document.querySelectorAll('button[data-page]').forEach((b) =>
  b.addEventListener('click', () => {
    const page = b.dataset.page;
    document.querySelectorAll('button[data-page], .page').forEach((e) => e.classList.remove('actif'));
    b.classList.add('actif');
    $(`#page-${page}`).classList.add('actif');
    if (page !== 'r6') fermerChaleur();
    if (page === 'accueil') chargerTableau();
    if (page === 'trophees') chargerTrophees(); else fermerTrophees();
    if (page === 'clips') chargerClips();
    if (page === 'r6') chargerR6();
    if (page === 'reglages') chargerOngletReglages();
  })
);

/* Menu : réduit aux icônes par défaut ; le bouton du haut affiche le texte (choix gardé) */
function reduireMenu(reduit) {
  document.body.classList.toggle('menu-reduit', reduit);
  $('#btn-menu').setAttribute('aria-expanded', String(!reduit));
  $('#btn-menu').title = reduit ? 'Afficher le texte du menu' : 'Réduire le menu';
  // Menu réduit : le nom de chaque page en info-bulle
  document.querySelectorAll('nav button[data-page]').forEach((b) => (b.title = reduit ? b.querySelector('span')?.textContent || '' : ''));
  $('#btn-recherche').title = reduit ? 'Rechercher (Ctrl+K)' : 'Rechercher un réglage, une page, un jeu';
  try {
    localStorage.setItem('menuTexte', reduit ? '0' : '1');
  } catch {}
}
{
  let texte = false;
  try {
    texte = localStorage.getItem('menuTexte') === '1';
  } catch {}
  reduireMenu(!texte);
}
$('#btn-menu').addEventListener('click', () => reduireMenu(!document.body.classList.contains('menu-reduit')));

function allerA(page) {
  document.querySelector(`button[data-page="${page}"]`).click();
}

function confirmer(titre, html, libelle = 'Confirmer', { delai = 0, non = 'Annuler' } = {}) {
  return new Promise((resoudre) => {
    $('#fenetre-titre').textContent = titre;
    $('#fenetre-texte').innerHTML = html;
    $('#fenetre-oui').textContent = libelle;
    $('#fenetre-non').textContent = non;
    $('#fenetre').hidden = false;
    let reste = delai;
    const minuteur = delai
      ? setInterval(() => {
          reste--;
          $('#fenetre-non').textContent = `${non} (${reste})`;
          if (reste <= 0) fin(false);
        }, 1000)
      : null;
    if (delai) $('#fenetre-non').textContent = `${non} (${reste})`;
    function fin(r) {
      clearInterval(minuteur);
      $('#fenetre').hidden = true;
      resoudre(r);
    }
    $('#fenetre-oui').onclick = () => fin(true);
    $('#fenetre-non').onclick = () => fin(false);
  });
}

/* ---------- Jeux : lancer Rainbow Six, choix du compte Steam, autres jeux enregistrés ---------- */

const JOUER = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5.5v13a1 1 0 0 0 1.5.86l10.4-6.5a1 1 0 0 0 0-1.72L9.5 4.64A1 1 0 0 0 8 5.5z"/></svg>';
/** Image et état de chaque jeu (nom → { image, genre, installe, jouable, steam }) */
let vignettes = new Map();
const estR6 = (p) => p.exes.some((e) => /^rainbowsix/i.test(e));

async function lireVignettes() {
  vignettes = new Map((await invoke('jeux_cartes').catch(() => [])).map((c) => [c.nom, c]));
}

function choisirCompte(p, comptes) {
  return new Promise((resoudre) => {
    const prefere = p.compte_steam || comptes.find((c) => c.actif)?.id;
    $('#comptes-titre').textContent = `Jouer à ${p.nom} avec…`;
    const liste = $('#comptes-liste');
    liste.innerHTML = '';
    comptes.forEach((c, i) => {
      const b = document.createElement('button');
      b.className = `compte-steam${c.id === prefere ? ' prefere' : ''}`;
      b.disabled = !c.memorise;
      b.style.animationDelay = `${i * 50}ms`;
      const photo = document.createElement('span');
      photo.className = 'avatar';
      if (c.avatar) photo.style.backgroundImage = `url("${c.avatar}")`;
      else photo.textContent = (c.pseudo[0] || '?').toUpperCase();
      const texte = document.createElement('span');
      texte.className = 'texte';
      const nom = document.createElement('strong');
      nom.textContent = c.pseudo;
      const detail = document.createElement('small');
      detail.textContent = !c.memorise ? 'Reconnecte-toi une fois dans Steam' : c.actif ? 'Connecté dans Steam' : c.id === p.compte_steam ? 'Dernier choix' : c.identifiant;
      texte.append(nom, detail);
      b.append(photo, texte);
      b.addEventListener('click', () => fin(c.id));
      liste.append(b);
    });
    const fenetre = $('#fenetre-comptes');
    function fin(r) {
      fenetre.hidden = true;
      fenetre.onclick = null;
      resoudre(r);
    }
    $('#comptes-annuler').onclick = () => fin(undefined);
    fenetre.onclick = (e) => e.target === fenetre && fin(undefined);
    fenetre.hidden = false;
    liste.querySelector('.prefere:not(:disabled), button:not(:disabled)')?.focus();
  });
}

/** Lance Rainbow Six, après avoir demandé le compte Steam s'il y en a plusieurs */
async function jouerR6() {
  const p = profils.find(estR6);
  if (!p) return toast('Rainbow Six n\'est pas dans ta liste de jeux.');
  let compte = null, comptes = [];
  if (vignettes.get(p.nom)?.steam) {
    comptes = await invoke('comptes_steam').catch(() => []);
    if (comptes.length > 1) {
      compte = await choisirCompte(p, comptes);
      if (compte === undefined) return;
    }
  }
  toast(compte && !comptes.find((c) => c.id === compte)?.actif ? 'Changement de compte Steam… Rainbow Six se lance juste après.' : 'Lancement de Rainbow Six…', 6000);
  try {
    toast(await invoke('jeu_lancer', { nom: p.nom, compte }), 6000);
    if (compte) p.compte_steam = compte;
  } catch (err) {
    toast(String(err), 8000);
  }
}
$('#btn-jouer').addEventListener('click', jouerR6);

async function sauverProfils() {
  await appel('profils_set', { profils });
  afficherAutresJeux();
  planifierSauvegarde();
}

/** Jeux installés qui ne sont pas encore dans la liste */
async function nouveauxJeux() {
  const trouves = await invoke('jeux_installes');
  const connus = new Set(profils.flatMap((p) => p.exes.map((e) => e.toLowerCase()))), noms = new Set(profils.map((p) => p.nom.toLowerCase()));
  return trouves.filter((j) => !j.exes.some((e) => connus.has(e.toLowerCase())) && !noms.has(j.nom.toLowerCase()));
}

function afficherAutresJeux() {
  $('#autres-jeux').checked = reglages.autres_jeux;
  $('#autres-jeux-corps').hidden = !reglages.autres_jeux;
  const jeux = profils.map((p, i) => ({ p, i })).filter(({ p }) => !estR6(p) && (vignettes.get(p.nom)?.installe || p.chemin));
  $('#autres-jeux-liste').innerHTML = jeux.length
    ? jeux.map(({ p, i }) => `<button class="puce-jeu${p.actif ? ' actif' : ''}" data-jeu="${i}" aria-pressed="${p.actif}" title="${p.actif ? 'Enregistré : clique pour le laisser de côté' : 'Laissé de côté : clique pour l\'enregistrer'}">${esc(p.nom)}</button>`).join('')
    : '<span class="discret">Aucun autre jeu trouvé.</span>';
}
$('#autres-jeux').addEventListener('change', async (e) => {
  reglages.autres_jeux = e.target.checked;
  await sauverReglages();
  if (!vignettes.size) await lireVignettes();
  afficherAutresJeux();
});
$('#autres-jeux-liste').addEventListener('click', (e) => {
  const p = profils[e.target.closest('[data-jeu]')?.dataset.jeu];
  if (!p) return;
  p.actif = !p.actif;
  sauverProfils();
});
$('#btn-jeux-detecter').addEventListener('click', async (e) => {
  e.target.disabled = true;
  try {
    const jeux = await nouveauxJeux();
    for (const j of jeux) profils.push({ nom: j.nom, exes: j.exes, actif: true });
    if (jeux.length) await sauverProfils();
    await lireVignettes();
    afficherAutresJeux();
    toast(jeux.length ? `Ajouté : ${jeux.map((j) => j.nom).slice(0, 4).join(', ')}${jeux.length > 4 ? '…' : ''}` : 'Pas de nouveau jeu.');
  } catch (err) {
    toast(String(err), 6000);
  } finally {
    e.target.disabled = false;
  }
});

/* ---------- Réglages simples ---------- */

async function sauverReglages() {
  await appel('reglages_set', { reglages });
  planifierSauvegarde();
}

const INTERRUPTEURS = { '#degats-fin-manche': 'degats_fin_manche', '#tableau-r6': 'tableau_r6', '#tracker-r6': 'tracker_r6', '#maj-auto': 'maj_auto', '#clips-auto': 'clips_auto', '#rounds-video': 'rounds_video' };
function afficherReglages() {
  for (const [id, champ] of Object.entries(INTERRUPTEURS)) $(id).checked = reglages[champ];
  afficherToucheTableau();
  afficherAutresJeux();
  afficherUbisoft();
  afficherSauvegarde();
}
for (const [id, champ] of Object.entries(INTERRUPTEURS))
  $(id).addEventListener('change', (e) => {
    reglages[champ] = e.target.checked;
    sauverReglages();
  });

/* ---------- Accueil ---------- */

const accueil = { parties: [], recul: 0, semaine: null, compte: null, stats: null, statsLe: 0, clips: [], clipsLe: 0, demande: 0, plan: '', jeu: null, lues: new Map() };

function quand(ms) {
  const d = new Date(ms), heure = d.toLocaleTimeString('fr-CH', { hour: '2-digit', minute: '2-digit' });
  const jours = Math.round((new Date().setHours(0, 0, 0, 0) - new Date(d).setHours(0, 0, 0, 0)) / 864e5);
  return jours === 0 ? `aujourd'hui à ${heure}` : jours === 1 ? `hier à ${heure}` : d.toLocaleDateString('fr-CH', { weekday: 'long', day: 'numeric', month: 'long' });
}

async function chargerTableau() {
  const demande = ++accueil.demande;
  const perime = () => demande !== accueil.demande || !$('#page-accueil').classList.contains('actif');
  const [parties, comptes, replays, enregistreur] = await Promise.all([
    invoke('r6_session', { depuisMs: 0 }).catch(() => []), invoke('r6_comptes').catch(() => []),
    invoke('r6_replays').catch(() => []), invoke('clips_etat').catch(() => null),
  ]);
  if (perime()) return;
  accueil.parties = fusionner(replays || [], parties || []).map((p) => completer(p, accueil.lues.get(p.partie)));
  // Points de chaque partie de la dernière session, compte par compte
  accueil.ecarts = new Map();
  for (const moi of new Set(derniereSession(accueil.parties).map((p) => p.moi))) {
    const points = await invoke('r6_points', { profil: moi }).catch(() => []);
    gains(accueil.parties.filter((p) => p.moi === moi), points).forEach((v, k) => accueil.ecarts.set(k, v));
  }
  if (perime()) return;
  accueil.compte = comptes?.[0] || null;
  clipsEtat = enregistreur || clipsEtat;
  afficherEnregistreur();
  afficherRang();
  afficherSession(new Set(replays || []));
  dessinerSemaine();
  // Clips lus au plus une fois par minute : le dossier peut être sur un serveur
  if (Date.now() - accueil.clipsLe > 60000) {
    accueil.clipsLe = Date.now();
    accueil.clips = await invoke('clips_liste').then(avecImages).catch(() => []);
    if (perime()) return;
  }
  afficherClipsTableau(clipsListe.length ? clipsListe : accueil.clips);
  const c = accueil.compte;
  const [bilanCompte, manches] = c ? await Promise.all([invoke('r6_bilan', { profil: c.profil }).catch(() => null), invoke('r6_lieux', { profil: c.profil }).catch(() => [])]) : [null, []];
  if (perime()) return;
  afficherCoachAccueil(bilanCompte, manches || []);
  accueil.manches = manches || [];
  afficherObjectif();
  montrerPlan(manches || []);
  chargerRang(demande);
  lireSansSuivi(manches || [], demande, perime);
  annoncerTrophees();
}

/** Parties jouées sans le suivi : map et score lus dans leurs replays, la plus récente d'abord */
async function lireSansSuivi(manches, demande, perime) {
  const l = accueil.parties.filter((p) => (!p.map || !p.resultat) && accueil.replays.has(p.partie) && !accueil.lues.has(p.partie));
  for (const [n, { partie }] of l.entries()) {
    accueil.lues.set(partie, await invoke('r6_partie_lue', { partie }).catch(() => null));
    if (perime()) return;
    accueil.parties = accueil.parties.map((p) => (p.partie === partie ? completer(p, accueil.lues.get(partie)) : p));
    if (n % 3 === 2 || n === l.length - 1) { afficherSession(); dessinerSemaine(); montrerPlan(manches); }
  }
}

/** Ce que fait l'enregistreur, en deux mots */
function afficherEnregistreur() {
  const z = $('#ac-enregistreur'), touche = reglages?.clips_touche?.nom || 'F8';
  const [classe, texte, aide] = etat.conflit ? ['pause', 'En pause', 'FPS Cagoule enregistre encore']
    : !reglages?.clips ? ['coupe', 'Clips coupés', 'Clique pour les activer']
    : clipsEtat?.enregistrement ? ['direct', `Enregistrement · ${touche}`, `${touche} garde les ${dureeTexte(reglages.clips_duree_s)} d'avant`]
    : clipsEtat?.probleme ? ['pause', 'Enregistrement impossible', clipsEtat.probleme]
    : ['pret', `Prêt · ${touche}`, `En jeu, ${touche} garde les ${dureeTexte(reglages.clips_duree_s)} d'avant`];
  z.className = `ac-enregistreur ${classe}`;
  z.title = aide;
  z.querySelector('span').textContent = texte;
}
$('#ac-enregistreur').addEventListener('click', () => ouvrirReglages('clips'));

function afficherRang() {
  const c = accueil.compte, zone = $('#ac-rang'), liste = saisonsDe(accueil.stats), coupe = !reglages.tracker_r6;
  // Rien à montrer : la map et ta session prennent la place
  $('.ac-hero').classList.toggle('sans-rang', coupe || !c);
  if (coupe || !c) return void (zone.innerHTML = '');
  const { x, file, chiffres: r } = choisir(liste, accueil.vue);
  if (!x) {
    zone.innerHTML = `<div class="ac-anneau vide">${logoRang(0, 0, 74)}</div><strong class="ac-rang-nom">${esc(c.pseudo)}</strong><span class="discret">${accueil.statsLe ? "Stats indisponibles pour l'instant" : 'Chargement des stats…'}</span>`;
    return;
  }
  const { part, reste } = progresRang(r.rang, r.points), parts = r.victoires + r.defaites + r.abandons;
  zone.innerHTML = `<span class="ac-saison">${esc(nomSaison(x.saison, x.nom))}</span>
    <button class="ac-anneau" id="ac-profil" title="${reste ? `Encore ${reste} points pour la division suivante` : 'Voir mon profil'}">
      <svg viewBox="-14 -14 148 148" aria-hidden="true"><circle cx="60" cy="60" r="70" class="hud-graduations"/><path d="M60 -4 A64 64 0 0 1 124 60 M60 124 A64 64 0 0 1 -4 60" class="hud-arcs"/><circle cx="60" cy="60" r="52" class="ac-fond"/><circle cx="60" cy="60" r="52" class="ac-valeur" pathLength="100" stroke-dasharray="${Math.round(part * 100)} 100"/></svg>
      ${logoPlace(r, x.saison, 78)}</button>
    <strong class="ac-rang-nom">${r.rang ? `${r.points} points` : 'Non classé'}</strong>
    <span class="discret">${esc(c.pseudo)}</span>
    ${x.solo_duo ? `<div class="choix-duree ac-files">${[['flex', 'Flex', x], ['solo_duo', 'Solo/duo', x.solo_duo]].map(([f, nom, y]) => `<button data-file="${f}"${f === file ? ' class="actif"' : ''} aria-pressed="${f === file}" title="${nomRang(y.rang, x.saison)} · ${y.points} points">${logoRang(y.rang, x.saison, 15)}${nom}</button>`).join('')}</div>` : ''}
    <div class="ac-trio"><div><b>${r.morts ? (r.kills / r.morts).toFixed(2) : '–'}</b><small>KD</small></div><div><b>${parts ? Math.round((100 * r.victoires) / parts) : '–'}<i>%</i></b><small>victoires</small></div><div><b>${parts}</b><small>parties</small></div></div>`;
}
$('#ac-rang').addEventListener('click', (e) => {
  if (e.target.closest('#ac-profil')) return allerA('r6');
  const f = e.target.closest('[data-file]');
  if (f) { accueil.vue = { file: f.dataset.file }; afficherRang(); }
});
function activerSuivi() {
  Object.assign(reglages, { tracker_r6: true, tableau_r6: true, degats_fin_manche: true });
  sauverReglages();
  afficherReglages();
  toast('Suivi Rainbow Six activé');
}

/** Stats Ubisoft du compte joué en dernier : au plus une demande toutes les 5 minutes */
async function chargerRang(demande) {
  const c = accueil.compte;
  if (!c || !reglages.tracker_r6 || (accueil.statsDe === c.profil && Date.now() - accueil.statsLe < 300000)) return;
  if (accueil.statsDe !== c.profil) accueil.stats = null;
  accueil.statsDe = c.profil;
  const r = await invoke('r6_stats', { joueurs: [[c.profil, c.pseudo]] }).catch(() => null);
  accueil.stats = r?.[c.profil.toLowerCase()] || accueil.stats;
  accueil.statsLe = Date.now();
  if (demande === accueil.demande) afficherRang();
}

/** Dernière session, ou la partie en cours */
function afficherSession(replays = accueil.replays || new Set()) {
  accueil.replays = replays;
  const zone = $('#ac-session'), jeu = accueil.jeu;
  if (jeu) {
    zone.innerHTML = `<h2><i class="ac-point"></i>En partie</h2><p class="ac-jeu"><strong>${esc(jeu.nom)}</strong><span class="discret">depuis ${duree(jeu.depuis_s)}</span></p><ul class="liste-actions">${jeu.actions.map((a) => `<li>${esc(a)}</li>`).join('')}</ul>`;
    return;
  }
  const l = derniereSession(accueil.parties);
  if (!l.length) {
    zone.innerHTML = '<h2>Dernière session</h2><p class="discret">Tes parties apparaîtront ici. Active le « Match Replay » dans les options de Rainbow Six.</p>';
    return;
  }
  const b = bilan(l);
  zone.innerHTML = `<h2>Dernière session</h2><span class="tb-etiquette">${quand(l.at(-1).date_ms)}</span>
    <div class="ac-score"><b class="gagnee">${b.gagnees}</b><i>–</i><b class="perdue">${b.perdues}</b>${b.kd != null ? `<span><b>${b.kd.toFixed(2)}</b><small>KD</small></span><span><b>${b.kills}</b><small>kills</small></span>` : ''}${pointsSession(l, accueil.ecarts || new Map()).map((x) => `<span><b class="${x.points < 0 ? 'perdue' : 'gagnee'}">${signe(x.points)}</b><small>${x.mode === 'flex' ? 'flex' : 'solo/duo'}</small></span>`).join('')}</div>
    ${l.slice(0, 5).map((p) => lignePartie(p)).join('')}${reglages.tracker_r6 ? '' : '<button class="petit ac-suivi" id="ac-suivi" title="Rangs, KD et points de tes parties">Afficher mon rang</button>'}`;
}
const heure = (ms) => new Date(ms).toLocaleTimeString('fr-CH', { hour: '2-digit', minute: '2-digit' });
const signe = (n) => `${n > 0 ? '+' : n < 0 ? '−' : ''}${Math.abs(n)}`;
function lignePartie(p) {
  const r = p.resultat, issue = r.nous > r.eux ? 'gagnee' : r.nous < r.eux ? 'perdue' : '';
  const e = accueil.ecarts?.get(p.partie);
  const op = (r.operateurs || []).find(Boolean), quoi = [r.partiel ? '' : `${r.kills} / ${r.morts} / ${r.assists}`, MODES[p.mode] || ''].filter(Boolean).join(' · ') || heure(p.date_ms);
  const contenu = `<span class="ac-vignette"${fondMap(p.map)}>${op ? icone(op) : ''}</span><span class="ac-partie"><strong>${esc(p.map || 'Rainbow Six')}${r.partiel ? '' : mvpHtml(p)}</strong><small>${quoi}</small></span>${e ? `<small class="tk-gain ${e > 0 ? 'plus' : 'moins'}" title="Points classés">${signe(e)}</small>` : ''}<b>${r.nous} – ${r.eux}</b>`;
  return r.partiel ? `<div class="tb-r6-partie ${issue}">${contenu}</div>` : `<button class="tb-r6-partie ${issue}" data-detail="${esc(p.partie)}" title="Voir le détail">${contenu}</button>`;
}
$('#ac-session').addEventListener('click', (e) => {
  if (e.target.closest('#ac-suivi')) { activerSuivi(); return chargerTableau(); }
  const b = e.target.closest('[data-detail]');
  if (!b) return;
  // Le tracker s'ouvre sur cette partie, dépliée
  Object.assign(tk, { ouverte: b.dataset.detail, onglet: 'parties' });
  allerA('r6');
});
listen('jeu', (e) => {
  accueil.jeu = e.payload || null;
  if (!accueil.jeu) verifierPleinEcran();
  if ($('#page-accueil').classList.contains('actif')) chargerTableau();
});

/* Le plan de ta dernière map, avec tes kills et tes morts */
function montrerPlan(manches) {
  const recente = [...accueil.parties].sort((a, b) => b.date_ms - a.date_ms).find((p) => planDe(p.map))?.map;
  const map = recente || manches.find((m) => planDe(m.map))?.map || 'Oregon', points = pointsDe(manches, { map }), cle = `${map} ${points.length}`;
  if (accueil.plan === cle) return;
  Object.assign(accueil, { plan: cle, map });
  creerChaleur($('#ac-scene'), { map, points, decor: true });
  $('#ac-scene-nom').innerHTML = `<strong>${esc(map)}</strong>${points.length ? `<span><i class="kill"></i>${points.filter((p) => p.kill).length}</span><span><i class="mort"></i>${points.filter((p) => !p.kill).length}</span>` : ''}`;
  $('#ac-scene-nom').title = points.length ? 'Tes kills et tes morts sur cette map : ouvrir la carte' : 'Ouvrir le tracker';
}
$('#ac-scene-nom').addEventListener('click', () => {
  if (accueil.map) chaleur.map = accueil.map;
  allerA('r6');
});

function afficherCoachAccueil(b, manches) {
  const l = conseils(b, manches, accueil.parties).slice(0, 3), zone = $('#ac-coach');
  zone.hidden = !l.length;
  zone.innerHTML = l.map((c, i) => carteConseil(c, i, true)).join('');
}
$('#ac-coach').addEventListener('click', (e) => e.target.closest('button') && allerA('r6'));

/** Semaine du lundi au dimanche : une colonne par jour, victoires en bleu et défaites en rouge */
const NOMS_JOURS = ['dim.', 'lun.', 'mar.', 'mer.', 'jeu.', 'ven.', 'sam.'];
function dessinerSemaine() {
  const s = (accueil.semaine = semaine(accueil.parties, accueil.recul)), b = bilan(s.parties);
  const court = (d) => d.toLocaleDateString('fr-CH', { day: 'numeric', month: 'short' });
  $('#tb-semaine-titre').textContent = accueil.recul === 0 ? 'Cette semaine' : accueil.recul === 1 ? 'Semaine dernière' : `Du ${court(s.debut)} au ${court(s.jours[6].date)}`;
  $('#tb-parties').textContent = b.parties;
  $('#tb-victoires').textContent = b.gagnees + b.perdues ? `${Math.round((100 * b.gagnees) / (b.gagnees + b.perdues))} %` : '–';
  $('#tb-kd').textContent = b.kd != null ? b.kd.toFixed(2) : '–';
  $('#tb-semaine-apres').disabled = accueil.recul === 0;
  $('#tb-semaine-avant').disabled = !accueil.parties.some((p) => p.date_ms < s.debut.getTime());
  $('#tb-semaine-partager').disabled = !b.parties;
  const maxi = Math.max(4, ...s.jours.map((j) => j.parties));
  $('#tb-jours').innerHTML = s.jours.map((j) => {
    const autres = j.parties - j.gagnees - j.perdues, part = (n, c) => (n ? `<i class="${c}" style="flex:${n}"></i>` : '');
    const dit = j.futur ? 'à venir' : j.parties ? `${j.gagnees} gagnée${j.gagnees > 1 ? 's' : ''}, ${j.perdues} perdue${j.perdues > 1 ? 's' : ''}${j.kd != null ? `, KD ${j.kd.toFixed(2)}` : ''}` : 'pas joué';
    return `<div class="tb-jour${j.aujourdhui ? ' aujourdhui' : ''}${j.futur ? ' futur' : ''}" title="${j.date.toLocaleDateString('fr-CH', { weekday: 'long', day: 'numeric', month: 'long' })} : ${dit}"><span class="ac-colonne" style="height:${j.parties ? (j.parties / maxi) * 100 : 0}%">${part(autres, 'nul')}${part(j.perdues, 'perdue')}${part(j.gagnees, 'gagnee')}</span><small>${j.aujourdhui ? 'auj.' : NOMS_JOURS[j.date.getDay()]}</small></div>`;
  }).join('');
  afficherObjectif();
}
/** Objectif de la semaine en cours : ton point faible, à mi-chemin de la moyenne */
function afficherObjectif() {
  const o = accueil.recul ? null : objectif(accueil.manches || [], lundi().getTime()), zone = $('#tb-objectif');
  zone.hidden = !o;
  if (!o) return;
  zone.classList.toggle('fait', o.fait);
  zone.title = `Avant cette semaine : ${o.avant} %. ${o.manches ? `${o.manches} manche${o.manches > 1 ? 's' : ''} cette semaine${o.manches < 15 ? ', il en faut 15 pour le valider' : ''}.` : 'Pas encore de manche cette semaine.'}`;
  zone.innerHTML = `<small>${o.fait ? 'Objectif atteint' : 'Objectif'}</small><span><b>${o.texte}</b><strong>${o.valeur == null ? '–' : `${o.valeur} %`}</strong></span><i><u style="width:${Math.round(100 * o.part)}%"></u></i>`;
}
$('#tb-semaine-avant').addEventListener('click', () => { accueil.recul++; dessinerSemaine(); });
$('#tb-semaine-apres').addEventListener('click', () => { accueil.recul = Math.max(0, accueil.recul - 1); dessinerSemaine(); });

// La semaine affichée, en image à partager
$('#tb-semaine-partager').addEventListener('click', async () => {
  const s = accueil.semaine, dedans = (c) => c.date * 1000 >= s.debut.getTime() && c.date * 1000 < s.fin.getTime();
  const genres = (clipsListe.length ? clipsListe : accueil.clips).filter(dedans).map(genreClip);
  const d = resumerSemaine({ jours: s.jours.map((j) => j.parties), parties: s.parties, genres });
  const jour = (t, o) => t.toLocaleDateString('fr-CH', o), image = d.operateur && icone(d.operateur).match(/src="([^"]+)"/)?.[1];
  await dessinerSemaineCarte($('#ps-toile'), d, { titre: `Du ${jour(s.debut, { day: 'numeric' })} au ${jour(s.jours[6].date, { day: 'numeric', month: 'long' })}`, pseudo: accueil.compte?.pseudo, iconeOperateur: image });
  $('#partage-semaine').hidden = false;
  $('#ps-copier').focus();
});
const imageSemaine = () => new Promise((ok, non) => $('#ps-toile').toBlob((b) => (b ? ok(b) : non(new Error('image vide'))), 'image/png'));
const fermerSemaine = () => { $('#partage-semaine').hidden = true; $('#tb-semaine-partager').focus(); };
$('#ps-fermer').addEventListener('click', fermerSemaine);
$('#partage-semaine').addEventListener('click', (e) => e.target.id === 'partage-semaine' && fermerSemaine());
document.addEventListener('keydown', (e) => e.key === 'Escape' && !$('#partage-semaine').hidden && fermerSemaine());
$('#ps-copier').addEventListener('click', async () => {
  try {
    await navigator.clipboard.write([new ClipboardItem({ 'image/png': imageSemaine() })]);
    toast('Image copiée : colle-la dans Discord avec Ctrl+V.');
  } catch {
    toast("Impossible de copier l'image : utilise « Enregistrer ».");
  }
});
$('#ps-enregistrer').addEventListener('click', async (e) => {
  const lu = new FileReader();
  lu.onload = () => appel('image_enregistrer', { nom: `Ma semaine ${accueil.semaine.debut.toLocaleDateString('fr-CH').replaceAll('.', '-')}`, donnees: lu.result.split(',')[1] }, e.target).then(() => toast('Image enregistrée dans Images\\R6 Cagoule.')).catch(() => {});
  lu.readAsDataURL(await imageSemaine());
});

function afficherClipsTableau(liste) {
  const recents = [...liste].sort((a, b) => b.date - a.date), semaineClips = recents.filter((c) => c.date >= Date.now() / 1000 - 7 * 86400);
  const multi = ['ACE', '4K', '3K'].map((g) => [g, semaineClips.filter((c) => genreClip(c) === g).length]).filter(([, n]) => n);
  $('#tb-clips-resume').textContent = semaineClips.length ? `${semaineClips.length} cette semaine${multi.length ? ' · ' + multi.map(([g, n]) => `${n} ${g}`).join(' · ') : ''}` : '';
  accueil.clipsRecents = recents.slice(0, 8);
  $('#tb-clips').innerHTML = recents.length
    ? accueil.clipsRecents.map((c, i) => `<button class="tb-clip" data-i="${i}" title="${esc(c.nom)}"${c.miniature ? ` style="background-image:url('${esc(c.miniature)}')"` : ''}>${genreClip(c) ? `<b>${genreClip(c)}</b>` : ''}<span>${esc(nomCourt(c))}</span></button>`).join('')
    : `<p class="tb-vide">${reglages?.clips ? 'Pas encore de clip : en jeu, appuie sur ' + esc(reglages.clips_touche?.nom || 'F8') + '.' : 'Active l\'enregistrement pour garder tes meilleurs moments.'}</p>`;
}
$('#tb-clips').addEventListener('click', (e) => {
  const c = accueil.clipsRecents?.[e.target.closest('.tb-clip')?.dataset.i];
  if (!c) return;
  allerA('clips');
  ouvrirEditeur(c);
});
$('#tb-clips-tout').addEventListener('click', () => allerA('clips'));

/* ---------- FPS Cagoule d'avant la séparation encore ouvert : il enregistre déjà, R6 Cagoule attend ---------- */
function afficherConflit() {
  $('#alertes').innerHTML = etat.conflit
    ? `<div class="carte banniere"><p><strong>R6 Cagoule est en pause.</strong> FPS Cagoule ${esc(etat.conflit.version || '')} enregistre encore tes parties : mets-le à jour, ou ferme-le.</p></div>`
    : rappelCle(accueil.cle) ? `<div class="carte banniere"><p>${rappelCle(accueil.cle)}</p></div>`
      : accueil.pleinEcran ? `<div class="carte banniere" title="« Désactiver les optimisations plein écran » est activé (dans FPS Cagoule ou dans Windows) : une fenêtre par-dessus un jeu y coupe l'image. Le corriger ne change rien dans R6, qui reste en plein écran."><p><strong>L'image de R6 se coupe avec le tableau ?</strong> Un réglage de Windows peut en être la cause.</p><div class="boutons"><button class="petit principal" id="btn-plein-ecran">Corriger</button><button class="petit" id="btn-plein-ecran-garder">Garder</button></div></div>` : '';
  if (reglages) afficherEnregistreur();
}
listen('conflit', (e) => {
  etat.conflit = e.payload || null;
  afficherConflit();
});

// Optimisations du plein écran de Windows coupées : aucune fenêtre ne passe devant R6 sans couper l'image
async function verifierPleinEcran() {
  const suivi = reglages?.tableau_r6 || reglages?.degats_fin_manche;
  accueil.pleinEcran = !!suivi && !lireLocal('pleinEcranGarde') && await invoke('plein_ecran_coupe').catch(() => false);
  afficherConflit();
}
$('#alertes').addEventListener('click', async (e) => {
  if (e.target.id === 'btn-plein-ecran-garder') memoriserLocal('pleinEcranGarde', true);
  else if (e.target.id !== 'btn-plein-ecran') return;
  else {
    try {
      await invoke('plein_ecran_corriger');
      toast(accueil.jeu ? 'Corrigé. Relance R6 pour que ça compte.' : 'Corrigé. R6 reste en plein écran.', 5000);
    } catch (err) {
      return toast(String(err), 8000);
    }
  }
  accueil.pleinEcran = false;
  afficherConflit();
});

// La clé du service de stats se renouvelle à la main : rappel, chez son propriétaire seulement
async function verifierCle() {
  accueil.cle = await invoke('r6_cle').catch(() => null);
  if (rappelCle(accueil.cle)) afficherConflit();
}

/** Premier lancement après FPS Cagoule : ce qui a été copié */
function montrerReprise() {
  return confirmer('Tout est là', `<p>Tes clips, tes parties, tes saisons et tes réglages viennent d'être copiés depuis FPS Cagoule. Rien n'y a été effacé.</p>${reglages.clips ? '<p>R6 Cagoule se lance maintenant avec Windows, pour enregistrer tes parties. Tu peux changer ça dans les réglages.</p>' : ''}`, 'C\'est parti', { non: 'Voir les réglages' })
    .then((ok) => ok || ouvrirReglages('general'));
}

/* ---------- Trophées ---------- */
const trophees = { scene: null, etat: [], choisi: null };


async function lireTrophees() {
  const clips = clipsListe.length ? clipsListe : accueil.clips.length ? accueil.clips : await invoke('clips_liste').catch(() => []);
  const parties = accueil.parties.length ? accueil.parties : await invoke('r6_session', { depuisMs: 0 }).catch(() => []);
  let r6 = null;
  if (reglages?.tracker_r6) {
    const comptes = await invoke('r6_comptes').catch(() => []);
    const lire = (cmd, rien) => Promise.all(comptes.map((c) => invoke(cmd, { profil: c.profil }).catch(() => rien)));
    const [bilans, manches] = await Promise.all([lire('r6_bilan', null), lire('r6_lieux', [])]);
    r6 = resumerR6(bilans, manches.flat()) || { gagnees: 0, kills: 0, maps: 0, operateurs: 0 };
  }
  const etat = calculer({ parties, clips, r6 });
  let vus = null;
  try { vus = JSON.parse(localStorage.getItem('trophees')); } catch {}
  const r = comparer(etat, vus);
  try { localStorage.setItem('trophees', JSON.stringify(r.vus)); } catch {}
  return { etat, nouveaux: r.nouveaux };
}
/** Au tableau de bord : un mot quand un niveau vient d'être gagné */
async function annoncerTrophees() {
  const { nouveaux } = await lireTrophees();
  if (!nouveaux.length) return;
  const t = nouveaux.sort((a, b) => b.niveau - a.niveau)[0];
  trophees.choisi = t.id;
  document.querySelector('nav [data-page="trophees"]').classList.add('tr-nouveau');
  toast(nouveaux.length > 1 ? `${nouveaux.length} nouveaux trophées, dont ${t.titre} (${NIVEAUX[t.niveau - 1]})` : `Nouveau trophée : ${t.titre} (${NIVEAUX[t.niveau - 1]})`, 7000);
}
function fermerTrophees() {
  trophees.ouvert = false;
  trophees.scene?.detruire();
  trophees.scene = null;
}
const nombreTr = (n) => n.toLocaleString('fr-CH');
function choisirTrophee(id) {
  const t = trophees.etat.find((x) => x.id === id) || trophees.etat[0];
  trophees.choisi = t.id;
  trophees.scene?.montrer(t);
  document.querySelectorAll('#tr-grille .tr-tuile').forEach((b) => b.setAttribute('aria-pressed', b.dataset.id === t.id));
  $('#tr-fiche').innerHTML = `<div class="p3-entre"><small class="tr-niveau n${t.niveau}">${t.niveau ? NIVEAUX[t.niveau - 1] : 'Pas encore gagné'}</small><h2>${esc(t.titre)}</h2><p class="discret">${esc(t.texte)}</p>
    ${t.ferme ? '<p>Active le suivi Rainbow Six dans les réglages pour le débloquer.</p>' : `<p class="tr-valeur"><strong>${nombreTr(t.valeur)}</strong> ${esc(t.valeur < 2 ? t.unite.replace(/s$/, '') : t.unite)}</p>
    <div class="tr-paliers">${t.paliers.map((p, i) => `<div class="n${i + 1}${t.niveau > i ? ' gagne' : ''}" title="${NIVEAUX[i]} : ${nombreTr(p)} ${esc(t.unite)}"><i style="--p:${t.niveau > i ? 100 : t.niveau === i ? Math.round(t.progres * 100) : 0}%"></i><span>${nombreTr(p)}</span></div>`).join('')}</div>
    <p class="discret">${t.prochain == null ? 'Niveau maximum atteint.' : `Encore ${nombreTr(Math.max(0, t.prochain - t.valeur))} pour le niveau ${NIVEAUX[t.niveau]}.`}</p>`}</div>`;
}
async function chargerTrophees() {
  trophees.ouvert = true;
  document.querySelector('nav [data-page="trophees"]').classList.remove('tr-nouveau');
  const { etat } = await lireTrophees();
  if (!trophees.ouvert) return;
  // Les plus beaux d'abord, puis ceux qui sont les plus proches
  trophees.etat = etat.sort((a, b) => b.niveau - a.niveau || a.ferme - b.ferme || b.progres - a.progres);
  $('#tr-total').textContent = `${etat.reduce((n, t) => n + t.niveau, 0)} sur ${etat.length * NIVEAUX.length}`;
  $('#tr-grille').innerHTML = etat.map((t) => `<button class="tr-tuile n${t.niveau}" data-id="${t.id}" aria-pressed="false"><img alt="" width="92" height="92" hidden><strong>${esc(t.titre)}</strong><small>${t.ferme ? 'Suivi R6 coupé' : t.prochain == null ? 'Niveau maximum' : `${nombreTr(t.valeur)} / ${nombreTr(t.prochain)}`}</small><i style="--p:${Math.round(t.progres * 100)}%"></i></button>`).join('');
  if (!trophees.scene) {
    try {
      const scene = await creerTrophees3d($('#tr-scene'), etat);
      if (!trophees.ouvert) return scene.detruire();
      trophees.scene?.detruire();
      trophees.scene = scene;
    } catch { $('#tr-scene').hidden = true; }
  }
  const images = trophees.scene?.vignettes(etat);
  if (images) document.querySelectorAll('#tr-grille .tr-tuile').forEach((b) => { const i = b.querySelector('img'); i.src = images.get(b.dataset.id); i.hidden = false; });
  choisirTrophee(trophees.choisi);
}
$('#tr-grille').addEventListener('click', (e) => { const b = e.target.closest('.tr-tuile'); if (b) choisirTrophee(b.dataset.id); });


/* ---------- Clips ---------- */

let clipsEtat = null;
let clipsListe = [];
let clipsInstallation = false;

/** Miniatures : chemins de fichiers, lus comme des images (bien plus léger que de les envoyer en texte) */
const avecImages = (liste) =>
  liste.map((c) => (c.miniature && !c.miniature.startsWith('data:') ? { ...c, miniature: window.__TAURI__.core.convertFileSrc(c.miniature) } : c));

/** Galerie gardée d'une ouverture de l'app à l'autre : montrée tout de suite, pendant que le dossier (peut-être sur le serveur) est relu */
const CLIPS_GARDES = 600;
let clipsLus = false;
function garderClips() {
  try { localStorage.setItem('clipsConnus', JSON.stringify(clipsListe.slice(0, CLIPS_GARDES))); } catch {}
}

async function chargerClips() {
  if (!clipsLus && !clipsListe.length) {
    try { clipsListe = JSON.parse(localStorage.getItem('clipsConnus')) || []; } catch {}
    clipsListe.forEach((c) => courts.set(c.chemin, c.court || null));
  }
  if (clipsListe.length) afficherClips();
  // L'état essaie d'écrire dans le dossier : la galerie ne l'attend pas
  const etat = invoke('clips_etat').catch(() => null).then((e) => { clipsEtat = e; afficherReglagesClips(); });
  const lus = await invoke('clips_liste').then(avecImages).catch(() => null);
  if (lus) {
    lus.forEach((c) => (c.court = courts.get(c.chemin) || null));
    // Rien de neuf : la galerie déjà à l'écran reste telle quelle
    if (!clipsLus || JSON.stringify(lus) !== JSON.stringify(clipsListe)) clipsListe = lus;
    clipsLus = true;
  }
  // Images des jeux pour les dossiers de la galerie
  if (!vignettes.size) await lireVignettes();
  afficherGalerie();
  garderClips();
  resumesClips(clipsListe);
  await etat;
}

/** Armes, têtes, distance et score de chaque clip : lus à part, la galerie s'affiche sans les attendre */
const courts = new Map();
async function resumesClips(liste) {
  const poser = () => { liste.forEach((c) => (c.court = courts.get(c.chemin) || null)); afficherGalerie(); };
  // Par petits paquets : la première fois, chaque manche rangée est relue
  for (let i = 0; i < liste.length; i += 40) {
    const lot = liste.slice(i, i + 40), r = await invoke('clips_resumes', { chemins: lot.map((c) => c.chemin) }).catch(() => []);
    lot.forEach((c, k) => courts.set(c.chemin, r[k] || null));
    if (clipsListe !== liste) return;
    // Les plus récents d'abord : ils sont à l'écran
    if (!i) poser();
  }
  poser();
  garderClips();
}

// Clips restés sur le PC (serveur injoignable au moment du clip) : bouton pour les envoyer
async function afficherClipsLocaux() {
  const [n, octets] = await invoke('clips_locaux').catch(() => [0, 0]);
  $('#clips-locaux').hidden = !n;
  if (n) $('#clips-locaux-texte').textContent = `${n} clip${n > 1 ? 's' : ''} resté${n > 1 ? 's' : ''} sur ce PC (${taillePetite(octets)})`;
}

$('#btn-clips-envoyer').addEventListener('click', async (e) => {
  e.target.classList.add('chargement');
  e.target.disabled = true;
  try {
    const n = await invoke('clips_envoyer_locaux');
    toast(n ? `${n} clip${n > 1 ? 's' : ''} envoyé${n > 1 ? 's' : ''} sur le serveur` : 'Aucun clip envoyé');
  } catch (err) {
    toast(String(err), 7000);
  } finally {
    e.target.classList.remove('chargement');
    e.target.disabled = false;
    chargerClips();
  }
});

const taillePetite = (o) => (o >= Go ? `${(o / Go).toFixed(1).replace('.', ',')} Go` : `${Math.max(1, Math.round(o / 1024 ** 2))} Mo`);

function afficherClips() {
  afficherReglagesClips();
  afficherGalerie();
}

function afficherReglagesClips() {
  $('#btn-bestof').hidden = !clipsEtat?.installe || !clipsListe.some((c) => c.jeu !== 'Best of' && c.marqueurs?.some((m) => m.genre === 'kill'));
  if (!reglages) return;
  afficherClipsLocaux();
  const touche = reglages.clips_touche?.nom || 'F8';
  $('#clips-actif').checked = reglages.clips;
  $('#clips-touche').textContent = touche;
  document.querySelectorAll('#clips-duree button').forEach((b) => b.classList.toggle('actif', Number(b.dataset.duree) === reglages.clips_duree_s));
  const texte = $('#clips-etat-texte');
  texte.classList.toggle('enregistre', !!(reglages.clips && clipsEtat?.enregistrement));
  texte.textContent = !reglages.clips
    ? 'Coupé'
    : clipsInstallation
      ? 'Installation…'
      : clipsEtat?.enregistrement
        ? `Enregistrement en cours${clipsEtat.encodeur ? ` (${clipsEtat.encodeur})` : ''} · ${touche} pour garder le moment${clipsEtat.alerte_replays ? ` · ⚠ Clips auto : ${clipsEtat.alerte_replays}` : ''}`
        : clipsEtat?.probleme
          ? `Enregistrement impossible : ${clipsEtat.probleme}`
          : `Prêt : appuie sur ${touche} en jeu`;
  document.querySelectorAll('.clips-grise').forEach((o) => o.classList.toggle('inactif', !reglages.clips));
  document.querySelectorAll('#clips-qualite button').forEach((b) => b.classList.toggle('actif', b.dataset.qualite === (reglages.clips_qualite || 'haute')));
  // Poids d'une minute de clip : débit (Mbit/s) × 60 s ÷ 8, plus le son
  const debit = { standard: 12, haute: 20, ultra: 40 }[reglages.clips_qualite] || 20;
  $('#clips-poids').textContent = `≈ ${Math.round((debit * 60) / 8 + 1)} Mo par minute`;
  document.querySelectorAll('#clips-kills button').forEach((b) => b.classList.toggle('actif', (reglages.clips_auto_kills || []).includes(Number(b.dataset.kills))));
  afficherRounds(debit);
  const sons = (reglages.clips_sons || ['pc']).filter((s) => s !== 'discord');
  document.querySelectorAll('#clips-sons button').forEach((b) => b.classList.toggle('actif', sons.includes(b.dataset.son)));
  $('#clips-sons-aide').textContent = sons.length > 1 ? 'Jeu et micro sur deux pistes : volumes réglables dans l\'éditeur' : sons.length ? 'Discord est compris dans le son du jeu' : 'Clips sans son';
  const webhook = discordRegle();
  document.querySelectorAll('#discord-kills button').forEach((b) => b.classList.toggle('actif', webhook && (reglages.discord_auto_kills || []).includes(Number(b.dataset.kills))));
  $('#discord-auto').classList.toggle('sans-webhook', !webhook);
  $('#discord-auto').title = webhook ? '' : 'Règle d\'abord le partage avec un webhook Discord';
  afficherPartage();
  if (clipsEtat) {
    $('#clips-dossier-chemin').textContent = clipsEtat.dossier;
    $('#clips-dossier-chemin').title = clipsEtat.dossier;
    $('#clips-dossier-chemin').classList.toggle('injoignable', !clipsEtat.accessible);
    $('#btn-clips-defaut').hidden = !clipsEtat.personnalise;
    $('#clips-copies').hidden = !clipsEtat.distant;
    document.querySelectorAll('#clips-copies-go button').forEach((b) => b.classList.toggle('actif', Number(b.dataset.go) === reglages.clips_copies_go));
    $('#clips-copies-place').textContent = clipsEtat.copies ? `${(clipsEtat.copies / Go).toFixed(1).replace('.', ',')} Go utilisés` : '';
    if (!clipsEtat.accessible) $('#clips-dossier-chemin').title = 'Injoignable pour l\'instant : les clips iront dans Vidéos';
  }
}

/** Tuiles posées par paquets, la suite en descendant : une grosse galerie ne bloque plus l'app */
const PAQUET_CLIPS = 36;
const galerie = { cle: '', filtres: '', reste: [], posees: 0, guetteur: null };
function poserTuiles(n) {
  const bloc = document.createDocumentFragment();
  for (const x of galerie.reste.splice(0, n)) {
    if (x.jour) {
      const titre = document.createElement('h2');
      titre.className = 'clips-jour';
      titre.innerHTML = `${esc(x.jour.nom)}<small>${x.jour.resume}</small>`;
      bloc.append(titre);
    } else bloc.append(tuileClip(x, galerie.posees));
    galerie.posees++;
  }
  const grille = $('#clips-grille'), fin = grille.querySelector('.clips-fin');
  if (fin) fin.before(bloc); else grille.append(bloc);
  if (!galerie.reste.length) return fin?.remove();
  if (fin) return;
  const marque = document.createElement('div');
  marque.className = 'clips-fin';
  grille.append(marque);
  galerie.guetteur?.disconnect();
  galerie.guetteur = new IntersectionObserver(([e]) => {
    if (!e.isIntersecting) return;
    poserTuiles(PAQUET_CLIPS);
    // Toujours à l'écran après un paquet (grande fenêtre) : on redemande
    galerie.guetteur.unobserve(marque);
    if (marque.isConnected) galerie.guetteur.observe(marque);
  }, { root: $('main'), rootMargin: '900px 0px' });
  galerie.guetteur.observe(marque);
}

function afficherGalerie() {
  if (!reglages) return;
  const touche = reglages.clips_touche?.nom || 'F8', grille = $('#clips-grille'), filtresVus = JSON.stringify(vueClips);
  const cle = JSON.stringify([filtresVus, clipsListe, reglages.clips, touche, reglages.clips_duree_s, new Date().toDateString()]);
  if (cle === galerie.cle && grille.firstChild) return;
  // Même vue, contenu mis à jour : autant de tuiles qu'avant, pour ne pas perdre sa place, et sans les animer de nouveau
  const deja = galerie.filtres === filtresVus ? galerie.posees : 0;
  grille.classList.toggle('deja', !!galerie.cle);
  Object.assign(galerie, { cle, filtres: filtresVus, reste: [], posees: 0 });
  galerie.guetteur?.disconnect();
  grille.innerHTML = '';
  if (!clipsListe.length) {
    $('#clips-outils').hidden = true;
    grille.innerHTML = `<div class="clips-vide"><svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="6" width="13" height="12" rx="2"/><path d="M16 10.5l5-3v9l-5-3z"/></svg><span>${reglages.clips ? `En jeu, appuie sur <kbd>${esc(touche)}</kbd> pour garder les ${dureeTexte(reglages.clips_duree_s)} d'avant.` : 'Active l\'enregistrement pour garder tes meilleurs moments.'}</span>${reglages.clips ? '' : '<button class="principal" data-vers-reglages="clips">Activer les clips</button>'}</div>`;
    return;
  }
  $('#clips-outils').hidden = false;
  const recherche = vueClips.recherche.trim().toLowerCase();
  const filtres = (c) => {
    const d = detailsClip(c);
    return (
      (!vueClips.favoris || c.favori) &&
      (!vueClips.filtre || (vueClips.filtre === 'clutch' ? !!c.court?.clutch : vueClips.filtre === 'ouverture' ? !!c.court?.ouverture : genreClip(c) === vueClips.filtre)) &&
      (!vueClips.arme || !!c.court?.armes.includes(vueClips.arme)) &&
      (!vueClips.carte || d.carte === vueClips.carte) &&
      (!vueClips.operateur || d.operateur === vueClips.operateur) &&
      (!recherche || texteClip(c).includes(recherche))
    );
  };
  for (const f of ['clutch', 'ouverture']) $(`#clips-filtres [data-filtre="${f}"]`).hidden = vueClips.filtre !== f && !clipsListe.some((c) => c.court?.[f]);
  document.querySelectorAll('#clips-filtres button').forEach((b) => b.classList.toggle('actif', b.dataset.filtre === vueClips.filtre));
  $('#clips-favoris').classList.toggle('actif', vueClips.favoris);
  $('#clips-favoris').setAttribute('aria-pressed', String(vueClips.favoris));
  // Un onglet par jeu, seulement s'il y en a plusieurs
  const jeux = parFrequence(clipsListe.map((c) => c.jeu));
  if (jeux.length < 2 || !jeux.some(([j]) => j === vueClips.jeu)) vueClips.jeu = null;
  remplirMenus(clipsListe.filter((c) => !vueClips.jeu || c.jeu === vueClips.jeu));
  const visibles = trierClips(clipsListe.filter((c) => (!vueClips.jeu || c.jeu === vueClips.jeu) && filtres(c)), vueClips.tri);
  $('#clips-tri').classList.toggle('actif', !!vueClips.tri);
  const onglet = (jeu, nom, n) => `<button class="${vueClips.jeu === jeu ? 'actif' : ''}" data-jeu="${esc(jeu || '')}" role="tab" aria-selected="${vueClips.jeu === jeu}">${esc(nom)} <small>${n}</small></button>`;
  $('#clips-fil').innerHTML = jeux.length > 1
    ? `<div class="onglets-r6" role="tablist">${onglet(null, 'Tous', clipsListe.length)}${jeux.map(([j, n]) => onglet(j, j, n)).join('')}</div>`
    : `<strong>${visibles.length} clip${visibles.length > 1 ? 's' : ''}</strong>`;
  if (!visibles.length) {
    grille.innerHTML = `<div class="clips-vide"><span>${vueClips.favoris && !clipsListe.some((c) => c.favori) ? 'Pas encore de favori : clique sur le cœur d\'un clip.' : 'Aucun clip ne correspond.'}</span></div>`;
    return;
  }
  // Rangés par jour, le plus récent en premier
  galerie.unJeu = jeux.length < 2;
  galerie.reste = vueClips.tri ? visibles : parJour(visibles).flatMap((j) => [{ jour: j }, ...j.clips]);
  poserTuiles(Math.max(PAQUET_CLIPS, deja));
}

const COEUR = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 20.5s-7.5-4.6-9.2-9.4C1.6 7.6 3.9 4.5 7.2 4.5c2 0 3.7 1.1 4.8 2.8 1.1-1.7 2.8-2.8 4.8-2.8 3.3 0 5.6 3.1 4.4 6.6-1.7 4.8-9.2 9.4-9.2 9.4z"/></svg>';

function tuileClip(c, i) {
  const tuile = document.createElement('div');
  tuile.className = 'clip';
  tuile.style.animationDelay = `${Math.min(i, 12) * 40}ms`;
  // Clip auto de R6 : multi-kill en badge, opérateur et map en titre, compte en dessous
  const genre = c.nom.match(/^(2K|3K|4K|ACE|Flick \d+°|Tir parfait) · /)?.[1], de = genre ? detailsClip(c) : {}, titre = [de.operateur, de.carte].filter(Boolean).join(' · ');
  const court = c.court, details = titre ? detailsCourts(court) : '';
  const visuel = document.createElement('button');
  visuel.className = 'clip-visuel';
  visuel.title = 'Regarder et monter';
  if (c.miniature) visuel.style.backgroundImage = `url("${c.miniature}")`;
  const compte = (g) => c.marqueurs.filter((m) => m.genre === g).length;
  const resume = [['kill', compte('kill')], ['ko', compte('ko')], ['mort', compte('mort')]].filter(([, n]) => n);
  visuel.innerHTML = `<span class="clip-badges">${titre ? `<span class="clip-genre${genre === 'ACE' ? ' ace' : ''}">${esc(genre)}</span>` : ''}${court?.clutch ? `<span class="clip-genre ace" title="Dernier en vie contre ${court.clutch}, manche gagnée">Clutch 1v${court.clutch}</span>` : ''}${court?.gagnee != null && court.nous != null && court.eux != null ? `<span class="clip-genre ${court.gagnee ? 'gagnee' : 'perdue'}" title="Manche ${court.gagnee ? 'gagnée' : 'perdue'}">${court.nous} – ${court.eux}</span>` : ''}</span><span class="clip-lecture">${JOUER}</span>${
    resume.length
      ? `<span class="clip-reperes">${resume.map(([g, n]) => `<span class="pastille-repere ${g}" title="${n} ${NOMS_REPERES[g]}${n > 1 && g !== 'ko' ? 's' : ''}">${n}</span>`).join('')}</span>`
      : ''
  }`;
  visuel.addEventListener('click', () => ouvrirEditeur(c));
  const coeur = document.createElement('button');
  const majCoeur = () => {
    coeur.className = `clip-coeur${c.favori ? ' actif' : ''}`;
    coeur.title = c.favori ? 'Retirer des favoris' : 'Ajouter aux favoris';
    coeur.setAttribute('aria-pressed', String(c.favori));
  };
  coeur.innerHTML = COEUR;
  coeur.setAttribute('aria-label', `Favori : ${c.nom}`);
  majCoeur();
  coeur.addEventListener('click', async () => {
    c.favori = !c.favori;
    majCoeur();
    if (c.favori) coeur.classList.add('bat');
    try {
      await invoke('clips_favori', { chemin: c.chemin, favori: c.favori });
    } catch (err) {
      c.favori = !c.favori;
      majCoeur();
      toast(String(err), 6000);
    }
    if (vueClips.favoris && !c.favori) afficherGalerie();
  });
  tuile.append(coeur);
  const pied = document.createElement('div');
  pied.className = 'clip-pied';
  const textes = document.createElement('div');
  const nom = document.createElement('strong');
  nom.textContent = titre || c.nom;
  nom.title = c.nom;
  const infos = document.createElement('small');
  const d = new Date(c.date * 1000);
  // Le jour est au-dessus ; le jeu ne compte que s'il y en a plusieurs à l'écran
  const heure = vueClips.tri ? d.toLocaleDateString('fr-CH', { day: 'numeric', month: 'short' }) : d.toLocaleTimeString('fr-CH', { hour: '2-digit', minute: '2-digit' });
  if (details) infos.title = `${c.nom.split(' · ').at(-1)} · ${heure} · ${taillePetite(c.octets)}${court.loin ? ` · kill le plus loin à ${court.loin} m` : ''}`;
  infos.textContent = details ? `${details} · ${heure}` : `${titre ? `${c.nom.split(' · ').at(-1)} · ` : vueClips.jeu || galerie.unJeu ? '' : `${c.jeu} · `}${heure} · ${taillePetite(c.octets)}`;
  textes.append(nom, infos);
  if (de.operateur) pied.insertAdjacentHTML('beforeend', icone(de.operateur));
  const suppr = document.createElement('button');
  suppr.className = 'petit discret-btn clip-suppr';
  suppr.title = 'Supprimer';
  suppr.setAttribute('aria-label', `Supprimer ${c.nom}`);
  suppr.textContent = '✕';
  suppr.addEventListener('click', async () => {
    if (!(await confirmer('Supprimer ce clip', `<p>${esc(c.nom)}</p>`, 'Supprimer'))) return;
    await appel('clips_supprimer', { chemin: c.chemin }).catch(() => {});
    chargerClips();
  });
  const partager = document.createElement('button');
  partager.className = `petit discret-btn clip-partager${c.lien ? ' actif' : ''}`;
  partager.title = c.lien ? 'Partagé : copier le lien' : 'Partager (copie un lien)';
  partager.setAttribute('aria-label', partager.title);
  partager.innerHTML = ICONE_LIEN;
  partager.addEventListener('click', async () => {
    await partagerClip(c, partager);
    partager.classList.toggle('actif', !!c.lien);
  });
  const actions = document.createElement('div');
  actions.className = 'clip-actions';
  actions.append(partager, suppr);
  pied.append(textes, actions);
  tuile.append(visuel, pied);
  return tuile;
}

/* ---------- Partage des clips par un lien (dossier publié par ton site, ex. clips.exemple.ch) ---------- */
const ICONE_LIEN = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M10 14a4.5 4.5 0 0 0 6.4 0l3-3a4.5 4.5 0 0 0-6.4-6.4l-1 1"/><path d="M14 10a4.5 4.5 0 0 0-6.4 0l-3 3a4.5 4.5 0 0 0 6.4 6.4l1-1"/></svg>';
const partageRegle = () => !!(reglages?.partage_dossier && reglages?.partage_url);

async function copierLien(lien) {
  try {
    await navigator.clipboard.writeText(lien);
    toast(`Lien copié : ${lien}`, 5000);
  } catch {
    toast(lien, 9000);
  }
}

async function partagerClip(c, bouton) {
  if (!partageRegle()) {
    editerPartage(true);
    $('#partage-dossier').scrollIntoView({ behavior: 'smooth', block: 'center' });
    return toast('Règle d\'abord où partager tes clips.');
  }
  if (c.lien) return copierLien(c.lien);
  dernierPourcent = -1;
  toast('Préparation du clip…', 20000);
  try {
    const r = await appel('clips_partager', { chemin: c.chemin, titre: c.nom }, bouton);
    c.lien = r.lien;
    try { await navigator.clipboard.writeText(r.lien); } catch {}
    if (!r.discord) toast(`Lien copié : ${r.lien}`, 5000);
    else if ('Ok' in r.discord) toast('Posté sur Discord, lien copié.', 5000);
    else toast(`Lien copié, mais Discord a refusé : ${r.discord.Err}`, 8000);
  } catch {}
}

// Avancement de la préparation du clip (conversion pour le web puis copie sur le serveur)
let dernierPourcent = -1;
listen('partage_progression', (e) => {
  const p = Math.round(e.payload.fraction * 100);
  if (p === dernierPourcent) return;
  dernierPourcent = p;
  toast(p === 50 ? 'Copie du clip sur le serveur…' : p < 92 ? `Préparation du clip… ${p} %` : 'Envoi sur le serveur…', 20000);
});

function afficherPartage() {
  $('#partage-resume').textContent = partageRegle() ? `${reglages.partage_url}${reglages.partage_discord ? ' · posté sur Discord' : ''}` : 'Pas encore réglé';
}
function editerPartage(ouvrir) {
  $('#partage-edition').hidden = !ouvrir;
  $('.clips-partage').hidden = ouvrir;
  if (ouvrir) {
    $('#partage-dossier').value = reglages.partage_dossier || '';
    $('#partage-url').value = reglages.partage_url || '';
    $('#partage-discord').value = reglages.partage_discord || '';
    $('#partage-dossier').focus();
  }
}
$('#btn-partage-regler').addEventListener('click', () => editerPartage(true));
$('#btn-partage-annuler').addEventListener('click', () => editerPartage(false));
$('#btn-partage-valider').addEventListener('click', async (e) => {
  const dossier = $('#partage-dossier').value.trim().replace(/^"|"$/g, '') || null;
  const url = $('#partage-url').value.trim().replace(/\/+$/, '') || null;
  const discord = $('#partage-discord').value.trim() || null;
  try {
    const r = await appel('partage_regler', { dossier, url, discord }, e.currentTarget);
    reglages.partage_dossier = r[0];
    reglages.partage_url = r[1];
    reglages.partage_discord = r[2];
    editerPartage(false);
    afficherPartage();
    toast(partageRegle() ? 'Partage prêt : clique sur 🔗 sur un clip.' : 'Partage coupé.');
    chargerClips();
  } catch {}
});

const vueClips = { jeu: null, filtre: '', recherche: '', carte: '', operateur: '', arme: '', favoris: false, tri: '' };

/** Cartes de R6 (le reste d'un nom de clip auto est l'opérateur) */
const CARTES_R6 = new Set(['Bank', 'Bartlett', 'Border', 'Calypso Casino', 'Chalet', 'Clubhouse', 'Coastline', 'Consulate', 'Emerald Plains', 'Favela', 'Fortress', 'Hereford', 'House', 'Kafe', 'Kanal', 'Lair', 'Nighthaven Labs', 'Oregon', 'Outback', 'Presidential Plane', 'Skyscraper', 'Stadium', 'Stadium Bravo', 'Theme Park', 'Tower', 'Villa', 'Yacht', 'Litoral']);

/** Carte et opérateur d'après le nom d'un clip auto (« 3K · Rauora · Outback · Pseudo », opérateur ou carte parfois absents) */
function detailsClip(c) {
  const t = c.nom.split(' · ').map((x) => x.trim());
  if (t.length < 3 || !/^(2K|3K|4K|ACE|Flick \d+°|Tir parfait)$/.test(t[0])) return { carte: '', operateur: '' };
  const milieu = t.slice(1, -1);
  const carte = milieu.find((x) => CARTES_R6.has(x)) || (milieu.length === 2 ? milieu[1] : '');
  const operateur = milieu.find((x) => x !== carte) || '';
  return { carte, operateur };
}

/** « Doc · Oregon » pour un clip auto, sinon son nom */
const nomCourt = (c) => { const d = detailsClip(c); return [d.operateur, d.carte].filter(Boolean).join(' · ') || c.nom; };

/** Menus Carte / Opérateur : remplis avec ce qu'il y a dans les clips (du jeu ouvert), les plus fréquents d'abord */
function remplirMenus(clips) {
  for (const [cle, id, tous] of [['carte', '#clips-carte', 'Toutes les cartes'], ['operateur', '#clips-operateur', 'Tous les opérateurs'], ['arme', '#clips-arme', 'Toutes les armes']]) {
    const comptes = new Map();
    for (const c of clips) {
      for (const v of cle === 'arme' ? c.court?.armes || [] : [detailsClip(c)[cle]]) if (v) comptes.set(v, (comptes.get(v) || 0) + 1);
    }
    if (vueClips[cle] && !comptes.has(vueClips[cle])) comptes.set(vueClips[cle], 0);
    const menu = $(id);
    menu.innerHTML = `<option value="">${tous}</option>` + [...comptes].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([v, n]) => `<option value="${esc(v)}">${esc(v)} (${n})</option>`).join('');
    menu.value = vueClips[cle];
    menu.hidden = comptes.size === 0;
    menu.classList.toggle('actif', !!vueClips[cle]);
  }
}
for (const [cle, id] of [['carte', '#clips-carte'], ['operateur', '#clips-operateur'], ['arme', '#clips-arme']]) {
  $(id).addEventListener('change', (e) => {
    vueClips[cle] = e.target.value;
    afficherGalerie();
  });
}

$('#clips-recherche').addEventListener('input', (e) => {
  vueClips.recherche = e.target.value;
  afficherGalerie();
});
$('#clips-favoris').addEventListener('click', () => {
  vueClips.favoris = !vueClips.favoris;
  afficherGalerie();
});
$('#clips-tri').addEventListener('change', (e) => { vueClips.tri = e.target.value; afficherGalerie(); });
$('#clips-filtres').addEventListener('click', (e) => {
  const b = e.target.closest('[data-filtre]');
  if (!b) return;
  vueClips.filtre = vueClips.filtre === b.dataset.filtre ? '' : b.dataset.filtre;
  afficherGalerie();
});
$('#clips-fil').addEventListener('click', (e) => {
  const b = e.target.closest('[data-jeu]');
  if (!b) return;
  vueClips.jeu = b.dataset.jeu || null;
  afficherGalerie();
});

const dureeTexte = (s) => (s >= 60 ? `${s / 60} min` : `${s} s`);

async function reglerClips(changements) {
  const voulu = { actif: reglages.clips, dureeS: reglages.clips_duree_s, touche: reglages.clips_touche, ...changements };
  try {
    await appel('clips_regler', voulu);
    Object.assign(reglages, { clips: voulu.actif, clips_duree_s: voulu.dureeS, clips_touche: voulu.touche });
    return true;
  } catch {
    return false;
  } finally {
    afficherClips();
  }
}

$('#clips-actif').addEventListener('change', async (e) => {
  const actif = e.target.checked;
  if (actif && !clipsEtat?.installe) {
    clipsInstallation = true;
    $('#clips-installation').hidden = false;
    afficherClips();
    try {
      await invoke('clips_installer');
      clipsEtat = await invoke('clips_etat');
    } catch (err) {
      toast(String(err), 8000);
      e.target.checked = false;
      return;
    } finally {
      clipsInstallation = false;
      $('#clips-installation').hidden = true;
    }
  }
  if (await reglerClips({ actif })) toast(actif ? `Clips activés : en jeu, ${reglages.clips_touche.nom} garde les ${dureeTexte(reglages.clips_duree_s)} d'avant.` : 'Clips coupés.', 5000);
});

listen('clips_installation', (e) => {
  const { recu, total } = e.payload;
  $('#clips-barre').style.width = `${Math.round((recu / total) * 100)}%`;
  $('#clips-installation-texte').textContent = `Téléchargement de l'enregistreur… ${Math.round(recu / 1024 ** 2)} / ${Math.round(total / 1024 ** 2)} Mo`;
});

$('#clips-duree').addEventListener('click', (e) => {
  const b = e.target.closest('[data-duree]');
  if (b) reglerClips({ dureeS: Number(b.dataset.duree) });
});

/** Touches utilisables seules (comme côté moteur) : F1–F24, Pause, Arrêt défil, Inser, Début, Fin, Page, pavé numérique */
const toucheSeulePermise = (vk) => (vk >= 0x70 && vk <= 0x87) || [0x13, 0x91, 0x2d, 0x24, 0x23, 0x21, 0x22].includes(vk) || (vk >= 0x60 && vk <= 0x6f);

/** Un bouton qui attend la prochaine touche : `valider(touche)` l'enregistre, `afficher()` remet son nom.
 *  `maintenir` : Tab et les boutons de côté de la souris sont permis (le tableau reste là tant qu'on appuie) */
function choisirTouche(bouton, afficher, valider, maintenir = false) {
  if (bouton.classList.contains('ecoute')) return;
  bouton.classList.add('ecoute');
  bouton.textContent = 'Appuie sur une touche…';
  const finir = () => {
    window.removeEventListener('keydown', ecouter, true);
    window.removeEventListener('pointerdown', ailleurs, true);
    bouton.classList.remove('ecoute');
    afficher();
  };
  const ailleurs = async (ev) => {
    if (maintenir && (ev.button === 3 || ev.button === 4)) {
      ev.preventDefault();
      finir();
      await valider({ modificateurs: 0, vk: ev.button + 2, nom: `Souris ${ev.button + 1}` });
      return afficher();
    }
    if (!bouton.contains(ev.target)) finir();
  };
  const ecouter = async (ev) => {
    ev.preventDefault();
    ev.stopPropagation();
    if (['Shift', 'Control', 'Alt', 'Meta', 'AltGraph'].includes(ev.key)) return;
    finir();
    if (ev.key === 'Escape') return;
    const modificateurs = (ev.altKey ? 1 : 0) | (ev.ctrlKey ? 2 : 0) | (ev.shiftKey ? 4 : 0);
    const vk = ev.keyCode;
    if (!modificateurs && !toucheSeulePermise(vk) && !(maintenir && vk === 9)) {
      toast(maintenir ? 'Choisis Tab, une touche F1 à F12, un bouton de côté de la souris, ou une touche avec Ctrl, Alt ou Maj.' : 'Choisis une touche F1 à F12, ou une touche avec Ctrl, Alt ou Maj : une lettre seule bloquerait ta frappe.', 7000);
      return;
    }
    const nomTouche = ev.code.startsWith('Numpad') ? `Pavé ${ev.code.slice(6)}` : ev.key.length === 1 ? ev.key.toUpperCase() : ev.key;
    const nom = [ev.ctrlKey && 'Ctrl', ev.altKey && 'Alt', ev.shiftKey && 'Maj', nomTouche].filter(Boolean).join(' + ');
    await valider({ modificateurs, vk, nom });
    afficher();
  };
  window.addEventListener('keydown', ecouter, true);
  window.addEventListener('pointerdown', ailleurs, true);
}

$('#clips-touche').addEventListener('click', (e) =>
  choisirTouche(e.currentTarget, afficherClips, async (touche) => {
    if (await reglerClips({ touche })) toast(`Touche des clips : ${touche.nom}`);
  }));

const aMaintenir = (t) => !t.modificateurs && [9, 5, 6].includes(t.vk);
const toucheTableau = () => reglages?.tableau_touche?.nom || 'Ctrl + X';
const afficherToucheTableau = () => {
  $('#tableau-touche').textContent = toucheTableau();
  $('#tracker-touche').textContent = reglages?.tracker_touche?.nom || 'F7';
};
for (const [id, champ, nom] of [['#tableau-touche', 'tableau_touche', 'scoreboard'], ['#tracker-touche', 'tracker_touche', 'tracker']])
  $(id).addEventListener('click', (e) =>
    choisirTouche(e.currentTarget, afficherToucheTableau, async (touche) => {
      try {
        await appel('tableau_regler', { touche, tracker: champ === 'tracker_touche' });
        reglages[champ] = touche;
        toast(`Touche du ${nom} en jeu : ${touche.nom}${aMaintenir(touche) ? ', à maintenir' : ''}`);
      } catch { /* appel() a déjà dit pourquoi */ }
    }, true));

/** Vidéo des rounds : place choisie, place prise, et ce que ça représente */
async function afficherRounds(debit) {
  const oui = !!reglages.rounds_video, go = reglages.rounds_go || 20;
  $('#rounds-video').checked = oui;
  $('#rounds-place').hidden = !oui;
  document.querySelectorAll('#rounds-go button').forEach((b) => b.classList.toggle('actif', Number(b.dataset.go) === go));
  $('#rounds-aide').textContent = oui ? `≈ ${Math.round((go * 1024) / ((debit * 210) / 8))} rounds` : '';
  if (!oui) return;
  const [n, octets] = await invoke('r6_videos_place').catch(() => null) || [0, 0];
  if (n) $('#rounds-aide').textContent += ` · ${n} gardé${n > 1 ? 's' : ''} (${(octets / 2 ** 30).toFixed(1).replace('.', ',')} Go)`;
}
$('#rounds-video').addEventListener('change', () => { afficherClips(); if (reglages.rounds_video && clipsEtat?.enregistrement) toast('Tes rounds seront gardés dès ta prochaine partie.'); });
$('#rounds-go').addEventListener('click', (e) => {
  const b = e.target.closest('[data-go]');
  if (!b) return;
  reglages.rounds_go = Number(b.dataset.go);
  sauverReglages();
  afficherClips();
});

$('#clips-copies-go').addEventListener('click', async (e) => {
  const b = e.target.closest('[data-go]');
  if (!b) return;
  reglages.clips_copies_go = Number(b.dataset.go);
  await sauverReglages();
  invoke('clips_copies_revoir').catch(() => {});
  afficherClips();
});

$('#clips-qualite').addEventListener('click', (e) => {
  const b = e.target.closest('[data-qualite]');
  if (!b) return;
  reglages.clips_qualite = b.dataset.qualite;
  sauverReglages();
  afficherClips();
  if (clipsEtat?.enregistrement) toast('Nouvelle qualité dès ta prochaine partie.');
});

function discordRegle() {
  return !!(partageRegle() && reglages.partage_discord);
}


$('#clips-sons').addEventListener('click', (e) => {
  const b = e.target.closest('[data-son]');
  if (!b) return;
  const liste = new Set(reglages.clips_sons || ['pc']);
  liste.has(b.dataset.son) ? liste.delete(b.dataset.son) : liste.add(b.dataset.son);
  reglages.clips_sons = ['pc', 'micro'].filter((s) => liste.has(s));
  sauverReglages();
  afficherClips();
  if (clipsEtat?.enregistrement) toast('Nouveaux sons dès ta prochaine partie.');
});

$('#discord-kills').addEventListener('click', (e) => {
  const b = e.target.closest('[data-kills]');
  if (!b) return;
  if (!discordRegle()) return toast('Règle d\'abord le partage avec un webhook Discord (Partage → Régler).');
  const n = Number(b.dataset.kills);
  const liste = new Set(reglages.discord_auto_kills || []);
  liste.has(n) ? liste.delete(n) : liste.add(n);
  reglages.discord_auto_kills = [...liste].sort();
  sauverReglages();
  afficherClips();
});

listen('clip_poste', (e) => {
  const { titre, erreur } = e.payload;
  toast(erreur ? `Discord : ${erreur}` : `« ${titre} » posté sur Discord.`, 6000);
  chargerClips();
});

$('#clips-kills').addEventListener('click', (e) => {
  const b = e.target.closest('[data-kills]');
  if (!b) return;
  const n = Number(b.dataset.kills);
  const liste = new Set(reglages.clips_auto_kills || []);
  liste.has(n) ? liste.delete(n) : liste.add(n);
  reglages.clips_auto_kills = [...liste].sort();
  sauverReglages();
  afficherClips();
});

// Dossier des clips : chemin tapé ou collé (\\serveur\partage), ou choisi avec Parcourir
function editerDossier(ouvrir) {
  $('#clips-dossier-edition').hidden = !ouvrir;
  $('#clips-connexion').hidden = true;
  $('.clips-dossier').hidden = ouvrir;
  if (ouvrir) {
    const saisie = $('#clips-dossier-saisie');
    saisie.value = clipsEtat?.dossier || '';
    saisie.focus();
    saisie.select();
  }
}
async function validerDossier(bouton, connexion = false) {
  const dossier = $('#clips-dossier-saisie').value.trim().replace(/^"|"$/g, '');
  if (!dossier) return;
  const args = { dossier, identifiant: null, motDePasse: null };
  if (connexion) {
    args.identifiant = $('#clips-identifiant').value.trim();
    args.motDePasse = $('#clips-mdp').value;
    if (!args.identifiant) return $('#clips-identifiant').focus();
  }
  bouton?.classList.add('chargement');
  try {
    const garde = await invoke('clips_dossier_regler', args);
    reglages.clips_dossier = garde;
    $('#clips-mdp').value = '';
    $('#clips-connexion').hidden = true;
    toast(`Les clips iront dans ${garde}`, 5000);
    editerDossier(false);
    chargerClips();
  } catch (e) {
    const msg = String(e);
    if (msg.startsWith('connexion:')) {
      // Le serveur veut un identifiant : on le demande une fois, Windows le retient ensuite
      $('#clips-dossier-saisie').value = msg.slice('connexion:'.length);
      ouvrirReglages('clips');
      $('#clips-connexion').hidden = false;
      $('#clips-identifiant').focus();
    } else toast(`Erreur : ${msg}`, 7000);
  } finally {
    bouton?.classList.remove('chargement');
  }
}
$('#btn-clips-changer').addEventListener('click', () => editerDossier(true));
$('#btn-clips-annuler-dossier').addEventListener('click', () => editerDossier(false));
$('#btn-clips-connexion').addEventListener('click', (e) => validerDossier(e.currentTarget, true));
['#clips-identifiant', '#clips-mdp'].forEach((id) =>
  $(id).addEventListener('keydown', (e) => e.key === 'Enter' && validerDossier($('#btn-clips-connexion'), true))
);
$('#btn-clips-valider').addEventListener('click', (e) => validerDossier(e.currentTarget));
$('#clips-dossier-saisie').addEventListener('keydown', (e) => {
  if (e.key === 'Enter') validerDossier($('#btn-clips-valider'));
  if (e.key === 'Escape') editerDossier(false);
});
$('#btn-clips-parcourir').addEventListener('click', async (e) => {
  const choix = await appel('clips_parcourir', {}, e.currentTarget).catch(() => null);
  if (choix) $('#clips-dossier-saisie').value = choix;
});
$('#btn-clips-defaut').addEventListener('click', async (e) => {
  await appel('clips_dossier_regler', { dossier: null }, e.currentTarget).catch(() => {});
  reglages.clips_dossier = null;
  chargerClips();
});

$('#btn-clips-dossier').addEventListener('click', (e) => appel('clips_ouvrir', { chemin: null }, e.currentTarget).catch(() => {}));
$('#btn-clips-journal').addEventListener('click', (e) => appel('clips_journal', {}, e.currentTarget).catch(() => {}));

listen('clip', () => {
  toast('Clip enregistré', 3000);
  if ($('#page-clips').classList.contains('actif')) chargerClips();
});
listen('clip_erreur', (e) => toast(`Pas de clip : ${e.payload}`, 9000));
// Miniatures faites pour des vidéos ajoutées à la main : on rafraîchit la galerie
listen('clips_miniatures', () => {
  if ($('#page-clips').classList.contains('actif')) chargerClips();
});
listen('clip_secours', () => toast('Dossier des clips injoignable (serveur éteint ?) : clip gardé dans Vidéos.', 7000));

/* ---------- Éditeur de clips ---------- */

const ICONES_REPERES = {
  kill: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="7"/><path d="M12 2v5M12 17v5M2 12h5M17 12h5"/></svg>',
  ko: '<svg viewBox="0 0 24 24"><path d="M12 4v13M6 12l6 6 6-6"/></svg>',
  mort: '<svg viewBox="0 0 24 24"><path d="M12 3a7 7 0 0 0-7 7c0 2.4 1.2 4 2.5 5v3h9v-3c1.3-1 2.5-2.6 2.5-5a7 7 0 0 0-7-7z"/><circle cx="9.5" cy="10.5" r="1.3"/><circle cx="14.5" cy="10.5" r="1.3"/></svg>',
};
const NOMS_REPERES = { kill: 'Kill', ko: 'KO', mort: 'Mort' };
const ed = { clip: null, duree: 0, passages: [], choisi: -1, historique: [], zone: null };
const video = $('#ed-video');

const horloge = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

function majPartageEditeur() {
  $('#ed-partager').title = ed.clip?.lien ? 'Copier le lien du clip' : 'Copier un lien vers ce clip';
  $('#ed-partager').lastChild.textContent = ed.clip?.lien ? ' Copier le lien' : ' Partager';
  $('#ed-plus-partager').hidden = !ed.clip?.lien;
  $('#ed-discord').hidden = !(ed.clip?.lien && reglages?.partage_discord);
}
$('#ed-discord').addEventListener('click', async (e) => {
  try {
    await appel('clips_poster_discord', { chemin: ed.clip.chemin, titre: ed.clip.nom }, e.currentTarget);
    toast('Posté sur Discord.');
  } catch {}
});
$('#ed-partager').addEventListener('click', async (e) => {
  await partagerClip(ed.clip, e.currentTarget);
  majPartageEditeur();
});
$('#ed-plus-partager').addEventListener('click', async (e) => {
  try {
    await appel('clips_ne_plus_partager', { chemin: ed.clip.chemin }, e.currentTarget);
    ed.clip.lien = null;
    majPartageEditeur();
    toast('Le lien ne marche plus.');
    chargerClips();
  } catch {}
});

function ouvrirEditeur(c) {
  arreterSons();
  Object.assign(ed, { clip: c, duree: 0, passages: [], choisi: -1, historique: [], zone: null, decalage: 0 });
  $('#ed-recaler').hidden = true;
  $('#ed-recaler-bouton').hidden = !c.marqueurs?.length;
  $('#editeur-titre').textContent = c.nom;
  majPartageEditeur();
  $('#ed-progression').hidden = true;
  video.removeAttribute('src');
  // La copie de ce PC si elle est à jour (elle part tout de suite), sinon le fichier du serveur
  invoke('clips_lecture', { chemin: c.chemin, octets: c.octets || 0, date: c.date || 0 }).catch(() => null).then((copie) => {
    if (ed.clip === c) video.src = window.__TAURI__.core.convertFileSrc(typeof copie === 'string' ? copie : c.chemin);
  });
  $('#editeur').hidden = false;
  dessinerEditeur();
  chargerSons(c);
  chargerFicheR6(c);
}

/* ---------- Fiche R6 du clip : la manche, le kill feed et les dégâts, à côté de la vidéo ---------- */
async function chargerFicheR6(c) {
  const zone = $('#ed-fiche');
  zone.hidden = true;
  ed.fiche = null;
  ed.enregistre = 0;
  $('#ed-haut').classList.remove('avec-fiche');
  const f = await invoke('clips_fiche_r6', { chemin: c.chemin }).catch(() => null);
  if (ed.clip !== c || !f) return;
  ed.fiche = f;
  dessinerEditeur();
  zone.innerHTML = ficheR6(f);
  zone.hidden = false;
  $('#ed-haut').classList.add('avec-fiche');
  // La manche lue dans le replay : rangée avec le clip, ou relue si son replay est encore là
  const vue = await invoke('clips_vue_r6', { chemin: c.chemin }).catch(() => null);
  if (ed.clip !== c || !vue) return;
  // Ce que ces kills ont d'exceptionnel, lu dans la manche : flick, une seule balle (les gadgets suivent, avec le même style)
  zone.querySelectorAll('.fr-kill').forEach((e, i) => {
    const k = f.kills?.[i], m = k && vue.morts.find((x) => x.tueur === k.tueur && x.victime === k.victime), x = m && exploit(vue, m);
    // Tes kills et ta mort : le duel en une ligne
    if (m && (k.tueur === f.moi || k.victime === f.moi)) {
      const d = detailKill(vue, m), mien = k.tueur === f.moi, s = (n, mot) => `${n} ${mot}${n > 1 ? 's' : ''}`;
      const l = [d.arme && `<b>${esc(d.arme)}</b>`, d.distance != null && `${d.distance} m`, d.balles && `<span title="${s(d.balles, 'balle tirée').replace('balles tirée', 'balles tirées')}, ${s(d.touches, 'touche')}${d.duree >= 0.1 ? ` en ${d.duree.toFixed(1).replace('.', ',')} s` : ''}">${s(d.balles, 'balle')}</span>`,
        d.recharge && (mien ? 'il rechargeait' : 'tu rechargeais'), mien && d.pv && d.pv < 100 && `<span title="Ce qu'il te restait">${d.pv} PV</span>`].filter(Boolean);
      if (l.length) e.insertAdjacentHTML('beforeend', `<small class="fr-detail">${l.join(' · ')}</small>`);
    } else if (m?.arme) e.insertAdjacentHTML('beforeend', `<small class="fr-detail">${esc(m.arme)}</small>`);
    if (x) e.querySelector('.fr-arme').insertAdjacentHTML('beforeend', x.genre === 'flick' ? `<small class="fr-exploit" title="Tourné de ${x.angle}° dans la demi-seconde avant le tir">Flick ${x.angle}°</small>` : '<small class="fr-exploit" title="Une seule balle tirée, en pleine tête">1 balle</small>');
  });
}

const tempsCourt = (t) => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}`;

function ficheR6(f) {
  const joueur = (pseudo) => (f.joueurs || []).find((j) => j.pseudo === pseudo) || {};
  const camp = (pseudo) => joueur(pseudo).camp || 'ennemi';
  const op = (pseudo) => icone(joueur(pseudo).operateur || '');
  const nom = (pseudo) => `<span class="fr-nom ${camp(pseudo)}" title="${esc(pseudo)}">${pseudo === f.moi ? 'Toi' : esc(pseudo)}</span>`;
  const moi = f.moi || '';
  // En-tête : map, manche, camp, score
  const resultat = f.gagnee === true ? '<span class="fr-badge gagnee">Gagnée</span>' : f.gagnee === false ? '<span class="fr-badge perdue">Perdue</span>' : '';
  const score = f.nous != null && f.eux != null ? `<b class="fr-score">${f.nous} – ${f.eux}</b>` : '';
  const tete = `<div class="fr-tete">
    <div class="fr-moi">${op(moi)}</div>
    <div><strong>${esc(f.map || 'Rainbow Six')}</strong>
      <small class="discret">Manche ${f.manche || '?'}${f.attaque === true ? ' · Attaque' : f.attaque === false ? ' · Défense' : ''}${joueur(moi).operateur ? ` · ${esc(joueur(moi).operateur)}` : ''}${f.site ? `<br>${esc(nomSite(f.site).nom)}` : ''}</small></div>
    <div class="fr-resultat">${score}${resultat}</div></div>`;
  // Kill feed : les kills du clip en premier plan, ceux hors du clip estompés ; clic = aller au moment
  const reste = situations(f.joueurs, f.kills, moi);
  const kills = (f.kills || [])
    .map((k, i) => {
      const t = k.t ?? k.t_ko;
      const mien = k.tueur === moi || k.victime === moi;
      return `<button class="fr-kill${mien ? ' mien' : ''}${t == null ? ' hors' : ''}" ${t != null ? `data-t="${t}"` : 'disabled'} title="${t != null ? 'Voir ce moment' : 'Avant ou après le clip'}">
        <span class="fr-temps">${t != null ? tempsCourt(t) : reste[i] ? '' : '—'}${reste[i] ? `<small class="${reste[i][0] > reste[i][1] ? 'mieux' : reste[i][0] < reste[i][1] ? 'pire' : ''}" title="Encore en vie après ce kill : ${reste[i][0]} chez toi, ${reste[i][1]} en face">${reste[i].join('v')}</small>` : ''}</span>
        ${op(k.tueur)}${nom(k.tueur)}
        <span class="fr-arme">${k.par ? `<small class="fr-par">${esc(k.par)}</small>` : k.headshot ? '<svg viewBox="0 0 24 24" aria-label="Headshot"><circle cx="12" cy="12" r="7"/><circle cx="12" cy="12" r="2.5"/><path d="M12 2v4M12 18v4M2 12h4M18 12h4"/></svg>' : '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12h14M14 7l5 5-5 5"/></svg>'}${k.ko ? '<small>KO</small>' : ''}</span>
        ${op(k.victime)}${nom(k.victime)}</button>`;
    })
    .join('');
  // Dégâts : ce que tu as fait à chaque ennemi (zones), et ce qu'il t'a fait
  let degats = '';
  const b = f.bilan;
  if (b && b.joueurs?.length) {
    const mesCoups = (b.coups || []).filter((c) => c.tireur === moi);
    const recus = (b.coups || []).filter((c) => c.victime === moi && c.tireur);
    const somme = (l, cle) => l.reduce((t, c) => t + (c[cle] || 0), 0);
    const ennemis = b.joueurs.filter((j) => j.lien === 1 || camp(j.pseudo) === 'ennemi');
    const lignes = ennemis
      .map((j) => {
        const faits = mesCoups.filter((c) => c.victime === j.pseudo);
        const subis = recus.filter((c) => c.tireur === j.pseudo);
        const total = somme(faits, 'degats');
        const recu = somme(subis, 'degats');
        if (!total && !recu) return '';
        const zones = [['tete', 'Tête'], ['corps', 'Corps'], ['membres', 'Bras et jambes']]
          .map(([z, n]) => [z, n, somme(faits, z)])
          .filter(([, , v]) => v);
        const tue = (f.kills || []).some((k) => k.tueur === moi && k.victime === j.pseudo);
        return `<div class="fr-degat${tue ? ' tue' : ''}">
          <div class="fr-cible">${icone(j.operateur || joueur(j.pseudo).operateur || '')}<span class="fr-nom ennemi">${esc(j.pseudo)}</span>${tue ? '<span class="fr-mort" title="Tué par toi">✕</span>' : ''}
            <span class="fr-valeurs"><b title="Dégâts que tu lui as faits">${total}</b>${recu ? `<small title="Dégâts qu'il t'a faits">−${recu}</small>` : ''}</span></div>
          ${total ? `<div class="fr-zones" title="${zones.map(([, n, v]) => `${n} : ${v}`).join(' · ')}">${zones.map(([z, , v]) => `<i class="${z}" style="flex:${v}"></i>`).join('')}</div>` : ''}
        </div>`;
      })
      .join('');
    const m = b.joueurs.find((j) => j.pseudo === moi);
    degats = `<h3>Dégâts${m ? `<small class="discret">${m.inflige} faits · ${m.recu} reçus</small>` : ''}</h3>
      ${lignes || '<p class="discret">Aucun dégât échangé avec un ennemi.</p>'}
      <div class="fr-legende"><span><i class="tete"></i>Tête</span><span><i class="corps"></i>Corps</span><span><i class="membres"></i>Bras et jambes</span></div>`;
  }
  const legende = (f.touches || []).length ? '<div class="fr-legende fr-legende-barre"><span><i class="fait"></i>Tes coups</span><span><i class="recu"></i>Coups reçus</span><small class="discret">sur la barre de temps</small></div>' : '';
  const dansLeClip = (f.gadgets || []).filter((g) => g.t != null);
  const horsClip = (f.gadgets || []).length - dansLeClip.length;
  const gadgets = (f.gadgets || []).length
    ? `<h3>Gadgets<small class="discret">${dansLeClip.length} dans le clip${horsClip ? ` · ${horsClip} avant ou après` : ''}</small></h3>
      <div class="fr-kills">${dansLeClip
        .map(
          (g) => `<button class="fr-kill${g.joueur === moi ? ' mien' : ''}" data-t="${g.t}" title="Voir ce moment">
          <span class="fr-temps">${tempsCourt(g.t)}</span>${icone(g.operateur)}${g.joueur ? nom(g.joueur) : `<span class="fr-nom">${esc(g.operateur)}</span>`}
          <span class="fr-gadget">${esc(g.nom)}</span></button>`
        )
        .join('') || '<p class="discret">Aucun gadget posé pendant le clip.</p>'}</div>`
    : '';
  return `${tete}${legende}<h3>Kill feed</h3><div class="fr-kills">${kills || '<p class="discret">Aucun kill dans cette manche.</p>'}</div>${gadgets}${degats}`;
}

$('#ed-fiche').addEventListener('click', (e) => {
  const k = e.target.closest('[data-t]');
  if (!k) return;
  video.currentTime = Math.max(0, Number(k.dataset.t) - 2);
  video.play().catch(() => {});
});

/* Sons séparés (jeu, Discord, micro) : chacun joué à part, calé sur la vidéo, avec son volume */
async function chargerSons(c) {
  let r;
  try {
    r = await invoke('clips_pistes', { chemin: c.chemin });
  } catch {
    return;
  }
  if (ed.clip !== c || !r.titres.length) return;
  const audios = r.fichiers.map((f) => {
    const a = new Audio(window.__TAURI__.core.convertFileSrc(f));
    a.preload = 'auto';
    return a;
  });
  const volumes = r.volumes.map((v) => Math.round(v * 100));
  ed.sons = { audios, volumes, initiaux: [...volumes] };
  $('#ed-sons').innerHTML =
    '<span class="ed-zone-titre">Sons</span>' +
    r.titres
      .map((t, i) => `<label class="ed-son">${esc(t || `Son ${i + 1}`)}<input type="range" min="0" max="150" step="5" value="${volumes[i]}" data-i="${i}" aria-label="Volume : ${esc(t)}"><output>${volumes[i]} %</output></label>`)
      .join('');
  $('#ed-sons').hidden = false;
  appliquerVolume();
  synchroniserSons(true);
  dessinerEditeur();
}

function arreterSons() {
  for (const a of ed.sons?.audios || []) {
    a.pause();
    a.removeAttribute('src');
    a.load();
  }
  ed.sons = null;
  $('#ed-sons').hidden = true;
  $('#ed-sons').innerHTML = '';
  appliquerVolume(); // le son revient à la vidéo
}

function sonsModifies() {
  return !!ed.sons && ed.sons.volumes.some((v, i) => v !== ed.sons.initiaux[i]);
}

function synchroniserSons(forcer) {
  if (!ed.sons) return;
  for (const a of ed.sons.audios) {
    if (forcer || Math.abs(a.currentTime - video.currentTime) > 0.15) {
      try { a.currentTime = video.currentTime; } catch {}
    }
    a.playbackRate = video.playbackRate;
    if (video.paused || video.seeking) a.pause();
    else if (a.paused) a.play().catch(() => {});
  }
}
for (const ev of ['play', 'playing', 'pause', 'seeked']) video.addEventListener(ev, () => synchroniserSons(true));
video.addEventListener('timeupdate', () => synchroniserSons(false));
video.addEventListener('ratechange', () => synchroniserSons(false));
video.addEventListener('waiting', () => ed.sons?.audios.forEach((a) => a.pause()));

$('#ed-sons').addEventListener('input', (e) => {
  const i = Number(e.target.dataset.i);
  if (!ed.sons || Number.isNaN(i)) return;
  ed.sons.volumes[i] = Number(e.target.value);
  e.target.nextElementSibling.textContent = `${e.target.value} %`;
  appliquerVolume();
  dessinerEditeur();
});

function fermerEditeur() {
  if (pleinEcran) basculerPleinEcran();
  arreterSons();
  finirRecalage();
  video.pause();
  video.removeAttribute('src');
  video.load();
  $('#editeur').hidden = true;
}

video.addEventListener('loadedmetadata', () => {
  ed.duree = video.duration || 0;
  ed.passages = [{ a: 0, b: ed.duree, garde: true }];
  dessinerEditeur();
});

/** Durée gardée et morceaux à exporter (passages gardés voisins fusionnés) */
function morceauxGardes() {
  const m = [];
  for (const p of ed.passages) {
    if (!p.garde) continue;
    const dernier = m[m.length - 1];
    if (dernier && Math.abs(dernier[1] - p.a) < 0.01) dernier[1] = p.b;
    else m.push([p.a, p.b]);
  }
  return m;
}

function dessinerEditeur() {
  const d = ed.duree || 1;
  $('#ed-passages').innerHTML = ed.passages
    .map((p, i) => `<div class="ed-passage${p.garde ? '' : ' retire'}${i === ed.choisi ? ' choisi' : ''}" data-i="${i}" style="left:${(p.a / d) * 100}%;width:${((p.b - p.a) / d) * 100}%"></div>`)
    .join('');
  $('#ed-reperes').innerHTML = (ed.clip?.marqueurs || [])
    .filter((m) => m.t >= 0 && m.t <= d + 0.5)
    .map(
      (m) =>
        `<button class="ed-repere ${m.genre}" style="left:${(m.t / d) * 100}%" data-t="${m.t}" title="${NOMS_REPERES[m.genre] || m.genre} · ${esc(m.detail)}${m.headshot ? ' · headshot' : ''} (${horloge(m.t)})">${ICONES_REPERES[m.genre] || ''}</button>`
    )
    .join('');
  // Gadgets posés ou lancés pendant le clip : portrait rond de l'opérateur, sous les repères des kills
  $('#ed-reperes').insertAdjacentHTML(
    'beforeend',
    (ed.fiche?.gadgets || [])
      .filter((g) => g.t != null && g.t >= 0 && g.t <= d + 0.5)
      .map(
        (g) =>
          `<button class="ed-gadget${g.joueur === ed.fiche.moi ? ' mien' : ''}" style="left:${(g.t / d) * 100}%" data-t="${g.t}" title="${esc(g.nom)} · ${esc(g.operateur)}${g.joueur ? ` (${esc(g.joueur === ed.fiche.moi ? 'toi' : g.joueur)})` : ''} (${horloge(g.t)})">${icone(g.operateur)}</button>`
      )
      .join('')
  );
  // Coups de la manche (fiche R6) : tes coups en bleu, ceux reçus en rouge, plus hauts quand ils font mal
  const moi = ed.fiche?.moi;
  $('#ed-touches').innerHTML = (ed.fiche?.touches || [])
    .filter((c) => c.t >= 0 && c.t <= d + 0.5)
    .map((c) => {
      const fait = c.tireur === moi;
      const titre = fait
        ? `Tu touches ${esc(c.victime)} : ${c.degats}${c.tete ? ' à la tête' : ''}${c.final ? ' · fatal' : ''}`
        : `${esc(c.tireur || '?')} te touche : ${c.degats}${c.final ? ' · fatal' : ''}`;
      const h = Math.round(6 + Math.min(1, c.degats / 100) * 10);
      return `<span class="ed-touche ${fait ? 'fait' : 'recu'}${c.final ? ' fatal' : ''}" style="left:${(c.t / d) * 100}%;height:${h}px" data-t="${c.t}" title="${titre} (${horloge(c.t)})"></span>`;
    })
    .join('');
  const garde = morceauxGardes().reduce((t, [a, b]) => t + b - a, 0);
  $('#ed-final').textContent = ed.duree ? `Montage : ${horloge(garde)}` : '';
  const sansCoupe = ed.passages.every((p) => p.garde);
  $('#ed-exporter').disabled = !ed.duree || garde < 0.2 || (sansCoupe && !sonsModifies());
  $('#ed-exporter').textContent = sansCoupe && sonsModifies() ? 'Enregistrer les sons' : 'Exporter';
  $('#ed-vertical').disabled = !ed.duree || garde < 1 || bo.enCours;
  $('#ed-supprimer').disabled = !ed.duree;
  $('#ed-annuler').disabled = !ed.historique.length;
  dessinerZone();
  majTete();
}

/* Recaler : tous les repères du clip bougent ensemble. Enregistré avec OK, oublié sinon. */
function bougerReperes(dt) {
  const bouge = (x, ...cles) => { for (const k of cles) if (x[k] != null) x[k] += dt; };
  for (const m of ed.clip.marqueurs) bouge(m, 't');
  for (const l of ['kills', 'touches', 'gadgets']) for (const x of ed.fiche?.[l] || []) bouge(x, 't', 't_ko');
  ed.decalage += dt;
  const v = Math.round(ed.decalage * 100) / 100;
  $('#ed-decalage').textContent = `${v > 0 ? '+' : v < 0 ? '−' : ''}${String(Math.abs(v)).replace('.', ',')} s`;
  dessinerEditeur();
}
function finirRecalage() {
  if (ed.clip && ed.decalage) bougerReperes(-ed.decalage);
  ed.decalage = 0;
  $('#ed-decalage').textContent = '0 s';
  $('#ed-recaler').hidden = true;
}
$('#ed-recaler-bouton').addEventListener('click', () => {
  if (!$('#ed-recaler').hidden) return finirRecalage();
  $('#ed-recaler').hidden = false;
  video.pause();
});
$('#ed-recaler').addEventListener('click', async (e) => {
  const b = e.target.closest('button'), c = ed.clip;
  if (!b || !c) return;
  if (b.dataset.pas) return bougerReperes(Number(b.dataset.pas));
  if ('ici' in b.dataset) {
    // Le kill le plus proche du curseur vient dessous (à défaut, n'importe quel repère)
    const t = video.currentTime, kills = c.marqueurs.filter((m) => m.genre === 'kill'), l = kills.length ? kills : c.marqueurs;
    return bougerReperes(t - l.reduce((p, m) => (Math.abs(m.t - t) < Math.abs(p.t - t) ? m : p)).t);
  }
  const dt = ed.decalage;
  if (!dt) return finirRecalage();
  const l = await appel('clips_decaler', { chemin: c.chemin, dt }, b).catch(() => null);
  if (ed.clip !== c || !l) return;
  c.marqueurs = l;
  ed.enregistre += dt;
  ed.decalage = 0;
  finirRecalage();
  dessinerEditeur();
  toast('Repères recalés.');
});

/* Passage choisi (début → fin) : à retirer, ou à garder seul */
const lireHeure = (texte) => {
  const m = String(texte).trim().replace(',', '.').match(/^(?:(\d+):)?(\d+(?:\.\d+)?)$/);
  return m ? Number(m[1] || 0) * 60 + Number(m[2]) : null;
};
const ecrireHeure = (s) => `${Math.floor(s / 60)}:${(s % 60).toFixed(1).padStart(4, '0')}`;

function dessinerZone() {
  const z = ed.zone, d = ed.duree || 1;
  const valide = z && z.b - z.a >= 0.2;
  $('#ed-selection').hidden = !valide;
  if (valide) Object.assign($('#ed-selection').style, { left: `${(z.a / d) * 100}%`, width: `${((z.b - z.a) / d) * 100}%` });
  for (const bord of ['a', 'b']) {
    const champ = $(`#ed-${bord}`);
    if (document.activeElement !== champ) champ.value = z?.[bord] != null ? ecrireHeure(z[bord]) : '';
    champ.classList.remove('faux');
  }
  $('#ed-retirer-zone').disabled = $('#ed-garder-zone').disabled = !valide;
}

function borneZone(bord, t) {
  t = Math.min(Math.max(t, 0), ed.duree);
  const z = ed.zone || { a: bord === 'a' ? t : 0, b: bord === 'b' ? t : ed.duree };
  z[bord] = t;
  if (z.a > z.b) [z.a, z.b] = [z.b, z.a];
  ed.zone = z;
  dessinerZone();
}

/** Coupe les passages aux deux bords puis marque ceux du milieu (retirer) ou ceux d'autour (garder seul) */
function appliquerZone(garderSeul) {
  const z = ed.zone;
  if (!z || z.b - z.a < 0.2) return;
  memoriser();
  for (const t of [z.a, z.b]) {
    const i = passageA(t);
    if (i < 0) continue;
    const p = ed.passages[i];
    if (t - p.a > 0.05 && p.b - t > 0.05) ed.passages.splice(i, 1, { a: p.a, b: t, garde: p.garde }, { a: t, b: p.b, garde: p.garde });
  }
  for (const p of ed.passages) {
    const dedans = p.a >= z.a - 0.01 && p.b <= z.b + 0.01;
    if (garderSeul ? !dedans : dedans) p.garde = false;
  }
  toast(garderSeul ? `Seul le passage ${horloge(z.a)} → ${horloge(z.b)} est gardé.` : `Passage ${horloge(z.a)} → ${horloge(z.b)} retiré.`);
  ed.zone = null;
  ed.choisi = -1;
  video.currentTime = garderSeul ? z.a : Math.min(z.b, ed.duree);
  dessinerEditeur();
}

$('#ed-debut').addEventListener('click', () => borneZone('a', video.currentTime));
$('#ed-fin').addEventListener('click', () => borneZone('b', video.currentTime));
$('#ed-retirer-zone').addEventListener('click', () => appliquerZone(false));
$('#ed-garder-zone').addEventListener('click', () => appliquerZone(true));
for (const bord of ['a', 'b']) {
  const champ = $(`#ed-${bord}`);
  const valider = () => {
    if (!champ.value.trim()) return;
    const t = lireHeure(champ.value);
    if (t == null || t > ed.duree + 0.05) return champ.classList.add('faux');
    borneZone(bord, t);
    video.currentTime = Math.min(t, ed.duree);
  };
  champ.addEventListener('change', valider);
  champ.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') { valider(); champ.blur(); }
    e.stopPropagation();
  });
}
// Poignées du passage : glisser pour ajuster le début ou la fin
$('#ed-selection').addEventListener('pointerdown', (e) => {
  const poignee = e.target.closest('.ed-poignee');
  if (!poignee) return;
  e.stopPropagation();
  e.preventDefault();
  const bord = poignee.dataset.bord;
  const glisser = (ev) => {
    const t = positionTimeline(ev);
    ed.zone[bord] = t;
    if (ed.zone.a > ed.zone.b) [ed.zone.a, ed.zone.b] = [ed.zone.b, ed.zone.a];
    video.currentTime = t;
    dessinerZone();
    majTete();
  };
  window.addEventListener('pointermove', glisser);
  window.addEventListener('pointerup', () => window.removeEventListener('pointermove', glisser), { once: true });
});

/* Volume du clip : retenu d'un clip à l'autre (60 % au départ, les clips sont souvent forts) */
const ICONE_SON = (n) =>
  `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 9h4l5-4v14l-5-4H4z"/>${
    n === 0 ? '<path d="M17 9l5 6M22 9l-5 6"/>' : `<path d="M16.5 9.5a3.5 3.5 0 0 1 0 5"/>${n > 50 ? '<path d="M19 7a7 7 0 0 1 0 10"/>' : ''}`
  }</svg>`;
const son = { niveau: 60, muet: false };
/** Volume général : sur la vidéo, ou sur chaque son séparé (× son propre volume) */
function appliquerVolume() {
  const coupe = son.muet || son.niveau === 0;
  if (ed.sons) {
    video.muted = true;
    ed.sons.audios.forEach((a, i) => (a.volume = coupe ? 0 : Math.min(1, (son.niveau / 100) * (ed.sons.volumes[i] / 100))));
  } else {
    video.volume = son.niveau / 100;
    video.muted = coupe;
  }
}
function regleVolume(niveau, muet = son.muet) {
  niveau = Math.min(Math.max(Math.round(niveau), 0), 100);
  son.niveau = niveau;
  son.muet = muet || niveau === 0;
  appliquerVolume();
  $('#ed-volume').value = niveau;
  $('#ed-volume').style.setProperty('--niveau', `${niveau}%`);
  $('#ed-muet').innerHTML = ICONE_SON(son.muet ? 0 : niveau);
  $('#ed-muet').title = son.muet ? 'Remettre le son (M)' : 'Couper le son (M)';
  try { localStorage.setItem('volumeClips', JSON.stringify({ niveau, muet: son.muet && niveau > 0 })); } catch {}
}
try {
  const v = JSON.parse(localStorage.getItem('volumeClips') || 'null');
  regleVolume(v?.niveau ?? 60, !!v?.muet);
} catch {
  regleVolume(60, false);
}
$('#ed-volume').addEventListener('input', (e) => regleVolume(Number(e.target.value), false));
$('#ed-muet').addEventListener('click', () => regleVolume(Number($('#ed-volume').value) || 60, !son.muet));
video.addEventListener('wheel', (e) => {
  e.preventDefault();
  regleVolume(Number($('#ed-volume').value) + (e.deltaY < 0 ? 5 : -5), false);
}, { passive: false });

/* Plein écran : la fenêtre de l'app passe en plein écran et l'éditeur la remplit */
let pleinEcran = false;
async function basculerPleinEcran() {
  pleinEcran = !pleinEcran;
  $('#editeur').classList.toggle('plein', pleinEcran);
  $('#ed-plein').title = pleinEcran ? 'Quitter le plein écran (F ou Échap)' : 'Plein écran (F)';
  try {
    await window.__TAURI__.window.getCurrentWindow().setFullscreen(pleinEcran);
  } catch {}
}
$('#ed-plein').addEventListener('click', basculerPleinEcran);
video.addEventListener('dblclick', basculerPleinEcran);

function majTete() {
  const d = ed.duree || 1;
  $('#ed-tete').style.left = `${(video.currentTime / d) * 100}%`;
  $('#ed-temps').textContent = `${horloge(video.currentTime)} / ${horloge(ed.duree)}`;
  $('#ed-lecture').innerHTML = video.paused ? JOUER : '<svg viewBox="0 0 24 24"><rect x="6" y="5" width="4" height="14" rx="1"/><rect x="14" y="5" width="4" height="14" rx="1"/></svg>';
}

function memoriser() {
  ed.historique.push(ed.passages.map((p) => ({ ...p })));
  if (ed.historique.length > 50) ed.historique.shift();
}

const passageA = (t) => ed.passages.findIndex((p) => t >= p.a && t < p.b);

function couper() {
  const t = video.currentTime;
  const i = passageA(t);
  if (i < 0) return;
  const p = ed.passages[i];
  if (t - p.a < 0.2 || p.b - t < 0.2) return toast('Trop près d\'une coupe existante.');
  memoriser();
  ed.passages.splice(i, 1, { a: p.a, b: t, garde: p.garde }, { a: t, b: p.b, garde: p.garde });
  ed.choisi = i + 1;
  dessinerEditeur();
}

function basculerPassage() {
  const i = ed.choisi >= 0 ? ed.choisi : passageA(video.currentTime);
  if (i < 0) return;
  memoriser();
  ed.passages[i].garde = !ed.passages[i].garde;
  dessinerEditeur();
}

function annuler() {
  const precedent = ed.historique.pop();
  if (!precedent) return;
  ed.passages = precedent;
  ed.choisi = -1;
  dessinerEditeur();
}

// Lecture : les passages retirés sont sautés
function sauterRetires() {
  const i = passageA(video.currentTime);
  if (i >= 0 && !ed.passages[i].garde) {
    const suivant = ed.passages.slice(i).find((p) => p.garde);
    if (suivant) video.currentTime = suivant.a;
    else video.pause();
  }
  majTete();
}
video.addEventListener('timeupdate', sauterRetires);
video.addEventListener('play', function boucle() {
  if (video.paused || $('#editeur').hidden) return majTete();
  sauterRetires();
  requestAnimationFrame(boucle);
});
video.addEventListener('pause', majTete);

function positionTimeline(e) {
  const r = $('#ed-timeline').getBoundingClientRect();
  return Math.min(Math.max((e.clientX - r.left) / r.width, 0), 1) * ed.duree;
}
$('#ed-timeline').addEventListener('pointerdown', (e) => {
  const repere = e.target.closest('.ed-repere, .ed-touche, .ed-gadget');
  if (repere) {
    video.currentTime = Math.max(0, Number(repere.dataset.t) - (repere.classList.contains('ed-touche') ? 1 : 2));
    return majTete();
  }
  const passage = e.target.closest('.ed-passage');
  ed.choisi = passage ? Number(passage.dataset.i) : -1;
  video.currentTime = positionTimeline(e);
  const glisser = (ev) => {
    video.currentTime = positionTimeline(ev);
    majTete();
  };
  window.addEventListener('pointermove', glisser);
  window.addEventListener('pointerup', () => window.removeEventListener('pointermove', glisser), { once: true });
  dessinerEditeur();
});

$('#ed-lecture').addEventListener('click', () => (video.paused ? video.play() : video.pause()));
video.addEventListener('click', () => (video.paused ? video.play() : video.pause()));
$('#ed-couper').addEventListener('click', couper);
$('#ed-supprimer').addEventListener('click', basculerPassage);
$('#ed-annuler').addEventListener('click', annuler);
$('#ed-fermer').addEventListener('click', fermerEditeur);
$('#ed-externe').addEventListener('click', () => appel('clips_ouvrir', { chemin: ed.clip.chemin }).catch(() => {}));
$('#editeur').addEventListener('click', (e) => e.target === e.currentTarget && fermerEditeur());

document.addEventListener('keydown', (e) => {
  if ($('#editeur').hidden || e.target.matches('input, select, textarea')) return;
  const touches = {
    ' ': () => (video.paused ? video.play() : video.pause()),
    s: couper,
    S: couper,
    Delete: basculerPassage,
    Backspace: basculerPassage,
    ArrowLeft: () => (video.currentTime = Math.max(0, video.currentTime - (e.shiftKey ? 0.04 : 1))),
    ArrowRight: () => (video.currentTime = Math.min(ed.duree, video.currentTime + (e.shiftKey ? 0.04 : 1))),
    i: () => borneZone('a', video.currentTime),
    I: () => borneZone('a', video.currentTime),
    o: () => borneZone('b', video.currentTime),
    O: () => borneZone('b', video.currentTime),
    ArrowUp: () => regleVolume(Number($('#ed-volume').value) + 5, false),
    ArrowDown: () => regleVolume(Number($('#ed-volume').value) - 5, false),
    m: () => regleVolume(Number($('#ed-volume').value) || 60, !son.muet),
    M: () => regleVolume(Number($('#ed-volume').value) || 60, !son.muet),
    f: basculerPleinEcran,
    F: basculerPleinEcran,
    Escape: () => (pleinEcran ? basculerPleinEcran() : fermerEditeur()),
  };
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
    e.preventDefault();
    return annuler();
  }
  const f = touches[e.key];
  if (f) {
    e.preventDefault();
    f();
    majTete();
  }
});

try { $('#ed-remplacer').checked = localStorage.getItem('montageRemplace') === '1'; } catch {}
$('#ed-remplacer').addEventListener('change', (e) => {
  try { localStorage.setItem('montageRemplace', e.target.checked ? '1' : '0'); } catch {}
});

$('#ed-exporter').addEventListener('click', async (e) => {
  const bouton = e.currentTarget;
  // Seuls les sons changent : le clip est mis à jour sur place
  const seulementSons = ed.passages.every((p) => p.garde);
  const remplacer = seulementSons || $('#ed-remplacer').checked;
  const volumes = ed.sons ? ed.sons.volumes.map((v) => v / 100) : null;
  video.pause();
  // Le lecteur lâche le fichier : Windows refuse de remplacer un clip encore ouvert
  if (remplacer) {
    video.removeAttribute('src');
    video.load();
  }
  $('#ed-progression').hidden = false;
  $('#ed-barre').style.width = '0%';
  bouton.classList.add('chargement');
  try {
    const sortie = await invoke('clips_exporter', { chemin: ed.clip.chemin, morceaux: morceauxGardes(), remplacer, volumes });
    const aCote = /\(montage( \d+)?\)\.mp4$/i.test(sortie);
    toast(!aCote ? (seulementSons ? 'Sons du clip enregistrés.' : 'Clip raccourci.') : remplacer ? 'Clip encore ouvert : le montage est à côté de l\'original.' : 'Montage exporté à côté du clip d\'origine.', 5000);
    fermerEditeur();
    chargerClips();
  } catch (err) {
    toast(String(err), 8000);
    if (remplacer) video.src = window.__TAURI__.core.convertFileSrc(ed.clip.chemin);
  } finally {
    bouton.classList.remove('chargement');
    $('#ed-progression').hidden = true;
  }
});
// Même montage en vertical, avec le moteur du best of ; le clip d'origine n'est pas touché
$('#ed-vertical').addEventListener('click', async (e) => {
  if (bo.enCours) return toast('Un best of est déjà en cours : attends qu\'il soit fini.');
  const bouton = e.currentTarget, clip = ed.clip;
  video.pause();
  bo.enCours = true;
  $('#ed-barre').style.width = '0%';
  $('#ed-progression').hidden = false;
  bouton.classList.add('chargement');
  bouton.disabled = true;
  try {
    await invoke('clips_bestof', { moments: morceauxGardes().map(([debut, fin]) => ({ chemin: clip.chemin, debut, fin, titre: '' })), vertical: true, nom: `${clip.nom} · vertical` });
    toast('Vidéo verticale prête, dans le dossier « Best of » de tes clips.', 6000);
    chargerClips();
  } catch (err) {
    toast(String(err), 8000);
  } finally {
    bo.enCours = false;
    bouton.classList.remove('chargement');
    bouton.disabled = false;
    $('#ed-progression').hidden = true;
  }
});
listen('clips_export', (e) => ($('#ed-barre').style.width = `${Math.round(e.payload.fraction * 100)}%`));

/* ---------- Best of automatique ---------- */
const bo = { jours: '7', duree: '60', format: 'paysage', moments: [], enCours: false, retires: new Set() };
function afficherBestof() {
  document.querySelectorAll('#bestof [data-choix]').forEach((g) => g.querySelectorAll('button').forEach((b) => { const oui = b.dataset.v === bo[g.dataset.choix]; b.classList.toggle('actif', oui); b.setAttribute('aria-pressed', oui); b.disabled = bo.enCours; }));
  const jours = Number(bo.jours) || 0;
  const tous = choisirMoments(clipsListe, { depuis: jours ? Date.now() / 1000 - jours * 86400 : 0, favoris: bo.jours === 'favoris', jeu: vueClips.jeu || '', dureeMax: Number(bo.duree) });
  bo.moments = tous.filter((m) => !bo.retires.has(m.chemin + m.debut));
  const s = Math.round(bo.moments.reduce((t, m) => t + m.fin - m.debut, 0)), kills = bo.moments.reduce((t, m) => t + m.kills, 0);
  $('#bo-resume').textContent = bo.moments.length ? `${bo.moments.length} action${bo.moments.length > 1 ? 's' : ''} · ${kills} kill${kills > 1 ? 's' : ''} · ${s} s, la meilleure à la fin` : 'Aucun clip avec des kills repérés sur cette période.';
  $('#bo-liste').innerHTML = bo.moments
    .map((m, i) => `<li><span class="bo-image"${m.clip.miniature ? ` style="background-image:url('${m.clip.miniature}')"` : ''}></span><span><strong>${esc(m.titre)}</strong><small>${m.kills} kill${m.kills > 1 ? 's' : ''} · ${(m.fin - m.debut).toFixed(0)} s</small></span><button class="petit discret-btn" data-retirer="${i}" title="Retirer cette action" aria-label="Retirer ${esc(m.titre)}"${bo.enCours ? ' disabled' : ''}>✕</button></li>`)
    .join('');
  $('#bo-creer').disabled = bo.enCours || !bo.moments.length;
  $('#bo-progression').hidden = !bo.enCours;
}
$('#btn-bestof').addEventListener('click', () => {
  if (!bo.enCours) bo.retires = new Set();
  $('#bestof').hidden = false;
  afficherBestof();
  $('#bo-creer').focus();
});
$('#bestof').addEventListener('click', (e) => {
  const choix = e.target.closest('[data-choix] button'), retirer = e.target.closest('[data-retirer]');
  if (choix) bo[choix.parentElement.dataset.choix] = choix.dataset.v;
  else if (retirer) { const m = bo.moments[Number(retirer.dataset.retirer)]; bo.retires.add(m.chemin + m.debut); }
  else return;
  afficherBestof();
});
$('#bo-annuler').addEventListener('click', () => {
  if (bo.enCours) invoke('clips_bestof_arreter').catch(() => {});
  else $('#bestof').hidden = true;
});
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !$('#bestof').hidden && !bo.enCours) $('#bestof').hidden = true; });
$('#bo-creer').addEventListener('click', async () => {
  const moments = bo.moments.map(({ chemin, debut, fin, titre }) => ({ chemin, debut, fin, titre }));
  bo.enCours = true;
  avancerBestof(0);
  afficherBestof();
  try {
    const periode = { 7: 'semaine', 30: 'mois', favoris: 'favoris' }[bo.jours] || 'tout';
    await invoke('clips_bestof', { moments, vertical: bo.format === 'vertical', nom: `Best of ${periode} · ${new Date().toLocaleDateString('fr-CH').replace(/\//g, '.')}${bo.format === 'vertical' ? ' · vertical' : ''}` });
    $('#bestof').hidden = true;
    await chargerClips();
    const fait = clipsListe.filter((c) => c.jeu === 'Best of').sort((a, b) => b.date - a.date)[0];
    toast('Ton best of est prêt, dans le dossier « Best of » de tes clips.', 6000);
    if (fait && $('#page-clips').classList.contains('actif')) ouvrirEditeur(fait);
  } catch (err) {
    toast(String(err) === 'annulé' ? 'Best of annulé.' : String(err), 7000);
  } finally {
    bo.enCours = false;
    afficherBestof();
  }
});
function avancerBestof(f) {
  $('#bo-progression i').style.width = `${(f * 100).toFixed(1)}%`;
  $('#bo-progression span').textContent = `${Math.round(f * 100)} %`;
}
listen('clips_bestof', (e) => {
  avancerBestof(e.payload.fraction);
  $('#ed-barre').style.width = `${Math.round(e.payload.fraction * 100)}%`;
});


/* ---------- Réglages et mises à jour ---------- */

$('#demarrage-auto').addEventListener('change', async (e) => {
  try {
    await appel('demarrage_auto_set', { actif: e.target.checked });
    toast(e.target.checked ? 'R6 Cagoule se lancera avec Windows.' : 'R6 Cagoule ne se lancera plus avec Windows.');
  } catch {
    e.target.checked = !e.target.checked;
  }
});

$('#btn-maj').addEventListener('click', async (e) => {
  const texte = $('#maj-texte');
  e.target.classList.add('chargement');
  try {
    const r = await invoke('maj_verifier');
    texte.className = 'discret';
    texte.textContent = r.disponible ? `Version ${r.disponible} disponible (tu as la ${r.actuelle}).` : `Tu as la dernière version (${r.actuelle}).`;
    $('#btn-maj-installer').hidden = !r.disponible;
  } catch (err) {
    texte.className = 'alerte';
    texte.textContent = String(err);
  } finally {
    e.target.classList.remove('chargement');
  }
});

$('#btn-maj-installer').addEventListener('click', async (e) => {
  toast("Téléchargement de la mise à jour… L'app va redémarrer.", 10000);
  await appel('maj_installer', {}, e.target);
});

/* ---------- Consommation de l'app ---------- */

async function majConso() {
  if (document.hidden) return;
  try {
    const c = await invoke('conso');
    const total = c.app_mo + c.interface_mo;
    $('#conso').textContent = `${total.toFixed(0)} Mo · ${c.cpu.toFixed(1)} % CPU`;
    $('#conso').title = `Moteur : ${c.app_mo.toFixed(1)} Mo · Interface : ${c.interface_mo.toFixed(0)} Mo${c.clips_mo ? ` · Enregistrement des clips (pas compté) : ${c.clips_mo.toFixed(0)} Mo` : ''}`;
  } catch {}
}


/* ---------- Assistant de premier lancement ---------- */

const assistant = { etape: 0, clips: true, auto: true, suivi: false, autres: false, demarrage: true, fini: false };

const ETAPES_ASSISTANT = [
  {
    html: () => `<img class="assistant-logo" src="logo.png" alt="" width="96" height="96"><h2 id="assistant-titre">Bienvenue dans R6 Cagoule</h2>
      <p>Tes clips, tes stats et ton coach.</p>
      <button class="${codeSauvegardeLocal() ? 'principal' : 'discret-btn'} assistant-restaurer" id="assistant-restaurer">
        ${codeSauvegardeLocal() ? 'Récupérer mes réglages sauvegardés' : 'J\'ai un code de sauvegarde'}</button>`,
  },
  {
    html: () => `<h2 id="assistant-titre">Tu veux quoi ?</h2>
      <div class="interrupteurs">
        ${bascule('clips', 'Enregistrer mes parties', `${esc(reglages.clips_touche?.nom || 'F8')} garde ce qui vient de se passer.`)}
        ${bascule('auto', 'Garder mes multi-kills tout seul', 'Les 3K, 4K et ACE deviennent des clips à la fin de la manche.')}
        ${bascule('suivi', 'Suivre mes parties', `Rangs des joueurs, dégâts de fin de manche et tableau avec ${esc(toucheTableau())}.`)}
        ${bascule('autres', 'Enregistrer aussi mes autres jeux', '')}
        ${bascule('demarrage', 'Lancer avec Windows', 'Il reste discret : quelques Mo de mémoire.')}
      </div>`,
  },
  { html: () => `<h2 id="assistant-titre">On y va</h2><ul id="assistant-progression" class="etapes assistant-progression"></ul><p id="assistant-fin" class="discret"></p>` },
];

const bascule = (champ, titre, texte) =>
  `<label class="bascule"><input type="checkbox" data-champ="${champ}" ${assistant[champ] ? 'checked' : ''}><span></span><div>${titre}${texte ? `<div class="discret petit-texte">${texte}</div>` : ''}</div></label>`;

function afficherAssistant() {
  const n = ETAPES_ASSISTANT.length, derniere = assistant.etape === n - 1;
  $('#assistant-etape').innerHTML = ETAPES_ASSISTANT[assistant.etape].html();
  $('.assistant-points').innerHTML = ETAPES_ASSISTANT.map((_, i) => `<span class="${i <= assistant.etape ? 'actif' : ''}"></span>`).join('');
  $('#assistant-passer').hidden = derniere;
  $('#assistant-retour').hidden = assistant.etape === 0 || derniere;
  $('#assistant-suivant').textContent = derniere ? 'Terminer' : assistant.etape === 0 ? 'Commencer' : 'Installer';
  $('#assistant-suivant').disabled = derniere && !assistant.fini;
}

async function ouvrirAssistant() {
  Object.assign(assistant, { etape: 0, fini: false });
  // Relancé plus tard : on part des réglages actuels
  if (reglages.assistant_fait) Object.assign(assistant, { clips: reglages.clips, auto: reglages.clips_auto, suivi: reglages.tracker_r6, autres: reglages.autres_jeux, demarrage: $('#demarrage-auto').checked });
  $('#assistant').hidden = false;
  afficherAssistant();
}
$('#btn-assistant').addEventListener('click', ouvrirAssistant);
$('#assistant-etape').addEventListener('click', (e) => {
  if (e.target.closest('#assistant-restaurer')) restaurerSauvegarde({ assistant: true });
});
$('#assistant-etape').addEventListener('change', (e) => {
  if (e.target.dataset.champ) assistant[e.target.dataset.champ] = e.target.checked;
});

async function terminerAssistant() {
  reglages.assistant_fait = true;
  await sauverReglages().catch(() => {});
  $('#assistant').hidden = true;
  if ($('#page-accueil').classList.contains('actif')) chargerTableau();
}
$('#assistant-passer').addEventListener('click', terminerAssistant);
$('#assistant-retour').addEventListener('click', () => {
  assistant.etape--;
  afficherAssistant();
});
$('#assistant-suivant').addEventListener('click', () => {
  if (assistant.etape === ETAPES_ASSISTANT.length - 1) return terminerAssistant();
  assistant.etape++;
  afficherAssistant();
  if (assistant.etape === ETAPES_ASSISTANT.length - 1) executerAssistant();
});

async function executerAssistant() {
  const liste = $('#assistant-progression');
  const etape = async (nom, f) => {
    const li = document.createElement('li');
    li.innerHTML = `<span class="icone"></span>${esc(nom)}`;
    liste.append(li);
    try {
      const detail = await f();
      li.classList.add('fait');
      if (detail) li.insertAdjacentHTML('beforeend', ` <span class="discret">— ${esc(detail)}</span>`);
    } catch (err) {
      li.classList.add('echec');
      li.insertAdjacentHTML('beforeend', ` <span class="discret">— ${esc(String(err))}</span>`);
    }
  };
  if (assistant.clips) await etape('Enregistreur de clips', async () => {
    clipsEtat = await invoke('clips_etat');
    if (!clipsEtat?.installe) await invoke('clips_installer');
    clipsEtat = await invoke('clips_etat');
  });
  await etape('Tes réglages', async () => {
    const suivi = assistant.suivi;
    Object.assign(reglages, { clips_auto: assistant.auto, tracker_r6: suivi, tableau_r6: suivi, degats_fin_manche: suivi, autres_jeux: assistant.autres });
    await invoke('reglages_set', { reglages });
    const actif = assistant.clips && !!clipsEtat?.installe;
    await invoke('clips_regler', { actif, dureeS: reglages.clips_duree_s, touche: reglages.clips_touche });
    reglages.clips = actif;
    afficherReglages();
  });
  if (assistant.autres) await etape('Recherche de tes jeux', async () => {
    const jeux = await nouveauxJeux();
    for (const j of jeux) profils.push({ nom: j.nom, exes: j.exes, actif: true });
    if (jeux.length) await invoke('profils_set', { profils });
    await lireVignettes();
    return jeux.length ? `${jeux.length} ajouté${jeux.length > 1 ? 's' : ''}` : 'déjà tous dans la liste';
  });
  await etape(assistant.demarrage ? 'Lancement avec Windows' : 'Pas de lancement avec Windows', async () => {
    await invoke('demarrage_auto_set', { actif: assistant.demarrage });
    $('#demarrage-auto').checked = assistant.demarrage;
  });
  assistant.fini = true;
  $('#assistant-fin').innerHTML = 'Dernière chose, dans Rainbow Six : <strong>Options → Général → Match Replay</strong> doit être activé.';
  $('#assistant-suivant').disabled = false;
}

// Compte Ubisoft des rangs : les identifiants partent dans le Gestionnaire d'identification de Windows, jamais ici
function afficherUbisoft() {
  const pseudo = reglages.ubisoft_pseudo;
  $('#ubisoft-connecte').hidden = !pseudo;
  $('#ubisoft-formulaire').hidden = !!pseudo;
  $('#ubisoft-etat').textContent = pseudo
    ? `Ton compte ${pseudo} sert aux stats à la place du serveur R6 Cagoule.`
    : 'Les rangs viennent du serveur R6 Cagoule : rien à faire. Facultatif : ton propre compte Ubisoft (sans double authentification).';
}

$('#btn-ubisoft-connecter').addEventListener('click', async (e) => {
  const email = $('#ubisoft-email').value.trim(), motDePasse = $('#ubisoft-mdp').value;
  if (!email || !motDePasse) return toast('E-mail et mot de passe du compte Ubisoft.');
  e.target.disabled = true;
  try {
    const pseudo = await invoke('ubisoft_connecter', { email, motDePasse });
    reglages.ubisoft_pseudo = pseudo || 'Compte Ubisoft';
    $('#ubisoft-mdp').value = '';
    toast(`Connecté à Ubisoft${pseudo ? ' : ' + pseudo : ''}`);
  } catch (err) {
    toast(String(err), 7000);
  } finally {
    e.target.disabled = false;
    afficherUbisoft();
  }
});
$('#ubisoft-mdp').addEventListener('keydown', (e) => e.key === 'Enter' && $('#btn-ubisoft-connecter').click());

$('#btn-ubisoft-deconnecter').addEventListener('click', async () => {
  await invoke('ubisoft_deconnecter');
  reglages.ubisoft_pseudo = null;
  afficherUbisoft();
  toast('Compte Ubisoft déconnecté');
});


/* ---------- Démarrage ---------- */

async function init() {
  const debutSplash = performance.now();
  const etape = (f, t) => window.splashEtape?.(f, t);
  etape(0.15, 'Connexion au moteur…');
  try {
    etat = await appel('etat_app');
    etape(0.45, 'Lecture de tes parties…');
    $('#version').textContent = `Version ${etat.version}`;
    $('#maj-texte').textContent = `Version installée : ${etat.version}.`;
    accueil.jeu = etat.jeu || null;
    [profils, reglages] = await Promise.all([appel('profils_get'), appel('reglages_get')]);
    etape(0.8, 'Préparation des maps…');
    await lireVignettes();
    afficherReglages();
    afficherConflit();
    chargerTableau();
    setTimeout(verifierCle, 5000);
    setTimeout(verifierPleinEcran, 1500);
    invoke('demarrage_auto_get').then((v) => ($('#demarrage-auto').checked = v)).catch(() => {});
  } finally {
    // L'intro reste au moins 2 s, le temps de son animation (un clic la passe)
    etape(1, 'Prêt');
    const reste = (matchMedia('(prefers-reduced-motion: reduce)').matches ? 600 : 2000) - (performance.now() - debutSplash);
    let fini = false;
    const finir = () => {
      if (fini) return;
      fini = true;
      $('#splash').classList.add('fini');
      document.body.classList.add('entree');
      setTimeout(() => $('#splash')?.remove(), 750);
      setTimeout(() => document.body.classList.remove('entree'), 1400);
    };
    $('#splash').addEventListener('click', finir);
    setTimeout(finir, Math.max(0, reste));
  }
  majConso();
  setInterval(majConso, 5000);
  // Première installation ou reprise de FPS Cagoule : pas de nouveautés à montrer, mais la version est notée
  if (!reglages.assistant_fait || etat.repris) memoriserLocal('versionVue', etat.version);
  if (!reglages.assistant_fait) return setTimeout(ouvrirAssistant, 1300);
  if (etat.repris) setTimeout(montrerReprise, 2300);
  else setTimeout(montrerNouveautes, 2400);
  setTimeout(verifierSauvegarde, 6000);
  // Jaquettes manquantes des autres jeux (dossiers de la galerie de clips)
  if (reglages.autres_jeux) setTimeout(() => invoke('jeux_images_chercher').then((l) => l && (vignettes = new Map(l.map((c) => [c.nom, c])))).catch(() => {}), 8000);
}

/* ---------- Nouveautés après une mise à jour ---------- */

const ICONES_NOUVEAUTES = {
  cube: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3l8 4.5v9L12 21l-8-4.5v-9z"/><path d="M4 7.5l8 4.5 8-4.5M12 12v9"/></svg>',
  recherche: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="6.5"/><path d="M20 20l-4.2-4.2"/></svg>',
  sauvegarde: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 18a4 4 0 0 1-.6-7.96A6 6 0 0 1 18 9a4.5 4.5 0 0 1-.5 9z"/><path d="M12 16v-5M9.5 13.5 12 11l2.5 2.5"/></svg>',
  duo: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="9" cy="8" r="3"/><circle cx="16.5" cy="9" r="2.5"/><path d="M3.5 19a5.5 5.5 0 0 1 11 0M14 14.5a4.5 4.5 0 0 1 6.5 4.5"/></svg>',
  jouer: JOUER,
  courbe: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 17l5-6 4 3 5-7 4 4"/><path d="M3 21h18"/></svg>',
  chaud: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M10 14.5V5a2 2 0 1 1 4 0v9.5a4 4 0 1 1-4 0z"/><path d="M12 9v7"/></svg>',
  discord: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 7.5c3-1.5 7-1.5 10 0l1.5 9c-1.5 1.3-3 2-4.5 2l-.8-1.6M7 7.5 5.5 16.5c1.5 1.3 3 2 4.5 2l.8-1.6M8.5 15c2.3 1 4.7 1 7 0"/><circle cx="9.5" cy="12" r="1"/><circle cx="14.5" cy="12" r="1"/></svg>',
  reglages: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h10M18 7h2M4 17h4M12 17h8"/><circle cx="16" cy="7" r="2"/><circle cx="10" cy="17" r="2"/></svg>',
  clips: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="6" width="13" height="12" rx="2"/><path d="M16 10.5l5-3v9l-5-3z"/></svg>',
  montage: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="6" cy="6" r="3"/><circle cx="6" cy="18" r="3"/><path d="M8.1 8.1 20 20M8.1 15.9 20 4"/></svg>',
  dossier: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/></svg>',
};

// Par version, les plus récentes d'abord : { icone, titre, texte }
const NOUVEAUTES = {
  '1.119.0': [
    { icone: 'recherche', titre: 'L\'image de R6 se coupe ? Un bouton pour ça', texte: 'Si un réglage de Windows empêche le tableau de s\'afficher par-dessus le jeu, l\'accueil le dit et le corrige. R6 reste en plein écran.' },
    { icone: 'courbe', titre: 'Le jeu garde la main', texte: 'Le tableau ne peut plus prendre la place de R6 en s\'ouvrant.' },
  ],
  '1.118.2': [
    { icone: 'courbe', titre: 'Le tableau se remplit même suivi coupé', texte: 'Joueurs, kills et score s\'affichent après chaque manche, quels que soient tes réglages. Les stats ne peuvent plus retarder un clip.' },
    { icone: 'recherche', titre: 'Le journal dit si le suivi est activé', texte: 'Au début de la partie et à chaque changement, dans Clips → Journal.' },
  ],
  '1.118.1': [
    { icone: 'courbe', titre: 'Le tracker en jeu ne reste plus vide', texte: 'Joueurs, kills, score et rangs s\'affichent dès que la manche est lue. Les dégâts s\'ajoutent juste après, sans bloquer le reste.' },
    { icone: 'recherche', titre: 'Un tableau vide dit pourquoi', texte: 'Replay introuvable, désactivé ou illisible : la raison est écrite dans la fenêtre et dans Clips → Journal.' },
  ],
  '1.118.0': [
    { icone: 'recherche', titre: 'Le site probable, tout de suite', texte: 'Il marche dès ta première partie sur 12 maps, sans attendre que tes propres manches soient connues.' },
  ],
  '1.117.0': [
    { icone: 'recherche', titre: 'Les sites sur ton iPhone', texte: 'R6 Cagoule peut envoyer à Deck Cagoule le site probable des adversaires et ton meilleur site à défendre.' },
  ],
  '1.116.1': [
    { icone: 'recherche', titre: 'Début de partie plus propre', texte: 'Le scoreboard n\'affiche plus de case de manche vide avant la première manche.' },
  ],
  '1.116.0': [
    { icone: 'recherche', titre: 'Le site probable', texte: 'Quand tu attaques, le scoreboard en jeu devine le site que les adversaires vont défendre. Sur tes parties, c\'est juste 8 fois sur 10.' },
  ],
  '1.115.4': [
    { icone: 'courbe', titre: 'Le jeu d\'abord', texte: 'À la fin d\'une manche, la lecture du replay laisse toujours passer Rainbow Six avant elle.' },
  ],
  '1.115.3': [
    { icone: 'courbe', titre: 'Moins à faire défiler', texte: 'Ton rang, ton KD et tes victoires tiennent sur une ligne : le contenu de chaque onglet du Tracker remonte à l\'écran.' },
  ],
  '1.115.2': [
    { icone: 'courbe', titre: 'La bonne arme au bon agent', texte: 'Dans le tracker en jeu, l\'arme affichée est celle de l\'agent de la dernière manche, et les dégâts sont ceux de toute la partie.' },
  ],
  '1.115.1': [
    { icone: 'recherche', titre: 'De vrais bons agents', texte: '« Tes meilleurs ici » ne propose plus un agent avec lequel tu fais moins bien que d\'habitude.' },
  ],
  '1.115.0': [
    { icone: 'recherche', titre: 'Par où ils arrivent', texte: 'Quand tu défends, le scoreboard en jeu montre les lieux d\'arrivée choisis par les attaquants adverses depuis le début de la partie.' },
  ],
  '1.114.0': [
    { icone: 'cube', titre: 'Le bon site à défendre', texte: 'Le coach repère le site qui te réussit le plus en défense, ou celui à éviter, dès que l\'écart est net.' },
  ],
  '1.113.0': [
    { icone: 'recherche', titre: 'Où ils ne seront pas', texte: 'Quand tu attaques, le scoreboard en jeu dit quels sites les adversaires ne peuvent plus défendre : ceux qu\'ils viennent de gagner.' },
  ],
  '1.112.2': [
    { icone: 'courbe', titre: 'Encore plus légère en jeu', texte: 'Lire une manche demande trois fois moins de calcul au processeur : le scoreboard arrive plus vite et le jeu est moins dérangé.' },
  ],
  '1.112.1': [
    { icone: 'recherche', titre: 'Le site dans tes clips', texte: 'La fiche des nouveaux clips dit quel site était joué, et la recherche le connaît : tape « kitchen » ou « archives ».' },
  ],
  '1.112.0': [
    { icone: 'cube', titre: 'Tes résultats par site', texte: 'Dans le Tracker, chaque map montre tes manches gagnées et perdues site par site. En jeu, le scoreboard te propose le meilleur site à défendre.' },
  ],
  '1.111.0': [
    { icone: 'duo', titre: 'Avance et remontées', texte: 'Le tracker compte les manches gagnées quand vous êtes deux de plus ou deux de moins, et signale les remontées et les avances perdues.' },
  ],
  '1.110.0': [
    { icone: 'duo', titre: 'La situation à chaque kill', texte: 'À côté d\'un clip, le kill feed montre combien il restait de joueurs de chaque côté : 4v3, 2v1…' },
  ],
  '1.109.0': [
    { icone: 'courbe', titre: 'Un objectif par semaine', texte: 'À l\'accueil, sous « Cette semaine » : ton point faible du moment, à améliorer d\'ici dimanche. Il change chaque lundi.' },
  ],
  '1.108.1': [
    { icone: 'courbe', titre: 'Des conseils plus justes', texte: 'Tes morts en rechargeant sont comparées à celles des autres joueurs avant d\'en faire un reproche.' },
  ],
  '1.108.0': [
    { icone: 'jouer', titre: 'Le bilan de la partie, en jeu', texte: 'À la fin, le scoreboard résume ta partie : clutch, premiers kills, meilleure arme, et ce qui t\'a coûté des manches.' },
  ],
  '1.107.0': [
    { icone: 'recherche', titre: 'Ce qu\'il faut retenir', texte: 'Ouvre une partie dans l\'Historique : ses points forts en vert, ce qui t\'a coûté des manches en rouge.' },
  ],
  '1.106.0': [
    { icone: 'jouer', titre: 'Tes ouvertures en clip', texte: 'Un clip qui contient le premier kill de la manche l\'indique sous son titre, et un filtre les rassemble.' },
  ],
  '1.105.1': [
    { icone: 'recherche', titre: 'Carte plus propre', texte: 'Dans Tracker → Maps, les bords de la photo se fondent dans la page.' },
  ],
  '1.105.0': [
    { icone: 'jouer', titre: 'Ce que vaut ton premier kill', texte: 'Sous « Premier sang » : la part de manches gagnées quand tu ouvres, et quand tu tombes en premier.' },
  ],
  '1.104.0': [
    { icone: 'courbe', titre: 'Toi face à la moyenne', texte: 'Ton impact affiche la moyenne des autres joueurs sous chaque chiffre, et les conseils ne sortent que si tu t\'en écartes vraiment.' },
  ],
  '1.103.0': [
    { icone: 'cube', titre: 'La map à bannir', texte: 'Quand une partie se termine, le scoreboard en jeu rappelle ta pire map, juste à temps pour les bans de la suivante.' },
  ],
  '1.102.2': [
    { icone: 'jouer', titre: 'Fiche joueur en jeu', texte: 'Ses trois rangs tiennent sur une ligne, et le bouton vers le tracker reste toujours visible.' },
  ],
  '1.102.1': [
    { icone: 'recherche', titre: 'Des kills plus justes', texte: 'Le détail de tes manches compte les kills comme le jeu : pour celui qui met l\'adversaire à terre, pas pour celui qui l\'achève.' },
  ],
  '1.102.0': [
    { icone: 'recherche', titre: 'Record battu', texte: 'À la fin d\'une partie, le scoreboard en jeu te dit si tu viens de battre ton record de kills ou de dégâts.' },
  ],
  '1.101.0': [
    { icone: 'recherche', titre: 'Retrouver une partie', texte: 'Tracker → Historique : filtre par victoires, défaites, MVP, map, ou par joueur croisé.' },
  ],
  '1.100.1': [
    { icone: 'recherche', titre: 'Tracker entier sur petit écran', texte: 'En jeu, la fiche du joueur n\'est plus coupée quand Windows agrandit l\'affichage (125 ou 150 %).' },
  ],
  '1.100.0': [
    { icone: 'recherche', titre: 'Un joueur quitte ?', texte: 'Il est marqué « Parti » dans le tableau en jeu, et le tracker garde son rang et ses saisons.' },
  ],
  '1.99.0': [
    { icone: 'recherche', titre: 'Tes anciennes parties complétées', texte: 'Les parties dont les replays sont encore sur ton PC reçoivent leur scoreboard, et tes kills et dégâts s\'ils manquaient. Ça se fait seul quand tu ouvres le Tracker, hors partie.' },
  ],
  '1.98.1': [
    { icone: 'recherche', titre: 'Scoreboards sans doublon', texte: 'Un joueur qui quitte la partie n\'apparaît plus deux fois dans le scoreboard gardé.' },
  ],
  '1.98.0': [
    { icone: 'recherche', titre: 'La fin de partie en jeu', texte: 'Quand la partie est finie, le scoreboard affiche le MVP et le bilan de ta soirée.' },
  ],
  '1.97.0': [
    { icone: 'jouer', titre: 'Tes plus beaux clips d\'abord', texte: 'Page Clips : range-les par plus belle action, kill le plus loin ou nombre de têtes, au lieu de la date.' },
  ],
  '1.96.0': [
    { icone: 'recherche', titre: 'Quelle équipe est la plus forte ?', texte: 'En partie, le tracker montre le rang moyen et le KD moyen de chaque équipe, à côté de son nom.' },
  ],
  '1.95.0': [
    { icone: 'recherche', titre: 'Tes parties en MVP', texte: 'Un badge doré marque les parties où tu as fait le plus de kills des dix joueurs, à l\'accueil et dans l\'historique.' },
    { icone: 'jouer', titre: 'Ta session pour le téléphone', texte: 'R6 Cagoule peut donner à Deck Cagoule le bilan de ta soirée : victoires, KD et parties.' },
  ],
  '1.94.0': [
    { icone: 'duo', titre: 'Ta place dans l\'équipe', texte: 'Tracker → Potes : combien de fois tu finis premier, tes MVP, ta part des kills, et le KD de tes coéquipiers quand ils jouent avec toi. Après 3 parties jouées avec l\'app ouverte.' },
  ],
  '1.93.0': [
    { icone: 'recherche', titre: 'Ce qu\'il avait fait contre toi', texte: 'Quand tu recroises quelqu\'un, le tracker montre son score dans vos parties d\'avant. Dans l\'app, un clic ouvre la partie.' },
  ],
  '1.92.0': [
    { icone: 'recherche', titre: 'Le scoreboard de chaque partie', texte: 'Tracker → Historique : ouvre une partie pour revoir les 10 joueurs, avec leurs agents, kills, dégâts et le MVP. À partir de tes prochaines parties.' },
  ],
  '1.91.0': [
    { icone: 'recherche', titre: 'Les agents des autres joueurs', texte: 'Cherche un joueur dans le tracker : tu vois ses agents de la saison, avec son meilleur et son point faible dans chaque camp.' },
  ],
  '1.90.1': [
    { icone: 'jouer', titre: 'Clips annoncés sur le téléphone', texte: 'R6 Cagoule prévient Deck Cagoule quand un clip est gardé, y compris un multi-kill automatique.' },
  ],
  '1.90.0': [
    { icone: 'recherche', titre: 'Qui bannir ?', texte: 'Dans le tracker en jeu, en bas à droite : l\'agent le plus dangereux de l\'équipe d\'en face, en défense et en attaque, d\'après ce qu\'ils jouent cette saison.' },
  ],
  '1.89.0': [
    { icone: 'jouer', titre: 'Prêt pour ton téléphone', texte: 'R6 Cagoule sait donner le tracker et le bouton Clip à Deck Cagoule, l\'app en préparation qui fera de ton iPhone un deuxième écran de jeu.' },
  ],
  '1.88.0': [
    { icone: 'recherche', titre: 'Tes agents de la saison', texte: 'Tracker → Opérateurs : manches gagnées, KD et headshots avec chacun, sur toutes tes parties. Tu vois lequel te fait gagner et lequel te coûte cher.' },
    { icone: 'jouer', titre: 'Clips du serveur plus rapides', texte: 'Tes favoris et tes derniers clips sont aussi gardés sur ton PC, dans la limite choisie dans les réglages des clips. Les copies se font hors des parties.' },
  ],
  '1.87.0': [
    { icone: 'jouer', titre: 'Leurs agents préférés', texte: 'Dans le tracker en jeu, tout à droite : les 2 agents que chaque joueur joue le plus cette saison, en défense et en attaque. Nombre de manches et KD au survol.' },
  ],
  '1.86.0': [
    { icone: 'jouer', titre: 'Page Clips plus rapide', texte: 'Tes clips s’affichent dès l’ouverture, même s’ils sont sur un serveur. Recherche et filtres répondent sans bloquer l’app.' },
  ],
  '1.85.0': [
    { icone: 'jouer', titre: 'Un tracker plus rapide', texte: 'Chaque joueur s’affiche dès que ses stats arrivent. Ceux déjà vus cette saison montrent tout de suite leur dernier rang, en pâle, puis il se met à jour.' },
    { icone: 'recherche', titre: 'Pseudos cachés', texte: 'Un « ? » avec une bulle, au lieu d’une attente sans fin.' },
  ],
  '1.84.1': [
    { icone: 'recherche', titre: 'Deux duos, deux couleurs', texte: 'Deux duos d’une même équipe ne sont plus confondus avec un groupe de 4 s’ils se sont déjà croisés.' },
  ],
  '1.84.0': [
    { icone: 'recherche', titre: 'Qui joue ensemble', texte: 'En jeu, une couleur par groupe à gauche des joueurs, chez toi comme en face. La bulle dit avec qui et combien de parties.' },
    { icone: 'jouer', titre: 'En feu, en forme, en chute', texte: 'Une étiquette sur les joueurs qui enchaînent les victoires ou les défaites en classé.' },
  ],
  '1.83.0': [
    { icone: 'jouer', titre: 'Tes clips en un coup d’œil', texte: 'Sur chaque clip : arme, têtes, kill le plus loin et score de la manche. Les clutchs ont leur badge.' },
    { icone: 'recherche', titre: 'Retrouver un clip', texte: 'Par arme, par clutch, ou en tapant le pseudo d’un joueur que tu as tué.' },
  ],
  '1.82.0': [
    { icone: 'recherche', titre: 'Quelle arme prendre', texte: 'Pour chaque agent joué avec plusieurs armes : tes dégâts par manche avec chacune, et celle qui te réussit le mieux.' },
  ],
  '1.81.0': [
    { icone: 'recherche', titre: 'Les vrais logos des Champions classés', texte: 'Le numéro dans sa bande noire, comme dans le jeu : un logo pour le Ranked 3.0, un pour les saisons d’avant.' },
  ],
  '1.80.0': [
    { icone: 'recherche', titre: 'Des rangs plus grands', texte: 'Logos de rang agrandis dans le scoreboard, le tracker en jeu et le profil ; numéro des Champions plus discret.' },
  ],
  '1.79.0': [
    { icone: 'recherche', titre: 'Les Légendes', texte: 'Division Légende : place si elle est connue, points, KD et victoires, saison par saison.' },
    { icone: 'recherche', titre: 'La place des Champions', texte: 'Le numéro d’un Champion est écrit dans son logo, saison par saison. Les rangs se lisent à l’image, leur nom au survol.' },
  ],
  '1.78.0': [
    { icone: 'recherche', titre: 'La place des Champions', texte: 'Première version : corrigée dans la 1.79.0.' },
  ],
  '1.77.0': [
    { icone: 'recherche', titre: 'Toutes ses saisons', texte: 'Dans le tracker en jeu : le rang, le pic, le KD et les victoires d’un joueur, saison par saison. Molette pour remonter.' },
  ],
  '1.76.0': [
    { icone: 'recherche', titre: 'La souris dans le tracker', texte: 'Tableau ouvert en jeu : clic molette pour prendre la souris, clic sur un joueur pour voir son tracker, clic molette pour revenir au jeu.' },
  ],
  '1.75.0': [
    { icone: 'recherche', titre: 'Les armes en jeu', texte: 'Sous chaque nom du scoreboard et du tracker : l’arme du joueur dans cette partie.' },
    { icone: 'recherche', titre: 'Cette partie', texte: 'Dans la fiche d’un joueur : ses opérateurs, ses armes, ses kills et ses dégâts par manche.' },
  ],
  '1.74.0': [
    { icone: 'recherche', titre: 'Toutes les armes reconnues', texte: 'L’arme de chaque joueur est lue dans le replay : la tienne, celle de tes coéquipiers et celle qui t’a tué.' },
    { icone: 'jouer', titre: 'Le détail de tes kills', texte: 'À côté du clip : arme, distance, balles tirées, PV qu’il te restait, et si l’autre rechargeait. Tes anciens clips en profitent aussi.' },
    { icone: 'recherche', titre: 'Tes armes', texte: 'Dans le tracker : kills, morts, têtes et dégâts avec chaque arme, et celles qui te tuent le plus.' },
  ],
  '1.73.0': [
    { icone: 'recherche', titre: 'Plus légère', texte: 'La 3D des replays est partie : Rainbow Six le fait déjà mieux. L’app se concentre sur ton tracker, ton coach et tes clips.' },
    { icone: 'recherche', titre: 'Où ça se joue', texte: 'Tes kills et tes morts sur le vrai plan de chaque map, étage par étage. Clique sur un rond pour voir d’où ça tirait.' },
    { icone: 'jouer', titre: 'Tes rounds en vidéo', texte: 'Si tu gardes tes rounds, ils se revoient depuis l’historique du tracker.' },
  ],
  '1.71.1': [
    { icone: 'jouer', titre: 'Par ses yeux, comme dans le jeu', texte: 'En 3D, clique sur un joueur : bandeau des opérateurs, PV, posture, boussole, fil des kills et « 4 VS 2 », placés comme dans R6. Clique dans le bandeau pour changer de joueur.' },
    { icone: 'cube', titre: 'Chaque map a son ambiance', texte: 'Pierre, brique, béton, boiseries, poutres et lumières chaudes : les couleurs des 14 maps sont relevées sur de vraies parties.' },
    { icone: 'recherche', titre: 'Un vrai viseur', texte: 'Viseur holographique avec son réticule vert quand le joueur vise, et des gants sur l’arme.' },
  ],
  '1.70.0': [
    { icone: 'reglages', titre: 'Tab pour le scoreboard', texte: 'Tab et les boutons de côté de la souris marchent pour le scoreboard et le tracker : maintiens pour voir, relâche pour fermer. Le jeu reçoit toujours la touche.' },
  ],
  '1.69.0': [
    { icone: 'courbe', titre: 'Le tracker, en pleine partie', texte: 'Une deuxième touche (F7 au départ) : le KD des 10 joueurs saison par saison, et la fiche complète de celui que tu choisis.' },
    { icone: 'reglages', titre: 'Une touche pour chacun', texte: 'Scoreboard et tracker ont chacun leur touche, à changer quand tu veux dans Réglages › Rainbow Six.' },
  ],
  '1.68.0': [
    { icone: 'reglages', titre: 'Ta touche pour le tableau en jeu', texte: 'Réglages › Rainbow Six : clique sur « Ctrl + X » et appuie sur la touche que tu veux. Ça marche même en pleine partie.' },
  ],
  '1.67.0': [
    { icone: 'courbe', titre: 'Moins de mémoire utilisée', texte: 'La map 3D de l’accueil est bien plus légère, et elle rend sa mémoire quand la fenêtre est réduite.' },
    { icone: 'cube', titre: 'Des meubles en relief', texte: 'Tables, comptoirs, lits et caisses sont dessinés à leur vraie place sur les 14 maps, en 3D et par les yeux d’un joueur.' },
  ],
  '1.66.0': [
    { icone: 'courbe', titre: 'Ton historique, jour par jour', texte: 'Victoires, défaites, KD et points gagnés : le bilan de chaque journée est au-dessus de ses parties.' },
  ],
  '1.65.0': [
    { icone: 'clips', titre: 'Tes clips, tout de suite', texte: 'Plus de dossiers à ouvrir : ils sont rangés par jour, avec l’opérateur et la map.' },
  ],
  '1.64.0': [
    { icone: 'courbe', titre: 'Tué par quoi ?', texte: 'C4, piège, gaz, grenade : le gadget s’affiche dans les kills en 3D, dans tes clips et dans « Mes morts ».' },
    { icone: 'courbe', titre: 'Kills et morts au gadget', texte: 'Tracker → Tes duels : comptés à part. Ils ne faussent plus tes duels ni ta visée.' },
    { icone: 'courbe', titre: 'Dégâts d’explosion au bon joueur', texte: 'Ils vont à celui qui a posé ou lancé le gadget, plus à celui qui te visait par hasard.' },
  ],
  '1.63.0': [
    { icone: 'cube', titre: 'C4, pièges et mines explosent', texte: 'À l’instant exact du replay. Un gadget détruit ou ramassé disparaît sans exploser.' },
    { icone: 'cube', titre: 'Murs ouverts au bon moment', texte: 'Thermite, Hibana, Ash, Kali et les autres : l’heure est lue, plus estimée. Une charge détruite n’ouvre plus le mur.' },
    { icone: 'cube', titre: 'Grenades interceptées', texte: 'L’ADS de Jäger et le Mag-NET de Wamai : tu vois quelle grenade a été arrêtée, et où.' },
  ],
  '1.62.0': [
    { icone: 'recherche', titre: 'Dégâts du gaz et du feu', texte: 'Ils comptent enfin pour Smoke, Tachanka ou Capitão, et plus pour celui qui te regardait.' },
    { icone: 'cube', titre: 'Coastline à ciel ouvert', texte: 'La cour centrale n’a plus de plafond : on voit le ciel d’en bas, et le sol d’en haut.' },
  ],
  '1.61.0': [
    { icone: 'cube', titre: 'Gaz, feu et essaims en 3D', texte: 'Smoke, Tachanka, Capitão et Grim : l’effet apparaît quand il s’est déclenché, dure le bon temps et s’arrête aux murs.' },
    { icone: 'recherche', titre: 'Tirs attribués de façon stable', texte: 'Dans quelques manches, une arme pouvait changer de joueur d’une lecture à l’autre.' },
  ],
  '1.60.0': [
    { icone: 'cube', titre: 'De vrais toits', texte: 'Par les yeux d’un attaquant sur le toit, tu vois le toit, et plus l’intérieur des pièces.' },
    { icone: 'cube', titre: 'Dehors plus propre', texte: 'La bande noire au pied des bâtiments a disparu : terrain au sol, béton sur les passerelles.' },
  ],
  '1.59.0': [
    { icone: 'recherche', titre: 'Bilan de tes morts', texte: '« Mes morts » commence par une ligne : combien dans ton dos, sur ton côté ou sans riposte.' },
    { icone: 'cube', titre: 'Grenades gardées en main', texte: 'Lancées longtemps après avoir été sorties, elles explosent maintenant au bon moment en 3D.' },
  ],
  '1.58.0': [
    { icone: 'cube', titre: 'Sols plus nets', texte: 'Par les yeux d’un joueur, tapis, dalles et taches ont de vrais bords au lieu d’un flou.' },
  ],
  '1.57.0': [
    { icone: 'jouer', titre: 'Bruits de pas', texte: 'En 3D, par les yeux d’un joueur, tu entends les autres arriver, du bon côté. Les pas sont déduits des déplacements : marcher lentement ne s’entend presque pas.' },
  ],
  '1.56.0': [
    { icone: 'cube', titre: 'Murs plus réalistes', texte: 'Par les yeux d’un joueur, les murs des pièces très claires ne sont plus tout blancs : on voit le plâtre.' },
  ],
  '1.55.0': [
    { icone: 'recherche', titre: 'Toujours mort au même endroit ?', texte: 'Tracker, onglet Maps : choisis une colonne, puis « Revoir en 3D ». Tes morts ou tes kills à cet endroit s’enchaînent, même venus de parties différentes.' },
  ],
  '1.54.0': [
    { icone: 'recherche', titre: 'Comment tu es mort', texte: 'La fenêtre de fin de manche le dit tout de suite : qui, à quelle distance, dans ton dos ou face à toi, et si tu as pu riposter.' },
  ],
  '1.53.0': [
    { icone: 'jouer', titre: 'Mes morts', texte: 'Dans le lecteur 3D, toutes tes morts de la partie s’enchaînent, vues par ton tueur : distance, dans ton dos ou face à toi, et si tu as tiré.' },
  ],
  '1.52.0': [
    { icone: 'cube', titre: 'Les grenades volent', texte: 'Grenades, C4 et gadgets lancés suivent leur vrai trajet en 3D. L’heure d’explosion vient du replay ; pour les grenades à fragmentation, c’est une estimation.' },
    { icone: 'recherche', titre: 'Gadgets à leur vraie place', texte: 'Certains C4, barrières de Kiba et miroirs noirs s’affichaient au milieu de la map.' },
    { icone: 'chaud', titre: 'Éclairs', texte: 'Les grenades incapacitantes et IEM font un éclair au bon endroit.' },
  ],
  '1.51.0': [
    { icone: 'cube', titre: 'Fumigènes en 3D', texte: 'Le nuage se forme après le lancer, remplit la pièce, s’arrête aux murs et se dissipe après 10 secondes.' },
  ],
  '1.50.0': [
    { icone: 'clips', titre: 'Clips auto des exploits', texte: 'Réglages → Clips → « Exploits » : un flick ou une balle en pleine tête devient un clip, même avec un seul kill. Éteint au départ.' },
    { icone: 'recherche', titre: 'Duels entre étages', texte: 'Le tracker compte à part tes kills et tes morts à travers un sol, une trappe ou un escalier.' },
  ],
  '1.49.0': [
    { icone: 'cube', titre: 'Les trappes s’ouvrent en 3D', texte: 'Cassée par une charge ou traversée par un joueur : la trappe s’ouvre au bon moment et on voit la pièce du dessous.' },
    { icone: 'chaud', titre: 'Explosions', texte: 'Charges de brèche et grenades à impact : boule de feu, poussière et grondement, au moment où le mur s’ouvre.' },
    { icone: 'recherche', titre: 'Tirs parfaits et flicks', texte: 'Comptés dans « Ta visée » et récompensés par deux nouveaux trophées.' },
    { icone: 'reglages', titre: 'Un bug de moins', texte: 'Dans un cas rare, le calcul de la mémoire utilisée par l’app pouvait tourner sans fin.' },
  ],
  '1.48.0': [
    { icone: 'clips', titre: 'Tes clips montrent les exploits', texte: 'À côté de chaque kill d’un clip : « Flick 79° » ou « 1 balle » quand il le mérite.' },
    { icone: 'cube', titre: 'La 3D s’ouvre plus vite', texte: 'La lecture d’un replay demande presque deux fois moins de calcul.' },
  ],
  '1.47.0': [
    { icone: 'chaud', titre: 'Flicks et tirs parfaits', texte: 'Dans la 3D, les moments clés repèrent les flicks de 45° et plus, et tes kills d’une seule balle en pleine tête.' },
    { icone: 'montage', titre: 'Films 3D avec le son', texte: 'Les vidéos de la 3D que tu partages ont maintenant le bruit des tirs.' },
  ],
  '1.46.0': [
    { icone: 'cube', titre: 'Les murs gardent les balles', texte: 'Par les yeux d’un joueur, chaque balle laisse son impact dans le mur, jusqu’à la fin de la manche.' },
    { icone: 'courbe', titre: 'La 3D reste fluide', texte: 'Si ton PC peine, l’image devient un peu moins fine au lieu de saccader. Et plus aucune barre de vie ne manque.' },
  ],
  '1.45.0': [
    { icone: 'jouer', titre: 'Entends la manche', texte: 'En 3D, chaque tir fait du bruit, plus fort de près. Par les yeux d’un joueur, il vient du bon côté. Un bouton coupe le son.' },
    { icone: 'recherche', titre: 'Balles par kill, morts sans riposte', texte: 'Dans « Ta visée » : combien de balles il te faut, et combien de fois tu tombes sans avoir pu tirer.' },
  ],
  '1.44.0': [
    { icone: 'cube', titre: 'Toutes les balles dans la 3D', texte: 'Chaque tir de la manche est là, même raté : l’éclair du canon, la balle et le mur qu’elle touche.' },
  ],
  '1.43.0': [
    { icone: 'recherche', titre: 'Ta visée', texte: 'Dans le tracker : où était ta mire juste avant chaque duel, comparée aux autres joueurs, et si ton arme était épaulée.' },
  ],
  '1.42.0': [
    { icone: 'cube', titre: 'Les PV de chaque joueur, en direct', texte: 'Dans la 3D, chaque carte montre les PV exacts à chaque instant, et les joueurs mis à terre rampent au sol.' },
  ],
  '1.41.0': [
    { icone: 'clips', titre: 'Les kills enfin à leur place', texte: 'Un kill sur trois était marqué environ 3 secondes trop tard. C’est corrigé, y compris dans tes clips déjà faits.' },
    { icone: 'cube', titre: 'La 3D et le tracker aussi', texte: 'Morts, mises à terre et cartes de chaleur suivent l’état exact des joueurs, écrit dans le replay.' },
  ],
  '1.40.0': [
    { icone: 'cube', titre: 'Le vrai regard des joueurs', texte: 'Par les yeux d’un joueur, tu vois exactement où il vise, en haut et en bas aussi : c’est lu dans le replay.' },
    { icone: 'recherche', titre: 'Debout, accroupi, couché', texte: 'Les opérateurs s’accroupissent, se couchent et épaulent leur arme au bon moment.' },
  ],
  '1.39.0': [
    { icone: 'cube', titre: 'La vue par les yeux, bien plus vraie', texte: 'De vraies portes avec linteau et encadrement, des opérateurs en treillis qui marchent, leur ombre au sol.' },
  ],
  '1.38.0': [
    { icone: 'recherche', titre: 'Kills à leur place, même en 4:3', texte: 'L’app retrouve le chrono du jeu où qu’il soit : image étirée ou interface déplacée. Les clips jugés illisibles sont relus.' },
  ],
  '1.37.0': [
    { icone: 'recherche', titre: 'Les tirs à travers les murs', texte: 'Par les yeux d’un joueur, un mur en bois traversé par une balle montre son trou, à la bonne hauteur.' },
    { icone: 'cube', titre: 'Vue par les yeux plus claire', texte: 'Le nom de la map reste lisible et les boutons ne se recouvrent plus.' },
  ],
  '1.36.0': [
    { icone: 'recherche', titre: 'De vrais champs de vision', texte: 'En 3D, le regard de chaque joueur s’arrête aux murs et passe par les portes et les trous.' },
    { icone: 'cube', titre: 'Fortress au complet', texte: 'Son rez-de-chaussée manquait : il est là, avec ses murs cassables.' },
  ],
  '1.35.0': [
    { icone: 'cube', titre: 'Chacun à sa place', texte: 'Les 14 maps 3D sont recalées étage par étage : fini les joueurs dans les murs ou dans la mauvaise pièce.' },
    { icone: 'recherche', titre: 'Les portes manquantes', texte: 'Plus de 270 portes bouchées sur les plans sont ouvertes, et un mur traversé pendant la manche s’ouvre aussi.' },
  ],
  '1.34.0': [
    { icone: 'cube', titre: 'Les murs s’ouvrent', texte: 'En 3D, un mur cassable s’ouvre quand sa charge explose, et tu vois à travers.' },
    { icone: 'courbe', titre: 'Tes duels', texte: 'Dans le tracker : d’où viennent les tirs qui te tuent, et tes duels gagnés selon la distance.' },
  ],
  '1.33.0': [
    { icone: 'jouer', titre: 'Le résumé de ta partie', texte: 'Dans une partie 3D, « Résumé » enchaîne tes kills par tes yeux et tes morts par ceux de tes tueurs.' },
    { icone: 'clips', titre: 'Filme la 3D', texte: 'Le bouton rond, à droite du temps, fait une vidéo du résumé ou de ce que tu regardes. Elle arrive dans tes clips.' },
    { icone: 'courbe', titre: 'Points à jour après chaque classée', texte: 'Ton rang est relevé quelques minutes après la dernière manche, sans rien faire.' },
  ],
  '1.32.0': [
    { icone: 'clips', titre: 'Tes rounds en vraie vidéo', texte: 'Active-le dans Parties 3D : chaque manche est gardée en entier. Clique sur toi pour la revoir, la 3D suit dans un coin.' },
    { icone: 'sauvegarde', titre: 'Tes parties ne s’effacent plus', texte: 'Rainbow Six n’en garde que quelques-unes. L’app, elle, les garde toutes en 3D.' },
    { icone: 'montage', titre: 'Kills pile au bon moment', texte: 'Un clip encore décalé ? Mets la vidéo sur le kill, « Recaler », « Le kill est ici » : tout suit.' },
  ],
  '1.31.0': [
    { icone: 'cube', titre: 'À travers ses yeux', texte: 'Dans une partie en 3D, clique sur un joueur : tu revois son round comme si tu étais lui. Échap pour revenir au-dessus.' },
    { icone: 'duo', titre: 'De vrais opérateurs', texte: 'Les pions sont remplacés par des personnages armés, et les morts restent au sol.' },
  ],
  '1.30.0': [
    { icone: 'clips', titre: 'Kills à leur place', texte: 'L’app lit le chrono du jeu dans la vidéo : chaque repère tombe sur le bon moment.' },
    { icone: 'sauvegarde', titre: 'Anciens clips recalés', texte: 'Tes clips R6 déjà enregistrés sont corrigés tout seuls, hors partie.' },
    { icone: 'montage', titre: 'La fiche suit tes montages', texte: 'Un clip raccourci garde ses kills et sa vue 3D au bon endroit.' },
  ],
  '1.29.0': [
    { icone: 'cube', titre: 'Des maps bien plus belles', texte: 'Les 14 maps refaites comme des maquettes : sols nets, murs éclairés, fenêtres vitrées, trappes et murs cassables en bois.' },
    { icone: 'courbe', titre: 'Flex, solo/duo et saisons', texte: 'Tracker : choisis la saison par son nom et ton classement. Headshots, clutchs et premiers sangs en plus.' },
    { icone: 'recherche', titre: 'Un accueil refait', texte: 'La map entière, ton rang de la saison et tes vraies dernières parties, même jouées sans le suivi.' },
  ],
  '1.28.0': [
    { icone: 'cube', titre: 'La 3D refaite', texte: 'Le bâtiment entier dans l\'écran, des murs nets, les joueurs toujours visibles et un chrono juste.' },
    { icone: 'recherche', titre: 'Tes parties ont un nom', texte: 'Parties : la map, le score et le mode s\'affichent même pour les parties que le tracker n\'a pas suivies.' },
  ],
  '1.27.0': [{ icone: 'courbe', titre: 'Ctrl+X immédiat', texte: 'Le tableau s\'ouvre tout de suite, même avec un énorme historique. Et le coach te dit de quel opérateur te méfier.' }],
  '1.26.0': [{ icone: 'recherche', titre: 'Méfie-toi (Ctrl+X)', texte: 'Le tableau te signale, parmi les opérateurs qu\'ils jouent, celui contre qui tu perds le plus de duels.' }],
  '1.25.0': [{ icone: 'recherche', titre: 'Contre leurs opérateurs', texte: 'Tracker → Opérateurs, tout en bas : tes kills et tes morts contre chaque opérateur adverse, les plus difficiles en premier.' }],
  '1.24.0': [{ icone: 'sauvegarde', titre: 'Ton historique mieux protégé', texte: 'Parties, points, saisons et favoris ont une copie de secours, en cas de coupure de courant ou de fichier abîmé.' }],
  '1.23.0': [{ icone: 'courbe', titre: 'Les points de ta session', texte: 'Accueil → Dernière session : ce que tu as gagné ou perdu en flex et en solo/duo.' }],
  '1.22.0': [{ icone: 'courbe', titre: 'Fin de manche plus juste', texte: '« TUÉ » ne s\'affiche plus quand un pote a achevé l\'adversaire, et la fenêtre reste sur la page que tu regardes.' }],
  '1.21.0': [{ icone: 'duo', titre: 'Tes duels', texte: 'Tableau Ctrl+X : ouvre ta propre ligne pour voir ton bilan contre chaque adversaire.' }],
  '1.20.0': [{ icone: 'recherche', titre: 'Un truc ne marche pas ?', texte: 'Réglages, Copier le diagnostic : l\'app note ses erreurs, tu n\'as plus qu\'à coller.' }],
  '1.19.0': [{ icone: 'recherche', titre: 'Les adversaires repérés dès le début', texte: 'Tableau Ctrl+X : « À surveiller » avant la première manche, et « Smurf ? » pour un petit niveau avec un gros KD. Il faut le suivi activé.' }],
  '1.18.0': [
    { icone: 'courbe', titre: 'Les points de chaque partie', texte: 'Tracker → Historique : +23 ou −18 à côté du score, quand l\'app peut le savoir avec certitude.' },
    { icone: 'duo', titre: 'Ton rang solo/duo à l\'accueil', texte: 'Juste sous ton rang flex.' },
  ],
  '1.17.0': [{ icone: 'courbe', titre: 'Dégâts et soins par manche', texte: 'Tracker → Opérateurs et Maps : tes dégâts moyens, et les PV que tu rends avec Doc. Ça se remplit à partir de maintenant.' }],
  '1.16.0': [
    { icone: 'courbe', titre: 'Flex et solo/duo côte à côte', texte: 'Tracker → Résumé : tes victoires, ton KD et tes kills dans chaque classement.' },
    { icone: 'duo', titre: 'Tes potes en solo/duo', texte: 'Choisis Solo/duo en haut du tracker : le classement entre potes suit.' },
  ],
  '1.15.0': [
    { icone: 'duo', titre: 'Ton duel avec chaque adversaire', texte: 'Tableau Ctrl+X, ↑ ↓ puis Entrée : kills et dégâts entre vous, et ses opérateurs manche par manche.' },
    { icone: 'courbe', titre: 'Qui t\'a tué', texte: 'Une marque sur l\'adversaire qui t\'a eu au moins 2 fois, et le résultat quand la partie est finie.' },
  ],
  '1.14.0': [{ icone: 'courbe', titre: 'Les clips de chaque partie', texte: 'Tracker → Historique : ouvre une partie, ses clips sont dessous.' }],
  '1.13.0': [{ icone: 'courbe', titre: 'Premiers kills', texte: 'Dans le tableau Ctrl+X : qui ouvre les manches, et l\'adversaire qui tombe souvent en premier.' }],
  '1.12.0': [
    { icone: 'duo', titre: 'Flex et solo/duo séparés', texte: 'Dans le tracker, choisis un classement : points, KD, maps, opérateurs et historique suivent.' },
    { icone: 'courbe', titre: 'Tes deux rangs', texte: 'Ton rang solo/duo à côté du rang flex, et dans le tableau Ctrl+X celui du classement joué.' },
  ],
  '1.10.0': [{ icone: 'courbe', titre: 'Tes meilleurs opérateurs, en pleine partie', texte: 'Dans le tableau Ctrl+X : ton bilan sur la map et tes 3 meilleurs opérateurs pour le camp qui arrive.' }],
  '1.9.0': [
    { icone: 'courbe', titre: 'Le tableau Ctrl+X te prépare', texte: 'Ton prochain camp, les opérateurs que les adversaires jouent de ce côté, et le joueur à surveiller.' },
    { icone: 'duo', titre: 'Flex ou solo/duo', texte: 'Le tableau reconnaît les deux classements.' },
    { icone: 'courbe', titre: 'Le nouveau Doc', texte: 'Les PV que Doc rend à son équipe sont comptés, en vert sous les dégâts.' },
  ],
  '1.8.0': [
    { icone: 'courbe', titre: 'Ton prochain rang', texte: "Combien de points il te manque, et environ combien de victoires d'après tes gains habituels." },
    { icone: 'duo', titre: 'Ensemble ou face à face', texte: "Ouvre un joueur dans le tracker pour voir votre bilan ensemble et l'un contre l'autre." },
  ],
  '1.7.0': [
    { icone: 'duo', titre: 'Tes rivaux', texte: 'Les adversaires que tu recroises, et si tu es devant ou derrière. Dans le tracker, onglet Potes.' },
    { icone: 'courbe', titre: 'Ton activité', texte: 'Un calendrier de tes 16 dernières semaines, jour par jour.' },
  ],
  '1.6.0': [{ icone: 'courbe', titre: 'Tes parties, map par map', texte: 'Dans le tracker, choisis une map pour voir tes dernières parties dessus. Les opérateurs se trient en attaque ou en défense.' }],
  '1.5.0': [
    { icone: 'courbe', titre: 'Le coach surveille tes sessions', texte: 'Il te dit si tu perds surtout après deux défaites de suite, ou quand tu joues trop longtemps.' },
    { icone: 'duo', titre: 'Quelle équipe est la plus forte ?', texte: 'Le tableau en jeu (Ctrl+X) montre le rang et le KD moyens des deux équipes.' },
  ],
  '1.4.0': [{ icone: 'courbe', titre: 'Quand ça se joue', texte: 'Tes kills et tes morts selon le moment de la manche, en attaque et en défense.' }],
  '1.3.0': [
    { icone: 'duo', titre: 'Toi et tes potes', texte: 'Le classement entre vous : rang, points, KD et victoires. Clique sur un joueur pour vous comparer.' },
    { icone: 'courbe', titre: '7 jours, 30 jours ou tout', texte: 'Tout le tracker se recalcule sur la période choisie.' },
  ],
  '1.2.0': [
    { icone: 'courbe', titre: 'Ta progression', texte: 'Tes points classés, ton KD et tes victoires en courbe, avec tes records.' },
    { icone: 'cube', titre: 'Une fiche par map et par opérateur', texte: 'Attaque, défense, avec qui tu joues le mieux et où.' },
    { icone: 'recherche', titre: 'Chaque partie en détail', texte: 'Clique sur une partie : tes manches une par une et tous les joueurs.' },
  ],
  '1.1.0': [{ icone: 'cube', titre: 'Tes parties en 3D', texte: 'Une page pour toutes les parties encore sur ton PC : choisis-en une et revois-la sur la map.' }],
};

const nouveautes = { liste: [], etape: 0 };

function afficherNouveautes() {
  const n = nouveautes.liste.length;
  const e = nouveautes.liste[nouveautes.etape];
  $('#nouveautes-etape').innerHTML = `<div class="nouveaute-icone">${ICONES_NOUVEAUTES[e.icone] || ''}</div>
    <p class="nouveaute-version">Nouveau dans la ${esc(e.version)}</p>
    <h2 id="nouveautes-titre">${esc(e.titre)}</h2>
    <p>${esc(e.texte)}</p>`;
  $('.nouveautes-points').innerHTML = nouveautes.liste.map((_, i) => `<span class="${i === nouveautes.etape ? 'actif' : ''}"></span>`).join('');
  $('#nouveautes-suivant').textContent = nouveautes.etape === n - 1 ? 'C\'est parti' : 'Suivant';
  $('#nouveautes-passer').hidden = nouveautes.etape === n - 1;
}

/** Une fois par version, si ce n'est pas la première installation */
function montrerNouveautes() {
  let vue = null;
  try {
    vue = localStorage.getItem('versionVue');
    localStorage.setItem('versionVue', etat.version);
  } catch {}
  const liste = nouveautesDepuis(NOUVEAUTES, vue, etat.version);
  if (!liste.length || !reglages?.assistant_fait) return;
  Object.assign(nouveautes, { liste, etape: 0 });
  afficherNouveautes();
  $('#nouveautes').hidden = false;
  $('#nouveautes-suivant').focus();
}
$('#nouveautes-suivant').addEventListener('click', () => {
  if (nouveautes.etape >= nouveautes.liste.length - 1) return ($('#nouveautes').hidden = true);
  nouveautes.etape++;
  afficherNouveautes();
});
$('#nouveautes-passer').addEventListener('click', () => ($('#nouveautes').hidden = true));

// Icône du menu devant le titre de chaque page
document.querySelectorAll('button[data-page]').forEach((b) => {
  const h1 = document.querySelector(`#page-${b.dataset.page} > header h1`);
  const svg = b.querySelector('svg');
  if (!h1 || !svg) return;
  const titre = document.createElement('div');
  titre.className = 'titre-page';
  titre.innerHTML = `<span class="icone-page">${svg.outerHTML}</span>`;
  h1.replaceWith(titre);
  titre.append(h1);
});

init();


// --- Page Rainbow Six : tracker (tes comptes, recherche d'un joueur) et réglages propres à R6 ---
const r6 = { comptes: [], choisi: null, demande: 0, liste: [], vue: {}, stats: null, note: '', sousTitre: '', dessous: '', relance: '' };

async function chargerR6() {
  r6.comptes = await invoke('r6_comptes');
  if (!r6.choisi && r6.comptes.length) {
    r6.vue = {};
    r6.choisi = { profil: r6.comptes[0].profil, pseudo: r6.comptes[0].pseudo, moi: true };
  }
  afficherComptesR6();
  afficherProfilR6();
}

function afficherComptesR6() {
  $('#r6-comptes').innerHTML = r6.comptes.length
    ? r6.comptes.map((c) => `<button class="r6-compte${r6.choisi?.profil === c.profil ? ' actif' : ''}" data-profil="${esc(c.profil)}">${esc(c.pseudo)}<small>${c.parties} partie${c.parties > 1 ? 's' : ''}</small></button>`).join('')
    : '<span class="discret">Tes comptes apparaîtront après une partie de R6 (Match Replay activé).</span>';
}

$('#r6-comptes').addEventListener('click', (e) => {
  const b = e.target.closest('[data-profil]');
  if (!b) return;
  const c = r6.comptes.find((x) => x.profil === b.dataset.profil);
  r6.vue = {};
  r6.choisi = { profil: c.profil, pseudo: c.pseudo, moi: true };
  $('#r6-resultats').hidden = true;
  afficherComptesR6();
  afficherProfilR6();
});

$('#r6-recherche').addEventListener('submit', async (e) => {
  e.preventDefault();
  const pseudo = $('#r6-pseudo').value.trim();
  if (!pseudo) return;
  const zone = $('#r6-resultats');
  zone.hidden = false;
  zone.innerHTML = '<span class="discret">Recherche…</span>';
  try {
    const liste = await invoke('r6_chercher', { pseudo });
    if (!liste.length) {
      zone.innerHTML = `<span class="discret">Aucun compte « ${esc(pseudo)} » sur PC.</span>`;
      return;
    }
    if (liste.length === 1) {
      zone.hidden = true;
      return choisirJoueurR6(liste[0][0], liste[0][1]);
    }
    zone.innerHTML = liste.map(([p, n]) => `<button class="r6-compte" data-trouve="${esc(p)}" data-nom="${esc(n)}">${esc(n)}</button>`).join('');
  } catch (err) {
    zone.innerHTML = `<span class="discret">${esc(String(err))}</span>`;
  }
});

$('#r6-resultats').addEventListener('click', (e) => {
  const b = e.target.closest('[data-trouve]');
  if (b) {
    $('#r6-resultats').hidden = true;
    choisirJoueurR6(b.dataset.trouve, b.dataset.nom);
  }
});

function choisirJoueurR6(profil, pseudo) {
  const mien = r6.comptes.find((c) => c.profil === profil);
  r6.vue = {};
  r6.choisi = { profil, pseudo, moi: !!mien };
  tk.vues = 20;
  tk.ouverte = '';
  tk.filtre = {};
  afficherComptesR6();
  afficherProfilR6();
}

const datePartieR6 = (ms) => new Date(ms).toLocaleString('fr-CH', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

async function afficherProfilR6() {
  const c = r6.choisi;
  const message = $('#r6-message'), profil = $('#r6-profil');
  // Suivi R6 désactivé (par défaut) : un bouton pour tout activer
  if (!reglages.tracker_r6 && !reglages.tableau_r6 && !reglages.degats_fin_manche) {
    viderTracker();
    message.hidden = false;
    message.innerHTML = `<div class="r6-active"><div><strong>Suivi Rainbow Six désactivé</strong>
      <small class="discret">Dégâts de fin de manche, tableau en jeu, rangs et historique des joueurs.</small></div>
      <button id="btn-r6-activer" class="principal">Activer</button></div>`;
    $('#btn-r6-activer').addEventListener('click', () => {
      activerSuivi();
      afficherProfilR6();
    });
    return;
  }
  if (!c) {
    viderTracker();
    message.hidden = false;
    message.innerHTML = '<span class="discret">Joue une partie de Rainbow Six avec le Match Replay activé, ou cherche un joueur.</span>';
    return;
  }
  message.hidden = true;
  const demande = ++r6.demande;
  const [parties, points] = c.moi
    ? await Promise.all([invoke('r6_historique', { profil: c.profil }).catch(() => []), invoke('r6_points', { profil: c.profil }).catch(() => [])])
    : [await invoke('r6_parties', { profil: c.profil }).catch(() => []), []];
  if (demande !== r6.demande) return;
  tk.toutes = parties;
  tk.points = points;
  choisirOngletTracker(tk.onglet);
  // Le local s'affiche tout de suite ; les stats d'Ubisoft arrivent ensuite
  appliquerPeriode();
  afficherChaleurR6(c, demande);
  afficherDuosR6(c.moi, demande);
  // Stats Ubisoft
  let stats, note = '';
  if (!reglages.tracker_r6) note = 'Le tracker est désactivé (Réglages → Rainbow Six).';
  else {
    profil.hidden = false;
    profil.innerHTML = `<div class="r6-tete"><div><h2>${esc(c.pseudo)}</h2><small class="discret">Chargement des stats…</small></div></div>`;
    try {
      stats = (await invoke('r6_stats', { joueurs: [[c.profil, c.pseudo]] }))[c.profil.toLowerCase()];
      if (stats === null) note = 'Aucune stat pour ce joueur (nom caché ?).';
      else if (stats === undefined) note = 'Stats momentanément indisponibles (le service est chargé) : réessaie dans une minute.';
    } catch (err) {
      note = String(err);
    }
  }
  if (demande !== r6.demande) return;
  const s = stats || null;
  const gardees = reglages.tracker_r6 ? await invoke('r6_saisons', { profil: c.profil }).catch(() => []) : [];
  if (demande !== r6.demande) return;
  Object.assign(r6, { stats: s, note, sousTitre: c.moi ? 'Ton compte' : parties.length ? `Croisé ${parties.length} fois` : 'Jamais croisé', liste: saisonsDe(s, gardees), dessous: '' });
  // Un autre joueur : votre bilan, puis ses chiffres face aux tiens
  if (!c.moi) r6.dessous = faceHtml(face(parties, c.profil));
  dessinerProfil();
  if (!c.moi && s) chargerAgentsSaison();
  const compte = r6.comptes[0];
  if (!c.moi && s && compte) {
    const mien = (await invoke('r6_stats', { joueurs: [[compte.profil, compte.pseudo]] }).catch(() => ({})))[compte.profil.toLowerCase()];
    if (demande !== r6.demande) return;
    const duel = comparerJoueurs(mien, s);
    if (duel.length) r6.dessous += comparaison(duel, c.pseudo);
    dessinerProfil();
  }
  // Saison dépassée : la source se met à jour juste après la première demande, on redemande une fois
  const enCours = saisonEnCours(r6.liste);
  if (s && s.saison < enCours && r6.relance !== c.profil) {
    r6.relance = c.profil;
    setTimeout(() => demande === r6.demande && $('#page-r6').classList.contains('actif') && afficherProfilR6(), 60000);
  }
  if (c.moi && s) {
    tk.points = await invoke('r6_points', { profil: c.profil }).catch(() => tk.points);
    if (demande === r6.demande) appliquerPeriode();
  }
}

/** Haut du profil et tableau des saisons, pour la saison et le classement choisis */
function dessinerProfil() {
  const c = r6.choisi, enCours = saisonEnCours(r6.liste);
  $('#r6-profil').hidden = false;
  $('#r6-profil').innerHTML = profilHtml({ pseudo: c.pseudo, sousTitre: r6.sousTitre, niveau: r6.stats?.niveau, liste: r6.liste, choix: r6.vue, enCours, echapper: esc })
    + (r6.note ? `<p class="discret r6-note">${esc(r6.note)}</p>` : '') + (r6.dessous || '');
  $('#r6-saisons').hidden = !r6.liste.length;
  $('#r6-saisons').innerHTML = saisonsHtml(r6.liste, enCours, esc);
}
$('#r6-profil').addEventListener('change', (e) => {
  if (e.target.id !== 'pr-saison') return;
  r6.vue = { ...r6.vue, saison: Number(e.target.value) };
  dessinerProfil();
  $('#pr-saison').focus();
});
$('#r6-profil').addEventListener('click', (e) => {
  const b = e.target.closest('[data-file]');
  if (!b) return;
  r6.vue = { ...r6.vue, file: b.dataset.file };
  dessinerProfil();
  $(`#r6-profil [data-file="${b.dataset.file}"]`)?.focus();
});
$('#r6-saisons').addEventListener('click', (e) => {
  const b = e.target.closest('[data-saison]');
  if (!b) return;
  r6.vue = { saison: Number(b.dataset.saison), file: b.dataset.file };
  dessinerProfil();
  $('#r6-profil').scrollIntoView({ block: 'center' });
});

/* ---------- Tracker : onglets, progression, fiches, historique ---------- */
const tk = { onglet: 'resume', mesure: '', camp: '', jours: '', mode: '', toutes: [], parties: [], points: [], manches: [], lieux: [], map: '', op: '', tri: 'manches', vues: 20, ouverte: '', filtre: {} };
const TK_SECTIONS = ['progres', 'coach', 'impact', 'temps', 'calendrier', 'saisons', 'maps', 'chaleur', 'operateurs', 'historique', 'potes', 'duos', 'rivaux', 'equipe'];
function viderTracker() {
  r6.demande++;
  for (const x of ['profil', 'barre-onglets', ...TK_SECTIONS]) $(`#r6-${x}`).hidden = true;
  $('#tk-vide').hidden = true;
  fermerChaleur();
}
/** Un autre joueur n'a que ses saisons et vos parties : pas d'onglets, les deux à la suite */
function choisirOngletTracker(nom) {
  const moi = !!r6.choisi?.moi;
  tk.onglet = nom;
  $('#r6-barre-onglets').hidden = !moi;
  $('.tk-filtres').hidden = nom === 'joueurs';
  document.querySelectorAll('#r6-onglets [data-tk]').forEach((b) => { b.classList.toggle('actif', b.dataset.tk === nom); b.setAttribute('aria-selected', b.dataset.tk === nom); });
  document.querySelectorAll('[data-tk-panneau]').forEach((p) => (p.hidden = moi ? p.dataset.tkPanneau !== nom : !['resume', 'operateurs', 'parties'].includes(p.dataset.tkPanneau)));
  if (!moi || nom !== 'maps') fermerChaleur();
  else if (!chaleur.scene && !$('#r6-chaleur').hidden) dessinerChaleur();
  verifierVide();
  if (moi && nom === 'operateurs') chargerAgentsSaison();
  else if (!moi) $('#r6-agents-saison').hidden = true;
}

/** Tous les agents de la saison (gardés une demi-heure) : les tiens en ouvrant l'onglet, ceux d'un autre joueur une fois son compte trouvé */
const agentsSaison = new Map();
async function chargerAgentsSaison() {
  const c = r6.choisi, zone = $('#r6-agents-saison');
  if (!c) { zone.hidden = true; return; }
  let a = agentsSaison.get(c.profil);
  if (!a || Date.now() - a.quand > 18e5) {
    if (!a) zone.hidden = true;
    const v = await invoke('r6_agents_saison', { profil: c.profil, pseudo: c.pseudo }).catch(() => null);
    if (v?.tous) agentsSaison.set(c.profil, (a = { quand: Date.now(), ...v }));
    if (r6.choisi !== c) return;
  }
  zone.innerHTML = a ? agentsSaisonHtml(a.tous, nomSaison(a.saison), !!c.moi) : '';
  zone.hidden = !zone.innerHTML;
  verifierVide();
}
function verifierVide() {
  const p = document.querySelector(`[data-tk-panneau="${tk.onglet}"]`);
  $('#tk-vide').hidden = !r6.choisi?.moi || [...p.children].some((x) => !x.hidden);
}
$('#r6-onglets').addEventListener('click', (e) => {
  const b = e.target.closest('[data-tk]');
  if (b) choisirOngletTracker(b.dataset.tk);
});

/** Toutes les vues du tracker se recalculent sur la période choisie */
function appliquerPeriode() {
  const c = r6.choisi, moi = !!c?.moi;
  // Choix du classement : seulement si tu as des parties dans les deux
  const deux = moi && ['flex', 'solo_duo'].every((x) => tk.toutes.some((p) => p.mode === x)) || (moi && tk.points.some((p) => p.solo));
  if (!deux) tk.mode = '';
  $('#tk-mode').hidden = !deux;
  document.querySelectorAll('#tk-mode button').forEach((b) => { b.classList.toggle('actif', b.dataset.mode === tk.mode); b.setAttribute('aria-pressed', b.dataset.mode === tk.mode); });
  tk.parties = moi ? duMode(dansPeriode(tk.toutes, tk.jours), tk.mode) : tk.toutes;
  tk.manches = moi ? manchesJouees(tk.parties) : [];
  document.querySelectorAll('#tk-periode button').forEach((b) => { b.classList.toggle('actif', b.dataset.jours === tk.jours); b.setAttribute('aria-pressed', b.dataset.jours === tk.jours); });
  // Calendrier et rivaux : toujours sur tout l'historique
  const adverses = moi ? rivaux(tk.toutes) : [];
  $('#r6-calendrier').hidden = !moi || !tk.toutes.length;
  if (moi) $('#r6-calendrier').innerHTML = calendrierHtml(calendrier(tk.toutes));
  $('#r6-rivaux').hidden = !adverses.length;
  $('#r6-rivaux').innerHTML = rivauxHtml(adverses);
  const equipe = moi ? placeEquipe(tk.parties) : null;
  $('#r6-equipe').hidden = !equipe;
  if (equipe) $('#r6-equipe').innerHTML = equipeHtml(equipe);
  const classes = moi && !tk.mode ? parClassement(tk.parties) : null;
  $('#r6-classements').hidden = !classes;
  if (classes) $('#r6-classements').innerHTML = deuxClassements(classes);
  if (tk.potes?.length) montrerPotes();
  lieuxDePeriode();
  afficherBilanR6(c);
  afficherImpact(chaleur.manches);
  afficherProgres();
  afficherHistorique(c, r6.demande);
}
function lieuxDePeriode() {
  const dedans = new Set(tk.parties.map((p) => p.partie));
  chaleur.manches = tk.jours || tk.mode ? tk.lieux.filter((m) => dedans.has(m.partie)) : tk.lieux;
}
$('#tk-periode').addEventListener('click', (e) => {
  const b = e.target.closest('[data-jours]');
  if (!b || b.dataset.jours === tk.jours) return;
  tk.jours = b.dataset.jours;
  tk.vues = 20;
  appliquerPeriode();
  montrerChaleur(true);
});

$('#tk-mode').addEventListener('click', (e) => {
  const b = e.target.closest('[data-mode]');
  if (!b || b.dataset.mode === tk.mode) return;
  tk.mode = b.dataset.mode;
  tk.vues = 20;
  appliquerPeriode();
  montrerChaleur(true);
});

function afficherProgres() {
  const points = pointsDuMode(tk.points, tk.mode);
  const zone = $('#r6-progres'), c = r6.choisi?.moi ? courbePoints(dansPeriode(points.map((p) => ({ ...p, date_ms: p.ms })), tk.jours)) : null, l = r6.choisi?.moi ? progression(tk.parties) : [];
  const possibles = { points: !!c && c.points.length > 1, kd: l.length > 1, victoires: l.length > 1 };
  zone.hidden = !Object.values(possibles).some(Boolean);
  verifierVide();
  if (zone.hidden) return;
  const m = possibles[tk.mesure] ? tk.mesure : Object.keys(possibles).find((x) => possibles[x]);
  $('#tk-mesures').querySelectorAll('button').forEach((b) => { b.disabled = !possibles[b.dataset.mesure]; b.classList.toggle('actif', b.dataset.mesure === m); b.setAttribute('aria-pressed', b.dataset.mesure === m); b.title = b.disabled ? 'La courbe se remplit au fil de tes parties classées' : b.dataset.mesure === 'points' ? 'Tes points de la saison en ' + (tk.mode === 'solo_duo' ? 'solo/duo' : 'flex') : 'Moyenne de tes 10 dernières parties, à chaque partie'; });
  $('#tk-rang').innerHTML = m === 'points' ? rangCourbe(c) : '';
  if (m === 'points') dessinerCourbe($('#tk-courbe'), pointsRang(c), { nom: 'Points classés', format: (v) => String(Math.round(v)) });
  else if (m === 'kd') dessinerCourbe($('#tk-courbe'), pointsProgres(l, 'kd'), { nom: 'KD', format: (v) => v.toFixed(2), repere: 1 });
  else dessinerCourbe($('#tk-courbe'), pointsProgres(l, 'victoires'), { nom: 'Victoires', format: (v) => `${Math.round(v)} %`, repere: 50 });
  $('#tk-faits').innerHTML = faitsMarquants({ series: series(tk.parties), records: records(tk.parties), moments: parMoment(tk.parties), prochain: prochainRang(points) });
}
$('#tk-mesures').addEventListener('click', (e) => {
  const b = e.target.closest('[data-mesure]');
  if (b) { tk.mesure = b.dataset.mesure; afficherProgres(); }
});
/** Ouvre une partie dans l'historique, dépliée */
function allerPartie(partie) {
  tk.ouverte = partie;
  tk.filtre = {};
  tk.vues = Math.max(tk.vues, tk.parties.findIndex((p) => p.partie === tk.ouverte) + 1);
  choisirOngletTracker('parties');
  afficherHistorique(r6.choisi, r6.demande).then(() => document.querySelector('.tk-detail')?.previousElementSibling.scrollIntoView({ block: 'center' }));
}
$('#tk-faits').addEventListener('click', (e) => {
  const b = e.target.closest('[data-aller-partie]');
  if (!b) return;
  allerPartie(b.dataset.allerPartie);
});

function afficherFiches() {
  const { maps, operateurs } = r6.bilan;
  if (!maps.some((m) => m.nom === tk.map)) tk.map = maps[0]?.nom || '';
  if (!operateurs.some((o) => o.nom === tk.op)) tk.op = operateurs[0]?.nom || '';
  $('#tk-maps').innerHTML = cartesMaps(maps, tk.map);
  $('#tk-fiche-map').innerHTML = ficheHtml(fiche(tk.manches, 'map', tk.map), 'map', parSite(chaleur.manches, tk.map));
  const surMap = tk.parties.filter((p) => p.map === tk.map && p.resultat);
  $('#tk-parties-map').hidden = !surMap.length;
  $('#tk-parties-map').innerHTML = partiesMap(tk.map, surMap);
  $('#tk-ops').innerHTML = tableOperateurs(operateurs, tk.tri, tk.op, tk.camp, joueEn(tk.manches));
  $('#tk-fiche-op').innerHTML = ficheHtml(fiche(tk.manches, 'op', tk.op), 'op');
}
$('#r6-maps').addEventListener('click', (e) => {
  const p = e.target.closest('[data-aller-partie]');
  if (p) return allerPartie(p.dataset.allerPartie);
  const b = e.target.closest('[data-fiche-map]');
  if (!b) return;
  tk.map = b.dataset.ficheMap;
  afficherFiches();
  document.querySelector(`[data-fiche-map="${CSS.escape(tk.map)}"]`)?.focus();
  // Le plan suit la map choisie, si on y a des kills ou des morts
  if (chaleur.map !== tk.map && chaleur.manches.some((m) => m.map === tk.map && m.lieux.length)) { chaleur.map = tk.map; dessinerChaleur(); }
});
$('#r6-operateurs').addEventListener('click', (e) => {
  const op = e.target.closest('[data-fiche-op]'), tri = e.target.closest('[data-tri]'), camp = e.target.closest('[data-camp-op]');
  if (op) tk.op = op.dataset.ficheOp;
  else if (tri) tk.tri = tri.dataset.tri;
  else if (camp) tk.camp = camp.dataset.campOp;
  else return;
  afficherFiches();
  document.querySelector(op ? `[data-fiche-op="${CSS.escape(tk.op)}"]` : tri ? `[data-tri="${tk.tri}"]` : `[data-camp-op="${tk.camp}"]`)?.focus();
});

/** Clips de la partie ouverte dans l'historique */
function clipsHtml(p) {
  tk.clips = clipsDe(p, tk.toutes, clipsListe.length ? clipsListe : tk.clipsTous || []);
  return tk.clips.length ? `<h3>Tes clips</h3><div class="tb-clips-grille">${tk.clips.map((c, i) => `<button class="tb-clip" data-clip="${i}" title="${esc(c.nom)}"${c.miniature ? ` style="background-image:url('${esc(c.miniature)}')"` : ''}>${genreClip(c) ? `<b>${genreClip(c)}</b>` : ''}<span>${esc(nomCourt(c))}</span></button>`).join('')}</div>` : '';
}
async function afficherHistorique(c, demande) {
  const histo = $('#r6-historique'), message = $('#r6-message');
  if (!c.moi) tk.filtre = {};
  montrerFiltres(!!c.moi);
  const toutes = filtrerParties(tk.parties, tk.filtre), parties = toutes.slice(0, tk.vues);
  histo.hidden = !tk.parties.length || !message.hidden;
  verifierVide();
  if (histo.hidden) return;
  const tour = (tk.tour = (tk.tour || 0) + 1);
  const videos = (tk.videos = await invoke('r6_videos').catch(() => ({})));
  if (tk.ouverte && !clipsListe.length) tk.clipsTous = await invoke('clips_liste').then(avecImages).catch(() => []);
  // Compte changé, ou filtre changé entre-temps (frappe rapide) : l'affichage suivant s'en charge
  if (demande !== r6.demande || tour !== tk.tour) return;
  const ecarts = c.moi ? gains(tk.toutes, tk.points || []) : new Map(), points = (p) => { const e = ecarts.get(p.partie); return e ? ` <small class="tk-gain ${e > 0 ? 'plus' : 'moins'}" title="Points classés">${e > 0 ? '+' : '−'}${Math.abs(e)}</small>` : ''; };
  const boutonVideo = (p) => (videos[p.partie] ? `<button class="petit r6-video" data-rounds="${esc(p.partie)}" data-titre="${esc(`${p.map || 'Rainbow Six'} · ${datePartieR6(p.date_ms)}`)}" title="Revoir tes rounds en vidéo"><svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="6" width="13" height="12" rx="2"/><path d="M16 10.5l5-3v9l-5-3"/></svg></button>` : '');
  const ligne = (p) => {
    const r = p.resultat;
    const date = `<span class="discret">${new Date(p.date_ms).toLocaleTimeString('fr-CH', { hour: '2-digit', minute: '2-digit' })}</span>`;
    const carte = `<span class="tk-carte">${planDe(p.map) ? `<i class="tk-map-image"${fondMap(p.map)}></i>` : ''}${esc(p.map || '—')}${MODES[p.mode] ? ` <small class="discret">${MODES[p.mode]}</small>` : ''}</span>`;
    if (c.moi) {
      const issue = !r ? '' : r.nous > r.eux ? 'gagnee' : r.nous < r.eux ? 'perdue' : '';
      const ops = r ? [...new Set(r.operateurs.filter(Boolean))].slice(0, 3).map((o) => icone(o)).join('') : '';
      // Partie relue après coup : score seulement ; sans résultat : rien
      const complet = r && !r.partiel;
      const ouverte = p.partie === tk.ouverte;
      return `<div class="r6-partie ${issue}" data-detail="${esc(p.partie)}" title="Voir le détail"><button class="tk-ouvrir" aria-expanded="${ouverte}" aria-label="Détail de la partie">${date}</button>${carte}
        <b>${r ? `${r.nous} – ${r.eux}` : ''}${points(p)}</b><span>${complet ? `${r.kills} / ${r.morts} / ${r.assists}${mvpHtml(p)}` : ''}</span>
        <span>${complet ? r.degats + ' dégâts' : ''}</span><span class="r6-ops">${ops}</span>${boutonVideo(p)}</div>${ouverte ? `<div class="tk-detail">${detailPartie(p, tk.lieux.filter((m) => m.partie === p.partie))}${clipsHtml(p)}</div>` : ''}`;
    }
    const lui = p.joueurs.find((j) => j.profil === c.profil.toLowerCase());
    const issue = !p.resultat ? '' : p.resultat.nous > p.resultat.eux ? 'gagnee' : p.resultat.nous < p.resultat.eux ? 'perdue' : '';
    // Son score a été gardé : la partie s'ouvre comme les tiennes
    const sien = p.resultat?.scores?.find((s) => s.profil === c.profil.toLowerCase()), ouverte = !!sien && p.partie === tk.ouverte;
    return `<div class="r6-partie ${issue}"${sien ? ` data-detail="${esc(p.partie)}" title="Voir le détail"` : ''}>${sien ? `<button class="tk-ouvrir" aria-expanded="${ouverte}" aria-label="Détail de la partie">${date}</button>` : date}${carte}<b>${lui?.avec ? 'Avec toi' : 'Contre toi'}</b>
      <span>${p.resultat ? `${p.resultat.nous} – ${p.resultat.eux}` : ''}</span>${sien ? `<span title="Ses kills / morts / assists">${sonScore(p, c.profil)}</span><span class="r6-ops">${sien.ops.slice(-3).map((o) => icone(o)).join('')}</span>` : `<span class="discret">sur ${esc(p.moi_pseudo)}</span><span></span>`}${boutonVideo(p)}</div>${ouverte ? `<div class="tk-detail">${detailPartie(p, tk.lieux.filter((m) => m.partie === p.partie))}${clipsHtml(p)}</div>` : ''}`;
  };
  // Le bilan d'un jour compte toutes ses parties, même celles sous « Voir plus »
  const vues = new Set(parties), jours = partiesParJour(toutes, ecarts).filter((j) => j.parties.some((p) => vues.has(p)));
  const titre = (j) => `<h3 class="tk-jour">${esc(j.nom)}${c.moi && j.v + j.d ? `<small><b class="plus">${j.v} V</b> <b class="moins">${j.d} D</b></small>${j.kd == null ? '' : `<small>KD ${j.kd.toFixed(2)}</small>`}${j.points ? `<small class="tk-gain ${j.points > 0 ? 'plus' : 'moins'}">${j.points > 0 ? '+' : '−'}${Math.abs(j.points)} points</small>` : ''}` : ''}</h3>`;
  $('#tk-histo-titre').innerHTML = `${c.moi ? 'Tes parties' : 'Vos parties'}${toutes.length < tk.parties.length ? ` <small class="discret">${toutes.length} sur ${tk.parties.length}</small>` : ''}`;
  $('#tk-liste').innerHTML = !parties.length ? '<p class="discret">Aucune partie ne correspond.</p>' : `${jours.map((j) => `${titre(j)}${j.parties.filter((p) => vues.has(p)).map(ligne).join('')}`).join('')}${toutes.length > tk.vues ? '<button class="petit tk-plus" data-plus>Voir plus</button>' : ''}`;
}

/** Filtres de l'historique : les maps et le bouton MVP suivent tes parties */
function montrerFiltres(moi) {
  const f = tk.filtre, maps = parFrequence(tk.parties.map((p) => p.map).filter(Boolean));
  $('#tk-filtres').hidden = !moi || tk.parties.length < 5;
  if (f.map && !maps.some(([m]) => m === f.map)) f.map = '';
  $('#tk-filtre-map').innerHTML = `<option value="">Toutes les maps</option>${maps.map(([m, n]) => `<option value="${esc(m)}"${m === f.map ? ' selected' : ''}>${esc(m)} (${n})</option>`).join('')}`;
  $('#tk-filtre-map').classList.toggle('actif', !!f.map);
  if ($('#tk-filtre-joueur').value.trim() !== (f.joueur || '').trim()) $('#tk-filtre-joueur').value = f.joueur || '';
  document.querySelectorAll('#tk-filtres [data-issue]').forEach((b) => { const oui = b.dataset.issue === f.issue; b.classList.toggle('actif', oui); b.setAttribute('aria-pressed', oui); });
  $('#tk-filtres [data-issue="mvp"]').hidden = f.issue !== 'mvp' && !tk.parties.some(estMvp);
}
function filtrerHistorique(change) {
  Object.assign(tk.filtre, change);
  tk.vues = 20;
  afficherHistorique(r6.choisi, r6.demande);
}
$('#tk-filtres').addEventListener('click', (e) => {
  const b = e.target.closest('[data-issue]');
  if (b) filtrerHistorique({ issue: tk.filtre.issue === b.dataset.issue ? '' : b.dataset.issue });
});
$('#tk-filtre-map').addEventListener('change', (e) => filtrerHistorique({ map: e.target.value }));
$('#tk-filtre-joueur').addEventListener('input', (e) => filtrerHistorique({ joueur: e.target.value }));

$('#r6-historique').addEventListener('click', (e) => {
  const b = e.target.closest('[data-rounds]'), joueur = e.target.closest('[data-joueur]'), partie = e.target.closest('[data-detail]'), clip = tk.clips?.[e.target.closest('[data-clip]')?.dataset.clip];
  if (clip) { allerA('clips'); return ouvrirEditeur(clip); }
  if (b) return revoirRounds(b.dataset.rounds, b.dataset.titre);
  if (joueur) { choisirJoueurR6(joueur.dataset.joueur, joueur.dataset.nom); return $('#r6-tracker').scrollIntoView(); }
  if (e.target.closest('[data-plus]')) tk.vues += 40;
  else if (partie) tk.ouverte = tk.ouverte === partie.dataset.detail ? '' : partie.dataset.detail;
  else return;
  afficherHistorique(r6.choisi, r6.demande).then(() => partie && document.querySelector(`[data-detail="${CSS.escape(partie.dataset.detail)}"] .tk-ouvrir`)?.focus());
});

/** Les rounds d'une partie, en vraie vidéo (réglage « Garder mes rounds ») */
function revoirRounds(partie, titre) {
  const manches = tk.videos?.[partie];
  if (!manches?.length) return toast("Ces vidéos n'ont pas été gardées.");
  ouvrirRounds({ titre, manches, source: async (manche) => { const v = await invoke('r6_video', { partie, manche }); return v && window.__TAURI__.core.convertFileSrc(v.chemin); } });
}

// Conseils du coach : un clic mène à la map concernée dans la carte de chaleur
let coachListe = [];
function afficherCoach(bilan, manches) {
  coachListe = conseils(bilan, manches, r6.choisi?.moi ? tk.parties : []);
  const zone = $('#r6-coach');
  zone.hidden = !coachListe.length;
  zone.innerHTML = coachListe.map((c, i) => carteConseil(c, i, c.map && manches.some((m) => m.map === c.map))).join('');
}
function carteConseil(c, i, lien) {
  const image = c.operateur ? icone(c.operateur) : `<svg class="coach-icone" viewBox="0 0 24 24" aria-hidden="true">${COACH_ICONES[c.genre]}</svg>`, b = lien ? 'button' : 'div';
  return `<${b} class="coach-conseil ${c.genre}" data-i="${i}" style="--i:${i}"${lien ? ' title="Voir dans le tracker"' : ''}>${image}<span><strong>${esc(c.titre)}</strong><small>${esc(c.detail)}</small></span></${b}>`;
}
const COACH_ICONES = {
  site: '<path d="M12 3l8 3v6c0 4.500-3.400 7.600-8 9-4.600-1.400-8-4.500-8-9V6z"/><path d="M9 12l2.200 2.200L15.200 10"/>',
  ban: '<circle cx="12" cy="12" r="8.5"/><path d="M6 6l12 12"/>',
  map: '<path d="M3 6l6-2 6 2 6-2v14l-6 2-6-2-6 2zM9 4v14M15 6v14"/>',
  mort: '<path d="M12 21s-7-6.3-7-11.5a7 7 0 0 1 14 0C19 14.700 12 21 12 21z"/><path d="M9.800 7.500l4.400 4.400M14.200 7.500l-4.400 4.400"/>',
  pause: '<circle cx="12" cy="12" r="8.500"/><path d="M10 9v6M14 9v6"/>',
  camp: '<path d="M4 19V11M10 19V5M16 19v-6M21 19H3"/>',
};
$('#r6-coach').addEventListener('click', async (e) => {
  const c = coachListe[e.target.closest('button[data-i]')?.dataset.i];
  if (!c) return;
  Object.assign(chaleur, { map: c.map, camp: '', genre: c.genre === 'mort' ? 'mort' : '' });
  tk.map = c.map;
  if (r6.bilan) afficherFiches();
  choisirOngletTracker('maps');
  $('#r6-chaleur').scrollIntoView({ behavior: 'smooth', block: 'center' });
  await dessinerChaleur();
  if (!c.centre || !chaleur.scene) return;
  const loin = (g) => Math.hypot(...g.centre.map((v, k) => v - c.centre[k]));
  const g = chaleur.scene.groupes.filter((x) => !x.kill).sort((a, b) => loin(a) - loin(b))[0];
  if (!g) return;
  chaleur.scene.choisir(g);
  chaleur.scene.viser(g);
});

// Tes maps, tes opérateurs, attaque et défense : d'après les parties suivies par l'app
function afficherBilanR6(c) {
  const b = c?.moi ? bilanDe(tk.parties) : null;
  r6.bilan = b;
  afficherCoach(b, chaleur.manches);
  $('#r6-maps').hidden = !b?.maps.length;
  $('#r6-operateurs').hidden = !b?.operateurs.length;
  verifierVide();
  if (b) afficherFiches();
}

// Ton impact dans les manches : ce que regardent les équipes pro
let campImpact = '';
function afficherImpact(manches) {
  const zone = $('#r6-impact'), i = impact(manches, campImpact), temps = parTemps(manches, campImpact);
  $('#r6-temps').hidden = !temps;
  const contre = contreOperateurs(manches);
  $('#r6-contre').hidden = !contre.length;
  if (contre.length) $('#r6-contre').innerHTML = contreHtml(contre);
  const duel = duels(manches, campImpact);
  $('#r6-duels').hidden = !duel;
  if (duel) $('#r6-duels').innerHTML = duelsHtml(duel, conseilDuels(duel));
  const armes = mesArmes(manches, campImpact);
  $('#r6-armes').hidden = !armes;
  if (armes) $('#r6-armes').innerHTML = armesHtml(armes, conseilArmes(armes), armesParAgent(manches, campImpact));
  const mire = visee(manches, campImpact);
  $('#r6-visee').hidden = !mire;
  if (mire) $('#r6-visee').innerHTML = viseeHtml(mire, conseilVisee(mire));
  if (temps) $('#r6-temps').innerHTML = graphiqueTemps(temps, conseilTemps(temps));
  zone.hidden = !impact(manches);
  if (zone.hidden) return;
  const p = (x) => Math.round(x * 100), choix = [['', 'Les deux camps'], ['attaque', 'Attaque'], ['defense', 'Défense']];
  const anneau = (x) => `<svg viewBox="0 0 80 80" aria-hidden="true"><circle cx="40" cy="40" r="33"/><circle class="v" cx="40" cy="40" r="33" pathLength="100" stroke-dasharray="${p(x)} 100"/></svg>`;
  const tuile = (titre, aide, corps, sous) => `<div class="im-tuile" title="${esc(aide)}"><small>${titre}</small>${corps}<span>${sous}</span></div>`;
  const conseil = conseilImpact(i), ouvre = i?.premier.gagnees.every((x) => x != null), moyenne = (x) => `moyenne : ${x}`;
  zone.innerHTML = `<div class="ch-tete"><h2 title="Moyennes : les autres joueurs, sur 2 025 manches classées">Ton impact${i ? ` <small>${i.manches} manches</small>` : ''}</h2><div class="choix-duree">${choix.map(([v, t]) => `<button data-camp="${v}" class="${v === campImpact ? 'actif' : ''}" aria-pressed="${v === campImpact}">${t}</button>`).join('')}</div></div>
    ${!i ? '<p class="discret">Pas encore assez de manches dans ce camp.</p>' : `<div class="im-grille">
      ${tuile('Manches utiles', 'Manches avec un kill, une survie ou une mort vengée. C\'est le KOST des joueurs pros, sans les objectifs.', `<div class="im-anneau">${anneau(i.utiles)}<b>${p(i.utiles)} %</b></div>`, moyenne(`${p(MOYENNES.utiles)} %`))}
      ${tuile('Premier sang', `Qui fait le premier kill de la manche : toi, ou celui qui te tue.${ouvre ? ` Ton équipe gagne ${p(i.premier.gagnees[0])} % des manches dans le premier cas, ${p(i.premier.gagnees[1])} % dans l'autre.` : ''}`, `<div class="im-duel"><b>${i.premier.faits}</b><i style="--p:${p(i.premier.faits / Math.max(1, i.premier.faits + i.premier.subis))}%"></i><b>${i.premier.subis}</b></div>`, ouvre ? `gagnées ${p(i.premier.gagnees[0])} · ${p(i.premier.gagnees[1])} %` : 'faits · subis')}
      ${tuile('Morts vengées', `Ton tueur est tombé dans les 10 secondes. Toi, tu as vengé ${i.venges} coéquipier${i.venges > 1 ? 's' : ''}.`, `<b class="im-gros">${i.vengees.morts ? p(i.vengees.n / i.vengees.morts) : 0} %</b>`, moyenne(`${p(MOYENNES.vengees)} %`))}
      ${tuile('Clutchs', 'Dernier de ton équipe en vie', `<b class="im-gros">${i.clutchs.gagnes}<em> / ${i.clutchs.total}</em></b>`, i.clutchs.record ? `record : 1 contre ${i.clutchs.record}` : 'aucun gagné')}
      ${i.avance ? tuile('À deux de plus', `Manches gagnées quand ton équipe a au moins deux joueurs d'avance : ${i.avance.gagnees} sur ${i.avance.n}.${i.retard ? ` Avec deux de moins : ${i.retard.gagnees} sur ${i.retard.n}.` : ''}`, `<b class="im-gros">${p(i.avance.part)} %</b>`, i.retard ? `2 de moins : ${p(i.retard.part)} %` : 'de manches gagnées') : ''}
      ${tuile('Survie', 'Manches finies en vie', `<b class="im-gros">${p(i.survie)} %</b>`, moyenne(`${p(MOYENNES.survie)} %`))}
      ${tuile('Kills par manche', 'Tes kills divisés par tes manches', `<b class="im-gros">${i.kills.toFixed(2)}</b>`, moyenne(MOYENNES.kills.toFixed(2)))}
    </div>${conseil ? `<p class="im-conseil">${esc(conseil)}</p>` : ''}`}`;
}
$('#r6-impact').addEventListener('click', (e) => {
  const b = e.target.closest('[data-camp]');
  if (!b) return;
  campImpact = b.dataset.camp;
  afficherImpact(chaleur.manches);
  $(`#r6-impact [data-camp="${campImpact}"]`).focus();
});

// Carte de chaleur : où tu tues et où tu meurs, map par map
const chaleur = { manches: [], map: '', genre: '', camp: '', scene: null, demande: 0, profil: '', relu: false };
function fermerChaleur() {
  chaleur.demande++;
  chaleur.scene?.detruire();
  chaleur.scene = null;
}
async function afficherChaleurR6(c, demande) {
  const manches = c.moi ? await invoke('r6_lieux', { profil: c.profil }).catch(() => []) : [];
  if (demande !== r6.demande) return;
  const pareil = chaleur.profil === c.profil && tk.lieux.length === manches.length;
  tk.lieux = manches;
  if (chaleur.profil !== c.profil) chaleur.map = '';
  chaleur.profil = c.profil;
  lieuxDePeriode();
  afficherCoach(r6.bilan, chaleur.manches);
  afficherImpact(chaleur.manches);
  if (!pareil && r6.bilan) afficherFiches();
  montrerChaleur(!pareil);
  // Replays encore sur le PC : lus une fois par lancement, en fond, puis la carte se complète
  if (c.moi && !chaleur.relu) {
    chaleur.relu = true;
    const n = await invoke('r6_lieux_relire').catch(() => 0);
    if (n && r6.choisi?.profil === c.profil && $('#page-r6').classList.contains('actif')) afficherChaleurR6(c, r6.demande);
  }
}
function montrerChaleur(redessiner) {
  const places = chaleur.manches.some((m) => m.lieux.length);
  $('#r6-chaleur').hidden = !places;
  verifierVide();
  if (!places) fermerChaleur();
  else if (redessiner || !chaleur.scene) dessinerChaleur();
}
function dessinerChaleur() {
  if (tk.onglet !== 'maps') return fermerChaleur();
  const maps = Object.entries(chaleur.manches.reduce((o, m) => ({ ...o, [m.map]: (o[m.map] || 0) + m.lieux.length }), {})).filter((m) => m[1]).sort((a, b) => b[1] - a[1]);
  if (!maps.some((m) => m[0] === chaleur.map)) chaleur.map = (maps.find((m) => m[0] === tk.map) || maps[0])[0];
  $('#ch-maps').innerHTML = maps.map(([nom, n]) => `<button role="tab" aria-selected="${nom === chaleur.map}" class="${nom === chaleur.map ? 'actif' : ''}" data-map="${esc(nom)}">${esc(nom)}<small>${n}</small></button>`).join('');
  document.querySelectorAll('#r6-chaleur [data-ch]').forEach((g) => g.querySelectorAll('button').forEach((b) => { const oui = b.dataset.v === chaleur[g.dataset.ch]; b.classList.toggle('actif', oui); b.setAttribute('aria-pressed', oui); }));
  const points = pointsDe(chaleur.manches, chaleur);
  fermerChaleur();
  ficheChaleur(null, points);
  $('#ch-etages').innerHTML = '';
  if (!points.length || !$('#page-r6').classList.contains('actif')) return ($('#ch-scene').innerHTML = '');
  chaleur.scene = creerChaleur($('#ch-scene'), { map: chaleur.map, points, surChoix: (g) => ficheChaleur(g, points) });
  montrerEtages();
}
/** Un bouton par étage, du haut vers le bas, avec ce qu'il s'y passe */
function montrerEtages() {
  const { etages, etage } = chaleur.scene;
  $('#ch-etages').innerHTML = etages.length < 2 ? '' : etages.map((n, i) => `<button data-etage="${i}" class="${i === etage ? 'actif' : ''}" aria-pressed="${i === etage}" title="Étage ${i + 1} : ${n} kill${n > 1 ? 's' : ''} et morts">${i + 1}</button>`).reverse().join('');
}
function ficheChaleur(g, points) {
  const zone = $('#ch-fiche');
  if (g) {
    const r = resumer(g);
    zone.innerHTML = `<strong class="${g.kill ? 'kill' : 'mort'}">${r.titre}</strong>${r.details.map((d) => `<span>${esc(d)}</span>`).join('')}<small>Les traits montrent ${g.kill ? 'où étaient tes cibles' : "d'où venaient les tirs"}.</small>`;
    return;
  }
  const k = points.filter((p) => p.kill).length, m = points.length - k;
  zone.innerHTML = points.length
    ? `${k ? `<span><i class="kill"></i>${k} kill${k > 1 ? 's' : ''}</span>` : ''}${m ? `<span><i class="mort"></i>${m} mort${m > 1 ? 's' : ''}</span>` : ''}<small>Clique sur un rond pour voir d'où ça tirait.</small>`
    : '<span>Rien ici avec ces filtres.</span>';
}
$('#r6-chaleur').addEventListener('click', (e) => {
  const map = e.target.closest('[data-map]'), choix = e.target.closest('[data-ch] button'), etage = e.target.closest('[data-etage]');
  if (map) {
    chaleur.map = map.dataset.map;
    if (r6.bilan?.maps.some((m) => m.nom === chaleur.map)) { tk.map = chaleur.map; afficherFiches(); }
  }
  else if (choix) chaleur[choix.parentElement.dataset.ch] = choix.dataset.v;
  if (map || choix) return dessinerChaleur();
  if (!etage) return;
  chaleur.scene?.monter(Number(etage.dataset.etage));
  montrerEtages();
  $(`#ch-etages [data-etage="${etage.dataset.etage}"]`).focus();
});

// Tes coéquipiers réguliers : avec qui tu gagnes le plus (tous tes comptes)
async function afficherDuosR6(moi, demande) {
  const zone = $('#r6-duos');
  $('#r6-potes').hidden = true;
  tk.potes = [];
  if (!moi) return (zone.hidden = true);
  const d = await invoke('r6_duos').catch(() => null);
  if (demande !== r6.demande) return;
  zone.hidden = !d?.duos.length;
  verifierVide();
  if (zone.hidden) return;
  const moyenne = d.jouees ? d.victoires / d.jouees : 0;
  const ligne = (x, i) => {
    const taux = x.victoires / x.jouees;
    const ecart = Math.round(100 * (taux - moyenne));
    const kd = x.morts ? (x.kills / x.morts).toFixed(2) : '';
    return `<button class="r6-duo${i === 0 ? ' premier' : ''}" data-duo="${esc(x.profil)}" data-nom="${esc(x.pseudo)}"
      title="${x.victoires} victoire${x.victoires > 1 ? 's' : ''} sur ${x.jouees} partie${x.jouees > 1 ? 's' : ''}${kd ? ` · ton KD avec lui : ${kd}` : ''}">
      <span class="place">${i === 0 ? '♛' : i + 1}</span>
      <span class="nom">${esc(x.pseudo)}<small>${x.parties} partie${x.parties > 1 ? 's' : ''} ensemble</small></span>
      <span class="barre"><i style="width:${Math.round(100 * taux)}%"></i></span>
      <span class="taux">${Math.round(100 * taux)} %</span>
      <span class="ecart ${ecart > 0 ? 'plus' : ecart < 0 ? 'moins' : ''}">${ecart > 0 ? '+' : ''}${ecart} %</span>
    </button>`;
  };
  zone.innerHTML = `<h2>Tes duos<small class="discret">${Math.round(100 * moyenne)} % de victoires en moyenne</small></h2>${d.duos.slice(0, 8).map(ligne).join('')}`;
  afficherPotes(d.duos, demande);
}
/** Classement avec tes coéquipiers les plus fréquents (stats de la saison) */
async function afficherPotes(duos, demande) {
  if (!reglages.tracker_r6) return;
  const moi = r6.choisi, l = [...duos].sort((a, b) => b.parties - a.parties).slice(0, 7);
  const stats = await invoke('r6_stats', { joueurs: [moi, ...l].map((j) => [j.profil, j.pseudo]) }).catch(() => ({}));
  if (demande !== r6.demande) return;
  tk.potes = [{ ...moi, moi: true }, ...l].map((j) => ({ profil: j.profil, pseudo: j.pseudo, moi: !!j.moi, stats: stats[j.profil.toLowerCase()] }));
  montrerPotes();
}
/** Classement des potes, dans la flex ou le solo/duo selon le filtre */
function montrerPotes() {
  const rangs = classement(tk.potes, tk.mode);
  $('#r6-potes').hidden = rangs.length < 2;
  if (rangs.length > 1) $('#r6-potes').innerHTML = tableauClassement(rangs, tk.mode);
}

for (const z of ['#r6-duos', '#r6-potes', '#r6-rivaux', '#r6-equipe']) $(z).addEventListener('click', (e) => {
  const b = e.target.closest('[data-duo]');
  if (b) choisirJoueurR6(b.dataset.duo, b.dataset.nom);
});

window.__TAURI__.event.listen('degats', () => {
  if ($('#page-r6').classList.contains('actif')) chargerR6();
});


/* ---------- Copier le diagnostic ---------- */

function carteDeLInterface() {
  const gl = document.createElement('canvas').getContext('webgl2'), x = gl?.getExtension('WEBGL_debug_renderer_info');
  const nom = !gl ? 'WebGL 2 indisponible' : gl.getParameter(x ? x.UNMASKED_RENDERER_WEBGL : gl.RENDERER);
  gl?.getExtension('WEBGL_lose_context')?.loseContext();
  return nom;
}
async function redigerDiagnostic() {
  const [moteur, clips] = await Promise.all([invoke('diagnostic_moteur').catch(() => null), invoke('clips_etat').catch(() => null)]);
  const page = document.querySelector('.page.actif')?.id.replace('page-', ''), oui = Object.entries(reglages || {}).filter(([, v]) => v === true).map(([k]) => k);
  return `R6 Cagoule ${moteur?.version ?? '?'} · ${new Date().toLocaleString('fr-CH')}\n\n${rediger([
    ['PC', [moteur?.windows && `Windows ${moteur.windows}`, moteur?.pilote && `Pilote graphique : ${moteur.pilote}`, `Page ${page}, ${innerWidth} × ${innerHeight} à ${Math.round(devicePixelRatio * 100)} %`, `Dessinée par ${carteDeLInterface()}`].filter(Boolean)],
    ['Clips', [clips?.enregistrement ? 'Enregistrement en cours' : 'Pas d\'enregistrement en cours', clips?.probleme].filter(Boolean)],
    ['Plantages de l\'app', (moteur?.plantages || []).map((x) => x.replace(/^\d+/, (t) => new Date(t * 1000).toLocaleString('fr-CH')))],
    ...(suivi ? lignesSuivi(suivi) : []),
    ['Journal des clips', moteur?.journal || []],
    ['Réglages activés', oui.length ? [oui.join(', ')] : []],
  ])}`;
}
$('#btn-diagnostic').addEventListener('click', async (e) => {
  const b = e.currentTarget;
  b.classList.add('chargement');
  try {
    await navigator.clipboard.writeText(await redigerDiagnostic());
    toast('Diagnostic copié. Colle-le à Claude ou à un pote.');
  } catch (err) {
    toast(`Copie impossible : ${err}`, 6000);
  } finally { b.classList.remove('chargement'); }
});

/* ---------- Sauvegarde des réglages sur le serveur R6 Cagoule ----------
   Réglages et jeux, chiffrés ici (AES-GCM, clé tirée du code) : le serveur ne garde que
   du texte illisible, rangé sous l'empreinte du code. Le code (16 caractères) permet de tout récupérer ailleurs. */
const ALPHABET_CODE = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const sauvegarde = { minuteur: null, enCours: false, erreur: '' };

const normaliserCode = (c) => String(c || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
const codeValide = (c) => normaliserCode(c).length === 16 && [...normaliserCode(c)].every((x) => ALPHABET_CODE.includes(x));
const formaterCode = (c) => normaliserCode(c).match(/.{1,4}/g)?.join('-') || '';

function nouveauCode() {
  const o = crypto.getRandomValues(new Uint8Array(16));
  return formaterCode([...o].map((x) => ALPHABET_CODE[x & 31]).join(''));
}

// Le code est aussi gardé par l'interface : si config.json est perdu, on peut encore proposer de restaurer
function codeSauvegardeLocal() {
  try {
    return localStorage.getItem('sauvegardeCode') || '';
  } catch {
    return '';
  }
}
function lireLocal(cle) {
  try { return localStorage.getItem(cle); } catch { return null; }
}
function memoriserLocal(cle, valeur) {
  try {
    if (valeur == null) localStorage.removeItem(cle);
    else localStorage.setItem(cle, String(valeur));
  } catch {}
}

const enBase64 = (o) => {
  let t = '';
  for (let i = 0; i < o.length; i += 0x8000) t += String.fromCharCode(...o.subarray(i, i + 0x8000));
  return btoa(t);
};
const depuisBase64 = (b) => Uint8Array.from(atob(b), (c) => c.charCodeAt(0));
const enHex = (buf) => [...new Uint8Array(buf)].map((x) => x.toString(16).padStart(2, '0')).join('');

/** Les codes de FPS Cagoule se lisent aussi, mais on n'écrit jamais dans sa sauvegarde : `app` change le rangement et la clé */
async function clesSauvegarde(code, app = 'r6-cagoule') {
  const n = normaliserCode(code), te = new TextEncoder();
  const id = enHex(await crypto.subtle.digest('SHA-256', te.encode(app + '/sauvegarde/id/' + n)));
  const base = await crypto.subtle.importKey('raw', te.encode(n), 'PBKDF2', false, ['deriveKey']);
  const cle = await crypto.subtle.deriveKey(
    { name: 'PBKDF2', salt: te.encode(app + '/sauvegarde/cle'), iterations: 200000, hash: 'SHA-256' },
    base,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt']
  );
  return { id, cle };
}

async function chiffrer(cle, texte) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const c = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, cle, new TextEncoder().encode(texte)));
  const tout = new Uint8Array(12 + c.length);
  tout.set(iv);
  tout.set(c, 12);
  return enBase64(tout);
}

async function dechiffrer(cle, b64) {
  const o = depuisBase64(b64);
  return new TextDecoder().decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: o.slice(0, 12) }, cle, o.slice(12)));
}

async function contenuSauvegarde() {
  return {
    v: 1,
    reglages: { ...reglages, sauvegarde_code: null },
    profils: await invoke('profils_get'),
  };
}

/** Après chaque changement : sauvegarde 15 s plus tard (une seule pour une rafale de clics) */
function planifierSauvegarde() {
  if (!reglages?.sauvegarde_code || !reglages.assistant_fait) return;
  clearTimeout(sauvegarde.minuteur);
  sauvegarde.minuteur = setTimeout(() => sauvegarderMaintenant(), 15000);
}

async function sauvegarderMaintenant(forcer = false) {
  const code = reglages?.sauvegarde_code;
  if (!code || sauvegarde.enCours) return;
  sauvegarde.enCours = true;
  try {
    const contenu = await contenuSauvegarde();
    const texte = JSON.stringify(contenu);
    const empreinte = enHex(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(normaliserCode(code) + texte)));
    let derniere = '';
    try {
      derniere = localStorage.getItem('sauvegardeEmpreinte') || '';
    } catch {}
    if (forcer || empreinte !== derniere) {
      const { id, cle } = await clesSauvegarde(code);
      await invoke('sauvegarde_envoyer', { id, donnees: await chiffrer(cle, JSON.stringify({ ...contenu, date: Date.now(), version: etat?.version })) });
      memoriserLocal('sauvegardeEmpreinte', empreinte);
    }
    memoriserLocal('sauvegardeDate', Date.now());
    sauvegarde.erreur = '';
  } catch (err) {
    sauvegarde.erreur = String(err);
  } finally {
    sauvegarde.enCours = false;
    afficherSauvegarde();
  }
}

function depuisQuand(ms) {
  const m = Math.round((Date.now() - ms) / 60000);
  if (m < 1) return 'à l\'instant';
  if (m < 60) return `il y a ${m} min`;
  if (m < 48 * 60) return `il y a ${Math.round(m / 60)} h`;
  return `il y a ${Math.round(m / 1440)} jours`;
}

function afficherSauvegarde() {
  if (!reglages) return;
  const actif = !!reglages.sauvegarde_code;
  $('#sauvegarde-actif').checked = actif;
  $('#btn-sauvegarde-code').hidden = !actif;
  let date = 0;
  try {
    date = Number(localStorage.getItem('sauvegardeDate')) || 0;
  } catch {}
  $('#sauvegarde-etat').textContent = !actif
    ? 'Réglages et jeux gardés sur le serveur R6 Cagoule, chiffrés : lisibles seulement avec ton code.'
    : sauvegarde.erreur
      ? `Pas sauvegardé : ${sauvegarde.erreur}`
      : date
        ? `Sauvegardé ${depuisQuand(date)} · chiffré avec ton code`
        : 'Première sauvegarde en cours…';
  $('#sauvegarde-etat').classList.toggle('alerte-texte', actif && !!sauvegarde.erreur);
}

$('#sauvegarde-actif').addEventListener('change', async (e) => {
  if (e.target.checked) {
    if (!crypto?.subtle) {
      e.target.checked = false;
      return toast('Chiffrement indisponible sur ce PC.');
    }
    reglages.sauvegarde_code = codeSauvegardeLocal() || nouveauCode();
    memoriserLocal('sauvegardeCode', reglages.sauvegarde_code);
    await appel('reglages_set', { reglages });
    afficherSauvegarde();
    sauvegarderMaintenant(true);
    montrerCodeSauvegarde();
  } else {
    reglages.sauvegarde_code = null;
    memoriserLocal('sauvegardeCode', null);
    memoriserLocal('sauvegardeDate', null);
    memoriserLocal('sauvegardeEmpreinte', null);
    await appel('reglages_set', { reglages });
    afficherSauvegarde();
  }
});

async function montrerCodeSauvegarde() {
  const code = reglages.sauvegarde_code;
  const copier = () => navigator.clipboard.writeText(code).then(() => true, () => false);
  const copie = await copier();
  const encore = await confirmer(
    'Ton code de sauvegarde',
    `<div class="code-sauvegarde">${esc(code)}</div>
     <p class="discret">${copie ? 'Copié. ' : ''}Garde-le bien (Discord, notes…) : sur un autre PC, il récupère tes réglages et tes jeux.</p>`,
    'Copier',
    { non: 'Fermer' }
  );
  if (encore && (await copier())) toast('Code copié');
}
$('#btn-sauvegarde-code').addEventListener('click', montrerCodeSauvegarde);
$('#btn-sauvegarde-restaurer').addEventListener('click', () => restaurerSauvegarde());

/** Cherche les sauvegardes d'un code, en fait choisir une et l'applique */
async function restaurerSauvegarde({ assistant: depuisAssistant = false, code = '' } = {}) {
  if (!crypto?.subtle) return toast('Chiffrement indisponible sur ce PC.');
  code = code || reglages?.sauvegarde_code || codeSauvegardeLocal();
  const assistantOuvert = !$('#assistant').hidden;
  if (assistantOuvert) $('#assistant').hidden = true;
  try {
    const ok = await confirmer(
      'Récupérer mes réglages',
      `<p>Ton code de sauvegarde :</p><input id="code-restaurer" class="code-sauvegarde-champ" value="${esc(code)}" placeholder="XXXX-XXXX-XXXX-XXXX" spellcheck="false" autocomplete="off">`,
      'Chercher'
    );
    if (!ok) return;
    code = formaterCode($('#code-restaurer').value);
    if (!codeValide(code)) return toast('Code incomplet : 16 lettres et chiffres.');
    toast('Recherche de ta sauvegarde…');
    const versions = [];
    let source = '';
    for (const app of ['r6-cagoule', 'fps-cagoule']) {
      const { id, cle } = await clesSauvegarde(code, app);
      const r = await invoke('sauvegarde_lire', { id });
      for (const v of r?.versions || []) {
        try {
          versions.push({ quand: v.quand, d: JSON.parse(await dechiffrer(cle, v.donnees)) });
        } catch {}
      }
      if (versions.length) { source = app; break; }
    }
    if (!versions.length) return toast('Aucune sauvegarde pour ce code.', 6000);
    const date = (ms) => new Date(ms).toLocaleString('fr-CH', { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' });
    const choix = await confirmer(
      'Quelle sauvegarde ?',
      `<div class="choix-sauvegardes">${versions
        .map(
          (v, i) => `<label class="choix-sauvegarde"><input type="radio" name="version-sauvegarde" value="${i}" ${i === 0 ? 'checked' : ''}>
          <span><strong>${date(v.quand)}</strong><small class="discret">${v.d.profils?.length || 0} jeux${source === 'fps-cagoule' ? ' · FPS Cagoule' : ''}</small></span></label>`
        )
        .join('')}</div>`,
      'Restaurer'
    );
    if (!choix) return;
    const d = versions[Number(document.querySelector('input[name="version-sauvegarde"]:checked')?.value) || 0].d;
    // Réglages et jeux
    const connus = Object.fromEntries(Object.entries(d.reglages || {}).filter(([k]) => k in reglages));
    if (source === 'fps-cagoule') connus.autres_jeux = true;
    // Code de FPS Cagoule : lu une fois, mais il reste à lui (sinon les deux apps s'effaceraient l'une l'autre)
    const sien = source === 'fps-cagoule' ? reglages.sauvegarde_code : code;
    Object.assign(reglages, connus, { sauvegarde_code: sien, assistant_fait: !depuisAssistant });
    if (sien) memoriserLocal('sauvegardeCode', sien);
    await appel('reglages_set', { reglages });
    if (Array.isArray(d.profils) && d.profils.length) {
      profils = d.profils;
      await appel('profils_set', { profils });
      await lireVignettes();
    }
    afficherReglages();
    if (depuisAssistant) Object.assign(assistant, { clips: reglages.clips, auto: reglages.clips_auto, suivi: reglages.tracker_r6, autres: reglages.autres_jeux });
    toast('Réglages récupérés');
  } catch (err) {
    toast(String(err), 7000);
  } finally {
    if (assistantOuvert) $('#assistant').hidden = false;
  }
}

/** Au démarrage : réglages perdus (code connu de l'interface mais plus dans config.json), ou sauvegarde du jour */
async function verifierSauvegarde() {
  const local = codeSauvegardeLocal();
  if (!reglages.sauvegarde_code && local) {
    const oui = await confirmer('Réglages perdus ?', '<p>Tes réglages ont été remis à zéro. Les récupérer depuis ta sauvegarde ?</p>', 'Récupérer', { non: 'Non merci' });
    if (oui) return restaurerSauvegarde({ code: local });
    memoriserLocal('sauvegardeCode', null);
    return;
  }
  if (!reglages.sauvegarde_code) return;
  if (!local) memoriserLocal('sauvegardeCode', reglages.sauvegarde_code);
  let date = 0;
  try {
    date = Number(localStorage.getItem('sauvegardeDate')) || 0;
  } catch {}
  // Un contrôle par jour, si un envoi a raté
  if (Date.now() - date > 24 * 3600e3) sauvegarderMaintenant();
}


/* ---------- Recherche rapide (Ctrl+K) : pages et réglages ---------- */
const sansAccents = (t) => String(t || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
// Mots qu'on tape souvent et qui ne sont pas dans les titres
const MOTS_PAGES = {
  accueil: 'tableau bord session semaine rang',
  r6: 'rainbow six siege tracker rang ranked kd duo stats degats coach carte chaleur replay historique parties manche match map video rounds joueur',
  clips: 'video enregistrer medal replay montage partage discord touche f8 best of',
  trophees: 'succes medailles recompenses objectifs',
  reglages: 'parametres options sauvegarde code mise a jour demarrage windows ubisoft ctrl+x touche raccourci tableau tracker en jeu',
};
// Index des éléments fixes de l'interface, pris avant que les listes dynamiques ne se remplissent
const indexFixe = [];
document.querySelectorAll('.page').forEach((page) => {
  const id = page.id.replace('page-', '');
  page.querySelectorAll('h2, h3, label.bascule, label.option-partie').forEach((el) => {
    if (el.closest('#r6-profil, #r6-progres, #r6-saisons, #r6-historique, #r6-duos, #r6-potes, #r6-rivaux, #r6-equipe, #r6-resultats')) return;
    const titre = (el.matches('label') ? el.textContent : el.childNodes[0]?.textContent || el.textContent).replace(/\s+/g, ' ').trim();
    if (titre.length < 3 || titre.length > 70) return;
    indexFixe.push({ titre, page: id, el });
  });
});

function nomPage(id) {
  const b = document.querySelector(`nav button[data-page="${id}"] span`);
  return b ? b.textContent : id === 'reglages' ? 'Réglages' : id;
}

function entreesRecherche() {
  const pages = [...document.querySelectorAll('button[data-page]')]
    .filter((b) => getComputedStyle(b).display !== 'none' || b.id === 'btn-coin-reglages')
    .map((b) => ({ titre: nomPage(b.dataset.page), sous: 'Page', page: b.dataset.page, mots: MOTS_PAGES[b.dataset.page] || '', poids: 3 }));
  const fixes = indexFixe.map((x) => {
    const onglet = x.el.closest('.reglages-panneau')?.dataset.panneau;
    return { ...x, sous: onglet ? `Réglages · ${NOMS_ONGLETS_REGLAGES[onglet]}` : nomPage(x.page), poids: 2 };
  });
  return [...pages, ...fixes];
}

const recherche = { resultats: [], choisi: 0 };

function chercherDans(texte) {
  const mots = sansAccents(texte).split(/\s+/).filter(Boolean);
  if (!mots.length) return entreesRecherche().filter((e) => e.sous === 'Page');
  const vus = new Set();
  return entreesRecherche()
    .map((e) => {
      const titre = sansAccents(e.titre), tout = `${titre} ${sansAccents(e.sous)} ${sansAccents(e.mots)}`;
      if (!mots.every((m) => tout.includes(m))) return null;
      // Le titre compte plus que les mots-clés ; le début du titre plus que le reste
      const score = e.poids + mots.reduce((s, m) => s + (titre.startsWith(m) ? 4 : titre.includes(m) ? 2 : sansAccents(e.mots).startsWith(m) ? 1 : 0), 0);
      return { ...e, score };
    })
    .filter((e) => e && !vus.has(e.titre + e.sous) && vus.add(e.titre + e.sous))
    .sort((a, b) => b.score - a.score)
    .slice(0, 9);
}

function afficherRecherche() {
  recherche.resultats = chercherDans($('#recherche-texte').value);
  recherche.choisi = Math.min(recherche.choisi, Math.max(0, recherche.resultats.length - 1));
  $('#recherche-resultats').innerHTML = recherche.resultats.length
    ? recherche.resultats
        .map((r, i) => {
          const icone = document.querySelector(`nav button[data-page="${r.page}"] svg, #btn-coin-reglages[data-page="${r.page}"] svg`)?.outerHTML || '';
          return `<li role="option" data-i="${i}" class="${i === recherche.choisi ? 'actif' : ''}" aria-selected="${i === recherche.choisi}">
          <span class="recherche-icone">${icone}</span><span class="recherche-titre">${esc(r.titre)}</span><small>${esc(r.sous)}</small></li>`;
        })
        .join('')
    : '<li class="vide">Rien trouvé</li>';
}

function ouvrirRecherche() {
  if (!$('#fenetre').hidden || !$('#assistant').hidden) return;
  $('#recherche').hidden = false;
  $('#recherche-texte').value = '';
  recherche.choisi = 0;
  afficherRecherche();
  $('#recherche-texte').focus();
}
const fermerRecherche = () => ($('#recherche').hidden = true);

/** Va au résultat : sa page, son onglet, puis le fait clignoter */
async function allerAuResultat(r) {
  fermerRecherche();
  if (!r) return;
  allerA(r.page);
  const el = r.el;
  if (!el) return;
  const onglet = el.closest('.reglages-panneau')?.dataset.panneau;
  if (onglet) ouvrirReglages(onglet);
  requestAnimationFrame(() => {
    const cible = el.closest('label.bascule') || el.closest('.carte') || el;
    cible.scrollIntoView({ behavior: 'smooth', block: 'center' });
    cible.classList.remove('trouve');
    void cible.offsetWidth;
    cible.classList.add('trouve');
    setTimeout(() => cible.classList.remove('trouve'), 2200);
  });
}

$('#btn-recherche').addEventListener('click', ouvrirRecherche);
$('#recherche').addEventListener('click', (e) => {
  if (e.target.id === 'recherche') return fermerRecherche();
  const li = e.target.closest('li[data-i]');
  if (li) allerAuResultat(recherche.resultats[Number(li.dataset.i)]);
});
$('#recherche-texte').addEventListener('input', () => {
  recherche.choisi = 0;
  afficherRecherche();
});
$('#recherche-texte').addEventListener('keydown', (e) => {
  if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
    e.preventDefault();
    const n = recherche.resultats.length;
    if (n) recherche.choisi = (recherche.choisi + (e.key === 'ArrowDown' ? 1 : n - 1)) % n;
    afficherRecherche();
    document.querySelector('#recherche-resultats li.actif')?.scrollIntoView({ block: 'nearest' });
  } else if (e.key === 'Enter') {
    e.preventDefault();
    allerAuResultat(recherche.resultats[recherche.choisi]);
  } else if (e.key === 'Escape') fermerRecherche();
});
document.addEventListener('keydown', (e) => {
  if ((e.ctrlKey || e.metaKey) && !e.altKey && e.key.toLowerCase() === 'k') {
    e.preventDefault();
    if ($('#recherche').hidden) ouvrirRecherche();
    else fermerRecherche();
  }
});


/* ---------- Page Réglages : tout au même endroit, en onglets ---------- */
const NOMS_ONGLETS_REGLAGES = { general: 'Général', clips: 'Clips', r6: 'Rainbow Six', sauvegarde: 'Sauvegarde' };
let ongletReglages = 'general';
try {
  if (NOMS_ONGLETS_REGLAGES[localStorage.getItem('ongletReglages')]) ongletReglages = localStorage.getItem('ongletReglages');
} catch {}

function montrerOngletReglages() {
  document.querySelectorAll('[data-onglet-reglages]').forEach((b) => {
    const actif = b.dataset.ongletReglages === ongletReglages;
    b.classList.toggle('actif', actif);
    b.setAttribute('aria-selected', String(actif));
  });
  document.querySelectorAll('.reglages-panneau').forEach((p) => (p.hidden = p.dataset.panneau !== ongletReglages));
}
montrerOngletReglages();

/** Ce que chaque onglet doit charger quand il s'affiche */
function chargerOngletReglages() {
  if (ongletReglages === 'clips') chargerClips();
  if (ongletReglages === 'sauvegarde' || ongletReglages === 'r6') afficherReglages();
}

function choisirOngletReglages(onglet) {
  ongletReglages = onglet;
  memoriserLocal('ongletReglages', onglet);
  montrerOngletReglages();
  chargerOngletReglages();
}

/** Ouvre la page Réglages sur un onglet (boutons « Réglages » des pages) */
function ouvrirReglages(onglet) {
  ongletReglages = onglet;
  memoriserLocal('ongletReglages', onglet);
  montrerOngletReglages();
  if (!$('#page-reglages').classList.contains('actif')) allerA('reglages');
  else chargerOngletReglages();
}

document.querySelectorAll('[data-onglet-reglages]').forEach((b) => b.addEventListener('click', () => choisirOngletReglages(b.dataset.ongletReglages)));
// La roue dentée ouvre l'onglet de la page où l'on est (Clips, Rainbow Six)
const ONGLET_DE_PAGE = { clips: 'clips', r6: 'r6' };
document.addEventListener(
  'click',
  (e) => {
    if (!e.target.closest('#btn-coin-reglages')) return;
    const page = document.querySelector('.page.actif')?.id.replace('page-', '');
    if (ONGLET_DE_PAGE[page]) {
      ongletReglages = ONGLET_DE_PAGE[page];
      memoriserLocal('ongletReglages', ongletReglages);
      montrerOngletReglages();
    }
  },
  true
);
document.addEventListener('click', (e) => {
  const b = e.target.closest('[data-vers-reglages]');
  if (b) ouvrirReglages(b.dataset.versReglages);
});
