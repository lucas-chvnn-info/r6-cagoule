// Essai de la vraie app sur un vrai Windows (CI) : elle s'ouvre, chaque page s'affiche sans erreur, le tableau de la partie aussi.
// node scripts/essai-windows.mjs <exe> <dossier des captures>
import { spawn, execFileSync } from 'node:child_process';
import { copyFileSync, mkdirSync, statSync, writeFileSync } from 'node:fs';
import puppeteer from 'puppeteer-core';

const [exe, sortie] = process.argv.slice(2), PORT = 9333, erreurs = [], mesures = {};
const pause = (ms) => new Promise((ok) => setTimeout(ok, ms));
mkdirSync(sortie, { recursive: true });
const debut = Date.now();
const app = spawn(exe, [], {
  env: { ...process.env, R6_CAGOULE_ESSAI_PORT: String(PORT) },
  stdio: 'inherit',
});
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

/** Manche inventée sur Bank, au format gardé par l'app : dix joueurs qui marchent, trois kills */
function mancheEssai(manche) {
  const joueurs = Array.from({ length: 10 }, (_, i) => ({ pseudo: `Essai_${i}`, operateur: ['Ash', 'Doc', 'Ace', 'Mute', 'Thermite', 'Smoke', 'Bandit', 'Twitch', 'Jäger', 'Sledge'][i], equipe: i < 5 ? 0 : 1, p: Array.from({ length: 900 }, (_, k) => [10 + k, Math.round(60 * Math.cos(i + k / 90)) + (i - 5) * 12, Math.round(60 * Math.sin(i + k / 90)), 10, Math.round((i * 57 + k) % 360)]).flat() }));
  const mort = (t, tueur, victime) => ({ t, tueur: `Essai_${tueur}`, victime: `Essai_${victime}`, headshot: t % 2 > 1 });
  return { v: 2, map: 'Bank', manche, moi: 'Essai_0', duree: 90, gagnee: true, chrono: [[0, 45], [45, 180]], joueurs, gadgets: [], morts: [mort(60.4, 0, 6), mort(63.2, 0, 7), mort(80.5, 8, 0)], coups: [{ t: 60.1, tireur: 'Essai_0', victime: 'Essai_6', degats: 60, tete: false }] };
}

/** Parties 3D : une partie gardée, les yeux d'un joueur, un film, la vraie vidéo du round, le résumé */
async function essaiParties(p) {
  const partie = 'Match-2026-12-01_20-00-00-1', dossier = `${process.env.APPDATA}\\ch.lucas-chvnn.r6-cagoule\\rounds\\${partie}`, m = (mesures.parties3d = {});
  const appeler = (nom, a) => p.evaluate((n, x) => window.__TAURI__.core.invoke(n, x), nom, a), clic = (q) => p.evaluate((x) => document.querySelector(x).click(), q);
  const charge = () => jusqua('Lecteur 3D', () => p.evaluate(() => !!document.querySelector('.revoir .v3-canvas') && document.querySelector('.rv-attente').hidden), 40000);
  mkdirSync(dossier, { recursive: true });
  for (const n of [1, 2]) writeFileSync(`${dossier}\\R0${n}.json`, JSON.stringify(mancheEssai(n)));
  writeFileSync(`${dossier}\\partie.json`, JSON.stringify({ mode: 'flex', manches: 2, nous: 4, eux: 1, operateur: 'Ash', map: 'Bank' }));
  await clic('button[data-page="accueil"]');
  await clic('button[data-page="parties"]');
  await jusqua('Partie gardée', () => p.evaluate((x) => document.querySelector(`[data-revoir="${x}"] .pa-score`)?.textContent, partie), 20000);
  const ouvrir = async () => { await clic(`[data-revoir="${partie}"]`); await charge(); await pause(1500); };
  await ouvrir();
  await p.screenshot({ path: `${sortie}/20-partie-3d.png` });
  await clic('.rv-joueur.ennemi');
  await pause(1500);
  await p.screenshot({ path: `${sortie}/21-yeux.png` });
  // Film de la 3D : écrit par la fenêtre, rangé par le moteur
  await clic('.rv-filmer');
  await pause(6000);
  await clic('.rv-filmer');
  const film = await jusqua('Film rangé', async () => (await appeler('clips_liste')).find((c) => c.chemin.includes('Films 3D')), 30000);
  m.film = { fichier: film.chemin.split('\\').pop(), ko: Math.round(statSync(film.chemin).size / 1024) };
  await clic('.rv-fermer');
  // Ce film sert de vidéo du round : elle doit s'ouvrir et mener la 3D
  if (film.chemin.endsWith('.mp4')) {
    copyFileSync(film.chemin, `${dossier}\\R01.mp4`);
    writeFileSync(`${dossier}\\R01.video.json`, JSON.stringify({ origine: 58, pauses: [[45, 1]], duree: 5, cale: true }));
    m.place = await appeler('r6_videos_place');
    await pause(500);
    await ouvrir();
    await clic('.rv-basculer');
    m.video = await jusqua('Vidéo du round', () => p.evaluate(() => { const v = document.querySelector('.rv-video'); return !v.hidden && v.readyState >= 2 && { taille: [v.videoWidth, v.videoHeight], t: v.currentTime, jeu: Number(document.querySelector('.rv-temps input').value) }; }), 15000);
    await pause(1000);
    await p.screenshot({ path: `${sortie}/22-video-du-round.png` });
  } else { erreurs.push('film : pas de MP4 sur Windows'); await ouvrir(); }
  await clic('.rv-resumer');
  m.resume = await jusqua('Résumé', () => p.evaluate(() => document.querySelector('.revoir.resume .rv-legende b')?.textContent), 20000);
  await pause(2500);
  await p.screenshot({ path: `${sortie}/23-resume.png` });
  // « Mes morts » prend la suite du résumé, sans le fermer d'abord
  await clic('.rv-resumer[data-genre="morts"]');
  m.morts = await jusqua('Mes morts', () => p.evaluate(() => document.querySelector('.revoir.resume .rv-resumer.actif[data-genre="morts"]') && document.querySelector('.rv-legende').innerText.includes('Tué par') && document.querySelector('.rv-legende').innerText), 20000);
  await pause(1500);
  await p.screenshot({ path: `${sortie}/24-mes-morts.png` });
  await clic('.rv-fermer');
  await pause(500);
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
  await essaiParties(p);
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
