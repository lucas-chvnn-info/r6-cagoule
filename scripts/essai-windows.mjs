// Essai de la vraie app sur un vrai Windows (CI) : elle s'ouvre, chaque page s'affiche sans erreur, le tableau de la partie aussi.
// node scripts/essai-windows.mjs <exe> <dossier des captures>
import { spawn, execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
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
