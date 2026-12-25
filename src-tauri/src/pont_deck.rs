// Pont vers Deck Cagoule (l'iPhone en deuxième écran) : tracker de la partie et bouton Clip.
// Ouvert seulement si Deck Cagoule est installé sur ce PC. Son adresse et son jeton du moment sont dans pont.json.
use crate::pont::{servir, Demande, Revision};
use serde_json::{json, Value};
use std::sync::Arc;
use std::time::Duration;
use tauri::{AppHandle, Listener, Manager};

const DECK: &str = "ch.lucas-chvnn.deck-cagoule";

/// 64 chiffres hexadécimaux tirés par Windows
fn jeton() -> Option<String> {
    use windows_sys::Win32::Security::Cryptography::{BCryptGenRandom, BCRYPT_USE_SYSTEM_PREFERRED_RNG};
    let mut o = [0u8; 32];
    let code = unsafe { BCryptGenRandom(std::ptr::null_mut(), o.as_mut_ptr(), o.len() as u32, BCRYPT_USE_SYSTEM_PREFERRED_RNG) };
    (code == 0).then(|| o.iter().map(|b| format!("{b:02x}")).collect())
}

pub fn lancer(app: AppHandle) {
    let _ = std::thread::Builder::new().name("pont-deck".into()).spawn(move || {
        let dossier = app.state::<Arc<crate::jeux::Etat>>().stock.dossier().to_path_buf();
        let Some(deck) = dossier.parent().map(|d| d.join(DECK)) else { return };
        while !deck.is_dir() {
            std::thread::sleep(Duration::from_secs(60));
        }
        let Ok(ecoute) = std::net::TcpListener::bind(("127.0.0.1", 0)) else { return };
        let (Ok(adresse), Some(jeton)) = (ecoute.local_addr(), jeton()) else { return };
        let revision = Arc::new(Revision::default());
        for signal in ["degats", "jeu", "clip", "conflit"] {
            let r = revision.clone();
            app.listen_any(signal, move |_| r.monter());
        }
        crate::secours::ecrire_json(&dossier.join("pont.json"), &json!({ "v": 1, "port": adresse.port(), "jeton": jeton }));
        servir(ecoute, jeton, move |d| traiter(&app, &revision, d));
    });
}

fn etat(app: &AppHandle, revision: u64) -> Value {
    let e = app.state::<Arc<crate::jeux::Etat>>();
    let actif = e.stock.donnees.lock().unwrap().reglages.clips;
    let (enregistrement, probleme) = e.session.lock().unwrap().as_ref().map_or((false, None), |s| (s.enregistreur.is_some(), s.clips_erreur.clone()));
    json!({ "v": 1, "version": env!("CARGO_PKG_VERSION"), "revision": revision, "jeu": e.info_jeu(), "clips": { "actif": actif, "enregistrement": enregistrement, "probleme": probleme, "dernier": *crate::jeux::DERNIER_CLIP.lock().unwrap() } })
}

fn rendre(r: Result<impl serde::Serialize, String>) -> (u16, Value) {
    match r {
        Ok(v) => (200, serde_json::to_value(v).unwrap_or(Value::Null)),
        Err(e) => (502, json!({ "erreur": e })),
    }
}

/// Sites de la manche à venir ; vide hors d'une partie ou quand elle est finie
fn sites(app: &AppHandle) -> Option<crate::lieux_r6::ConseilSites> {
    let d = crate::degats_manches(app.clone());
    let e = app.state::<Arc<crate::jeux::Etat>>();
    let l = e.lieux.lock().unwrap();
    if let Some(x) = &d.lobby {
        let profil = &x.joueurs.iter().find(|j| j.lien == 5 || Some(&j.pseudo) == x.moi.as_ref())?.profil;
        return Some(crate::lieux_r6::conseil_sites(&l.manches, &profil.to_lowercase(), x.map.as_ref()?, &x.partie, 1, None));
    }
    let b = d.manches.last()?;
    if b.nous.max(b.eux) >= if b.manche > 6 { 5 } else { 4 } {
        return None;
    }
    let n = b.manche;
    // Trois manches par camp, puis on change à chaque prolongation (`prochaine` de tableau-calculs.js)
    let attaque = b.attaque.filter(|_| n != 6 && matches!(b.mode, Some("flex" | "solo_duo" | "classee" | "normale"))).map(|a| if n < 3 || (n > 3 && n < 6) { a } else { !a });
    let profil = &b.joueurs.iter().find(|j| Some(&j.pseudo) == b.moi.as_ref())?.profil;
    Some(crate::lieux_r6::conseil_sites(&l.manches, &profil.to_lowercase(), b.map.as_ref()?, &b.partie, n + 1, attaque))
}

fn traiter(app: &AppHandle, revision: &Revision, d: &Demande) -> (u16, Value) {
    match (d.methode.as_str(), d.chemin.as_str()) {
        ("GET", "/v1/etat") => (200, etat(app, revision.actuelle())),
        ("GET", "/v1/attendre") => {
            revision.attendre(d.nombre("revision").unwrap_or(0), Duration::from_secs(25));
            (200, etat(app, revision.actuelle()))
        }
        ("GET", "/v1/tableau") => rendre(Ok(crate::degats_manches(app.clone()))),
        ("GET", "/v1/session") => rendre(Ok(app.state::<Arc<crate::jeux::Etat>>().rencontres.lock().unwrap().derniere_session())),
        ("GET", "/v1/bans") => {
            let e = app.state::<Arc<crate::jeux::Etat>>();
            let (profil, mut b) = e.rencontres.lock().unwrap().maps_a_bannir();
            b.agents = crate::lieux_r6::agents_a_bannir(&e.lieux.lock().unwrap().manches, &profil);
            rendre(Ok(b))
        }
        ("GET", "/v1/sites") => rendre(Ok(sites(app))),
        ("POST", "/v1/saisons") => match serde_json::from_value::<Vec<String>>(d.corps["profils"].clone()) {
            Ok(p) if p.len() <= 10 => rendre(Ok(crate::r6_saisons_joueurs(app.clone(), p))),
            _ => (400, Value::Null),
        },
        ("POST", "/v1/agents") => match serde_json::from_value::<Vec<(String, String)>>(d.corps["joueurs"].clone()) {
            Ok(j) if j.len() <= 10 => rendre(crate::r6_agents(app.clone(), j)),
            _ => (400, Value::Null),
        },
        ("POST", "/v1/clip") => {
            let r = crate::jeux::touche_clips(app);
            (200, json!({ "ok": r.is_ok(), "message": r.unwrap_or_else(|e| e) }))
        }
        _ => (404, Value::Null),
    }
}
