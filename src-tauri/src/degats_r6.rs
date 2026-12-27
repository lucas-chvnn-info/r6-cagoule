// Dégâts d'une manche de Rainbow Six Siege, lus dans le replay (.rec) : qui a fait combien à qui.
//
// Le flux décompressé contient, après un instantané, des sections de blocs `tick:u32 taille:u32 0:u32` ;
// la section 0 est le flux des objets (`n:u16` puis paquets `objet:u32 aux:u32 taille:u32 données`) avec la
// position (x, y, z) et l'orientation du corps de chaque joueur. Structure décrite par heat3d_ext_r6
// (github.com/Holdi601/3DHeat-Ext-R6, licence MIT), réécrite ici.
// Les PV de chaque joueur sont une propriété (`23 objet 00000000 25 26 76 c9 taille valeur`) datée par son bloc.
// Le tireur n'est écrit nulle part : le coup final vient du killfeed, les autres coups vont à l'ennemi qui visait
// la victime à cet instant (regard = cap du corps + 90°). Vérifié sur 279 kills : 96 % justes quand la visée est nette.

use serde::Serialize;
use std::collections::{BTreeMap, HashMap, HashSet};

const NOM: &[u8] = &[0x22, 0x07, 0x94, 0x9B, 0xDC];
const ID_JOUEUR: &[u8] = &[0xEE, 0xD4, 0x45, 0xC8, 0x08];
const PV: &[u8] = &[0x00, 0x00, 0x00, 0x00, 0x25, 0x26, 0x76, 0xC9];
const KILLFEED: &[u8] = &[0x59, 0x34, 0xE5, 0x8B, 0x04];
const POSITION: &[u8] = &[0x73, 0x85, 0xFE];
/// Lien avec le joueur qui enregistre (`22 05c7b949 04 valeur:u32`) dans le bloc de chaque joueur
const LIEN: &[u8] = &[0x22, 0x05, 0xC7, 0xB9, 0x49, 0x04];
/// État du joueur (4 = mort) et marqueur d'une mort dans la liste des PV
const ETAT: &[u8] = &[0xE7, 0x88, 0xF6, 0xA5];
const ETAT_MORT: u8 = 4;
const MORT: u32 = u32::MAX;

/// Incertitude ajoutée par tick d'ancienneté de la position du tireur (au-delà de 8 ticks), en mètres
const PENALITE: f32 = 0.03;
/// Écart maximum entre la ligne de visée et la victime pour une visée sûre (m)
const SEUIL: f32 = 1.5;

#[derive(Serialize, Clone, Debug, Default)]
pub struct JoueurDegats {
    pub pseudo: String,
    /// Identifiant du profil Ubisoft (vide si le replay ne le donne pas)
    pub profil: String,
    /// Lien avec le joueur qui enregistre : 5 lui-même, 3 son groupe, 2 coéquipier, 1 adversaire (0 inconnu)
    pub lien: u8,
    pub equipe: u8,
    pub operateur: Option<String>,
    /// Dégâts infligés aux ennemis
    pub inflige: u32,
    /// Dégâts reçus
    pub recu: u32,
    pub kills: u32,
    /// Kills à la tête (killfeed)
    pub kills_tete: u32,
    /// Ennemis touchés puis achevés par un coéquipier (estimation, si les compteurs du jeu manquent)
    pub assists: u32,
    /// Compteurs du jeu depuis le début de la partie, à la fin de cette manche : score, kills, assists
    pub partie: Option<Compteurs>,
    pub mort: bool,
    /// PV rendus à son équipe (Doc seulement : ses patchs soignent à distance)
    pub soins: u32,
    /// Son arme principale (rempli à la fin de la manche)
    pub arme: Option<&'static str>,
    /// Lieu d'arrivée, en attaque (rempli à la fin de la manche)
    pub arrivee: Option<String>,
}

#[derive(Serialize, Clone, Copy, Debug, Default, PartialEq)]
pub struct Compteurs {
    pub score: u32,
    pub kills: u32,
    pub assists: u32,
}

const SCORE: [u8; 4] = [0xEC, 0xDA, 0x4F, 0x80];
const KILLS: [u8; 4] = [0x1C, 0xD2, 0xB1, 0x9D];
const ASSISTS: [u8; 4] = [0x4D, 0x73, 0x7F, 0x9E];

/// Champs d'un objet après `23 objet:u32 00000000` en `i` : `champ:u32 taille:u8 valeur`, enchaînés par `22`
fn champs_objet(b: &[u8], i: usize) -> Vec<([u8; 4], u32)> {
    let mut out = Vec::new();
    let mut q = i + 9;
    while let (Some(champ), Some(&n)) = (b.get(q..q + 4), b.get(q + 4)) {
        if n > 16 {
            break;
        }
        let v = b.get(q + 5..q + 5 + (n as usize).min(4)).map_or(0, |x| x.iter().rev().fold(0u32, |a, &o| (a << 8) | o as u32));
        out.push((champ.try_into().unwrap(), v));
        q += 5 + n as usize;
        if b.get(q) != Some(&0x22) {
            break;
        }
        q += 1;
    }
    out
}

/// Débuts des enregistrements `23 objet 00000000` (objet en …f0) dans `b[debut..fin]`
fn enregistrements(b: &[u8], debut: usize, fin: usize) -> impl Iterator<Item = (usize, u32)> + '_ {
    let fin = fin.min(b.len());
    (debut..fin.saturating_sub(9)).filter(move |&i| b[i] == 0x23 && b[i + 4] == 0xF0 && b[i + 5..i + 9] == [0, 0, 0, 0]).map(move |i| (i, u32_a(b, i + 1).unwrap_or(0)))
}

#[derive(Serialize, Clone, Debug)]
pub struct Coup {
    pub tireur: Option<String>,
    pub victime: String,
    pub degats: u32,
    /// « feed » (coup final), « effet » (gaz, flammes, explosion), « visée », « suite » ou « inconnu »
    pub certitude: &'static str,
    /// Gadget qui a fait ces dégâts (gaz, flammes, explosion)
    #[serde(skip_serializing_if = "Option::is_none")]
    pub par: Option<&'static str>,
    /// Coup final (la victime est tombée à 0)
    #[serde(rename = "final")]
    pub final_: bool,
    /// Répartition estimée des dégâts : tête, corps, bras et jambes (somme = `degats`)
    pub tete: u32,
    pub corps: u32,
    pub membres: u32,
    /// Nombre de balles estimé dans chaque zone : tête, corps, bras et jambes
    pub balles: [u32; 3],
    /// Moment du coup dans le replay (30 ticks par seconde)
    pub tick: u32,
}

/// Bras et jambes : 75 % des dégâts d'un tir au corps
const MEMBRE: f32 = 0.75;
/// Coups vus dans un même tick : 1 ou 2 balles, au corps (1) ou aux membres (0,75)
const BALLES: [(f32, u32, u32); 5] = [(1.0, 1, 0), (MEMBRE, 0, 1), (2.0, 2, 0), (1.0 + MEMBRE, 1, 1), (2.0 * MEMBRE, 0, 2)];
const TOLERANCE: f32 = 0.06;

/// Décomposition d'un coup en balles au corps et aux membres pour un dégât de base `base`
fn balles(d: u32, base: f32) -> Option<(u32, u32)> {
    BALLES.iter().find(|(k, _, _)| ((d as f32) / (base * k) - 1.0).abs() <= TOLERANCE).map(|&(_, c, m)| (c, m))
}

/// Dégât d'une balle au corps d'un tireur : la valeur qui explique le plus de ses coups (les plus forts à égalité)
pub fn degat_de_base(coups: &[u32]) -> Option<f32> {
    let max = *coups.iter().max()? as f32;
    let mut candidats: Vec<f32> = coups.iter().flat_map(|&d| [d as f32, d as f32 / MEMBRE, d as f32 / 2.0]).filter(|&b| b >= max / 2.05 && b <= max * 1.34).collect();
    // Croissant : à égalité, max_by_key garde le dernier, donc le plus fort
    candidats.sort_by(|a, b| a.total_cmp(b));
    // Le plus de coups expliqués (une balle compte plus que deux balles dans le même tick, plus rares), puis le plus
    // de coups d'une seule balle au corps (17 et 34 : 17 au corps, pas 22,7 aux membres ; 45 et 60 : 60, pas 30)
    let score = |b: f32| -> (u32, usize) {
        let poids = coups.iter().map(|&d| match balles(d, b) {
            Some((c, m)) if c + m == 1 => 10,
            Some(_) => 6,
            None => 0,
        });
        (poids.sum(), coups.iter().filter(|&&d| balles(d, b) == Some((1, 0))).count())
    };
    candidats.into_iter().max_by_key(|&b| score(b))
}

/// Répartit un coup entre tête, corps et membres : (dégâts, balles), chacun [tête, corps, membres]
fn zones(d: u32, base: Option<f32>, final_: bool, tete: bool) -> ([u32; 3], [u32; 3]) {
    if final_ && tete {
        return ([d, 0, 0], [1, 0, 0]);
    }
    let Some(base) = base else { return ([0, d, 0], [0, 1, 0]) };
    match balles(d, base) {
        Some((c, m)) => {
            let part_corps = (d as f32 * c as f32 / (c as f32 + m as f32 * MEMBRE)).round() as u32;
            ([0, part_corps, d - part_corps], [0, c, m])
        }
        // Coup final rogné par les PV restants, ou dégâts réduits par la distance : au plus proche
        None if final_ || d as f32 >= base * (1.0 + MEMBRE) / 2.0 => ([0, d, 0], [0, 1, 0]),
        None => ([0, 0, d], [0, 0, 1]),
    }
}

impl Bilan {
    /// Gadget qui a tué ce joueur (C4, piège, gaz…), None si c'est une balle ou si on ne sait pas
    pub fn gadget_du_kill(&self, tueur: &str, victime: &str) -> Option<&'static str> {
        self.coups.iter().find(|c| c.final_ && c.victime == victime && c.tireur.as_deref() == Some(tueur) && c.par.is_some())?.par
    }
}

#[derive(Serialize, Clone, Debug, Default)]
pub struct Bilan {
    /// Mode de jeu : « flex », « solo_duo », « classee », « rapide »… (Manche::mode)
    pub mode: Option<&'static str>,
    /// Partie (dossier du match dans « MatchReplay ») : les manches d'une même partie vont ensemble
    pub partie: String,
    pub map: Option<String>,
    pub manche: u32,
    pub moi: Option<String>,
    /// Manches gagnées par ton équipe et par l'adversaire à la fin de cette manche
    pub nous: u32,
    pub eux: u32,
    /// Manche gagnée par ton équipe ; tu étais en attaque (d'après ton opérateur)
    pub gagnee: Option<bool>,
    pub attaque: Option<bool>,
    pub joueurs: Vec<JoueurDegats>,
    pub coups: Vec<Coup>,
    /// Moment de chaque kill dans le replay (tick, victime)
    pub feed: Vec<(u32, String)>,
    /// Horloge de la manche : (tick, secondes de jeu écoulées) à chaque seconde du chrono. Sert à placer
    /// les coups sur la vidéo (les ticks ne sont pas réguliers : environ 150 par seconde, variable)
    pub horloge: Vec<(u32, u32)>,
    /// Gadgets d'opérateurs posés ou lancés pendant la manche
    pub gadgets: Vec<GadgetVu>,
    /// Comment tu es mort (rempli à la fin de la manche, voir `lieux_r6::ma_mort`)
    pub ma_mort: Option<crate::lieux_r6::MaMort>,
    /// PV regagnés par chaque équipe, quel que soit le soigneur (contrôle de `soins`)
    #[serde(skip)]
    #[allow(dead_code)]
    pub rendus: [u32; 2],
    /// Dégâts pas (encore) calculés : seulement ce que dit le fil des kills, voir `bilan_rapide`
    pub sans_degats: bool,
    /// Première version, montrée tout de suite : la suite de la lecture la remplace
    pub provisoire: bool,
}

/// (manches gagnées par ton équipe, par l'adversaire, manche gagnée, tu attaquais)
fn resultat(m: &crate::replays_r6::Manche) -> (u32, u32, Option<bool>, Option<bool>) {
    let (nous, eux, gagnee) = match m.mon_equipe_entete.map(|e| e as usize & 1) {
        Some(i) => {
            let change = m.scores != m.scores_avant;
            (m.scores[i], m.scores[1 - i], change.then(|| m.scores[i] > m.scores_avant[i]))
        }
        None => (0, 0, None),
    };
    let attaque = m.mon_operateur().and_then(|j| crate::replays_r6::OPERATEURS.iter().find(|o| o.0 == j.operateur_id)).and_then(|o| o.2);
    (nous, eux, gagnee, attaque)
}

/// Joueurs, kills, morts et score d'une manche, sans aucun calcul : le tableau et les stats n'attendent pas les dégâts
pub fn bilan_rapide(donnees: &[u8], m: &crate::replays_r6::Manche, partie: &str) -> Bilan {
    let (nous, eux, gagnee, attaque) = resultat(m);
    let liens = lobby(donnees, m, partie).map(|l| l.joueurs).unwrap_or_default();
    let joueurs = m
        .joueurs
        .iter()
        .map(|j| JoueurDegats {
            pseudo: j.pseudo.clone(),
            profil: j.profil.clone(),
            lien: if Some(&j.pseudo) == m.moi.as_ref() { 5 } else { liens.iter().find(|l| l.pseudo == j.pseudo).map_or(0, |l| l.lien) },
            equipe: j.equipe,
            operateur: j.operateur.clone(),
            kills: m.kills.iter().filter(|k| k.tueur == j.pseudo).count() as u32,
            kills_tete: m.kills.iter().filter(|k| k.tueur == j.pseudo && k.headshot).count() as u32,
            mort: m.kills.iter().any(|k| k.victime == j.pseudo),
            ..Default::default()
        })
        .collect();
    Bilan { mode: m.mode(), partie: partie.into(), map: m.map.clone(), manche: m.manche, moi: m.moi.clone(), nous, eux, gagnee, attaque, joueurs, sans_degats: true, provisoire: true, ..Default::default() }
}


/// Gadget posé ou lancé pendant la manche
#[derive(Serialize, Clone, Debug)]
pub struct GadgetVu {
    pub tick: u32,
    pub operateur: String,
    pub nom: &'static str,
    /// Joueur qui joue cet opérateur dans la manche
    pub joueur: Option<String>,
    /// Où il finit : posé, ou là où il s'est arrêté (décimètres)
    #[serde(skip)]
    pub fin: [i32; 3],
    /// Trajet d'un objet lancé
    #[serde(skip)]
    pub vol: Vol,
    /// Fin de l'objet : tick, et s'il a explosé (ou s'est ouvert) plutôt que d'être détruit ou ramassé
    #[serde(skip)]
    pub arret: Option<(u32, bool)>,
    #[serde(skip)]
    objet: u32,
}

/// Un lancer : ses points tant qu'il bouge (tick, position en centimètres), et le dernier instant où l'objet existait
#[derive(Clone, Debug, Default, PartialEq)]
pub struct Vol {
    points: Vec<(u32, [i32; 3])>,
    dernier: Option<u32>,
}

/// Grenades : le jeu réutilise le même objet pour la suivante, et leur trajet s'arrête quand elles explosent ou s'ouvrent
const GRENADES: [&str; 5] = ["Grenade à fragmentation", "Grenade à impact", "Grenade incapacitante", "Grenade fumigène", "Grenade IEM"];

/// Découpe les points d'un objet en lancers (centimètres). Collé à une porte ou à un joueur, l'objet donne sa place par rapport à lui :
/// ces points, autour de zéro, sont ignorés. Un silence puis un départ ailleurs : c'est un nouveau lancer.
fn lancers(points: &[(u32, [i32; 3])]) -> Vec<Vol> {
    const SILENCE: u32 = 300;
    let loin = |a: &[i32; 3], b: &[i32; 3]| (0..3).map(|k| ((a[k] - b[k]) as f64).powi(2)).sum::<f64>().sqrt();
    let mut out: Vec<Vol> = Vec::new();
    for (tick, q) in points {
        let Some(v) = out.last_mut() else {
            out.push(Vol { points: vec![(*tick, *q)], dernier: Some(*tick) });
            continue;
        };
        let (_, avant) = *v.points.last().unwrap();
        let (d, silence) = (loin(q, &avant), tick.saturating_sub(v.dernier.unwrap_or(0)));
        if d > 150.0 && silence > SILENCE {
            out.push(Vol { points: vec![(*tick, *q)], dernier: Some(*tick) });
            continue;
        }
        // Un saut de plus de 1,5 m d'un point au suivant n'est pas un vol
        if d > 150.0 && silence < 40 {
            continue;
        }
        v.dernier = Some(*tick);
        if d >= 12.0 {
            v.points.push((*tick, *q));
        }
    }
    out
}

const CREATION: &[u8] = &[0x61, 0x73, 0x85, 0xFE];
/// Présent seulement dans la création d'une charge de brèche normale
const CHARGE_MOLLE: &[u8] = &[0x56, 0x55, 0x66, 0xC8, 0x64];

/// Création d'un objet : composants, puis numéro du modèle
struct Creation {
    objet: u32,
    composants: Vec<u32>,
    modele: u64,
    molle: bool,
    /// Taille d'un gadget de l'inventaire (les éclats, projectiles et pièces détachées sont plus courts)
    entiere: bool,
}

/// Objets créés entre deux positions du flux, dans l'ordre
fn creations(b: &[u8], debut: usize, fin: usize) -> Vec<Creation> {
    let mut out = Vec::new();
    let mut p = trouver(b, CREATION, debut.max(12), fin);
    while let Some(i) = p {
        p = trouver(b, CREATION, i + 4, fin);
        let (Some(objet), Some(rappel), Some(taille), Some(n)) = (u32_a(b, i - 12), u32_a(b, i + 4), u32_a(b, i - 4), u32_a(b, i + 53)) else { continue };
        if objet != rappel || taille > 4000 || n > 8 {
            continue;
        }
        let composants: Vec<u32> = (0..n as usize).filter_map(|k| u32_a(b, i + 57 + 4 * k)).collect();
        let k = i + 57 + 4 * n as usize;
        let (Some(bas), Some(haut)) = (u32_a(b, k), u32_a(b, k + 4)) else { continue };
        let molle = trouver(b, CHARGE_MOLLE, i, i + taille as usize).is_some();
        out.push(Creation { objet, composants, modele: u64::from(haut) << 32 | u64::from(bas), molle, entiere: taille == 138 + 4 * n });
    }
    out
}

/// Attaquants dans l'ordre de leur équipement, distribué à la fin de la préparation : c'est l'ordre des joueurs de
/// l'équipe, et donc l'opérateur réellement joué, même après plusieurs changements pendant la préparation. Chaque
/// attaquant a son propre modèle de drone, toujours présent dans son équipement
pub fn attaquants(donnees: &[u8]) -> Vec<&'static str> {
    let Some(f) = Flux::ouvrir(donnees) else { return vec![] };
    let Some(&(debut, fin)) = f.sections.first() else { return vec![] };
    let mut out: Vec<&'static str> = Vec::new();
    for c in creations(f.b, debut, fin) {
        if let Some((op, crate::gadgets_r6::DRONE)) = crate::gadgets_r6::modele(c.modele) {
            if !out.contains(&op) {
                out.push(op);
            }
        }
    }
    out
}

/// Gadgets posés ou lancés pendant la manche. Le numéro du modèle donne le gadget et l'opérateur ; un objet de
/// l'inventaire reste en (0, 0, 0) jusqu'à son utilisation, sa première vraie position est donc le bon moment
fn gadgets(f: &Flux, tr: &HashMap<u32, Trace>, m: &crate::replays_r6::Manche, corps: &HashMap<String, u32>) -> Vec<GadgetVu> {
    use crate::gadgets_r6::{composant, deviner, modele, DRONE, GRENADE};
    let b = f.b;
    let Some(&(_, fin0)) = f.sections.first() else { return vec![] };
    let premiere = |o: u32| tr.get(&o)?.points.iter().find(|p| p.x.abs() + p.y.abs() + p.z.abs() > 0.05);
    // Dernière place sur la map : ni zéro, ni une place donnée par rapport à la porte ou au joueur où l'objet est collé
    let derniere = |o: u32| {
        let Some(p0) = premiere(o) else { return [0; 3] };
        let local = p0.x.hypot(p0.y) > 4.0;
        let l = &tr[&o].points;
        l.iter().rev().find(|p| if local { p.x.abs() > 1.5 || p.y.abs() > 1.5 } else { p.x.abs() + p.y.abs() + p.z.abs() > 0.05 }).map_or([0; 3], |p| [dm(p.x), dm(p.y), dm(p.z)])
    };
    // Celui qui lance : le joueur le plus proche à ce moment
    let lanceur = |tick: u32, q: &[i32; 3], max: f32| {
        let (d, nom) = corps
            .iter()
            .filter_map(|(nom, o)| {
                let p = etat(&tr.get(o)?.points, tick)?;
                Some((((q[0] as f32 / 100.0 - p.x).powi(2) + (q[1] as f32 / 100.0 - p.y).powi(2) + (q[2] as f32 / 100.0 - p.z).powi(2)).sqrt(), nom))
            })
            .min_by(|x, y| x.0.total_cmp(&y.0))?;
        let op = m.joueurs.iter().find(|j| &j.pseudo == nom).and_then(|j| j.operateur.clone())?;
        (d <= max).then(|| (nom.clone(), op))
    };
    // Lancers d'un objet, dans l'ordre
    let vols = |c: &Creation| {
        let Some(t) = tr.get(&c.objet).filter(|_| c.composants.contains(&composant::LANCE)) else { return vec![] };
        let l: Vec<(u32, [i32; 3])> = t.points.iter().filter(|p| p.x.abs() + p.y.abs() + p.z.abs() > 0.05).map(|p| (p.tick, [p.x, p.y, p.z].map(|v| (v * 100.0).round() as i32))).collect();
        lancers(&l)
    };
    // Trajet du gadget qui vient d'être ajouté ; pour une grenade, ses autres lancers sont des grenades de plus
    let voler = |out: &mut Vec<GadgetVu>, l: Vec<Vol>| {
        let Some(i0) = out.len().checked_sub(1) else { return };
        let (nom, bout) = (out[i0].nom, |v: &Vol| v.points.last().unwrap().1.map(|x| (x as f32 / 10.0).round() as i32));
        if !GRENADES.contains(&nom) {
            if let Some(v) = l.into_iter().next() {
                out[i0].vol = v;
            }
            return;
        }
        for (i, v) in l.into_iter().enumerate() {
            if i == 0 {
                out[i0].fin = bout(&v);
                out[i0].vol = v;
            } else if let Some((joueur, operateur)) = lanceur(v.points[0].0, &v.points[0].1, 2.5) {
                let objet = out[i0].objet;
                out.push(GadgetVu { tick: v.points[0].0, operateur, nom, joueur: Some(joueur), fin: bout(&v), vol: v, arret: None, objet });
            }
        }
    };
    let mut vus = HashSet::new();
    let mut out: Vec<GadgetVu> = Vec::new();
    let mut inconnus: Vec<(Creation, &Point)> = Vec::new();
    for c in creations(b, 0, fin0) {
        if !(c.composants.contains(&composant::POSE) || c.composants.contains(&composant::LANCE)) || !vus.insert(c.objet) {
            continue;
        }
        let Some(p) = premiere(c.objet) else { continue };
        match modele(c.modele) {
            Some((_, DRONE)) => {}
            Some((op, nom)) => {
                if let Some(j) = m.joueurs.iter().find(|j| j.operateur.as_deref() == Some(op)) {
                    out.push(GadgetVu { tick: p.tick, operateur: op.to_string(), nom, joueur: Some(j.pseudo.clone()), fin: derniere(c.objet), vol: Vol::default(), arret: None, objet: c.objet });
                    voler(&mut out, vols(&c));
                }
            }
            None if c.entiere => inconnus.push((c, p)),
            None => {}
        }
    }
    // Modèles absents de la table : codes du journal qui citent l'objet, 8 octets avant son identifiant
    if !inconnus.is_empty() {
        let mut codes: HashMap<u32, Vec<u32>> = inconnus.iter().map(|(c, _)| (c.objet, Vec::new())).collect();
        for i in fin0 + 8..b.len().saturating_sub(3) {
            let o = u32::from_le_bytes([b[i], b[i + 1], b[i + 2], b[i + 3]]);
            if let Some(l) = codes.get_mut(&o) {
                l.push(u32::from_le_bytes([b[i - 8], b[i - 7], b[i - 6], b[i - 5]]));
            }
        }
        for (c, a) in inconnus {
            let Some(nom) = deviner(&c.composants, c.molle, &codes[&c.objet]) else { continue };
            // Porteur : le joueur le plus proche à ce moment (2 m au plus)
            let proche = corps
                .iter()
                .filter_map(|(nom_j, o)| {
                    let q = etat(&tr.get(o)?.points, a.tick)?;
                    Some((((a.x - q.x).powi(2) + (a.y - q.y).powi(2) + (a.z - q.z).powi(2)).sqrt(), nom_j))
                })
                .min_by(|x, y| x.0.total_cmp(&y.0));
            let Some((dist, joueur)) = proche else { continue };
            let Some(operateur) = m.joueurs.iter().find(|j| &j.pseudo == joueur).and_then(|j| j.operateur.clone()) else { continue };
            let defenseur = crate::replays_r6::OPERATEURS.iter().any(|(_, n, a)| *n == operateur && *a == Some(false));
            if dist > 2.0 || (nom == GRENADE && defenseur) {
                continue;
            }
            out.push(GadgetVu { tick: a.tick, operateur, nom, joueur: Some(joueur.clone()), fin: derniere(c.objet), vol: Vol::default(), arret: None, objet: c.objet });
            voler(&mut out, vols(&c));
        }
    }
    // Une salve (les 6 billes de Hibana) ne compte qu'une fois
    out.sort_by_key(|g| g.tick);
    let mut unique: Vec<GadgetVu> = Vec::new();
    for g in out {
        if !unique.iter().rev().take_while(|u| g.tick - u.tick < SALVE).any(|u| u.nom == g.nom && u.joueur == g.joueur) {
            unique.push(g);
        }
    }
    // Une grenade qui finit sans exploser près d'un ADS ou d'un Mag-NET encore en place a été interceptée (11 fragmentations sur 12) ; ailleurs, elle a explosé
    let fin_de = |g: &GadgetVu| tr.get(&g.objet)?.fins.iter().copied().find(|x| *x >= g.vol.dernier.unwrap_or(g.tick));
    let defenses: Vec<(u32, u32, [i32; 3])> = unique.iter().filter(|g| matches!(g.nom, "ADS" | "Mag-NET")).map(|g| (g.tick, fin_de(g).unwrap_or(u32::MAX), g.fin)).collect();
    for g in unique.iter_mut() {
        g.arret = fin_de(g).map(|x| {
            let intercepte = || defenses.iter().any(|(de, a, q)| (*de..=a.saturating_add(20)).contains(&x) && (0..3).map(|i| f64::from(q[i] - g.fin[i]).powi(2)).sum::<f64>() < 3600.0);
            (x, explose(f, g.nom, x) || (GRENADES.contains(&g.nom) && !intercepte()))
        });
    }
    unique
}

/// Effets joués par le jeu quand un gadget explose ou s'ouvre, d'après 3 409 fins d'objets : ils accompagnent les dégâts
/// (piège EDD 16 fois sur 16, mine Gu 25 sur 26) et n'apparaissent presque jamais pour un autre gadget
const SIGNATURES: [(&str, &[u64]); 24] = [
    ("C4", &[0x191a4bd59, 0x2940391600, 0x31057f817]),
    ("Claymore", &[0x94c0c2a68]),
    ("Grenade à fragmentation", &[0x2d0283da00, 0x5ea61fe100]),
    ("Grenade à impact", &[0x94c0c2c86, 0x7b5d84f6f]),
    ("Grenade incapacitante", &[0x191a52228]),
    ("Grenade fumigène", &[0x64a0cf417]),
    ("Grenade IEM", &[0x59fe218fb1, 0x59fe22f693]),
    ("Grenade à gaz", &[0x22b92c6e7f]),
    ("Grenade KS79 Lifeline", &[0x108f84dcb7]),
    ("Charge de brèche", &[0x4564610200, 0x1091abd65]),
    ("Charge de brèche lourde", &[0x4271fe3fbf]),
    ("Charge de brèche M120", &[0x1953749e8]),
    ("Charge exothermique", &[0x63b37e9d9d]),
    ("Charge à fragmentation", &[0x6d2c218c8]),
    ("Lance explosive LV", &[0x352a406a06]),
    ("X-KAIROS", &[0xa52ce0aba]),
    ("Candela", &[0xd130226ee, 0xc510f03bd]),
    ("Carreau fumigène", &[0x10ff9550ea]),
    ("Piège EDD", &[0x5d15f6cb01]),
    ("Mine Gu", &[0xc6b9d50a1, 0xc02a651ea]),
    ("Mine Grzmot", &[0xf644dc47c]),
    ("Airjab", &[0x2461bac58a]),
    ("Volcán", &[0x54d3eecb5c, 0x6a66a3d07c]),
    ("Shumikha", &[0x3908fbf45c]),
];

/// Portée des dégâts d'une explosion en mètres, mesurée sur 225 manches (0 : elle ne blesse pas, ou on ne l'a jamais vu)
fn souffle(nom: &str) -> f32 {
    match nom {
        "C4" | "Claymore" | "Charge à fragmentation" => 4.5,
        "Grenade à fragmentation" => 3.5,
        "Piège EDD" => 3.0,
        "Grenade à impact" | "Grenade KS79 Lifeline" | "Lance explosive LV" | "Charge de brèche" | "Charge de brèche M120" => 2.2,
        "Mine Gu" => 1.5,
        _ => 0.0,
    }
}

/// Mètres entre un joueur et une place en décimètres
fn distance(p: &Point, q: [i32; 3]) -> f32 {
    let d = [p.x, p.y, p.z];
    (0..3).map(|i| (d[i] - q[i] as f32 / 10.0).powi(2)).sum::<f32>().sqrt()
}

fn explose(f: &Flux, nom: &str, tick: u32) -> bool {
    let Some((_, ids)) = SIGNATURES.iter().find(|s| s.0 == nom) else { return false };
    f.blocs
        .iter()
        .filter(|k| k.section != 0 && k.tick + 4 >= tick && k.tick <= tick + 10)
        .any(|k| ids.iter().any(|id| trouver(f.b, &id.to_le_bytes(), k.debut, k.fin).is_some()))
}

/// Environ une seconde (les ticks ne sont pas réguliers)
const SALVE: u32 = 150;

const CHRONO: &[u8] = &[0x1F, 0x07, 0xEF, 0xC9];

/// Horloge de la manche, avec les mêmes règles que la lecture du chrono dans replays_r6 (seules les vraies
/// secondes comptent : ni la remise à 0, ni les sauts au début de l'action ou à la pose du désamorceur)
fn horloge(f: &Flux) -> Vec<(u32, u32)> {
    let b = f.b;
    let (mut out, mut ecoule, mut precedent) = (Vec::new(), 0u32, None::<u32>);
    let mut p = trouver(b, CHRONO, 0, b.len());
    while let Some(i) = p {
        p = trouver(b, CHRONO, i + CHRONO.len(), b.len());
        let Some(t) = u32_a(b, i + CHRONO.len() + 1) else { continue };
        if let Some(prec) = precedent {
            if let Some(n) = crate::replays_r6::secondes_passees(prec, t) {
                ecoule += n;
                if let Some(tick) = f.tick(i) {
                    out.push((tick, ecoule));
                }
            }
        }
        precedent = Some(t);
    }
    out
}

/// Secondes de jeu écoulées (avec décimales) à un tick, d'après l'horloge
pub fn ecoule_a(horloge: &[(u32, u32)], tick: u32) -> Option<f64> {
    let i = horloge.partition_point(|h| h.0 <= tick);
    let (a, b) = match (i.checked_sub(1).map(|j| horloge[j]), horloge.get(i).copied()) {
        (Some(a), Some(b)) => (a, b),
        (Some(a), None) => return Some(a.1 as f64),
        (None, Some(b)) => return Some(b.1 as f64),
        (None, None) => return None,
    };
    let part = if b.0 > a.0 { (tick - a.0) as f64 / (b.0 - a.0) as f64 } else { 0.0 };
    Some(a.1 as f64 + part * (b.1 as f64 - a.1 as f64))
}

/// Ticks par seconde autour d'un point de l'horloge (médiane des 13 secondes voisines : les ticks suivent les images
/// du jeu, 150 à 210 par seconde, jamais réguliers)
fn ticks_par_seconde(h: &[(u32, u32)], i: usize) -> Option<f64> {
    let l = &h[i.saturating_sub(6)..(i + 7).min(h.len())];
    let mut v: Vec<f64> = l.windows(2).filter(|w| w[1].1 == w[0].1 + 1).map(|w| (w[1].0 - w[0].0) as f64).collect();
    v.sort_by(f64::total_cmp);
    v.get(v.len() / 2).copied().filter(|x| *x > 0.0)
}

/// Comme `ecoule_a`, mais continue après la dernière seconde du chrono : il s'arrête net sur le kill qui finit la manche
pub fn ecoule_precis(h: &[(u32, u32)], tick: u32) -> Option<f64> {
    match h.last() {
        Some(d) if tick > d.0 => Some(d.1 as f64 + ticks_par_seconde(h, h.len() - 1).map_or(0.0, |v| ((tick - d.0) as f64 / v).min(1.0))),
        _ => ecoule_a(h, tick),
    }
}

/// Une mise à terre plus courte se confond avec le kill
const KO_VISIBLE_S: f64 = 0.4;

/// Vie d'un joueur : PV et états (3 = à terre, 4 = mort) à chaque changement, avec leur tick
#[derive(Default)]
struct Vie {
    depart: Option<u32>,
    pv: Vec<(u32, u32)>,
    etats: Vec<(u32, u32)>,
}

fn vies(f: &Flux) -> HashMap<String, Vie> {
    let b = f.b;
    let (noms, _) = lire_acteurs(f, &HashMap::new());
    // L'objet qui porte les PV et l'état d'un joueur est mis à jour juste avant son bloc dans l'instantané
    let mut objets: HashMap<u32, String> = HashMap::new();
    let mut out: HashMap<String, Vie> = HashMap::new();
    let mut p = trouver(b, PV, 0, f.debut);
    while let Some(i) = p {
        p = trouver(b, PV, i + 8, f.debut);
        let Some(debut) = i.checked_sub(5).filter(|d| b[*d] == 0x23 && b[i - 1] == 0xF0) else { continue };
        if let (Some(obj), Some((_, nom))) = (u32_a(b, debut + 1), noms.iter().find(|(q, _)| *q > debut)) {
            if !objets.values().any(|n| n == nom) {
                objets.insert(obj, nom.clone());
                let n = b.get(i + 8).copied().unwrap_or(0) as usize;
                let depart = b.get(i + 9..i + 9 + n.min(4)).map(|v| v.iter().rev().fold(0u32, |a, &x| (a << 8) | x as u32));
                out.insert(nom.clone(), Vie { depart, ..Default::default() });
            }
        }
    }
    let debut = f.sections.get(1).map_or(f.debut, |s| s.0);
    for (i, obj) in enregistrements(b, debut, b.len()) {
        let Some(nom) = objets.get(&obj) else { continue };
        let vie = out.entry(nom.clone()).or_default();
        for (champ, v) in champs_objet(b, i) {
            match f.tick(i) {
                Some(t) if champ == PV[4..] => vie.pv.push((t, v)),
                Some(t) if champ == ETAT => vie.etats.push((t, v)),
                _ => {}
            }
        }
    }
    out
}

/// PV et mises à terre d'un joueur sur le temps de jeu, jusqu'à sa mort (voir `Trajet::pv`)
fn serie_pv(v: &Vie, h: &[(u32, u32)]) -> Vec<i32> {
    // Les attaquants gardent les PV de la manche d'avant pendant la préparation, puis sont remis à neuf
    // (en passant parfois un instant par 0)
    let neuf = v.pv.iter().take(3).position(|x| x.1 >= 100).filter(|i| v.pv[..*i].iter().all(|x| x.1 == 0) && v.depart.is_none_or(|d| d < v.pv[*i].1));
    let Some(depart) = neuf.map(|i| v.pv[i].1).or(v.depart).filter(|x| (100..=200).contains(x)) else { return vec![] };
    let mort = v.etats.iter().find(|e| e.1 == ETAT_MORT as u32).map_or(u32::MAX, |e| e.0);
    let mut l: Vec<(u32, Option<u32>, u32)> = v.pv.iter().skip(neuf.map_or(0, |i| i + 1)).map(|x| (x.0, Some(x.1), 0)).chain(v.etats.iter().map(|x| (x.0, None, x.1))).filter(|x| x.0 < mort).collect();
    l.sort_by_key(|x| x.0);
    let (mut pv, mut terre, mut out) = (depart, 0, vec![0, depart as i32, 0]);
    for (tick, nouveaux, etat) in l {
        let avant = (pv, terre);
        match nouveaux {
            Some(x) => pv = x.min(200),
            None => terre = (etat == 3) as i32,
        }
        if avant != (pv, terre) {
            if let Some(t) = ecoule_precis(h, tick) {
                out.extend([(t * 100.0) as i32, pv as i32, terre]);
            }
        }
    }
    out
}

/// Ticks de la mise à terre (s'il y en a eu une) et de la mort. Un joueur relevé repart de zéro
fn chute(etats: &[(u32, u32)]) -> Option<(Option<u32>, u32)> {
    let mort = etats.iter().find(|e| e.1 == ETAT_MORT as u32)?.0;
    let mut ko = None;
    for (t, e) in etats.iter().take_while(|e| e.0 < mort) {
        match e {
            3 => ko = ko.or(Some(*t)),
            // L'état change parfois une dernière fois juste avant la mort
            _ if mort - t > 40 => ko = None,
            _ => {}
        }
    }
    Some((ko, mort))
}

/// Date les kills au dixième de seconde (tick du fil des kills) et mesure les secondes que le chrono ne compte pas.
/// Renvoie la mort de chaque joueur d'après son état : connue même sans tueur
pub fn dater(donnees: &[u8], m: &mut crate::replays_r6::Manche) -> HashMap<String, f64> {
    let Some(f) = Flux::ouvrir(donnees) else { return HashMap::new() };
    let h = horloge(&f);
    if h.len() < 3 {
        return HashMap::new();
    }
    let date = |place: usize| f.tick(place).and_then(|t| ecoule_precis(&h, t));
    let vies = vies(&f);
    for k in &mut m.kills {
        // Le tick ne doit pas contredire le chrono lu juste avant le kill
        k.t = date(k.place).filter(|t| (*t - k.ecoule as f64).abs() < 2.0).unwrap_or(k.ecoule as f64 + 0.5);
        // L'état de la victime dit l'instant exact de sa mort, et si elle a d'abord été mise à terre
        let Some((ko, mort)) = vies.get(&k.victime).and_then(|v| chute(&v.etats)) else { continue };
        let Some(mort) = ecoule_precis(&h, mort).filter(|t| (*t - k.t).abs() < 1.5) else { continue };
        k.t = mort;
        if let Some(ko) = ko.and_then(|t| ecoule_precis(&h, t)).filter(|t| mort - t > KO_VISIBLE_S) {
            k.ko = Some(k.chrono + (mort - ko).round() as u32);
            k.ko_t = Some(ko);
        }
    }
    // Un saut du chrono (0:00 → 3:00, puis 1:12 → 0:45 à la pose) : temps réel entre les deux secondes voisines,
    // moins la seconde comptée
    m.pauses = sauts_chrono(f.b)
        .into_iter()
        .skip(1)
        .filter_map(|(e, valeur)| {
            let i = h.iter().position(|x| x.1 > e).filter(|i| *i > 0)?;
            let reel = (h[i].0 - h[i - 1].0) as f64 / ticks_par_seconde(&h, i)?;
            let perdu = (reel - (h[i].1 - h[i - 1].1) as f64).clamp(0.0, 3.0);
            // Passage à l'action : le jeu affiche 0:00 puis 3:00, une seconde pile
            Some((e, if valeur > 45 { perdu.round() } else { perdu }))
        })
        .collect();
    m.affiche = affichage(&h, &sauts_chrono(f.b), m);
    vies.into_iter().filter_map(|(nom, v)| Some((nom, ecoule_precis(&h, chute(&v.etats)?.1)?))).collect()
}

/// Chrono affiché à l'écran pendant la manche : (secondes réelles depuis son début, secondes restantes), pour le
/// retrouver sur la vidéo (voir chrono_video). Rien après la pose du désamorceur : le jeu montre un autre compteur.
fn affichage(h: &[(u32, u32)], sauts: &[(u32, u32)], m: &crate::replays_r6::Manche) -> Vec<(f64, u32)> {
    let mut out = Vec::new();
    for (i, &(e0, valeur)) in sauts.iter().enumerate() {
        let debut = if i == 0 { e0 as f64 } else { crate::replays_r6::reel(m, e0 as f64 + 0.01) - 0.01 };
        if i > 0 && valeur <= 45 {
            out.push((debut, crate::chrono_video::RIEN));
            break;
        }
        out.push((debut, valeur));
        let fin = sauts.get(i + 1).map_or(u32::MAX, |s| s.0);
        out.extend(h.iter().filter(|x| x.1 > e0 && x.1 <= fin && x.1 - e0 <= valeur).map(|x| (debut + (x.1 - e0) as f64, valeur - (x.1 - e0))));
    }
    // Manche finie : le chrono laisse la place à un « ∞ »
    out.push((crate::replays_r6::reel(m, m.ecoule_fin as f64) + 1.5, crate::chrono_video::RIEN));
    out.dedup_by(|b, a| b.0 <= a.0);
    out
}

/// Joueurs d'une partie avant la fin de la première manche (replay en cours d'écriture)
#[derive(Serialize, Clone, Debug, Default)]
pub struct Lobby {
    pub mode: Option<&'static str>,
    pub partie: String,
    pub map: Option<String>,
    pub moi: Option<String>,
    pub joueurs: Vec<JoueurLobby>,
}

#[derive(Serialize, Clone, Debug)]
pub struct JoueurLobby {
    pub pseudo: String,
    pub profil: String,
    pub equipe: u8,
    pub operateur: Option<String>,
    /// 5 toi, 3 ton groupe, 2 coéquipier, 1 adversaire (0 inconnu)
    pub lien: u8,
}

/// Lobby d'après le début d'un replay : joueurs dans l'ordre de l'instantané (5 premiers = une équipe),
/// avec leur lien avec toi, leur profil et leur opérateur
pub fn lobby(donnees: &[u8], m: &crate::replays_r6::Manche, partie: &str) -> Option<Lobby> {
    let fin = donnees.len().min(3_000_000);
    let mut noms: Vec<(usize, String)> = Vec::new();
    let mut p = trouver(donnees, NOM, 0, fin);
    while let Some(i) = p {
        if let (Some(&n), true) = (donnees.get(i + 5), true) {
            if let Some(s) = donnees.get(i + 6..i + 6 + n as usize).filter(|_| n > 0) {
                let nom = String::from_utf8_lossy(s).into_owned();
                if !noms.iter().any(|(_, x)| x == &nom) {
                    noms.push((i, nom));
                }
            }
        }
        p = trouver(donnees, NOM, i + 5, fin);
    }
    if noms.len() < 2 {
        return None;
    }
    let joueurs = noms
        .iter()
        .enumerate()
        .map(|(k, (i, nom))| {
            let suivant = noms.get(k + 1).map_or((i + 8000).min(fin), |x| x.0);
            let lien = trouver(donnees, LIEN, *i, suivant).and_then(|q| donnees.get(q + 6)).copied().unwrap_or(0);
            let j = m.joueurs.iter().find(|j| &j.pseudo == nom);
            JoueurLobby {
                pseudo: nom.clone(),
                profil: j.map(|j| j.profil.clone()).unwrap_or_default(),
                equipe: u8::from(k >= 5),
                operateur: j.and_then(|j| j.operateur.clone()),
                lien,
            }
        })
        .collect();
    Some(Lobby { mode: m.mode(), partie: partie.into(), map: m.map.clone(), moi: m.moi.clone(), joueurs })
}

fn u16_a(b: &[u8], p: usize) -> Option<u16> {
    Some(u16::from_le_bytes(b.get(p..p + 2)?.try_into().ok()?))
}
fn u32_a(b: &[u8], p: usize) -> Option<u32> {
    Some(u32::from_le_bytes(b.get(p..p + 4)?.try_into().ok()?))
}
fn f32_a(b: &[u8], p: usize) -> Option<f32> {
    Some(f32::from_le_bytes(b.get(p..p + 4)?.try_into().ok()?))
}

/// Prochaine occurrence de `motif` dans `b[debut..fin]`
fn trouver(b: &[u8], motif: &[u8], debut: usize, fin: usize) -> Option<usize> {
    let fin = fin.min(b.len());
    if debut >= fin || motif.is_empty() {
        return None;
    }
    // Un replay pèse 80 Mo et il est parcouru une dizaine de fois : memchr compare 16 à 32 octets à la fois
    memchr::memmem::find(&b[debut..fin], motif).map(|i| debut + i)
}

#[derive(Clone, Copy)]
struct Bloc {
    section: usize,
    tick: u32,
    debut: usize,
    fin: usize,
}

struct Flux<'a> {
    b: &'a [u8],
    debut: usize,
    /// (début, fin) de chaque section
    sections: Vec<(usize, usize)>,
    blocs: Vec<Bloc>,
}

/// Sections à partir de `p` : en-tête de 33 octets puis blocs jusqu'au bloc vide
fn sections(b: &[u8], mut p: usize, limite: usize) -> (Vec<(usize, usize)>, Vec<Bloc>) {
    let (mut secs, mut blocs) = (Vec::new(), Vec::new());
    let limite = limite.min(b.len());
    while p + 45 <= limite {
        let (mut q, mut n, mut dernier) = (p + 33, 0, None::<u32>);
        while q + 12 <= limite {
            let (Some(tick), Some(taille), Some(zero)) = (u32_a(b, q), u32_a(b, q + 4), u32_a(b, q + 8)) else { break };
            let taille = taille as usize;
            if zero != 0 || q + 12 + taille > limite || dernier.is_some_and(|d| tick < d) {
                break;
            }
            dernier = Some(tick);
            n += 1;
            if taille == 0 {
                q += 12;
                break;
            }
            blocs.push(Bloc { section: secs.len(), tick, debut: q + 12, fin: q + 12 + taille });
            q += 12 + taille;
        }
        if n == 0 {
            break;
        }
        secs.push((p, q));
        p = q;
    }
    (secs, blocs)
}

/// Les paquets d'un bloc du flux des objets le remplissent-ils exactement ?
fn remplit(b: &[u8], debut: usize, fin: usize) -> bool {
    let Some(n) = u16_a(b, debut) else { return false };
    let mut q = debut + 2;
    for _ in 0..n {
        let Some(t) = u32_a(b, q + 8) else { return false };
        if q + 12 > fin {
            return false;
        }
        q += 12 + t as usize;
    }
    q == fin
}

impl<'a> Flux<'a> {
    fn ouvrir(b: &'a [u8]) -> Option<Self> {
        let mut p = trouver(b, POSITION, 0, b.len());
        while let Some(i) = p {
            if let Some(s) = i.checked_sub(1 + 12 + 2 + 12 + 33) {
                let (secs, blocs) = sections(b, s, s + 4_000_000);
                if !secs.is_empty() && secs[0].0 == s && blocs.iter().filter(|k| k.section == 0).count() >= 3 && blocs.iter().take(3).all(|k| remplit(b, k.debut, k.fin)) {
                    let (sections, blocs) = sections(b, s, b.len());
                    return Some(Flux { b, debut: s, sections, blocs });
                }
            }
            p = trouver(b, POSITION, i + 3, b.len());
        }
        None
    }

    /// Tick du bloc qui contient `pos` (None dans l'instantané)
    fn tick(&self, pos: usize) -> Option<u32> {
        let i = self.blocs.partition_point(|k| k.debut <= pos).checked_sub(1)?;
        let k = self.blocs[i];
        (pos < k.fin).then_some(k.tick)
    }

    fn paquets(&self, k: Bloc) -> Vec<(u32, usize, usize)> {
        let b = self.b;
        let mut out = Vec::new();
        let Some(n) = u16_a(b, k.debut) else { return out };
        let mut q = k.debut + 2;
        for _ in 0..n {
            let (Some(obj), Some(taille)) = (u32_a(b, q), u32_a(b, q + 8)) else { break };
            let taille = taille as usize;
            if q + 12 + taille > k.fin {
                break;
            }
            out.push((obj, q + 12, taille));
            q += 12 + taille;
        }
        out
    }
}

/// Position du corps à un tick : (tick, x, y, z, cap en degrés ou NaN)
#[derive(Clone, Copy)]
struct Point {
    tick: u32,
    x: f32,
    y: f32,
    z: f32,
    cap: f32,
    /// Paquet d'origine : début et taille
    q: usize,
    n: usize,
}

/// Tenue d'un joueur, lue dans le paquet de son corps : regard vertical en degrés (-75 à 75), arme épaulée
/// (visée) et posture : 0 debout, 1 accroupi, 2 couché (la tête touchée est 30 cm plus bas quand la victime est accroupie).
/// Repères trouvés dans les paquets et vérifiés sur de vrais tirs (écart médian de 2° avec la direction de la victime).
#[derive(Clone, Copy, Debug, PartialEq)]
struct Tenue {
    tangage: Option<f32>,
    vise: bool,
    posture: u8,
    /// Penché : -1 à gauche, 1 à droite (champ à 124 octets avant l'ancre : 0, -90 ou 90 degrés)
    penche: i8,
}

const ANCRE_TENUE: &[u8] = &[0x8F, 0xC2, 0xF5, 0x3D];
const CLE_TENUE: &[u8] = &[0x24, 0xEA, 0xC4, 0xDB];
const CLE_POSTURE: &[u8] = &[0x18, 0x1F, 0xA0, 0x1D];

fn tenue(paquet: &[u8]) -> Option<Tenue> {
    // Deux constantes fixes, 0,12 puis 0,15 douze octets plus loin, encadrent le drapeau « en visée »
    let mut p = trouver(paquet, ANCRE_TENUE, 100, paquet.len());
    let i = loop {
        let i = p?;
        if f32_a(paquet, i + 12).is_some_and(|k| (k - 0.15).abs() < 1e-4) {
            break i;
        }
        p = trouver(paquet, ANCRE_TENUE, i + 1, paquet.len());
    };
    let vise = f32_a(paquet, i + 8)? > 0.5;
    // Le champ de l'angle recule de 8 octets quand un champ facultatif manque avant lui
    let tangage = [(60, 16), (56, 8)].into_iter().find_map(|(ecart, place)| {
        let k = i.checked_sub(ecart)?;
        (paquet.get(k..k + 4)? == CLE_TENUE).then(|| f32_a(paquet, k + place))?
    });
    let posture = match i.checked_sub(276).and_then(|k| paquet.get(k..k + 4)) {
        Some(k) if k == CLE_POSTURE => u32_a(paquet, i - 244).filter(|x| *x <= 2).unwrap_or(0) as u8,
        _ => 0,
    };
    // Vérifié sur 369 coups au but : le tir part 15 cm à droite à 90, 24 cm à gauche à -90
    let penche = match i.checked_sub(124).and_then(|k| f32_a(paquet, k)) {
        Some(90.0) => 1,
        Some(-90.0) => -1,
        _ => 0,
    };
    Some(Tenue { tangage: tangage.filter(|a| a.abs() <= 80.0), vise, posture, penche })
}

struct Trace {
    points: Vec<Point>,
    /// Ticks où le jeu a supprimé l'objet (un même numéro peut resservir ensuite)
    fins: Vec<u32>,
    plus_gros: usize,
}

const SUPPRIME: &[u8] = &[0x63, 0x73, 0x85, 0xFE];

fn traces(f: &Flux) -> HashMap<u32, Trace> {
    let b = f.b;
    let mut out: HashMap<u32, Trace> = HashMap::new();
    for k in f.blocs.iter().filter(|k| k.section == 0) {
        for (obj, q, n) in f.paquets(*k) {
            if n == 4 && b.get(q..q + 4) == Some(SUPPRIME) {
                if let Some(t) = out.get_mut(&obj) {
                    t.fins.push(k.tick);
                }
                continue;
            }
            if n < 18 || b.get(q + 1..q + 4) != Some(POSITION) || b[q + 4] & 0x80 == 0 {
                continue;
            }
            let (Some(x), Some(y), Some(z)) = (f32_a(b, q + 6), f32_a(b, q + 10), f32_a(b, q + 14)) else { continue };
            if !(x.is_finite() && y.is_finite() && z.is_finite()) || x.abs().max(y.abs()).max(z.abs()) > 5000.0 || (x == 0.0 && y == 0.0) {
                continue;
            }
            let mut cap = f32::NAN;
            if n >= 38 {
                if let (Some(a), Some(c), Some(qz), Some(qw)) = (f32_a(b, q + 22), f32_a(b, q + 26), f32_a(b, q + 30), f32_a(b, q + 34)) {
                    if (qz.hypot(qw) - 1.0).abs() < 0.02 && a.abs() < 0.05 && c.abs() < 0.05 {
                        cap = (2.0 * qz.atan2(qw)).to_degrees();
                    }
                }
            }
            let t = out.entry(obj).or_insert(Trace { points: Vec::new(), fins: Vec::new(), plus_gros: 0 });
            t.points.push(Point { tick: k.tick, x, y, z, cap, q, n });
            t.plus_gros = t.plus_gros.max(n);
        }
    }
    out
}

struct Acteur {
    pseudo: String,
    equipe: u8,
    pid: Option<u64>,
    corps: Option<u32>,
    pv_obj: Option<u32>,
    pv_depart: Option<u32>,
    lien: u8,
}

/// Dernière position connue avant `t`, avec le dernier cap valide (40 points en arrière au plus)
fn etat(points: &[Point], t: u32) -> Option<Point> {
    let i = points.partition_point(|p| p.tick <= t).checked_sub(1)?;
    let mut e = points[i];
    let mut k = i;
    while e.cap.is_nan() && k > 0 && i - k < 40 {
        k -= 1;
        e.cap = points[k].cap;
    }
    Some(e)
}

/// Joueurs dans l'ordre de l'instantané, avec la position de leur nom et l'objet de leur corps
fn lire_acteurs(f: &Flux, tr: &HashMap<u32, Trace>) -> (Vec<(usize, String)>, Vec<Acteur>) {
    let b = f.b;
    let s0 = f.sections.first().copied().unwrap_or_default();
    // Joueurs dans l'ordre de l'instantané (bloc « nom ») : identifiant 64 bits
    let mut noms: Vec<(usize, String)> = Vec::new();
    let mut p = trouver(b, NOM, 0, f.debut);
    while let Some(i) = p {
        if let Some(&n) = b.get(i + 5) {
            if let Some(s) = b.get(i + 6..i + 6 + n as usize) {
                if n > 0 {
                    noms.push((i, String::from_utf8_lossy(s).into_owned()));
                }
            }
        }
        p = trouver(b, NOM, i + 5, f.debut);
    }
    let mut acteurs: Vec<Acteur> = Vec::new();
    for (k, (i, nom)) in noms.iter().enumerate() {
        if acteurs.iter().any(|a| &a.pseudo == nom) {
            continue;
        }
        let fin = noms.get(k + 1).map(|x| x.0).unwrap_or((i + 8000).min(f.debut));
        let pid = trouver(b, ID_JOUEUR, *i, fin).and_then(|q| Some(u64::from_le_bytes(b.get(q + 5..q + 13)?.try_into().ok()?)));
        // Équipes : les 5 premiers blocs puis les 5 suivants (vérifié sur 53 manches)
        let equipe = u8::from(acteurs.len() >= 5);
        let lien = trouver(b, LIEN, *i, fin).and_then(|q| b.get(q + 6)).copied().unwrap_or(0);
        acteurs.push(Acteur { pseudo: nom.clone(), equipe, pid, corps: None, pv_obj: None, pv_depart: None, lien });
    }

    // Sans trajets, aucun corps ne peut être reconnu : inutile de parcourir tout le replay
    if tr.is_empty() {
        return (noms, acteurs);
    }
    // Corps : l'objet mobile dont un paquet porte l'identifiant du joueur et dépasse 800 octets
    let blocs0: Vec<Bloc> = f.blocs.iter().copied().filter(|k| k.section == 0).collect();
    for a in acteurs.iter_mut() {
        let Some(pid) = a.pid else { continue };
        let cle = pid.to_le_bytes();
        let mut p = trouver(b, &cle, s0.0, s0.1);
        while let Some(i) = p {
            if let Some(n) = blocs0.partition_point(|k| k.debut <= i).checked_sub(1) {
                if i < blocs0[n].fin {
                    if let Some((obj, _, _)) = f.paquets(blocs0[n]).into_iter().find(|(_, q, t)| *q <= i && i < q + t) {
                        if tr.get(&obj).is_some_and(|t| t.plus_gros >= 800) {
                            a.corps = Some(obj);
                            break;
                        }
                    }
                }
            }
            p = trouver(b, &cle, i + 1, s0.1);
        }
    }
    (noms, acteurs)
}

/// Bilan des dégâts d'une manche, d'après le flux décompressé du replay et la manche déjà lue
/// `historique` : coups non finaux des manches précédentes par « pseudo|opérateur » (complété ici), pour trouver
/// le dégât de base de chaque tireur
pub fn bilan(donnees: &[u8], m: &crate::replays_r6::Manche, historique: &mut HashMap<String, Vec<u32>>) -> Option<Bilan> {
    let f = Flux::ouvrir(donnees)?;
    let b = f.b;
    let tr = traces(&f);
    let (noms, mut acteurs) = lire_acteurs(&f, &tr);
    if acteurs.len() < 2 {
        return None;
    }

    // PV : l'objet mis à jour juste avant le bloc du joueur dans l'instantané, puis ses changements datés
    let mut maj: Vec<(u32, u32, u32)> = Vec::new(); // (tick, objet, valeur)
    let mut p = trouver(b, PV, 0, b.len());
    while let Some(i) = p {
        p = trouver(b, PV, i + 8, b.len());
        let (Some(debut), Some(&n)) = (i.checked_sub(5), b.get(i + 8)) else { continue };
        if b[debut] != 0x23 || b[i - 1] != 0xF0 || !matches!(n, 1 | 2 | 4) {
            continue;
        }
        let obj = u32_a(b, debut + 1).unwrap_or(0);
        let Some(v) = b.get(i + 9..i + 9 + n as usize) else { continue };
        let v = v.iter().rev().fold(0u32, |acc, &x| (acc << 8) | x as u32);
        match f.tick(debut) {
            Some(t) => maj.push((t, obj, v)),
            None => {
                if let Some((_, nom)) = noms.iter().find(|(q, _)| *q > debut) {
                    if let Some(a) = acteurs.iter_mut().find(|a| &a.pseudo == nom && a.pv_obj.is_none()) {
                        a.pv_obj = Some(obj);
                        a.pv_depart = Some(v);
                    }
                }
            }
        }
    }
    let pv_objets: Vec<u32> = acteurs.iter().filter_map(|a| a.pv_obj).collect();
    let debut_evenements = f.sections.get(1).map_or(f.debut, |s| s.0);
    // Compteurs de la partie (score, kills, assists) : l'objet qui les porte précède le bloc du joueur dans l'instantané
    let mut compteurs: HashMap<u32, (String, Compteurs)> = HashMap::new();
    for (i, obj) in enregistrements(b, 0, f.debut) {
        let champs = champs_objet(b, i);
        if !champs.iter().any(|(c, _)| *c == KILLS || *c == ASSISTS) || compteurs.contains_key(&obj) {
            continue;
        }
        let Some((_, nom)) = noms.iter().find(|(q, _)| *q > i) else { continue };
        if compteurs.values().any(|(n, _)| n == nom) {
            continue;
        }
        compteurs.insert(obj, (nom.clone(), Compteurs::default()));
    }
    for (i, obj) in enregistrements(b, 0, f.debut).chain(enregistrements(b, debut_evenements, b.len())) {
        let est_pv = pv_objets.contains(&obj);
        if !est_pv && !compteurs.contains_key(&obj) {
            continue;
        }
        for (champ, v) in champs_objet(b, i) {
            if let Some((_, c)) = compteurs.get_mut(&obj) {
                match champ {
                    SCORE => c.score = v,
                    KILLS => c.kills = v,
                    ASSISTS => c.assists = v,
                    _ => {}
                }
            }
            // Mort sans passage des PV à 0 (tué d'une balle, souvent à la tête) : seul l'état du joueur passe à 4.
            // Les PV restants deviennent alors le coup final.
            if est_pv && champ == ETAT && v == ETAT_MORT as u32 && i >= debut_evenements {
                if let Some(t) = f.tick(i) {
                    maj.push((t, obj, MORT));
                }
            }
        }
    }
    // Dans un même tick, les PV avant l'état
    maj.sort_by_key(|x| (x.0, x.2 == MORT));

    // Killfeed daté : premier kill de chaque victime
    let mut feed: Vec<(u32, String, String)> = Vec::new();
    let mut p = trouver(b, KILLFEED, f.debut, b.len());
    while let Some(i) = p {
        p = trouver(b, KILLFEED, i + 5, b.len());
        let j = i + 5 + 38;
        if b.get(j) != Some(&0) {
            continue;
        }
        let lire = |q: usize| -> Option<(String, usize)> {
            let n = *b.get(q)? as usize;
            Some((String::from_utf8_lossy(b.get(q + 1..q + 1 + n)?).into_owned(), q + 1 + n))
        };
        let Some((tueur, k)) = lire(j + 6) else { continue };
        let Some((victime, _)) = lire(k + 15) else { continue };
        let Some(t) = f.tick(i) else { continue };
        if !victime.is_empty() && !feed.iter().any(|x| x.2 == victime) {
            feed.push((t, tueur, victime));
        }
    }

    let horloge = horloge(&f);
    let corps: HashMap<String, u32> = acteurs.iter().filter_map(|a| Some((a.pseudo.clone(), a.corps?))).collect();
    let gadgets = gadgets(&f, &tr, m, &corps);
    let effets = effets(&f, &tr, &horloge, &gadgets);
    let souffles: Vec<(f64, &GadgetVu)> = gadgets.iter().filter_map(|g| Some((ecoule_precis(&horloge, g.arret.filter(|a| a.1)?.0)?, g))).collect();

    // Attribution de chaque perte de PV
    let vide: Vec<Point> = Vec::new();
    let points = |a: &Acteur| a.corps.and_then(|o| tr.get(&o)).map(|t| &t.points).unwrap_or(&vide);
    let mut prec: HashMap<u32, u32> = HashMap::new();
    let mut mort_t: HashMap<String, u32> = HashMap::new();
    let mut coups: Vec<(u32, Coup)> = Vec::new();
    let mut rendus = [0u32; 2];
    for (t, obj, v) in maj {
        let v = if v == MORT { 0 } else { v };
        let Some(vi) = acteurs.iter().position(|a| a.pv_obj == Some(obj)) else { continue };
        let victime = &acteurs[vi];
        let Some(avant) = prec.insert(obj, v).or(victime.pv_depart) else { continue };
        if v >= avant {
            // PV regagnés en jeu (0 → plein : remise à neuf entre deux phases, pas un soin)
            if avant > 0 && t >= f.tick(debut_evenements).unwrap_or(0) {
                rendus[victime.equipe as usize & 1] += v - avant;
            }
            continue;
        }
        let kill = feed.iter().find(|x| x.2 == victime.pseudo && x.0 + 5 >= t && x.0 < t + 400);
        let tueur_feed = kill.map(|x| x.1.clone());
        // Dans un nuage de gaz ou des flammes, une perte de la bonne valeur vient de là ; juste après une explosion, tout près, d'elle
        let effet = etat(points(victime), t).zip(ecoule_precis(&horloge, t)).and_then(|(c, s)| {
            let gaz = effets.iter().find(|e| e.blesse(avant - v, &c, s)).map(|e| (&e.joueur, e.nom));
            gaz.or_else(|| souffles.iter().find(|(boum, g)| (0.0..=0.2).contains(&(s - boum)) && distance(&c, g.fin) < souffle(g.nom)).map(|(_, g)| (&g.joueur, g.nom)))
        });
        // Ennemis vivants (ou morts depuis moins de 20 ticks) qui visaient la victime : (score, écart latéral, pseudo)
        let mut cands: Vec<(f32, f32, &str)> = Vec::new();
        if let Some(cible) = etat(points(victime), t) {
            for a in acteurs.iter().filter(|a| a.equipe != victime.equipe) {
                if mort_t.get(&a.pseudo).is_some_and(|&m| t > m + 20) {
                    continue;
                }
                let Some(e) = etat(points(a), t) else { continue };
                if e.cap.is_nan() {
                    continue;
                }
                let d = ((cible.x - e.x).powi(2) + (cible.y - e.y).powi(2) + (cible.z - e.z).powi(2)).sqrt();
                let angle = (cible.y - e.y).atan2(cible.x - e.x).to_degrees();
                let ecart = ((e.cap + 90.0 - angle + 180.0).rem_euclid(360.0) - 180.0).abs();
                let lateral = d * ecart.min(90.0).to_radians().sin();
                let age = t.saturating_sub(e.tick).saturating_sub(8) as f32;
                cands.push((lateral + PENALITE * age, lateral, a.pseudo.as_str()));
            }
        }
        cands.sort_by(|x, y| x.0.total_cmp(&y.0));
        let nette = cands.first().is_some_and(|c| c.0 <= SEUIL) && (cands.len() < 2 || cands[1].0 - cands[0].0 > 0.4);
        let alignes: Vec<_> = cands.iter().filter(|c| c.1 <= 1.0).collect();
        let (tireur, certitude) = if v == 0 && tueur_feed.is_some() {
            (tueur_feed.clone(), "feed")
        } else if let Some((auteur, _)) = effet {
            // Sur un coéquipier ou sur soi : personne
            (auteur.clone().filter(|j| acteurs.iter().any(|a| &a.pseudo == j && a.equipe != victime.equipe)), "effet")
        } else if nette {
            (Some(cands[0].2.to_string()), "visée")
        } else if let Some(k) = tueur_feed.as_ref().filter(|k| cands.iter().any(|c| c.2 == k.as_str() && c.0 <= 3.0 * SEUIL)) {
            (Some(k.clone()), "visée")
        } else if cands.first().is_some_and(|c| c.0 <= SEUIL) {
            (Some(cands[0].2.to_string()), "visée")
        } else if alignes.len() == 1 {
            (Some(alignes[0].2.to_string()), "visée")
        } else if let Some((_, c)) = coups.iter().rev().find(|(tc, c)| c.victime == victime.pseudo && c.tireur.is_some() && t - tc <= 60) {
            (c.tireur.clone(), "suite")
        } else if let Some(k) = kill.filter(|k| k.0 <= t + 90) {
            // Achevée dans les 3 s par le même joueur
            (Some(k.1.clone()), "suite")
        } else {
            (None, "inconnu")
        };
        let par = effet.filter(|e| e.0.is_some() && *e.0 == tireur).map(|e| e.1);
        let victime_nom = victime.pseudo.clone();
        if v == 0 {
            mort_t.insert(victime_nom.clone(), t);
        }
        coups.push((t, Coup { tireur, victime: victime_nom, degats: avant - v, certitude, par, final_: v == 0, tete: 0, corps: 0, membres: 0, balles: [0; 3], tick: t }));
    }

    let mut coups: Vec<Coup> = coups.into_iter().map(|(_, c)| c).collect();

    // Zones touchées : la tête vient du killfeed (coup final), le corps et les membres du rapport au dégât de base
    let cle = |pseudo: &str| format!("{pseudo}|{}", m.joueurs.iter().find(|j| j.pseudo == pseudo).map_or(0, |j| j.operateur_id));
    for c in coups.iter().filter(|c| !c.final_ && c.degats > 3 && c.certitude != "effet") {
        if let Some(t) = &c.tireur {
            let h = historique.entry(cle(t)).or_default();
            h.push(c.degats);
            if h.len() > 80 {
                h.remove(0);
            }
        }
    }
    for c in coups.iter_mut() {
        if c.certitude == "effet" {
            c.corps = c.degats;
            continue;
        }
        let base = c.tireur.as_deref().and_then(|t| historique.get(&cle(t))).and_then(|h| degat_de_base(h));
        let tete = m.kills.iter().any(|k| k.victime == c.victime && k.headshot && Some(&k.tueur) == c.tireur.as_ref());
        let ([t, co, me], n) = zones(c.degats, base, c.final_, tete);
        (c.tete, c.corps, c.membres, c.balles) = (t, co, me, n);
    }
    // Assists : avoir touché une victime achevée par un coéquipier (une fois par victime)
    let equipe_de = |n: &str| acteurs.iter().find(|a| a.pseudo == n).map(|a| a.equipe);
    let mut assists: HashMap<&str, u32> = HashMap::new();
    for k in &m.kills {
        let mut vus: Vec<&str> = Vec::new();
        for c in coups.iter().filter(|c| c.victime == k.victime) {
            let Some(t) = c.tireur.as_deref() else { continue };
            if t != k.tueur && equipe_de(t).is_some() && equipe_de(t) == equipe_de(&k.tueur) && !vus.contains(&t) {
                vus.push(t);
                *assists.entry(t).or_default() += 1;
            }
        }
    }
    // Les soins vont à Doc, sauf si une Thunderbird soigne aussi la même équipe : on ne saurait plus qui a soigné
    let operateur_de = |n: &str| m.joueurs.iter().find(|j| j.pseudo == n).and_then(|j| j.operateur.as_deref());
    let soigneurs = |e: u8| acteurs.iter().filter(|a| a.equipe == e && matches!(operateur_de(&a.pseudo), Some("Doc" | "Thunderbird"))).count();
    let joueurs = acteurs
        .iter()
        .map(|a| JoueurDegats {
            soins: if operateur_de(&a.pseudo) == Some("Doc") && soigneurs(a.equipe) == 1 { rendus[a.equipe as usize & 1] } else { 0 },
            arme: None,
            arrivee: None,
            pseudo: a.pseudo.clone(),
            profil: m.joueurs.iter().find(|j| j.pseudo == a.pseudo).map(|j| j.profil.clone()).unwrap_or_default(),
            lien: a.lien,
            kills_tete: m.kills.iter().filter(|k| k.tueur == a.pseudo && k.headshot).count() as u32,
            assists: assists.get(a.pseudo.as_str()).copied().unwrap_or(0),
            partie: compteurs.values().find(|(n, _)| n == &a.pseudo).map(|(_, c)| *c),
            equipe: a.equipe,
            operateur: m.joueurs.iter().find(|j| j.pseudo == a.pseudo).and_then(|j| j.operateur.clone()),
            inflige: coups.iter().filter(|c| c.tireur.as_deref() == Some(a.pseudo.as_str())).map(|c| c.degats).sum(),
            recu: coups.iter().filter(|c| c.victime == a.pseudo).map(|c| c.degats).sum(),
            kills: m.kills.iter().filter(|k| k.tueur == a.pseudo).count() as u32,
            mort: m.kills.iter().any(|k| k.victime == a.pseudo) || mort_t.contains_key(&a.pseudo),
        })
        .collect();
    let (nous, eux, gagnee, attaque) = resultat(m);
    let feed = feed.iter().map(|(t, _, v)| (*t, v.clone())).collect();
    Some(Bilan { sans_degats: false, provisoire: false, ma_mort: None, mode: m.mode(), partie: String::new(), map: m.map.clone(), manche: m.manche, moi: m.moi.clone(), nous, eux, gagnee, attaque, joueurs, coups, feed, horloge, gadgets, rendus })
}

/// Mètres → décimètres
fn dm(v: f32) -> i32 {
    (v * 10.0).round() as i32
}

/// Trajet d'un joueur pour la vue du dessus : 5 nombres par point (dixièmes de seconde de jeu écoulés, x, y, z en
/// décimètres, regard en degrés, -1 si inconnu)
#[derive(Serialize, Clone, Debug, Default)]
pub struct Trajet {
    pub pseudo: String,
    pub operateur: Option<String>,
    pub equipe: u8,
    pub p: Vec<i32>,
    /// Regard, plus fin que `p` : 4 nombres par point (centièmes de seconde, cap et angle vertical en dixièmes de degré,
    /// tenue : 0 debout, 1 accroupi, 2 couché, + 4 arme épaulée, + 8 penché à gauche, + 16 à droite)
    pub r: Vec<i32>,
    /// Vie : 3 nombres par changement (centièmes de seconde, PV, 1 = à terre), le premier point donne les PV de départ
    pub pv: Vec<i32>,
    /// Tous ses tirs, qu'ils touchent ou non : 2 nombres par tir (centièmes de seconde, arme : 0 principale, 1 secondaire)
    pub f: Vec<i32>,
    /// Ses armes, principale puis secondaire (voir armes_r6)
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub armes: Vec<Option<&'static str>>,
    /// Ce qu'il a en main : 2 nombres par changement (centièmes de seconde, 0 rien, 2 principale, 3 secondaire, 1 et 4 gadgets)
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub a: Vec<i32>,
    /// Ses balles : 5 nombres par changement (centièmes de seconde, arme, chargeur, réserve, 1 = il recharge)
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub b: Vec<i32>,
}

#[derive(Serialize, Clone, Debug)]
pub struct GadgetPlace {
    pub t: f64,
    pub nom: &'static str,
    pub operateur: String,
    pub joueur: Option<String>,
    pub fin: [i32; 3],
    /// Vol d'un objet lancé, par 4 : centième de seconde, x, y, z en centimètres
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub vol: Vec<i32>,
    /// Seconde où il explose ou s'ouvre
    #[serde(skip_serializing_if = "Option::is_none")]
    pub boum: Option<f64>,
    /// Seconde où il est détruit ou ramassé, sans exploser
    #[serde(skip_serializing_if = "Option::is_none")]
    pub fini: Option<f64>,
}

/// Effet qui reste en place : nuage de gaz, flammes ou essaim, à l'heure et sous la forme écrites par le jeu
#[derive(Serialize, Clone, Debug)]
pub struct EffetPlace {
    pub nom: &'static str,
    pub t: f64,
    pub fin: f64,
    pub joueur: Option<String>,
    /// Centre (décimètres)
    pub ici: [i32; 3],
    /// Volume rempli, arrêté par les murs du jeu : x, y, z par point, en décimètres depuis le centre
    pub points: Vec<i32>,
}

impl EffetPlace {
    /// Une perte de `degats` PV, subie en `p` à la seconde `s`, vient-elle de cet effet ? Le gaz enlève 15 ou 5 PV, le feu 14
    fn blesse(&self, degats: u32, p: &Point, s: f64) -> bool {
        let (valeurs, rayon): (&[u32], f32) = match self.nom {
            "Grenade à gaz" => (&[15, 5], 3.6),
            "Shumikha" => (&[14], 2.6),
            "Carreau asphyxiant" => (&[14], 3.2),
            _ => return false,
        };
        let c = self.ici.map(|x| x as f32 / 10.0);
        valeurs.contains(&degats) && (self.t..=self.fin + 1.0).contains(&s) && (p.x - c[0]).hypot(p.y - c[1]) < rayon && (p.z - c[2]).abs() < 2.0
    }
}

#[derive(Serialize, Clone, Debug)]
pub struct MortPlace {
    /// Arme du tueur ; absente pour un gadget
    #[serde(skip_serializing_if = "Option::is_none")]
    pub arme: Option<&'static str>,
    /// La victime rechargeait
    #[serde(skip_serializing_if = "std::ops::Not::not")]
    pub recharge: bool,
    /// Gadget qui a tué (C4, piège, gaz…)
    #[serde(skip_serializing_if = "Option::is_none")]
    pub par: Option<&'static str>,
    pub t: f64,
    pub tueur: String,
    pub victime: String,
    pub headshot: bool,
}

/// Une perte de PV, placée sur le temps de jeu
#[derive(Serialize, Clone, Debug)]
pub struct CoupPlace {
    /// Gadget qui a fait ces dégâts : ce n'est pas une balle
    #[serde(skip_serializing_if = "Option::is_none")]
    pub par: Option<&'static str>,
    pub t: f64,
    pub tireur: String,
    pub victime: String,
    pub degats: u32,
    pub tete: bool,
}

/// La manche vue du dessus : trajets des joueurs, gadgets et morts, sur le temps de jeu écoulé (préparation comprise)
#[derive(Serialize, Clone, Debug)]
pub struct Vue {
    pub v: u8,
    pub map: Option<String>,
    pub manche: u32,
    pub moi: Option<String>,
    pub duree: u32,
    pub gagnee: Option<bool>,
    /// Sauts du chrono (début, action, désamorceur posé) : (secondes écoulées, valeur du chrono)
    pub chrono: Vec<(u32, u32)>,
    pub joueurs: Vec<Trajet>,
    pub gadgets: Vec<GadgetPlace>,
    pub effets: Vec<EffetPlace>,
    pub morts: Vec<MortPlace>,
    pub coups: Vec<CoupPlace>,
}

/// À augmenter quand la vue change : les manches gardées dans une version d'avant sont relues si le replay est encore là
pub const VERSION_VUE: u8 = 13;

/// Objets créés par le jeu quand un gadget fait effet : modèle, gadget, durée habituelle (mesurée sur 225 manches) et rayon où chercher son volume
const EFFETS: [(u64, &str, f64, f32); 4] =
    [(0x54160a8450, "Grenade à gaz", 12.5, 4.0), (0x543d84699e, "Shumikha", 9.6, 3.0), (0x543d8472e8, "Carreau asphyxiant", 12.8, 3.5), (0x59a6bee65b, "Ruche Kawan", 25.8, 5.0)];

fn effets(f: &Flux, tr: &HashMap<u32, Trace>, h: &[(u32, u32)], gadgets: &[GadgetVu]) -> Vec<EffetPlace> {
    let Some(&(debut, fin)) = f.sections.first() else { return vec![] };
    let mut out = Vec::new();
    for c in creations(f.b, debut, fin) {
        let Some(&(_, nom, duree, rayon)) = EFFETS.iter().find(|e| e.0 == c.modele) else { continue };
        let Some(p) = tr.get(&c.objet).and_then(|t| t.points.iter().find(|p| p.x.abs() + p.y.abs() + p.z.abs() > 0.05)) else { continue };
        let Some(t) = ecoule_precis(h, p.tick) else { continue };
        // Supprimé par le jeu ; la manche s'est arrêtée avant : durée habituelle
        let vie = tr[&c.objet].fins.iter().find(|x| **x > p.tick).and_then(|x| ecoule_precis(h, *x)).map(|x| x - t).filter(|v| (2.0..duree + 2.0).contains(v)).unwrap_or(duree);
        let mut points: Vec<[i32; 3]> = Vec::new();
        for k in f.blocs.iter().filter(|k| k.section == 1 && k.tick >= p.tick) {
            if ecoule_precis(h, k.tick).is_none_or(|x| x - t > 2.0) {
                break;
            }
            // Volume : des points `x y z 1,0` à la suite
            let (mut i, bout) = (k.debut, k.fin.min(f.b.len()));
            while i + 32 <= bout {
                if f.b[i + 12..i + 16] != UN || f.b[i + 28..i + 32] != UN {
                    i += 1;
                    continue;
                }
                let v = [f32_a(f.b, i), f32_a(f.b, i + 4), f32_a(f.b, i + 8)].map(|x| x.unwrap_or(f32::NAN));
                let d = [v[0] - p.x, v[1] - p.y, v[2] - p.z];
                if d[0].hypot(d[1]) < rayon && d[2].abs() < 2.5 {
                    let q = d.map(dm);
                    if !points.contains(&q) && points.len() < 200 {
                        points.push(q);
                    }
                }
                i += 16;
            }
        }
        // Celui qui l'a lancé : le dernier gadget de ce nom arrivé tout près
        let joueur = gadgets
            .iter()
            .filter(|g| g.nom == nom && g.tick <= p.tick && (g.fin[0] as f32 / 10.0 - p.x).hypot(g.fin[1] as f32 / 10.0 - p.y) < 2.0)
            .max_by_key(|g| g.tick)
            .and_then(|g| g.joueur.clone());
        let centieme = |x: f64| (x * 100.0).round() / 100.0;
        out.push(EffetPlace { nom, t: centieme(t), fin: centieme(t + vie), joueur, ici: [dm(p.x), dm(p.y), dm(p.z)], points: points.into_iter().flatten().collect() });
    }
    out
}
const UN: [u8; 4] = [0, 0, 0x80, 0x3F];

/// Munitions totales d'une arme (chargeur et réserve) : une de moins par tir
const MUNITIONS: [u8; 4] = [0x40, 0x0A, 0xC8, 0x29];

/// Balles restantes dans le chargeur, et rechargement en cours (0 ou 1)
const CHARGEUR: [u8; 4] = [0x77, 0xCA, 0x96, 0xDE];
const RECHARGE: [u8; 4] = [0xDD, 0x26, 0x3E, 0x65];
/// Inventaire d'un joueur : arme en main (2 principale, 3 secondaire, 0 mains prises) et emplacement choisi (1 et 4 : gadgets)
const EN_MAIN: [u8; 4] = [0x66, 0xAC, 0x77, 0x24];
const CHOISI: [u8; 4] = [0x6F, 0xD5, 0x28, 0xEB];

/// État d'une arme à un tick : balles en tout, dans le chargeur, rechargement
type Balles = (u32, u32, u32, bool);

/// Armes d'un joueur, principale puis secondaire : ticks des tirs de chacune
#[derive(Default)]
struct Armes {
    tirs: Vec<Vec<u32>>,
    /// Place de chaque arme dans le fichier, et ses balles au fil du temps
    places: Vec<usize>,
    balles: Vec<Vec<Balles>>,
    /// Ce que le joueur a en main au fil du temps, quand son inventaire est reconnu
    mains: Vec<(u32, u8)>,
}

impl Armes {
    /// Principale et secondaire d'un opérateur, rangées à 288, 305 ou 320 octets l'une de l'autre
    fn paire(&self) -> bool {
        self.places.len() == 2 && matches!(self.places[1] - self.places[0], 286..=330 | 572..=660)
    }

    /// Tirs faits avec l'arme que cet inventaire dit en main, et tirs en tout
    fn accord(&self, inv: &Inventaire) -> (usize, usize) {
        let tirs = || self.tirs.iter().enumerate().flat_map(|(k, l)| l.iter().map(move |t| (k as u8 + 2, *t)));
        (tirs().filter(|(k, t)| valeur_a(&inv.main, *t) == Some(*k)).count(), tirs().count())
    }
}

#[derive(Default)]
struct Inventaire {
    place: usize,
    main: Vec<(u32, u8)>,
    choisi: Vec<(u32, u8)>,
}

fn valeur_a(l: &[(u32, u8)], t: u32) -> Option<u8> {
    l.partition_point(|x| x.0 <= t).checked_sub(1).map(|i| l[i].1)
}

impl Inventaire {
    /// L'arme en main ; mains prises : le gadget choisi, sinon rien
    fn mains(&self) -> Vec<(u32, u8)> {
        let mut ticks: Vec<u32> = self.main.iter().chain(&self.choisi).map(|x| x.0).collect();
        ticks.sort_unstable();
        ticks.dedup();
        let mut out: Vec<(u32, u8)> = Vec::new();
        for t in ticks {
            let v = match (valeur_a(&self.main, t).unwrap_or(0), valeur_a(&self.choisi, t).unwrap_or(0)) {
                (m @ (2 | 3), _) => m,
                (_, c @ (1 | 4)) => c,
                _ => 0,
            };
            if out.last().is_none_or(|x| x.1 != v) {
                out.push((t, v));
            }
        }
        out
    }
}

/// Relie chaque inventaire à ses armes. Écrit en même temps qu'elles, il les suit de 440 à 1 200 octets. Créé pendant la
/// préparation (attaque), il les précède : elles arrivent plus tard, dans le même ordre que les inventaires, et le
/// meilleur accord avec les tirs les relie.
fn relier(groupes: &mut [Armes], inventaires: &[Inventaire], places: &[usize]) {
    let mut libres: Vec<&Inventaire> = Vec::new();
    for inv in inventaires {
        let seul = !places.iter().any(|p| *p < inv.place && inv.place - p < 400);
        let voisin = groupes.iter().rposition(|g| g.paire() && inv.place > g.places[1]).filter(|&k| {
            let (loin, (ok, n)) = (inv.place - groupes[k].places[1], groupes[k].accord(inv));
            seul && groupes[k].mains.is_empty() && ok * 10 >= n * 9 && (440..if n > 0 { 1200 } else { 800 }).contains(&loin)
        });
        match voisin {
            Some(k) => groupes[k].mains = inv.mains(),
            None => libres.push(inv),
        }
    }
    let tard: Vec<usize> = (0..groupes.len()).filter(|&k| groupes[k].paire() && groupes[k].mains.is_empty()).collect();
    // notes[i][j] : meilleure note avec les i premiers inventaires et les j premiers groupes
    let accord = |i: usize, j: usize| {
        let g = &groupes[tard[j]];
        let (ok, n) = g.accord(libres[i]);
        if g.places[0] < libres[i].place { -1 } else { ok as i32 - 5 * (n - ok) as i32 }
    };
    let mut notes = vec![vec![0i32; tard.len() + 1]; libres.len() + 1];
    for i in 1..=libres.len() {
        for j in 1..=tard.len() {
            notes[i][j] = notes[i - 1][j].max(notes[i][j - 1]).max(notes[i - 1][j - 1] + accord(i - 1, j - 1));
        }
    }
    let (mut i, mut j, mut paires) = (libres.len(), tard.len(), Vec::new());
    while i > 0 && j > 0 {
        if notes[i][j] == notes[i - 1][j] {
            i -= 1;
        } else if notes[i][j] == notes[i][j - 1] {
            j -= 1;
        } else {
            (i, j) = (i - 1, j - 1);
            paires.push((tard[j], i));
        }
    }
    for (k, i) in paires {
        groupes[k].mains = libres[i].mains();
    }
}

/// Une arme lue dans le fichier : place de sa première mention, ticks des tirs, balles au fil du temps
#[derive(Default)]
struct Arme {
    place: usize,
    tirs: Vec<u32>,
    balles: Vec<Balles>,
}

/// Toutes les armes du replay, regroupées par porteur : la secondaire est rangée juste derrière la principale
fn armes(f: &Flux) -> Vec<Armes> {
    let b = f.b;
    let debut = f.sections.get(1).map_or(f.debut, |s| s.0);
    let mut objets: HashMap<u32, Arme> = HashMap::new();
    let mut inventaires: HashMap<u32, Inventaire> = HashMap::new();
    for (i, obj) in enregistrements(b, debut, b.len()) {
        let Some(t) = f.tick(i) else { continue };
        for (champ, v) in champs_objet(b, i) {
            match champ {
                EN_MAIN | CHOISI => {
                    let o = inventaires.entry(obj).or_insert(Inventaire { place: i, ..Default::default() });
                    if champ == EN_MAIN { &mut o.main } else { &mut o.choisi }.push((t, v.min(9) as u8));
                }
                MUNITIONS | CHARGEUR | RECHARGE => {
                    let o = objets.entry(obj).or_insert(Arme { place: i, ..Default::default() });
                    let avant = o.balles.last().copied();
                    let mut n = avant.unwrap_or((t, u32::MAX, 0, false));
                    n.0 = t;
                    match champ {
                        MUNITIONS => {
                            // Plus de 3 d'un coup : ce n'est pas un tir (arme changée, munitions rendues)
                            if n.1 != u32::MAX && v < n.1 && n.1 - v <= 3 {
                                o.tirs.extend(std::iter::repeat_n(t, (n.1 - v) as usize));
                            }
                            n.1 = v;
                        }
                        CHARGEUR => n.2 = v,
                        _ => n.3 = v == 1,
                    }
                    match o.balles.last_mut() {
                        Some(x) if x.0 == t => *x = n,
                        _ if avant.is_some_and(|x| (x.1, x.2, x.3) == (n.1, n.2, n.3)) => {}
                        _ => o.balles.push(n),
                    }
                }
                _ => {}
            }
        }
    }
    // Un objet sans munitions n'est pas une arme (même champ « rechargement » ailleurs)
    let mut l: Vec<Arme> = objets.into_values().filter(|a| a.balles.iter().any(|x| x.1 != u32::MAX)).collect();
    l.sort_by_key(|x| x.place);
    let places: Vec<usize> = l.iter().map(|x| x.place).collect();
    let depart = |l: &[Balles]| l.iter().find(|x| x.1 != u32::MAX).map_or((0, 0), |x| (x.2, x.1));
    // Renforts et caméras (0 dans le chargeur), grenades et charges (aucune réserve) : rangés parmi les armes, ils cassaient les paires
    l.retain(|a| !matches!(depart(&a.balles), (0, 0..=5)) && !matches!(depart(&a.balles), (c @ 2..=5, t) if c == t));
    let toutes = places;
    let places: Vec<usize> = l.iter().map(|x| x.place).collect();
    let mut out: Vec<Armes> = vec![];
    let jumelles = |i: usize| places.get(i + 1).is_some_and(|p| (286..=330).contains(&(p - places[i])));
    for (i, a) in l.into_iter().enumerate() {
        match out.last_mut() {
            // Un gadget à munitions rangé juste avant la principale ne prend pas la place de la secondaire
            Some(g) if g.tirs.len() < 2 && a.place - g.places[g.places.len() - 1] < 400 && (jumelles(i - 1) || !jumelles(i)) => {
                g.tirs.push(a.tirs);
                g.places.push(a.place);
                g.balles.push(a.balles);
            }
            _ => out.push(Armes { tirs: vec![a.tirs], places: vec![a.place], balles: vec![a.balles], mains: vec![] }),
        }
    }
    // Un gadget à munitions rangé avec les armes (lanceur à 288 octets de la principale) a pris une place : la vraie secondaire est restée seule juste derrière
    let mut i = 1;
    while i < out.len() {
        let g = &out[i - 1];
        let suit = g.paire() && out[i].places.len() == 1 && (286..=330).contains(&(out[i].places[0] - g.places[1]));
        if suit && (g.places[1] - g.places[0] < 300 || (2..=4).contains(&depart(&g.balles[1]).1)) {
            let vraie = out.remove(i);
            let g = &mut out[i - 1];
            g.tirs.truncate(1);
            g.places.truncate(1);
            g.balles.truncate(1);
            g.tirs.extend(vraie.tirs);
            g.places.extend(vraie.places);
            g.balles.extend(vraie.balles);
        }
        i += 1;
    }
    let mut inventaires: Vec<Inventaire> = inventaires.into_values().collect();
    inventaires.sort_by_key(|x| x.place);
    relier(&mut out, &inventaires, &toutes);
    // Jamais tiré : gardé quand même, ses balles suffisent à dire à qui il est
    out.retain(|a| a.places.len() == 2 || a.tirs.iter().any(|t| !t.is_empty()) || depart(&a.balles[0]).1 > 40);
    out
}

/// Ce qui relie un groupe d'armes à un joueur : `true` s'il visait à cet instant, et ses coups qui ont porté
struct Porteur<'a> {
    points: &'a [Point],
    mort: Option<u32>,
    coups: Vec<u32>,
}

/// Le coup est noté au moment du tir, à un paquet près, parfois un peu avant lui
fn explique(tirs: &[u32], coup: u32) -> bool {
    let i = tirs.partition_point(|t| *t + 7 < coup);
    tirs.get(i).is_some_and(|t| *t <= coup + 15)
}

/// À qui sont ces armes ? (visée pendant les tirs, coups qui tombent sur un tir, aucun tir après la mort)
fn note_porteur(f: &Flux, tirs: &[u32], j: &Porteur) -> f64 {
    // Un joueur trop loin n'est pas transmis : ces tirs-là ne disent rien, ni pour ni contre
    let sus: Vec<bool> = tirs.iter().filter_map(|t| Some(tenue(f.b.get(etat(j.points, *t).filter(|q| *t - q.tick < 60).map(|q| q.q..q.q + q.n)?)?)?.vise)).collect();
    let (vise, n) = (sus.iter().filter(|x| **x).count() as f64 - sus.len() as f64 / 2.0, tirs.len() as f64);
    let apres = j.mort.map_or(0, |m| tirs.iter().filter(|t| **t > m + 30).count().min(3)) as f64;
    1.7 * j.coups.iter().filter(|c| explique(tirs, **c)).count() as f64 + vise / n.max(4.0) * 10.0 - 3.0 * apres
}

/// Meilleure répartition des groupes d'armes, lus dans l'ordre du fichier : chaque joueur a un seul groupe, ou plusieurs
/// qui se suivent. `notes[groupe][joueur]` ; renvoie le joueur de chaque groupe (None : personne ne convient)
fn repartir(notes: &[Vec<f64>]) -> Vec<Option<usize>> {
    let n = notes.first().map_or(0, |x| x.len()).min(10);
    // État : (joueurs déjà servis, dernier servi + 1) → (note, choix faits). Rangés : à égalité, le choix est toujours le même
    let mut etats: BTreeMap<(u16, usize), (f64, Vec<Option<usize>>)> = BTreeMap::from([((0, 0), (0.0, vec![]))]);
    for g in notes {
        let mut suite: BTreeMap<(u16, usize), (f64, Vec<Option<usize>>)> = BTreeMap::new();
        for ((pris, dernier), (note, choix)) in &etats {
            let mut poser = |cle, x: f64, j: Option<usize>| {
                if suite.get(&cle).is_none_or(|a| a.0 < note + x) {
                    let mut c = choix.clone();
                    c.push(j);
                    suite.insert(cle, (note + x, c));
                }
            };
            poser((*pris, *dernier), -1.0, None);
            for (j, x) in g.iter().enumerate().take(n) {
                if j + 1 == *dernier {
                    poser((*pris, *dernier), x - 0.5, Some(j));
                } else if pris & 1 << j == 0 {
                    // Les équipements sont donnés dans l'ordre de l'équipe, sauf changement de dernière minute
                    poser((pris | 1 << j, j + 1), x + if j == *dernier { 1.5 } else { 0.0 }, Some(j));
                }
            }
        }
        etats = suite;
    }
    etats.into_values().max_by(|a, b| a.0.total_cmp(&b.0)).map(|x| x.1).unwrap_or_default()
}

/// Ce qu'un joueur fait de ses armes
#[derive(Default)]
struct Feu {
    /// (tick, arme : 0 principale, 1 secondaire)
    tirs: Vec<(u32, u8)>,
    /// (tick, 0 rien, 2 principale, 3 secondaire, 1 et 4 gadgets)
    mains: Vec<(u32, u8)>,
    /// (arme, balles à un tick)
    balles: Vec<(u8, Balles)>,
}

/// Tous les tirs de chaque joueur, qu'ils touchent ou non : (tick, arme : 0 principale, 1 secondaire)
fn tirs_des_joueurs(f: &Flux, tr: &HashMap<u32, Trace>, acteurs: &[Acteur], m: &crate::replays_r6::Manche, vies: &HashMap<String, Vie>, coups: &[Coup]) -> HashMap<String, Feu> {
    let groupes = armes(f);
    let porteurs: Vec<Porteur> = acteurs
        .iter()
        .map(|a| Porteur {
            points: a.corps.and_then(|o| tr.get(&o)).map(|t| t.points.as_slice()).unwrap_or(&[]),
            mort: vies.get(&a.pseudo).and_then(|v| chute(&v.etats)).map(|c| c.1),
            coups: coups.iter().filter(|c| c.tireur.as_deref() == Some(&a.pseudo)).map(|c| c.tick).collect(),
        })
        .collect();
    let melange = |g: &Armes| {
        let mut l: Vec<u32> = g.tirs.iter().flatten().copied().collect();
        l.sort_unstable();
        l
    };
    let ops: Vec<Option<&str>> = acteurs.iter().map(|a| m.joueurs.iter().find(|j| j.pseudo == a.pseudo).and_then(|j| j.operateur.as_deref())).collect();
    let notes: Vec<Vec<f64>> = groupes
        .iter()
        .map(|g| {
            let t = melange(g);
            let balles: Vec<(u32, u32)> = g.balles.iter().filter_map(|l| l.iter().find(|x| x.1 != u32::MAX)).map(|x| (x.2, x.1)).collect();
            porteurs.iter().zip(&ops).map(|(j, op)| {
                let x = crate::armes_r6::accord(*op, &balles);
                // Sans un tir, seules les deux armes de cet opérateur font foi
                if t.is_empty() { if x > 5.0 { x } else { -50.0 } } else { note_porteur(f, &t, j) + x }
            }).collect()
        })
        .collect();
    let mut out: HashMap<String, Feu> = HashMap::new();
    for (g, j) in groupes.iter().zip(repartir(&notes)) {
        let Some(j) = j else { continue };
        let x = out.entry(acteurs[j].pseudo.clone()).or_default();
        // Seule : le pistolet d'un porteur de bouclier, sinon un gadget à munitions (rien à voir avec ses armes) ou une arme isolée
        let seule = g.places.len() == 1;
        let depart = g.balles[0].iter().find(|b| b.1 != u32::MAX).map_or((0, 0), |b| (b.2, b.1));
        if seule && crate::armes_r6::accord(ops[j], &[depart]) < 0.0 {
            continue;
        }
        let deja = !g.paire() && (!x.tirs.is_empty() || crate::armes_r6::bouclier(ops[j]));
        x.tirs.extend(g.tirs.iter().enumerate().flat_map(|(k, t)| t.iter().map(move |t| (*t, (k > 0 || deja) as u8))));
        x.tirs.sort_unstable();
        if x.mains.is_empty() && !g.mains.is_empty() {
            x.mains = g.mains.clone();
        }
        if x.balles.is_empty() {
            x.balles = g.balles.iter().enumerate().flat_map(|(k, l)| l.iter().filter(|b| b.1 != u32::MAX).map(move |b| ((k > 0 || deja) as u8, *b))).collect();
            x.balles.sort_unstable_by_key(|b| b.1 .0);
        }
    }
    out
}

/// Valeurs du chrono à chaque saut : au début, au passage à l'action, à la pose du désamorceur
fn sauts_chrono(b: &[u8]) -> Vec<(u32, u32)> {
    let (mut out, mut ecoule, mut precedent) = (Vec::new(), 0u32, None::<u32>);
    let mut p = trouver(b, CHRONO, 0, b.len());
    while let Some(i) = p {
        p = trouver(b, CHRONO, i + CHRONO.len(), b.len());
        let Some(t) = u32_a(b, i + CHRONO.len() + 1).filter(|t| *t < 1000) else { continue };
        match precedent {
            Some(prec) if crate::replays_r6::secondes_passees(prec, t).is_some() => ecoule += crate::replays_r6::secondes_passees(prec, t).unwrap_or(0),
            Some(prec) if t == prec => {}
            // La remise à 0 de fin de manche n'est pas un saut utile
            _ if t > 0 => out.push((ecoule, t)),
            _ => {}
        }
        precedent = Some(t);
    }
    out
}

/// Un point tous les quarts de seconde au plus, et un toutes les 1,5 s pour un joueur immobile : au-delà, le replay ne
/// savait plus où il était (joueur loin, non transmis au client)
const PAS_VUE: i32 = 25;
const RAPPEL_VUE: i32 = 150;
/// Regard : 10 points par seconde au plus, seulement quand il bouge (en dixièmes de degré)
const PAS_REGARD: i32 = 10;
const BOUGE_REGARD: i32 = 12;

pub fn vue(donnees: &[u8], m: &crate::replays_r6::Manche, bilan: Option<&Bilan>) -> Option<Vue> {
    let f = Flux::ouvrir(donnees)?;
    let tr = traces(&f);
    let (_, acteurs) = lire_acteurs(&f, &tr);
    let h = horloge(&f);
    if acteurs.len() < 2 || h.is_empty() {
        return None;
    }
    let vies = vies(&f);
    let feu = tirs_des_joueurs(&f, &tr, &acteurs, m, &vies, bilan.map_or(&[], |x| x.coups.as_slice()));
    let joueurs: Vec<Trajet> = acteurs
        .iter()
        .map(|a| {
            let (mut p, mut r): (Vec<i32>, Vec<i32>) = (Vec::new(), Vec::new());
            let mut vu: Option<(i32, i32, i32, i32)> = None;
            // Dernier point gardé : (centièmes, x, y, z, regard)
            let mut avant: Option<(i32, i32, i32, i32, i32)> = None;
            let mort = m.kills.iter().find(|k| k.victime == a.pseudo).map(|k| (k.t * 100.0) as i32 + 30);
            let points = a.corps.and_then(|o| tr.get(&o)).map(|t| t.points.as_slice()).unwrap_or(&[]);
            for q in points {
                let Some(t) = ecoule_a(&h, q.tick).map(|t| (t * 100.0) as i32) else { continue };
                if mort.is_some_and(|m| t > m) {
                    break;
                }
                if !q.cap.is_nan() && vu.is_none_or(|v| t - v.0 >= PAS_REGARD) {
                    if let Some(x) = f.b.get(q.q..q.q + q.n).and_then(tenue) {
                        let cap = ((q.cap + 90.0).rem_euclid(360.0) * 10.0) as i32;
                        let haut = x.tangage.map_or(vu.map_or(0, |v| v.2), |a| (a * 10.0).round() as i32);
                        let n = (t, cap, haut, x.posture as i32 | (x.vise as i32) << 2 | [8, 0, 16][(x.penche + 1) as usize]);
                        if vu.is_none_or(|v| ((n.1 - v.1 + 5400).rem_euclid(3600) - 1800).abs() > BOUGE_REGARD || (n.2 - v.2).abs() > BOUGE_REGARD || n.3 != v.3 || t - v.0 >= RAPPEL_VUE) {
                            r.extend([n.0, n.1, n.2, n.3]);
                            vu = Some(n);
                        }
                    }
                }
                let regard = if q.cap.is_nan() { avant.map_or(-1, |v| v.4) } else { (q.cap + 90.0).rem_euclid(360.0) as i32 };
                let n = (t, dm(q.x), dm(q.y), dm(q.z), regard);
                let garder = match avant {
                    None => true,
                    Some(v) if t - v.0 < PAS_VUE => false,
                    Some(v) => {
                        let bouge = (n.1 - v.1).abs() + (n.2 - v.2).abs() + (n.3 - v.3).abs() > 1;
                        let tourne = ((n.4 - v.4 + 540).rem_euclid(360) - 180).abs() > 8;
                        bouge || tourne || t - v.0 >= RAPPEL_VUE
                    }
                };
                if garder {
                    p.extend([n.0 / 10, n.1, n.2, n.3, n.4]);
                    avant = Some(n);
                }
            }
            let autres: Vec<&str> = m.joueurs.iter().filter(|j| j.pseudo != a.pseudo).filter_map(|j| j.operateur.as_deref()).collect();
            let operateur = m.joueurs.iter().find(|j| j.pseudo == a.pseudo).and_then(|j| j.operateur.clone());
            let b: Vec<i32> = feu.get(&a.pseudo).map(|x| x.balles.iter().filter_map(|(k, b)| Some([(ecoule_precis(&h, b.0)? * 100.0) as i32, *k as i32, b.2 as i32, b.1.saturating_sub(b.2) as i32, b.3 as i32])).flatten().collect()).unwrap_or_default();
            Trajet { pseudo: a.pseudo.clone(), operateur: operateur.clone(), equipe: a.equipe, p, r, pv: vies.get(&a.pseudo).map(|v| serie_pv(v, &h)).unwrap_or_default(), 
                a: feu.get(&a.pseudo).map(|x| x.mains.iter().filter_map(|m| Some([(ecoule_precis(&h, m.0)? * 100.0) as i32, m.1 as i32])).flatten().collect()).unwrap_or_default(),
                armes: crate::armes_r6::departager(crate::armes_r6::armes(operateur.as_deref(), &b), &autres, |modele| trouver(f.b, modele, 0, f.b.len()).is_some()), b,
                f: feu.get(&a.pseudo).map(|x| x.tirs.iter().filter_map(|x| Some([(ecoule_precis(&h, x.0)? * 100.0) as i32, x.1 as i32])).flatten().collect()).unwrap_or_default() }
        })
        .collect();
    let corps: HashMap<String, u32> = acteurs.iter().filter_map(|a| Some((a.pseudo.clone(), a.corps?))).collect();
    let arrondi = |t: f64| (t * 10.0).round() / 10.0;
    let gadgets = gadgets(&f, &tr, m, &corps);
    let effets = effets(&f, &tr, &h, &gadgets);
    let centieme = |t: f64| (t * 100.0).round() / 100.0;
    let gadgets = gadgets
        .into_iter()
        .filter_map(|g| Some(GadgetPlace { t: arrondi(ecoule_a(&h, g.tick)?), nom: g.nom, operateur: g.operateur, joueur: g.joueur, fin: g.fin,
                vol: if g.vol.points.len() < 2 { vec![] } else { g.vol.points.iter().filter_map(|(k, q)| Some([(ecoule_precis(&h, *k)? * 100.0).round() as i32, q[0], q[1], q[2]])).flatten().collect() },
                boum: g.arret.filter(|a| a.1).and_then(|a| ecoule_precis(&h, a.0)).map(centieme),
                fini: g.arret.filter(|a| !a.1).and_then(|a| ecoule_precis(&h, a.0)).map(centieme),
            }))
        .collect();
    let morts = m.kills.iter().map(|k| {
        let par = bilan.and_then(|b| b.gadget_du_kill(&k.tueur, &k.victime));
        let trajet = |p: &str| joueurs.iter().find(|j| j.pseudo == p);
        let arme = trajet(&k.tueur).filter(|_| par.is_none()).and_then(|j| crate::armes_r6::arme_a(j, k.t));
        MortPlace { arme, recharge: trajet(&k.victime).is_some_and(|j| crate::armes_r6::recharge_a(j, k.t)), par, t: (k.t * 100.0).round() / 100.0, tueur: k.tueur.clone(), victime: k.victime.clone(), headshot: k.headshot }
    }).collect();
    let coups = bilan
        .map(|x| x.coups.iter().filter_map(|c| Some(CoupPlace { par: c.par, t: (ecoule_precis(&h, c.tick)? * 100.0).round() / 100.0, tireur: c.tireur.clone()?, victime: c.victime.clone(), degats: c.degats, tete: c.tete > 0 })).collect())
        .unwrap_or_default();
    // Le kill qui finit la manche tombe juste après la dernière seconde du chrono : il doit rester visible
    let duree = m.kills.iter().map(|k| k.t.ceil() as u32 + 1).max().unwrap_or(0).max(m.ecoule_fin).min(m.ecoule_fin + 2);
    Some(Vue { v: VERSION_VUE, map: m.map.clone(), manche: m.manche, moi: m.moi.clone(), duree, gagnee: bilan.and_then(|x| x.gagnee), chrono: sauts_chrono(f.b), joueurs, gadgets, effets, morts, coups })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn degats_d_un_effet() {
        let e = EffetPlace { nom: "Grenade à gaz", t: 100.0, fin: 112.5, joueur: None, ici: [100, 50, 10], points: vec![] };
        let p = |x: f32, z: f32| Point { tick: 0, x, y: 5.0, z, cap: 0.0, q: 0, n: 0 };
        assert!(e.blesse(15, &p(12.0, 1.0), 101.0) && e.blesse(5, &p(12.0, 1.0), 113.0));
        // Autre valeur, trop loin, étage du dessus, trop tôt
        assert!(!e.blesse(14, &p(12.0, 1.0), 101.0) && !e.blesse(15, &p(14.0, 1.0), 101.0) && !e.blesse(15, &p(12.0, 4.5), 101.0) && !e.blesse(15, &p(12.0, 1.0), 99.0));
        assert!(!EffetPlace { nom: "Ruche Kawan", ..e }.blesse(15, &p(12.0, 1.0), 101.0));
    }

    #[test]
    fn portee_d_une_explosion() {
        let p = Point { tick: 0, x: 10.0, y: 5.0, z: 1.0, cap: 0.0, q: 0, n: 0 };
        assert!((distance(&p, [130, 90, 10]) - 5.0).abs() < 1e-4);
        assert!(distance(&p, [130, 50, 10]) < souffle("C4") && distance(&p, [150, 50, 10]) > souffle("C4"));
        // Une grenade incapacitante ou un brouilleur ne blesse jamais
        assert!(souffle("Grenade incapacitante") == 0.0 && souffle("Brouilleur") == 0.0);
    }

    #[test]
    fn lancers_d_une_grenade() {
        // Un vol, un point donné par rapport à la porte où elle est collée, l'arrêt, puis le même objet relancé ailleurs
        let l = lancers(&[(0, [1000, 0, 100]), (80, [1050, 0, 150]), (85, [1100, 0, 150]), (90, [20, 5, 70]), (95, [1150, 0, 100]), (100, [1151, 0, 100]), (400, [1151, 0, 100]), (4000, [-500, 300, 100]), (4005, [-520, 300, 120])]);
        assert_eq!(l.len(), 2);
        assert_eq!(l[0], Vol { points: vec![(0, [1000, 0, 100]), (80, [1050, 0, 150]), (85, [1100, 0, 150]), (95, [1150, 0, 100])], dernier: Some(400) });
        assert_eq!((l[1].points[0].0, l[1].dernier), (4000, Some(4005)));
        assert!(lancers(&[]).is_empty());
    }

    #[test]
    fn pv_au_fil_de_la_manche() {
        let h: Vec<(u32, u32)> = (0..=100).map(|s| (s * 100, s)).collect();
        // Remis à neuf après la préparation, blessé, à terre, relevé, puis tué
        let v = Vie { depart: Some(0), pv: vec![(1000, 110), (3000, 40), (3500, 0), (5000, 20), (6000, 0)], etats: vec![(1000, 0), (3500, 3), (5000, 2), (6000, 4)] };
        assert_eq!(serie_pv(&v, &h), vec![0, 110, 0, 3000, 40, 0, 3500, 0, 0, 3500, 0, 1, 5000, 20, 1, 5000, 20, 0]);
        assert_eq!(serie_pv(&Vie { depart: Some(125), ..Default::default() }, &h), vec![0, 125, 0]);
        // La remise à neuf passe par 0 ; une vraie blessure à 0 n'en est pas une
        assert_eq!(serie_pv(&Vie { depart: Some(86), pv: vec![(1000, 0), (1010, 125), (3000, 83)], etats: vec![] }, &h), vec![0, 125, 0, 3000, 83, 0]);
        assert!(serie_pv(&Vie::default(), &h).is_empty());
    }

    #[test]
    fn inventaires_relies_aux_armes() {
        let g = |p: usize, a: &[u32], b: &[u32]| Armes { tirs: vec![a.to_vec(), b.to_vec()], places: vec![p, p + 305], ..Default::default() };
        let inv = |place, l: &[(u32, u8)]| Inventaire { place, main: l.to_vec(), choisi: vec![(5, 4)] };
        // Défense : juste avant l'inventaire. Attaque : plus loin, dans le même ordre ; un groupe sans accord reste seul
        let mut l = vec![g(1000, &[100], &[200]), g(90_000, &[300], &[]), g(91_000, &[400], &[500, 510]), g(92_000, &[600], &[])];
        let i = [inv(1889, &[(50, 2), (150, 3)]), inv(5000, &[(350, 2), (450, 3)]), inv(5275, &[(10, 0), (550, 2)])];
        relier(&mut l, &i, &[1000, 1305, 4832, 5107]);
        assert_eq!(l[0].mains, vec![(5, 4), (50, 2), (150, 3)]);
        assert!(l[1].mains.is_empty());
        assert_eq!(l[2].mains, vec![(5, 4), (350, 2), (450, 3)]);
        assert_eq!(l[3].mains, vec![(5, 4), (550, 2)]);
    }

    #[test]
    fn armes_reparties() {
        // Deux groupes qui se suivent pour le premier joueur, un groupe douteux laissé de côté, puis l'autre joueur
        assert_eq!(repartir(&[vec![9.0, 1.0], vec![4.0, -2.0], vec![-3.0, -9.0], vec![2.0, 6.0]]), vec![Some(0), Some(0), None, Some(1)]);
        assert!(repartir(&[]).is_empty());
        assert!(explique(&[100, 200], 102) && explique(&[100, 200], 190) && !explique(&[100, 200], 150));
    }

    #[test]
    fn mise_a_terre_et_mort() {
        assert_eq!(chute(&[(100, 2), (110, 3), (900, 4), (905, 4)]), Some((Some(110), 900)));
        // Tué net ; relevé puis tué ; état qui change juste avant la mort
        assert_eq!(chute(&[(900, 4)]), Some((None, 900)));
        assert_eq!(chute(&[(110, 3), (400, 0), (900, 4)]), Some((None, 900)));
        assert_eq!(chute(&[(110, 3), (890, 2), (900, 4)]), Some((Some(110), 900)));
        assert_eq!(chute(&[(110, 3)]), None);
    }

    #[test]
    fn tenue_lue_dans_le_paquet() {
        let mut p = vec![7u8; 400];
        let mut poser = |i: usize, o: &[u8]| p[i..i + o.len()].copy_from_slice(o);
        // Fausse ancre d'abord, puis la vraie avec sa clé 60 octets avant
        poser(120, ANCRE_TENUE);
        poser(24, CLE_POSTURE);
        poser(56, &1u32.to_le_bytes());
        poser(240, CLE_TENUE);
        poser(256, &(-29.2f32).to_le_bytes());
        poser(300, ANCRE_TENUE);
        poser(176, &90f32.to_le_bytes());
        poser(308, &1f32.to_le_bytes());
        poser(312, &0.15f32.to_le_bytes());
        assert_eq!(tenue(&p), Some(Tenue { tangage: Some(-29.2), vise: true, posture: 1, penche: 1 }));
        // Champ facultatif absent : la clé est 4 octets plus près, l'angle aussi
        let mut q = p.clone();
        q[240..244].copy_from_slice(&[7; 4]);
        q[244..248].copy_from_slice(CLE_TENUE);
        q[252..256].copy_from_slice(&12.5f32.to_le_bytes());
        q[308..312].copy_from_slice(&0f32.to_le_bytes());
        // Repère de la posture absent : debout
        q[24] = 1;
        q[176..180].copy_from_slice(&(-90f32).to_le_bytes());
        assert_eq!(tenue(&q), Some(Tenue { tangage: Some(12.5), vise: false, posture: 0, penche: -1 }));
        assert_eq!(tenue(&p[..200]), None);
    }

    #[test]
    fn degat_de_base_et_zones() {
        // Tachanka : 60 au corps, 45 aux membres
        assert_eq!(degat_de_base(&[45, 45, 60, 45]), Some(60.0));
        // 45, 45, 60, 29 : pas 30 (qui ferait de chaque 45 deux balles aux membres)
        assert_eq!(degat_de_base(&[45, 45, 60, 29]), Some(60.0));
        // Deux balles dans le même tick comptées ensemble : 34 = 2 × 17
        assert_eq!(degat_de_base(&[17, 17, 34, 34, 34]), Some(17.0));
        // À égalité : le plus fort
        assert_eq!(degat_de_base(&[48, 60]), Some(60.0));
        assert_eq!(zones(45, Some(60.0), false, false), ([0, 0, 45], [0, 0, 1]));
        assert_eq!(zones(60, Some(60.0), false, false), ([0, 60, 0], [0, 1, 0]));
        assert_eq!(zones(105, Some(60.0), false, false), ([0, 60, 45], [0, 1, 1]));
        assert_eq!(zones(120, Some(60.0), false, false), ([0, 120, 0], [0, 2, 0]));
        // Coup final : tête si le killfeed le dit, sinon rogné par les PV restants → corps
        assert_eq!(zones(17, Some(60.0), true, true), ([17, 0, 0], [1, 0, 0]));
        assert_eq!(zones(17, Some(60.0), true, false), ([0, 17, 0], [0, 1, 0]));
        // Tireur inconnu du dégât de base : corps
        assert_eq!(zones(30, None, false, false), ([0, 30, 0], [0, 1, 0]));
    }
}
