// Réglages et liste des jeux, stockés en JSON dans %APPDATA%\R6 Cagoule.

use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::Mutex;

#[derive(Clone, Serialize, Deserialize)]
#[serde(default)]
pub struct Reglages {
    /// Fenêtre des dégâts à la fin de chaque manche de Rainbow Six Siege
    pub degats_fin_manche: bool,
    /// Tableau de la partie de Rainbow Six (seulement pendant le jeu), et sa touche : Ctrl+X au départ
    pub tableau_r6: bool,
    pub tableau_touche: Touche,
    /// Deuxième touche : la même fenêtre, ouverte sur le tracker des joueurs (F7 au départ)
    pub tracker_touche: Touche,
    /// Pseudo du compte Ubisoft connecté pour les rangs (les identifiants restent dans Windows)
    pub ubisoft_pseudo: Option<String>,
    /// Tracker R6 : stats Ubisoft des joueurs (tableau, fiche, page Rainbow Six)
    pub tracker_r6: bool,
    /// Serveur des stats Ubisoft (r6-api), utilisé sans compte Ubisoft perso
    pub tracker_serveur: String,
    pub maj_auto: bool,
    /// Assistant de premier lancement terminé ou passé
    pub assistant_fait: bool,
    /// Clips : enregistrement des parties et touche de sauvegarde
    pub clips: bool,
    /// Enregistrer aussi les autres jeux de la liste (sinon seulement Rainbow Six)
    pub autres_jeux: bool,
    /// Durée sauvegardée par la touche (secondes : 30, 60 ou 180)
    pub clips_duree_s: u32,
    pub clips_touche: Touche,
    /// Clips automatiques dans Rainbow Six Siege (2K, 3K, 4K, ACE), lus dans les replays du jeu
    pub clips_auto: bool,
    /// Nombres de kills qui déclenchent un clip automatique (2, 3, 4 ; 5 = ACE ; 1 = exploits : flick ou tir parfait)
    pub clips_auto_kills: Vec<u8>,
    /// Garder la vidéo de chaque manche de R6 ; place au plus, en Go
    pub rounds_video: bool,
    pub rounds_go: u32,
    /// Dossier des clips choisi (dossier réseau possible), sinon Vidéos\FPS Cagoule
    pub clips_dossier: Option<String>,
    /// Copies des clips sur ce PC quand leur dossier est sur un serveur : place au plus (Go), 0 = aucune
    pub clips_copies_go: u32,
    /// Qualité des clips : « standard », « haute » ou « ultra »
    pub clips_qualite: String,
    /// Images par seconde des clips : 60 ou 120
    pub clips_ips: u32,
    /// Partage des clips : dossier publié sur le web (ex. \\serveur\fichiers\Partages) et son adresse publique
    pub partage_dossier: Option<String>,
    pub partage_url: Option<String>,
    /// Webhook d'un salon Discord : chaque nouveau clip partagé y est posté
    pub partage_discord: Option<String>,
    /// Clips auto partagés et postés sur Discord tout seuls (nombres de kills : 2, 3, 4 ; 5 = ACE)
    pub discord_auto_kills: Vec<u8>,
    /// Sons enregistrés, chacun sur sa piste : « pc » (jeu, Discord, musique…), « micro » (« discord » à part : suspendu)
    pub clips_sons: Vec<String>,
    /// Code de sauvegarde : réglages et jeux chiffrés avec ce code et gardés sur le serveur R6 Cagoule
    /// (le serveur ne voit que du texte chiffré ; le code sert à tout récupérer sur un autre PC)
    pub sauvegarde_code: Option<String>,
}

/// Raccourci clavier (modificateurs MOD_ALT 1, MOD_CONTROL 2, MOD_SHIFT 4 ; code de touche virtuelle Windows)
#[derive(Clone, Serialize, Deserialize, PartialEq)]
pub struct Touche {
    pub modificateurs: u32,
    pub vk: u32,
    pub nom: String,
}

impl Touche {
    pub fn meme(&self, autre: &Touche) -> bool {
        (self.modificateurs, self.vk) == (autre.modificateurs, autre.vk)
    }
}

impl Default for Touche {
    fn default() -> Self {
        Self { modificateurs: 0, vk: 0x77, nom: "F8".into() }
    }
}

impl Default for Reglages {
    fn default() -> Self {
        Self { degats_fin_manche: false, tableau_r6: false, tableau_touche: Touche { modificateurs: 2, vk: 0x58, nom: "Ctrl + X".into() }, tracker_touche: Touche { modificateurs: 0, vk: 0x76, nom: "F7".into() }, ubisoft_pseudo: None, tracker_r6: false, tracker_serveur: "https://r6.lucas-chvnn.ch".into(), maj_auto: true, assistant_fait: false, clips: false, autres_jeux: false, clips_duree_s: 30, clips_touche: Touche::default(), clips_auto: true, clips_auto_kills: vec![2, 3, 4, 5], rounds_video: false, rounds_go: 20, clips_dossier: None, clips_copies_go: 5, clips_qualite: "haute".into(), clips_ips: 60, partage_dossier: None, partage_url: None, partage_discord: None, discord_auto_kills: vec![], clips_sons: vec!["pc".into()], sauvegarde_code: None }
    }
}

#[derive(Clone, Serialize, Deserialize)]
#[serde(default)]
pub struct Profil {
    pub nom: String,
    pub exes: Vec<String>,
    /// Enregistré pour les clips
    pub actif: bool,
    /// Dernier compte Steam choisi pour lancer ce jeu (SteamID64)
    pub compte_steam: Option<String>,
    /// Jeu ajouté à la main : chemin complet de son exécutable
    pub chemin: Option<String>,
}

impl Default for Profil {
    fn default() -> Self {
        Self { nom: String::new(), exes: vec![], actif: true, compte_steam: None, chemin: None }
    }
}

impl Profil {
    pub fn est_r6(&self) -> bool {
        self.exes.iter().any(|e| est_exe_r6(e))
    }
}

/// RainbowSix.exe, RainbowSix_Vulkan.exe, RainbowSix_DX12.exe…
pub fn est_exe_r6(exe: &str) -> bool {
    exe.to_lowercase().starts_with("rainbowsix")
}

fn profil(nom: &str, exes: &[&str]) -> Profil {
    Profil { nom: nom.into(), exes: exes.iter().map(|e| e.to_string()).collect(), ..Default::default() }
}

pub fn profils_par_defaut() -> Vec<Profil> {
    vec![
        profil("Rainbow Six Siege", &["RainbowSix.exe", "RainbowSix_Vulkan.exe", "RainbowSix_DX12.exe"]),
        profil("Fortnite", &["FortniteClient-Win64-Shipping.exe"]),
        profil("Valorant", &["VALORANT-Win64-Shipping.exe"]),
        profil("Counter-Strike 2", &["cs2.exe"]),
        profil("Apex Legends", &["r5apex.exe", "r5apex_dx12.exe"]),
        profil("Call of Duty", &["cod.exe"]),
        profil("League of Legends", &["League of Legends.exe"]),
        profil("Rocket League", &["RocketLeague.exe"]),
        profil("Overwatch 2", &["Overwatch.exe"]),
        profil("Marvel Rivals", &["Marvel-Win64-Shipping.exe"]),
        profil("The Finals", &["Discovery.exe"]),
        profil("GTA V", &["GTA5.exe", "GTA5_Enhanced.exe"]),
        profil("Minecraft", &["Minecraft.Windows.exe"]),
    ]
}

#[derive(Serialize, Deserialize)]
#[serde(default)]
pub struct Donnees {
    pub reglages: Reglages,
    pub profils: Vec<Profil>,
    /// Clips partagés : chemin du clip (minuscules) → identifiant du lien
    pub partages: HashMap<String, String>,
    /// Données reprises de FPS Cagoule : None = non, faux = pas encore annoncé dans l'interface, vrai = annoncé
    pub reprise: Option<bool>,
}

impl Default for Donnees {
    fn default() -> Self {
        Self { reglages: Reglages::default(), profils: profils_par_defaut(), partages: HashMap::new(), reprise: None }
    }
}

pub struct Stockage {
    dossier: PathBuf,
    pub donnees: Mutex<Donnees>,
}

impl Stockage {
    pub fn ouvrir(dossier: PathBuf) -> Self {
        let _ = fs::create_dir_all(&dossier);
        let donnees = crate::secours::lire_json(&dossier.join("config.json"));
        Self { dossier, donnees: Mutex::new(donnees) }
    }

    pub fn dossier(&self) -> &Path {
        &self.dossier
    }

    pub fn sauver(&self) {
        let d = self.donnees.lock().unwrap();
        crate::secours::ecrire_json(&self.dossier.join("config.json"), &*d);
    }
}
