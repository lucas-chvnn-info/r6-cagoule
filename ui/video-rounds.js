// Revoir les rounds d'une partie : la vraie vidéo gardée par l'app, manche par manche.
let ouvert = null;

export function fermerRounds() {
  if (!ouvert) return;
  ouvert.boite.querySelector('video').pause();
  ouvert.boite.remove();
  document.removeEventListener('keydown', ouvert.touche, true);
  ouvert.focus?.focus?.();
  ouvert = null;
}

/** titre : texte ; manches : numéros ; source(n) → Promise<adresse de la vidéo | null> */
export function ouvrirRounds({ titre, manches, source }) {
  fermerRounds();
  const boite = document.createElement('div');
  boite.className = 'vr';
  boite.setAttribute('role', 'dialog');
  boite.setAttribute('aria-modal', 'true');
  boite.setAttribute('aria-label', 'Revoir les rounds');
  boite.innerHTML = `<div class="vr-haut"><strong></strong><div class="choix-duree">${manches.map((n) => `<button data-manche="${n}" title="Round ${n}">${n}</button>`).join('')}</div><button class="vr-fermer" title="Fermer (Échap)" aria-label="Fermer">✕</button></div><video controls playsinline></video><p class="vr-absente" hidden>Cette vidéo n'est plus là.</p>`;
  boite.querySelector('strong').textContent = titre;
  const video = boite.querySelector('video'), absente = boite.querySelector('.vr-absente');
  let demande = 0;
  const manquer = (oui) => { absente.hidden = !oui; video.hidden = oui; };
  async function lire(n) {
    const d = ++demande;
    boite.querySelectorAll('[data-manche]').forEach((b) => { const oui = Number(b.dataset.manche) === n; b.classList.toggle('actif', oui); b.setAttribute('aria-pressed', oui); });
    const src = await source(n).catch(() => null);
    if (d !== demande || !ouvert) return;
    manquer(!src);
    if (!src) return video.pause();
    video.src = src;
    video.play().catch(() => {});
  }
  video.addEventListener('error', () => video.src && manquer(true));
  // Un round fini : le suivant
  video.addEventListener('ended', () => { const n = manches[manches.findIndex((x) => boite.querySelector(`[data-manche="${x}"]`).classList.contains('actif')) + 1]; if (n) lire(n); });
  boite.addEventListener('click', (e) => {
    const b = e.target.closest('[data-manche]');
    if (b) lire(Number(b.dataset.manche));
    else if (e.target === boite || e.target.closest('.vr-fermer')) fermerRounds();
  });
  const touche = (e) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); fermerRounds(); } };
  document.addEventListener('keydown', touche, true);
  ouvert = { boite, touche, focus: document.activeElement };
  document.body.append(boite);
  boite.querySelector('.vr-fermer').focus();
  lire(manches[0]);
}
