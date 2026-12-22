// FPS Cagoule, l'app d'où vient R6 Cagoule. Deux choses ici :
// - au premier lancement, ses données R6 et clips sont copiées (rien n'est effacé ni modifié de son côté) ;
// - tant qu'une version d'avant la séparation (0.37 et moins) enregistre aussi les parties, R6 Cagoule se met
//   en pause : les deux apps feraient chaque clip en double et se disputeraient la touche des clips et Ctrl+X.

use crate::config::{Donnees, Stockage};
use crate::systeme::Processus;
use serde::Serialize;
use serde_json::Value;
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use std::time::{Duration, Instant};

const IDENTIFIANT: &str = "ch.lucas-chvnn.fps-cagoule";
const EXE: &str = "fps-cagoule.exe";
/// Copie de config.json faite par FPS Cagoule 0.38 avant d'en retirer les réglages des clips et de R6
const AVANT_SEPARATION: &str = "avant-separation.json";
/// Première version de FPS Cagoule sans clips ni R6
const SEPAREE: (u32, u32) = (0, 38);

/// Petits fichiers repris tels quels
const FICHIERS: [&str; 6] = ["rencontres.json", "lieux-r6.json", "ubisoft-saisons.json", "ubisoft-pics.json", "clips-favoris.json", "clips-en-attente.json"];
/// Dossiers repris (repères et fiches des clips, miniatures, jaquettes)
const DOSSIERS: [&str; 3] = ["clips-infos", "miniatures", "images"];

fn dossier(le_mien: &Path) -> Option<PathBuf> {
    let d = le_mien.parent()?.join(IDENTIFIANT);
    (d.join("config.json").is_file() || d.join(AVANT_SEPARATION).is_file()).then_some(d)
}

/// Copie sous un nom provisoire puis renommage : jamais de fichier à moitié copié, jamais d'écrasement
fn copier(source: &Path, cible: &Path) -> bool {
    if cible.exists() || !source.is_file() {
        return false;
    }
    let provisoire = cible.with_extension("copie");
    let ok = fs::copy(source, &provisoire).is_ok() && fs::rename(&provisoire, cible).is_ok();
    if !ok {
        let _ = fs::remove_file(&provisoire);
    }
    ok
}

/// Réglages de FPS Cagoule vus par R6 Cagoule : les champs communs, le reste est ignoré
fn convertir(texte: &str) -> Option<Donnees> {
    let mut d: Donnees = serde_json::from_str(texte).ok()?;
    // Les deux apps écraseraient la même sauvegarde sur le serveur
    d.reglages.sauvegarde_code = None;
    // FPS Cagoule enregistrait tous les jeux de la liste : on garde ce comportement
    d.reglages.autres_jeux = true;
    d.reglages.assistant_fait = true;
    d.reprise = Some(false);
    Some(d)
}

/// Premier lancement : copie des données de FPS Cagoule. Vrai si quelque chose a été repris.
pub fn reprendre(le_mien: &Path) -> bool {
    if le_mien.join("config.json").exists() {
        return false;
    }
    let Some(source) = dossier(le_mien) else { return false };
    let lire = |nom: &str| fs::read_to_string(source.join(nom)).ok().and_then(|t| convertir(&t));
    let Some(donnees) = lire(AVANT_SEPARATION).or_else(|| lire("config.json")).or_else(|| lire("config.json.bak")) else { return false };
    if fs::create_dir_all(le_mien).is_err() {
        return false;
    }
    for f in FICHIERS {
        copier(&source.join(f), &le_mien.join(f));
    }
    for d in DOSSIERS {
        let Ok(l) = fs::read_dir(source.join(d)) else { continue };
        let cible = le_mien.join(d);
        let _ = fs::create_dir_all(&cible);
        for e in l.flatten() {
            copier(&e.path(), &cible.join(e.file_name()));
        }
    }
    // Les réglages en dernier : si la copie est coupée avant, elle recommence au prochain lancement
    let stock = Stockage::ouvrir(le_mien.to_path_buf());
    *stock.donnees.lock().unwrap() = donnees;
    stock.sauver();
    true
}

/// L'enregistreur (FFmpeg, plus de 100 Mo) déjà téléchargé par FPS Cagoule
pub fn reprendre_ffmpeg(stock: &Stockage) {
    let Some(source) = dossier(stock.dossier()) else { return };
    let cible = crate::clips::ffmpeg(stock);
    if let Some(d) = cible.parent() {
        let _ = fs::create_dir_all(d);
    }
    copier(&source.join("outils").join("ffmpeg.exe"), &cible);
}

fn version(texte: &str) -> Option<(u32, u32)> {
    let mut m = texte.trim().split('.').map(|n| n.parse::<u32>().ok());
    Some((m.next()??, m.next()??))
}

/// Version de FPS Cagoule installée, écrite par son installateur
fn version_installee() -> Option<String> {
    use winreg::enums::{HKEY_CURRENT_USER, KEY_READ};
    winreg::RegKey::predef(HKEY_CURRENT_USER)
        .open_subkey_with_flags(r"Software\Microsoft\Windows\CurrentVersion\Uninstall\FPS Cagoule", KEY_READ)
        .and_then(|k| k.get_value::<String, _>("DisplayVersion"))
        .ok()
}

/// Cette version de FPS Cagoule enregistre-t-elle les parties, ou suit-elle R6, avec ces réglages ?
fn gene(version_lue: Option<&str>, config: &Value) -> bool {
    // Version inconnue : on se fie aux réglages
    if version_lue.and_then(version).is_some_and(|v| v >= SEPAREE) {
        return false;
    }
    ["clips", "tableau_r6", "degats_fin_manche"].iter().any(|c| config["reglages"][c].as_bool() == Some(true))
}

#[derive(Serialize, Clone, PartialEq)]
pub struct Conflit {
    pub version: Option<String>,
}

/// FPS Cagoule tourne et fait le même travail que nous (relu au plus toutes les 30 s)
pub fn conflit(le_mien: &Path, procs: &[Processus]) -> Option<Conflit> {
    static VU: Mutex<Option<(Instant, u32, Option<Conflit>)>> = Mutex::new(None);
    let pid = procs.iter().find(|p| p.nom.eq_ignore_ascii_case(EXE))?.pid;
    let mut vu = VU.lock().unwrap();
    if let Some((quand, p, c)) = vu.as_ref() {
        if *p == pid && quand.elapsed() < Duration::from_secs(30) {
            return c.clone();
        }
    }
    let config = dossier(le_mien).and_then(|d| fs::read_to_string(d.join("config.json")).ok()).and_then(|t| serde_json::from_str(&t).ok()).unwrap_or(Value::Null);
    let v = version_installee();
    let c = gene(v.as_deref(), &config).then_some(Conflit { version: v });
    *vu = Some((Instant::now(), pid, c.clone()));
    c
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reprise_en_copie() {
        let racine = std::env::temp_dir().join(format!("r6-cagoule-reprise-{}", std::process::id()));
        let _ = fs::remove_dir_all(&racine);
        let (avant, apres) = (racine.join(IDENTIFIANT), racine.join("ch.lucas-chvnn.r6-cagoule"));
        fs::create_dir_all(avant.join("clips-infos")).unwrap();
        fs::create_dir_all(avant.join("outils")).unwrap();
        // Un vrai config.json de FPS Cagoule a bien d'autres champs : ils sont ignorés
        let config = r#"{"reglages":{"boost_auto":true,"oc_protection":true,"clips":true,"clips_duree_s":60,"clips_dossier":"X:\\Clips","sauvegarde_code":"ABCD","tableau_r6":true,"pc3d":{"boitier":"noir"}},
            "profils":[{"nom":"Rainbow Six Siege","exes":["RainbowSix.exe"],"actif":true,"boost":true,"resolution":null,"compte_steam":"76561190000000000"}],
            "plan_perso":"x","oc":null,"partages":{"x:\\clips\\a.mp4":"abcdefghij"}}"#;
        fs::write(avant.join("config.json"), config).unwrap();
        fs::write(avant.join("rencontres.json"), "{}").unwrap();
        fs::write(avant.join("clips-infos").join("1.json"), "[]").unwrap();
        fs::write(avant.join("outils").join("ffmpeg.exe"), "MZ").unwrap();

        assert!(reprendre(&apres));
        let stock = Stockage::ouvrir(apres.clone());
        {
            let d = stock.donnees.lock().unwrap();
            assert!(d.reglages.clips && d.reglages.tableau_r6 && d.reglages.autres_jeux);
            assert_eq!(d.reglages.clips_duree_s, 60);
            assert_eq!(d.reglages.clips_dossier.as_deref(), Some("X:\\Clips"));
            assert!(d.reglages.sauvegarde_code.is_none());
            assert_eq!(d.profils[0].compte_steam.as_deref(), Some("76561190000000000"));
            assert_eq!(d.partages.len(), 1);
            assert_eq!(d.reprise, Some(false));
        }
        assert!(apres.join("rencontres.json").is_file() && apres.join("clips-infos").join("1.json").is_file());
        reprendre_ffmpeg(&stock);
        assert!(crate::clips::installe(&stock));
        // Rien n'a bougé de l'autre côté, et la reprise ne se refait pas
        assert_eq!(fs::read_to_string(avant.join("config.json")).unwrap(), config);
        assert!(avant.join("outils").join("ffmpeg.exe").is_file());
        assert!(!reprendre(&apres));
        // FPS Cagoule déjà passé en 0.38 : ses réglages d'avant sont dans la copie, plus dans config.json
        fs::write(avant.join(AVANT_SEPARATION), config).unwrap();
        fs::write(avant.join("config.json"), r#"{"reglages":{"boost_auto":true}}"#).unwrap();
        let encore = racine.join("ch.lucas-chvnn.r6-cagoule-2");
        assert!(reprendre(&encore));
        assert!(Stockage::ouvrir(encore).donnees.lock().unwrap().reglages.clips);
        let _ = fs::remove_dir_all(&racine);
    }

    #[test]
    fn versions_qui_genent() {
        let oui = serde_json::json!({ "reglages": { "clips": true } });
        let non = serde_json::json!({ "reglages": { "clips": false, "tableau_r6": false } });
        assert!(gene(Some("0.37.0"), &oui) && gene(None, &oui));
        assert!(!gene(Some("0.38.0"), &oui) && !gene(Some("1.0.0"), &oui));
        assert!(!gene(Some("0.37.0"), &non) && !gene(None, &Value::Null));
    }
}
