// R6 Cagoule : clips, tracker, coach pour Rainbow Six Siege.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod armes_r6;
mod audio;
mod bestof;
mod bibliotheques;
mod chrono_video;
mod clips;
mod config;
mod copies;
mod degats_r6;
mod demarrage;
mod diagnostic;
mod dossiers;
mod fenetres;
mod fiche_clip;
mod gadgets_r6;
mod gpu;
mod http;
mod images;
mod jeux;

mod lancement;
mod liens;
mod lieux_r6;
mod maj;
mod partage;
mod pont;
mod plein_ecran;
mod pont_deck;
mod ps;
mod raccourci;
mod rencontres;
mod replays_r6;
mod rounds;
mod secours;
mod steam_comptes;
mod systeme;
mod ubisoft;
mod voisin;

use config::{Profil, Reglages, Stockage};
use jeux::{appliquer_touche, Etat, InfoJeu};
use serde::Serialize;
use std::sync::{Arc, Mutex};
use tauri::{AppHandle, Emitter, Manager, RunEvent};

type Res<T> = Result<T, String>;

#[derive(Serialize)]
struct EtatApp {
    version: String,
    jeu: Option<InfoJeu>,
    /// Ancien FPS Cagoule ouvert, qui enregistre aussi les parties
    conflit: Option<voisin::Conflit>,
    /// Données de R6 Cagoule reprises au premier lancement (annoncé une fois)
    repris: bool,
}

#[tauri::command]
fn etat_app(app: AppHandle) -> EtatApp {
    let e = etat(&app);
    let repris = {
        let mut d = e.stock.donnees.lock().unwrap();
        let r = d.reprise == Some(false);
        if r {
            d.reprise = Some(true);
        }
        r
    };
    if repris {
        e.stock.sauver();
    }
    let conflit = e.conflit.lock().unwrap().clone();
    EtatApp { version: app.package_info().version.to_string(), jeu: e.info_jeu(), conflit, repris }
}

fn etat(app: &AppHandle) -> Arc<Etat> {
    app.state::<Arc<Etat>>().inner().clone()
}

#[tauri::command(async)]
fn jeux_installes() -> Vec<bibliotheques::JeuTrouve> {
    bibliotheques::chercher()
}

/// Jeux de la liste avec leur image (lecture du disque seulement)
#[tauri::command(async)]
fn jeux_cartes(app: AppHandle) -> Vec<images::Carte> {
    let stock = &etat(&app).stock;
    let profils = stock.donnees.lock().unwrap().profils.clone();
    images::cartes(stock, &profils)
}

/// Cherche les images qui manquent (cache de Steam et d'Epic, puis Steam en ligne)
#[tauri::command(async)]
fn jeux_images_chercher(app: AppHandle, forcer: Option<String>) -> Vec<images::Carte> {
    let stock = &etat(&app).stock;
    let profils = stock.donnees.lock().unwrap().profils.clone();
    images::chercher(stock, &profils, forcer.as_deref());
    images::cartes(stock, &profils)
}

/// Bouton « Jouer » ; le compte Steam choisi est retenu pour la prochaine fois
#[tauri::command(async)]
fn jeu_lancer(app: AppHandle, nom: String, compte: Option<String>) -> Res<String> {
    let stock = &etat(&app).stock;
    let profil = {
        let mut d = stock.donnees.lock().unwrap();
        let p = d.profils.iter_mut().find(|p| p.nom == nom).ok_or("Jeu introuvable")?;
        if compte.is_some() {
            p.compte_steam = compte.clone();
        }
        p.clone()
    };
    if compte.is_some() {
        stock.sauver();
    }
    lancement::lancer(&profil, compte.as_deref())
}

#[tauri::command(async)]
fn comptes_steam() -> Vec<steam_comptes::CompteSteam> {
    steam_comptes::comptes()
}

/// Image PNG faite par l'interface, rangée dans Images\\R6 Cagoule et montrée dans l'Explorateur
#[tauri::command(async)]
fn image_enregistrer(nom: String, donnees: String) -> Result<(), String> {
    let octets = images::decoder_base64_pub(&donnees).filter(|o| o.starts_with(b"\x89PNG")).ok_or("image illisible")?;
    let nom: String = nom.chars().filter(|c| c.is_alphanumeric() || matches!(c, ' ' | '-' | '_')).take(80).collect();
    let dossier = dossiers::dossier_connu(&windows_sys::Win32::UI::Shell::FOLDERID_Pictures).ok_or("dossier Images introuvable")?.join("R6 Cagoule");
    std::fs::create_dir_all(&dossier).map_err(|e| e.to_string())?;
    let fichier = dossier.join(format!("{}.png", nom.trim()));
    std::fs::write(&fichier, octets).map_err(|e| e.to_string())?;
    let _ = systeme::executer("explorer", &["/select,", &fichier.to_string_lossy()]);
    Ok(())
}

#[tauri::command]
fn profils_get(app: AppHandle) -> Vec<Profil> {
    etat(&app).stock.donnees.lock().unwrap().profils.clone()
}

#[tauri::command]
fn profils_set(app: AppHandle, profils: Vec<Profil>) {
    let e = etat(&app);
    e.stock.donnees.lock().unwrap().profils = profils;
    e.stock.sauver();
}

#[tauri::command]
fn reglages_get(app: AppHandle) -> Reglages {
    etat(&app).stock.donnees.lock().unwrap().reglages.clone()
}

#[tauri::command]
fn reglages_set(app: AppHandle, reglages: Reglages) {
    let e = etat(&app);
    e.stock.donnees.lock().unwrap().reglages = reglages;
    e.stock.sauver();
    appliquer_touche(&e);
    jeux::appliquer_touches_tableau(&e);
}

const TOUCHE_SEULE: &str = "Choisis une touche F1 à F12, ou une touche avec Ctrl, Alt ou Maj : une lettre seule bloquerait ta frappe.";

/// Touche qui ouvre le tableau (ou le tracker) en jeu ; prise en compte tout de suite, même en pleine partie
#[tauri::command(async)]
fn tableau_regler(app: AppHandle, touche: config::Touche, tracker: bool) -> Res<()> {
    if touche.modificateurs == 0 && !raccourci::seule_permise(touche.vk) && !raccourci::a_maintenir(0, touche.vk) {
        return Err("Choisis Tab, une touche F1 à F12, un bouton de côté de la souris, ou une touche avec Ctrl, Alt ou Maj.".into());
    }
    let e = etat(&app);
    let mettre = |t: config::Touche| {
        let mut d = e.stock.donnees.lock().unwrap();
        std::mem::replace(if tracker { &mut d.reglages.tracker_touche } else { &mut d.reglages.tableau_touche }, t)
    };
    {
        let r = &e.stock.donnees.lock().unwrap().reglages;
        if r.clips_touche.meme(&touche) {
            return Err("C'est déjà la touche des clips. Choisis-en une autre.".into());
        }
        if (if tracker { &r.tableau_touche } else { &r.tracker_touche }).meme(&touche) {
            return Err(format!("C'est déjà la touche du {}. Choisis-en une autre.", if tracker { "scoreboard" } else { "tracker" }));
        }
    }
    let ancienne = mettre(touche);
    let (tableau_ok, tracker_ok) = jeux::appliquer_touches_tableau(&e);
    if !(if tracker { tracker_ok } else { tableau_ok }) {
        mettre(ancienne);
        jeux::appliquer_touches_tableau(&e);
        return Err("Cette touche est déjà utilisée par une autre appli (stats.cc, Discord…). Choisis-en une autre.".into());
    }
    e.stock.sauver();
    Ok(())
}

/// Vue de la fenêtre en jeu : « scores » ou « tracker ». Avec `vue`, la change (clic sur un onglet).
#[tauri::command]
fn tableau_vue(vue: Option<String>) -> &'static str {
    fenetres::vue_tableau(vue.as_deref())
}

/// Saisons passées des joueurs de la partie (tracker en jeu)
#[tauri::command(async)]
fn r6_saisons_joueurs(app: AppHandle, profils: Vec<String>) -> std::collections::HashMap<String, Vec<ubisoft::StatsUbi>> {
    let e = etat(&app);
    let base = {
        let r = &e.stock.donnees.lock().unwrap().reglages;
        if !r.tracker_r6 {
            return Default::default();
        }
        r.tracker_serveur.clone()
    };
    ubisoft::saisons_joueurs(&base, &profils)
}

/// Agents les plus joués de la saison des joueurs de la partie (tracker en jeu)
#[tauri::command(async)]
fn r6_agents(app: AppHandle, joueurs: Vec<(String, String)>) -> Res<std::collections::HashMap<String, serde_json::Value>> {
    let e = etat(&app);
    let base = {
        let r = &e.stock.donnees.lock().unwrap().reglages;
        if !r.tracker_r6 {
            return Err("Le tracker est désactivé.".into());
        }
        r.tracker_serveur.clone()
    };
    ubisoft::agents_joueurs(&base, &joueurs)
}

/// Tous les agents d'un joueur cette saison (page Agents du tracker) ; null si on ne peut pas les avoir
#[tauri::command(async)]
fn r6_agents_saison(app: AppHandle, profil: String, pseudo: String) -> Res<serde_json::Value> {
    let r = etat(&app).stock.donnees.lock().unwrap().reglages.clone();
    if !r.tracker_r6 {
        return Err("Le tracker est désactivé.".into());
    }
    ubisoft::agents_saison(&r.tracker_serveur, &profil, &pseudo)
}

/// Clé du service de stats : { expire, refusee } si un de tes comptes en est le propriétaire, sinon rien
#[tauri::command(async)]
fn r6_cle(app: AppHandle) -> Option<serde_json::Value> {
    let e = etat(&app);
    let r = e.stock.donnees.lock().unwrap().reglages.clone();
    let comptes = e.rencontres.lock().unwrap().comptes();
    if !r.tracker_r6 {
        return None;
    }
    comptes.iter().take(4).filter_map(|c| ubisoft::etat_cle(&r.tracker_serveur, &c.profil)).next()
}

/// Copie du clip sur ce PC, si elle est là et à jour : le lecteur la prend à la place du fichier du serveur
#[tauri::command]
fn clips_lecture(app: AppHandle, chemin: String, octets: u64, date: u64) -> Option<String> {
    copies::lecture(&etat(&app).stock, &chemin, octets, date)
}

#[tauri::command]
fn clips_copies_revoir() {
    jeux::revoir_copies();
}

#[derive(Serialize)]
struct EtatClips {
    installe: bool,
    dossier: String,
    /// Le dossier choisi est joignable (serveur allumé…)
    accessible: bool,
    /// Dossier choisi par l'utilisateur (sinon Vidéos\FPS Cagoule)
    personnalise: bool,
    /// Dossier sur un serveur : des copies sur ce PC accélèrent la lecture ; place qu'elles prennent (octets)
    distant: bool,
    copies: u64,
    /// Une partie est enregistrée en ce moment
    enregistrement: bool,
    /// Partie en cours mais enregistrement impossible : pourquoi
    probleme: Option<String>,
    /// Pendant l'enregistrement : « carte graphique » ou « processeur »
    encodeur: Option<String>,
    /// Clips auto de R6 impossibles pendant cette partie : pourquoi
    alerte_replays: Option<String>,
}

#[tauri::command]
fn clips_etat(app: AppHandle) -> EtatClips {
    let e = etat(&app);
    let (enregistrement, probleme, encodeur) = e.session.lock().unwrap().as_ref().map_or((false, None, None), |s| {
        let encodeur = s.enregistreur.as_ref().map(|r| if r.encodeur == clips::Encodeur::Logiciel { "processeur" } else { "carte graphique" }.to_string());
        (s.enregistreur.is_some(), s.clips_erreur.clone(), encodeur)
    });
    let dossier = clips::dossier_clips(&e.stock);
    EtatClips {
        installe: clips::installe(&e.stock),
        accessible: clips::accessible(&dossier),
        personnalise: dossier != clips::dossier_defaut(),
        distant: copies::distant(&dossier),
        copies: copies::place(&e.stock),
        dossier: dossier.to_string_lossy().into(),
        enregistrement,
        probleme,
        encodeur,
        alerte_replays: jeux::alerte_replays(&e),
    }
}

/// Autorise l'interface à lire les vidéos des dossiers des clips (lecteur de l'éditeur)
fn autoriser_dossiers_clips(app: &AppHandle) {
    let e = etat(app);
    for d in clips::dossiers_clips(&e.stock) {
        let _ = app.asset_protocol_scope().allow_directory(&d, true);
    }
    let _ = std::fs::create_dir_all(rounds::racine(&e.stock));
    let _ = app.asset_protocol_scope().allow_directory(rounds::racine(&e.stock), true);
    let _ = std::fs::create_dir_all(copies::dossier(&e.stock));
    let _ = app.asset_protocol_scope().allow_directory(copies::dossier(&e.stock), false);
    // Miniatures de la galerie, lues comme des images
    let _ = app.asset_protocol_scope().allow_directory(clips::miniatures(&e.stock), false);
}

/// Dégâts des manches de la dernière partie de R6, dans l'ordre (lus par la fenêtre de fin de manche)
#[tauri::command]
fn degats_manches(app: AppHandle) -> DegatsPartie {
    let e = etat(&app);
    let mut manches: Vec<degats_r6::Bilan> = {
        let liste = e.degats.lock().unwrap();
        match liste.last() {
            Some(derniere) => liste.iter().filter(|b| b.partie == derniere.partie).cloned().collect(),
            None => vec![],
        }
    };
    manches.sort_by_key(|b| b.manche);
    // Lobby d'une partie plus récente que les manches lues (début de partie) : il remplace la partie précédente.
    // Les noms de dossier « Match-AAAA-MM-JJ_HH-MM-SS… » se comparent dans l'ordre du temps.
    let lobby = e.lobby.lock().unwrap().clone().filter(|l| manches.last().is_none_or(|b| l.partie > b.partie));
    if lobby.is_some() {
        manches.clear();
    }
    // Joueurs de la partie : (pseudo, profil, lien avec toi)
    let mut joueurs: Vec<(String, String, u8)> = Vec::new();
    let moi = lobby.as_ref().map_or_else(|| manches.last().and_then(|b| b.moi.clone()), |l| l.moi.clone());
    let liste: Vec<(String, String, u8)> = match &lobby {
        Some(l) => l.joueurs.iter().map(|j| (j.pseudo.clone(), j.profil.clone(), j.lien)).collect(),
        None => manches.iter().flat_map(|b| &b.joueurs).map(|j| (j.pseudo.clone(), j.profil.clone(), j.lien)).collect(),
    };
    for j in liste {
        if !joueurs.iter().any(|x| x.0 == j.0) {
            joueurs.push(j);
        }
    }
    // Rencontres, vues du compte qui joue, par pseudo
    let cle_de = |j: &(String, String, u8)| rencontres::cle(&j.1, &j.0);
    let mien = joueurs.iter().find(|j| j.2 == 5 || moi.as_ref() == Some(&j.0)).map(cle_de).unwrap_or_default();
    let cles: Vec<String> = joueurs.iter().map(cle_de).collect();
    let partie = lobby.as_ref().map_or_else(|| manches.last().map(|b| b.partie.clone()).unwrap_or_default(), |l| l.partie.clone());
    let resume = e.rencontres.lock().unwrap().resume(&partie, &mien, &cles);
    let pseudo_de = |c: &str| joueurs.iter().find(|j| cle_de(j) == c).map(|j| j.0.clone()).unwrap_or_default();
    let rencontres = resume
        .into_iter()
        .map(|(c, mut r)| {
            r.ensemble = r.ensemble.into_iter().map(|(k, n)| (pseudo_de(&k), n)).collect();
            (pseudo_de(&c), r)
        })
        .collect();
    // Stats Ubisoft (déjà en cache ; les manquantes sont demandées en arrière-plan)
    let ubisoft_connecte = e.stock.donnees.lock().unwrap().reglages.tracker_r6;
    let mut ubisoft = std::collections::HashMap::new();
    if ubisoft_connecte {
        jeux::rafraichir_ubisoft(&app, joueurs.iter().map(|j| (j.1.clone(), j.0.clone())).collect());
        let cache = e.ubisoft.lock().unwrap();
        for (pseudo, p, _) in &joueurs {
            if let Some((_, s)) = cache.get(&p.to_lowercase()) {
                ubisoft.insert(pseudo.clone(), s.clone());
            }
        }
    }
    let attente = if manches.is_empty() && lobby.is_none() { jeux::attente_replays(&e) } else { None };
    DegatsPartie { manches, lobby, rencontres, ubisoft, ubisoft_connecte, attente, exclusif: fenetres::ouvert_en_exclusif() }
}

/// Page Rainbow Six : tes comptes (d'après tes replays)
#[tauri::command]
fn r6_comptes(app: AppHandle) -> Vec<rencontres::Compte> {
    etat(&app).rencontres.lock().unwrap().comptes()
}

/// Parties d'un profil dans ton historique (les tiennes, ou celles où tu l'as croisé)
#[tauri::command]
fn r6_parties(app: AppHandle, profil: String) -> Vec<rencontres::PartieVue> {
    etat(&app).rencontres.lock().unwrap().parties_de(&profil, 30)
}

/// Tout l'historique d'un de tes comptes, la plus récente d'abord (progression, fiches, détail des parties)
#[tauri::command(async)]
fn r6_historique(app: AppHandle, profil: String) -> Vec<rencontres::PartieVue> {
    let profil = profil.to_lowercase();
    etat(&app).rencontres.lock().unwrap().parties_de(&profil, usize::MAX).into_iter().filter(|p| p.moi == profil).collect()
}

/// Points classés gardés par l'app pour un de tes comptes
#[tauri::command(async)]
fn r6_points(app: AppHandle, profil: String) -> Vec<ubisoft::Points> {
    ubisoft::points(etat(&app).stock.dossier(), &profil)
}

/// Tes stats par map, opérateur et camp, pour un de tes comptes
#[tauri::command]
fn r6_bilan(app: AppHandle, profil: String) -> rencontres::BilanCompte {
    etat(&app).rencontres.lock().unwrap().bilan_compte(&profil)
}

/// Tes duels contre chaque opérateur adverse : nom → (kills, morts)
#[tauri::command(async)]
fn r6_duels(app: AppHandle, profil: String) -> std::collections::BTreeMap<String, (u32, u32)> {
    let profil = profil.to_lowercase();
    lieux_r6::duels(etat(&app).lieux.lock().unwrap().manches.iter().filter(|m| m.profil == profil))
}

/// Lieux de tes kills et morts, manche par manche, pour un de tes comptes
#[tauri::command(async)]
fn r6_lieux(app: AppHandle, profil: String) -> Vec<lieux_r6::MancheLieux> {
    let profil = profil.to_lowercase();
    etat(&app).lieux.lock().unwrap().manches.iter().filter(|m| m.profil == profil && (!m.lieux.is_empty() || m.faits.is_some())).cloned().collect()
}

/// Les mêmes, pour une seule partie : le tableau en jeu n'a pas à charger tout l'historique
#[tauri::command(async)]
fn r6_lieux_partie(app: AppHandle, partie: String) -> Vec<lieux_r6::MancheLieux> {
    etat(&app).lieux.lock().unwrap().manches.iter().filter(|m| m.partie == partie).cloned().collect()
}

/// Tes manches en défense sur une map, site par site, pour choisir le prochain dans le tableau en jeu
#[tauri::command(async)]
fn r6_sites(app: AppHandle, profil: String, map: String, partie: String, manche: u32) -> Vec<lieux_r6::SiteDefendu> {
    lieux_r6::sites_defendus(&etat(&app).lieux.lock().unwrap().manches, &profil, &map, (&partie, manche))
}

/// Sites les plus joués sur une map, pour deviner celui des adversaires dans le tableau en jeu
#[tauri::command(async)]
fn r6_sites_joues(app: AppHandle, map: String, partie: String) -> Vec<(String, u32)> {
    lieux_r6::sites_connus(&etat(&app).lieux.lock().unwrap().manches, &map, &partie)
}

/// Lit les replays encore sur le PC pour compléter la carte de chaleur ; renvoie le nombre de manches ajoutées
#[tauri::command(async)]
fn r6_lieux_relire(app: AppHandle) -> usize {
    let app2 = app.clone();
    let lues = jeux::relire_lieux(&etat(&app), move |fait, total| {
        let _ = app2.emit("r6_lieux", (fait, total));
    });
    // Puis les scoreboards des parties d'avant : la page se recharge s'il y en a de nouveaux
    let _ = std::thread::Builder::new().name("scoreboards".into()).spawn(move || {
        if jeux::relire_scores(&etat(&app)) > 0 {
            let _ = app.emit("degats", ());
        }
    });
    lues
}

/// Tes parties de R6 depuis une date (bilan de la dernière session, à l'accueil)
#[tauri::command]
fn r6_session(app: AppHandle, depuis_ms: u64) -> Vec<rencontres::PartieVue> {
    etat(&app).rencontres.lock().unwrap().parties_depuis(depuis_ms)
}

/// Parties dont les replays sont encore sur le PC (noms de leurs dossiers)
#[tauri::command(async)]
fn r6_replays(app: AppHandle) -> Vec<String> {
    let dossiers = jeux::dossiers_replays_r6(&etat(&app));
    let noms = dossiers.iter().filter_map(|d| std::fs::read_dir(d).ok()).flat_map(|l| l.flatten()).filter(|e| e.path().is_dir());
    let mut l: Vec<String> = noms.map(|e| e.file_name().to_string_lossy().to_string()).filter(|n| n.starts_with("Match-")).collect();
    // Et celles que l'app a gardées, même effacées par R6
    l.extend(rounds::parties(&rounds::racine(&etat(&app).stock)));
    l.sort();
    l.dedup();
    l
}

/// Partie que le tracker n'a pas suivie : map, mode, score et opérateur, lus au début de son dernier replay
#[tauri::command(async)]
fn r6_partie_lue(app: AppHandle, partie: String) -> Option<serde_json::Value> {
    jeux::partie_lue(&etat(&app), &partie)
}

/// Vidéos de rounds gardées : partie → manches
#[tauri::command(async)]
fn r6_videos(app: AppHandle) -> std::collections::BTreeMap<String, Vec<u32>> {
    rounds::videos_gardees(&rounds::racine(&etat(&app).stock))
}

/// Vidéo gardée d'une manche : { chemin, origine, pauses, duree }, ou rien
#[tauri::command(async)]
fn r6_video(app: AppHandle, partie: String, manche: u32) -> Option<serde_json::Value> {
    rounds::video(&rounds::racine(&etat(&app).stock), &partie, manche)
}

/// Place prise par les vidéos des rounds : (nombre, octets)
#[tauri::command(async)]
fn r6_videos_place(app: AppHandle) -> (usize, u64) {
    rounds::place_prise(&rounds::racine(&etat(&app).stock))
}

/// Sauvegarde des réglages : `id` = empreinte du code (64 hex), `donnees` = réglages chiffrés dans l'interface (base64)
#[tauri::command(async)]
fn sauvegarde_envoyer(app: AppHandle, id: String, donnees: String) -> Res<serde_json::Value> {
    if id.len() != 64 || !id.bytes().all(|o| o.is_ascii_hexdigit()) || donnees.len() > 200_000 || !donnees.bytes().all(|o| o.is_ascii_alphanumeric() || b"+/=".contains(&o)) {
        return Err("Sauvegarde invalide.".into());
    }
    let base = etat(&app).stock.donnees.lock().unwrap().reglages.tracker_serveur.clone();
    ubisoft::serveur_envoyer(&base, &format!("/v1/sauvegarde?id={id}"), &donnees)
}

/// Versions gardées sur le serveur pour cet `id` : [{ quand, donnees }], la plus récente d'abord
#[tauri::command(async)]
fn sauvegarde_lire(app: AppHandle, id: String) -> Res<serde_json::Value> {
    if id.len() != 64 || !id.bytes().all(|o| o.is_ascii_hexdigit()) {
        return Err("Code invalide.".into());
    }
    let base = etat(&app).stock.donnees.lock().unwrap().reglages.tracker_serveur.clone();
    ubisoft::serveur(&base, &format!("/v1/sauvegarde?id={id}"))
}

/// Tes coéquipiers réguliers (3 parties au moins) et ton taux de victoire avec chacun
#[tauri::command]
fn r6_duos(app: AppHandle) -> rencontres::Duos {
    etat(&app).rencontres.lock().unwrap().duos(3)
}

/// Stats Ubisoft de profils (cache de 20 min) ; None = rien reçu (nom caché…)
#[tauri::command(async)]
fn r6_stats(app: AppHandle, joueurs: Vec<(String, String)>) -> Res<std::collections::HashMap<String, Option<ubisoft::StatsUbi>>> {
    jeux::stats_ubisoft(&etat(&app), &joueurs)
}

/// Saisons d'un profil : celles du serveur (vues par tous les utilisateurs) et celles gardées sur ce PC
#[tauri::command(async)]
fn r6_saisons(app: AppHandle, profil: String) -> Vec<ubisoft::StatsUbi> {
    let e = etat(&app);
    let serveur = {
        let r = &e.stock.donnees.lock().unwrap().reglages;
        r.tracker_r6.then(|| r.tracker_serveur.clone())
    };
    let mut toutes: std::collections::BTreeMap<u32, ubisoft::StatsUbi> = ubisoft::saisons(e.stock.dossier(), &profil).into_iter().map(|s| (s.saison, s)).collect();
    if let Some(base) = serveur {
        for s in ubisoft::saisons_serveur(&base, &profil) {
            // Même saison des deux côtés : la photo la plus avancée, sans perdre le solo/duo
            match toutes.entry(s.saison) {
                std::collections::btree_map::Entry::Vacant(e) => {
                    e.insert(s);
                }
                std::collections::btree_map::Entry::Occupied(mut e) => {
                    let a = e.get_mut();
                    if s.victoires + s.defaites >= a.victoires + a.defaites {
                        let (duo, legende) = (a.solo_duo.take(), a.legende.take());
                        *a = s;
                        a.solo_duo = a.solo_duo.take().or(duo);
                        a.legende = a.legende.take().or(legende);
                    }
                }
            }
        }
    }
    toutes.into_values().rev().collect()
}

/// Recherche d'un compte Ubisoft par pseudo (compte perso, sinon serveur R6 Cagoule)
#[tauri::command(async)]
fn r6_chercher(app: AppHandle, pseudo: String) -> Res<Vec<(String, String)>> {
    let e = etat(&app);
    let (actif, perso, serveur) = {
        let r = &e.stock.donnees.lock().unwrap().reglages;
        (r.tracker_r6, r.ubisoft_pseudo.is_some(), r.tracker_serveur.clone())
    };
    if !actif {
        return Err("Le tracker est désactivé.".into());
    }
    if perso {
        ubisoft::chercher(&pseudo)
    } else {
        ubisoft::chercher_serveur(&serveur, &pseudo)
    }
}

/// Connexion du compte Ubisoft des rangs : renvoie son pseudo
#[tauri::command(async)]
fn ubisoft_connecter(app: AppHandle, email: String, mot_de_passe: String) -> Res<String> {
    let pseudo = ubisoft::connecter(&email, &mot_de_passe)?;
    let e = etat(&app);
    e.stock.donnees.lock().unwrap().reglages.ubisoft_pseudo = Some(if pseudo.is_empty() { "Compte Ubisoft".into() } else { pseudo.clone() });
    e.stock.sauver();
    e.ubisoft.lock().unwrap().clear();
    Ok(pseudo)
}

#[tauri::command(async)]
fn ubisoft_deconnecter(app: AppHandle) {
    ubisoft::deconnecter();
    let e = etat(&app);
    e.stock.donnees.lock().unwrap().reglages.ubisoft_pseudo = None;
    e.stock.sauver();
    e.ubisoft.lock().unwrap().clear();
}

#[derive(serde::Serialize, Default)]
struct DegatsPartie {
    manches: Vec<degats_r6::Bilan>,
    /// Début d'une nouvelle partie : ses joueurs, avant la fin de la première manche
    lobby: Option<degats_r6::Lobby>,
    /// Pseudo → contre / avec / autres comptes / joueurs du lobby déjà vus dans sa même équipe
    rencontres: std::collections::HashMap<String, rencontres::Resume>,
    /// Pseudo → stats Ubisoft (null = demandées, rien reçu : nom caché…) ; absent = pas encore arrivées
    ubisoft: std::collections::HashMap<String, Option<ubisoft::StatsUbi>>,
    ubisoft_connecte: bool,
    /// Tableau vide : pourquoi, si ce n'est pas seulement la première manche qui se joue
    attente: Option<&'static str>,
    /// Le jeu possède l'écran : le tableau coupe son image, le dire dans la fenêtre
    exclusif: bool,
}

fn r6_regler_affichage() -> Res<()> {
    let documents = dossiers::dossier_connu(&windows_sys::Win32::UI::Shell::FOLDERID_Documents).ok_or("Dossier Documents introuvable.")?;
    plein_ecran::regler(&documents)
}

/// R6 est réglé en plein écran exclusif (le tableau en jeu y coupe l'image)
#[tauri::command(async)]
fn r6_plein_ecran() -> bool {
    dossiers::dossier_connu(&windows_sys::Win32::UI::Shell::FOLDERID_Documents).is_some_and(|d| plein_ecran::en_plein_ecran(&d))
}

/// Passe R6 en « sans bordure ». Faux : le jeu est ouvert, ce sera fait à sa fermeture
#[tauri::command(async)]
fn r6_sans_bordure(app: AppHandle) -> Res<bool> {
    if etat(&app).session.lock().unwrap().as_ref().is_some_and(|s| config::est_exe_r6(&s.exe)) {
        plein_ecran::demander();
        return Ok(false);
    }
    r6_regler_affichage().map(|_| true)
}

/// La fenêtre des dégâts reste ouverte plus longtemps (clic sur une de ses pages)
#[tauri::command]
fn degats_garder(app: AppHandle) {
    fenetres::garder_degats(&app);
}

/// Fenêtre Windows de choix d'un dossier (le chemin choisi est seulement renvoyé, pas encore gardé)
#[tauri::command(async)]
fn clips_parcourir(app: AppHandle) -> Option<String> {
    let fenetre = app.get_webview_window("main").and_then(|f| f.hwnd().ok()).map_or(0, |h| h.0 as isize);
    clips::choisir_dossier(fenetre)
}

/// Dossier des clips (None = Vidéos\FPS Cagoule). Z:\… devient \\serveur\partage\… (lecteurs réseau invisibles
/// pour une appli administrateur). Avec identifiant/mot de passe : connexion au serveur avant l'essai.
/// Renvoie le chemin gardé. Erreur commençant par « connexion: » = le serveur demande un identifiant.
#[tauri::command(async)]
fn clips_dossier_regler(app: AppHandle, dossier: Option<String>, identifiant: Option<String>, mot_de_passe: Option<String>) -> Res<Option<String>> {
    let dossier = dossier.map(|d| partage::resoudre(d.trim()));
    if let Some(d) = &dossier {
        if partage::lecteur_inconnu(d) {
            return Err("R6 Cagoule ne voit pas ce lecteur. Tape plutôt le chemin du serveur, par exemple \\\\192.168.1.10\\fichiers\\Clips".into());
        }
        let reseau = partage::racine(d).is_some();
        if let (true, Some(id)) = (reseau, identifiant.as_deref().filter(|i| !i.trim().is_empty())) {
            partage::connecter(d, id.trim(), mot_de_passe.as_deref().unwrap_or(""))?;
        }
        if let Err(e) = clips::essai_ecriture(std::path::Path::new(d)) {
            return Err(match (reseau, e.raw_os_error()) {
                (true, Some(53 | 67 | 1231 | 1222)) => "Serveur injoignable : vérifie qu'il est allumé et le chemin.".into(),
                (true, _) if identifiant.is_none() => format!("connexion:{d}"),
                (true, _) => "Connecté au serveur, mais ce compte n'a pas le droit d'écrire dans ce dossier.".into(),
                _ => "Impossible d'écrire dans ce dossier. Choisis-en un autre.".into(),
            });
        }
    }
    let e = etat(&app);
    e.stock.donnees.lock().unwrap().reglages.clips_dossier = dossier.clone();
    e.stock.sauver();
    autoriser_dossiers_clips(&app);
    Ok(dossier)
}

/// Règle le partage : dossier publié par le site (vérifié en écriture) et adresse publique. Vides = partage coupé.
#[tauri::command(async)]
fn partage_regler(app: AppHandle, dossier: Option<String>, url: Option<String>, discord: Option<String>) -> Res<(Option<String>, Option<String>, Option<String>)> {
    let dossier = dossier.map(|d| partage::resoudre(d.trim())).filter(|d| !d.is_empty());
    let url = url.map(|u| u.trim().trim_end_matches('/').to_string()).filter(|u| !u.is_empty());
    let discord = discord.map(|w| w.trim().to_string()).filter(|w| !w.is_empty());
    if discord.as_deref().is_some_and(|w| !liens::webhook_valide(w)) {
        return Err("Ce n'est pas une adresse de webhook Discord (elle commence par https://discord.com/api/webhooks/).".into());
    }
    if let (Some(d), Some(u)) = (&dossier, &url) {
        if !(u.starts_with("https://") || u.starts_with("http://")) {
            return Err("L'adresse du site doit commencer par https://".into());
        }
        if clips::essai_ecriture(std::path::Path::new(d)).is_err() {
            return Err("Impossible d'écrire dans ce dossier de partage.".into());
        }
    } else if dossier.is_some() != url.is_some() {
        return Err("Il faut le dossier et l'adresse du site.".into());
    }
    let e = etat(&app);
    {
        let mut d = e.stock.donnees.lock().unwrap();
        d.reglages.partage_dossier = dossier.clone();
        d.reglages.partage_url = url.clone();
        d.reglages.partage_discord = discord.clone();
    }
    e.stock.sauver();
    Ok((dossier, url, discord))
}

/// Partage le clip par un lien (copié dans le dossier publié) ; renvoie le lien
#[tauri::command(async)]
fn clips_partager(app: AppHandle, chemin: String, titre: String) -> Res<liens::Partage> {
    let app2 = app.clone();
    liens::partager(&etat(&app).stock, &chemin, &titre, move |fraction| {
        let _ = app2.emit("partage_progression", ProgressionExport { fraction });
    })
}

/// Reposte un clip déjà partagé dans le salon Discord
#[tauri::command(async)]
fn clips_poster_discord(app: AppHandle, chemin: String, titre: String) -> Res<()> {
    liens::reposter(&etat(&app).stock, &chemin, &titre)
}

#[derive(serde::Serialize)]
struct Diagnostic {
    version: &'static str,
    windows: Option<String>,
    pilote: Option<String>,
    plantages: Vec<String>,
    /// Fin du journal des clips
    journal: Vec<String>,
}

/// Ce que le moteur sait pour « Copier le diagnostic »
#[tauri::command(async)]
fn diagnostic_moteur(app: AppHandle) -> Diagnostic {
    let e = etat(&app);
    let journal = std::fs::read(e.stock.dossier().join("journal-clips.txt")).map(|o| String::from_utf8_lossy(&o).lines().rev().take(20).map(str::to_string).collect::<Vec<_>>()).unwrap_or_default();
    Diagnostic {
        version: env!("CARGO_PKG_VERSION"), windows: systeme::version_windows(), pilote: systeme::pilote_graphique(),
        plantages: diagnostic::plantages(e.stock.dossier()), journal: journal.into_iter().rev().collect(),
    }
}

/// Ouvre le journal des clips (Bloc-notes)
#[tauri::command(async)]
fn clips_journal(app: AppHandle) -> Res<()> {
    let f = etat(&app).stock.dossier().join("journal-clips.txt");
    if !f.is_file() {
        clips::noter(&etat(&app).stock, "Journal ouvert (rien à signaler pour l'instant)");
    }
    lancement::ouvrir(&f.to_string_lossy(), "", None)
}

/// Retire le clip du web
#[tauri::command(async)]
fn clips_ne_plus_partager(app: AppHandle, chemin: String) -> Res<()> {
    liens::retirer(&etat(&app).stock, &chemin)
}

#[derive(Serialize, Clone)]
struct ProgressionExport {
    fraction: f64,
}

/// Exporte le montage d'un clip (passages gardés, en secondes)
#[tauri::command(async)]
fn clips_exporter(app: AppHandle, chemin: String, morceaux: Vec<(f64, f64)>, remplacer: Option<bool>, volumes: Option<Vec<f64>>) -> Res<String> {
    let e = etat(&app);
    let app2 = app.clone();
    let sortie = clips::exporter(&e.stock, &chemin, &morceaux, remplacer.unwrap_or(false), volumes.as_deref(), move |fraction| {
        let _ = app2.emit("clips_export", ProgressionExport { fraction });
    })?;
    Ok(sortie.to_string_lossy().into())
}

/// Best of des plus belles actions, choisies par l'interface d'après les repères des clips
#[tauri::command(async)]
fn clips_bestof(app: AppHandle, moments: Vec<bestof::Moment>, vertical: bool, nom: String) -> Res<String> {
    let e = etat(&app);
    let app2 = app.clone();
    let sortie = clips::bestof(&e.stock, &moments, vertical, &nom, move |fraction| {
        let _ = app2.emit("clips_bestof", ProgressionExport { fraction });
    })?;
    Ok(sortie.to_string_lossy().into())
}

#[tauri::command]
fn clips_bestof_arreter() {
    clips::ARRET_BESTOF.store(true, std::sync::atomic::Ordering::Relaxed);
}

#[derive(Serialize)]
struct PistesClip {
    titres: Vec<String>,
    fichiers: Vec<String>,
    volumes: Vec<f64>,
}

/// Sons séparés d'un clip (jeu, Discord, micro), à écouter dans l'éditeur avec chacun son volume
#[tauri::command(async)]
fn clips_pistes(app: AppHandle, chemin: String) -> Res<PistesClip> {
    let e = etat(&app);
    let (titres, fichiers, volumes) = clips::extraire_pistes(&e.stock, &chemin)?;
    if let Some(d) = fichiers.first().and_then(|f| f.parent()) {
        let _ = app.asset_protocol_scope().allow_directory(d, false);
    }
    Ok(PistesClip { titres, fichiers: fichiers.iter().map(|f| f.to_string_lossy().into()).collect(), volumes })
}

#[derive(Serialize, Clone)]
struct ProgressionInstallation {
    recu: u64,
    total: u64,
}

#[tauri::command(async)]
fn clips_installer(app: AppHandle) -> Res<()> {
    let e = etat(&app);
    let app2 = app.clone();
    clips::installer(&e.stock, move |recu, total| {
        let _ = app2.emit("clips_installation", ProgressionInstallation { recu, total });
    })
}

/// Active ou coupe les clips, avec la touche choisie
#[tauri::command(async)]
fn clips_regler(app: AppHandle, actif: bool, duree_s: u32, touche: config::Touche) -> Res<()> {
    if touche.modificateurs == 0 && !raccourci::seule_permise(touche.vk) {
        return Err(TOUCHE_SEULE.into());
    }
    let e = etat(&app);
    let ancien = {
        let mut d = e.stock.donnees.lock().unwrap();
        if d.reglages.tableau_touche.meme(&touche) || d.reglages.tracker_touche.meme(&touche) {
            return Err("Cette touche ouvre déjà le tableau ou le tracker en jeu. Choisis-en une autre.".into());
        }
        let ancien = (d.reglages.clips, d.reglages.clips_duree_s, d.reglages.clips_touche.clone());
        d.reglages.clips = actif;
        d.reglages.clips_duree_s = duree_s.clamp(10, 180);
        d.reglages.clips_touche = touche;
        ancien
    };
    if !appliquer_touche(&e) {
        // Touche déjà prise par une autre appli : on remet l'ancienne
        {
            let mut d = e.stock.donnees.lock().unwrap();
            (d.reglages.clips, d.reglages.clips_duree_s, d.reglages.clips_touche) = ancien;
        }
        appliquer_touche(&e);
        return Err("Cette touche est déjà utilisée par une autre appli (Discord, la Game Bar…). Choisis-en une autre.".into());
    }
    e.stock.sauver();
    Ok(())
}

/// Clips restés dans Vidéos\\R6 Cagoule alors qu'un dossier serveur est choisi : (nombre, octets)
#[tauri::command(async)]
fn clips_locaux(app: AppHandle) -> (usize, u64) {
    clips::locaux(&etat(&app).stock)
}

/// Envoie ces clips dans le dossier choisi (serveur) ; renvoie le nombre de clips envoyés
#[tauri::command(async)]
fn clips_envoyer_locaux(app: AppHandle) -> Res<usize> {
    if etat(&app).session.lock().unwrap().is_some() {
        return Err("Pas pendant une partie : réessaie après.".into());
    }
    clips::envoyer_locaux(&etat(&app).stock)
}

#[tauri::command(async)]
fn clips_liste(app: AppHandle) -> Vec<clips::Clip> {
    let app2 = app.clone();
    clips::liste(&etat(&app).stock, move || {
        let _ = app2.emit("clips_miniatures", ());
    })
}

#[tauri::command(async)]
fn clips_ouvrir(app: AppHandle, chemin: Option<String>) -> Res<()> {
    match chemin {
        Some(c) => lancement::ouvrir(&clips::clip_valide(&etat(&app).stock, &c)?.to_string_lossy(), "", None),
        None => {
            let d = clips::dossier_clips(&etat(&app).stock);
            let _ = std::fs::create_dir_all(&d);
            lancement::ouvrir(&d.to_string_lossy(), "", None)
        }
    }
}

/// Fiche R6 d'un clip (manche, kills, opérateurs, dégâts), None pour un clip sans fiche
#[tauri::command(async)]
fn clips_fiche_r6(app: AppHandle, chemin: String) -> Option<serde_json::Value> {
    clips::fiche_r6(&etat(&app).stock, std::path::Path::new(&chemin))
}

/// Résumé de chaque clip (armes, têtes, distance, score, clutch), dans le même ordre ; null sans fiche R6
#[tauri::command(async)]
fn clips_resumes(app: AppHandle, chemins: Vec<String>) -> Vec<Option<serde_json::Value>> {
    let e = etat(&app);
    chemins.iter().map(|c| clips::resume_r6(&e.stock, std::path::Path::new(c))).collect()
}

/// La manche d'un clip, lue dans son replay : rangée avec lui, sinon relue dans son replay s'il est encore là
#[tauri::command(async)]
fn clips_vue_r6(app: AppHandle, chemin: String) -> Option<serde_json::Value> {
    let e = etat(&app);
    let clip = std::path::Path::new(&chemin);
    if let Some(mut v) = clips::vue_r6(&e.stock, clip) {
        armes_r6::completer(&mut v);
        return Some(v);
    }
    let f = clips::fiche_r6(&e.stock, clip)?;
    let v = jeux::vue_manche(&e, f["bilan"]["partie"].as_str()?, f["manche"].as_u64()? as u32).ok()?;
    clips::ecrire_vue_r6(&e.stock, clip, &v);
    Some(v)
}

/// Met ou enlève le cœur d'un clip
#[tauri::command(async)]
fn clips_favori(app: AppHandle, chemin: String, favori: bool) -> Res<()> {
    let e = etat(&app);
    // Validé, mais rangé sous le chemin de la liste (celui que la galerie compare)
    clips::clip_valide(&e.stock, &chemin)?;
    clips::marquer_favori(&e.stock, std::path::Path::new(&chemin), favori);
    jeux::revoir_copies();
    Ok(())
}

/// Repères d'un clip décalés à la main (secondes)
#[tauri::command(async)]
fn clips_decaler(app: AppHandle, chemin: String, dt: f64) -> Res<Vec<clips::Marqueur>> {
    let e = etat(&app);
    clips::clip_valide(&e.stock, &chemin)?;
    if !dt.is_finite() || dt.abs() > 60.0 {
        return Err("Décalage impossible.".into());
    }
    Ok(clips::decaler(&e.stock, std::path::Path::new(&chemin), dt))
}

#[tauri::command(async)]
fn clips_supprimer(app: AppHandle, chemin: String) -> Res<()> {
    // Un clip supprimé ne reste pas en ligne
    let _ = liens::retirer(&etat(&app).stock, &chemin);
    clips::supprimer(&etat(&app).stock, &chemin)
}

#[derive(Serialize)]
struct Conso {
    app_mo: f64,
    interface_mo: f64,
    /// Enregistreur des clips (FFmpeg et captures du son), compté à part : il ne tourne que si les clips sont activés
    clips_mo: f64,
    cpu: f64,
}

/// Consommation de R6 Cagoule elle-même, pour que l'utilisateur puisse la vérifier.
#[tauri::command]
fn conso() -> Conso {
    let moi = std::process::id();
    let procs = systeme::processus();
    // Descendants : processus WebView2 de l'interface
    let mut c = Conso { app_mo: 0.0, interface_mo: 0.0, clips_mo: 0.0, cpu: systeme::cpu_app() };
    for pid in systeme::famille(moi, &procs) {
        let mo = systeme::memoire(pid) as f64 / 1048576.0;
        let nom = procs.iter().find(|p| p.pid == pid).map(|p| p.nom.to_lowercase()).unwrap_or_default();
        if pid == moi {
            c.app_mo += mo;
        } else if nom.starts_with("ffmpeg") || nom == "r6-cagoule.exe" {
            // FFmpeg, et l'app relancée en capteur du son (Discord, micro)
            c.clips_mo += mo;
        } else {
            c.interface_mo += mo;
        }
    }
    c
}

#[tauri::command(async)]
fn demarrage_auto_get() -> bool {
    demarrage::actif()
}

#[tauri::command(async)]
fn demarrage_auto_set(actif: bool) -> Res<()> {
    demarrage::regler(actif)
}

#[tauri::command]
async fn maj_verifier(app: AppHandle) -> Res<maj::InfoMaj> {
    maj::verifier(&app).await
}

#[tauri::command]
async fn maj_installer(app: AppHandle) -> Res<bool> {
    maj::installer(&app).await
}

/// Les commandes lentes (disque, réseau) occupent chacune un fil jusqu'au bout. Par défaut il n'y en a qu'un par cœur :
/// les commandes rapides attendaient derrière. Un fil qui dort ne coûte presque rien.
fn preparer_commandes() {
    static FILS: std::sync::OnceLock<tokio::runtime::Runtime> = std::sync::OnceLock::new();
    let n = std::thread::available_parallelism().map_or(1, |n| n.get()).max(16);
    if let Ok(r) = tokio::runtime::Builder::new_multi_thread().worker_threads(n).thread_name("commandes").enable_all().build() {
        tauri::async_runtime::set(FILS.get_or_init(|| r).handle().clone());
    }
}

fn main() {
    preparer_commandes();
    tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, _args, _dossier| fenetres::ouvrir_principale(app)))
        .plugin(tauri_plugin_updater::Builder::new().build())
        .setup(|app| {
            let dossier = app.path().app_data_dir()?;
            diagnostic::installer(dossier.clone());
            // Premier lancement : clips, tracker et réglages repris de FPS Cagoule (copie)
            let repris = voisin::reprendre(&dossier);
            if repris {
                ubisoft::reprendre_identifiants();
            }
            let etat = Arc::new(Etat {
                rencontres: Mutex::new(rencontres::Rencontres::ouvrir(&dossier)),
                lieux: Mutex::new(lieux_r6::Lieux::ouvrir(&dossier)),
                ubisoft: Mutex::new(Default::default()),
                stock: Stockage::ouvrir(dossier),
                session: Mutex::new(None),
                conflit: Mutex::new(None),
                raccourci: Mutex::new(None),
                touche_tableau: Mutex::new(None),
                touche_tracker: Mutex::new(None),
                touches_navigation: Mutex::new(Vec::new()),
                degats: Mutex::new(Vec::new()),
                lobby: Mutex::new(None),
                degats_historique: Mutex::new(Default::default()),
            });
            {
                let etat = etat.clone();
                std::thread::spawn(move || {
                    if repris {
                        voisin::reprendre_ffmpeg(&etat.stock);
                        // Les clips ne marchent que si l'app tourne : elle prend le relais au démarrage de Windows
                        if etat.stock.donnees.lock().unwrap().reglages.clips {
                            let _ = demarrage::regler(true);
                        }
                    }
                    // Enregistreurs restés ouverts par une version d'avant : ils prenaient de la mémoire
                    systeme::arreter_orphelins(&clips::ffmpeg(&etat.stock));
                });
            }
            app.manage(etat);

            fenetres::creer_icone(app.handle())?;
            if !std::env::args().any(|a| a == "--cache") {
                fenetres::ouvrir_principale(app.handle());
            }
            jeux::lancer(app.handle().clone());
            // Anciens clips : repères remis en place sur la vidéo, sans se presser après le démarrage
            let app_clips = app.handle().clone();
            let _ = std::thread::Builder::new().name("recalage".into()).spawn(move || {
                std::thread::sleep(std::time::Duration::from_secs(45));
                jeux::garder_manches(&app_clips);
                jeux::recaler_anciens(&app_clips);
            });
            maj::lancer(app.handle().clone());
            pont_deck::lancer(app.handle().clone());
            // Touche des clips : la sauvegarde se fait dans son propre fil
            let app_touche = app.handle().clone();
            let raccourci = raccourci::Raccourci::lancer(move || {
                let app = app_touche.clone();
                std::thread::spawn(move || jeux::touche_clips(&app));
            });
            let e = app.state::<Arc<Etat>>().inner().clone();
            *e.raccourci.lock().unwrap() = raccourci;
            let app_tableau = app.handle().clone();
            *e.touche_tableau.lock().unwrap() = raccourci::Raccourci::lancer(move || fenetres::basculer_tableau(&app_tableau, "scores"));
            let app_tracker = app.handle().clone();
            *e.touche_tracker.lock().unwrap() = raccourci::Raccourci::lancer(move || fenetres::basculer_tableau(&app_tracker, "tracker"));
            // Navigation dans le tableau : ↑, ↓, Entrée → signal « tableau_touche » à sa fenêtre
            for (vk, nom) in [(0x26u32, "haut"), (0x28, "bas"), (0x0D, "entree")] {
                let app_nav = app.handle().clone();
                if let Some(r) = raccourci::Raccourci::lancer(move || {
                    use tauri::Emitter;
                    let _ = app_nav.emit_to("tableau", "tableau_touche", nom);
                }) {
                    e.touches_navigation.lock().unwrap().push((r, vk));
                }
            }
            appliquer_touche(&e);
            autoriser_dossiers_clips(app.handle());
            #[cfg(debug_assertions)]
            if std::env::var("R6_CAGOULE_ESSAI_PORT").is_ok() {
                fenetres::essai_tableau(app.handle());
            }
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            etat_app,
            jeux_installes,
            jeux_cartes,
            jeux_images_chercher,
            jeu_lancer,
            comptes_steam,
            image_enregistrer,
            profils_get,
            profils_set,
            reglages_get,
            reglages_set,
            clips_etat,
            degats_manches,
            r6_comptes,
            r6_parties,
            r6_historique,
            r6_points,
            r6_bilan,
            r6_lieux,
            r6_lieux_partie,
            r6_sites,
            r6_sites_joues,
            r6_duels,
            r6_lieux_relire,
            r6_session,
            r6_replays,
            r6_partie_lue,
            r6_videos,
            r6_video,
            r6_videos_place,
            sauvegarde_envoyer,
            sauvegarde_lire,
            r6_duos,
            r6_plein_ecran,
            r6_sans_bordure,
            r6_stats,
            r6_saisons,
            r6_chercher,
            ubisoft_connecter,
            ubisoft_deconnecter,
            degats_garder,
            clips_parcourir,
            clips_dossier_regler,
            partage_regler,
            clips_partager,
            clips_poster_discord,
            clips_journal,
            diagnostic_moteur,
            clips_ne_plus_partager,
            clips_exporter,
            clips_bestof,
            clips_bestof_arreter,
            clips_pistes,
            clips_installer,
            clips_regler,
            tableau_regler,
            tableau_vue,
            r6_saisons_joueurs,
            r6_agents,
            r6_agents_saison,
            r6_cle,
            clips_locaux,
            clips_envoyer_locaux,
            clips_liste,
            clips_ouvrir,
            clips_fiche_r6,
            clips_resumes,
            clips_vue_r6,
            clips_favori,
            clips_lecture,
            clips_copies_revoir,
            clips_decaler,
            clips_supprimer,
            conso,
            demarrage_auto_get,
            demarrage_auto_set,
            maj_verifier,
            maj_installer,
        ])
        .build(tauri::generate_context!())
        .expect("démarrage de R6 Cagoule")
        .run(|app, ev| match ev {
            // Fenêtre fermée : l'app reste dans la zone de notification, sans interface en mémoire
            RunEvent::ExitRequested { api, code: None, .. } => api.prevent_exit(),
            RunEvent::Exit => {
                if let Some(e) = app.try_state::<Arc<Etat>>() {
                    jeux::terminer(app, &e);
                }
            }
            _ => {}
        });
}

// Tests sur un vrai Windows (lancés par la CI GitHub sur windows-latest)
#[cfg(test)]
mod tests_windows {
    use super::*;

    #[test]
    fn processus() {
        let procs = systeme::processus();
        assert!(procs.iter().any(|p| p.pid == std::process::id()));
        assert!(systeme::memoire(std::process::id()) > 0);
    }

    #[test]
    fn jeux_installes() {
        // Faux jeu : l'exe « Shipping » passe en premier, puis le plus gros ; installeurs et anti-triche écartés
        let d = std::env::temp_dir().join("r6-cagoule-test-jeu");
        let _ = std::fs::remove_dir_all(&d);
        let gros = vec![0u8; 3 << 20];
        let moyen = vec![0u8; 2 << 20];
        for (f, contenu) in [
            ("MonJeu.exe", &moyen),
            ("unins000.exe", &gros),
            (r"_CommonRedist\vc_redist.x64.exe", &gros),
            (r"EasyAntiCheat\EasyAntiCheat_EOS_Setup.exe", &gros),
            (r"MonJeu\Binaries\Win64\MonJeu-Win64-Shipping.exe", &moyen),
            ("CrashReporter.exe", &gros),
            ("petit.exe", &vec![0u8; 1000]),
        ] {
            let p = d.join(f);
            std::fs::create_dir_all(p.parent().unwrap()).unwrap();
            std::fs::write(p, contenu).unwrap();
        }
        assert_eq!(bibliotheques::exes_du_jeu(&d), vec!["MonJeu-Win64-Shipping.exe", "MonJeu.exe"]);
        let _ = std::fs::remove_dir_all(&d);
        // Aucun jeu sur le PC de GitHub : la recherche se fait sans erreur
        let _ = bibliotheques::chercher();
    }

    #[test]
    fn carte_graphique_reconnue() {
        let _ = gpu::principale();
        assert_eq!(gpu::decrire("NVIDIA GeForce RTX 3060", r"pci\ven_10de&dev_2503").fabricant, "nvidia");
        let rx = gpu::decrire("AMD Radeon RX 7800 XT", r"pci\ven_1002&dev_747e");
        assert!(rx.fabricant == "amd" && rx.dediee);
        assert!(!gpu::decrire("AMD Radeon(TM) Graphics", r"pci\ven_1002&dev_1638").dediee);
    }
}
