// Affichage tête haute de la vue par les yeux : PV, tirs, boussole et étage, disposés comme dans le jeu.
import { vieA } from './vie.js';
import { armeA, ballesA } from './arme.js';

/** Balles tirées jusqu'à `t`. `f` : suites de 2 nombres (centièmes de seconde, arme), triées */
export function tirsFaits(f, t) {
  let a = 0, b = (f?.length || 0) / 2;
  while (a < b) { const m = (a + b) >> 1; if (f[m * 2] <= t * 100) a = m + 1; else b = m; }
  return a;
}

export const nomEtage = (i, rdc = 0) => (i < rdc ? 'Sous-sol' : i === rdc ? 'Rez-de-chaussée' : i - rdc === 1 ? '1er étage' : `${i - rdc}e étage`);

/** Place d'un allié sur la boussole : le regard est en haut ; `portee` mètres au bord */
export function surBoussole(oeil, x, y, portee = 22, rayon = 25) {
  const dx = x - oeil.x, dy = y - oeil.y, d = Math.hypot(dx, dy), a = oeil.a - Math.atan2(dy, dx), r = Math.min(1, d / portee) * rayon;
  return [Math.sin(a) * r, -Math.cos(a) * r];
}

const POSTURES = {
  debout: '<path d="M9 1.5a2 2 0 1 1 0 4 2 2 0 0 1 0-4ZM6 7h6l2 5-1.6.7L11.4 10v4l1 8H10l-1-6-1 6H5.6l1-8v-4l-1 2.7L4 12z"/>',
  accroupi: '<path d="M9 6a2 2 0 1 1 0 4 2 2 0 0 1 0-4ZM6 11h6l1.5 4H11l3 1.5V22h-2.5v-3.5L8 17l-1 5H4.5L6 15z"/>',
  couche: '<path d="M15 14a2 2 0 1 1 0 4 2 2 0 0 1 0-4ZM1 18l11-2.5 1 2.5 4 1v2H1z"/>',
};
const FUSIL = '<svg viewBox="0 0 48 16"><path d="M1 6h9l2-2h15l1 1h11v-1h2v1h6v2H40v2H28l-1 1h-3l1 5h-4l-2-5h-3l-2 4h-4l2-5H8l-5 3H1z"/></svg>';
const PISTOLET = '<svg viewBox="0 0 48 16"><path d="M12 3h23v5H24l-1 2h-4l-2 5h-6l2-7h-1z"/></svg>';
const IMPACT = '<svg viewBox="0 0 48 16"><path fill-rule="evenodd" d="M24 1a7 7 0 1 1 0 14 7 7 0 0 1 0-14Zm0 2a5 5 0 1 0 0 10 5 5 0 0 0 0-10Zm0 3a2 2 0 1 1 0 4 2 2 0 0 1 0-4Z"/></svg>';

export const hudHtml = `
  <div class="hd-vie"><div><b></b><small></small><svg viewBox="0 0 18 24" aria-hidden="true"></svg></div><p><i></i><i></i></p></div>
  <div class="hd-boussole"><small></small><svg viewBox="-34 -34 68 68" aria-hidden="true"><circle r="30" class="fond"/><path class="champ" d="M-24 0A24 24 0 0 1 24 0H13A13 13 0 0 0-13 0Z"/><g class="traits"><path d="M0-30V-26M30 0H26M0 30V26M-30 0H-26M21.2-21.2l-2 2M21.2 21.2l-2-2M-21.2 21.2l2-2M-21.2-21.2l2 2"/></g><circle r="7" class="coeur"/><g class="allies"></g></svg></div>
  <div class="hd-armes" title="Balles tirées et coups au but depuis le début de la manche"><div class="active">${FUSIL}<b>0</b><small>tirées</small></div><div>${IMPACT}<b>0</b><small>touchés</small></div></div>
  <div class="hd-balles" title="Balles dans le chargeur et en réserve, lues dans le replay" hidden>${[FUSIL, PISTOLET].map((s, i) => `<div><kbd>${i + 1}</kbd>${s}<b></b><small></small></div>`).join('')}</div>
  <div class="hd-contre"></div><div class="hd-kill"></div>`;

const ecrire = (e, texte) => { if (e.textContent !== texte) e.textContent = texte; };

/** Met à jour l'affichage. regard : { x, y, a, accroupi, couche } ; allies : [[x, y]] en mètres */
export function majHud(boite, { vue, pseudo, t, regard, allies, etage, camp }) {
  const $ = (q) => boite.querySelector(q), j = vue.joueurs.find((x) => x.pseudo === pseudo);
  if (!j) return;
  const mort = vue.morts.find((m) => m.victime === pseudo && m.t <= t), vie = vieA(j.pv, t), pv = mort ? 0 : vie?.pv;
  $('.hd-vie').hidden = !vie;
  if (vie) {
    ecrire($('.hd-vie b'), String(pv));
    ecrire($('.hd-vie small'), ` / ${vie.max}`);
    $('.hd-vie').classList.toggle('bas', pv <= vie.max * 0.35);
    // Deux barres, comme dans le jeu : la moitié gauche se vide en dernier
    boite.querySelectorAll('.hd-vie p i').forEach((e, i) => e.style.setProperty('--plein', `${Math.max(0, Math.min(1, (pv / vie.max) * 2 - i)) * 100}%`));
  }
  const posture = mort || vie?.terre || regard?.couche > 0.5 ? 'couche' : regard?.accroupi > 0.5 ? 'accroupi' : 'debout', dessin = $('.hd-vie svg');
  if (dessin.dataset.p !== posture) { dessin.dataset.p = posture; dessin.innerHTML = POSTURES[posture]; }
  // Arme en main et balles restantes ; à défaut (manche rangée avant la 1.72, arme non reconnue), les tirs comptés
  const arme = mort ? null : armeA(j, t), balles = arme && [0, 1].map((k) => ballesA(j, k, t));
  $('.hd-balles').hidden = !balles?.some(Boolean);
  if (balles) boite.querySelectorAll('.hd-balles > div').forEach((e, k) => {
    const b = balles[k];
    e.hidden = !b;
    if (!b) return;
    e.classList.toggle('active', arme.main === k + 2);
    e.classList.toggle('vide', b.chargeur <= 5 && !b.recharge);
    e.style.setProperty('--recharge', b.recharge ? `${(b.recharge * 100).toFixed(0)}%` : '0%');
    ecrire(e.querySelector('b'), b.recharge ? '…' : String(b.chargeur));
    ecrire(e.querySelector('small'), String(b.reserve));
  });
  $('.hd-armes').hidden = !j.f?.length || !$('.hd-balles').hidden;
  const n = [tirsFaits(j.f, t), (vue.coups || []).filter((c) => c.tireur === pseudo && c.t <= t).length];
  boite.querySelectorAll('.hd-armes b').forEach((e, i) => ecrire(e, String(n[i])));
  ecrire($('.hd-boussole small'), etage || '');
  if (regard) {
    $('.traits').setAttribute('transform', `rotate(${((regard.a * 180) / Math.PI).toFixed(1)})`);
    const p = allies.map(([x, y]) => surBoussole(regard, x, y).map((v) => v.toFixed(1))).map(([x, y]) => `<circle cx="${x}" cy="${y}" r="2.6"/>`).join('');
    if ($('.allies').dataset.p !== p) { $('.allies').dataset.p = p; $('.allies').innerHTML = p; }
  }
  // Kill de ce joueur, et « 4 VS 2 » après chaque mort
  const kill = vue.morts.findLast((m) => m.tueur === pseudo && m.victime !== pseudo && m.t <= t && t - m.t < 2.5), dernier = vue.morts.findLast((m) => m.t <= t && t - m.t < 2.2);
  ecrire($('.hd-kill'), kill ? (kill.headshot ? 'Kill · Tête' : 'Kill') : '');
  const vivants = (moi) => vue.joueurs.filter((x) => (camp(x.pseudo) !== 'ennemi') === moi && !vue.morts.some((m) => m.victime === x.pseudo && m.t <= t)).length;
  const texte = dernier ? `${vivants(true)} VS ${vivants(false)}` : '';
  ecrire($('.hd-contre'), texte);
}
