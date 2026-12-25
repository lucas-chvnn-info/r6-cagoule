// Affichage de Rainbow Six : en plein écran exclusif, le jeu possède l'écran et aucune fenêtre ne passe devant sans
// couper l'image. En « sans bordure », le tableau s'affiche par-dessus. R6 Cagoule ne touche jamais au jeu lui-même :
// il lit ce réglage dans GameSettings.ini, et le change seulement si on le demande.

use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};

/// Valeurs de `WindowMode`
const PLEIN_ECRAN: &str = "0";
const SANS_BORDURE: &str = "2";

/// Sans bordure demandé pendant une partie : le jeu réécrit son fichier, on attend donc qu'il soit fermé
static A_REGLER: AtomicBool = AtomicBool::new(false);

/// Valeur de `WindowMode` : sa position dans le texte et ce qu'elle contient
fn valeur(ini: &str) -> Option<(std::ops::Range<usize>, &str)> {
    let mut debut = 0;
    for ligne in ini.split_inclusive('\n') {
        if let Some((cle, reste)) = ligne.split_once('=') {
            if cle.trim().eq_ignore_ascii_case("WindowMode") {
                let v = reste.split(';').next().unwrap_or("");
                let (avant, net) = (v.len() - v.trim_start().len(), v.trim());
                let i = debut + cle.len() + 1 + avant;
                return Some((i..i + net.len(), net));
            }
        }
        debut += ligne.len();
    }
    None
}

/// Le même fichier en « sans bordure » ; None si le réglage n'y est pas ou n'a pas la forme connue
pub fn sans_bordure(ini: &str) -> Option<String> {
    let (ou, v) = valeur(ini)?;
    matches!(v, "0" | "1" | "2").then(|| format!("{}{SANS_BORDURE}{}", &ini[..ou.start], &ini[ou.end..]))
}

/// Fichiers de réglages de R6, un par compte Ubisoft, le dernier utilisé d'abord
pub fn fichiers(documents: &Path) -> Vec<PathBuf> {
    let racine = documents.join("My Games").join("Rainbow Six - Siege");
    let mut l: Vec<_> = std::fs::read_dir(racine)
        .into_iter()
        .flatten()
        .flatten()
        .map(|e| e.path().join("GameSettings.ini"))
        .filter_map(|f| Some((std::fs::metadata(&f).ok()?.modified().ok()?, f)))
        .collect();
    l.sort_by(|a, b| b.0.cmp(&a.0));
    l.into_iter().map(|x| x.1).collect()
}

/// Le compte utilisé en dernier joue en plein écran exclusif
pub fn en_plein_ecran(documents: &Path) -> bool {
    fichiers(documents).first().and_then(|f| std::fs::read_to_string(f).ok()).is_some_and(|t| valeur(&t).is_some_and(|(_, v)| v == PLEIN_ECRAN))
}

/// Passe tous les comptes en « sans bordure ». Le premier fichier d'origine est gardé à côté.
pub fn regler(documents: &Path) -> Result<(), String> {
    const A_LA_MAIN: &str = "Réglage introuvable. Change-le dans R6 : Options → Affichage → Mode d'affichage → Sans bordure.";
    let mut faits = 0;
    for f in fichiers(documents) {
        let Some((texte, neuf)) = std::fs::read_to_string(&f).ok().and_then(|t| sans_bordure(&t).map(|n| (t, n))) else { continue };
        if texte != neuf {
            let copie = f.with_file_name("GameSettings.avant-r6-cagoule.ini");
            if !copie.exists() {
                std::fs::copy(&f, &copie).map_err(|e| format!("Copie de secours impossible : {e}"))?;
            }
            std::fs::write(&f, &neuf).map_err(|e| format!("Fichier de réglages de R6 protégé ({e}). Change-le dans le jeu : Options → Affichage."))?;
        }
        faits += 1;
    }
    if faits == 0 { Err(A_LA_MAIN.into()) } else { Ok(()) }
}

pub fn demander() {
    A_REGLER.store(true, Ordering::SeqCst);
}

/// À la fermeture du jeu : vrai si le changement avait été demandé
pub fn demande() -> bool {
    A_REGLER.swap(false, Ordering::SeqCst)
}

/// Un jeu possède l'écran en ce moment (plein écran exclusif Direct3D)
#[cfg(windows)]
pub fn exclusif() -> bool {
    use windows_sys::Win32::UI::Shell::{SHQueryUserNotificationState, QUNS_RUNNING_D3D_FULL_SCREEN};
    let mut etat = 0;
    unsafe { SHQueryUserNotificationState(&mut etat) == 0 && etat == QUNS_RUNNING_D3D_FULL_SCREEN }
}

#[cfg(test)]
mod tests {
    use super::*;

    const INI: &str = "[DISPLAY_SETTINGS]\r\n;WindowMode => 0 fullscreen / 1 windowed / 2 borderless\r\nResolutionWidth=1920\r\nWindowMode=0\r\nVSync=0\r\n";

    #[test]
    fn seul_le_mode_change() {
        assert_eq!(sans_bordure(INI).unwrap(), INI.replace("WindowMode=0", "WindowMode=2"));
        assert_eq!(sans_bordure("WindowMode = 1 ; note\n").unwrap(), "WindowMode = 2 ; note\n");
        assert_eq!(sans_bordure("WindowMode=2").unwrap(), "WindowMode=2");
        assert!(sans_bordure("InitialWindowMode=0\nVSync=0\n").is_none());
        assert!(sans_bordure("WindowMode=\nVSync=0\n").is_none());
        assert!(sans_bordure("WindowMode=plein\n").is_none());
    }

    #[test]
    fn tous_les_comptes_avec_copie() {
        let d = std::env::temp_dir().join(format!("r6-plein-ecran-{}", std::process::id()));
        let compte = |n: &str| d.join("My Games").join("Rainbow Six - Siege").join(n);
        for n in ["a", "b"] {
            std::fs::create_dir_all(compte(n)).unwrap();
            std::fs::write(compte(n).join("GameSettings.ini"), INI).unwrap();
        }
        assert!(en_plein_ecran(&d));
        regler(&d).unwrap();
        regler(&d).unwrap();
        assert!(!en_plein_ecran(&d));
        for n in ["a", "b"] {
            assert!(std::fs::read_to_string(compte(n).join("GameSettings.ini")).unwrap().contains("WindowMode=2\r\n"));
            assert_eq!(std::fs::read_to_string(compte(n).join("GameSettings.avant-r6-cagoule.ini")).unwrap(), INI);
        }
        std::fs::remove_dir_all(&d).unwrap();
        assert!(!en_plein_ecran(&d) && regler(&d).is_err());
    }
}
