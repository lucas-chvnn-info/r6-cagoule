// Manches gardées par l'app : ce que dit le replay de chacune (40 Ko), pour toujours.
// R6 efface ses replays au bout de quelques parties ; ici elles servent encore au tracker et aux clips.
// rounds\<partie>\R03.json (trajets, tirs, morts), partie.json (map, score)
use crate::config::Stockage;
use serde_json::{json, Value};
use std::fs;
use std::path::{Path, PathBuf};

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
        let _ = fs::remove_dir_all(&r);
    }
}
