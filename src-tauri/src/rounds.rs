// Manches gardées par l'app : ce que dit le replay de chacune (40 Ko), pour toujours, et sa vidéo si on le veut.
// R6 efface ses replays au bout de quelques parties ; ici elles servent encore au tracker et aux clips.
// rounds\<partie>\R03.json (trajets, tirs, morts), R03.mp4 (vidéo du round), R03.video.json (calage de la vidéo), partie.json (map, score)
use crate::config::Stockage;
use serde_json::{json, Value};
use std::collections::BTreeMap;
use std::fs;
use std::path::{Path, PathBuf};
use std::time::SystemTime;

pub fn racine(stock: &Stockage) -> PathBuf {
    stock.dossier().join("rounds")
}

/// Dossier d'une partie : un nom donné par R6, jamais un chemin
fn dossier(racine: &Path, partie: &str) -> Option<PathBuf> {
    (partie.starts_with("Match-") && partie.bytes().all(|c| c.is_ascii_alphanumeric() || c == b'-' || c == b'_')).then(|| racine.join(partie))
}

fn fichier(racine: &Path, partie: &str, manche: u32, fin: &str) -> Option<PathBuf> {
    Some(dossier(racine, partie)?.join(format!("R{manche:02}{fin}")))
}

fn lire(f: &Path) -> Option<Value> {
    serde_json::from_str(&fs::read_to_string(f).ok()?).ok()
}

/// Écrit à côté puis renomme : une coupure de courant ne laisse pas un fichier à moitié écrit
fn ecrire(f: &Path, v: &impl serde::Serialize) -> bool {
    let provisoire = f.with_extension("tmp");
    let Ok(t) = serde_json::to_string(v) else { return false };
    f.parent().is_some_and(|d| fs::create_dir_all(d).is_ok()) && fs::write(&provisoire, t).is_ok() && fs::rename(&provisoire, f).is_ok()
}

/// Range une manche lue, et ce qu'on sait de sa partie
pub fn ranger(racine: &Path, partie: &str, manche: u32, vue: &impl serde::Serialize, infos: &impl serde::Serialize) -> bool {
    let (Some(f), Some(d)) = (fichier(racine, partie, manche, ".json"), dossier(racine, partie)) else { return false };
    // La dernière manche donne le score de la partie
    if manches(racine, partie).last().is_none_or(|n| *n <= manche) {
        ecrire(&d.join("partie.json"), infos);
    }
    ecrire(&f, vue)
}

/// Gardée, et dans la version actuelle
pub fn connue(racine: &Path, partie: &str, manche: u32) -> bool {
    fichier(racine, partie, manche, ".json").and_then(|f| lire(&f)).is_some_and(|v| v["v"].as_u64() == Some(crate::degats_r6::VERSION_VUE as u64))
}

pub fn vue(racine: &Path, partie: &str, manche: u32) -> Option<Value> {
    lire(&fichier(racine, partie, manche, ".json")?)
}

pub fn infos(racine: &Path, partie: &str) -> Option<Value> {
    lire(&dossier(racine, partie)?.join("partie.json"))
}

pub fn parties(racine: &Path) -> Vec<String> {
    let l = fs::read_dir(racine).into_iter().flatten().flatten().filter(|e| e.path().is_dir());
    l.map(|e| e.file_name().to_string_lossy().to_string()).filter(|n| dossier(racine, n).is_some() && !manches(racine, n).is_empty()).collect()
}

/// Numéros des manches rangées d'une partie, dans l'ordre
pub fn manches(racine: &Path, partie: &str) -> Vec<u32> {
    let Some(d) = dossier(racine, partie) else { return vec![] };
    let mut l: Vec<u32> = fs::read_dir(d)
        .into_iter()
        .flatten()
        .flatten()
        .filter_map(|e| e.file_name().to_string_lossy().strip_prefix('R')?.strip_suffix(".json")?.parse().ok())
        .collect();
    l.sort_unstable();
    l
}

/// Où enregistrer la vidéo d'une manche
pub fn chemin_video(racine: &Path, partie: &str, manche: u32) -> Option<PathBuf> {
    let f = fichier(racine, partie, manche, ".mp4")?;
    fs::create_dir_all(f.parent()?).ok()?;
    Some(f)
}

/// Calage de la vidéo sur la manche. `origine` : secondes réelles de la manche à sa première image.
pub fn noter_video(racine: &Path, partie: &str, manche: u32, origine: f64, pauses: &[(u32, f64)], duree: f64, cale: bool) {
    if let Some(f) = fichier(racine, partie, manche, ".video.json") {
        ecrire(&f, &json!({ "origine": origine, "pauses": pauses, "duree": duree, "cale": cale }));
    }
}

/// Vidéo gardée d'une manche : son chemin et son calage
pub fn video(racine: &Path, partie: &str, manche: u32) -> Option<Value> {
    let f = fichier(racine, partie, manche, ".mp4").filter(|f| f.is_file())?;
    let mut v = lire(&fichier(racine, partie, manche, ".video.json")?)?;
    v["chemin"] = json!(f.to_string_lossy());
    Some(v)
}

/// Parties qui ont des vidéos de rounds, avec leurs manches
pub fn videos_gardees(racine: &Path) -> BTreeMap<String, Vec<u32>> {
    let mut l: BTreeMap<String, Vec<u32>> = BTreeMap::new();
    for (_, _, f) in videos(racine) {
        let partie = f.parent().and_then(|d| d.file_name()).map(|n| n.to_string_lossy().to_string());
        let manche = f.file_stem().and_then(|n| n.to_str()).and_then(|n| n.strip_prefix('R')).and_then(|n| n.parse().ok());
        if let (Some(p), Some(m)) = (partie, manche) {
            // Sans son calage, la vidéo est encore en cours d'écriture
            if f.with_extension("video.json").is_file() {
                l.entry(p).or_default().push(m);
            }
        }
    }
    l.values_mut().for_each(|m| m.sort_unstable());
    l
}

/// Vidéos de rounds rangées, de la plus ancienne à la plus récente : (date, taille, fichier)
fn videos(racine: &Path) -> Vec<(SystemTime, u64, PathBuf)> {
    let mut l: Vec<_> = fs::read_dir(racine)
        .into_iter()
        .flatten()
        .flatten()
        .flat_map(|d| fs::read_dir(d.path()).into_iter().flatten().flatten())
        .filter(|e| e.path().extension().is_some_and(|x| x == "mp4"))
        .filter_map(|e| e.metadata().ok().and_then(|m| Some((m.modified().ok()?, m.len(), e.path()))))
        .collect();
    l.sort();
    l
}

/// (nombre, octets) des vidéos gardées
pub fn place_prise(racine: &Path) -> (usize, u64) {
    let l = videos(racine);
    (l.len(), l.iter().map(|x| x.1).sum())
}

/// Retire les vidéos de rounds les plus anciennes au-delà de `max` octets. Ce que dit le replay reste. Renvoie leur nombre.
pub fn menage(racine: &Path, max: u64) -> usize {
    let l = videos(racine);
    let (mut total, mut n) = (l.iter().map(|x| x.1).sum::<u64>(), 0);
    for (_, taille, f) in l {
        if total <= max {
            break;
        }
        if fs::remove_file(&f).is_ok() {
            let _ = fs::remove_file(f.with_extension("video.json"));
            total -= taille;
            n += 1;
        }
    }
    n
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn manches_gardees() {
        let r = std::env::temp_dir().join(format!("r6-cagoule-rounds-{}", std::process::id()));
        let _ = fs::remove_dir_all(&r);
        let p = "Match-2026-12-24_01-02-03-8020";
        assert!(ranger(&r, p, 2, &json!({ "map": "Oregon" }), &json!({ "nous": 2 })));
        assert!(ranger(&r, p, 1, &json!({ "map": "Oregon" }), &json!({ "nous": 1 })));
        assert_eq!((parties(&r), manches(&r, p)), (vec![p.to_string()], vec![1, 2]));
        // Le score vient de la manche la plus avancée, même rangée avant les autres
        assert_eq!(infos(&r, p).unwrap()["nous"], 2);
        assert_eq!(vue(&r, p, 2).unwrap()["map"], "Oregon");
        assert!(ranger(&r, p, 1, &json!({ "v": crate::degats_r6::VERSION_VUE }), &json!({ "nous": 1 })));
        assert!(connue(&r, p, 1) && !connue(&r, p, 2) && !connue(&r, p, 3));
        // Jamais un chemin
        assert!(!ranger(&r, "Match-/../../x", 1, &json!({}), &json!({})) && vue(&r, "..", 1).is_none());
        // Vidéos : les plus anciennes partent, le reste demeure
        for n in [1, 2] {
            let v = chemin_video(&r, p, n).unwrap();
            fs::write(&v, vec![0u8; 1000]).unwrap();
            noter_video(&r, p, n, -1.5, &[(44, 1.0)], 200.0, true);
            std::thread::sleep(std::time::Duration::from_millis(30));
        }
        assert_eq!((video(&r, p, 1).unwrap()["origine"].as_f64(), place_prise(&r)), (Some(-1.5), (2, 2000)));
        assert_eq!(videos_gardees(&r)[p], vec![1, 2]);
        assert_eq!((menage(&r, 1500), video(&r, p, 1).is_none(), video(&r, p, 2).is_some(), manches(&r, p).len()), (1, true, true, 2));
        let _ = fs::remove_dir_all(&r);
    }
}
