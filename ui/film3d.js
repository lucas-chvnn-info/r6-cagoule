// Filmer la 3D : ce qui est à l'écran, avec les noms, le chrono et le titre, dans un vrai fichier vidéo
const FORMATS = ['video/mp4;codecs=avc1.640028', 'video/mp4;codecs=avc1.4d0028', 'video/webm;codecs=vp9', 'video/webm'];
const FORMATS_SON = ['video/mp4;codecs=avc1.640028,mp4a.40.2', 'video/mp4;codecs=avc1.640028,opus', 'video/mp4;codecs=avc1.4d0028,mp4a.40.2', 'video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus'];
const COULEURS = { moi: '#ffffff', allie: '#6f9bff', ennemi: '#ff5a67' };
const POLICE = '"Segoe UI", system-ui, sans-serif';

export const formatVideo = (possible, son = false) => (son ? FORMATS_SON : FORMATS).find(possible) || null;

/** Partie de la source à garder pour remplir l'image sans la déformer : [x, y, largeur, hauteur] */
export function cadrer(l, h, L, H) {
  const r = Math.min(l / L, h / H), w = L * r, k = H * r;
  return [(l - w) / 2, (h - k) / 2, w, k];
}

function texte(c, t, x, y, taille, { couleur = '#fff', gras = 600, align = 'center', max } = {}) {
  c.font = `${gras} ${taille}px ${POLICE}`;
  c.textAlign = align;
  c.fillStyle = couleur;
  c.fillText(t, x, y, max);
}
function plaque(c, x, y, l, h, r, fond = 'rgba(19, 20, 24, .78)') {
  c.fillStyle = fond;
  c.beginPath();
  c.roundRect(x, y, l, h, r);
  c.fill();
}

/** Une image du film. m : { toile, noms, titre, chrono, phase, legende, sous, feed, rouge, touche, mire } */
export function peindreFilm(c, L, H, m) {
  const u = H / 720;
  c.fillStyle = '#131418';
  c.fillRect(0, 0, L, H);
  const [sx, sy, sl, sh] = cadrer(m.toile.width, m.toile.height, L, H);
  c.drawImage(m.toile, sx, sy, sl, sh, 0, 0, L, H);
  // Les noms sont placés dans la page : on suit le même cadrage
  const cadre = cadrer(m.toile.clientWidth, m.toile.clientHeight, L, H), k = L / cadre[2];
  for (const n of m.noms) {
    const x = (n.x - cadre[0]) * k, y = (n.y - cadre[1]) * k;
    if (x < 0 || x > L || y < 0 || y > H) continue;
    c.globalAlpha = n.mort ? 0.35 : n.opacite;
    c.font = `600 ${13 * u}px ${POLICE}`;
    const l = c.measureText(n.nom).width + 14 * u;
    plaque(c, x - l / 2, y - 22 * u, l, 21 * u, 6 * u);
    texte(c, n.nom, x, y - 7 * u, 13 * u, { couleur: COULEURS[n.camp] });
  }
  c.globalAlpha = 1;
  if (m.rouge > 0) {
    const g = c.createRadialGradient(L / 2, H / 2, H * 0.4, L / 2, H / 2, L * 0.6);
    g.addColorStop(0, 'rgba(190, 22, 34, 0)');
    g.addColorStop(1, `rgba(190, 22, 34, ${0.75 * m.rouge})`);
    c.fillStyle = g;
    c.fillRect(0, 0, L, H);
  }
  if (m.mire) { c.fillStyle = '#fff'; c.beginPath(); c.arc(L / 2, H / 2, 2.2 * u, 0, 7); c.fill(); }
  if (m.touche > 0) {
    c.globalAlpha = Math.min(1, m.touche);
    c.strokeStyle = m.kill ? COULEURS.ennemi : '#fff';
    c.lineWidth = 2.5 * u;
    c.beginPath();
    for (const [a, b] of [[1, 1], [-1, 1], [1, -1], [-1, -1]]) { c.moveTo(L / 2 + a * 6 * u, H / 2 + b * 6 * u); c.lineTo(L / 2 + a * 14 * u, H / 2 + b * 14 * u); }
    c.stroke();
    c.globalAlpha = 1;
  }
  plaque(c, L / 2 - 58 * u, 14 * u, 116 * u, 52 * u, 11 * u);
  texte(c, m.chrono, L / 2, 42 * u, 24 * u, { gras: 700 });
  texte(c, m.phase, L / 2, 58 * u, 11 * u, { couleur: '#a9adb8', gras: 500 });
  texte(c, m.titre, 20 * u, 36 * u, 18 * u, { align: 'left', gras: 700, max: L * 0.36 });
  texte(c, 'R6 Cagoule', 20 * u, 56 * u, 12 * u, { align: 'left', couleur: '#a9adb8', gras: 500 });
  m.feed.slice(-4).forEach((f, i) => {
    c.font = `600 ${13 * u}px ${POLICE}`;
    const a = c.measureText(f.tueur).width, b = c.measureText(f.victime).width, l = a + b + 46 * u, x = L - 18 * u - l, y = (14 + i * 29) * u;
    plaque(c, x, y, l, 25 * u, 7 * u);
    texte(c, f.tueur, x + 10 * u, y + 17 * u, 13 * u, { align: 'left', couleur: COULEURS[f.campT] });
    texte(c, f.tete ? '⌖' : '→', x + a + 23 * u, y + 17 * u, 13 * u, { couleur: '#e8b04a' });
    texte(c, f.victime, x + a + 36 * u, y + 17 * u, 13 * u, { align: 'left', couleur: COULEURS[f.campV] });
  });
  if (m.legende) {
    c.shadowColor = 'rgba(0, 0, 0, .9)';
    c.shadowBlur = 8 * u;
    texte(c, m.sous, L / 2, H - 62 * u, 14 * u, { couleur: '#d5d8df', gras: 500 });
    texte(c, m.legende, L / 2, H - 32 * u, 26 * u, { gras: 700, max: L * 0.8 });
    c.shadowBlur = 0;
  }
}

/** Démarre un film. image(m) à chaque image de la 3D ; pause(oui) pendant les chargements ; finir() → Promise<{ octets, ext }>.
 *  `piste` : son des tirs. Un MP4 muet vaut mieux qu'un WebM sonore, que beaucoup d'apps refusent */
export function filmer(hauteur, piste = null) {
  const lit = (t) => MediaRecorder.isTypeSupported(t), muet = formatVideo(lit), sonore = piste && formatVideo(lit, true), avecSon = !!sonore && (sonore.includes('mp4') || !muet?.includes('mp4')), type = avecSon ? sonore : muet;
  if (!type) throw new Error("Windows ne sait pas faire de vidéo ici.");
  const H = hauteur >= 1000 ? 1080 : 720, L = (H * 16) / 9, toile = document.createElement('canvas');
  toile.width = L;
  toile.height = H;
  const c = toile.getContext('2d', { alpha: false }), morceaux = [];
  const flux = toile.captureStream(60);
  if (avecSon) flux.addTrack(piste);
  const m = new MediaRecorder(flux, { mimeType: type, videoBitsPerSecond: H === 1080 ? 14e6 : 8e6, audioBitsPerSecond: 160000 });
  m.addEventListener('dataavailable', (e) => e.data.size && morceaux.push(e.data));
  m.start(1000);
  return {
    toile,
    image: (x) => m.state === 'recording' && peindreFilm(c, L, H, x),
    pause(oui) { if (oui && m.state === 'recording') m.pause(); else if (!oui && m.state === 'paused') m.resume(); },
    finir: () => new Promise((ok) => {
      const rendre = async () => { flux.getTracks().forEach((p) => p.stop()); ok({ octets: new Uint8Array(await new Blob(morceaux).arrayBuffer()), ext: type.includes('mp4') ? 'mp4' : 'webm' }); };
      if (m.state === 'inactive') return rendre();
      m.addEventListener('stop', rendre, { once: true });
      m.stop();
    }),
  };
}
