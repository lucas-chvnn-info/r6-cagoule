// Rainbow Six en plein écran : ce que Windows en dit. Les fenêtres de l'app s'y posent sans couper l'image parce que la souris
// les traverse (voir `traverser` dans fenetres.rs). Rien n'est changé, ni dans le jeu ni dans Windows.

/// « Désactiver les optimisations de plein écran » dans les options de compatibilité d'un programme de R6
fn coupees_pour(chemin: &str, options: &str) -> bool {
    let r6 = chemin.rsplit(['\\', '/']).next().is_some_and(|n| n.to_lowercase().starts_with("rainbowsix"));
    r6 && options.split_whitespace().any(|m| m.eq_ignore_ascii_case("DISABLEDXMAXIMIZEDWINDOWEDMODE"))
}

#[cfg(windows)]
mod windows {
    use windows_sys::Win32::UI::Shell::{SHQueryUserNotificationState, QUNS_BUSY, QUNS_RUNNING_D3D_FULL_SCREEN};
    use winreg::{enums::HKEY_CURRENT_USER, RegKey};

    fn etat_ecran() -> i32 {
        let mut etat = 0;
        unsafe { SHQueryUserNotificationState(&mut etat) };
        etat
    }

    /// Un jeu possède l'écran en ce moment (plein écran exclusif Direct3D)
    pub fn exclusif() -> bool {
        etat_ecran() == QUNS_RUNNING_D3D_FULL_SCREEN
    }

    /// Un programme tient tout l'écran, exclusif ou non
    pub fn occupe() -> bool {
        matches!(etat_ecran(), QUNS_RUNNING_D3D_FULL_SCREEN | QUNS_BUSY)
    }

    /// Optimisations du plein écran coupées dans Windows, pour tous les jeux ou pour R6 (noté au journal)
    pub fn coupees() -> bool {
        let cle = |chemin: &str| RegKey::predef(HKEY_CURRENT_USER).open_subkey(chemin).ok();
        let general = cle(r"System\GameConfigStore").is_some_and(|c| {
            let v = |n: &str| c.get_value::<u32, _>(n).unwrap_or(0);
            v("GameDVR_FSEBehaviorMode") == 2 && v("GameDVR_HonorUserFSEBehaviorMode") == 1
        });
        general
            || cle(r"Software\Microsoft\Windows NT\CurrentVersion\AppCompatFlags\Layers")
                .is_some_and(|c| c.enum_values().flatten().any(|(n, _)| c.get_value::<String, _>(&n).is_ok_and(|o| super::coupees_pour(&n, &o))))
    }
}
#[cfg(windows)]
pub use windows::{coupees, exclusif, occupe};

#[cfg(test)]
mod tests {
    use super::coupees_pour;

    #[test]
    fn coupure_de_r6_seulement() {
        let r6 = r"C:\Jeux\Tom Clancy's Rainbow Six Siege\RainbowSix_DX12.exe";
        assert!(coupees_pour(r6, "~ RUNASADMIN DISABLEDXMAXIMIZEDWINDOWEDMODE"));
        assert!(!coupees_pour(r6, "~ RUNASADMIN"));
        assert!(!coupees_pour(r"C:\RainbowSix\autre.exe", "~ DISABLEDXMAXIMIZEDWINDOWEDMODE"));
    }
}
