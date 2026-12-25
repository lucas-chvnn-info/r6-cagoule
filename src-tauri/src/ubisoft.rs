// Stats Ubisoft des joueurs d'une partie de R6 : rang, pic de la saison, niveau, KD et victoires de la saison.
// API non officielle utilisée par les trackers (adresses et identifiants d'application repris de siegeapi,
// github.com/CNDRD/siegeapi, licence MIT). Connexion avec un compte Ubisoft sans double authentification
// (un compte secondaire suffit) : l'e-mail et le mot de passe restent dans le Gestionnaire d'identification de
// Windows, ils passent à PowerShell par l'entrée standard et ne partent que vers public-ubiservices.ubi.com.

use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::collections::HashMap;
use std::path::Path;
use std::sync::Mutex;
use std::time::{Duration, Instant};

const APPID: &str = "4391c956-8943-48eb-8859-07b0778f47b9";
const APPID_RANGS: &str = "e3d5ea9e-50bd-43b7-88bf-39794f4e3d40";
const ESPACE_R6: &str = "0d2ae42d-4c27-4cb7-af6c-2099062302bb";
const AGENT: &str = "UbiServices_SDK_2020.Release.58_PC64_ansi_static";
const CIBLE: &str = "R6 Cagoule/Ubisoft";
/// Même compte, rangé par FPS Cagoule (recopié au premier lancement)
const CIBLE_AVANT: &str = "FPS Cagoule/Ubisoft";
/// Les sessions d'Ubisoft durent ~3 h : on en rouvre une un peu avant
const DUREE_SESSION: Duration = Duration::from_secs(2 * 3600 + 45 * 60);

pub const DOUBLE_AUTH: &str = "Ce compte a la double authentification : utilise un compte Ubisoft secondaire sans double authentification (gratuit, il n'a pas besoin du jeu).";

const RANG_MAX: u32 = 40;

#[derive(Serialize, Deserialize, Clone, Debug, Default, PartialEq)]
pub struct StatsUbi {
    /// Rang actuel, pic de la saison et pic général (meilleur rang vu par l'app, toutes saisons) : identifiants de RANGS
    pub rang: u32,
    pub points: u32,
    /// Place dans le classement des Champions (0 : pas dedans, ou inconnue)
    #[serde(default)]
    pub place: u32,
    pub pic_saison: u32,
    pub pic_general: u32,
    pub niveau: Option<u32>,
    /// Saison en cours, mode classé (ou partie rapide si aucune partie classée)
    pub kills: u32,
    pub morts: u32,
    pub victoires: u32,
    pub defaites: u32,
    pub abandons: u32,
    pub classe: bool,
    /// Saison Ubisoft du rang (28 et plus : classement actuel ; avant : ancien système)
    #[serde(default)]
    pub saison: u32,
    /// Classement solo/duo (depuis Y11S4, en plus de la flex) ; absent tant que la source ne le donne pas
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub solo_duo: Option<RangFile>,
    /// Division Légende (depuis Y11S3) : ses propres points, sa place et ses chiffres
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub legende: Option<RangFile>,
    /// Nom de la saison donné par la source, pour les saisons plus récentes que cette version
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub nom: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub details: Option<Details>,
    /// Dernières parties classées : heure de fin (ms, la même pour tous ses joueurs), 1 gagnée ou -1 perdue. Jamais gardé sur le disque
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub matchs: Vec<(u64, i8)>,
    /// Dernière photo connue, montrée le temps que les stats du jour arrivent
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub ancien: bool,
}

impl StatsUbi {
    fn parties(&self) -> u32 {
        self.victoires + self.defaites + self.abandons
    }
}

/// Le reste d'un classement : headshots, clutchs, premiers duels, manches
#[derive(Serialize, Deserialize, Clone, Debug, Default, PartialEq)]
#[serde(default)]
pub struct Details {
    pub pic_points: u32,
    pub assists: u32,
    pub headshots: u32,
    pub clutchs: u32,
    pub clutchs_perdus: u32,
    pub premiers_sangs: u32,
    pub premieres_morts: u32,
    pub manches_gagnees: u32,
    pub manches_perdues: u32,
    pub aces: u32,
}

/// Rang et chiffres d'un des deux classements
#[derive(Serialize, Deserialize, Clone, Debug, Default, PartialEq)]
pub struct RangFile {
    pub rang: u32,
    pub points: u32,
    /// Place dans le classement des Champions (0 : pas dedans, ou inconnue)
    #[serde(default)]
    pub place: u32,
    pub pic_saison: u32,
    pub kills: u32,
    pub morts: u32,
    pub victoires: u32,
    pub defaites: u32,
    pub abandons: u32,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub details: Option<Details>,
}

struct Session {
    ticket: String,
    id: String,
    debut: Instant,
}

static SESSIONS: Mutex<(Option<Session>, Option<Session>)> = Mutex::new((None, None));

fn valide(s: &Option<Session>) -> bool {
    s.as_ref().is_some_and(|s| s.debut.elapsed() < DUREE_SESSION)
}

/// Ouvre une session Ubisoft. `autorisation` (secret) passe par l'entrée standard.
fn ouvrir(autorisation: &str, appid: &str) -> Result<(Session, Value), String> {
    let script = format!(
        r#"[Net.ServicePointManager]::SecurityProtocol = [Net.ServicePointManager]::SecurityProtocol -bor [Net.SecurityProtocolType]::Tls12
try {{
  $r = Invoke-RestMethod -UseBasicParsing -TimeoutSec 20 -Method Post -Uri 'https://public-ubiservices.ubi.com/v3/profiles/sessions' -UserAgent '{AGENT}' -ContentType 'application/json' -Headers @{{ Authorization = $secret.Trim(); 'Ubi-AppId' = '{APPID_X}' }} -Body '{{"rememberMe":true}}'
  $r | ConvertTo-Json -Compress -Depth 6
}} catch {{
  $code = 0; try {{ $code = [int]$_.Exception.Response.StatusCode }} catch {{}}
  @{{ erreur = $code }} | ConvertTo-Json -Compress
}}"#,
        APPID_X = appid
    );
    let texte = crate::ps::executer_avec_secret(&script, autorisation)?;
    let v: Value = serde_json::from_str(&texte).map_err(|_| "Réponse d'Ubisoft illisible".to_string())?;
    if let Some(code) = v.get("erreur").and_then(Value::as_i64) {
        return Err(match code {
            401 => "E-mail ou mot de passe refusé par Ubisoft.".into(),
            429 => "Ubisoft limite les connexions : réessaie dans quelques minutes.".into(),
            0 => "Ubisoft injoignable (connexion Internet ?).".into(),
            c => format!("Connexion à Ubisoft refusée (code {c})."),
        });
    }
    let ticket = v.get("ticket").and_then(Value::as_str).unwrap_or("");
    if ticket.is_empty() {
        return Err(if v.get("twoFactorAuthenticationTicket").is_some_and(|t| !t.is_null()) { DOUBLE_AUTH.into() } else { "Connexion à Ubisoft refusée.".into() });
    }
    let id = v.get("sessionId").and_then(Value::as_str).unwrap_or("").to_string();
    Ok((Session { ticket: ticket.to_string(), id, debut: Instant::now() }, v))
}

/// Requête GET avec la session (le jeton passe par l'entrée standard)
fn lire(url: &str, s: &Session, appid: &str) -> Result<Value, String> {
    let script = format!(
        r#"[Net.ServicePointManager]::SecurityProtocol = [Net.ServicePointManager]::SecurityProtocol -bor [Net.SecurityProtocolType]::Tls12
try {{
  $r = Invoke-RestMethod -UseBasicParsing -TimeoutSec 20 -Uri {url} -UserAgent '{AGENT}' -Headers @{{ Authorization = 'Ubi_v1 t=' + $secret.Trim(); 'Ubi-AppId' = '{appid}'; 'Ubi-SessionId' = '{id}'; 'Ubi-LocaleCode' = 'en-US' }}
  $r | ConvertTo-Json -Compress -Depth 12
}} catch {{
  $code = 0; try {{ $code = [int]$_.Exception.Response.StatusCode }} catch {{}}
  @{{ erreur = $code }} | ConvertTo-Json -Compress
}}"#,
        url = crate::ps::chaine(url),
        id = s.id.replace('\'', "")
    );
    let texte = crate::ps::executer_avec_secret(&script, &s.ticket)?;
    let v: Value = serde_json::from_str(&texte).map_err(|_| "Réponse d'Ubisoft illisible".to_string())?;
    match v.get("erreur").and_then(Value::as_i64) {
        Some(c) => Err(format!("erreur {c}")),
        None => Ok(v),
    }
}

// --- Identifiants dans le Gestionnaire d'identification de Windows ---

fn large(s: &str) -> Vec<u16> {
    s.encode_utf16().chain(Some(0)).collect()
}

fn memoriser(email: &str, mot_de_passe: &str) -> bool {
    use windows_sys::Win32::Security::Credentials::{CredWriteW, CREDENTIALW, CRED_PERSIST_LOCAL_MACHINE, CRED_TYPE_GENERIC};
    let (cible, nom) = (large(CIBLE), large(email));
    let blob: Vec<u8> = mot_de_passe.encode_utf16().flat_map(u16::to_le_bytes).collect();
    let mut c: CREDENTIALW = unsafe { std::mem::zeroed() };
    c.Type = CRED_TYPE_GENERIC;
    c.TargetName = cible.as_ptr() as *mut u16;
    c.UserName = nom.as_ptr() as *mut u16;
    c.CredentialBlob = blob.as_ptr() as *mut u8;
    c.CredentialBlobSize = blob.len() as u32;
    c.Persist = CRED_PERSIST_LOCAL_MACHINE;
    unsafe { CredWriteW(&c, 0) != 0 }
}

fn identifiants() -> Option<(String, String)> {
    lire_identifiants(CIBLE)
}

/// Premier lancement : le compte Ubisoft connecté dans FPS Cagoule marche aussi ici (l'original reste en place)
pub fn reprendre_identifiants() {
    if identifiants().is_none() {
        if let Some((email, mot_de_passe)) = lire_identifiants(CIBLE_AVANT) {
            memoriser(&email, &mot_de_passe);
        }
    }
}

fn lire_identifiants(cible: &str) -> Option<(String, String)> {
    use windows_sys::Win32::Security::Credentials::{CredFree, CredReadW, CREDENTIALW, CRED_TYPE_GENERIC};
    let cible = large(cible);
    let mut p: *mut CREDENTIALW = std::ptr::null_mut();
    if unsafe { CredReadW(cible.as_ptr(), CRED_TYPE_GENERIC, 0, &mut p) } == 0 || p.is_null() {
        return None;
    }
    let r = unsafe {
        let c = &*p;
        let nom = if c.UserName.is_null() {
            String::new()
        } else {
            let n = (0..).take_while(|&i| *c.UserName.add(i) != 0).count();
            String::from_utf16_lossy(std::slice::from_raw_parts(c.UserName, n))
        };
        let octets = std::slice::from_raw_parts(c.CredentialBlob, c.CredentialBlobSize as usize);
        let unites: Vec<u16> = octets.chunks_exact(2).map(|x| u16::from_le_bytes([x[0], x[1]])).collect();
        (nom, String::from_utf16_lossy(&unites))
    };
    unsafe { CredFree(p as *const _) };
    Some(r)
}

fn oublier() {
    use windows_sys::Win32::Security::Credentials::{CredDeleteW, CRED_TYPE_GENERIC};
    let cible = large(CIBLE);
    unsafe { CredDeleteW(cible.as_ptr(), CRED_TYPE_GENERIC, 0) };
}

fn basique(email: &str, mot_de_passe: &str) -> String {
    format!("Basic {}", crate::ps::base64(format!("{email}:{mot_de_passe}").as_bytes()))
}

/// Se connecte et garde les identifiants. Renvoie le pseudo Ubisoft du compte.
pub fn connecter(email: &str, mot_de_passe: &str) -> Result<String, String> {
    let (s, v) = ouvrir(&basique(email.trim(), mot_de_passe), APPID)?;
    if !memoriser(email.trim(), mot_de_passe) {
        return Err("Impossible de garder les identifiants dans Windows.".into());
    }
    let pseudo = v.get("nameOnPlatform").and_then(Value::as_str).unwrap_or("").to_string();
    *SESSIONS.lock().unwrap() = (Some(s), None);
    Ok(pseudo)
}

pub fn deconnecter() {
    oublier();
    *SESSIONS.lock().unwrap() = (None, None);
}

/// Sessions valides (la seconde sert aux rangs), rouvertes avec les identifiants gardés si besoin
fn sessions() -> Result<(), String> {
    let mut s = SESSIONS.lock().unwrap();
    if !valide(&s.0) {
        let (email, mdp) = identifiants().ok_or("Pas de compte Ubisoft connecté.")?;
        s.0 = Some(ouvrir(&basique(&email, &mdp), APPID)?.0);
        s.1 = None;
    }
    if !valide(&s.1) {
        let base = format!("Ubi_v1 t={}", s.0.as_ref().unwrap().ticket);
        s.1 = Some(ouvrir(&base, APPID_RANGS)?.0);
    }
    Ok(())
}

/// Stats des profils (identifiants Ubisoft des replays). Un profil absent de la réponse (nom caché…) n'y est pas.
pub fn stats(profils: &[String]) -> Result<HashMap<String, StatsUbi>, String> {
    let profils: Vec<String> = profils.iter().filter(|p| !p.is_empty() && !p.starts_with("pseudo:")).map(|p| p.to_lowercase()).collect();
    if profils.is_empty() {
        return Ok(HashMap::new());
    }
    sessions()?;
    let liste = profils.join(",");
    let (rangs, niveaux) = {
        let s = SESSIONS.lock().unwrap();
        let rangs = lire(&format!("https://public-ubiservices.ubi.com/v2/spaces/{ESPACE_R6}/title/r6s/skill/full_profiles?profile_ids={liste}&platform_families=pc"), s.1.as_ref().unwrap(), APPID_RANGS);
        let niveaux = lire(&format!("https://public-ubiservices.ubi.com/v1/profiles/stats?profileIds={liste}&spaceId={ESPACE_R6}&statNames=PClearanceLevel"), s.0.as_ref().unwrap(), APPID);
        (rangs, niveaux)
    };
    // Session refusée : on la rouvrira à la prochaine demande
    if rangs.as_ref().is_err_and(|e| e.contains("401")) {
        *SESSIONS.lock().unwrap() = (None, None);
    }
    let mut out: HashMap<String, StatsUbi> = HashMap::new();
    lire_rangs(&rangs?, &mut out);
    if let Ok(n) = niveaux {
        for p in n.get("profiles").and_then(Value::as_array).into_iter().flatten() {
            let id = p.get("profileId").and_then(Value::as_str).unwrap_or("").to_lowercase();
            let niveau = p.pointer("/stats/PClearanceLevel/value").and_then(|v| v.as_str().and_then(|t| t.parse().ok()).or(v.as_u64().map(|x| x as u32)));
            if let (Some(s), Some(n)) = (out.get_mut(&id), niveau) {
                s.niveau = Some(n);
            }
        }
    }
    Ok(out)
}

// --- Serveur R6 Cagoule (r6-api) : un compte Ubisoft gardé sur le serveur, rien à configurer dans l'app ---

/// Requête GET au serveur des stats (pas de secret : rien ne passe par l'entrée standard)
pub fn serveur(base: &str, chemin: &str) -> Result<Value, String> {
    let url = format!("{}{chemin}", base.trim_end_matches('/'));
    if !url.starts_with("https://") {
        return Err("Adresse du serveur des stats invalide.".into());
    }
    match crate::http::lire(&url, "X-FPS-Cagoule: 1\r\n", 180) {
        Ok((200, texte)) => return lire_reponse(&texte),
        Ok((code, _)) => return lire_reponse(&format!("{{\"erreur_serveur\":{code}}}")),
        // Réseau particulier (proxy d'entreprise…) : l'ancien chemin, plus lent
        Err(_) => {}
    }
    // Texte JSON brut (Invoke-WebRequest) : Invoke-RestMethod | ConvertTo-Json emballe les listes de Windows
    // PowerShell 5.1 dans {"value": […], "Count": n}
    let script = format!(
        r#"[Net.ServicePointManager]::SecurityProtocol = [Net.ServicePointManager]::SecurityProtocol -bor [Net.SecurityProtocolType]::Tls12
try {{
  (Invoke-WebRequest -UseBasicParsing -TimeoutSec 180 -Uri {} -Headers @{{ 'X-FPS-Cagoule' = '1' }}).Content
}} catch {{
  $code = 0; try {{ $code = [int]$_.Exception.Response.StatusCode }} catch {{}}
  @{{ erreur_serveur = $code }} | ConvertTo-Json -Compress
}}"#,
        crate::ps::chaine(&url)
    );
    lire_reponse(&crate::ps::executer(&script)?)
}

/// Envoie `corps` (texte) au serveur R6 Cagoule en PUT ; le corps passe par l'entrée standard de PowerShell
pub fn serveur_envoyer(base: &str, chemin: &str, corps: &str) -> Result<Value, String> {
    let url = format!("{}{chemin}", base.trim_end_matches('/'));
    if !url.starts_with("https://") {
        return Err("Adresse du serveur invalide.".into());
    }
    let script = format!(
        r#"[Net.ServicePointManager]::SecurityProtocol = [Net.ServicePointManager]::SecurityProtocol -bor [Net.SecurityProtocolType]::Tls12
try {{
  (Invoke-WebRequest -UseBasicParsing -TimeoutSec 60 -Method Put -Uri {} -ContentType 'text/plain' -Body $secret -Headers @{{ 'X-FPS-Cagoule' = '1' }}).Content
}} catch {{
  $code = 0; try {{ $code = [int]$_.Exception.Response.StatusCode }} catch {{}}
  @{{ erreur_serveur = $code }} | ConvertTo-Json -Compress
}}"#,
        crate::ps::chaine(&url)
    );
    lire_reponse(&crate::ps::executer_avec_secret(&script, corps)?)
}

fn lire_reponse(texte: &str) -> Result<Value, String> {
    let v: Value = serde_json::from_str(if texte.is_empty() { "null" } else { texte }).map_err(|_| "Réponse du serveur des stats illisible".to_string())?;
    match v.get("erreur_serveur").and_then(Value::as_i64) {
        Some(429) => Err("Serveur des stats : trop de demandes, réessaie dans une minute.".into()),
        Some(0) => Err("Serveur des stats injoignable.".into()),
        Some(c) => Err(format!("Serveur des stats : erreur {c}.")),
        None => Ok(v),
    }
}

fn encoder(t: &str) -> String {
    t.bytes().map(|o| if o.is_ascii_alphanumeric() || b"-_.~".contains(&o) { (o as char).to_string() } else { format!("%{o:02X}") }).collect()
}

/// Stats de joueurs (profil, pseudo) via le serveur, qui interroge Arenyze par pseudo (20 par requête)
pub fn stats_serveur(base: &str, joueurs: &[(String, String)], frais: bool) -> Result<HashMap<String, Option<StatsUbi>>, String> {
    let mut out = HashMap::new();
    let valides: Vec<(String, String)> = joueurs.iter().filter(|(p, n)| !p.is_empty() && !p.starts_with("pseudo:") && !n.is_empty()).map(|(p, n)| (p.to_lowercase(), n.clone())).collect();
    for paquet in valides.chunks(20) {
        let liste: Vec<String> = paquet.iter().map(|(p, n)| format!("{p}:{}", encoder(n))).collect();
        let v = serveur(base, &format!("/v1/stats?joueurs={}{}", liste.join(","), if frais { "&frais=1" } else { "" }))?;
        // Absent de la réponse : pas encore chargé (Arenyze occupé), redemandé la prochaine fois
        for (p, _) in paquet {
            if let Some(s) = v.get(p) {
                out.insert(p.clone(), serde_json::from_value(s.clone()).ok());
            }
        }
    }
    Ok(out)
}

pub fn chercher_serveur(base: &str, pseudo: &str) -> Result<Vec<(String, String)>, String> {
    let v = serveur(base, &format!("/v1/chercher?pseudo={}", encoder(pseudo.trim())))?;
    // ConvertTo-Json transforme un tableau d'un seul élément en objet : on accepte les deux formes
    let liste: Vec<Value> = match v {
        Value::Array(a) if a.first().is_some_and(|x| x.is_string()) => vec![Value::Array(a)],
        Value::Array(a) => a,
        _ => vec![],
    };
    Ok(liste.into_iter().filter_map(|x| Some((x.get(0)?.as_str()?.to_string(), x.get(1)?.as_str()?.to_string()))).collect())
}

/// Dernière saison connue de cette version (Vital Signal), puis la plus récente vue
pub fn vieille_saison(s: &StatsUbi, cache: impl Iterator<Item = u32>) -> bool {
    s.saison > 0 && s.saison < cache.max().unwrap_or(0).max(44)
}

pub fn saisons_serveur(base: &str, profil: &str) -> Vec<StatsUbi> {
    match serveur(base, &format!("/v1/saisons?profil={}", profil.to_lowercase())) {
        Ok(Value::Array(a)) => a.into_iter().filter_map(|x| serde_json::from_value(x).ok()).collect(),
        Ok(v @ Value::Object(_)) => serde_json::from_value(v).ok().into_iter().collect(),
        _ => vec![],
    }
}

type SaisonsVues = HashMap<String, (Instant, Vec<StatsUbi>)>;
static SAISONS_VUES: Mutex<Option<SaisonsVues>> = Mutex::new(None);

/// Saisons des joueurs d'une partie ; gardées une demi-heure en mémoire
pub fn saisons_joueurs(base: &str, profils: &[String]) -> HashMap<String, Vec<StatsUbi>> {
    let mut out = HashMap::new();
    let mut manquants = Vec::new();
    {
        let vues = SAISONS_VUES.lock().unwrap();
        for p in profils.iter().take(20).map(|p| p.to_lowercase()).filter(|p| p.len() == 36 && p.chars().all(|c| c.is_ascii_hexdigit() || c == '-')) {
            match vues.as_ref().and_then(|v| v.get(&p)).filter(|(quand, _)| quand.elapsed() < Duration::from_secs(1800)) {
                Some((_, l)) => {
                    out.insert(p, l.clone());
                }
                None => manquants.push(p),
            }
        }
    }
    if manquants.is_empty() || !base.starts_with("https://") {
        return out;
    }
    for p in manquants {
        // Serveur injoignable ou trop sollicité : inutile d'insister pour les suivants
        let Ok(v) = serveur(base, &format!("/v1/saisons?profil={p}")) else { break };
        let Value::Array(a) = v else { continue };
        let saisons: Vec<StatsUbi> = a.into_iter().filter_map(|x| serde_json::from_value(x).ok()).collect();
        // Joueur que le serveur n'a pas encore chargé : redemandé la prochaine fois
        if !saisons.is_empty() {
            SAISONS_VUES.lock().unwrap().get_or_insert_with(HashMap::new).insert(p.clone(), (Instant::now(), saisons.clone()));
            out.insert(p, saisons);
        }
    }
    out
}

type AgentsVus = HashMap<String, (Instant, Value)>;
static AGENTS_VUS: Mutex<Option<AgentsVus>> = Mutex::new(None);

/// Agents les plus joués de la saison, par profil : { att: [{ nom, manches, kd }], def }, null s'il n'y en aura pas.
/// Absent : le serveur le charge encore. Gardés 6 h en mémoire ; les réponses vides sont redemandées plus tôt.
pub fn agents_joueurs(base: &str, joueurs: &[(String, String)]) -> Result<HashMap<String, Value>, String> {
    let mut out = HashMap::new();
    let mut manquants = Vec::new();
    {
        let vus = AGENTS_VUS.lock().unwrap();
        for (p, n) in joueurs.iter().take(10).filter(|(p, n)| p.len() == 36 && !n.is_empty()) {
            let p = p.to_lowercase();
            match vus.as_ref().and_then(|v| v.get(&p)).filter(|(quand, v)| quand.elapsed() < Duration::from_secs(if v.is_null() { 600 } else { 6 * 3600 })) {
                Some((_, v)) => {
                    out.insert(p, v.clone());
                }
                None => manquants.push(format!("{p}:{}", encoder(n))),
            }
        }
    }
    if manquants.is_empty() {
        return Ok(out);
    }
    if let Value::Object(recus) = serveur(base, &format!("/v1/agents?joueurs={}", manquants.join(",")))? {
        let mut vus = AGENTS_VUS.lock().unwrap();
        for (p, v) in recus {
            vus.get_or_insert_with(HashMap::new).insert(p.clone(), (Instant::now(), v.clone()));
            out.insert(p, v);
        }
    }
    Ok(out)
}

/// Tous les agents d'un joueur cette saison : { saison, tous: [[nom, a|d, manches, gagnées, kd, % hs]] }, ou null
pub fn agents_saison(base: &str, profil: &str, pseudo: &str) -> Result<Value, String> {
    if profil.len() != 36 || pseudo.is_empty() {
        return Ok(Value::Null);
    }
    serveur(base, &format!("/v1/agents-saison?joueurs={}:{}", encoder(&profil.to_lowercase()), encoder(pseudo)))
}

/// État de la clé du service, donné seulement à son propriétaire
pub fn etat_cle(base: &str, profil: &str) -> Option<Value> {
    serveur(base, &format!("/v1/cle?profil={}", encoder(profil))).ok().filter(|v| v["expire"].is_string())
}

/// Comptes Ubisoft (PC) dont le pseudo est exactement `pseudo` : (profil, pseudo)
pub fn chercher(pseudo: &str) -> Result<Vec<(String, String)>, String> {
    let pseudo = pseudo.trim();
    if pseudo.is_empty() {
        return Ok(vec![]);
    }
    sessions()?;
    let encode: String = pseudo.bytes().map(|o| if o.is_ascii_alphanumeric() || b"-_.~".contains(&o) { (o as char).to_string() } else { format!("%{o:02X}") }).collect();
    let v = {
        let s = SESSIONS.lock().unwrap();
        lire(&format!("https://public-ubiservices.ubi.com/v3/profiles?nameOnPlatform={encode}&platformType=uplay"), s.0.as_ref().unwrap(), APPID)?
    };
    Ok(v.get("profiles")
        .and_then(Value::as_array)
        .into_iter()
        .flatten()
        .filter_map(|p| Some((p.get("profileId")?.as_str()?.to_lowercase(), p.get("nameOnPlatform")?.as_str()?.to_string())))
        .collect())
}

/// Réponse de full_profiles : rang et pic de la saison (classé), KD et victoires (classé, sinon partie rapide)
pub fn lire_rangs(v: &Value, out: &mut HashMap<String, StatsUbi>) {
    let tableaux = v.pointer("/platform_families_full_profiles/0/board_ids_full_profiles").and_then(Value::as_array);
    let mut rapide: HashMap<String, StatsUbi> = HashMap::new();
    // Second classement depuis Y11S4 : « ranked » est la flex, « ranked_solo » le solo/duo
    let mut duos: HashMap<String, RangFile> = HashMap::new();
    for t in tableaux.into_iter().flatten() {
        let tableau = t.get("board_id").and_then(Value::as_str).unwrap_or("");
        if !matches!(tableau, "ranked" | "ranked_solo" | "standard") {
            continue;
        }
        for fp in t.get("full_profiles").and_then(Value::as_array).into_iter().flatten() {
            let n = |chemin: &str| fp.pointer(chemin).and_then(Value::as_u64).unwrap_or(0) as u32;
            let id = fp.pointer("/profile/id").and_then(Value::as_str).unwrap_or("").to_lowercase();
            if id.is_empty() {
                continue;
            }
            let s = StatsUbi {
                rang: n("/profile/rank").min(RANG_MAX),
                points: n("/profile/rank_points"),
                place: n("/profile/top_rank_position"),
                pic_saison: n("/profile/max_rank").min(RANG_MAX),
                pic_general: 0,
                niveau: None,
                kills: n("/season_statistics/kills"),
                morts: n("/season_statistics/deaths"),
                victoires: n("/season_statistics/match_outcomes/wins"),
                defaites: n("/season_statistics/match_outcomes/losses"),
                abandons: n("/season_statistics/match_outcomes/abandons"),
                classe: tableau == "ranked",
                saison: n("/profile/season_id"),
                solo_duo: None,
                legende: None,
                nom: None,
                details: None,
                matchs: vec![],
                ancien: false,
            };
            if tableau == "ranked" {
                out.insert(id, s);
            } else if tableau == "ranked_solo" {
                duos.insert(id, RangFile { rang: s.rang, points: s.points, place: s.place, pic_saison: s.pic_saison, kills: s.kills, morts: s.morts, victoires: s.victoires, defaites: s.defaites, abandons: s.abandons, details: None });
            } else {
                rapide.insert(id, s);
            }
        }
    }
    // Aucune partie classée cette saison : KD et victoires de la partie rapide, rang tel quel
    for (id, r) in rapide {
        let s = out.entry(id).or_insert_with(|| StatsUbi { classe: false, ..r.clone() });
        if s.victoires + s.defaites + s.abandons == 0 {
            (s.kills, s.morts, s.victoires, s.defaites, s.abandons, s.classe) = (r.kills, r.morts, r.victoires, r.defaites, r.abandons, false);
        }
    }
    for (id, d) in duos {
        if let Some(s) = out.get_mut(&id) {
            s.solo_duo = Some(d);
        }
    }
}

/// Historique par saison : Ubisoft ne donne que la saison en cours, l'app garde donc la dernière photo de chaque
/// saison de chaque joueur vu (ubisoft-saisons.json : profil → saison → stats)
fn noter_saisons(dossier: &Path, stats: &HashMap<String, StatsUbi>) {
    let chemin = dossier.join("ubisoft-saisons.json");
    let mut toutes: HashMap<String, std::collections::BTreeMap<u32, StatsUbi>> = crate::secours::lire_json(&chemin);
    for (id, s) in stats.iter().filter(|(_, s)| s.saison > 0) {
        let l = toutes.entry(id.clone()).or_default();
        // Une réponse en retard n'écrase pas la fin de saison déjà vue
        if l.get(&s.saison).is_none_or(|a| s.parties() >= a.parties()) {
            l.insert(s.saison, StatsUbi { matchs: vec![], ancien: false, ..s.clone() });
        }
    }
    crate::secours::ecrire_serre(&chemin, &toutes);
}

/// Saisons connues d'un profil, la plus récente d'abord
pub fn saisons(dossier: &Path, profil: &str) -> Vec<StatsUbi> {
    let toutes: HashMap<String, std::collections::BTreeMap<u32, StatsUbi>> =
        crate::secours::lire_json(&dossier.join("ubisoft-saisons.json"));
    toutes.get(&profil.to_lowercase()).map(|m| m.values().rev().cloned().collect()).unwrap_or_default()
}

/// Dernière photo de joueurs déjà vus cette saison, à montrer tout de suite en attendant leurs stats du jour
pub fn dernieres_photos(dossier: &Path, profils: &[String]) -> HashMap<String, StatsUbi> {
    let toutes: HashMap<String, std::collections::BTreeMap<u32, StatsUbi>> = crate::secours::lire_json(&dossier.join("ubisoft-saisons.json"));
    let derniere = toutes.values().filter_map(|m| m.keys().next_back().copied()).max().unwrap_or(0);
    profils
        .iter()
        .filter_map(|p| Some((p.clone(), toutes.get(p)?.get(&derniere)?.clone())))
        .map(|(p, s)| (p, StatsUbi { ancien: true, ..s }))
        .collect()
}

/// Pic général : meilleur rang jamais vu par l'app pour chaque joueur (ubisoft-pics.json), mis à jour ici,
/// avec l'historique des saisons
pub fn pics_generaux(dossier: &Path, stats: &mut HashMap<String, StatsUbi>) {
    noter_saisons(dossier, stats);
    let chemin = dossier.join("ubisoft-pics.json");
    let mut pics: HashMap<String, u32> = crate::secours::lire_json(&chemin);
    let mut change = false;
    for (id, s) in stats.iter_mut() {
        let pic = pics.entry(id.clone()).or_default();
        // Meilleur des deux classements
        let solo = s.solo_duo.as_ref().map_or(0, |d| d.pic_saison.max(d.rang));
        let haut = s.pic_saison.max(s.rang).max(solo);
        if haut > *pic {
            *pic = haut;
            change = true;
        }
        s.pic_general = *pic;
    }
    if change {
        crate::secours::ecrire_serre(&chemin, &pics);
    }
}

/// Points classés d'un de tes comptes à un moment donné
#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
pub struct Points {
    pub ms: u64,
    pub saison: u32,
    pub rang: u32,
    pub points: u32,
    /// Classement solo/duo (sinon la flex, ou le seul classement d'avant)
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub solo: bool,
}

const MAX_POINTS: usize = 3000;
type HistoriquePoints = HashMap<String, Vec<Points>>;

fn lire_points(dossier: &Path) -> HistoriquePoints {
    crate::secours::lire_json(&dossier.join("r6-points.json"))
}

/// Garde les points de tes comptes (`miens`) à chaque changement : Ubisoft n'en donne pas l'historique
pub fn noter_points(dossier: &Path, miens: &[String], stats: &HashMap<String, StatsUbi>, ms: u64) {
    static ECRITURE: std::sync::Mutex<()> = std::sync::Mutex::new(());
    let _seul = ECRITURE.lock().unwrap();
    let mut tous = lire_points(dossier);
    let mut change = false;
    for (id, s) in stats.iter().filter(|(id, _)| miens.contains(id)) {
        let flex = Some((s.rang, s.points, false)).filter(|_| s.classe);
        let solo = s.solo_duo.as_ref().map(|d| (d.rang, d.points, true));
        for (rang, points, solo) in [flex, solo].into_iter().flatten().filter(|x| x.0 > 0) {
            let l = tous.entry(id.clone()).or_default();
            let p = Points { ms, saison: s.saison, rang, points, solo };
            if l.iter().rev().find(|d| d.solo == solo).is_some_and(|d| Points { ms, ..d.clone() } == p) {
                continue;
            }
            l.push(p);
            let trop = l.len().saturating_sub(MAX_POINTS);
            l.drain(..trop);
            change = true;
        }
    }
    if change {
        crate::secours::ecrire_serre(&dossier.join("r6-points.json"), &tous);
    }
}

/// Points gardés d'un compte, du plus ancien au plus récent
pub fn points(dossier: &Path, profil: &str) -> Vec<Points> {
    lire_points(dossier).remove(&profil.to_lowercase()).unwrap_or_default()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn une_reponse_en_retard_ne_remplace_pas_la_fin_de_saison() {
        let d = std::env::temp_dir().join(format!("r6-saisons-{}", std::process::id()));
        std::fs::create_dir_all(&d).unwrap();
        let s = |saison: u32, points: u32, victoires: u32| HashMap::from([("p".to_string(), StatsUbi { saison, points, victoires, ..Default::default() })]);
        for x in [s(43, 4200, 204), s(43, 4173, 185), s(44, 3436, 40)] {
            noter_saisons(&d, &x);
        }
        assert_eq!(saisons(&d, "P").iter().map(|x| (x.saison, x.points)).collect::<Vec<_>>(), [(44, 3436), (43, 4200)]);
        // Ses dernières parties arrivent avec ses stats, mais ne sont pas gardées
        let x: StatsUbi = serde_json::from_str(r#"{"rang":1,"points":1,"pic_saison":1,"pic_general":1,"niveau":null,"kills":0,"morts":0,"victoires":300,"defaites":0,"abandons":0,"classe":true,"saison":44,"matchs":[[1797461144266,-1],[1797459785336,1]]}"#).unwrap();
        assert_eq!(x.matchs, [(1797461144266, -1), (1797459785336, 1)]);
        noter_saisons(&d, &HashMap::from([("p".to_string(), x)]));
        assert!(saisons(&d, "p")[0].victoires == 300 && saisons(&d, "p")[0].matchs.is_empty());
        // Déjà vu cette saison : sa dernière photo tout de suite ; pas vu depuis la saison d'avant : rien
        noter_saisons(&d, &HashMap::from([("q".to_string(), StatsUbi { saison: 43, points: 3000, victoires: 5, ..Default::default() })]));
        let photos = dernieres_photos(&d, &["p".to_string(), "q".to_string(), "r".to_string()]);
        assert!(photos.len() == 1 && photos["p"].ancien && photos["p"].victoires == 300);
        let _ = std::fs::remove_dir_all(&d);
        assert!(vieille_saison(&s(43, 1, 1)["p"], std::iter::empty()) && !vieille_saison(&s(44, 1, 1)["p"], std::iter::empty()));
        assert!(vieille_saison(&s(44, 1, 1)["p"], [45].into_iter()));
    }

    #[test]
    fn stats_du_serveur_avec_solo_duo_et_details() {
        let s: StatsUbi = serde_json::from_str(r#"{"rang":25,"points":3436,"pic_saison":28,"pic_general":34,"niveau":249,"kills":441,"morts":465,"victoires":40,"defaites":54,"abandons":1,"classe":true,"saison":44,"nom":"Vital Signal","details":{"headshots":270,"clutchs":5,"nouveau":1},"solo_duo":{"rang":29,"points":3841,"pic_saison":30,"kills":294,"morts":338,"victoires":31,"defaites":38,"abandons":0,"details":{"headshots":177}}}"#).unwrap();
        assert_eq!((s.nom.as_deref(), s.details.unwrap().headshots), (Some("Vital Signal"), 270));
        assert_eq!(s.solo_duo.map(|d| (d.points, d.details.unwrap().headshots)), Some((3841, 177)));
    }

    #[test]
    fn historique_des_points() {
        let d = std::env::temp_dir().join(format!("r6-cagoule-points-{}", std::process::id()));
        std::fs::create_dir_all(&d).unwrap();
        let s = |points: u32, rang: u32| StatsUbi { points, rang, saison: 43, classe: true, ..Default::default() };
        let miens = vec!["moi".to_string()];
        let noter = |x: StatsUbi, ms: u64| noter_points(&d, &miens, &HashMap::from([("moi".to_string(), x.clone()), ("autre".to_string(), x)]), ms);
        noter(s(3000, 21), 1);
        noter(s(3000, 21), 2); // pareil : pas noté
        noter(s(3040, 21), 3);
        noter(s(0, 0), 4); // non classé : pas une chute à zéro
        noter(StatsUbi { classe: false, ..s(900, 5) }, 5);
        assert_eq!(points(&d, "MOI").iter().map(|p| (p.ms, p.points)).collect::<Vec<_>>(), vec![(1, 3000), (3, 3040)]);
        assert!(points(&d, "autre").is_empty(), "seulement tes comptes");
        // Solo/duo : noté à part, sans renoter la flex qui n'a pas bougé
        let duo = |points: u32| StatsUbi { solo_duo: Some(RangFile { rang: 18, points, ..Default::default() }), ..s(3040, 21) };
        noter(duo(2700), 6);
        noter(duo(2700), 7);
        noter(duo(2725), 8);
        assert_eq!(points(&d, "moi")[2..].iter().map(|p| (p.ms, p.points, p.solo)).collect::<Vec<_>>(), vec![(6, 2700, true), (8, 2725, true)]);
        std::fs::remove_dir_all(&d).unwrap();
    }

    #[test]
    fn lecture_des_rangs() {
        let v: Value = serde_json::from_str(
            r#"{"platform_families_full_profiles":[{"platform_family":"pc","board_ids_full_profiles":[
            {"board_id":"ranked","full_profiles":[
              {"profile":{"id":"AAA","rank":19,"rank_points":2850,"max_rank":21,"season_id":40},"season_statistics":{"kills":120,"deaths":100,"match_outcomes":{"wins":12,"losses":8,"abandons":1}}},
              {"profile":{"id":"bbb","rank":0,"rank_points":1000,"max_rank":0,"season_id":40},"season_statistics":{"kills":0,"deaths":0,"match_outcomes":{"wins":0,"losses":0,"abandons":0}}}]},
            {"board_id":"ranked_solo","full_profiles":[
              {"profile":{"id":"AAA","rank":23,"rank_points":3250,"top_rank_position":123,"max_rank":24,"season_id":40},"season_statistics":{"kills":30,"deaths":20,"match_outcomes":{"wins":5,"losses":1,"abandons":0}}}]},
            {"board_id":"standard","full_profiles":[
              {"profile":{"id":"bbb","rank":0,"max_rank":0},"season_statistics":{"kills":50,"deaths":40,"match_outcomes":{"wins":6,"losses":4,"abandons":0}}}]},
            {"board_id":"event","full_profiles":[]}]}]}"#,
        )
        .unwrap();
        let mut out = HashMap::new();
        lire_rangs(&v, &mut out);
        let a = &out["aaa"];
        assert_eq!((a.rang, a.pic_saison, a.kills, a.victoires, a.classe), (19, 21, 120, 12, true));
        // Les deux classements restent séparés
        assert_eq!(a.solo_duo.as_ref().map(|d| (d.rang, d.points, d.pic_saison, d.victoires)), Some((23, 3250, 24, 5)));
        assert_eq!((a.place, a.solo_duo.as_ref().unwrap().place), (0, 123));
        assert_eq!(out["bbb"].solo_duo, None);
        // Pas de partie classée : KD et victoires de la partie rapide
        let b = &out["bbb"];
        assert_eq!((b.kills, b.victoires, b.classe), (50, 6, false));
    }
}
