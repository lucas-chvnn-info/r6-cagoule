// Surveillance des parties en arrière-plan : clips, replays de R6, dégâts, tableau.
// Un seul fil qui dort la plupart du temps : un instantané des processus toutes les 4 s.

use crate::config::{est_exe_r6, Stockage};
use crate::systeme;
use serde::Serialize;
use std::path::PathBuf;
use std::sync::{Arc, Mutex};
use std::thread;
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};
use tauri::{AppHandle, Emitter, Manager};

pub struct EnCours {
    pub profil: String,
    pub exe: String,
    pub pid: u32,
    debut: Instant,
    /// Enregistrement pour les clips (arrêté et tampon effacé quand il est lâché)
    pub enregistreur: Option<crate::clips::Enregistreur>,
    /// Replays de manches de R6 déjà traités pour les clips automatiques
    replays_vus: Vec<PathBuf>,
    debut_systeme: SystemTime,
    /// Compte Ubisoft qui joue (lu dans le premier replay de la partie), pour nommer les clips de la touche
    pseudo_r6: Option<String>,
    /// Clips faits à la touche pendant la partie : (fichier, instant de la première image, durée en s), pour y ajouter les repères des kills
    clips_manuels: Vec<(PathBuf, SystemTime, f64)>,
    /// Dossiers « MatchReplay » de R6 trouvés pour cette partie
    dossiers_replays: Vec<PathBuf>,
    /// Démarrage de l'enregistrement déjà tenté pour cette partie
    clips_lances: bool,
    /// Recherche des dossiers de replays déjà notée dans le journal
    replays_cherches: bool,
    /// Anciennes parties des dossiers de replays déjà relues pour l'historique des rencontres
    rencontres_relues: bool,
    /// Replays en cours d'écriture essayés pour le lobby : nombre d'essais (u8::MAX = lu)
    lobby_essais: std::collections::HashMap<PathBuf, u8>,
    /// Ce que l'app a fait pour cette partie, montré à l'accueil
    pub actions: Vec<String>,
    /// Pourquoi l'enregistrement n'a pas pu démarrer
    pub clips_erreur: Option<String>,
}

pub struct Etat {
    pub stock: Stockage,
    pub session: Mutex<Option<EnCours>>,
    /// Ancien FPS Cagoule ouvert, qui enregistre aussi : R6 Cagoule est en pause
    pub conflit: Mutex<Option<crate::voisin::Conflit>>,
    /// Touche de sauvegarde des clips (raccourci global)
    pub raccourci: Mutex<Option<crate::raccourci::Raccourci>>,
    /// Tableau de la partie de R6 (enregistrée seulement pendant le jeu : Ctrl+X reste « couper » ailleurs)
    pub touche_tableau: Mutex<Option<crate::raccourci::Raccourci>>,
    pub touche_tracker: Mutex<Option<crate::raccourci::Raccourci>>,
    /// ↑ ↓ Entrée pour naviguer dans le tableau : (touche, virtual-key), prises seulement tant qu'il est ouvert
    pub touches_navigation: Mutex<Vec<(crate::raccourci::Raccourci, u32)>>,
    /// Dégâts de la dernière manche de R6 (fenêtre de fin de manche)
    /// Dégâts des manches de R6 lues depuis le lancement (fenêtre de fin de manche : la dernière et celles d'avant)
    pub degats: Mutex<Vec<crate::degats_r6::Bilan>>,
    /// Joueurs de la partie en cours avant la fin de la première manche (replay lu pendant son écriture)
    pub lobby: Mutex<Option<crate::degats_r6::Lobby>>,
    /// Coups de chaque tireur (« pseudo|opérateur ») dans les manches déjà lues : dégât de base pour les zones touchées
    pub degats_historique: Mutex<std::collections::HashMap<String, Vec<u32>>>,
    /// Joueurs croisés dans R6 (rencontres.json)
    pub rencontres: Mutex<crate::rencontres::Rencontres>,
    /// Lieux de tes kills et morts (lieux-r6.json), pour la carte de chaleur
    pub lieux: Mutex<crate::lieux_r6::Lieux>,
    /// Stats Ubisoft des joueurs croisés : profil → (demandées à, stats ; None = rien reçu, nom caché…)
    pub ubisoft: Mutex<std::collections::HashMap<String, (Instant, Option<crate::ubisoft::StatsUbi>)>>,
}

/// Durée de vie des stats en cache : plus courte pour tes comptes, dont l'app garde la courbe des points
fn stats_perimees(miens: &[String], profil: &str, age: Duration) -> bool {
    age > Duration::from_secs(60 * if miens.iter().any(|m| m == profil) { 4 } else { 20 })
}

fn mes_profils(etat: &Etat) -> Vec<String> {
    etat.rencontres.lock().unwrap().comptes().into_iter().map(|c| c.profil).collect()
}

/// Stats Ubisoft de profils, depuis le cache (20 min, 4 pour tes comptes) ou la source : le compte Ubisoft perso s'il y en a un,
/// sinon le serveur R6 Cagoule. Chaque saison reçue est aussi gardée sur le PC. None = rien reçu (nom caché…).
pub fn stats_ubisoft(etat: &Etat, joueurs: &[(String, String)]) -> Result<std::collections::HashMap<String, Option<crate::ubisoft::StatsUbi>>, String> {
    let (actif, perso, serveur) = {
        let r = &etat.stock.donnees.lock().unwrap().reglages;
        (r.tracker_r6, r.ubisoft_pseudo.is_some(), r.tracker_serveur.clone())
    };
    if !actif {
        return Err("Le tracker est désactivé.".into());
    }
    let joueurs: Vec<(String, String)> = joueurs.iter().filter(|(p, _)| !p.is_empty() && !p.starts_with("pseudo:")).map(|(p, n)| (p.to_lowercase(), n.clone())).collect();
    let profils: Vec<String> = joueurs.iter().map(|(p, _)| p.clone()).collect();
    let miens = mes_profils(etat);
    let manquants: Vec<(String, String)> = {
        let cache = etat.ubisoft.lock().unwrap();
        // Saison dépassée : la source se met à jour juste après la première demande, on repasse au bout d'une minute
        let vieille = |s: &Option<crate::ubisoft::StatsUbi>| {
            s.as_ref().is_some_and(|s| crate::ubisoft::vieille_saison(s, cache.values().filter_map(|(_, s)| s.as_ref().map(|s| s.saison))))
        };
        let perime = |p: &str, t: &Instant, s: &Option<crate::ubisoft::StatsUbi>| s.as_ref().is_some_and(|s| s.ancien) || stats_perimees(&miens, p, t.elapsed()) || (t.elapsed() > Duration::from_secs(50) && vieille(s));
        joueurs.iter().filter(|(p, _)| cache.get(p).is_none_or(|(t, s)| perime(p, t, s))).cloned().collect()
    };
    if !manquants.is_empty() {
        // Profils répondus (avec ou sans stats) ; les autres ne sont pas mis en cache et seront redemandés
        let (mut recues, repondus): (std::collections::HashMap<String, crate::ubisoft::StatsUbi>, Vec<String>) = if perso {
            (crate::ubisoft::stats(&manquants.iter().map(|(p, _)| p.clone()).collect::<Vec<_>>())?, manquants.iter().map(|(p, _)| p.clone()).collect())
        } else {
            // Des points tout frais, mais une seule fois par partie classée : les appels de la source sont comptés
            let frais = manquants.iter().all(|(p, _)| miens.contains(p)) && POINTS_FRAIS.swap(false, std::sync::atomic::Ordering::SeqCst);
            let r = crate::ubisoft::stats_serveur(&serveur, &manquants, frais)?;
            let repondus = r.keys().cloned().collect();
            (r.into_iter().filter_map(|(p, s)| s.map(|s| (p, s))).collect(), repondus)
        };
        // Plusieurs joueurs arrivent en même temps : un seul à la fois écrit les fichiers
        static ECRITURE: Mutex<()> = Mutex::new(());
        let _une = ECRITURE.lock().unwrap();
        crate::ubisoft::pics_generaux(etat.stock.dossier(), &mut recues);
        let ms = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_millis() as u64).unwrap_or(0);
        crate::ubisoft::noter_points(etat.stock.dossier(), &miens, &recues, ms);
        let mut cache = etat.ubisoft.lock().unwrap();
        for p in &repondus {
            cache.insert(p.clone(), (Instant::now(), recues.remove(p)));
        }
    }
    let cache = etat.ubisoft.lock().unwrap();
    // Seulement les joueurs connus : un absent n'a pas encore pu être chargé (≠ null : aucune stat)
    Ok(profils.iter().filter_map(|p| cache.get(p).map(|(_, s)| (p.clone(), s.clone()))).collect())
}

/// Joueurs dont les stats sont demandées en même temps (limite de la source)
const EN_PARALLELE: usize = 4;
/// Joueurs que la source n'a pas pu donner : redemandés tous ensemble, ce nombre de fois (5 min environ). Le serveur les
/// charge derrière : redemander ne lui coûte rien. Avec son propre compte Ubisoft, chaque demande compte : 4 seulement.
const RELANCES: u32 = 40;
const RELANCES_PERSO: u32 = 4;

/// Stats Ubisoft des profils pas encore en cache, en arrière-plan, joueur par joueur : chacun s'affiche dès qu'il arrive
/// (« degats » prévient les fenêtres), sans attendre le plus lent. Ceux déjà vus cette saison montrent d'abord leur
/// dernière photo. Leurs saisons passées suivent, pour que le tracker soit prêt avant d'être ouvert.
pub fn rafraichir_ubisoft(app: &AppHandle, joueurs: Vec<(String, String)>) {
    use std::sync::atomic::{AtomicBool, Ordering};
    static EN_COURS: AtomicBool = AtomicBool::new(false);
    // Dernière liste demandée : une nouvelle partie pendant un chargement n'attend pas la suivante
    static VOULUS: Mutex<Vec<(String, String)>> = Mutex::new(Vec::new());
    let etat = app.state::<Arc<Etat>>();
    if !etat.stock.donnees.lock().unwrap().reglages.tracker_r6 {
        return;
    }
    if stats_manquantes(&etat, &joueurs).is_empty() {
        return;
    }
    *VOULUS.lock().unwrap() = joueurs;
    if EN_COURS.swap(true, Ordering::SeqCst) {
        return;
    }
    let app = app.clone();
    let _ = thread::Builder::new().name("ubisoft".into()).spawn(move || {
        let _fin = Apres(Some(|| EN_COURS.store(false, Ordering::SeqCst)));
        let etat = app.state::<Arc<Etat>>();
        let (mut liste, mut relances, mut premier) = (Vec::new(), 0, true);
        let (mut depart, mut derniere_erreur) = (Instant::now(), String::new());
        loop {
            let voulus = VOULUS.lock().unwrap().clone();
            if voulus != liste {
                (liste, relances, premier, depart) = (voulus, 0, true, Instant::now());
            }
            let manquants = stats_manquantes(&etat, &liste);
            if manquants.is_empty() {
                if relances > 0 {
                    crate::clips::noter(&etat.stock, &format!("Stats : tous les joueurs sont là, {:.0} s après la première demande", depart.elapsed().as_secs_f32()));
                }
                break;
            }
            if premier {
                premier = false;
                if montrer_photos(&etat, &manquants) {
                    let _ = app.emit("degats", ());
                }
                let (debut, suivant) = (Instant::now(), std::sync::atomic::AtomicUsize::new(0));
                thread::scope(|s| {
                    for _ in 0..EN_PARALLELE.min(manquants.len()) {
                        s.spawn(|| {
                            while let Some(j) = manquants.get(suivant.fetch_add(1, Ordering::SeqCst)) {
                                if stats_ubisoft(&etat, std::slice::from_ref(j)).is_ok_and(|r| !r.is_empty()) {
                                    let _ = app.emit("degats", ());
                                }
                            }
                        });
                    }
                });
                let restent = stats_manquantes(&etat, &liste).len();
                if manquants.len() > 1 {
                    crate::clips::noter(&etat.stock, &format!("Stats : {} joueurs sur {} en {:.1} s", manquants.len().saturating_sub(restent), manquants.len(), debut.elapsed().as_secs_f32()));
                }
                prelire_saisons(&etat, &liste);
                continue;
            }
            let perso = etat.stock.donnees.lock().unwrap().reglages.ubisoft_pseudo.is_some();
            if relances >= if perso { RELANCES_PERSO } else { RELANCES } {
                crate::clips::noter(&etat.stock, &format!("Stats : {} joueurs jamais arrivés en {:.0} s", manquants.len(), depart.elapsed().as_secs_f32()));
                break;
            }
            relances += 1;
            thread::sleep(Duration::from_secs(8));
            match stats_ubisoft(&etat, &manquants) {
                Ok(_) if stats_manquantes(&etat, &manquants).len() < manquants.len() => {
                    let _ = app.emit("degats", ());
                    prelire_saisons(&etat, &liste);
                }
                Ok(_) => {}
                Err(e) => {
                    // Une panne passagère n'arrête pas les essais ; la même erreur n'est notée qu'une fois
                    if e != derniere_erreur {
                        crate::clips::noter(&etat.stock, &format!("Stats Ubisoft : {e}"));
                        derniere_erreur = e;
                    }
                    if perso {
                        break;
                    }
                }
            }
        }
    });
}

/// Joueurs de la liste dont les stats sont absentes ou trop vieilles
fn stats_manquantes(etat: &Etat, joueurs: &[(String, String)]) -> Vec<(String, String)> {
    let miens = mes_profils(etat);
    let cache = etat.ubisoft.lock().unwrap();
    joueurs
        .iter()
        .filter(|(p, _)| !p.is_empty() && !p.starts_with("pseudo:"))
        .map(|(p, n)| (p.to_lowercase(), n.clone()))
        .filter(|(p, _)| cache.get(p).is_none_or(|(t, s)| s.as_ref().is_some_and(|s| s.ancien) || stats_perimees(&miens, p, t.elapsed())))
        .collect()
}

/// Joueurs déjà vus cette saison : leur dernière photo, remplacée dès que leurs stats arrivent
fn montrer_photos(etat: &Etat, manquants: &[(String, String)]) -> bool {
    let profils: Vec<String> = manquants.iter().map(|(p, _)| p.clone()).collect();
    let photos = crate::ubisoft::dernieres_photos(etat.stock.dossier(), &profils);
    let mut cache = etat.ubisoft.lock().unwrap();
    let mut change = false;
    for (p, s) in photos {
        cache.entry(p).or_insert_with(|| {
            change = true;
            (Instant::now(), Some(s))
        });
    }
    change
}

/// Saisons passées des joueurs, gardées en mémoire (30 min) pour l'ouverture du tracker
fn prelire_saisons(etat: &Etat, joueurs: &[(String, String)]) {
    let base = etat.stock.donnees.lock().unwrap().reglages.tracker_serveur.clone();
    let profils: Vec<String> = joueurs.iter().map(|(p, _)| p.clone()).collect();
    if profils.len() > 1 {
        crate::ubisoft::saisons_joueurs(&base, &profils);
    }
}

/// Une manche classée a été jouée depuis le dernier relevé des points
static CLASSEE_JOUEE: std::sync::atomic::AtomicBool = std::sync::atomic::AtomicBool::new(false);
/// La prochaine demande de tes stats passe devant la mémoire du serveur
static POINTS_FRAIS: std::sync::atomic::AtomicBool = std::sync::atomic::AtomicBool::new(false);

/// Après une partie ou à la sortie du jeu : un relevé de tes points, sinon ils ne seraient vus qu'à la partie suivante.
/// Quelques minutes après, le temps qu'Ubisoft les compte.
fn relever_points(app: &AppHandle) {
    let app = app.clone();
    let _ = thread::Builder::new().name("points".into()).spawn(move || {
        thread::sleep(Duration::from_secs(250));
        let compte = app.state::<Arc<Etat>>().rencontres.lock().unwrap().comptes().into_iter().next();
        if let Some(c) = compte {
            use std::sync::atomic::Ordering;
            if CLASSEE_JOUEE.swap(false, Ordering::SeqCst) {
                POINTS_FRAIS.store(true, Ordering::SeqCst);
                // Périmées, mais toujours affichées si la source ne répond pas
                if let (Some(x), Some(t)) = (app.state::<Arc<Etat>>().ubisoft.lock().unwrap().get_mut(&c.profil.to_lowercase()), Instant::now().checked_sub(Duration::from_secs(300))) {
                    x.0 = t;
                }
            }
            rafraichir_ubisoft(&app, vec![(c.profil, c.pseudo)]);
        }
    });
}

/// À chaque manche : relève les points quand une partie classée se termine (ou qu'une autre commence après un abandon)
fn suivre_partie(app: &AppHandle, partie: &str, manche: &crate::replays_r6::Manche) {
    use std::sync::atomic::Ordering;
    static DERNIERE: Mutex<String> = Mutex::new(String::new());
    let autre = {
        let mut d = DERNIERE.lock().unwrap();
        let autre = !d.is_empty() && *d != partie;
        *d = partie.to_string();
        autre
    };
    let avant = CLASSEE_JOUEE.load(Ordering::SeqCst);
    let classee = matches!(manche.mode(), Some("flex" | "solo_duo" | "classee"));
    if classee {
        CLASSEE_JOUEE.store(true, Ordering::SeqCst);
    }
    if (classee && manche.classee_finie()) || (autre && avant) {
        relever_points(app);
    }
}

#[derive(Serialize, Clone)]
pub struct InfoJeu {
    pub nom: String,
    pub r6: bool,
    pub depuis_s: u64,
    pub actions: Vec<String>,
}

impl Etat {
    pub fn info_jeu(&self) -> Option<InfoJeu> {
        self.session.lock().unwrap().as_ref().map(|s| InfoJeu {
            nom: s.profil.clone(),
            r6: est_exe_r6(&s.exe),
            depuis_s: s.debut.elapsed().as_secs(),
            actions: s.actions.clone(),
        })
    }
}

pub fn lancer(app: AppHandle) {
    thread::Builder::new()
        .name("surveillance-jeux".into())
        .spawn(move || loop {
            if !verifier(&app) {
                thread::sleep(Duration::from_secs(4));
                continue;
            }
            // En jeu : les replays sont regardés chaque seconde (juste des dates de fichiers), le reste toutes les 3 s
            for _ in 0..2 {
                thread::sleep(Duration::from_secs(1));
                let etat = app.state::<Arc<Etat>>();
                // Seulement une fois le dossier des replays trouvé : le chercher coûte plus cher
                let pid = etat.session.lock().unwrap().as_ref().filter(|s| !s.dossiers_replays.is_empty()).map(|s| s.pid);
                if let Some(pid) = pid {
                    surveiller_replays(&app, &etat, pid);
                }
            }
            thread::sleep(Duration::from_secs(1));
        })
        .expect("fil de surveillance");
}

/// Hors des parties, toutes les 5 min : clips gardés sur le PC pendant une panne du serveur, envoyés s'il répond
fn envoyer_clips_en_attente(app: &AppHandle, etat: &Etat) {
    use std::sync::atomic::{AtomicBool, Ordering};
    static EN_COURS: AtomicBool = AtomicBool::new(false);
    static DERNIER: Mutex<Option<Instant>> = Mutex::new(None);
    {
        let mut d = DERNIER.lock().unwrap();
        if d.is_some_and(|t| t.elapsed() < Duration::from_secs(300)) || !crate::clips::a_des_clips_en_attente(&etat.stock) {
            return;
        }
        *d = Some(Instant::now());
    }
    if EN_COURS.swap(true, Ordering::SeqCst) {
        return;
    }
    let app = app.clone();
    thread::spawn(move || {
        let etat = app.state::<Arc<Etat>>();
        if crate::clips::envoyer_en_attente(&etat.stock) > 0 {
            let _ = app.emit("clips_miniatures", ());
        }
        EN_COURS.store(false, Ordering::SeqCst);
    });
}

static COPIES_VUES: Mutex<Option<Instant>> = Mutex::new(None);

/// Limite changée ou favori ajouté : les copies sont revues au prochain passage
pub fn revoir_copies() {
    *COPIES_VUES.lock().unwrap() = None;
}

/// Hors des parties, tous les quarts d'heure : copies des clips du serveur sur ce PC, arrêtées dès qu'un jeu démarre
fn copier_clips(app: &AppHandle) {
    use std::sync::atomic::{AtomicBool, Ordering};
    static EN_COURS: AtomicBool = AtomicBool::new(false);
    static LANCEE: Mutex<Option<Instant>> = Mutex::new(None);
    // Pas pendant la première minute : le PC démarre peut-être
    if LANCEE.lock().unwrap().get_or_insert_with(Instant::now).elapsed() < Duration::from_secs(60) || EN_COURS.load(Ordering::SeqCst) {
        return;
    }
    {
        let mut d = COPIES_VUES.lock().unwrap();
        if d.is_some_and(|t| t.elapsed() < Duration::from_secs(900)) {
            return;
        }
        *d = Some(Instant::now());
    }
    EN_COURS.store(true, Ordering::SeqCst);
    let app = app.clone();
    thread::spawn(move || {
        let etat = app.state::<Arc<Etat>>();
        crate::copies::synchroniser(&etat.stock, &|| etat.session.lock().unwrap().is_none());
        EN_COURS.store(false, Ordering::SeqCst);
    });
}

/// Renvoie vrai si un jeu est en cours.
fn verifier(app: &AppHandle) -> bool {
    let etat = app.state::<Arc<Etat>>();
    let procs = systeme::processus();
    suivre_conflit(app, &etat, &procs);
    let pid_en_cours = etat.session.lock().unwrap().as_ref().map(|s| s.pid);
    match pid_en_cours {
        Some(pid) => {
            if !procs.iter().any(|p| p.pid == pid) {
                let r6 = etat.session.lock().unwrap().as_ref().is_some_and(|s| est_exe_r6(&s.exe));
                terminer(app, &etat);
                if r6 {
                    relever_points(app);
                }
                return false;
            }
            lancer_clips_si_besoin(app, &etat, pid);
            surveiller_clips(app, &etat, pid);
            surveiller_replays(app, &etat, pid);
            true
        }
        None => {
            envoyer_clips_en_attente(app, &etat);
            copier_clips(app);
            // L'ancien FPS Cagoule s'occupe déjà de la partie : on ne fait rien en double
            if etat.conflit.lock().unwrap().is_some() {
                return false;
            }
            let (profils, autres) = {
                let d = etat.stock.donnees.lock().unwrap();
                (d.profils.clone(), d.reglages.autres_jeux)
            };
            for p in procs.iter() {
                let trouve = profils.iter().find(|pr| (pr.est_r6() || (autres && pr.actif)) && pr.exes.iter().any(|e| e.eq_ignore_ascii_case(&p.nom)));
                if let Some(profil) = trouve {
                    demarrer(app, &etat, profil, p.pid, &p.nom);
                    return true;
                }
            }
            false
        }
    }
}

/// FPS Cagoule 0.37 ou moins ouvert avec ses clips : R6 Cagoule lui laisse la touche et la partie, et le dit
fn suivre_conflit(app: &AppHandle, etat: &Etat, procs: &[systeme::Processus]) {
    let c = crate::voisin::conflit(etat.stock.dossier(), procs);
    {
        let mut avant = etat.conflit.lock().unwrap();
        if *avant == c {
            return;
        }
        *avant = c.clone();
    }
    if c.is_some() {
        terminer(app, etat);
    }
    appliquer_touche(etat);
    let _ = app.emit("conflit", c);
}

/// Enregistre la touche des clips auprès de Windows (ou la retire si les clips sont coupés). Faux si elle est déjà prise.
pub fn appliquer_touche(e: &Etat) -> bool {
    let libre = e.conflit.lock().unwrap().is_none();
    let (actif, touche) = {
        let d = e.stock.donnees.lock().unwrap();
        (d.reglages.clips && libre, d.reglages.clips_touche.clone())
    };
    let r = e.raccourci.lock().unwrap();
    let Some(r) = r.as_ref() else { return false };
    r.changer(touche.modificateurs, if actif { touche.vk } else { 0 })
}

/// Touches du tableau et du tracker : prises pendant une partie de R6, rendues sinon.
/// Faux pour celle qu'une autre appli utilise déjà : (tableau, tracker)
pub fn appliquer_touches_tableau(e: &Etat) -> (bool, bool) {
    let en_jeu = e.session.lock().unwrap().as_ref().is_some_and(|s| est_exe_r6(&s.exe));
    let (actif, tableau, tracker) = {
        let d = e.stock.donnees.lock().unwrap();
        (d.reglages.tableau_r6 && en_jeu, d.reglages.tableau_touche.clone(), d.reglages.tracker_touche.clone())
    };
    let prendre = |r: &Mutex<Option<crate::raccourci::Raccourci>>, touche: &crate::config::Touche| {
        let r = r.lock().unwrap();
        let Some(r) = r.as_ref() else { return false };
        // Tab et souris : lues par `suivre_touches`, jamais prises au jeu
        if crate::raccourci::a_maintenir(touche.modificateurs, touche.vk) {
            r.changer(0, 0);
            return true;
        }
        // Hors partie, la touche est prise puis rendue : une touche déjà utilisée se voit dès le réglage
        let ok = r.changer(touche.modificateurs, touche.vk);
        if !actif {
            r.changer(0, 0);
        }
        ok
    };
    (prendre(&e.touche_tableau, &tableau), prendre(&e.touche_tracker, &tracker))
}

/// Touches à maintenir (Tab, boutons de côté de la souris) : le tableau est là tant qu'elles sont enfoncées dans le jeu.
/// Le jeu les reçoit aussi. Un fil pendant la partie, presque à l'arrêt si aucune touche de ce genre n'est choisie.
fn suivre_touches(app: &AppHandle, pid: u32) {
    use crate::{fenetres, raccourci};
    let app = app.clone();
    std::thread::spawn(move || {
        let e = app.state::<std::sync::Arc<Etat>>().inner().clone();
        let mut tenue: Option<u32> = None;
        let mut cache: Option<Instant> = None;
        let mut touches: Vec<(u32, &'static str)> = Vec::new();
        let mut molette = true;
        for tour in 0u64.. {
            // Réglages relus deux fois par seconde : une touche changée en pleine partie marche tout de suite
            if tour % 20 == 0 || (touches.is_empty() && !fenetres::tableau_visible()) {
                if e.session.lock().unwrap().as_ref().is_none_or(|s| s.pid != pid) {
                    break;
                }
                let d = e.stock.donnees.lock().unwrap();
                let r = &d.reglages;
                touches = [(&r.tableau_touche, "scores"), (&r.tracker_touche, "tracker")]
                    .into_iter()
                    .filter(|(t, _)| r.tableau_r6 && raccourci::a_maintenir(t.modificateurs, t.vk))
                    .map(|(t, v)| (t.vk, v))
                    .collect();
            }
            // Clic molette, tableau ouvert : la souris passe au tableau, un second clic la rend au jeu
            let visible = fenetres::tableau_visible();
            let bas = !visible || raccourci::enfoncee(0x04);
            let clic = bas && !std::mem::replace(&mut molette, bas);
            if crate::souris::active() {
                // Plein écran exclusif : le jeu est resté devant. Le clic molette qui la rend est vu par souris.rs
                if raccourci::premier_plan() != pid {
                    fenetres::rendre_souris(&app, false);
                }
            } else if fenetres::souris_prise() {
                let devant = raccourci::premier_plan();
                if devant != std::process::id() {
                    // Parti dans une autre fenêtre, ou revenu au jeu par lui-même
                    fenetres::rendre_souris(&app, false);
                } else if clic {
                    fenetres::rendre_souris(&app, true);
                }
            } else if clic && !crate::souris::vient_de_finir() && raccourci::premier_plan() == pid {
                fenetres::prendre_souris(&app);
            }
            match tenue {
                // Souris au tableau : il reste là même si la touche est relâchée
                Some(_) if fenetres::souris_prise() => {}
                Some(vk) if !raccourci::enfoncee(vk) || raccourci::premier_plan() != pid => {
                    fenetres::cacher_tableau(&app);
                    (tenue, cache) = (None, Some(Instant::now()));
                }
                None => {
                    if let Some((vk, vue)) = touches.iter().find(|(vk, _)| raccourci::enfoncee(*vk)).filter(|_| raccourci::premier_plan() == pid) {
                        fenetres::montrer_tableau(&app, vue);
                        (tenue, cache) = (Some(*vk), None);
                    } else if cache.is_some_and(|t| t.elapsed() > Duration::from_secs(90)) {
                        // Plus servi depuis un moment : sa mémoire est rendue au jeu (sauf s'il a été rouvert par une autre touche)
                        fenetres::oublier_tableau_cache(&app);
                        cache = None;
                    }
                }
                _ => {}
            }
            std::thread::sleep(Duration::from_millis(if touches.is_empty() && tenue.is_none() && !visible { 250 } else { 25 }));
        }
    });
}

fn demarrer(app: &AppHandle, etat: &Etat, profil: &crate::config::Profil, pid: u32, exe: &str) {
    let r6 = est_exe_r6(exe);
    *etat.session.lock().unwrap() = Some(EnCours {
        profil: profil.nom.clone(),
        exe: exe.to_string(),
        pid,
        debut: Instant::now(),
        actions: Vec::new(),
        enregistreur: None,
        replays_vus: Vec::new(),
        debut_systeme: SystemTime::now(),
        pseudo_r6: None,
        clips_manuels: Vec::new(),
        clips_lances: false,
        replays_cherches: false,
        rencontres_relues: false,
        lobby_essais: Default::default(),
        clips_erreur: None,
        dossiers_replays: Vec::new(),
    });
    if r6 {
        suivre_touches(app, pid);
    }
    if r6 && etat.stock.donnees.lock().unwrap().reglages.tableau_r6 {
        let (nom, nom_tracker) = {
            let r = &etat.stock.donnees.lock().unwrap().reglages;
            (r.tableau_touche.nom.clone(), r.tracker_touche.nom.clone())
        };
        let (pris, pris_tracker) = appliquer_touches_tableau(etat);
        if let Some(s) = etat.session.lock().unwrap().as_mut() {
            s.actions.push(if pris { format!("Tableau de la partie : {nom}") } else { format!("{nom} déjà utilisé par une autre appli (stats.cc ?) : tableau sans touche") });
            if !pris_tracker {
                s.actions.push(format!("{nom_tracker} déjà utilisé par une autre appli : tracker sans touche"));
            }
        }
    }
    lancer_clips_si_besoin(app, etat, pid);
    crate::fenetres::infobulle(app, &format!("R6 Cagoule : {}", profil.nom));
    let _ = app.emit("jeu", etat.info_jeu());
}

/// Fin de partie (ou fermeture de l'app) : l'enregistrement s'arrête et les touches sont rendues.
pub fn terminer(app: &AppHandle, etat: &Etat) {
    let Some(s) = etat.session.lock().unwrap().take() else { return };
    for t in [&etat.touche_tableau, &etat.touche_tracker] {
        if let Some(r) = t.lock().unwrap().as_ref() {
            r.changer(0, 0);
        }
    }
    crate::fenetres::fermer_tableau(app);
    crate::fenetres::infobulle(app, "R6 Cagoule");
    drop(s);
    let _ = app.emit("jeu", None::<InfoJeu>);
}

/// Démarre l'enregistrement à côté (FFmpeg met quelques secondes à confirmer qu'il tourne)
/// Démarre l'enregistrement une fois par partie, dès que les clips sont activés et FFmpeg installé
/// (aussi quand ils sont activés en pleine partie)
fn lancer_clips_si_besoin(app: &AppHandle, etat: &Etat, pid: u32) {
    if !etat.stock.donnees.lock().unwrap().reglages.clips || !crate::clips::installe(&etat.stock) {
        return;
    }
    let (jeu, exe) = {
        let mut session = etat.session.lock().unwrap();
        match session.as_mut().filter(|s| s.pid == pid && !s.clips_lances && s.enregistreur.is_none()) {
            Some(s) => {
                s.clips_lances = true;
                (s.profil.clone(), s.exe.clone())
            }
            None => return,
        }
    };
    demarrer_clips(app, pid, &jeu, &exe);
}

fn demarrer_clips(app: &AppHandle, pid: u32, jeu: &str, exe: &str) {
    let app = app.clone();
    let jeu = jeu.to_string();
    let exe = exe.to_string();
    let _ = thread::Builder::new().name("clips".into()).spawn(move || {
        let etat = app.state::<Arc<Etat>>();
        let resultat = crate::clips::demarrer(&etat.stock, &jeu, Some(&exe));
        let mut session = etat.session.lock().unwrap();
        match (session.as_mut(), resultat) {
            // La partie est toujours là : l'enregistrement lui appartient (sinon il s'arrête en étant lâché)
            (Some(s), Ok(e)) if s.pid == pid => {
                crate::clips::noter(&etat.stock, &format!("Enregistrement de {jeu} démarré ({:?})", e.encodeur));
                s.actions.push(format!("Clips : touche prête ({})", match e.encodeur {
                    crate::clips::Encodeur::Logiciel => "encodage par le processeur",
                    _ => "encodage par la carte graphique",
                }));
                s.enregistreur = Some(e);
            }
            (Some(s), Err(e)) if s.pid == pid => {
                crate::clips::noter(&etat.stock, &format!("Enregistrement de {jeu} impossible : {e}"));
                s.clips_erreur = Some(e.clone());
                s.actions.push(e);
            }
            _ => {}
        }
    });
}

/// L'enregistrement s'est arrêté, ou l'image ne vient plus (le jeu a changé la résolution ou passé en plein écran) :
/// on le relance en arrière-plan. Chaque passage du jeu à un autre écran compte : une soirée en fait plusieurs dizaines
const RELANCES_MAX: u32 = 150;

fn surveiller_clips(app: &AppHandle, etat: &Etat, pid: u32) {
    let mort = {
        let mut session = etat.session.lock().unwrap();
        match session.as_mut() {
            Some(s) => {
                let arrete = s.enregistreur.as_mut().is_some_and(|e| {
                    // Passé le maximum, on n'abandonne plus pour toute la partie : un essai par minute
                    if e.relances >= RELANCES_MAX && e.derniere_relance.is_some_and(|t| t.elapsed() < Duration::from_secs(60)) {
                        return false;
                    }
                    let mort = !e.vivant();
                    if mort || e.image_figee() {
                        e.raison = if mort { "FFmpeg arrêté" } else { "image figée" };
                        true
                    } else if !e.fenetre && !e.fenetre_reessayee && s.debut.elapsed() > Duration::from_secs(45) {
                        // La fenêtre du jeu n'existait pas encore au lancement : un essai de plus, une fois en jeu
                        e.fenetre_reessayee = true;
                        e.raison = "essai de la capture de fenêtre";
                        true
                    } else {
                        false
                    }
                });
                if arrete {
                    s.enregistreur.take()
                } else {
                    None
                }
            }
            None => None,
        }
    };
    let Some(mut enregistreur) = mort else { return };
    let app = app.clone();
    let _ = thread::Builder::new().name("clips".into()).spawn(move || {
        let etat = app.state::<Arc<Etat>>();
        let devant = if crate::raccourci::premier_plan() == pid { "jeu devant" } else { "jeu pas devant" };
        let derniere = enregistreur.derniere_erreur.lock().unwrap().clone().unwrap_or_default();
        let r = enregistreur.relancer(&etat.stock);
        crate::clips::noter(
            &etat.stock,
            &format!("Capture relancée ({}e fois, {}, {devant}{}){}", enregistreur.relances, enregistreur.raison, if derniere.is_empty() { String::new() } else { format!(" : {derniere}") }, r.as_ref().err().map(|e| format!(" — relance ratée : {e}")).unwrap_or_default()),
        );
        let mut session = etat.session.lock().unwrap();
        if let Some(s) = session.as_mut().filter(|s| s.pid == pid) {
            if enregistreur.relances >= RELANCES_MAX || r.is_err() {
                let detail = enregistreur.derniere_erreur.lock().unwrap().clone().or(r.err()).unwrap_or_else(|| "pas d'image".into());
                let message = format!("la capture de l'écran s'arrête sans cesse ({detail})");
                s.actions.push(format!("Clips : {message}"));
                s.clips_erreur = Some(message);
            } else {
                s.clips_erreur = None;
            }
            // Même raté, il est remis en place : la surveillance réessaiera au prochain passage
            s.enregistreur = Some(enregistreur);
        }
    });
}

/// Dossiers « MatchReplay » de R6 sur ce PC, jeu lancé ou non
pub fn dossiers_replays_r6(etat: &Etat) -> Vec<PathBuf> {
    use windows_sys::Win32::UI::Shell::FOLDERID_Documents;
    let connus = etat.session.lock().unwrap().as_ref().map(|s| s.dossiers_replays.clone()).unwrap_or_default();
    if !connus.is_empty() {
        return connus;
    }
    let Some(documents) = crate::dossiers::dossier_connu(&FOLDERID_Documents) else { return vec![] };
    let mut installs = crate::bibliotheques::dossiers_ubisoft();
    installs.extend(crate::bibliotheques::dossiers_steam());
    crate::replays_r6::dossiers_replays(&documents, None, &installs)
}

/// Ce que le dernier replay d'une partie dit d'elle
#[derive(serde::Serialize)]
pub struct PartieLue {
    pub map: Option<String>,
    pub mode: Option<&'static str>,
    pub manches: u32,
    pub nous: Option<u32>,
    pub eux: Option<u32>,
    pub operateur: Option<String>,
}

pub fn partie_lue(etat: &Etat, partie: &str) -> Option<serde_json::Value> {
    let l = crate::replays_r6::manches_de(&dossiers_replays_r6(etat), partie);
    let lue = l.last().and_then(|x| std::fs::read(&x.1).ok()).and_then(|o| crate::replays_r6::lire_debut(&o).ok());
    // Replay effacé par R6 : ce que l'app a gardé de la partie
    lue.and_then(|m| serde_json::to_value(resume_partie(&m)).ok()).or_else(|| crate::rounds::infos(&crate::rounds::racine(&etat.stock), partie))
}

fn resume_partie(m: &crate::replays_r6::Manche) -> PartieLue {
    let cote = m.mon_equipe_entete.map(|e| e as usize & 1);
    let operateur = m.moi.as_ref().and_then(|p| m.joueurs.iter().find(|j| j.pseudo == *p)).and_then(|j| j.operateur.clone());
    PartieLue { mode: m.mode(), manches: m.manche, nous: cote.map(|i| m.scores[i]), eux: cote.map(|i| m.scores[1 - i]), operateur, map: m.map.clone() }
}

/// Une manche lue dans son replay : gardée par l'app, sinon lue dans le replay de R6 (et gardée pour la prochaine fois)
pub fn vue_manche(etat: &Etat, partie: &str, manche: u32) -> Result<serde_json::Value, String> {
    let racine = crate::rounds::racine(&etat.stock);
    // Déjà gardée : affichée tout de suite, sans relire le replay
    if let Some(v) = crate::rounds::vue(&racine, partie, manche).filter(|_| crate::rounds::connue(&racine, partie, manche)) {
        return Ok(v);
    }
    let l = crate::replays_r6::manches_de(&dossiers_replays_r6(etat), partie);
    let Some((_, fichier)) = l.into_iter().find(|x| x.0 == manche) else {
        return crate::rounds::vue(&racine, partie, manche).ok_or_else(|| "Cette manche n'a pas été gardée : R6 efface ses replays au bout de quelques parties.".into());
    };
    let vue = garder_manche(&racine, partie, &fichier)?;
    serde_json::to_value(vue).map_err(|e| e.to_string())
}

/// Lit un replay entier, garde sa manche et la renvoie
fn garder_manche(racine: &std::path::Path, partie: &str, fichier: &std::path::Path) -> Result<crate::degats_r6::Vue, String> {
    let octets = std::fs::read(fichier).map_err(|e| format!("Replay illisible ({e})"))?;
    let (m, flux) = crate::replays_r6::lire_avec_flux(&octets)?;
    drop(octets);
    let bilan = crate::degats_r6::bilan(&flux, &m, &mut Default::default());
    let vue = crate::degats_r6::vue(&flux, &m, bilan.as_ref()).ok_or("Trajets illisibles dans ce replay.")?;
    crate::rounds::ranger(racine, partie, m.manche, &vue, &resume_partie(&m));
    Ok(vue)
}

/// Garde les manches encore sur le PC que l'app n'a pas : une à la fois, jamais pendant une partie
pub fn garder_manches(app: &AppHandle) {
    let etat = app.state::<Arc<Etat>>();
    let racine = crate::rounds::racine(&etat.stock);
    let dossiers = dossiers_replays_r6(&etat);
    let mut parties: Vec<String> = dossiers.iter().filter_map(|d| std::fs::read_dir(d).ok()).flat_map(|l| l.flatten()).map(|e| e.file_name().to_string_lossy().to_string()).collect();
    parties.sort();
    let mut n = 0;
    for partie in parties.iter().rev() {
        for (manche, fichier) in crate::replays_r6::manches_de(&dossiers, partie) {
            if crate::rounds::connue(&racine, partie, manche) || std::fs::metadata(&fichier).and_then(|m| m.modified()).ok().and_then(|t| t.elapsed().ok()).is_none_or(|a| a < Duration::from_secs(60)) {
                continue;
            }
            while etat.session.lock().unwrap().is_some() {
                thread::sleep(Duration::from_secs(60));
            }
            n += u32::from(garder_manche(&racine, partie, &fichier).is_ok());
            thread::sleep(Duration::from_millis(1500));
        }
    }
    if n > 0 {
        crate::clips::noter(&etat.stock, &format!("{n} manche(s) gardée(s)"));
    }
}

/// Vidéo d'une manche entière, prise dans le tampon de l'enregistreur et calée sur le chrono
fn garder_video(etat: &Etat, tampon: &std::path::Path, partie: &str, manche: &crate::replays_r6::Manche, modifie: SystemTime) {
    use crate::replays_r6::{instant, reel};
    let (racine, go) = (crate::rounds::racine(&etat.stock), etat.stock.donnees.lock().unwrap().reglages.rounds_go.clamp(5, 500) as u64);
    let (Some(debut), Some(fin)) = (instant(manche, 0.0, modifie), instant(manche, 0.0, modifie).and_then(|d| d.checked_add(Duration::from_secs_f64(reel(manche, manche.ecoule_fin as f64) + 4.0)))) else { return };
    let Some(sortie) = crate::rounds::chemin_video(&racine, partie, manche.manche) else { return };
    // Jamais au point de remplir le disque
    if crate::clips::place_libre(&racine).is_some_and(|l| l < 15 << 30) {
        return crate::clips::noter(&etat.stock, "Vidéo du round non gardée : moins de 15 Go libres sur le disque");
    }
    match crate::clips::sauver_manche(&etat.stock, tampon, debut, fin, &sortie) {
        Ok(s) => {
            let Some((origine, cale)) = caler_clip(&etat.stock, &s.chemin, manche, modifie, s.debut, s.duree) else { return };
            crate::rounds::noter_video(&racine, partie, manche.manche, origine, &manche.pauses, s.duree, cale);
            let retirees = crate::rounds::menage(&racine, go << 30);
            crate::clips::noter(&etat.stock, &format!("Manche {} : vidéo du round gardée ({:.0} s){}", manche.manche, s.duree, if retirees > 0 { format!(", {retirees} ancienne(s) retirée(s)") } else { String::new() }));
        }
        Err(e) => crate::clips::noter(&etat.stock, &format!("Manche {} : vidéo du round non gardée ({e})", manche.manche)),
    }
}

/// Fins de manche dans R6 : le replay (.rec) de chaque manche est lu pour la fenêtre des dégâts et les clips
/// automatiques (2 kills ou plus du joueur donnent un clip « 3K · Ace · Clubhouse » qui part 15 s avant le premier kill)
fn surveiller_replays(app: &AppHandle, etat: &Etat, pid: u32) {
    // Suivi R6 (désactivé par défaut) : la fenêtre des dégâts, le tableau Ctrl+X ou le tracker ont besoin des
    // dégâts de chaque manche, et les joueurs dès le début de la partie quand le jeu les écrit
    let (clips_auto, rounds, suivi) = {
        let r = &etat.stock.donnees.lock().unwrap().reglages;
        (r.clips_auto, r.rounds_video, [r.tableau_r6, r.tracker_r6, r.degats_fin_manche])
    };
    let degats = suivi.contains(&true);
    let infos = {
        let session = etat.session.lock().unwrap();
        session.as_ref().filter(|s| est_exe_r6(&s.exe)).map(|s| {
            (s.debut_systeme, s.replays_vus.clone(), s.enregistreur.as_ref().filter(|_| clips_auto || rounds).map(|e| (e.dossier.clone(), e.jeu.clone())))
        })
    };
    let Some((depuis, vus, enregistrement)) = infos else { return };
    noter_suivi(etat, pid, suivi);
    if enregistrement.is_none() && !degats {
        return;
    }
    // Dossiers des replays cherchés une fois par partie (puis tant qu'aucun n'existe : R6 le crée à la première manche)
    let dossiers = {
        let deja = etat.session.lock().unwrap().as_ref().map(|s| s.dossiers_replays.clone()).unwrap_or_default();
        if deja.is_empty() {
            use windows_sys::Win32::UI::Shell::FOLDERID_Documents;
            let Some(documents) = crate::dossiers::dossier_connu(&FOLDERID_Documents) else { return };
            let exe = systeme::chemin_exe(pid).map(PathBuf::from);
            // R6 peut tourner depuis une copie (AppData\Local\ubisoft\r6s\multiexe) : les replays restent dans
            // le dossier d'installation, cherché aussi dans Ubisoft Connect et les bibliothèques Steam
            let mut installs = crate::bibliotheques::dossiers_ubisoft();
            installs.extend(crate::bibliotheques::dossiers_steam());
            let trouves = crate::replays_r6::dossiers_replays(&documents, exe.as_deref(), &installs);
            if let Some(s) = etat.session.lock().unwrap().as_mut().filter(|s| s.pid == pid) {
                // Noté une fois (puis seulement quand un dossier apparaît)
                if !s.replays_cherches || !trouves.is_empty() {
                    crate::clips::noter(&etat.stock, &format!("Partie R6 ({}) : dossiers des replays {:?}", exe.as_deref().map(|p| p.display().to_string()).unwrap_or_default(), trouves));
                    s.replays_cherches = true;
                }
                s.dossiers_replays = trouves.clone();
            }
            trouves
        } else {
            deja
        }
    };
    if degats {
        relire_anciennes_parties(app, etat, pid, &dossiers);
    }
    for (fichier, modifie) in crate::replays_r6::manches_recentes(&dossiers, depuis) {
        // Fichier encore en cours d'écriture : on attendra le prochain passage, mais on essaie d'y lire le lobby
        let age = SystemTime::now().duration_since(modifie).unwrap_or_default();
        if !vus.contains(&fichier) && age < Duration::from_secs(4) && degats {
            lire_lobby(app, etat, pid, &fichier);
        }
        if vus.contains(&fichier) || age < Duration::from_secs(4) {
            continue;
        }
        if let Some(s) = etat.session.lock().unwrap().as_mut().filter(|s| s.pid == pid) {
            s.replays_vus.push(fichier.clone());
        }
        let (app, enregistrement) = (app.clone(), enregistrement.clone());
        let _ = thread::Builder::new().name("clip-auto".into()).spawn(move || {
            let etat = app.state::<Arc<Etat>>();
            let nom = fichier.file_name().map(|n| n.to_string_lossy().to_string()).unwrap_or_default();
            let octets = match std::fs::read(&fichier) {
                Ok(o) => o,
                Err(e) => return crate::clips::noter(&etat.stock, &format!("{nom} : illisible ({e})")),
            };
            let (manche, flux) = match crate::replays_r6::lire_avec_flux(&octets) {
                Ok(m) => m,
                Err(e) => return crate::clips::noter(&etat.stock, &format!("{nom} : replay non lu ({e})")),
            };
            drop(octets);
            // Partagé entre le calcul des dégâts et la fiche des clips
            let flux = Arc::new(flux);
            let partie_dossier = fichier.parent().and_then(|d| d.file_name()).map(|n| n.to_string_lossy().to_string()).unwrap_or_default();
            // D'abord les joueurs et les kills, même suivi coupé (quelques ms) : le tableau n'attend aucun calcul
            let rapide = crate::degats_r6::bilan_rapide(&flux, &manche, &partie_dossier);
            let joueurs: Vec<_> = rapide.joueurs.iter().map(|j| (j.profil.clone(), j.pseudo.clone())).collect();
            let lobby = match etat.session.lock().unwrap().as_ref().and_then(|s| s.lobby_essais.get(&fichier).copied()) {
                Some(u8::MAX) => "lu avant la fin".to_string(),
                n => format!("{} essai(s)", n.unwrap_or(0)),
            };
            crate::clips::noter(&etat.stock, &format!("{nom} : manche {} lue, {} joueurs au tableau (lobby : {lobby})", manche.manche, joueurs.len()));
            publier(&etat, rapide.clone());
            let _ = app.emit("degats", ());
            if degats {
                // Les stats et les dégâts, chacun à part : ni l'un ni l'autre ne peut retarder le clip
                {
                    let (app, manche, partie) = (app.clone(), manche.clone(), partie_dossier.clone());
                    let _ = thread::Builder::new().name("suivi".into()).spawn(move || {
                        rafraichir_ubisoft(&app, joueurs);
                        suivre_partie(&app, &partie, &manche);
                    });
                }
                let (app, manche, nom, flux, partie) = (app.clone(), manche.clone(), nom.clone(), flux.clone(), partie_dossier.clone());
                let _ = thread::Builder::new().name("degats".into()).spawn(move || calculer_degats(&app, &manche, &flux, rapide, partie, &nom));
            }
            // Le reste passe après le jeu
            crate::systeme::apres_le_jeu();
            let Some((tampon, jeu)) = enregistrement else { return };
            crate::clips::noter(&etat.stock, &format!("{nom} : compte {:?}, {} kill(s), titre {:?}", manche.moi, manche.mes_kills().len(), crate::replays_r6::titre_clip(&manche)));
            let manuels = {
                let mut session = etat.session.lock().unwrap();
                match session.as_mut().filter(|s| s.pid == pid) {
                    Some(s) => {
                        if let Some(pseudo) = &manche.moi {
                            s.pseudo_r6 = Some(pseudo.clone());
                        }
                        s.clips_manuels.clone()
                    }
                    None => vec![],
                }
            };
            // Bilan de la manche pour la fiche des clips (calculé une fois, à la demande ; historique copié
            // pour ne pas compter deux fois la manche dans celui de la fenêtre des dégâts)
            let bilan_fiche = std::cell::OnceCell::new();
            let bilan = || {
                bilan_fiche
                    .get_or_init(|| {
                        let mut historique = etat.degats_historique.lock().unwrap().clone();
                        crate::degats_r6::bilan(&flux, &manche, &mut historique).map(|mut b| {
                            b.partie = partie_dossier.clone();
                            b
                        })
                    })
                    .clone()
            };
            // La manche, rangée avec chaque clip (R6 efface ses replays au bout de quelques parties)
            let ranger_vue = |clip: &std::path::Path| {
                if let Some(v) = crate::degats_r6::vue(&flux, &manche, bilan().as_ref()) {
                    crate::clips::ecrire_vue_r6(&etat.stock, clip, &v);
                }
            };
            // Repères des kills, KO et morts sur les clips faits à la touche pendant cette manche
            for (clip, debut, secondes) in manuels {
                // Déjà rangé avec une manche d'avant, ou rien de cette manche dedans : inutile de lire la vidéo
                let Some(origine) = origine_clip(&manche, modifie, debut) else { continue };
                if reperes_manche(&manche, origine, secondes + 3.0).is_empty() && reperes_manche(&manche, origine - 3.0, secondes).is_empty() {
                    continue;
                }
                let Some(calage) = caler_clip(&etat.stock, &clip, &manche, modifie, debut, secondes) else { continue };
                let reperes = reperes_manche(&manche, calage.0, secondes);
                if !reperes.is_empty() {
                    crate::clips::ajouter_marqueurs(&etat.stock, &clip, &reperes);
                    crate::clips::ecrire_fiche_r6(&etat.stock, &clip, &fiche_r6(&manche, bilan().as_ref(), calage, secondes));
                    ranger_vue(&clip);
                }
            }
            // Le clip d'abord (il est attendu), puis la vidéo du round
            let _round = Apres(rounds.then(|| {
                let (app, tampon, partie, manche) = (app.clone(), tampon.clone(), partie_dossier.clone(), manche.clone());
                move || garder_video(&app.state::<Arc<Etat>>(), &tampon, &partie, &manche, modifie)
            }));
            if !clips_auto {
                return;
            }
            // Seulement les multi-kills choisis (2K, 3K, 4K, ACE) ; 1 : les exploits, même avec un seul kill
            let kills = manche.mes_kills().len().min(5) as u8;
            if kills == 0 {
                return;
            }
            let choisis = etat.stock.donnees.lock().unwrap().reglages.clips_auto_kills.clone();
            let multi = crate::replays_r6::titre_clip(&manche).filter(|_| choisis.contains(&kills));
            let exploit = || crate::lieux_r6::mon_exploit(&crate::degats_r6::vue(&flux, &manche, bilan().as_ref())?);
            let Some(titre) = multi.or_else(|| choisis.contains(&1).then(exploit).flatten().map(|e| crate::replays_r6::titre_de(&manche, e))) else {
                return crate::clips::noter(&etat.stock, &format!("{nom} : {kills} kills, pas dans les clips auto choisis"));
            };
            let secondes = crate::replays_r6::duree_clip(&manche, modifie, SystemTime::now());
            match crate::clips::sauver(&etat.stock, &tampon, &jeu, secondes, Some(&titre)) {
                Ok(crate::clips::Sauve { chemin, duree, debut }) => {
                    crate::clips::noter(&etat.stock, &format!("{nom} : clip auto « {titre} » ({duree:.0} s) → {}", chemin.display()));
                    if let Some(calage) = caler_clip(&etat.stock, &chemin, &manche, modifie, debut, duree) {
                        crate::clips::ajouter_marqueurs(&etat.stock, &chemin, &reperes_manche(&manche, calage.0, duree));
                        crate::clips::ecrire_fiche_r6(&etat.stock, &chemin, &fiche_r6(&manche, bilan().as_ref(), calage, duree));
                    }
                    signaler_clip(&app, &etat.stock, &chemin, &titre);
                    ranger_vue(&chemin);
                    poster_auto(&app, &etat.stock, &chemin, &titre, kills);
                }
                Err(e) => {
                    crate::clips::noter(&etat.stock, &format!("{nom} : clip auto « {titre} » raté ({e})"));
                    let _ = app.emit("clip_erreur", format!("clip auto « {titre} » raté ({e})"));
                }
            }
        });
    }
}

/// État du suivi (tableau, tracker, dégâts), noté au journal au début de la partie et à chaque changement
fn noter_suivi(etat: &Etat, pid: u32, suivi: [bool; 3]) {
    static NOTE: Mutex<Option<(u32, [bool; 3])>> = Mutex::new(None);
    if NOTE.lock().unwrap().replace((pid, suivi)) == Some((pid, suivi)) {
        return;
    }
    let mot = |a: bool| if a { "activé" } else { "coupé" };
    crate::clips::noter(&etat.stock, &format!("Suivi de la partie : tableau {}, tracker {}, dégâts de fin de manche {}. Optimisations du plein écran de Windows : {}", mot(suivi[0]), mot(suivi[1]), mot(suivi[2]), if crate::plein_ecran::coupees() { "coupées" } else { "en place" }));
}

/// Range une manche dans le tableau de la partie, à la place de sa première version si elle y est déjà
fn publier(etat: &Etat, b: crate::degats_r6::Bilan) {
    let mut liste = etat.degats.lock().unwrap();
    match liste.iter().position(|x| x.partie == b.partie && x.manche == b.manche) {
        Some(i) => liste[i] = b,
        None => liste.push(b),
    }
    // Les 40 dernières manches au plus (une partie dépasse rarement 12 manches)
    let trop = liste.len().saturating_sub(40);
    liste.drain(..trop);
}

/// Dégâts de la manche, puis l'historique. `rapide` est déjà au tableau : il y reste si les dégâts ne se lisent pas.
/// Chaque étape est connue du journal, qui dit laquelle dure trop.
fn calculer_degats(app: &AppHandle, manche: &crate::replays_r6::Manche, flux: &[u8], rapide: crate::degats_r6::Bilan, partie: String, nom: &str) {
    use std::sync::atomic::{AtomicU8, Ordering};
    const ETAPES: [&str; 5] = ["calcul des dégâts", "trajets des joueurs", "historique des parties", "lieux des kills", "rangement de la manche"];
    crate::systeme::apres_le_jeu();
    let etat = app.state::<Arc<Etat>>();
    let etape = Arc::new(AtomicU8::new(0));
    let fin = Arc::clone(&etape);
    let _fini = {
        let (app, etape, nom) = (app.clone(), Arc::clone(&etape), nom.to_string());
        let _ = thread::Builder::new().name("degats-garde".into()).spawn(move || {
            thread::sleep(Duration::from_secs(30));
            if let Some(e) = ETAPES.get(etape.load(Ordering::SeqCst) as usize) {
                crate::clips::noter(&app.state::<Arc<Etat>>().stock, &format!("{nom} : toujours à l'étape « {e} » après 30 s"));
            }
        });
        Apres(Some(move || fin.store(u8::MAX, Ordering::SeqCst)))
    };
    let debut = Instant::now();
    // Copie de l'historique : une manche lente ne fait pas attendre les suivantes
    let mut historique = etat.degats_historique.lock().unwrap().clone();
    let complet = crate::degats_r6::bilan(flux, manche, &mut historique);
    let lus = complet.is_some();
    if lus {
        *etat.degats_historique.lock().unwrap() = historique;
    } else {
        crate::clips::noter(&etat.stock, &format!("{nom} : dégâts illisibles, tableau d'après le fil des kills"));
    }
    let mut b = complet.unwrap_or(rapide);
    b.partie = partie.clone();
    b.provisoire = false;
    etape.store(1, Ordering::SeqCst);
    let date = SystemTime::now().duration_since(UNIX_EPOCH).map_or(0, |d| d.as_millis() as u64);
    let vue = crate::degats_r6::vue(flux, manche, lus.then_some(&b));
    let lieux = vue.as_ref().and_then(|v| crate::lieux_r6::manche_de_vue(v, manche, lus.then_some(&b), &partie, date));
    b.ma_mort = lieux.as_ref().and_then(|m| crate::lieux_r6::ma_mort(&m.lieux));
    if let Some(v) = &vue {
        for j in &mut b.joueurs {
            let Some(x) = v.joueurs.iter().find(|x| x.pseudo == j.pseudo) else { continue };
            j.arme = x.armes.first().copied().flatten();
            let ecrit = manche.joueurs.iter().find(|x| x.pseudo == j.pseudo).map_or("", |x| x.apparition.as_str());
            j.arrivee = crate::lieux_r6::arrivee(v.map.as_deref(), &x.p, ecrit);
        }
    }
    if lus {
        let inconnus: u32 = b.coups.iter().filter(|c| c.tireur.is_none()).map(|c| c.degats).sum();
        let total: u32 = b.coups.iter().map(|c| c.degats).sum();
        crate::clips::noter(&etat.stock, &format!("{nom} : dégâts lus en {:.1} s ({} coups, {inconnus}/{total} PV sans tireur)", debut.elapsed().as_secs_f64(), b.coups.len()));
    }
    etape.store(2, Ordering::SeqCst);
    {
        let mut r = etat.rencontres.lock().unwrap();
        r.noter(&partie, date, manche);
        r.noter_manche(&partie, &b);
        r.sauver();
    }
    etape.store(3, Ordering::SeqCst);
    if let Some(m) = lieux {
        let mut l = etat.lieux.lock().unwrap();
        if l.noter(m) {
            l.sauver();
        }
    }
    etape.store(4, Ordering::SeqCst);
    if let Some(v) = &vue {
        crate::rounds::ranger(&crate::rounds::racine(&etat.stock), &partie, manche.manche, v, &resume_partie(manche));
    }
    // L'historique est à jour : les pages ouvertes le relisent
    publier(&etat, b);
    let _ = app.emit("degats", ());
    if lus && etat.stock.donnees.lock().unwrap().reglages.degats_fin_manche {
        crate::fenetres::ouvrir_degats(app);
    }
}

/// Travail fait à la sortie d'un bloc, par n'importe lequel de ses `return`
struct Apres<F: FnOnce()>(Option<F>);
impl<F: FnOnce()> Drop for Apres<F> {
    fn drop(&mut self) {
        if let Some(f) = self.0.take() {
            f();
        }
    }
}

/// Lobby de la partie en cours : début du replay de la manche pendant qu'il s'écrit (30 essais par fichier, un par seconde).
/// Si R6 ne l'écrit qu'à la fin de la manche, rien ne se passe (le tableau se remplit alors à la fin de la manche).
fn lire_lobby(app: &AppHandle, etat: &Etat, pid: u32, fichier: &std::path::Path) {
    {
        let mut session = etat.session.lock().unwrap();
        let Some(s) = session.as_mut().filter(|s| s.pid == pid) else { return };
        let essais = s.lobby_essais.entry(fichier.to_path_buf()).or_insert(0);
        if *essais >= ESSAIS_LOBBY {
            return;
        }
        *essais += 1;
    }
    let (app, fichier) = (app.clone(), fichier.to_path_buf());
    let _ = thread::Builder::new().name("lobby".into()).spawn(move || {
        let etat = app.state::<Arc<Etat>>();
        let nom = fichier.file_name().map(|n| n.to_string_lossy().to_string()).unwrap_or_default();
        let partie = fichier.parent().and_then(|d| d.file_name()).map(|n| n.to_string_lossy().to_string()).unwrap_or_default();
        let lu = std::fs::read(&fichier).map_err(|e| e.to_string()).and_then(|o| {
            let taille = o.len();
            let (m, flux) = crate::replays_r6::lire_debut_avec_flux(&o)?;
            crate::degats_r6::lobby(&flux, &m, &partie).map(|l| (l, taille)).ok_or_else(|| format!("pas encore de joueurs ({taille} octets)"))
        });
        match lu {
            Ok((l, taille)) => {
                if let Some(s) = etat.session.lock().unwrap().as_mut() {
                    s.lobby_essais.insert(fichier.clone(), u8::MAX);
                }
                crate::clips::noter(&etat.stock, &format!("{nom} : lobby lu pendant la manche ({} joueurs, {taille} octets)", l.joueurs.len()));
                rafraichir_ubisoft(&app, l.joueurs.iter().map(|j| (j.profil.clone(), j.pseudo.clone())).collect());
                *etat.lobby.lock().unwrap() = Some(l);
                let _ = app.emit("degats", ());
            }
            Err(e) => {
                // Dernier essai raté : noté une fois (si R6 n'écrit le replay qu'en fin de manche, c'est normal)
                let dernier = etat.session.lock().unwrap().as_ref().and_then(|s| s.lobby_essais.get(&fichier).copied()) == Some(ESSAIS_LOBBY);
                if dernier {
                    crate::clips::noter(&etat.stock, &format!("{nom} : lobby illisible pendant l'écriture ({e})"));
                }
            }
        }
    });
}

const ESSAIS_LOBBY: u8 = 30;

/// Historique des rencontres : les parties déjà présentes dans les dossiers de replays (juste le début de leur
/// premier replay, quelques ms chacune), une fois par session, en arrière-plan et sans se presser
fn relire_anciennes_parties(app: &AppHandle, etat: &Etat, pid: u32, dossiers: &[PathBuf]) {
    if dossiers.is_empty() {
        return;
    }
    {
        let mut session = etat.session.lock().unwrap();
        match session.as_mut().filter(|s| s.pid == pid) {
            Some(s) if !s.rencontres_relues => s.rencontres_relues = true,
            _ => return,
        }
    }
    let a_relire = crate::rencontres::parties_a_relire(dossiers, &etat.rencontres.lock().unwrap());
    if a_relire.is_empty() {
        return;
    }
    let app = app.clone();
    let _ = thread::Builder::new().name("rencontres".into()).spawn(move || {
        let etat = app.state::<Arc<Etat>>();
        let mut lues = 0;
        for (partie, premier, dernier, date, connue) in &a_relire {
            let mut nouvelle = false;
            // Joueurs : début du premier replay ; score final : en-tête du dernier (quelques ms chacun)
            if !connue {
                let Ok(octets) = std::fs::read(premier) else { continue };
                if let Ok(m) = crate::replays_r6::lire_debut(&octets) {
                    nouvelle |= etat.rencontres.lock().unwrap().noter(partie, *date, &m);
                }
            }
            if let Ok(octets) = std::fs::read(dernier) {
                if let Ok(m) = crate::replays_r6::lire_debut(&octets) {
                    nouvelle |= etat.rencontres.lock().unwrap().noter_score_final(partie, &m);
                }
            }
            lues += usize::from(nouvelle);
            thread::sleep(Duration::from_millis(150));
        }
        etat.rencontres.lock().unwrap().sauver();
        crate::clips::noter(&etat.stock, &format!("Rencontres : {lues} anciennes parties relues sur {}", a_relire.len()));
    });
}

/// Lieux des kills et morts : lit les replays encore sur le PC qui n'ont pas encore été rangés, l'un après l'autre.
/// Renvoie le nombre de manches ajoutées.
pub fn relire_lieux(etat: &Etat, avance: impl Fn(usize, usize)) -> usize {
    use std::sync::atomic::{AtomicBool, Ordering};
    static EN_COURS: AtomicBool = AtomicBool::new(false);
    if EN_COURS.swap(true, Ordering::SeqCst) {
        return 0;
    }
    // Libéré même si un replay abîmé fait échouer la lecture
    struct Fini;
    impl Drop for Fini {
        fn drop(&mut self) {
            EN_COURS.store(false, Ordering::SeqCst);
        }
    }
    let _fini = Fini;
    let dossiers = dossiers_replays_r6(etat);
    let parties: std::collections::BTreeSet<String> = dossiers
        .iter()
        .filter_map(|d| std::fs::read_dir(d).ok())
        .flat_map(|l| l.flatten())
        .map(|e| e.file_name().to_string_lossy().to_string())
        .filter(|n| n.starts_with("Match-"))
        .collect();
    let mut a_lire = Vec::new();
    // Les plus récentes d'abord
    for partie in parties.iter().rev() {
        for (n, chemin) in crate::replays_r6::manches_de(&dossiers, partie) {
            if !etat.lieux.lock().unwrap().connue(partie, n) {
                a_lire.push((partie.clone(), chemin));
            }
        }
    }
    let (total, mut lues) = (a_lire.len(), 0);
    for (i, (partie, chemin)) in a_lire.into_iter().enumerate() {
        avance(i, total);
        // Une partie est lancée : la lecture s'arrête, elle reprendra à la prochaine ouverture de la page
        if etat.session.lock().unwrap().is_some() {
            break;
        }
        let date = std::fs::metadata(&chemin).and_then(|m| m.modified()).ok();
        let Some(date) = date.filter(|d| d.elapsed().is_ok_and(|a| a > Duration::from_secs(20))) else { continue };
        let Ok(octets) = std::fs::read(&chemin) else { continue };
        let Ok((m, flux)) = crate::replays_r6::lire_avec_flux(&octets) else { continue };
        drop(octets);
        let bilan = crate::degats_r6::bilan(&flux, &m, &mut Default::default());
        let date_ms = date.duration_since(UNIX_EPOCH).map_or(0, |d| d.as_millis() as u64);
        if let Some(l) = crate::lieux_r6::manche_lieux(&flux, &m, bilan.as_ref(), &partie, date_ms) {
            lues += usize::from(etat.lieux.lock().unwrap().noter(l));
        }
        if i % 10 == 9 {
            etat.lieux.lock().unwrap().sauver();
        }
        thread::sleep(Duration::from_millis(60));
    }
    if lues > 0 {
        etat.lieux.lock().unwrap().sauver();
    }
    lues
}

/// Tableaux des scores des parties d'avant : relit celles dont toutes les manches sont encore sur le PC, la plus récente d'abord.
/// Chaque partie n'est essayée qu'une fois par lancement. Renvoie le nombre de parties complétées.
pub fn relire_scores(etat: &Etat) -> usize {
    static ESSAYEES: Mutex<std::collections::BTreeSet<String>> = Mutex::new(std::collections::BTreeSet::new());
    let dossiers = dossiers_replays_r6(etat);
    let (a_lire, mut faites) = (etat.rencontres.lock().unwrap().sans_scores(), 0);
    for partie in a_lire {
        let fichiers = crate::replays_r6::manches_de(&dossiers, &partie);
        if fichiers.is_empty() || fichiers.iter().enumerate().any(|(i, (n, _))| *n != i as u32 + 1) || !ESSAYEES.lock().unwrap().insert(partie.clone()) {
            continue;
        }
        let (mut bilans, mut historique) = (Vec::new(), Default::default());
        for (_, chemin) in &fichiers {
            // Une partie est lancée : on laisse tout au jeu, la suite au prochain lancement de l'app
            if etat.session.lock().unwrap().is_some() {
                return faites;
            }
            let Some((m, flux)) = std::fs::read(chemin).ok().and_then(|o| crate::replays_r6::lire_avec_flux(&o).ok()) else { break };
            let Some(b) = crate::degats_r6::bilan(&flux, &m, &mut historique) else { break };
            bilans.push(b);
            thread::sleep(Duration::from_millis(60));
        }
        if bilans.len() == fichiers.len() && etat.rencontres.lock().unwrap().completer(&partie, &bilans) {
            faites += 1;
            etat.rencontres.lock().unwrap().sauver();
        }
    }
    if faites > 0 {
        crate::clips::noter(&etat.stock, &format!("Scoreboards : {faites} anciennes parties complétées"));
    }
    faites
}

/// Secondes réelles de la manche au début du clip, d'après les horloges (`debut` : instant de sa première image)
fn origine_clip(manche: &crate::replays_r6::Manche, ecriture: SystemTime, debut: SystemTime) -> Option<f64> {
    let zero = crate::replays_r6::instant(manche, 0.0, ecriture)?;
    Some(match debut.duration_since(zero) {
        Ok(d) => d.as_secs_f64(),
        Err(e) => -e.duration().as_secs_f64(),
    })
}

/// Origine exacte, lue sur le chrono affiché dans la vidéo (12 s autour d'un moment fort, 3 essais au plus), et s'il a
/// fallu le chercher ailleurs qu'à sa place habituelle.
/// None : chrono illisible (interface masquée, désamorceur posé…), les horloges servent alors.
fn lire_origine(stock: &crate::config::Stockage, clip: &std::path::Path, affiche: &[(f64, u32)], attendue: f64, marge: f64, duree: f64, autour: &[f64]) -> Option<(crate::chrono_video::Calage, bool)> {
    [false, true].into_iter().find_map(|ailleurs| Some((chercher_origine(stock, clip, affiche, attendue, marge, duree, autour, ailleurs)?, ailleurs)))
}

/// Images de la zone du chrono ; `ailleurs` : il n'est pas à sa place habituelle (marge d'interface, image étirée), on le cherche
fn images_du_chrono(stock: &crate::config::Stockage, clip: &std::path::Path, debut: f64, duree: f64, ailleurs: bool) -> Vec<u8> {
    use crate::chrono_video::{trouver_chrono, FILTRE, FILTRE_LARGE};
    let images = crate::clips::images_chrono(stock, clip, debut, duree, if ailleurs { FILTRE_LARGE } else { FILTRE });
    if ailleurs { trouver_chrono(&images).unwrap_or_default() } else { images }
}

#[allow(clippy::too_many_arguments)]
fn chercher_origine(stock: &crate::config::Stockage, clip: &std::path::Path, affiche: &[(f64, u32)], attendue: f64, marge: f64, duree: f64, autour: &[f64], ailleurs: bool) -> Option<crate::chrono_video::Calage> {
    const EXTRAIT_S: f64 = 12.0;
    let mut vus: Vec<f64> = Vec::new();
    for t in autour.iter().map(|t| t - 8.0).chain([0.0, duree / 2.0, duree - EXTRAIT_S]) {
        let debut = t.clamp(0.0, (duree - EXTRAIT_S).max(0.0));
        if vus.len() >= 3 || vus.iter().any(|v| (v - debut).abs() < 6.0) {
            continue;
        }
        vus.push(debut);
        let images = images_du_chrono(stock, clip, debut, EXTRAIT_S, ailleurs);
        if let Some(c) = crate::chrono_video::caler(&images, debut, affiche, attendue, marge).filter(|c| c.sur()) {
            return Some(c);
        }
    }
    None
}

/// Origine d'un nouveau clip : les horloges, corrigées par le chrono de la vidéo. Le booléen dit si l'image a servi.
fn caler_clip(stock: &crate::config::Stockage, clip: &std::path::Path, manche: &crate::replays_r6::Manche, ecriture: SystemTime, debut: SystemTime, duree: f64) -> Option<(f64, bool)> {
    let origine = origine_clip(manche, ecriture, debut)?;
    let moments: Vec<f64> = manche.mes_evenements().iter().map(|e| crate::replays_r6::reel(manche, e.t) - origine).filter(|t| (0.0..=duree).contains(t)).collect();
    let nom = clip.file_stem().map(|n| n.to_string_lossy().to_string()).unwrap_or_default();
    match lire_origine(stock, clip, &manche.affiche, origine, 8.0, duree, &moments) {
        Some((c, _)) => {
            // L'image donne le dixième de seconde ; l'heure de la première image, sûre à moins d'une demi-seconde, garde
            // la main sur un écart d'une seconde pile
            let ecart = origine - c.origine;
            let exacte = if ecart.abs() < 1.3 { c.origine + ecart.round() } else { c.origine };
            crate::clips::noter(stock, &format!("« {nom} » : calé sur le chrono de la vidéo (horloge {ecart:+.2} s, netteté {:.2})", c.score));
            Some((exacte, true))
        }
        None => {
            crate::clips::noter(stock, &format!("« {nom} » : chrono illisible sur la vidéo, repères placés avec l'heure"));
            Some((origine, false))
        }
    }
}

/// Anciens clips : leurs repères étaient placés avec l'heure (jusqu'à plusieurs secondes d'écart). Le chrono de la
/// vidéo les remet à leur place, un clip à la fois et jamais pendant une partie. Renvoie le nombre de clips corrigés.
pub fn recaler_anciens(app: &AppHandle) -> usize {
    let etat = app.state::<Arc<Etat>>();
    let stock = &etat.stock;
    if !crate::clips::installe(stock) {
        return 0;
    }
    let mut corriges = crate::clips::corriger_morts(stock);
    for clip in crate::clips::a_recaler(stock) {
        while etat.session.lock().unwrap().is_some() {
            thread::sleep(Duration::from_secs(60));
        }
        let (Some(mut fiche), Some(vue)) = (crate::clips::fiche_r6(stock, &clip), crate::clips::vue_r6(stock, &clip)) else { continue };
        let duree = crate::clips::duree_clip(stock, &clip);
        let calage = crate::fiche_clip::affichage(&vue).zip(crate::fiche_clip::ancien_debut(&fiche, &vue)).filter(|_| duree > 5.0).and_then(|((affiche, pauses), avant)| {
            // Une fiche récente note déjà des secondes réelles, une ancienne du temps de jeu
            let attendue = if fiche["pauses"].is_null() { crate::fiche_clip::reel(&pauses, avant) } else { avant };
            let moments: Vec<f64> = fiche["kills"].as_array()?.iter().filter(|k| k["tueur"] == fiche["moi"]).filter_map(|k| k["t"].as_f64()).collect();
            let (c, ailleurs) = lire_origine(stock, &clip, &affiche, attendue, 10.0, duree, &moments)?;
            // Clip raccourci ou découpé après coup : les deux bouts ne donneraient pas le même décalage
            let bout = (duree - 12.0).max(0.0);
            let autre = crate::chrono_video::caler(&images_du_chrono(stock, &clip, bout, 12.0, ailleurs), bout, &affiche, c.origine, 10.0).filter(|a| a.sur());
            autre.is_none_or(|a| (a.origine - c.origine).abs() < 0.15).then_some((c, pauses, attendue))
        });
        match calage {
            Some((c, pauses, attendue)) => {
                let mut liste = crate::clips::marqueurs(stock, &clip);
                let mut reperes: Vec<crate::fiche_clip::Repere> = liste.iter().map(|m| (m.t, m.genre.clone(), m.detail.clone())).collect();
                if !fiche["pauses"].is_null() {
                    let dt = attendue - c.origine;
                    crate::fiche_clip::decaler(&mut fiche, dt);
                    reperes.iter_mut().for_each(|r| r.0 = (r.0 + dt).clamp(0.0, duree));
                } else if crate::fiche_clip::recaler(&mut fiche, &vue, &pauses, &mut reperes, c.origine, duree).is_none() {
                    continue;
                }
                crate::clips::garder_avant(stock, &clip);
                for (m, r) in liste.iter_mut().zip(&reperes) {
                    m.t = r.0;
                }
                liste.sort_by(|a, b| a.t.total_cmp(&b.t));
                crate::clips::remplacer_marqueurs(stock, &clip, &liste);
                corriges += 1;
                crate::clips::noter(stock, &format!("« {} » : anciens repères recalés sur la vidéo ({:+.1} s)", clip.file_stem().unwrap_or_default().to_string_lossy(), attendue - c.origine));
            }
            // Illisible : noté pour ne pas recommencer à chaque lancement
            None => fiche["cale"] = serde_json::json!("illisible"),
        }
        crate::clips::ecrire_fiche_r6(stock, &clip, &fiche);
        thread::sleep(Duration::from_millis(500));
    }
    if corriges > 0 {
        let _ = app.emit("clips_miniatures", ());
    }
    corriges
}

/// Fiche R6 d'un clip, montrée à côté de la vidéo : la manche (map, score, camp, résultat), tous ses kills
/// avec leur moment dans le clip (None s'il tombe hors du clip), les joueurs et le bilan des dégâts
/// `origine` : secondes réelles de la manche au début du clip (voir `caler_clip`)
fn fiche_r6(manche: &crate::replays_r6::Manche, bilan: Option<&crate::degats_r6::Bilan>, (origine, cale): (f64, bool), secondes: f64) -> serde_json::Value {
    let moment = |t: f64| crate::replays_r6::reel(manche, t) - origine;
    let dans_le_clip = |t: f64| Some(moment(t)).filter(|t| (0.0..=secondes).contains(t));
    let mon_equipe = manche.mon_operateur().map(|j| j.equipe);
    let kills: Vec<serde_json::Value> = manche
        .kills
        .iter()
        .map(|k| {
            serde_json::json!({
                "tueur": k.tueur,
                "victime": k.victime,
                "headshot": k.headshot,
                "par": bilan.and_then(|b| b.gadget_du_kill(&k.tueur, &k.victime)),
                "ko": k.ko.is_some(),
                "t": dans_le_clip(k.t),
                "t_ko": k.ko_t.and_then(dans_le_clip),
            })
        })
        .collect();
    let joueurs: Vec<serde_json::Value> = manche
        .joueurs
        .iter()
        .map(|j| {
            let camp = if Some(&j.pseudo) == manche.moi.as_ref() { "moi" } else if Some(j.equipe) == mon_equipe { "allie" } else { "ennemi" };
            serde_json::json!({ "pseudo": j.pseudo, "operateur": j.operateur, "camp": camp })
        })
        .collect();
    // Coups sur la vidéo : tick du replay → secondes de jeu écoulées (horloge de la manche) → moment dans le clip
    let touches: Vec<serde_json::Value> = bilan
        .and_then(|b| {
            let moi = manche.moi.as_ref()?;
            Some(
                b.coups
                    .iter()
                    .filter(|c| c.tireur.as_ref() == Some(moi) || &c.victime == moi)
                    .filter_map(|c| {
                        let t = dans_le_clip(crate::degats_r6::ecoule_precis(&b.horloge, c.tick)?)?;
                        Some(serde_json::json!({ "t": t, "tireur": c.tireur, "victime": c.victime, "degats": c.degats, "final": c.final_, "tete": c.tete > 0, "par": c.par }))
                    })
                    .collect(),
            )
        })
        .unwrap_or_default();
    // Gadgets d'opérateurs : tous ceux de la manche, avec leur moment dans le clip quand ils y tombent
    let gadgets: Vec<serde_json::Value> = bilan
        .map(|b| {
            b.gadgets
                .iter()
                .map(|g| {
                    let t = crate::degats_r6::ecoule_precis(&b.horloge, g.tick).and_then(dans_le_clip);
                    serde_json::json!({ "t": t, "operateur": g.operateur, "nom": g.nom, "joueur": g.joueur })
                })
                .collect()
        })
        .unwrap_or_default();
    let (nous, eux) = match manche.mon_equipe_entete.map(|e| e as usize & 1) {
        Some(i) => (Some(manche.scores[i]), Some(manche.scores[1 - i])),
        None => (None, None),
    };
    serde_json::json!({
        "v": 1,
        "debut": origine,
        "pauses": manche.pauses,
        "cale": cale,
        "morts": "etat",
        "map": manche.map,
        "manche": manche.manche,
        "moi": manche.moi,
        "nous": bilan.map(|b| b.nous).or(nous),
        "eux": bilan.map(|b| b.eux).or(eux),
        "gagnee": bilan.and_then(|b| b.gagnee),
        "attaque": bilan.and_then(|b| b.attaque),
        "site": manche.mon_site(bilan.and_then(|b| b.attaque)),
        "joueurs": joueurs,
        "kills": kills,
        "touches": touches,
        "gadgets": gadgets,
        "bilan": bilan,
    })
}

/// Repères d'une manche qui tombent dans un clip de `secondes` commencé à `origine` (secondes réelles de la manche)
fn reperes_manche(manche: &crate::replays_r6::Manche, origine: f64, secondes: f64) -> Vec<crate::clips::Marqueur> {
    manche
        .mes_evenements()
        .into_iter()
        .filter_map(|e| {
            let t = crate::replays_r6::reel(manche, e.t) - origine;
            (0.0..=secondes).contains(&t).then(|| crate::clips::Marqueur { t: (t * 1000.0).round() / 1000.0, genre: e.genre.into(), detail: e.detail, headshot: e.headshot })
        })
        .collect()
}

#[derive(serde::Serialize, Clone)]
struct PosteAuto {
    chemin: String,
    titre: String,
    lien: Option<String>,
    erreur: Option<String>,
}

/// Clip auto choisi pour Discord (3K, 4K, ACE…) : partagé et posté tout seul dans le salon réglé
fn poster_auto(app: &AppHandle, stock: &crate::config::Stockage, chemin: &std::path::Path, titre: &str, kills: u8) {
    let voulu = {
        let r = &stock.donnees.lock().unwrap().reglages;
        r.discord_auto_kills.contains(&kills) && r.partage_discord.as_deref().is_some_and(crate::liens::webhook_valide)
    };
    if !voulu {
        return;
    }
    let chemin_texte = chemin.to_string_lossy().to_string();
    let (lien, erreur) = match crate::liens::partager(stock, &chemin_texte, titre, |_| {}) {
        Ok(p) => match p.discord {
            Some(Err(e)) => (Some(p.lien), Some(format!("lien créé mais pas posté sur Discord ({e})"))),
            _ => (Some(p.lien), None),
        },
        Err(e) => (None, Some(e)),
    };
    crate::clips::noter(stock, &format!("Discord auto « {titre} » : {}", erreur.as_deref().unwrap_or("posté")));
    let _ = app.emit("clip_poste", PosteAuto { chemin: chemin_texte, titre: titre.into(), lien, erreur });
}

/// Dernier clip gardé depuis le lancement, pour le téléphone (jamais son chemin)
#[derive(Clone, Serialize)]
pub struct ClipGarde {
    pub id: u64,
    /// Heure Unix (s)
    pub quand: u64,
    pub titre: String,
}

pub static DERNIER_CLIP: Mutex<Option<ClipGarde>> = Mutex::new(None);

/// Clip enregistré : prévient l'interface, et dit si le dossier choisi (serveur) était injoignable
fn signaler_clip(app: &AppHandle, stock: &crate::config::Stockage, chemin: &std::path::Path, titre: &str) {
    let ms = SystemTime::now().duration_since(SystemTime::UNIX_EPOCH).map_or(0, |d| d.as_millis() as u64);
    *DERNIER_CLIP.lock().unwrap() = Some(ClipGarde { id: ms, quand: ms / 1000, titre: titre.into() });
    let _ = app.emit("clip", chemin.to_string_lossy().to_string());
    if !chemin.starts_with(crate::clips::dossier_clips(stock)) {
        let _ = app.emit("clip_secours", ());
    }
}

/// Pourquoi le tableau en jeu est vide (None = la première manche n'est pas finie)
pub fn attente_replays(etat: &Etat) -> Option<&'static str> {
    let actif = {
        let r = &etat.stock.donnees.lock().unwrap().reglages;
        r.tableau_r6 || r.tracker_r6 || r.degats_fin_manche
    };
    if !actif {
        return Some("Le suivi est coupé. Active-le dans R6 Cagoule : Réglages → Rainbow Six.");
    }
    let session = etat.session.lock().unwrap();
    let s = session.as_ref().filter(|s| est_exe_r6(&s.exe))?;
    if !s.replays_vus.is_empty() {
        Some("Replay trouvé, mais pas lu. Ouvre Clips → Journal dans R6 Cagoule : la raison y est.")
    } else if s.debut.elapsed() < Duration::from_secs(8 * 60) {
        None
    } else if s.dossiers_replays.is_empty() {
        Some("Dossier des replays de R6 introuvable. Active « Match Replay » dans les options du jeu.")
    } else {
        Some("Aucun replay depuis le lancement du jeu. Vérifie que « Match Replay » est activé sur ce compte.")
    }
}

/// Clips auto de R6 qui ne peuvent pas marcher pendant cette partie : pourquoi (None = tout va bien ou trop tôt)
pub fn alerte_replays(etat: &Etat) -> Option<String> {
    if !etat.stock.donnees.lock().unwrap().reglages.clips_auto {
        return None;
    }
    let session = etat.session.lock().unwrap();
    let s = session.as_ref().filter(|s| est_exe_r6(&s.exe) && s.enregistreur.is_some())?;
    if s.replays_vus.is_empty() && s.debut.elapsed() > Duration::from_secs(8 * 60) {
        Some("aucun replay de R6 depuis le début de la partie : active l'enregistrement des replays dans les options du jeu, sur ce compte".into())
    } else if !s.replays_vus.is_empty() && s.pseudo_r6.is_none() {
        Some("les replays sont lus, mais ton compte n'y est pas reconnu : envoie-en un pour que je regarde".into())
    } else {
        None
    }
}

/// Touche des clips : sauvegarde les dernières secondes de la partie en cours
/// Garde le moment. Ok : ce qui est gardé ; Err : pourquoi rien ne l'est
pub fn touche_clips(app: &AppHandle) -> Result<String, String> {
    use windows_sys::Win32::System::Diagnostics::Debug::MessageBeep;
    use windows_sys::Win32::UI::WindowsAndMessaging::{MB_ICONHAND, MB_OK};
    let etat = app.state::<Arc<Etat>>();
    let infos = etat
        .session
        .lock()
        .unwrap()
        .as_ref()
        .and_then(|s| s.enregistreur.as_ref().map(|e| (e.dossier.clone(), e.jeu.clone(), s.pseudo_r6.clone())));
    let Some((dossier, jeu, pseudo)) = infos else {
        unsafe { MessageBeep(MB_ICONHAND) };
        let pourquoi = pourquoi_pas_de_clip(&etat);
        let _ = app.emit("clip_erreur", &pourquoi);
        return Err(pourquoi);
    };
    let duree = etat.stock.donnees.lock().unwrap().reglages.clips_duree_s.clamp(10, 180);
    // Dans R6, le compte joué est ajouté au nom : « Rainbow Six Siege · Pseudo 2026-11-17 21h42m05 »
    let titre = pseudo.map(|p| format!("{jeu} · {p} {}", crate::clips::date_texte()));
    match crate::clips::sauver(&etat.stock, &dossier, &jeu, duree, titre.as_deref()) {
        Ok(crate::clips::Sauve { chemin, duree, debut }) => {
            unsafe { MessageBeep(MB_OK) };
            if let Some(s) = etat.session.lock().unwrap().as_mut() {
                s.clips_manuels.push((chemin.clone(), debut, duree));
            }
            signaler_clip(app, &etat.stock, &chemin, &format!("Clip de {} s", duree.round()));
            Ok(format!("{} s gardées", duree.round()))
        }
        Err(e) => {
            unsafe { MessageBeep(MB_ICONHAND) };
            let _ = app.emit("clip_erreur", &e);
            Err(e)
        }
    }
}

/// Explication quand la touche des clips ne peut rien garder
fn pourquoi_pas_de_clip(etat: &Etat) -> String {
    let actif = etat.stock.donnees.lock().unwrap().reglages.clips;
    let session = etat.session.lock().unwrap();
    match session.as_ref() {
        None => "aucun jeu détecté. La touche marche pendant une partie d'un jeu de ta liste.".into(),
        Some(_) if !actif => "les clips sont coupés : active « Enregistrer mes parties » dans Clips.".into(),
        Some(_) if !crate::clips::installe(&etat.stock) => "l'outil d'enregistrement n'est pas installé : ouvre Clips pour l'installer.".into(),
        Some(s) => match &s.clips_erreur {
            Some(e) => format!("l'enregistrement n'a pas pu démarrer ({e})."),
            None => "l'enregistrement démarre, réessaie dans quelques secondes.".into(),
        },
    }
}
