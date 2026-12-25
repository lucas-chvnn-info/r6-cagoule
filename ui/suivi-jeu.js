// Tracker en jeu : KD des 10 joueurs saison par saison, et la fiche du joueur choisi. Reçoit des données, rend du HTML.
import { aBannir, forme, petitCompte, sonScore } from './tableau-calculs.js';
import { codeSaison, nomSaison, saisonEnCours, saisonsDe } from './profil.js';

const { logoRang, logoPlace, texteLegende, icone } = globalThis;
const esc = (t) => String(t ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const parties = (c) => c.victoires + c.defaites + c.abandons;
const pct = (a, b) => (b ? `${Math.round((100 * a) / b)} %` : '–');
const s = (n) => (n > 1 ? 's' : '');
/** KD d'un classement ; null sans partie jouée */
export const kd = (c) => (c && (c.kills || c.morts) ? c.kills / Math.max(1, c.morts) : null);

/** Une saison dans le classement joué : le solo/duo s'il existe et que la partie en est une, sinon la flex */
export const classement = (x, mode) => (mode === 'solo_duo' && x.solo_duo && parties(x.solo_duo) ? x.solo_duo : x);

/** Saisons d'un joueur, la plus récente d'abord : { saison, nom, c (chiffres du classement), kd } */
export const historique = (stats, gardees, mode) => saisonsDe(stats, gardees || []).map((x) => { const c = classement(x, mode); return { saison: x.saison, nom: x.nom, c, kd: kd(c), legende: x.legende || null }; });

/** Évolution : KD de la dernière saison jouée comparé à la moyenne des précédentes (3 au plus) ; null s'il manque des saisons */
export function tendance(h) {
  const l = h.filter((x) => x.kd != null && parties(x.c) >= 5);
  if (l.length < 2) return null;
  const avant = l.slice(1, 4);
  return l[0].kd - avant.reduce((t, x) => t + x.kd, 0) / avant.length;
}

/**
 * Niveau moyen d'une équipe : { rang, kd, joueurs } d'après la dernière saison jouée de chacun ; null avec moins de 3 joueurs connus.
 * Un KD ne compte qu'à partir de 5 parties. Le rang manque si moins de 3 joueurs sont classés. `l` : une liste historique() par joueur.
 */
export function niveau(l) {
  const kds = l.map((h) => h[0]).filter((x) => x?.kd != null && parties(x.c) >= 5).map((x) => x.kd), rangs = l.map((h) => h[0]).filter((x) => x?.saison >= 28 && x.c.rang).map((x) => x.c.rang);
  const moyenne = (t) => t.reduce((a, b) => a + b, 0) / t.length;
  return kds.length < 3 ? null : { kd: moyenne(kds), joueurs: kds.length, rang: rangs.length < 3 ? 0 : Math.round(moyenne(rangs)) };
}

const bans = (l) => {
  const b = aBannir(l);
  return b.length ? `<span class="sj-bans">À bannir ${b.map((o) => `<span title="${o.camp === 'def' ? 'En défense' : 'En attaque'} : joué par ${o.joueurs} adversaire${s(o.joueurs)}, ${o.manches} manches cette saison, KD ${o.kd.toFixed(2)}">${icone(o.nom).replace(/ title="[^"]*"/, '')}<b>${esc(o.nom)}</b></span>`).join('')}</span>` : '';
};

const COLONNES = 4;

/** Ses agents les plus joués de la saison dans un camp : 2 icônes. undefined : en chemin ; null ou vide : rien */
export function agentsHtml(l, camp) {
  if (l === undefined) return '<span class="sj-agents">…</span>';
  const un = (a) => icone(a.nom).replace(/ title="[^"]*"/, '').replace(/^<(\w+)/, `<$1 title="${esc(a.nom)} : ${a.manches} manche${s(a.manches)} cette saison, KD ${Number(a.kd).toFixed(2)}"`);
  return `<span class="sj-agents">${(l?.[camp] || []).slice(0, 2).map(un).join('') || '–'}</span>`;
}

const teinte = (v) => Math.max(0, Math.min(1, (v - 0.6) / 1.1));
const fleche = (t) => (t == null ? '<span class="sj-tend">–</span>' : Math.abs(t) < 0.08 ? '<span class="sj-tend">=</span>' : `<span class="sj-tend ${t > 0 ? 'gagne' : 'perdu'}" title="Comparé à ses saisons d'avant">${t > 0 ? '▲' : '▼'} ${Math.abs(t).toFixed(2)}</span>`);

/** Toutes ses saisons : rang de fin, pic, KD, victoires, parties */
function saisonsFiche(toutes) {
  // Sans les saisons où rien n'est connu
  const h = toutes.filter((y) => y.c.rang || y.c.pic_saison || y.kd != null || parties(y.c) || y.legende);
  const rang = (c, saison) => `<span class="sj-rang">${c.rang ? logoPlace(c, saison, 28) : '–'}</span>`;
  const legende = (l) => `<div class="sj-ligne sous"><span></span><span>${texteLegende(l)}</span><span>${l.details?.pic_points || l.points} points</span><b>${kd(l)?.toFixed(2) ?? '–'}</b><span>${pct(l.victoires, parties(l))}</span><span>${parties(l)}</span></div>`;
  return `<h4>Ses saisons <small>${h.length}</small></h4><div class="sj-saisons"><div class="sj-ligne entete"><span>Saison</span><span>Rang</span><span>Pic</span><span>KD</span><span>Vict.</span><span title="Parties">Part.</span></div>
    ${h.map((y) => { const n = parties(y.c); return `<div class="sj-ligne"><span title="${codeSaison(y.saison)}">${esc(nomSaison(y.saison, y.nom))}</span>${rang(y.c, y.saison)}${rang({ rang: y.c.pic_saison }, y.saison)}<b>${y.kd == null ? '–' : y.kd.toFixed(2)}</b><span>${pct(y.c.victoires, n)}</span><span>${n}</span></div>${y.legende ? legende(y.legende) : ''}`; }).join('')}</div>`;
}

function fiche({ j, stats, h, ubiOk, moi, rencontre, passees, partie, armes, groupe }) {
  const x = h[0], c = x?.c, d = c?.details, n = c ? parties(c) : 0;
  const t = (titre, v, sous = '') => `<div class="tuile"${sous ? ` title="${sous}"` : ''}><small>${titre}</small><b>${v}</b></div>`;
  const vu = rencontre && (rencontre.contre || rencontre.avec) ? `Contre ${rencontre.contre}× · Avec ${rencontre.avec}×` : moi ? 'Toi' : 'Jamais croisé';
  const deja = (passees || []).filter((p) => p.partie !== partie).slice(0, 2);
  const matchs = deja.map((p) => {
    const r = p.resultat, g = r ? (r.nous > r.eux ? 'g' : r.nous < r.eux ? 'p' : '') : '', lui = p.joueurs?.find((y) => y.profil === j.profil?.toLowerCase());
    const milieu = moi ? (r && !r.partiel && r.kills != null ? `<b>${r.kills} / ${r.morts} / ${r.assists}</b>` : '<b>–</b>') : `<b${sonScore(p, j.profil) ? ' title="Ses kills / morts / assists"' : ''}>${lui?.avec ? 'Avec' : 'Contre'}${sonScore(p, j.profil) ? `<small>${sonScore(p, j.profil)}</small>` : ''}</b>`;
    return `<div class="fiche-partie ${g}"><span>${new Date(p.date_ms).toLocaleDateString('fr-CH', { day: 'numeric', month: 'short' })}</span><span>${esc(p.map || '—')}</span>${milieu}<span>${r ? `${r.nous} – ${r.eux}` : ''}</span></div>`;
  }).join('');
  const ici = armes.length ? `<h4>Cette partie</h4><div class="sj-armes">${armes.slice(0, 2).map((a) => `${icone(a.operateur)}<span>${esc(a.arme || a.operateur)}</span><small>${a.fois} manche${s(a.fois)}</small><b>${a.kills} kill${s(a.kills)}</b><small title="Dégâts par manche">${Math.round(a.degats / a.fois)} dég.</small>`).join('')}</div>` : '';
  return `<div class="fiche-tete">${c?.rang ? logoPlace(c, x.saison, 58) : icone(j.operateur)}<div><h3>${esc(j.pseudo)}</h3><small>${x?.legende ? `${texteLegende(x.legende)} · ` : ''}${stats?.niveau ? `Niveau ${stats.niveau} · ` : ''}${vu}</small></div></div>
    ${groupe ? `<p class="joue-avec"><i style="background:${groupe.couleur}"></i>Joue avec ${groupe.avec.map((x) => `${esc(x.pseudo)}${x.n ? ` (${x.n} partie${s(x.n)})` : ''}`).join(', ')}</p>` : ''}
    ${c ? `<div class="tuiles trois">${t('Points', c.rang && c.points ? c.points : '–', c.details?.pic_points ? `pic ${c.details.pic_points}` : '')}${t('KD', x.kd == null ? '–' : x.kd.toFixed(2), `${c.kills} kills, ${c.morts} morts`)}${t('Vict.', pct(c.victoires, n), `${n} partie${s(n)}`)}
      ${d ? `${t('HS', pct(d.headshots, c.kills))}${t('1er sang', pct(d.premiers_sangs, d.premiers_sangs + d.premieres_morts))}${t('Clutchs', d.clutchs, `${pct(d.clutchs, d.clutchs + d.clutchs_perdus)} réussis`)}` : ''}</div>
      ${ici}${saisonsFiche(h)}`
      : `<p class="discret">${!ubiOk ? 'Tracker désactivé : à activer dans les réglages.' : stats === undefined ? 'Stats en chemin…' : 'Pseudo caché ou compte introuvable.'}</p>${ici}`}
    ${matchs ? `<h4>${moi ? 'Tes dernières parties' : 'Vos parties'}</h4>${matchs}` : ''}`;
}

/** Tout le corps de la vue. `stats` : par pseudo (undefined = en chemin, null = rien) ; `saisons` : par profil en minuscules */
export function suiviHtml({ joueurs, moi, monEquipe, mode, stats, saisons, ubiOk, choisi, rencontres = {}, passees, partie, armes = {}, groupes = {}, agents = {} }) {
  const h = Object.fromEntries(joueurs.map((j) => [j.pseudo, historique(stats[j.pseudo], saisons[j.profil?.toLowerCase()], mode)]));
  // Dernière saison jouée par quelqu'un : pas de colonne vide au tout début d'une saison
  const enCours = Math.max(0, ...Object.values(h).flat().map((x) => x.saison)) || saisonEnCours(), cols = Array.from({ length: COLONNES }, (_, i) => enCours - COLONNES + 1 + i);
  const actuel = (j) => h[j.pseudo][0]?.kd ?? -1, rangGroupe = (j) => groupes[j.pseudo]?.id ?? 99;
  const marque = (j) => {
    if (j.equipe !== monEquipe && petitCompte(stats[j.pseudo])) return '<em class="marque jaune" title="Petit niveau et gros KD : peut-être un second compte">Smurf ?</em>';
    const f = forme(stats[j.pseudo]);
    return f ? `<em class="marque ${f.bien ? 'orange' : 'grise'}" title="${f.detail}">${f.texte}</em>` : '';
  };
  const ligne = (j) => {
    const l = h[j.pseudo], x = l[0], c = x?.c, attente = !ubiOk ? '–' : stats[j.pseudo] === undefined ? '…' : stats[j.pseudo] === null ? '<span title="Pseudo caché ou compte introuvable">?</span>' : '–', pic = Math.max(0, ...l.filter((y) => y.saison >= 28 && y.saison < 42).map((y) => y.c.pic_saison)), recent = l.find((y) => y.saison >= 42 && y.c.pic_saison);
    return `<div class="suivi${j.pseudo === moi ? ' toi' : ''}${j.pseudo === choisi ? ' choisi' : ''}" data-pseudo="${esc(j.pseudo)}">${groupes[j.pseudo] ? `<i class="groupe" style="background:${groupes[j.pseudo].couleur}"></i>` : '<i></i>'}${icone(j.operateur)}<b class="sj-nom"><span class="ligne-nom"><span>${esc(j.pseudo)}</span>${marque(j)}</span>${armes[j.pseudo]?.[0]?.arme ? `<small title="Son arme dans cette partie">${esc(armes[j.pseudo][0].arme)}</small>` : ''}</b>
      <span class="rang${x && x.saison < enCours ? ' vieux' : ''}"${x ? ` title="${esc(nomSaison(x.saison, x.nom))}"` : ''}>${c?.rang ? logoPlace(c, x.saison, 32) + texteLegende(x.legende) : attente}</span><span class="rang">${recent ? logoRang(recent.c.pic_saison, recent.saison, 32) : pic ? logoRang(pic, 28, 32) : attente}</span>
      ${cols.map((n) => { const y = l.find((z) => z.saison === n); return y?.kd == null ? '<span class="sj-case vide-case">–</span>' : `<span class="sj-case" style="background:rgba(63,130,255,${(0.06 + 0.5 * teinte(y.kd)).toFixed(2)})" title="${esc(nomSaison(n, y.nom))} : ${parties(y.c)} parties">${y.kd.toFixed(2)}</span>`; }).join('')}
      ${fleche(tendance(l))}<span class="v">${c ? pct(c.victoires, parties(c)) : attente}</span>${['def', 'att'].map((x) => agentsHtml(!ubiOk || stats[j.pseudo] === null ? null : agents[j.profil?.toLowerCase()], x)).join('')}</div>`;
  };
  const moyen = (e) => { const m = niveau(joueurs.filter((j) => j.equipe === e).map((j) => h[j.pseudo])); return m ? `<span class="sj-niveau" title="Moyenne de l'équipe, sur ${m.joueurs} joueurs connus">${m.rang ? logoRang(m.rang, enCours, 20) : ''}KD <b>${m.kd.toFixed(2)}</b></span>` : ''; };
  const equipe = (e, classe, titre) => `<div class="sj-equipe ${classe}"><div class="suivi entete"><i></i><i></i><span class="g">${titre}${moyen(e)}</span><span>Rang</span><span>Pic</span>${cols.map((n) => `<span title="${esc(nomSaison(n))}">${codeSaison(n)}</span>`).join('')}<span>Évol.</span><span>Vict.</span><span title="Ses 2 agents les plus joués cette saison en défense">Déf.</span><span title="Ses 2 agents les plus joués cette saison en attaque">Att.</span></div>
    ${joueurs.filter((j) => j.equipe === e).sort((a, b) => rangGroupe(a) - rangGroupe(b) || actuel(b) - actuel(a)).map(ligne).join('')}</div>`;
  const j = joueurs.find((y) => y.pseudo === choisi) || joueurs.find((y) => y.pseudo === moi) || joueurs[0];
  return `<div class="sj"><div class="sj-liste"><div class="suivi entete sj-legende"><span>KD par saison</span></div>${equipe(monEquipe, 'nous', 'Ton équipe')}${equipe(1 - monEquipe, 'eux', 'Adversaires')}</div>
    <div class="sj-fiche">${j ? fiche({ j, stats: stats[j.pseudo], h: h[j.pseudo], ubiOk, moi: j.pseudo === moi, rencontre: rencontres[j.pseudo], passees, partie, armes: armes[j.pseudo] || [], groupe: groupes[j.pseudo] }) : ''}</div></div>
    <div class="pied">↑ ↓ ou clic sur un joueur pour voir son tracker${bans(joueurs.filter((y) => y.equipe !== monEquipe).map((y) => agents[y.profil?.toLowerCase()]))}</div>`;
}
