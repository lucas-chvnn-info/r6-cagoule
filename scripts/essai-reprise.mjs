// Passage de FPS Cagoule à R6 Cagoule sur un vrai Windows, avec les versions publiées :
// ancien FPS Cagoule utilisé depuis des semaines, R6 Cagoule installé par-dessus, puis FPS Cagoule mis à jour, dans les deux ordres.
// node scripts/essai-reprise.mjs <ancien FPS Cagoule> <FPS Cagoule d'aujourd'hui> <R6 Cagoule> <dossier des captures>
import { spawn, execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, renameSync, utimesSync, writeFileSync } from 'node:fs';
import puppeteer from 'puppeteer-core';

const [ancien, recent, r6, sortie] = process.argv.slice(2), mesures = {}, erreurs = [];
const { LOCALAPPDATA, APPDATA } = process.env;
const FPS = { nom: 'fps-cagoule', exe: `${LOCALAPPDATA}\\FPS Cagoule\\fps-cagoule.exe`, dossier: `${APPDATA}\\ch.lucas-chvnn.fps-cagoule`, port: 9333 };
const R6 = { nom: 'r6-cagoule', exe: `${LOCALAPPDATA}\\R6 Cagoule\\r6-cagoule.exe`, dossier: `${APPDATA}\\ch.lucas-chvnn.r6-cagoule`, port: 9334 };
const pause = (ms) => new Promise((ok) => setTimeout(ok, ms));
const ps = (s) => execFileSync('powershell', ['-NoProfile', '-Command', s]).toString().trim();
const ecran = (nom) => ps(`Add-Type -AssemblyName System.Windows.Forms, System.Drawing
$b = [System.Windows.Forms.Screen]::PrimaryScreen.Bounds; $i = New-Object System.Drawing.Bitmap $b.Width, $b.Height
[System.Drawing.Graphics]::FromImage($i).CopyFromScreen($b.Location, [System.Drawing.Point]::Empty, $b.Size); $i.Save('${sortie}\\${nom}.png')`);
// Machine d'essai seulement : WebView2 lit le port de pilotage dans la stratégie de la machine
for (const a of [FPS, R6]) ps(`$c = 'HKLM:\\Software\\Policies\\Microsoft\\Edge\\WebView2\\AdditionalBrowserArguments'; if (!(Test-Path $c)) { New-Item -Force $c | Out-Null }; Set-ItemProperty $c -Name '${a.nom}.exe' -Value '--remote-debugging-port=${a.port}'`);
const ouvrir = (a) => spawn(a.exe, [], { detached: true, stdio: 'ignore' }).unref();
const fermer = async (a) => { ps(`Stop-Process -Name ${a.nom} -Force -ErrorAction SilentlyContinue; exit 0`); await pause(3000); };
const installer = async (fichier, a) => { execFileSync(fichier, ['/S']); await jusqua(`Installation de ${a.nom}`, () => existsSync(a.exe)); };
async function jusqua(quoi, essai, ms = 60000) {
  for (const fin = Date.now() + ms; Date.now() < fin; await pause(500)) { const r = await (async () => essai())().catch(() => null); if (r) return r; }
  throw new Error(`${quoi} : rien au bout de ${ms / 1000} s`);
}
const page = (a) => jusqua(`Fenêtre de ${a.nom}`, async () => {
  const nav = await puppeteer.connect({ browserURL: `http://127.0.0.1:${a.port}`, defaultViewport: null });
  const p = (await nav.pages()).find((x) => /^https?:\/\/tauri\.localhost\/(index\.html)?([?#]|$)/.test(x.url()));
  return p && await p.evaluate(() => !!window.__TAURI__?.core && !!document.querySelector('button[data-page]')) ? p : null;
}, 90000);
const appeler = (p, nom, args) => p.evaluate((n, a) => window.__TAURI__.core.invoke(n, a), nom, args);
const lire = (a, nom) => { try { return JSON.parse(readFileSync(`${a.dossier}\\${nom}`, 'utf8')); } catch { return null; } };

const PARTIES = 14, PROFIL = '11111111-2222-3333-4444-555555555555', CLIPS = 'C:\\Mes clips';
const veut = { clips: true, clips_duree_s: 60, clips_auto: true, clips_auto_kills: [3, 4, 5], clips_dossier: CLIPS, tracker_r6: true, tableau_r6: true, degats_fin_manche: true };

/** Ce que R6 Cagoule doit avoir repris */
async function controler(p, quand, conflitVoulu) {
  const etat = await appeler(p, 'etat_app'), r = await appeler(p, 'reglages_get'), profils = await appeler(p, 'profils_get'), clips = await appeler(p, 'clips_liste');
  const comptes = await appeler(p, 'r6_comptes'), histo = await appeler(p, 'r6_historique', { profil: PROFIL });
  const dit = (x) => erreurs.push(`${quand} : ${x}`);
  for (const [k, v] of Object.entries(veut)) if (JSON.stringify(r[k]) !== JSON.stringify(v)) dit(`réglage ${k} : ${JSON.stringify(r[k])}`);
  if (r.sauvegarde_code) dit('code de sauvegarde repris : les deux apps écriraient au même endroit');
  if (!profils.some((x) => x.nom === 'Jeu à moi')) dit('jeu ajouté perdu');
  if (comptes.length !== 1 || comptes[0].parties !== PARTIES) dit(`comptes : ${JSON.stringify(comptes)}`);
  if (histo.length !== PARTIES || histo[0].resultat?.kills == null) dit(`historique : ${histo.length} parties`);
  if (clips.length !== 3 || clips.filter((c) => c.favori).length !== 1) dit(`clips : ${clips.length}, favoris : ${clips.filter((c) => c.favori).length}`);
  if (!!etat.conflit !== conflitVoulu) dit(`pause ${etat.conflit ? 'inattendue' : 'absente'}`);
  mesures[quand] = { version: etat.version, conflit: etat.conflit, clips: clips.length, parties: histo.length };
}

mkdirSync(sortie, { recursive: true });
try {
  // 1. L'ancienne app, réglée, avec des clips et des semaines de parties
  await installer(ancien, FPS);
  mkdirSync(FPS.dossier, { recursive: true });
  mkdirSync(CLIPS, { recursive: true });
  const jour = 864e5, maintenant = Date.now();
  writeFileSync(`${FPS.dossier}\\rencontres.json`, JSON.stringify(Array.from({ length: PARTIES }, (_, i) => ({
    partie: `Match-2026-12-${String(i + 1).padStart(2, '0')}_20-00-00-${i}`, date_ms: maintenant - (PARTIES - i) * jour, moi: PROFIL, moi_pseudo: 'Essai', map: i % 2 ? 'Chalet' : 'Bank',
    joueurs: Array.from({ length: 9 }, (_, j) => ({ profil: `profil-${j}`, pseudo: `Joueur_${j}`, avec: j < 4 })),
    resultat: { manches: 6, nous: i % 3 ? 4 : 2, eux: i % 3 ? 2 : 4, kills: 5, morts: 4, assists: 1, degats: 600, score: 3000, operateurs: ['Ash', 'Ash', 'Doc', 'Doc', 'Ace', 'Smoke'] },
  }))));
  for (let i = 0; i < 3; i++) {
    const f = `${CLIPS}\\${i + 2}K · Ash · Bank · Essai ${i}.mp4`;
    writeFileSync(f, Buffer.alloc(200000, i));
    utimesSync(f, new Date(), new Date(maintenant - i * jour));
  }
  ouvrir(FPS);
  let p = await page(FPS);
  mesures.ancienne = (await appeler(p, 'etat_app')).version;
  await appeler(p, 'reglages_set', { reglages: { ...await appeler(p, 'reglages_get'), ...veut, assistant_fait: true, sauvegarde_code: 'ABCDEFGHJKLMNPQR' } });
  const profils = await appeler(p, 'profils_get');
  await appeler(p, 'profils_set', { profils: [...profils, { ...profils[0], nom: 'Jeu à moi', exes: ['jeu-a-moi.exe'] }] });
  await appeler(p, 'clips_favori', { chemin: (await appeler(p, 'clips_liste'))[0].chemin, favori: true });
  await pause(3000);
  const avant = readFileSync(`${FPS.dossier}\\rencontres.json`, 'utf8');

  // 2. R6 Cagoule par-dessus, l'ancienne app encore ouverte : tout est repris, et il se met en pause
  await installer(r6, R6);
  await fermer(R6);
  ouvrir(R6);
  p = await page(R6);
  p.on('pageerror', (e) => erreurs.push(e.message));
  await pause(8000);
  ecran('1-reprise');
  await controler(p, 'ancienne app ouverte', true);
  if (readFileSync(`${FPS.dossier}\\rencontres.json`, 'utf8') !== avant) erreurs.push("les données de l'ancienne app ont changé");
  await p.evaluate(() => { document.querySelectorAll('.fenetre').forEach((f) => (f.hidden = true)); document.querySelector('button[data-page="r6"]').click(); });
  await pause(5000);
  await p.screenshot({ path: `${sortie}\\2-tracker.png` });

  // 3. FPS Cagoule mis à jour : plus de clips de son côté, la pause se lève
  await fermer(FPS);
  await installer(recent, FPS);
  await fermer(FPS);
  ouvrir(FPS);
  await page(FPS);
  await pause(36000);
  await controler(p, 'FPS Cagoule à jour', false);
  mesures.fps = (await appeler(await page(FPS), 'etat_app')).version;
  if (!lire(FPS, 'avant-separation.json')) erreurs.push('copie des anciens réglages absente');

  // 4. L'autre ordre : R6 Cagoule ouvert pour la première fois après la mise à jour de FPS Cagoule
  await fermer(R6);
  renameSync(R6.dossier, `${R6.dossier}-premier`);
  ouvrir(R6);
  p = await page(R6);
  p.on('pageerror', (e) => erreurs.push(e.message));
  await pause(8000);
  ecran('3-autre-ordre');
  await controler(p, 'installé après la mise à jour', false);
} catch (e) {
  erreurs.push(e.message);
  try { ecran('9-echec'); } catch { /* rien à montrer */ }
}
mesures.erreurs = erreurs;
writeFileSync(`${sortie}/essai.json`, JSON.stringify(mesures, null, 1));
console.log(JSON.stringify(mesures, null, 1));
process.exit(erreurs.length ? 1 : 0);
