// Essai de la vraie app sur un vrai Windows (CI) : elle s'ouvre, chaque page s'affiche sans erreur, le tableau de la partie aussi.
// node scripts/essai-windows.mjs <exe> <dossier des captures>
import { spawn, execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { request } from 'node:http';
import puppeteer from 'puppeteer-core';

const [exe, sortie] = process.argv.slice(2), PORT = 9333, erreurs = [], mesures = {};
const pause = (ms) => new Promise((ok) => setTimeout(ok, ms));
mkdirSync(sortie, { recursive: true });
// Comme si Deck Cagoule était installé : le pont local s'ouvre
mkdirSync(`${process.env.APPDATA}\\ch.lucas-chvnn.deck-cagoule`, { recursive: true });
const debut = Date.now();
const app = spawn(exe, [], {
  env: { ...process.env, R6_CAGOULE_ESSAI_PORT: String(PORT) },
  stdio: ['inherit', 'pipe', 'inherit'],
});
let sortieApp = '';
app.stdout.on('data', (d) => { sortieApp += d; process.stdout.write(d); });
let fini = false;
app.on('exit', (c) => { if (!fini) { console.error(`L'app s'est fermée toute seule (code ${c})`); process.exit(1); } });

/** Photo de tout l'écran, avec la barre des tâches */
const ecran = (nom) => execFileSync('powershell', ['-NoProfile', '-Command', `Add-Type -AssemblyName System.Windows.Forms, System.Drawing
$b = [System.Windows.Forms.Screen]::PrimaryScreen.Bounds; $i = New-Object System.Drawing.Bitmap $b.Width, $b.Height
[System.Drawing.Graphics]::FromImage($i).CopyFromScreen($b.Location, [System.Drawing.Point]::Empty, $b.Size); $i.Save('${sortie}\\${nom}.png')`]);

const ps = (script) => execFileSync('powershell', ['-NoProfile', '-Command', script]).toString().trim();
/** Mémoire (Mo) et processeur (% de tout le PC, sur `s` secondes) de l'app et de ses fenêtres */
const poids = (s) => JSON.parse(ps(`function Lire { $tous = Get-CimInstance Win32_Process; $ids = @(${app.pid}); do { $n = $ids.Count; $ids = @($ids + ($tous | Where-Object { $ids -contains $_.ParentProcessId } | ForEach-Object ProcessId) | Select-Object -Unique) } while ($ids.Count -gt $n); Get-Process -Id $ids -ErrorAction SilentlyContinue }
$a = Lire; $t = [Diagnostics.Stopwatch]::StartNew(); $c = ($a | Measure-Object CPU -Sum).Sum; Start-Sleep ${s}; $b = Lire
@{ mo = [math]::Round(($b | Measure-Object PrivateMemorySize64 -Sum).Sum / 1MB, 1); processus = @($b).Count; cpu = [math]::Round(100 * (($b | Measure-Object CPU -Sum).Sum - $c) / $t.Elapsed.TotalSeconds / $env:NUMBER_OF_PROCESSORS, 2) } | ConvertTo-Json -Compress`));

async function jusqua(quoi, essai, ms = 60000) {
  for (const fin = Date.now() + ms; Date.now() < fin; await pause(300)) { const r = await essai().catch(() => null); if (r) return r; }
  throw new Error(`${quoi} : rien au bout de ${ms / 1000} s`);
}
const suivre = (p, nom) => {
  p.on('pageerror', (e) => erreurs.push(`${nom} : ${e.message}`));
  p.on('console', (m) => { if (m.type() === 'error') erreurs.push(`${nom} (console) : ${m.text()}`); });
};

/** Le pont de Deck Cagoule : la partie affichée dans le tableau, le bouton Clip, et tout refusé sans jeton ou depuis une page web */
async function essaiPont() {
  const f = `${process.env.APPDATA}\\ch.lucas-chvnn.r6-cagoule\\pont.json`;
  const { port, jeton } = await jusqua('Adresse du pont', async () => existsSync(f) && JSON.parse(readFileSync(f, 'utf8')), 15000);
  const demander = (method, path, corps, headers = { 'X-Jeton': jeton }) => new Promise((ok, non) => {
    const t = corps ? JSON.stringify(corps) : '';
    const r = request({ host: '127.0.0.1', port, method, path, headers: { ...headers, 'Content-Length': Buffer.byteLength(t) } }, (s) => { let l = ''; s.setEncoding('utf8'); s.on('data', (x) => (l += x)); s.on('end', () => ok([s.statusCode, JSON.parse(l || 'null')])); });
    r.on('error', non);
    r.end(t);
  });
  const [, etat] = await demander('GET', '/v1/etat'), [, tableau] = await demander('GET', '/v1/tableau'), avant = Date.now();
  const [, attente] = await demander('GET', `/v1/attendre?revision=${etat.revision + 1e6}`);
  const [code, clip] = await demander('POST', '/v1/clip');
  const refus = [(await demander('GET', '/v1/etat', null, {}))[0], (await demander('GET', '/v1/etat', null, { 'X-Jeton': jeton, Origin: 'https://exemple.ch' }))[0], (await demander('GET', '/v1/rien'))[0], (await demander('POST', '/v1/agents', { joueurs: 'x' }))[0]];
  mesures.pont = { version: etat.version, revision: attente.revision, attente_ms: Date.now() - avant, joueurs: tableau.manches.at(-1)?.joueurs.length, code, clip, refus };
  if (mesures.pont.joueurs !== 10) erreurs.push('pont : joueurs absents');
  const [codeSession, session] = await demander('GET', '/v1/session');
  mesures.pont.session = { code: codeSession, parties: session?.parties?.length };
  if (codeSession !== 200 || !Array.isArray(session.parties)) erreurs.push('pont : session');
  const [codeBans, bans] = await demander('GET', '/v1/bans');
  mesures.pont.bans = { code: codeBans, maps: bans?.maps?.length, agents: bans?.agents?.length };
  if (codeBans !== 200 || !Array.isArray(bans.maps) || !Array.isArray(bans.agents)) erreurs.push('pont : bans');
  const [codeSites, sites] = await demander('GET', '/v1/sites');
  mesures.pont.sites = { code: codeSites, manche: sites?.manche, attaque: sites?.attaque };
  if (codeSites !== 200 || !Array.isArray(sites?.exclus)) erreurs.push('pont : sites');
  // Pas de jeu en cours ici : le clip est refusé, avec la raison
  if (code !== 200 || clip.ok || !clip.message) erreurs.push('pont : bouton Clip');
  if (etat.clips.dernier !== null) erreurs.push('pont : dernier clip');
  if (refus.join() !== '401,403,404,400') erreurs.push(`pont : refus ${refus}`);
}

/** Une partie gardée sur Bank : son plan sur l'accueil, puis un round revu en vidéo */
async function essaiRounds(p) {
  const partie = 'Match-2026-12-01_20-00-00-1', dossier = `${process.env.APPDATA}\\ch.lucas-chvnn.r6-cagoule\\rounds\\${partie}`, m = (mesures.rounds = {});
  const appeler = (nom, a) => p.evaluate((n, x) => window.__TAURI__.core.invoke(n, x), nom, a), clic = (q) => p.evaluate((x) => document.querySelector(x).click(), q);
  mkdirSync(dossier, { recursive: true });
  writeFileSync(`${dossier}\\R01.json`, JSON.stringify({ v: 2, map: 'Bank', manche: 1, joueurs: [], morts: [] }));
  writeFileSync(`${dossier}\\partie.json`, JSON.stringify({ mode: 'flex', manches: 1, nous: 4, eux: 1, operateur: 'Ash', map: 'Bank' }));
  await clic('button[data-page="r6"]');
  await clic('button[data-page="accueil"]');
  m.plan = await jusqua('Plan de Bank', () => p.evaluate(async () => {
    if (document.querySelector('#ac-scene-nom strong')?.textContent !== 'Bank') return null;
    const l = [...document.querySelectorAll('#ac-scene image')].map((x) => x.getAttribute('href'));
    return l.length === 2 && Promise.all(l.map(async (src) => { const i = new Image(); i.src = src; await i.decode(); return i.naturalWidth; }));
  }), 20000);
  await pause(1000);
  await p.screenshot({ path: `${sortie}/20-plan-accueil.png` });
  // Vidéo d'essai de 3 s, faite par la fenêtre et rangée comme un round
  const film = await p.evaluate(async () => {
    const type = 'video/mp4;codecs=avc1.42E01E';
    if (!MediaRecorder.isTypeSupported(type)) return null;
    const c = Object.assign(document.createElement('canvas'), { width: 640, height: 360 }), x = c.getContext('2d'), r = new MediaRecorder(c.captureStream(30), { mimeType: type }), l = [];
    r.ondataavailable = (e) => l.push(e.data);
    const fin = new Promise((ok) => (r.onstop = ok));
    let n = 0;
    const image = setInterval(() => { x.fillStyle = `hsl(${(n += 6)} 70% 50%)`; x.fillRect(0, 0, 640, 360); }, 33);
    r.start();
    await new Promise((ok) => setTimeout(ok, 3000));
    r.stop();
    await fin;
    clearInterval(image);
    const o = new Uint8Array(await new Blob(l).arrayBuffer());
    let t = '';
    for (const b of o) t += String.fromCharCode(b);
    return btoa(t);
  });
  if (!film) return erreurs.push('vidéo : pas de MP4 sur Windows');
  writeFileSync(`${dossier}\\R01.mp4`, Buffer.from(film, 'base64'));
  writeFileSync(`${dossier}\\R01.video.json`, JSON.stringify({ origine: 58, pauses: [[45, 1]], duree: 3, cale: true }));
  m.place = await appeler('r6_videos_place');
  m.gardees = await appeler('r6_videos');
  if (m.gardees[partie]?.join() !== '1') erreurs.push('vidéo du round introuvable');
  await p.evaluate(async (partie) => {
    const { ouvrirRounds } = await import('./video-rounds.js');
    ouvrirRounds({ titre: 'Bank', manches: [1], source: async (manche) => window.__TAURI__.core.convertFileSrc((await window.__TAURI__.core.invoke('r6_video', { partie, manche })).chemin) });
  }, partie);
  m.video = await jusqua('Vidéo du round', () => p.evaluate(() => { const v = document.querySelector('.vr video'); return !v.hidden && v.readyState >= 2 && v.currentTime > 0 && { taille: [v.videoWidth, v.videoHeight], t: v.currentTime }; }), 15000);
  await p.screenshot({ path: `${sortie}/21-video-du-round.png` });
  await clic('.vr-fermer');
  if (await p.evaluate(() => !!document.querySelector('.vr'))) erreurs.push('lecteur des rounds : ne se ferme pas');
}

try {
  const nav = await jusqua('Interface', () => puppeteer.connect({ browserURL: `http://127.0.0.1:${PORT}`, defaultViewport: null }));
  const trouver = (fichier) => async () => (await nav.pages()).find((p) => p.url().includes(fichier));

  // Fenêtre de fin de manche : elle se ferme seule au bout de 20 s
  const d = await jusqua('Fenêtre de fin de manche', trouver('degats.html'), 20000);
  suivre(d, 'fin de manche');
  mesures.fin_de_manche = await jusqua('Pages de fin de manche', () => d.evaluate(() => document.querySelectorAll('.page').length), 10000);
  await pause(500);
  await d.screenshot({ path: `${sortie}/00-fin-de-manche.png` });
  if (mesures.fin_de_manche !== 3) erreurs.push('fenêtre de fin de manche incomplète');

  // Tableau de la partie (Ctrl+X), ouvert au démarrage par l'essai
  const t = await jusqua('Tableau', trouver('tableau.html'));
  suivre(t, 'tableau');
  await jusqua('Joueurs du tableau', () => t.evaluate(() => document.querySelectorAll('.joueur').length === 10));
  await pause(1000);
  ecran('00-tableau-ecran');
  await t.screenshot({ path: `${sortie}/00-tableau.png` });
  mesures.tableau = await t.evaluate(() => ({ taille: [innerWidth, innerHeight], mode: document.querySelector('.mode')?.textContent, soins: document.querySelectorAll('.soin').length, deborde: document.documentElement.scrollWidth > innerWidth || [...document.querySelectorAll('.joueur')].some((x) => x.scrollWidth > x.clientWidth + 1) }));
  if (mesures.tableau.mode !== 'Classée solo/duo') erreurs.push('tableau : mode de jeu absent');
  // Fiche d'un adversaire : ses manches s'affichent
  await t.evaluate(() => document.querySelector('.joueur[data-pseudo="Essai_6"]').click());
  await pause(700);
  await t.screenshot({ path: `${sortie}/00-tableau-fiche.png` });
  mesures.fiche = await t.evaluate(() => document.querySelectorAll('#fiche:not([hidden]) .ses-manches > div').length);
  if (mesures.fiche !== 2) erreurs.push('tableau : fiche du joueur incomplète');

  // Tracker en jeu : l'onglet, les 10 joueurs, puis retour au scoreboard
  await t.evaluate(() => document.querySelector('[data-vue="tracker"]').click());
  await pause(900);
  await t.screenshot({ path: `${sortie}/00-tableau-tracker.png` });
  mesures.tracker = await t.evaluate(async () => ({ joueurs: document.querySelectorAll('.suivi[data-pseudo]').length, vue: await window.__TAURI__.core.invoke('tableau_vue', { vue: null }) }));
  if (mesures.tracker.joueurs !== 10 || mesures.tracker.vue !== 'tracker') erreurs.push('tableau : vue du tracker incomplète');

  await essaiPont();

  // Tauri enlève « index.html » de l'adresse
  const p = await jusqua('Fenêtre principale', async () => (await nav.pages()).find((x) => /^https?:\/\/tauri\.localhost\/(index\.html)?([?#]|$)/.test(x.url())));
  suivre(p, 'app');
  await jusqua('Menu', () => p.evaluate(() => !!document.querySelector('button[data-page]') && document.querySelector('#splash')?.classList.contains('fini') !== false));
  mesures.ouverture_ms = Date.now() - debut;
  await pause(1500);
  await p.screenshot({ path: `${sortie}/01-premiere-ouverture.png` });
  await p.evaluate(() => document.querySelectorAll('.fenetre').forEach((f) => (f.hidden = true)));
  const pages = await p.evaluate(() => [...new Set([...document.querySelectorAll('button[data-page]')].map((b) => b.dataset.page))]);
  mesures.pages = {};
  for (const [i, nom] of pages.entries()) {
    await p.evaluate((n) => document.querySelector(`button[data-page="${n}"]`).click(), nom);
    await pause(nom === 'accueil' ? 6000 : 3000);
    await p.screenshot({ path: `${sortie}/${String(i + 2).padStart(2, '0')}-${nom}.png` });
    mesures.pages[nom] = await p.evaluate((n) => { const z = document.querySelector(`#page-${n}`); return { visible: !!z && z.offsetHeight > 0, deborde: document.documentElement.scrollWidth > innerWidth + 1 }; }, nom);
    if (!mesures.pages[nom].visible) erreurs.push(`page ${nom} invisible`);
  }
  await essaiRounds(p);
  // Ce que l'app a noté elle-même : commandes en échec, lentes ou sans réponse, et le diagnostic à copier
  mesures.commandes = await p.evaluate(async () => { const { suivi } = await import('./diagnostic.js'); return { erreurs: suivi.erreurs.map((e) => e.texte), lentes: suivi.lentes(), perdues: suivi.perdues() }; });
  mesures.moteur = await p.evaluate(() => window.__TAURI__.core.invoke('diagnostic_moteur'));
  if (!mesures.moteur?.version || mesures.moteur.plantages.length) erreurs.push('diagnostic : moteur muet ou plantage noté');
  await p.evaluate(() => document.querySelector('#btn-diagnostic').click());
  await pause(1500);
  mesures.messages = await p.evaluate(() => [...document.querySelectorAll('.toast, #toast')].map((t) => t.textContent.trim()).filter(Boolean));
  ecran('99-ecran');
  mesures.fenetre_ouverte = poids(10);
  await jusqua('Fermeture du tableau', async () => !(await trouver('tableau.html')()), 40000);
  // Clic molette : le tableau a pris le premier plan, puis l'a rendu
  mesures.souris = sortieApp.match(/ESSAI souris (.*)/)?.[1] || 'absente';
  if (!/prise=true rendue=true/.test(mesures.souris)) erreurs.push(`tableau : souris ${mesures.souris}`);
  // Fenêtre fermée : l'app reste près de l'horloge et ne doit presque rien prendre
  ps(`(Get-Process -Id ${app.pid}).CloseMainWindow()`);
  await pause(15000);
  mesures.fenetre_fermee = poids(20);
  if (mesures.fenetre_fermee.mo > 60 || mesures.fenetre_fermee.cpu > 1) erreurs.push('trop lourde une fois fermée');
} catch (e) {
  erreurs.push(e.message);
  try { ecran('98-echec'); } catch {}
}
mesures.erreurs = erreurs;
writeFileSync(`${sortie}/essai.json`, JSON.stringify(mesures, null, 1));
console.log(JSON.stringify(mesures, null, 1));
fini = true;
app.kill();
process.exit(erreurs.length ? 1 : 0);
