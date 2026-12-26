// Tableau de la partie de R6 (Ctrl+X), d'après les replays des manches déjà jouées : score, K/D/A, HS %, dégâts,
// opérateurs, joueurs déjà croisés (contre / avec, sur chacun de tes comptes) et groupes (une couleur chacun).
import { avecPartis, mvp, PARTI, record, niveauEquipe, soiree, MODES, beteNoire, duel, empreinte, favori, forme, groupesDe, leursArrivees, leursOperateurs, menace, petitCompte, premiersKills, prochaine, rangPour, resultat, sesArmes, sesManches, tesMeilleurs, toiSur, sitesAChoisir, sitesExclus, siteProbable } from './tableau-calculs.js';
import { suiviHtml } from './suivi-jeu.js';
import { conseils } from './coach.js';
import { bilanDe, nomSite } from './tracker.js';
import { retenir } from './impact.js';

const { invoke } = window.__TAURI__.core;
const esc = escOp;

// Petit écran : tout le tableau rétrécit d'un bloc, rien n'est coupé (il lui faut 1240 × 780)
const ajuster = () => (document.body.style.zoom = Math.min(1, window.innerWidth / 1240, window.innerHeight / 780));
ajuster();
addEventListener('resize', ajuster);

const nomme = (l) => l.map((x) => `${esc(x.pseudo)}${x.n ? ` (${x.n} partie${x.n > 1 ? 's' : ''})` : ''}`).join(', ');

// Rang : son logo seul (rangs.js), le nom au survol
function badge(id, saison, r = null) {
  return `<span class="rang">${r ? logoPlace(r, saison, 20) + texteLegende(r.legende) : logoRang(id, saison, 20)}</span>`;
}

// Ton historique, relu une fois par partie (il ne change qu'à la fin)
let histo = { cle: '', parties: [], duels: [] };
let enChemin = { cle: '' };
async function chargerHistorique(b) {
  const profil = b?.joueurs.find((j) => j.pseudo === b.moi)?.profil, cle = `${b?.partie}|${profil}`;
  if (!profil || histo.cle === cle) return;
  if (enChemin.cle !== cle) {
    enChemin = { cle, fini: Promise.all([invoke('r6_historique', { profil }).catch(() => []), invoke('r6_duels', { profil }).catch(() => ({}))]) };
  }
  const [parties, duels] = await enChemin.fini;
  histo = { cle, parties, duels: Object.entries(duels || {}).map(([nom, [kills, morts]]) => ({ nom, kills, morts, n: kills + morts, taux: kills / (kills + morts) })) };
}

// Partie finie : ce qu'il faut en retenir (tes manches, lues une seule fois). true si c'est nouveau
let retenu = { cle: '', points: [] };
async function chargerRetenu(b) {
  const cle = b && resultat(b) != null ? `${b.partie}|${b.manche}` : '';
  if (!cle || retenu.cle === cle) return false;
  retenu = { cle, points: [] };
  const points = retenir(await invoke('r6_lieux_partie', { partie: b.partie }).catch(() => []));
  if (retenu.cle === cle) retenu.points = points;
  return points.length > 0;
}

// Tes sites en défense sur cette map, et ceux qu'ils ne peuvent plus prendre, relus à chaque manche. true si une liste a changé
let mesSites = { cle: '', liste: [], exclus: [], probable: null };
async function chargerSites(b) {
  const profil = b?.joueurs.find((j) => j.pseudo === b.moi)?.profil, cle = profil && b.map ? `${b.partie}|${b.manche}|${profil}|${b.map}` : '';
  if (!cle || mesSites.cle === cle) return false;
  mesSites = { cle, liste: [], exclus: [], probable: null };
  const manche = b.debut ? 1 : (b.manche || 0) + 1;
  const [joues, sites, lieux] = await Promise.all([invoke('r6_sites_joues', { map: b.map, partie: b.partie || '' }).catch(() => []), invoke('r6_sites', { profil, map: b.map, partie: b.partie || '', manche }).catch(() => []), manche > 1 ? invoke('r6_lieux_partie', { partie: b.partie }).catch(() => []) : []]);
  const liste = sitesAChoisir(sites), exclus = sitesExclus(lieux, manche), probable = siteProbable(joues, exclus);
  if (mesSites.cle === cle) Object.assign(mesSites, { liste, exclus, probable });
  return liste.length + exclus.length > 0 || !!probable;
}

// Deux vues dans la même fenêtre, une touche chacune (réglages) : le scoreboard et le tracker des joueurs
let touches = { scores: 'Ctrl + X', tracker: 'F7' }, vue = 'scores';
const reglagesLus = Promise.all([invoke('reglages_get').catch(() => null), invoke('tableau_vue', { vue: null }).catch(() => null)]).then(([r, v]) => {
  touches = { scores: r?.tableau_touche?.nom || touches.scores, tracker: r?.tracker_touche?.nom || touches.tracker };
  vue = v || vue;
});
const toucheHtml = (nom) => nom.split(' + ').map((t) => `<kbd>${t.replace(/[<&]/g, (c) => (c === '<' ? '&lt;' : '&amp;'))}</kbd>`).join('+');
const onglet = (v, nom) => `<button data-vue="${v}" class="${vue === v ? 'actif' : ''}">${nom} <span>${toucheHtml(touches[v])}</span></button>`;

// Saisons passées des joueurs et parties déjà jouées avec eux, lues quand le tracker est ouvert
const suivi = { saisons: {}, parties: new Map(), cle: '', quand: 0, essais: 0 };
// Agents préférés de la saison : demandés seulement tracker ouvert (un appel compté par joueur). Le serveur renvoie
// ceux qu'il a et charge les autres derrière : on repasse toutes les 3 s
const agents = { recus: {}, cle: '', quand: 0 };
async function chargerAgents(b) {
  const manquent = () => b.joueurs.filter((j) => j.profil && !(j.profil.toLowerCase() in agents.recus));
  if (!manquent().length || (agents.cle === b.partie && Date.now() - agents.quand < 120000)) return;
  Object.assign(agents, { cle: b.partie, quand: Date.now() });
  for (let i = 0; i < 15 && manquent().length && vue === 'tracker' && agents.cle === b.partie; i++) {
    if (i) await new Promise((f) => setTimeout(f, 3000));
    const r = await invoke('r6_agents', { joueurs: manquent().map((j) => [j.profil, j.pseudo]) }).catch(() => null);
    if (!r) break;
    if (Object.keys(r).length) { Object.assign(agents.recus, r); if (vue === 'tracker') redessiner(); }
  }
  // Pas arrivés : un tiret plutôt qu'une attente sans fin, redemandés plus tard
  agents.fini = b.partie;
  if (manquent().length && vue === 'tracker') redessiner();
}

async function chargerSuivi(b, pseudo) {
  chargerAgents(b);
  const profils = b.joueurs.map((j) => j.profil).filter(Boolean), manquent = profils.filter((p) => !suivi.saisons[p.toLowerCase()]);
  if (manquent.length && (suivi.cle !== b.partie || Date.now() - suivi.quand > 25000)) {
    if (suivi.cle !== b.partie) suivi.essais = 0;
    Object.assign(suivi, { cle: b.partie, quand: Date.now() });
    invoke('r6_saisons_joueurs', { profils: manquent }).then((r) => {
      if (Object.keys(r || {}).length) { Object.assign(suivi.saisons, r); redessiner(); }
      // Joueurs que le serveur est en train de charger : redemandés tant que le tracker est ouvert
      if (Object.keys(r || {}).length < manquent.length && suivi.essais++ < 8) setTimeout(() => { if (vue === 'tracker') { suivi.quand = 0; chargerSuivi(b, pseudo); } }, 12000);
    }).catch(() => {});
  }
  const j = b.joueurs.find((x) => x.pseudo === pseudo);
  if (j?.profil && pseudo !== b.moi && !suivi.parties.has(j.profil)) {
    suivi.parties.set(j.profil, []);
    const l = await invoke('r6_parties', { profil: j.profil }).catch(() => []);
    suivi.parties.set(j.profil, l || []);
    if (l?.length) redessiner();
  }
}
let recu = null, souris = false;
let survolSuffit = false; // R6 en plein écran : il reçoit aussi les clics, le survol suffit donc à choisir
const aideSouris = () => (!souris ? 'Clic molette : souris' : survolSuffit ? 'Passe la souris dessus, sans cliquer' : 'Clic molette : retour au jeu');
const redessiner = () => { if (recu) rendre(recu); };
function changerVue(v) {
  if (v === vue) return;
  vue = v;
  ficheOuverte = false;
  if (recu) redessiner(); else { dernier = ''; afficher(); }
}

function rendre({ manches, rencontres, ubisoft = {}, ubisoft_connecte: ubiOk = false, lobby = null, attente = null }) {
  // Début de partie : pas encore de manche lue, mais les joueurs du replay en cours d'écriture
  if (!manches.length && lobby) {
    manches = [];
    lobby = {
      partie: lobby.partie, mode: lobby.mode, map: lobby.map, moi: lobby.moi, manche: 0, nous: 0, eux: 0, debut: true,
      joueurs: lobby.joueurs.map((j) => ({ ...j, kills: 0, mort: false, assists: 0, kills_tete: 0, inflige: 0, recu: 0, partie: null })),
    };
  }
  const cadre = document.getElementById('cadre');
  cadre.classList.toggle('sans-ubi', !ubiOk);
  const haut = (lieu) => `<div class="barre-haut"><b><span>R6 Cagoule</span></b><nav>${onglet('scores', 'Scoreboard')}${onglet('tracker', 'Tracker')}</nav>
    <span class="molette">${aideSouris()}</span><div class="lieu">${lieu}</div></div>`;
  if (!manches.length && !lobby) {
    cadre.innerHTML = `${haut('')}<div class="vide">${esc(attente || 'Le tableau se remplit à la fin de la première manche.')}</div>`;
    return;
  }
  const b = lobby || avecPartis(manches);
  // Rangs du classement joué : flex ou solo/duo. En solo/duo sans ce rang-là, celui de la flex est montré, et c'est dit
  const brut = ubisoft;
  const enFlex = b.mode === 'solo_duo' && !Object.values(ubisoft).some((s) => s?.solo_duo);
  ubisoft = Object.fromEntries(Object.entries(ubisoft).map(([p, s]) => [p, rangPour(s, b.mode, !enFlex)]));
  const moi = b.joueurs.find((j) => j.pseudo === b.moi);
  const monEquipe = moi ? moi.equipe : 0;

  const groupes = groupesDe(b, rencontres, brut);
  if (vue === 'tracker') {
    const place = cadre.querySelector('.sj-saisons')?.scrollTop || 0, avant = cadre.querySelector('.suivi.choisi')?.dataset.pseudo;
    const pseudo = b.joueurs.some((j) => j.pseudo === choisi) ? choisi : (moi || b.joueurs[0])?.pseudo, lui = b.joueurs.find((j) => j.pseudo === pseudo);
    cadre.innerHTML = haut(`${MODES[b.mode] ? `<span class="mode">${MODES[b.mode]}</span>` : ''}${esc(b.map || '')}`)
      + suiviHtml({ joueurs: b.joueurs, moi: b.moi, monEquipe, mode: b.mode, stats: brut, saisons: suivi.saisons, ubiOk, choisi: pseudo, armes: Object.fromEntries(b.joueurs.map((j) => [j.pseudo, sesArmes(manches, j.pseudo)])), rencontres, groupes, agents: agents.fini === b.partie ? Object.fromEntries(b.joueurs.map((j) => [j.profil?.toLowerCase(), agents.recus[j.profil?.toLowerCase()] ?? null])) : agents.recus, passees: pseudo === b.moi ? histo.parties : suivi.parties.get(lui?.profil), partie: b.partie });
    // Même joueur : la liste de ses saisons reste où elle était
    if (avant === pseudo && place) cadre.querySelector('.sj-saisons')?.scrollTo(0, place);
    etat = null;
    chargerSuivi(b, pseudo);
    return;
  }

  // Cumul de la partie : compteurs du jeu (score, kills, assists) quand ils existent, sinon la somme des manches
  const cumul = {};
  for (const m of manches) {
    for (const j of m.joueurs) {
      const c = (cumul[j.pseudo] ||= { k: 0, d: 0, a: 0, hs: 0, donnes: 0, recus: 0, soins: 0, ops: {} });
      c.k += j.kills; c.d += j.mort ? 1 : 0; c.a += j.assists; c.hs += j.kills_tete; c.donnes += j.inflige; c.recus += j.recu; c.soins += j.soins || 0;
      if (j.operateur) c.ops[j.operateur] = (c.ops[j.operateur] || 0) + 1;
    }
  }
  // Joueurs sans manche lue (lobby du début de partie) : tout à zéro, opérateur déjà choisi
  for (const j of b.joueurs) cumul[j.pseudo] ||= { k: 0, d: 0, a: 0, hs: 0, donnes: 0, recus: 0, ops: j.operateur ? { [j.operateur]: 1 } : {} };
  for (const j of b.joueurs) {
    if (j.partie && cumul[j.pseudo]) Object.assign(cumul[j.pseudo], { k: j.partie.kills, a: j.partie.assists, score: j.partie.score });
  }

  // Marques posées sur la ligne d'un adversaire : le plus dangereux, et celui qui tombe souvent en premier
  const danger = b.debut ? favori(b.joueurs.filter((j) => j.equipe !== monEquipe), ubisoft) : menace(b.joueurs.filter((j) => j.equipe !== (b.joueurs.find((x) => x.pseudo === b.moi)?.equipe ?? 0)), cumul);
  const ouverture = b.debut ? null : premiersKills(manches);
  const tueur = (j) => (b.debut || j.equipe === monEquipe ? 0 : duel(manches, j.pseudo).morts);
  const petit = (j) => j.equipe !== monEquipe && petitCompte(ubisoft[j.pseudo]);
  // Deux marques au plus : ce qui te concerne dans la partie d'abord, sa forme ensuite
  const marques = (j) => {
    const f = forme(brut[j.pseudo]);
    return [
      j.parti && PARTI,
      petit(j) && '<em class="marque jaune" title="Petit niveau et gros KD : peut-être un second compte">Smurf ?</em>',
      tueur(j) >= 2 && `<em class="marque rouge" title="${tueur(j)} fois dans cette partie">T'a tué ×${tueur(j)}</em>`,
      danger?.pseudo === j.pseudo && '<em class="marque rouge">À surveiller</em>',
      ouverture?.proie?.pseudo === j.pseudo && `<em class="marque verte" title="Premier mort de la manche ${ouverture.proie.fois} fois">1er mort ×${ouverture.proie.fois}</em>`,
      f && `<em class="marque ${f.bien ? 'orange' : 'grise'}" title="${f.detail}">${f.texte}</em>`,
    ].filter(Boolean).slice(0, 2).join('');
  };
  const sousLigne = (j) => {
    // Son arme de la dernière manche, puis ce que tu sais de lui
    const r = rencontres[j.pseudo], morceaux = j.arme ? [`<span class="arme">${esc(j.arme)}</span>`] : [];
    if (!r || j.pseudo === b.moi) return j.pseudo === b.moi || morceaux.length ? `<small>${[...morceaux, j.pseudo === b.moi && 'Toi'].filter(Boolean).join(' · ')}</small>` : '';
    const avant = morceaux.length;
    if (r.contre) morceaux.push(`Contre ${r.contre}×`);
    if (r.avec) morceaux.push(`Avec ${r.avec}×`);
    for (const a of r.autres_comptes) {
      const t = [a.contre && `contre ${a.contre}×`, a.avec && `avec ${a.avec}×`].filter(Boolean).join(', ');
      morceaux.push(`${t} sur ${esc(a.pseudo)}`);
    }
    if (j.lien === 3) morceaux.unshift('Ton groupe');
    if (morceaux.length === avant) morceaux.push('Jamais croisé');
    return `<small>${morceaux.join(' · ')}</small>`;
  };
  const sansDegats = manches.length > 0 && manches.every((m) => m.sans_degats);
  const ligne = (j) => {
    const c = cumul[j.pseudo];
    const g = groupes[j.pseudo];
    const barre = g ? `<i class="groupe" style="background:${g.couleur}" title="Joue avec ${nomme(g.avec)}"></i>` : '<i></i>';
    const ops = Object.entries(c.ops).sort((x, y) => y[1] - x[1]).slice(0, 2).map(([o]) => icone(o)).join('');
    const v = (x, cl = '') => `<div class="v ${cl}${x ? '' : ' zero'}">${x ?? '–'}</div>`;
    const cliquable = ubisoft[j.pseudo] !== null || j.pseudo === b.moi;
    return `<div class="joueur${j.pseudo === b.moi ? ' toi' : ''}${cliquable ? ' cliquable' : ''}" data-pseudo="${esc(j.pseudo)}">${barre}${icone(j.operateur)}
      <div class="nom"><b class="ligne-nom"><span>${esc(j.pseudo)}</span>${marques(j)}</b>${sousLigne(j)}</div>
      ${v(c.score)}
      <div class="v kda">${c.k}<span>/</span>${c.d}<span>/</span>${c.a}</div>
      <div class="v${c.k ? '' : ' zero'}">${c.k ? Math.min(100, Math.round((100 * c.hs) / c.k)) + ' %' : '–'}</div>
      <div class="v${c.donnes ? '' : ' zero'}">${sansDegats ? '–' : c.donnes}${c.soins ? `<em class="soin" title="PV rendus à son équipe avec Doc">+${c.soins} PV</em>` : ''}</div>${ubiOk ? colonnesUbi(j) : v(c.recus, 'recu')}
      <div class="ops">${ops}</div></div>`;
  };
  // Stats Ubisoft : « … » en attente, « ? » sans réponse (pseudo caché…), pâles tant que c'est la dernière photo connue
  const colonnesUbi = (j) => {
    const s = ubisoft[j.pseudo];
    if (s === undefined || s === null) {
      const t = s === undefined ? '…' : '?';
      const bulle = s === null ? ' title="Pseudo caché ou compte introuvable"' : '', r = `<span class="rang v zero"${bulle}>${t}</span>`, v = `<div class="v zero"${bulle}>${t}</div>`;
      return r + r + r + v + v + v;
    }
    const parties = s.victoires + s.defaites + s.abandons;
    const kd = s.morts ? (s.kills / s.morts).toFixed(2) : s.kills ? s.kills.toFixed(2) : '–';
    const wr = parties ? Math.round((100 * s.victoires) / parties) + ' %' : '–';
    const html = `${badge(s.rang, s.saison, s)}${badge(s.pic_saison, s.saison)}${badge(Math.max(s.pic_general, s.pic_saison), s.saison)}
      <div class="v${s.niveau ? '' : ' zero'}">${s.niveau ?? '–'}</div><div class="v">${kd}</div><div class="v">${wr}</div>`;
    return s.ancien ? html.replace(/class="(rang|v)\b/g, 'title="Dernières stats connues, mise à jour en cours" class="$1 pale') : html;
  };
  // Membres d'un groupe côte à côte, puis par score
  const ordre = (x, y) => (groupes[x.pseudo]?.id ?? 99) - (groupes[y.pseudo]?.id ?? 99) || (cumul[y.pseudo].score ?? cumul[y.pseudo].k) - (cumul[x.pseudo].score ?? cumul[x.pseudo].k);
  const equipe = (e, classe, chiffre) => `<div class="equipe ${classe}"><div class="chiffre">${chiffre}</div><div>
    <div class="colonnes"><i></i><i></i><span class="g">Joueur</span><span>Score</span><span>K / D / A</span><span>HS %</span><span>Dégâts</span>${ubiOk
      ? `<span class="c">${enFlex ? 'Rg flex' : 'Rang'}</span><span class="c">Pic saison</span><span class="c">Pic</span><span>Niveau</span><span>KD</span><span>Vict.</span>`
      : '<span>Reçus</span>'}<span>${ubiOk ? 'Ops' : 'Opérateurs'}</span></div>
    ${b.joueurs.filter((j) => j.equipe === e).sort(ordre).map(ligne).join('')}</div></div>`;

  // Bande du milieu : chaque manche (ton côté, gagnée ou perdue) et les totaux des deux équipes
  const chips = manches.map((m) => `<div class="m ${m.gagnee === true ? 'g' : m.gagnee === false ? 'p' : ''}">${m.attaque === true ? 'ATK' : m.attaque === false ? 'DEF' : '·'}<b>${m.gagnee === true ? 'G' : m.gagnee === false ? 'P' : '–'}</b>${m.manche}</div>`).join('');
  const total = (e, cle) => b.joueurs.filter((j) => j.equipe === e).reduce((s, j) => s + (cumul[j.pseudo][cle] || 0), 0);
  const [nous, eux] = [monEquipe, 1 - monEquipe].map((e) => niveauEquipe(b.joueurs.filter((j) => j.equipe === e).map((j) => (ubiOk ? ubisoft[j.pseudo] : null))));
  const paire = (nom, f) => `<div class="a">${nom}<b>${f(nous)}</b></div><div class="b">${nom}<b>${f(eux)}</b></div>`;
  const niveaux = (nous.rang && eux.rang ? paire('Rang moyen', (n) => logoRang(n.rang, n.saison, 17)) : '') + (nous.kd != null && eux.kd != null ? paire('KD moyen', (n) => n.kd.toFixed(2)) : '');
  const totaux = `<div class="totaux">${b.debut ? '' : `
    <div class="a">Kills<b>${total(monEquipe, 'k')}</b></div><div class="b">Kills<b>${total(1 - monEquipe, 'k')}</b></div>
    <div class="a">Dégâts<b>${total(monEquipe, 'donnes')}</b></div><div class="b">Dégâts<b>${total(1 - monEquipe, 'donnes')}</b></div>`}${niveaux}</div>`;

  // Ce qui aide pour la manche suivante
  const suite = b.debut ? null : prochaine(manches), infos = [];
  const fin = b.debut ? null : resultat(b);
  if (fin != null) infos.push(`<div><small>Partie finie</small><b class="${fin ? 'gagne' : 'perdu'}">${fin ? 'Victoire' : 'Défaite'} ${b.nous} – ${b.eux}</b></div>`);
  const premier = fin == null ? null : mvp(cumul), soir = fin == null ? null : soiree(histo.parties, b.partie, fin);
  if (premier) infos.push(`<div title="Le plus de kills de la partie"><small>MVP</small><b${premier === b.moi ? ' class="gagne"' : ''}>${premier === b.moi ? 'Toi' : esc(premier)}</b></div>`);
  const battu = fin == null ? null : record(histo.parties, b.partie, cumul[b.moi]);
  if (battu) infos.push(`<div title="Ton ancien record : ${battu.avant}"><small>Record</small><b class="record">${battu.texte}</b></div>`);
  if (soir) infos.push(`<div title="Tes parties de la session : gagnées – perdues"><small>Ta soirée</small><b>${soir.gagnees} – ${soir.perdues}</b></div>`);
  const ban = fin == null ? null : conseils(bilanDe(histo.parties)).find((c) => c.genre === 'ban');
  if (ban) infos.push(`<div title="Ta pire map : ${esc(ban.detail)}"><small>À bannir</small><b class="perdu">${esc(ban.map)}</b></div>`);
  if (fin != null && retenu.points.length && retenu.cle.startsWith(`${b.partie}|`)) infos.push(`<div class="retenir"><small>À retenir</small>${retenu.points.slice(0, 6).map((x) => `<em class="marque ${x.bien ? 'verte' : 'rouge'}">${esc(x.texte)}</em>`).join('')}</div>`);
  if (suite) infos.push(`<div><small>Manche ${suite.manche}</small><b>${suite.attaque == null ? 'prolongation' : suite.attaque ? 'tu attaques' : 'tu défends'}</b></div>`);
  const prises = suite && suite.attaque != null ? leursOperateurs(manches, suite.attaque).slice(0, 6) : [];
  const noire = beteNoire(prises, histo.duels);
  if (prises.length) infos.push(`<div><small>${suite.attaque ? 'Leurs défenseurs' : 'Leurs attaquants'}</small>${prises.map((o) => `${icone(o.nom)}<small>×${o.fois}</small>`).join('')}</div>`);
  const arrivees = suite?.attaque === false ? leursArrivees(manches).slice(0, 3) : [];
  if (arrivees.length) infos.push(`<div title="Où leurs attaquants sont arrivés pendant tes manches en défense"><small>Ils arrivent par</small>${arrivees.map((x) => `<b>${esc(x.nom)}</b><small>×${x.fois}</small>`).join('')}</div>`);
  if (noire) infos.push(`<div title="Tes kills – tes morts contre cet opérateur, toutes parties confondues"><small>Méfie-toi</small>${icone(noire.nom)}<b class="perdu">${noire.kills} – ${noire.morts}</b></div>`);
  if (ouverture && ouverture.nous + ouverture.eux >= 2 && !(fin != null && retenu.points.length)) infos.push(`<div title="Qui prend le premier kill des manches : vous – eux"><small>Premiers kills</small><b>${ouverture.nous} – ${ouverture.eux}</b></div>`);
  // Toi sur cette map ; en début de partie, tes meilleurs opérateurs des deux camps, puis ceux du camp qui arrive
  const bilanMap = toiSur(histo.parties, b.map, b.partie), camps = b.debut ? [true, false] : suite && suite.attaque != null ? [suite.attaque] : [];
  if (bilanMap && b.debut) infos.push(`<div><small>Toi ici</small><b>${bilanMap.gagnees} – ${bilanMap.perdues}</b></div>`);
  for (const a of camps) {
    const l = tesMeilleurs(histo.parties, b.map, a);
    if (l.length) infos.push(`<div><small>${b.debut ? (a ? 'Ton attaque' : 'Ta défense') : 'Tes meilleurs ici'}</small>${l.map((o) => `<span class="mieux" title="KD ${o.kd.toFixed(2)} sur ${o.manches} manches">${icone(o.nom)}<small>${o.kd.toFixed(1)}</small></span>`).join('')}</div>`);
  }
  if ((b.debut || suite?.attaque) && mesSites.probable) infos.push(`<div title="Le site le plus joué sur cette map, parmi ceux qu'ils ont encore : juste 8 fois sur 10"><small>${b.debut ? "S'ils défendent" : 'Site probable'}</small><b>${esc(nomSite(mesSites.probable).nom)}</b></div>`);
  if (suite?.attaque && mesSites.exclus.length) infos.push(`<div title="Ils y ont déjà gagné : le jeu ne leur propose plus ce site avant la moitié suivante"><small>Ils ne seront pas à</small>${mesSites.exclus.map((x) => `<b>${esc(nomSite(x).nom)}</b>`).join('<small>et</small>')}</div>`);
  if (camps.includes(false) && mesSites.liste.length) infos.push(`<div title="Tes meilleurs sites en défense sur cette map : manches gagnées – perdues"><small>Site à prendre</small>${mesSites.liste.map((x) => `<b>${esc(nomSite(x.site).nom)}</b><small>${x.gagnees} – ${x.jouees - x.gagnees}</small>`).join('')}</div>`);
  const mode = MODES[b.mode] ? `<span class="mode">${MODES[b.mode]}</span>` : '';

  cadre.innerHTML = `${haut(`${mode}${esc(b.map || '')} · ${b.debut ? 'Début de partie' : `Manche ${b.manche}`}`)}
    ${equipe(monEquipe, 'nous', b.nous)}
    ${b.debut && !niveaux ? '' : `<div class="milieu"><div class="manches">${b.debut ? '' : chips}</div>${totaux}</div>`}
    ${infos.length ? `<div class="infos">${infos.join('')}</div>` : ''}
    ${equipe(1 - monEquipe, 'eux', b.eux)}
    <div class="pied">D'après les replays de la partie : mis à jour à chaque fin de manche.${ubiOk
      ? ' Rang, KD et victoires : saison en cours (Ubisoft). Pic : meilleur rang vu par R6 Cagoule.'
      : ' Tracker désactivé : rangs masqués (à activer dans les réglages).'}</div>`;
  cadre.classList.toggle('sans-ubi', !ubiOk);
  // Infos sur deux lignes (petit écran) : la note du bas laisse sa place, rien n'est coupé
  cadre.querySelector('.pied').hidden = cadre.scrollHeight > cadre.clientHeight + 1 || cadre.getBoundingClientRect().bottom > innerHeight;
  cadre.insertAdjacentHTML('beforeend', '<aside id="fiche" class="fiche" hidden></aside>');
  etat = { b, manches, groupes, rencontres, ubisoft, ubiOk, cumul };
  marquer();
}

// Fiche joueur : ↑ ↓ pour choisir, Entrée pour ouvrir / fermer (touches prises par l'app tant que le tableau est ouvert),
// ou clic quand un curseur est visible. Pas de fiche pour un nom caché ni pour toi.
let etat = null, choisi = null, ficheOuverte = false;

function lignes() {
  return [...document.querySelectorAll(vue === 'tracker' ? '.suivi[data-pseudo]' : '.joueur.cliquable')];
}

function marquer() {
  document.querySelectorAll('.joueur').forEach((l) => l.classList.toggle('choisi', l.dataset.pseudo === choisi));
  if (ficheOuverte && choisi) ouvrirFiche(choisi);
}

function deplacer(pas) {
  const l = lignes();
  if (!l.length) return;
  const i = l.findIndex((x) => (vue === 'tracker' ? x.classList.contains('choisi') : x.dataset.pseudo === choisi));
  const n = i < 0 ? (pas > 0 ? 0 : l.length - 1) : (i + pas + l.length) % l.length;
  choisi = l[n].dataset.pseudo;
  if (vue === 'tracker') redessiner(); else marquer();
}

// Cette partie, pour la fiche : ton duel avec lui (adversaire), puis ce qu'il a joué à chaque manche
function detailMatch(j) {
  const { b, manches } = etat, moi = b.joueurs.find((x) => x.pseudo === b.moi), l = sesManches(manches, j.pseudo);
  if (!l.length) return '';
  const d = moi && moi.equipe !== j.equipe ? duel(manches, j.pseudo) : null;
  if (j.pseudo === b.moi) {
    const duels = b.joueurs.filter((x) => x.equipe !== j.equipe).map((x) => ({ x, ...duel(manches, x.pseudo) })).filter((x) => x.donnes + x.recus).sort((x, y) => y.recus + y.donnes - x.recus - x.donnes);
    return `${duels.length ? `<h4>Tes duels</h4><div class="mes-duels"><span></span><small>Kills</small><small>Dégâts</small>${duels.map((x) => `<span>${esc(x.x.pseudo)}</span><b class="${x.kills > x.morts ? 'gagne' : x.kills < x.morts ? 'perdu' : ''}">${x.kills} – ${x.morts}</b><b>${x.donnes} – ${x.recus}</b>`).join('')}</div>` : ''}
    <h4>Tes manches</h4>${cases(l)}`;
  }
  return `${d && d.donnes + d.recus ? `<h4>Votre duel</h4><div class="duel"><b>${d.kills} – ${d.morts}</b><small>kills</small><b>${d.donnes} – ${d.recus}</b><small>dégâts</small></div>` : ''}
    <h4>Ses manches</h4>${cases(l)}`;
}
const cases = (l) => `<div class="ses-manches">${l.map((m) => `<div class="${m.gagnee == null ? '' : m.gagnee ? 'g' : 'p'}" title="Manche ${m.manche}${m.arme ? ` · ${esc(m.arme)}` : ''} : ${m.kills} kill${m.kills > 1 ? 's' : ''}, ${m.degats} dégâts${m.mort ? ', mort' : ''}">${icone(m.operateur)}<b>${m.kills}</b><small>${m.manche}</small></div>`).join('')}</div>`;

async function ouvrirFiche(pseudo) {
  const fiche = document.getElementById('fiche');
  if (!fiche || !etat) return;
  const j = etat.b.joueurs.find((x) => x.pseudo === pseudo);
  if (!j) return;
  ficheOuverte = true;
  const s = etat.ubisoft[pseudo];
  const r = etat.rencontres[pseudo];
  const parts = s ? s.victoires + s.defaites + s.abandons : 0;
  const tuile = (t, v, d = '') => `<div class="tuile"><small>${t}</small><b>${v}</b>${d ? `<small>${d}</small>` : ''}</div>`;
  const rang = (id) => `<span class="fiche-rang">${id ? logoRang(id, s?.saison ?? 0, 21) : '–'}</span>`;
  fiche.hidden = false;
  fiche.innerHTML = `
    <div class="fiche-tete">${s ? logoPlace(s, s.saison, 58) : icone(j.operateur)}<div><h3>${esc(pseudo)}</h3>
      <small>${s?.niveau ? `Niveau ${s.niveau}` : ''}${r && (r.contre || r.avec) ? `${s?.niveau ? ' · ' : ''}Contre ${r.contre}× · Avec ${r.avec}×` : `${s?.niveau ? ' · ' : ''}${pseudo === etat.b.moi ? 'Toi' : 'Jamais croisé'}`}</small></div></div>
    ${etat.groupes[pseudo] ? `<p class="joue-avec"><i style="background:${etat.groupes[pseudo].couleur}"></i>Joue avec ${nomme(etat.groupes[pseudo].avec)}</p>` : ''}
    ${s ? `<div class="tuiles">${tuile('Rang', `<span class="fiche-rang">${logoPlace(s, s.saison, 30)}</span>`, s.rang ? `${s.points} points` : '')}${tuile('Pic saison', rang(s.pic_saison))}${s.flex ? tuile('En flex', rang(s.flex.rang), s.flex.rang ? `${s.flex.points} points` : '') : s.solo_duo ? tuile('En solo/duo', rang(s.solo_duo.rang), s.solo_duo.rang ? `${s.solo_duo.points} points` : '') : ''}
      ${tuile('Pic', rang(Math.max(s.pic_general, s.pic_saison)))}${tuile('KD saison', s.morts ? (s.kills / s.morts).toFixed(2) : '–')}
      ${tuile('Victoires', parts ? Math.round((100 * s.victoires) / parts) + ' %' : '–', `${parts} parties`)}</div>`
      : `<p class="discret">${etat.ubiOk ? (s === null ? 'Pseudo caché ou compte introuvable.' : 'Stats Ubisoft en chemin…') : 'Tracker désactivé dans R6 Cagoule.'}</p>`}
    ${detailMatch(j)}
    ${pseudo === etat.b.moi ? '' : '<h4>Vos parties</h4><div id="fiche-parties" class="discret">…</div>'}
    <button class="vers-tracker" data-vue="tracker">Voir ${pseudo === etat.b.moi ? 'ton' : 'son'} tracker</button>
    <small class="fiche-aide">↑ ↓ pour changer de joueur · Entrée pour fermer</small>`;
  if (pseudo === etat.b.moi) return;
  const parties = j.profil ? await invoke('r6_parties', { profil: j.profil }).catch(() => []) : [];
  const zone = document.getElementById('fiche-parties');
  if (!zone || choisi !== pseudo) return;
  const passees = parties.filter((p) => p.partie !== etat.b.partie).slice(0, etat.manches.length ? 4 : 6);
  zone.innerHTML = passees.length
    ? passees.map((p) => {
      const lui = p.joueurs.find((x) => x.profil === j.profil.toLowerCase());
      const res = p.resultat ? (p.resultat.nous > p.resultat.eux ? 'g' : p.resultat.nous < p.resultat.eux ? 'p' : '') : '';
      return `<div class="fiche-partie ${res}"><span>${new Date(p.date_ms).toLocaleDateString('fr-CH', { day: 'numeric', month: 'short' })}</span><span>${esc(p.map || '—')}</span><b>${lui?.avec ? 'Avec' : 'Contre'}</b>${p.resultat ? `<span>${p.resultat.nous} – ${p.resultat.eux}</span>` : '<span></span>'}</div>`;
    }).join('')
    : 'Première fois que tu le croises.';
}

function fermerFiche() {
  ficheOuverte = false;
  const f = document.getElementById('fiche');
  if (f) f.hidden = true;
}

window.__TAURI__.event.listen('tableau_touche', ({ payload }) => {
  if (payload === 'haut') deplacer(-1);
  else if (payload === 'bas') deplacer(1);
  else if (payload === 'entree' && vue === 'scores') {
    if (ficheOuverte) fermerFiche();
    else {
      if (!choisi) deplacer(1);
      if (choisi) ouvrirFiche(choisi);
    }
  }
});

// Clic molette : la souris passe du jeu au tableau, et retour
window.__TAURI__.event.listen('tableau_souris', ({ payload }) => {
  souris = !!payload;
  document.body.classList.toggle('souris', souris);
  if (!souris) cacherCurseur();
  const aide = document.querySelector('.molette');
  if (aide) aide.textContent = aideSouris();
});
// R6 en plein écran : la souris est lue par l'app et le tableau dessine son curseur (hors de <body>, qui peut être rétréci)
const curseur = document.createElement('div'), bulle = document.createElement('div');
curseur.id = 'curseur';
bulle.id = 'bulle';
curseur.innerHTML = '<svg viewBox="0 0 20 28"><path d="M2 1 L2 22 L7 17.5 L10.5 26 L14 24.5 L10.5 16.5 L17.5 16 Z" fill="#fff" stroke="#111" stroke-width="1.6" stroke-linejoin="round"/></svg>';
let minuterieBulle = 0, minuterieChoix = 0, vise = '';
function cacherCurseur() {
  clearTimeout(minuterieBulle);
  clearTimeout(minuterieChoix);
  survolSuffit = false;
  vise = '';
  curseur.remove();
  bulle.remove();
  document.querySelectorAll('.survol').forEach((x) => x.classList.remove('survol'));
}
function montrerBulle(x, y, cible) {
  const titre = cible?.closest('[title]')?.title;
  if (!titre || !souris) return;
  bulle.textContent = titre;
  document.documentElement.append(bulle);
  const r = bulle.getBoundingClientRect();
  bulle.style.left = `${Math.max(4, Math.min(x + 14, innerWidth - r.width - 4))}px`;
  bulle.style.top = `${y + 26 + r.height > innerHeight ? y - r.height - 8 : y + 24}px`;
}
window.__TAURI__.event.listen('tableau_curseur', ({ payload: [px, py, clics, roulette] }) => {
  if (!souris) return;
  const x = px / devicePixelRatio, y = py / devicePixelRatio, cible = document.elementFromPoint(x, y);
  if (!curseur.isConnected) document.documentElement.append(curseur);
  if (!survolSuffit) {
    survolSuffit = true;
    const aide = document.querySelector('.molette');
    if (aide) aide.textContent = aideSouris();
  }
  curseur.style.transform = `translate(${x}px, ${y}px)`;
  const ligne = cible?.closest('[data-vue], .suivi[data-pseudo], .joueur.cliquable, button') || null;
  for (const e of document.querySelectorAll('.survol')) if (e !== ligne) e.classList.remove('survol');
  ligne?.classList.add('survol');
  // Un instant sur un onglet ou un joueur le choisit, une seule fois tant qu'on y reste (la page peut s'être redessinée dessous)
  const cle = !ligne ? '' : ligne.dataset.vue ? `vue ${ligne.dataset.vue}` : ligne.dataset.pseudo ? `joueur ${ligne.dataset.pseudo}` : '';
  if (cle !== vise) {
    vise = cle;
    clearTimeout(minuterieChoix);
    const deja = !cle || ligne.dataset.vue === vue || (ligne.dataset.pseudo === choisi && (vue === 'tracker' || ficheOuverte));
    if (!deja) minuterieChoix = setTimeout(() => { const e = document.elementFromPoint(x, y)?.closest('[data-vue], [data-pseudo]'); (e || ligne).click(); }, 280);
  }
  clearTimeout(minuterieBulle);
  bulle.remove();
  if (roulette) {
    let e = cible;
    while (e && !(e.scrollHeight > e.clientHeight + 1 && /auto|scroll/.test(getComputedStyle(e).overflowY))) e = e.parentElement;
    e?.scrollBy(0, -roulette);
  }
  if (clics) clearTimeout(minuterieChoix);
  if (clics) cible?.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, clientX: x, clientY: y }));
  else minuterieBulle = setTimeout(() => montrerBulle(x, y, cible), 450);
});
// Pas de défilement automatique au clic molette
document.addEventListener('mousedown', (e) => { if (e.button === 1) e.preventDefault(); });

window.__TAURI__.event.listen('tableau_vue', ({ payload }) => changerVue(payload));

document.addEventListener('click', (e) => {
  const o = e.target.closest('[data-vue]'), t = e.target.closest('.suivi[data-pseudo]');
  if (o) {
    invoke('tableau_vue', { vue: o.dataset.vue }).catch(() => {});
    return changerVue(o.dataset.vue);
  }
  if (t) {
    choisi = t.dataset.pseudo;
    return redessiner();
  }
  const l = e.target.closest('.joueur.cliquable');
  if (l) {
    choisi = l.dataset.pseudo;
    marquer();
    ouvrirFiche(choisi);
  } else if (!e.target.closest('#fiche')) fermerFiche();
});

let dernier = '';
async function afficher() {
  await reglagesLus;
  const r = await invoke('degats_manches').catch(() => null);
  if (!r) return;
  // Un gros historique ne retarde pas le tableau : au-delà de 0,15 s, il s'ajoute après coup
  const lu = chargerHistorique(r.manches?.at(-1) || r.lobby).then(() => true);
  if (!(await Promise.race([lu, new Promise((f) => setTimeout(f, 150))]))) lu.then(afficher);
  // Rien de neuf : on ne redessine pas (la fiche ouverte clignoterait)
  // Manche encore en lecture : ses lieux ne sont pas rangés, on repassera avec ses dégâts
  const finie = r.manches?.at(-1)?.provisoire ? null : r.manches?.at(-1);
  chargerRetenu(finie).then((neuf) => neuf && afficher());
  chargerSites(finie || r.lobby).then((neuf) => neuf && afficher());
  const cle = empreinte([r, histo.cle, retenu.points, mesSites.liste, mesSites.exclus, mesSites.probable]);
  if (cle === dernier) return;
  dernier = cle;
  // Une erreur d'affichage se voit, au lieu de laisser le texte du début toute la partie
  try {
    rendre(recu = { manches: r.manches || [], rencontres: r.rencontres || {}, ubisoft: r.ubisoft || {}, ubisoft_connecte: !!r.ubisoft_connecte, lobby: r.lobby || null, attente: r.attente || null });
  } catch (e) {
    dernier = '';
    document.getElementById('cadre').innerHTML = `<div class="vide">Affichage impossible : ${esc(String(e?.message || e))}</div>`;
  }
  requestAnimationFrame(() => document.getElementById('cadre').classList.add('visible'));
}

window.__TAURI__.event.listen('degats', afficher);
// Rangs encore en chemin (Arenyze lent au premier chargement) : on redemande tant que le tableau est ouvert
setInterval(afficher, 20000);
afficher();
