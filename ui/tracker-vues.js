// Morceaux d'interface du tracker : reçoivent des chiffres (tracker.js), rendent du HTML. icone() et logoRang() viennent d'operateurs.js et rangs.js.
import { fondMap } from './maps.js';
import { classer, estMvp, nomSite, ratio } from './tracker.js';
import { nomTranche, retenir } from './impact.js';

const { icone, logoRang, nomRang } = globalThis;
const esc = (t) => String(t ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
export const pluriel = (n, mot) => `${n} ${mot}${n > 1 ? 's' : ''}`;
export const pourcent = (a, b) => (b ? `${Math.round((100 * a) / b)} %` : '–');
const kd = (l) => (l.manches ? ratio(l.kills, l.morts).toFixed(2) : '–');
// Préparés une fois : toLocaleDateString les recrée à chaque date, soit près d'une seconde sur 3000 points
const dates = (o) => { const f = new Intl.DateTimeFormat('fr-CH', o); return (d) => f.format(d); };
const jour = dates({ day: 'numeric', month: 'short' }), jourEntier = dates({ weekday: 'long', day: 'numeric', month: 'long' }), moisCourt = dates({ month: 'short' });

/** Courbe à une série avec repère au survol. points : [{ v, titre, sous }], format : v → texte */
export function dessinerCourbe(zone, points, { format, repere = null, nom }) {
  const vs = points.map((p) => p.v).concat(repere ?? []), min = Math.min(...vs), max = Math.max(...vs), marge = (max - min || Math.abs(max) || 1) * 0.12;
  const bas = min - marge, haut = max + marge, X = (i) => (points.length > 1 ? (100 * i) / (points.length - 1) : 50), Y = (v) => 100 - (100 * (v - bas)) / (haut - bas);
  const trace = points.map((p, i) => `${i ? 'L' : 'M'}${X(i).toFixed(2)} ${Y(p.v).toFixed(2)}`).join('');
  zone.innerHTML = `<div class="tk-courbe" tabindex="0" role="img" aria-label="${esc(`${nom} : de ${format(points[0].v)} à ${format(points.at(-1).v)}`)}">
    <div class="tk-trace"><span class="tk-y" style="top:${Y(max)}%">${format(max)}</span>${max > min ? `<span class="tk-y" style="top:${Y(min)}%">${format(min)}</span>` : ''}<svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
      ${repere == null ? '' : `<path class="tk-repere" d="M0 ${Y(repere)}H100"/>`}<path class="tk-aire" d="${trace}L${X(points.length - 1)} 100L${X(0)} 100Z"/><path class="tk-ligne" d="${trace}"/></svg>
      <i class="tk-point" style="left:${X(points.length - 1)}%;top:${Y(points.at(-1).v)}%"></i><i class="tk-viseur" hidden></i><div class="tk-bulle" hidden></div></div>
    <div class="tk-x"><span>${esc(points[0].titre)}</span><span>${esc(points.at(-1).titre)}</span></div></div>`;
  const boite = zone.firstElementChild, cadre = zone.querySelector('.tk-trace'), viseur = zone.querySelector('.tk-viseur'), bulle = zone.querySelector('.tk-bulle'), rond = zone.querySelector('.tk-point');
  let choisi = points.length - 1;
  const montrer = (i) => {
    choisi = Math.max(0, Math.min(points.length - 1, i));
    const p = points[choisi];
    viseur.hidden = bulle.hidden = false;
    viseur.style.left = rond.style.left = `${X(choisi)}%`;
    rond.style.top = `${Y(p.v)}%`;
    bulle.style.left = `clamp(70px, ${X(choisi)}%, calc(100% - 70px))`;
    bulle.innerHTML = `<b>${format(p.v)}</b><small>${esc(p.titre)}${p.sous ? ` · ${esc(p.sous)}` : ''}</small>`;
  };
  const cacher = () => { montrer(points.length - 1); viseur.hidden = bulle.hidden = true; };
  cadre.addEventListener('pointermove', (e) => { const r = cadre.getBoundingClientRect(); montrer(Math.round(((e.clientX - r.left) / r.width) * (points.length - 1))); });
  cadre.addEventListener('pointerleave', cacher);
  boite.addEventListener('blur', cacher);
  boite.addEventListener('keydown', (e) => {
    const pas = { ArrowLeft: -1, ArrowRight: 1 }[e.key];
    if (pas) { e.preventDefault(); montrer(choisi + pas); }
  });
}

/** Trois ou quatre faits marquants à côté de la courbe */
export function faitsMarquants({ series, records, moments, prochain }) {
  const t = (titre, valeur, sous, aide = '', partie = '') => `<${partie ? 'button' : 'div'} class="tk-fait"${partie ? ` data-aller-partie="${esc(partie)}"` : ''} title="${esc(aide)}"><small>${titre}</small><b>${valeur}</b><span>${sous}</span></${partie ? 'button' : 'div'}>`;
  const l = [], c = series.courante;
  if (prochain) l.push(t('Prochain rang', nomRang(prochain.rang), `${pluriel(prochain.reste, 'point')}${prochain.victoires ? ` · environ ${pluriel(prochain.victoires, 'victoire')}` : ''}`, prochain.victoires ? "Estimation d'après les points que tu gagnes d'habitude" : ''));
  if (c) l.push(t('Série en cours', pluriel(Math.abs(c), c > 0 ? 'victoire' : 'défaite'), `record : ${pluriel(series.victoires, 'victoire')}`));
  if (records) {
    const p = records.kills, d = records.degats;
    l.push(t('Record de kills', p.resultat.kills, `${esc(p.map || '')} · ${jour(p.date_ms)}`, 'Voir cette partie', p.partie));
    if (d.resultat.degats) l.push(t('Record de dégâts', d.resultat.degats, `${esc(d.map || '')} · ${jour(d.date_ms)}`, 'Voir cette partie', d.partie));
  }
  const m = moments.filter((x) => x.jouees >= 5).sort((a, b) => b.gagnees / b.jouees - a.gagnees / a.jouees);
  if (m.length > 1) l.push(t('Meilleur moment', m[0].nom, `${pourcent(m[0].gagnees, m[0].jouees)} de victoires`, m.map((x) => `${x.nom} : ${pourcent(x.gagnees, x.jouees)} sur ${pluriel(x.jouees, 'partie')}`).join('\n')));
  return l.join('');
}

export function cartesMaps(maps, choisie) {
  return maps.map((l) => `<button class="tk-map${l.nom === choisie ? ' actif' : ''}" data-fiche-map="${esc(l.nom)}" aria-pressed="${l.nom === choisie}">
    <span class="tk-map-image"${fondMap(l.nom)}></span>
    <span class="tk-map-texte"><strong>${esc(l.nom)}</strong><small>${pluriel(l.jouees, 'partie')} · KD ${kd(l)}</small></span>
    <b>${pourcent(l.gagnees, l.connues)}</b><i class="tk-jauge"><i class="${l.connues && l.gagnees / l.connues < 0.5 ? 'moins' : ''}" style="width:${l.connues ? (100 * l.gagnees) / l.connues : 0}%"></i></i></button>`).join('');
}

const TRIS = { manches: (o) => o.jouees, kd: (o) => (o.manches >= 5 ? ratio(o.kills, o.morts) : -1), victoires: (o) => (o.connues >= 5 ? o.gagnees / o.connues : -1) };
export function tableOperateurs(ops, tri, choisi, camp, camps) {
  const l = ops.filter((o) => !camp || camps[camp].has(o.nom)).sort((a, b) => TRIS[tri](b) - TRIS[tri](a)), max = Math.max(1, ...ops.map((o) => o.jouees));
  const tete = (cle, nom) => `<button data-tri="${cle}" class="${tri === cle ? 'actif' : ''}" aria-pressed="${tri === cle}">${nom}</button>`;
  const choix = [['', 'Tous'], ['attaque', 'Attaque'], ['defense', 'Défense']].map(([c, nom]) => `<button data-camp-op="${c}" class="${c === camp ? 'actif' : ''}" aria-pressed="${c === camp}">${nom}</button>`).join('');
  return `<h2 title="Les parties jouées avec l'app ouverte">D'après tes replays</h2><div class="choix-duree tk-camp-op" aria-label="Camp">${choix}</div><div class="tk-op entete"><span></span><span>Opérateur</span>${tete('manches', 'Manches')}${tete('victoires', 'Gagnées')}${tete('kd', 'KD')}</div>
    ${l.map((o) => `<button class="tk-op${o.nom === choisi ? ' actif' : ''}" data-fiche-op="${esc(o.nom)}" aria-pressed="${o.nom === choisi}">${icone(o.nom)}<strong>${esc(o.nom)}</strong>
      <span class="tk-manches"><i style="width:${(60 * o.jouees) / max}%"></i>${o.jouees}</span><span>${pourcent(o.gagnees, o.connues)}</span><span>${kd(o)}</span></button>`).join('')}`;
}

/** Une colonne par semaine, une case par jour : plus c'est bleu, plus tu as joué */
export function calendrierHtml(semaines) {
  const total = semaines.flat().reduce((t, j) => t + j.jouees, 0), actifs = semaines.flat().filter((j) => j.jouees).length;
  const mois = semaines.map((s, i) => { const m = s[0].date.getMonth(); return `<small>${!i || semaines[i - 1][0].date.getMonth() !== m ? moisCourt(s[0].date) : ''}</small>`; });
  const jourHtml = (j) => {
    const dit = `${jourEntier(j.date)} : ${j.jouees ? pluriel(j.jouees, 'partie') + (j.connues ? `, ${pluriel(j.gagnees, 'gagnée')}` : '') : 'pas joué'}`;
    return j.futur ? '<i class="futur"></i>' : `<i class="n${j.jouees ? Math.min(4, Math.ceil(j.jouees / 2)) : 0}" title="${dit}"></i>`;
  };
  return `<div class="tk-cal-tete"><h2>Ton activité</h2><span class="discret">${pluriel(total, 'partie')} en ${pluriel(actifs, 'jour')}</span></div>
    <div class="tk-cal" style="--n:${semaines.length}"><div class="tk-cal-jours"><small></small><small>lun.</small><small></small><small>mer.</small><small></small><small>ven.</small><small></small><small>dim.</small></div>${semaines.map((s, i) => `<div>${mois[i]}${s.map(jourHtml).join('')}</div>`).join('')}</div>`;
}

/** Votre bilan ensemble et l'un contre l'autre */
export function faceHtml(f) {
  const bloc = (nom, l) => (l.parties ? `<div class="r6-camp"><small>${nom}</small><b>${l.jouees ? `${l.gagnees} – ${l.jouees - l.gagnees}` : '–'}</b><small>${pluriel(l.parties, 'partie')}${l.jouees ? ` · ${pourcent(l.gagnees, l.jouees)} de victoires pour toi` : ''}</small></div>` : '');
  return f.avec.parties || f.contre.parties ? `<div class="r6-camps tk-face">${bloc('Ensemble', f.avec)}${bloc("L'un contre l'autre", f.contre)}</div>` : '';
}

/** Adversaires recroisés : combien de fois, et qui mène */
export function rivauxHtml(l) {
  return `<h2>Tes rivaux</h2>${l.slice(0, 8).map((r) => {
    const perdues = r.jouees - r.gagnees, etat = r.gagnees > perdues ? ['plus', 'Devant'] : r.gagnees < perdues ? ['moins', 'Derrière'] : ['', 'Égalité'];
    return `<button class="tk-rival" data-duo="${esc(r.profil)}" data-nom="${esc(r.pseudo)}" title="Voir ses stats"><span><strong>${esc(r.pseudo)}</strong><small>croisé ${r.parties} fois</small></span><b>${r.gagnees} – ${perdues}</b><span class="${etat[0]}">${etat[1]}</span></button>`;
  }).join('')}`;
}

/** Tes 6 dernières parties sur une map ; un clic ouvre la partie dans l'historique */
export function partiesMap(nom, parties) {
  const l = [...parties].sort((a, b) => b.date_ms - a.date_ms).slice(0, 6);
  return `<h2>Tes dernières parties sur ${esc(nom)}</h2>${l.map((p) => {
    const r = p.resultat, issue = r.nous > r.eux ? 'gagnee' : r.nous < r.eux ? 'perdue' : '', ops = [...new Set(r.operateurs.filter(Boolean))].slice(0, 3).map((o) => icone(o)).join('');
    return `<button class="r6-partie ${issue}" data-aller-partie="${esc(p.partie)}" title="Voir le détail"><span class="discret">${jour(p.date_ms)}</span><b>${r.nous} – ${r.eux}</b><span>${r.partiel ? '' : `${r.kills} / ${r.morts} / ${r.assists}`}</span><span class="r6-ops">${ops}</span></button>`;
  }).join('')}`;
}

/** Manches gagnées et perdues site par site, en défense puis en attaque */
function sitesHtml(sites) {
  const camp = (c, nom) => (c.n ? `<b class="${c.gagnees * 2 > c.n ? 'plus' : c.gagnees * 2 < c.n ? 'moins' : ''}" title="${nom} : ${pluriel(c.gagnees, 'gagnée')} sur ${pluriel(c.n, 'manche')}">${c.gagnees} – ${c.n - c.gagnees}</b>` : '<b class="discret">–</b>');
  return `<div class="tk-sites"><div class="entete"><h3>Tes sites</h3><small>Défense</small><small>Attaque</small></div>
    ${sites.map((s) => `<div>${s.etage ? `<small class="tk-etage">${esc(s.etage)}</small>` : ''}<span title="${esc(s.nom)}">${esc(s.nom)}</span>${camp(s.defense, 'Défense')}${camp(s.attaque, 'Attaque')}</div>`).join('')}</div>`;
}

/** Fiche d'une map (genre 'map') ou d'un opérateur (genre 'op') */
export function ficheHtml(f, genre, sites = []) {
  if (!f.total.manches) return `<h2>${esc(f.nom)}</h2><p class="discret">Pas encore de détail : il se remplit à chaque partie jouée avec l'app ouverte.</p>`;
  const t = f.total, camp = (nom, l) => (l.manches ? `<div class="r6-camp"><small>${nom}</small><b>${pourcent(l.gagnees, l.connues)}</b><small title="${pluriel(l.manches, 'manche')}">KD ${kd(l)}</small></div>` : '');
  const image = genre === 'op' ? icone(f.nom) : `<span class="tk-map-image"${fondMap(f.nom)}></span>`;
  return `<div class="tk-fiche-tete">${image}<h2>${esc(f.nom)}</h2></div>
    <div class="tk-chiffres"><div><b>${kd(t)}</b><small>KD</small></div><div title="Manches gagnées"><b>${pourcent(t.gagnees, t.connues)}</b><small>gagnées</small></div><div title="Manches avec au moins 2 kills"><b>${pourcent(t.multi, t.manches)}</b><small>multi-kills</small></div>${t.suivies ? `<div title="Par manche, sur ${pluriel(t.suivies, 'manche')}"><b>${Math.round(t.degats / t.suivies)}</b><small>dégâts</small></div>` : ''}${t.soins && f.nom === 'Doc' ? `<div title="PV rendus à ton équipe, par manche"><b>${Math.round(t.soins / t.suivies)}</b><small>PV rendus</small></div>` : ''}</div>
    ${genre === 'map' ? `<div class="r6-camps">${camp('Attaque', f.attaque)}${camp('Défense', f.defense)}</div>` : ''}
    ${sites.length ? sitesHtml(sites) : ''}
    <h3>${genre === 'map' ? 'Tes opérateurs ici' : 'Tes maps avec'}</h3>
    <div class="tk-avec">${f.avec.slice(0, 8).map((o) => `<div>${genre === 'map' ? icone(o.nom) : ''}<span>${esc(o.nom)}</span><small>${pluriel(o.manches, 'manche')}</small><b title="KD">${kd(o)}</b></div>`).join('')}</div>`;
}

/** Tableau des scores d'une partie : { nous, eux }, les meilleurs d'abord, et le meilleur des dix (`mvp`) */
export function scoresPartie(p) {
  const l = classer(p.resultat?.scores);
  return { nous: l.filter((j) => j.avec), eux: l.filter((j) => !j.avec), mvp: l[0]?.kills ? l[0] : null };
}
/** « MVP » si tu as fait le plus de kills des dix joueurs */
export const mvpHtml = (p) => (estMvp(p) ? '<em class="tk-mvp" title="Le plus de kills de la partie">MVP</em>' : '');
function scoresHtml(p) {
  const { nous, eux, mvp } = scoresPartie(p);
  const ligne = (j) => {
    const nom = j.profil === p.moi ? `<strong>${esc(j.pseudo)}</strong>` : j.profil.startsWith('pseudo:') ? `<span>${esc(j.pseudo)}</span>` : `<button data-joueur="${esc(j.profil)}" data-nom="${esc(j.pseudo)}" title="Voir ses stats">${esc(j.pseudo)}</button>`;
    return `<div class="tk-score${j.profil === p.moi ? ' moi' : ''}"><span class="r6-ops">${j.ops.slice(-3).map((o) => icone(o)).join('')}</span><span class="tk-score-nom">${nom}${j === mvp ? '<em title="Le plus de kills de la partie">MVP</em>' : ''}</span><b>${j.kills} / ${j.morts} / ${j.assists}</b><span title="Kills à la tête">${j.kills ? `${Math.min(100, Math.round((100 * j.tete) / j.kills))} %` : '–'}</span><span>${j.degats}</span></div>`;
  };
  const camp = (nom, l) => `<div><div class="tk-score entete"><h3>${nom}</h3><span></span><span title="Kills / morts / assists">K / M / A</span><span title="Kills à la tête">HS</span><span>Dégâts</span></div>${l.map(ligne).join('')}</div>`;
  return `<div class="tk-scores">${camp('Ton équipe', nous)}${camp('Adversaires', eux)}</div>`;
}

/** Détail d'une partie : manches une par une, puis joueurs des deux camps */
export function detailPartie(p, lieux = []) {
  const points = retenir(lieux);
  const d = p.resultat?.detail || [], site = (n) => { const s = lieux.find((m) => m.manche === n)?.site; return s ? ` · ${esc(nomSite(s).nom)}` : ''; };
  const manches = d.map((m, i) => `<div class="tk-manche ${m.gagnee == null ? '' : m.gagnee ? 'gagnee' : 'perdue'}" title="Manche ${i + 1}${m.attaque == null ? '' : m.attaque ? ' · attaque' : ' · défense'}${site(i + 1)}${m.op ? ` · ${esc(m.op)}` : ''}${m.degats == null ? '' : ` · ${m.degats} dégâts`}${m.soins ? ` · ${m.soins} PV rendus` : ''}">
    <small>${i + 1}${m.attaque == null ? '' : m.attaque ? ' · Att' : ' · Déf'}</small>${m.op ? icone(m.op) : '<span class="op"></span>'}<b>${pluriel(m.kills, 'kill')}</b><small>${m.mort ? 'mort' : 'en vie'}</small></div>`).join('');
  const camp = (nom, avec) => {
    const l = p.joueurs.filter((j) => j.avec === avec);
    return l.length ? `<div><h3>${nom}</h3>${l.map((j) => (j.profil.startsWith('pseudo:') ? `<span>${esc(j.pseudo)}</span>` : `<button data-joueur="${esc(j.profil)}" data-nom="${esc(j.pseudo)}" title="Voir ses stats">${esc(j.pseudo)}</button>`)).join('')}</div>` : '';
  };
  const scores = p.resultat?.scores?.length, joueurs = scores ? '' : camp('Avec toi', true) + camp('Contre toi', false);
  return `${points.length ? `<div class="tk-retenir">${points.map((x) => `<span class="${x.bien ? 'bien' : 'mal'}">${esc(x.texte)}</span>`).join('')}</div>` : ''}${manches ? `<div class="tk-manches-liste">${manches}</div>` : '<p class="discret">Le détail des manches n\'a pas été suivi pour cette partie.</p>'}${scores ? scoresHtml(p) : ''}${joueurs ? `<div class="tk-joueurs">${joueurs}</div>` : ''}`;
}

/** Points par courbe de progression */
export const pointsRang = (c) => c.points.map((p) => ({ v: p.points, titre: jour(p.ms), sous: nomRang(p.rang, p.saison) }));
export const pointsProgres = (l, cle) => l.map((p) => ({ v: cle === 'kd' ? p.kd : 100 * p.victoires, titre: jour(p.date_ms), sous: p.map || '' }));
export const rangCourbe = (c) => `${logoRang(c.points.at(-1).rang, c.saison, 26)}<b>${c.points.at(-1).points}</b><span class="${c.ecart < 0 ? 'moins' : 'plus'}">${c.ecart > 0 ? '+' : ''}${c.ecart}</span>`;

/** Flex et solo/duo côte à côte. Le meilleur des deux n'est marqué qu'à partir de 5 parties de chaque côté */
export function deuxClassements({ flex, solo_duo: duo }) {
  const assez = flex.parties >= 5 && duo.parties >= 5, pct = (x) => `${Math.round(100 * x)} %`, deux = (x) => x.toFixed(2);
  const l = [['Parties', 'parties', String, true], ['Victoires', 'victoires', pct], ['KD', 'kd', deux], ['Kills par manche', 'kills', deux]].map(([nom, cle, format, neutre]) => {
    const a = format(flex[cle]), b = format(duo[cle]), net = assez && !neutre && a !== b;
    return `<div><b class="${net && flex[cle] > duo[cle] ? 'mieux' : ''}">${a}</b><span>${nom}</span><b class="${net && duo[cle] > flex[cle] ? 'mieux' : ''}">${b}</b></div>`;
  });
  return `<h2>Tes deux classements</h2><div class="tk-duel"><div class="entete"><b>Flex</b><span></span><b>Solo/duo</b></div>${l.join('')}</div>`;
}

export function tableauClassement(l, mode = '') {
  return `<h2>Toi et tes potes${mode === 'solo_duo' ? ' en solo/duo' : l.some((j) => j.stats.solo_duo) ? ' en flex' : ''}</h2><div class="tk-classement"><div class="entete"><span></span><span>Joueur</span><span>Rang</span><span>Points</span><span>KD</span><span>Victoires</span></div>
    ${l.map((j, i) => `<${j.moi ? 'div class="moi"' : `button data-duo="${esc(j.profil)}" data-nom="${esc(j.pseudo)}" title="Comparer"`}><span class="place">${i + 1}</span><strong>${esc(j.pseudo)}</strong>
      <span class="r6-rang">${j.points ? logoPlace(j.stats, j.stats.saison, 34) : logoRang(0, j.stats.saison, 34)}</span><span>${j.points || '–'}</span><span>${j.parties ? j.kd.toFixed(2) : '–'}</span><span>${j.victoires == null ? '–' : `${Math.round(100 * j.victoires)} %`}</span></${j.moi ? 'div' : 'button'}>`).join('')}</div>`;
}
export const comparaison = (l, lui) => `<div class="tk-duel"><div class="entete"><b>Toi</b><span></span><b>${esc(lui)}</b></div>${l.map((x) => `<div><b class="${x.mieux === 'toi' ? 'mieux' : ''}">${x.toi}</b><span>${x.nom}</span><b class="${x.mieux === 'lui' ? 'mieux' : ''}">${x.lui}</b></div>`).join('')}</div>`;

/** Kills vers le haut, morts vers le bas, par tranche de 30 s d'action */
export function graphiqueTemps(l, conseil) {
  const max = Math.max(1, ...l.flatMap((x) => [x.kills, x.morts])), h = (n) => (80 * n) / max;
  return `<div class="tk-temps-tete"><h2>Quand ça se joue</h2><span><i class="kill"></i>Kills</span><span><i class="mort"></i>Morts</span></div>
    <div class="tk-temps">${l.map((x) => `<div title="${nomTranche(x)} d'action : ${pluriel(x.kills, 'kill')}, ${pluriel(x.morts, 'mort')}"><div class="haut"><small>${x.kills || ''}</small><i class="kill" style="height:${h(x.kills)}px"></i></div><div class="bas"><i class="mort" style="height:${h(x.morts)}px"></i><small>${x.morts || ''}</small></div><span>${nomTranche(x)}</span></div>`).join('')}</div>
    ${conseil ? `<p class="im-conseil">${esc(conseil)}</p>` : ''}`;
}

/** Contre leurs opérateurs : tes kills – tes morts, les plus difficiles en premier */
export function contreHtml(l) {
  const ligne = (x) => `<div class="tk-contre" title="${pluriel(x.n, 'duel')}">${icone(x.nom)}<strong>${esc(x.nom)}</strong><i class="tk-jauge"><i class="${x.taux < 0.5 ? 'moins' : ''}" style="width:${100 * x.taux}%"></i></i><b>${x.kills} – ${x.morts}</b></div>`;
  return `<h2 title="Tes kills – tes morts contre chaque opérateur adverse">Contre leurs opérateurs</h2><div class="tk-contres">${[...l].sort((a, b) => a.taux - b.taux || b.n - a.n).map(ligne).join('')}</div>`;
}

/** Tes duels : un opérateur vu d'en haut (face, côtés, dos) et le résultat selon la distance */
export function duelsHtml(d, conseil) {
  const { morts: m } = d, dos = Math.round((100 * m.dos) / m.n), cote = Math.round((100 * m.cote) / m.n), p = (n) => (n === 'dos' ? dos : n === 'cote' ? cote : 100 - dos - cote);
  // Secteur d'anneau centré sur `a` degrés (0 = devant, vers le haut), large de `l`
  const secteur = (a, l, r) => { const q = (x, k) => { const t = ((x - 90) * Math.PI) / 180; return `${(100 + k * Math.cos(t)).toFixed(1)} ${(100 + k * Math.sin(t)).toFixed(1)}`; }, b = a - l / 2 + 2, c = a + l / 2 - 2, g = c - b > 180 ? 1 : 0; return `M${q(b, 30)}L${q(b, r)}A${r} ${r} 0 ${g} 1 ${q(c, r)}L${q(c, 30)}A30 30 0 ${g} 0 ${q(b, 30)}Z`; };
  const rayon = (n) => 42 + 52 * Math.sqrt(n / Math.max(1, m.face, m.cote, m.dos));
  const rose = m.n >= 10 ? `<div class="tk-rose" title="Où tu regardais au premier coup reçu, sur ${pluriel(m.n, 'mort')} (pièges et grenades à part)">
      <svg viewBox="0 0 200 200" role="img" aria-label="Morts de face ${p('face')} %, de côté ${p('cote')} %, de dos ${p('dos')} %">
        <circle cx="100" cy="100" r="96"/><path class="face" d="${secteur(0, 90, rayon(m.face))}"/><path class="cote" d="${secteur(77.5, 65, rayon(m.cote))}"/><path class="cote" d="${secteur(-77.5, 65, rayon(m.cote))}"/><path class="dos" d="${secteur(180, 140, rayon(m.dos))}"/>
        <g class="tete"><ellipse cx="100" cy="102" rx="19" ry="9"/><circle cx="100" cy="100" r="8.5"/><path d="M106 97V76"/></g></svg>
      <ul><li class="face"><b>${p('face')} %</b>de face</li><li class="cote"><b>${p('cote')} %</b>de côté</li><li class="dos"><b>${p('dos')} %</b>de dos</li></ul></div>` : '';
  const portee = (x) => { const n = x.kills + x.morts; return `<div class="tk-contre" title="${pluriel(x.kills, 'kill')}, ${pluriel(x.morts, 'mort')}"><strong>${x.nom}</strong><i class="tk-jauge"><i class="${n && x.kills / n < 0.5 ? 'moins' : ''}" style="width:${n ? (100 * x.kills) / n : 0}%"></i></i><b>${n ? `${x.kills} – ${x.morts}` : '—'}</b></div>`; };
  // Sans une balle : C4, pièges, gaz, grenades
  const gadget = (nom, g) => (g?.length ? `<p class="tk-gadgets"><strong>${nom}</strong>${g.slice(0, 4).map(([x, n]) => `<span>${esc(x)} <b>${n}</b></span>`).join('')}</p>` : '');
  return `<h2 title="Kills et morts selon la distance, et d'où viennent les tirs qui te tuent">Tes duels</h2><div class="tk-duels">${rose}<div class="tk-portees">${d.portees.map(portee).join('')}${gadget('Kills au gadget', d.gadgets?.kills)}${gadget('Morts par gadget', d.gadgets?.morts)}</div></div>${conseil ? `<p class="im-conseil">${esc(conseil)}</p>` : ''}`;
}

/** Ta visée : une cible où ta mire et celle des autres sont à leur vraie distance de l'ennemi */
export function viseeHtml(v, conseil) {
  const f = (x) => x.toFixed(1).replace('.', ','), r = (x) => 20 + 74 * Math.min(1, x / 12), pc = (x) => `${Math.round(100 * x.part)} %`;
  const point = (x, angle, c) => { const a = (angle * Math.PI) / 180; return `<circle class="${c}" cx="${(100 + r(x) * Math.cos(a)).toFixed(1)}" cy="${(100 - r(x) * Math.sin(a)).toFixed(1)}" r="6"/>`; };
  const cible = `<svg viewBox="0 0 200 200" role="img" aria-label="Ta mire est à ${f(v.toi)} degrés de l'ennemi avant tes kills">${[2, 5, 8, 12].map((x) => `<circle class="rond" cx="100" cy="100" r="${r(x).toFixed(1)}"/>`).join('')}
    <circle class="tete" cx="100" cy="95" r="7"/><path class="tete" d="M88 112a12 9 0 0 1 24 0z"/>${v.autres != null ? point(v.autres, 150, 'autres') : ''}${v.morts != null ? point(v.morts, -50, 'morts') : ''}${point(v.toi, 40, 'toi')}</svg>`;
  const ligne = (c, nom, x, aide) => (x == null ? '' : `<li class="${c}" title="${aide}"><b>${f(x)}°</b>${nom}</li>`), e = v.epaule;
  const barre = (nom, x) => (x ? `<div class="tk-contre" title="Sur ${pluriel(x.n, 'duel')}"><strong>${nom}</strong><i class="tk-jauge"><i class="${x.part < 0.5 ? 'moins' : ''}" style="width:${100 * x.part}%"></i></i><b>${pc(x)}</b></div>` : '');
  const nb = (x) => String(x).replace('.', ','), fiche = (nom, x, autres, aide) => `<div class="tk-mini" title="${aide}"><b>${x}</b><span>${nom}</span>${autres == null ? '' : `<small>${autres} pour les autres</small>`}</div>`;
  const { balles: b, surpris: s, exploits: x = {} } = v, rares = (x.balle || 0) + (x.flick || 0), duels = b || s || rares ? `<div class="tk-minis">${b ? fiche('balles par kill', nb(b.toi), b.autres == null ? null : nb(b.autres), `Balles tirées vers l'ennemi avant qu'il tombe, sur ${pluriel(b.n, 'kill')}`) : ''}${s ? fiche('de tes morts sans riposte', `${Math.round(100 * s.toi)} %`, s.autres == null ? null : `${Math.round(100 * s.autres)} %`, `Tu n'as tiré aucune balle vers ton tueur, sur ${pluriel(s.n, 'mort')}`) : ''}${x.balle ? fiche(x.balle > 1 ? 'tirs parfaits' : 'tir parfait', x.balle, null, 'Kills d\'une seule balle, en pleine tête') : ''}${x.flick ? fiche(x.flick > 1 ? 'flicks' : 'flick', x.flick, null, 'Tu as tourné de 45° ou plus dans la demi-seconde avant de toucher') : ''}</div>` : '';
  return `<h2 title="Où était ta mire une demi-seconde avant le premier coup de chaque duel. Plus c'est petit, mieux elle était placée">Ta visée</h2><div class="tk-duels"><div class="tk-rose tk-cible">${cible}<ul>
    ${ligne('toi', 'tes kills', v.toi, `Écart médian sur ${pluriel(v.n, 'kill')}`)}${ligne('autres', 'les autres joueurs', v.autres, 'Kills des autres joueurs de tes parties')}${ligne('morts', 'tes morts', v.morts, 'Où était ta mire quand tu as perdu le duel')}</ul></div>
    ${e.kills || e.morts || duels ? `<div class="tk-portees">${e.kills || e.morts ? `<small class="tk-sous">Arme épaulée au premier coup</small>${barre('Tes kills', e.kills)}${barre('Tes morts', e.morts)}` : ''}${duels}</div>` : ''}</div>${conseil ? `<p class="im-conseil">${esc(conseil)}</p>` : ''}`;
}

/** Tes armes, et celles qui te tuent */
export function armesHtml(a, conseil, agents = []) {
  const max = Math.max(1, ...a.armes.map((x) => x.kills));
  const ligne = (x) => `<div class="tk-arme" title="${pluriel(x.manches, 'manche')} · ${pluriel(x.tirs, 'balle')}, ${pluriel(x.touches, 'touche')}"><strong>${esc(x.nom)}</strong><i class="tk-jauge"><i style="width:${(100 * x.kills) / max}%"></i></i>
    <b>${x.kills} – ${x.morts}</b><span>${x.kills >= 3 ? `${Math.round((100 * x.tetes) / x.kills)} %` : '–'}</span><span>${x.manches ? Math.round(x.degats / x.manches) : '–'}</span></div>`;
  const elles = a.elles.length ? `<p class="tk-gadgets"><strong>Ce qui te tue</strong>${a.elles.slice(0, 6).map(([x, n]) => `<span>${esc(x)} <b>${n}</b></span>`).join('')}</p>` : '';
  const choix = agents.length ? `<h3 class="tk-choix-titre" title="Dégâts par manche, pour les agents que tu joues avec plusieurs armes">Quelle arme prendre</h3><div class="tk-choix">${agents.slice(0, 6).map((g) => `<div>${icone(g.operateur)}${g.armes.slice(0, 3).map((x) => `<span class="${x.nom === g.mieux ? 'mieux' : ''}" title="${pluriel(x.manches, 'manche')} · ${pluriel(x.kills, 'kill')}${x.nom === g.mieux ? ' · celle qui te réussit le mieux' : ''}"><strong>${esc(x.nom)}</strong><b>${Math.round(x.degats / x.manches)} <em>dég.</em></b><small>${pluriel(x.manches, 'manche')}</small></span>`).join('')}</div>`).join('')}</div>` : '';
  return `<h2 title="Kills et morts avec cette arme en main">Tes armes</h2><div class="tk-armes"><div class="tk-arme tete"><span></span><span></span><small>Kills – morts</small><small title="Kills en pleine tête">Têtes</small><small title="Dégâts par manche où elle a tiré">Dégâts</small></div>${a.armes.slice(0, 8).map(ligne).join('')}</div>${choix}${elles}
    ${a.recharge ? `<p class="tk-gadgets"><strong>Morts en rechargeant</strong><span><b>${a.recharge}</b> sur ${a.morts}</span></p>` : ''}${conseil ? `<p class="im-conseil">${esc(conseil)}</p>` : ''}`;
}
