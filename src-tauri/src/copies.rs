// Copies de clips sur ce PC, quand le dossier des clips est sur un serveur : tes favoris et les plus récents se lancent
// sans attendre le réseau. L'original reste où il est ; ici, on ne touche qu'aux fichiers de « clips-copies ».
use crate::config::Stockage;
use std::fs;
use std::io::{Read, Write};
use std::path::{Path, PathBuf};
use std::time::{Duration, SystemTime, UNIX_EPOCH};

const GO: u64 = 1 << 30;
/// Toujours laissés libres sur le disque
const RESERVE: u64 = 15 * GO;

pub fn dossier(stock: &Stockage) -> PathBuf {
    stock.dossier().join("clips-copies")
}

/// Dossier sur un serveur : \\serveur\…, ou lecteur réseau (Z:)
pub fn distant(d: &Path) -> bool {
    use std::path::{Component, Prefix};
    let Some(Component::Prefix(p)) = d.components().next() else { return false };
    match p.kind() {
        Prefix::UNC(..) | Prefix::VerbatimUNC(..) => true,
        Prefix::Disk(l) | Prefix::VerbatimDisk(l) => {
            let racine = [l as u16, b':' as u16, b'\\' as u16, 0];
            unsafe { windows_sys::Win32::Storage::FileSystem::GetDriveTypeW(racine.as_ptr()) == 4 }
        }
        _ => false,
    }
}

fn secondes(t: SystemTime) -> u64 {
    t.duration_since(UNIX_EPOCH).map_or(0, |d| d.as_secs())
}

/// La copie est bien celle de ce clip : même taille, même date (un clip raccourci change des deux)
fn bonne(copie: &Path, octets: u64, date: u64) -> bool {
    fs::metadata(copie).is_ok_and(|m| m.len() == octets && m.modified().is_ok_and(|t| secondes(t).abs_diff(date) <= 2))
}

/// Copie à lire à la place de ce clip, sans rien demander au serveur
pub fn lecture(stock: &Stockage, clip: &str, octets: u64, date: u64) -> Option<String> {
    let c = dossier(stock).join(crate::clips::cle_clip(Path::new(clip), "mp4"));
    bonne(&c, octets, date).then(|| c.to_string_lossy().into_owned())
}

pub fn oublier(stock: &Stockage, clip: &Path) {
    let _ = fs::remove_file(dossier(stock).join(crate::clips::cle_clip(clip, "mp4")));
}

/// Place prise par les copies (octets)
pub fn place(stock: &Stockage) -> u64 {
    fs::read_dir(dossier(stock)).into_iter().flatten().flatten().filter_map(|e| e.metadata().ok()).map(|m| m.len()).sum()
}

/// Clips à garder ici : les favoris d'abord, puis les plus récents, tant qu'ils tiennent. `clips` : (octets, date, favori)
fn choisir(clips: &[(u64, u64, bool)], limite: u64) -> Vec<usize> {
    let mut ordre: Vec<usize> = (0..clips.len()).collect();
    ordre.sort_by_key(|&i| (!clips[i].2, std::cmp::Reverse(clips[i].1)));
    let mut reste = limite;
    ordre.retain(|&i| {
        let tient = clips[i].0 > 0 && clips[i].0 <= reste;
        reste -= if tient { clips[i].0 } else { 0 };
        tient
    });
    ordre
}

/// Copie par petits bouts, pour s'arrêter dès qu'un jeu démarre. Rien de visible tant que ce n'est pas fini.
fn copier(source: &Path, cible: &Path, date: SystemTime, continuer: &dyn Fn() -> bool) -> std::io::Result<bool> {
    let provisoire = cible.with_extension("partiel");
    let resultat = (|| {
        let (mut de, mut vers) = (fs::File::open(source)?, fs::File::create(&provisoire)?);
        let mut bout = vec![0u8; 1 << 20];
        loop {
            if !continuer() {
                return Ok(false);
            }
            let n = de.read(&mut bout)?;
            if n == 0 {
                break;
            }
            vers.write_all(&bout[..n])?;
            std::thread::sleep(Duration::from_millis(5));
        }
        vers.set_modified(date)?;
        drop(vers);
        fs::rename(&provisoire, cible)?;
        Ok(true)
    })();
    if !matches!(resultat, Ok(true)) {
        let _ = fs::remove_file(&provisoire);
    }
    resultat
}

/// Range les copies : retire celles en trop, puis ajoute celles qui manquent
pub fn synchroniser(stock: &Stockage, continuer: &dyn Fn() -> bool) {
    let (d, limite) = (dossier(stock), stock.donnees.lock().unwrap().reglages.clips_copies_go as u64 * GO);
    let source = crate::clips::dossier_clips(stock);
    let clips = if limite > 0 && distant(&source) { crate::clips::pour_copies(stock, &source) } else { vec![] };
    // Serveur injoignable : les copies restent, elles servent justement à ça
    if limite > 0 && distant(&source) && clips.is_empty() {
        return;
    }
    if !d.is_dir() && (clips.is_empty() || fs::create_dir_all(&d).is_err()) {
        return;
    }
    let libre = crate::clips::place_libre(&d).unwrap_or(0) + place(stock);
    let gardes = choisir(&clips.iter().map(|c| (c.octets, secondes(c.date), c.favori)).collect::<Vec<_>>(), limite.min(libre.saturating_sub(RESERVE)));
    let voulus: Vec<(PathBuf, usize)> = gardes.into_iter().map(|i| (d.join(crate::clips::cle_clip(&clips[i].chemin, "mp4")), i)).collect();
    for e in fs::read_dir(&d).into_iter().flatten().flatten() {
        let p = e.path();
        let nous = p.extension().is_some_and(|x| x == "mp4" || x == "partiel");
        if nous && !voulus.iter().any(|(v, i)| *v == p && bonne(v, clips[*i].octets, secondes(clips[*i].date))) {
            let _ = fs::remove_file(p);
        }
    }
    for (cible, i) in voulus {
        if !continuer() {
            return;
        }
        // Serveur coupé en route : on reprendra au prochain passage
        if !cible.is_file() && copier(&clips[i].chemin, &cible, clips[i].date, continuer).is_err() {
            return;
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn favoris_puis_recents_dans_la_limite() {
        let c = [(4, 100, false), (3, 90, false), (5, 10, true), (2, 80, false), (0, 200, false)];
        assert_eq!(choisir(&c, 11), vec![2, 0, 3]);
        assert_eq!(choisir(&c, 100), vec![2, 0, 1, 3]);
        assert!(choisir(&c, 0).is_empty());
    }

    #[test]
    fn copie_datee_arretable_et_reconnue() {
        let d = std::env::temp_dir().join(format!("copies-{}", std::process::id()));
        fs::create_dir_all(&d).unwrap();
        let (a, b) = (d.join("a.mp4"), d.join("b.mp4"));
        fs::write(&a, vec![7u8; 3 << 20]).unwrap();
        let date = UNIX_EPOCH + Duration::from_secs(1_790_000_000);
        assert!(!copier(&a, &b, date, &|| false).unwrap());
        assert!(!b.exists() && !d.join("b.partiel").exists());
        assert!(copier(&a, &b, date, &|| true).unwrap());
        assert!(bonne(&b, 3 << 20, 1_790_000_000));
        assert!(!bonne(&b, 3 << 20, 1_790_000_100) && !bonne(&b, 5, 1_790_000_000));
        assert!(!distant(&d) && distant(Path::new(r"\\serveur\partage\Clips")));
        fs::remove_dir_all(&d).unwrap();
    }
}
