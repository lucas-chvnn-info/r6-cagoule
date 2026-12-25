// Tableau par-dessus Rainbow Six en plein écran. Windows sait poser une fenêtre sur un jeu en plein écran sans couper
// l'image (« optimisations du plein écran »), sauf si ce réglage de Windows est désactivé : le jeu possède alors l'écran,
// et ouvrir le tableau coupe l'image comme Alt+Tab. On le détecte, et on le remet si on le demande. Rien n'est changé dans le jeu.

/// Réglage de compatibilité d'un programme : « Désactiver les optimisations de plein écran »
const DESACTIVEES: &str = "DISABLEDXMAXIMIZEDWINDOWEDMODE";

/// Options de compatibilité sans la désactivation ; None si elle n'y est pas. Vide = plus aucune option.
fn options_sans(options: &str) -> Option<String> {
    let mots: Vec<&str> = options.split_whitespace().collect();
    let reste: Vec<&str> = mots.iter().copied().filter(|m| !m.eq_ignore_ascii_case(DESACTIVEES)).collect();
    if reste.len() == mots.len() {
        return None;
    }
    // « ~ » seul n'est qu'un début de liste
    Some(if reste == ["~"] { String::new() } else { reste.join(" ") })
}

/// Un des programmes de R6, d'après son chemin complet
fn est_r6(chemin: &str) -> bool {
    chemin.rsplit(['\\', '/']).next().is_some_and(|n| n.to_lowercase().starts_with("rainbowsix"))
}

#[cfg(windows)]
mod windows {
    use super::*;
    use winreg::enums::{HKEY_CURRENT_USER, KEY_READ, KEY_WRITE};
    use winreg::RegKey;

    const JEUX: &str = r"System\GameConfigStore";
    const OPTIONS: &str = r"Software\Microsoft\Windows NT\CurrentVersion\AppCompatFlags\Layers";
    /// Valeurs mises ensemble pour couper les optimisations dans tous les jeux
    const GENERAL: [&str; 4] = ["GameDVR_FSEBehaviorMode", "GameDVR_HonorUserFSEBehaviorMode", "GameDVR_FSEBehavior", "GameDVR_DXGIHonorFSEWindowsCompatible"];

    /// Un jeu possède l'écran en ce moment (plein écran exclusif Direct3D)
    pub fn exclusif() -> bool {
        use windows_sys::Win32::UI::Shell::{SHQueryUserNotificationState, QUNS_RUNNING_D3D_FULL_SCREEN};
        let mut etat = 0;
        unsafe { SHQueryUserNotificationState(&mut etat) == 0 && etat == QUNS_RUNNING_D3D_FULL_SCREEN }
    }

    fn cle(chemin: &str, droits: u32) -> Option<RegKey> {
        RegKey::predef(HKEY_CURRENT_USER).open_subkey_with_flags(chemin, droits).ok()
    }

    fn general() -> bool {
        let Some(c) = cle(JEUX, KEY_READ) else { return false };
        let v = |n: &str| c.get_value::<u32, _>(n).unwrap_or(0);
        v(GENERAL[0]) == 2 && v(GENERAL[1]) == 1
    }

    /// Programmes de R6 où elles sont coupées un par un, et leurs options sans cette coupure
    fn programmes() -> Vec<(String, String)> {
        let Some(c) = cle(OPTIONS, KEY_READ) else { return vec![] };
        c.enum_values().flatten().map(|(n, _)| n).filter(|n| est_r6(n)).filter_map(|n| Some((options_sans(&c.get_value::<String, _>(&n).ok()?)?, n))).map(|(o, n)| (n, o)).collect()
    }

    /// Windows laisse R6 posséder l'écran : le tableau coupe l'image
    pub fn coupees() -> bool {
        general() || !programmes().is_empty()
    }

    /// Remet les optimisations du plein écran pour R6. Renvoie ce qui était réglé avant, pour le journal.
    pub fn remettre() -> Result<String, String> {
        let mut avant = vec![];
        if general() {
            let c = cle(JEUX, KEY_READ | KEY_WRITE).ok_or("Réglage de Windows protégé.")?;
            for n in GENERAL {
                let Ok(v) = c.get_value::<u32, _>(n) else { continue };
                avant.push(format!("{n}={v}"));
                c.set_value(n, &0u32).map_err(|e| format!("Réglage de Windows non changé : {e}"))?;
            }
        }
        for (programme, options) in programmes() {
            let c = cle(OPTIONS, KEY_READ | KEY_WRITE).ok_or("Réglage de Windows protégé.")?;
            let r = if options.is_empty() { c.delete_value(&programme) } else { c.set_value(&programme, &options) };
            r.map_err(|e| format!("Réglage de Windows non changé : {e}"))?;
            avant.push(format!("{} sans optimisations", programme.rsplit('\\').next().unwrap_or("R6")));
        }
        Ok(avant.join(", "))
    }
}
#[cfg(windows)]
pub use windows::{coupees, exclusif, remettre};

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn seule_la_coupure_est_retiree() {
        assert_eq!(options_sans("~ DISABLEDXMAXIMIZEDWINDOWEDMODE").as_deref(), Some(""));
        assert_eq!(options_sans("~ RUNASADMIN DISABLEDXMAXIMIZEDWINDOWEDMODE HIGHDPIAWARE").as_deref(), Some("~ RUNASADMIN HIGHDPIAWARE"));
        assert_eq!(options_sans("~ RUNASADMIN"), None);
        assert_eq!(options_sans(""), None);
    }

    #[test]
    fn programmes_de_r6() {
        assert!(est_r6(r"C:\Jeux\Tom Clancy's Rainbow Six Siege\RainbowSix_DX12.exe"));
        assert!(!est_r6(r"C:\RainbowSix\autre.exe"));
    }
}
