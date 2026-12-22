// Lancement avec Windows : clé Run de l'utilisateur, sans droits administrateur.

use winreg::enums::{HKEY_CURRENT_USER, KEY_READ, KEY_SET_VALUE};
use winreg::RegKey;

const RUN: &str = r"Software\Microsoft\Windows\CurrentVersion\Run";
/// Où le Gestionnaire des tâches note les programmes désactivés (premier octet impair)
const APPROUVE: &str = r"Software\Microsoft\Windows\CurrentVersion\Explorer\StartupApproved\Run";
const NOM: &str = "R6 Cagoule";

fn changer(nom: &str, actif: bool) -> Result<(), String> {
    let (cle, _) = RegKey::predef(HKEY_CURRENT_USER).create_subkey(RUN).map_err(|e| e.to_string())?;
    // Une désactivation faite dans le Gestionnaire des tâches l'emporterait : effacée quand on réactive ici
    if let Ok(k) = RegKey::predef(HKEY_CURRENT_USER).open_subkey_with_flags(APPROUVE, KEY_SET_VALUE) {
        let _ = k.delete_value(nom);
    }
    if actif {
        let exe = std::env::current_exe().map_err(|e| e.to_string())?;
        cle.set_value(nom, &format!("\"{}\" --cache", exe.display())).map_err(|e| e.to_string())
    } else {
        match cle.delete_value(nom) {
            Err(e) if e.kind() != std::io::ErrorKind::NotFound => Err(e.to_string()),
            _ => Ok(()),
        }
    }
}

fn est_actif(nom: &str) -> bool {
    let u = RegKey::predef(HKEY_CURRENT_USER);
    let inscrit = u.open_subkey_with_flags(RUN, KEY_READ).is_ok_and(|k| k.get_value::<String, _>(nom).is_ok());
    let coupe = u.open_subkey_with_flags(APPROUVE, KEY_READ).and_then(|k| k.get_raw_value(nom)).is_ok_and(|v| v.bytes.first().is_some_and(|o| o % 2 == 1));
    inscrit && !coupe
}

pub fn regler(actif: bool) -> Result<(), String> {
    changer(NOM, actif)
}

pub fn actif() -> bool {
    est_actif(NOM)
}

#[cfg(test)]
mod tests {
    #[test]
    fn aller_retour() {
        let nom = "R6CagouleTest";
        super::changer(nom, true).unwrap();
        assert!(super::est_actif(nom));
        super::changer(nom, false).unwrap();
        assert!(!super::est_actif(nom));
        super::changer(nom, false).expect("déjà retiré : pas une erreur");
    }
}
