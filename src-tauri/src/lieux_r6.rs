// Lieux de tes kills et de tes morts, manche après manche, pour la carte de chaleur de la page R6.
// R6 efface ses replays au bout de quelques parties : on ne garde que les points, dans lieux-r6.json.

use serde::{Deserialize, Serialize};
use crate::degats_r6::Trajet;
use std::path::{Path, PathBuf};

const MAX_MANCHES: usize = 3000;

/// Positions en décimètres, comme les trajets du replay
#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
pub struct Lieu {
    /// true : ton kill ; false : ta mort
    pub kill: bool,
    /// Où tu étais
    pub moi: [i32; 3],
    /// Où était l'adversaire (inconnu si le replay ne le voyait plus)
    pub lui: Option<[i32; 3]>,
    pub headshot: bool,
    /// Secondes de jeu écoulées dans la manche
    pub t: u32,
    /// Opérateur de l'adversaire
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub op: Option<String>,
    /// Où regardait celui qui est tombé au premier coup : 0 = vers son tueur, 180 = dos à lui (degrés).
    /// Absent si le tueur ne le visait pas (piège, grenade) ou si un regard manque.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub angle: Option<u8>,
    /// Écart entre ta mire et l'adversaire une demi-seconde avant le premier coup du duel (dixièmes de degré)
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub mire: Option<u16>,
    /// Ton arme était-elle épaulée à ce premier coup ?
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub vise: Option<bool>,
    /// Tes balles tirées vers l'adversaire pendant ce duel (0 à ta mort : tu n'as pas pu riposter)
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub balles: Option<u8>,
    /// Ton flick : degrés tournés dans la demi-seconde avant ta première balle qui touche (45 au moins)
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub flick: Option<u8>,
    /// Ton kill d'une seule balle, en pleine tête
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub seule: bool,
    /// Gadget qui a tué (C4, piège, gaz…) ; absent pour une balle
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub par: Option<String>,
    /// Ton arme à ce moment
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub arme: Option<String>,
    /// Celle de l'adversaire
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub sienne: Option<String>,
    /// Celui qui est tombé rechargeait
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub recharge: bool,
}

/// Une de tes armes dans une manche : balles tirées, balles qui touchent un adversaire, dégâts
#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
pub struct TirsArme {
    pub nom: String,
    pub tirs: u32,
    pub touches: u32,
    pub degats: u32,
    /// Arme secondaire (deuxième emplacement)
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub secondaire: bool,
}

/// Ce que tu as fait avec chacune de tes armes
pub fn mes_armes(v: &crate::degats_r6::Vue) -> Vec<TirsArme> {
    let Some(moi) = v.joueurs.iter().find(|j| Some(&j.pseudo) == v.moi.as_ref()) else { return vec![] };
    let adverse = |p: &str| v.joueurs.iter().any(|j| j.pseudo == p && j.equipe != moi.equipe);
    let mut l: Vec<TirsArme> = Vec::new();
    for (k, nom) in moi.armes.iter().enumerate() {
        let (Some(nom), tirs) = (nom, moi.f.chunks_exact(2).filter(|x| x[1] == k as i32).count() as u32) else { continue };
        if tirs > 0 {
            l.push(TirsArme { nom: nom.to_string(), tirs, touches: 0, degats: 0, secondaire: k == 1 });
        }
    }
    for c in v.coups.iter().filter(|c| c.par.is_none() && c.tireur == moi.pseudo && adverse(&c.victime)) {
        if let Some(a) = crate::armes_r6::arme_a(moi, c.t).and_then(|n| l.iter_mut().find(|a| a.nom == n)) {
            a.touches += 1;
            a.degats += c.degats;
        }
    }
    l
}

/// Ta mort de la manche, pour le panneau de fin de manche : distance du tueur (m), angle entre ton regard et lui, balles tirées vers lui
#[derive(Serialize, Clone, Debug, PartialEq)]
pub struct MaMort {
    pub distance: Option<u32>,
    pub angle: Option<u8>,
    pub balles: Option<u8>,
    /// Arme du tueur ; tu rechargeais
    pub arme: Option<String>,
    pub recharge: bool,
}

pub fn ma_mort(lieux: &[Lieu]) -> Option<MaMort> {
    let l = lieux.iter().find(|l| !l.kill)?;
    // Places en décimètres
    let distance = l.lui.map(|q| ((0..3).map(|i| f64::from(q[i] - l.moi[i]).powi(2)).sum::<f64>().sqrt() / 10.0).round() as u32);
    Some(MaMort { distance, angle: l.angle, balles: l.balles, arme: l.sienne.clone(), recharge: l.recharge })
}

#[derive(Serialize, Deserialize, Clone, Debug)]
pub struct MancheLieux {
    pub partie: String,
    pub manche: u32,
    pub date_ms: u64,
    pub map: String,
    pub profil: String,
    pub operateur: String,
    pub attaque: Option<bool>,
    /// Site de la manche : « 1F Kitchen<br/>1F Cafeteria »
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub site: Option<String>,
    pub lieux: Vec<Lieu>,
    /// Absent pour les manches rangées avant la 0.38 : elles sont relues si leur replay est encore là
    #[serde(default)]
    pub faits: Option<Faits>,
    /// Le même écart de mire pour les kills des autres joueurs de la manche, pour se comparer
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub mires: Vec<u16>,
    /// Pour les duels des autres joueurs : balles du tueur, balles de la victime
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub echanges: Vec<[u8; 2]>,
    /// Tes tirs, arme par arme
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub armes: Vec<TirsArme>,
    /// Ce qui a été lu : 1 = avec les opérateurs adverses, 2 = avec les regards. En dessous, relue une fois si son replay est encore là
    #[serde(default)]
    pub lu: u8,
}

/// 3 : kills et morts à leur vraie seconde (une victime sur trois était notée en retard) ; 4 : placement de la mire ; 5 : balles tirées ; 6 : flicks et balles uniques ; 7 : kills et morts par un gadget ; 8 : armes ; 9 : arme principale ou secondaire ; 10 : avance et retard de l'équipe ; 11 : site
const LU: u8 = 11;

/// Ce que tu as apporté à la manche, comme dans les outils des équipes pro
#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, Default)]
pub struct Faits {
    pub gagnee: Option<bool>,
    pub kills: u8,
    pub mort: bool,
    /// Premier sang de la manche : true si tu l'as fait, false si c'est toi qui es tombé en premier
    pub premier: Option<bool>,
    /// Ton tueur est tombé dans les 10 secondes
    pub vengee: bool,
    /// Coéquipiers que tu as vengés dans les 10 secondes
    pub venges: u8,
    /// Dernier de ton équipe en vie : combien d'adversaires restaient
    pub clutch: Option<u8>,
    /// Plus grande avance et plus grand retard de ton équipe, en joueurs, tant qu'il en restait des deux côtés
    #[serde(default)]
    pub avance: Option<u8>,
    #[serde(default)]
    pub retard: Option<u8>,
}

const VENGEANCE_S: f64 = 10.0;

pub fn faits(v: &crate::degats_r6::Vue) -> Option<Faits> {
    let moi = v.moi.as_deref()?;
    let equipe = |p: &str| v.joueurs.iter().find(|j| j.pseudo == p).map(|j| j.equipe);
    let mienne = equipe(moi)?;
    let mut f = Faits { gagnee: v.gagnee, ..Default::default() };
    let mut vivants: Vec<(&str, u8)> = v.joueurs.iter().map(|j| (j.pseudo.as_str(), j.equipe)).collect();
    // Un kill oppose deux équipes : ni suicide, ni tir allié, ni joueur inconnu
    let adverse = |m: &crate::degats_r6::MortPlace| matches!((equipe(&m.tueur), equipe(&m.victime)), (Some(a), Some(b)) if a != b);
    let mut premier_vu = false;
    let (mut avance, mut retard) = (0, 0);
    for (i, m) in v.morts.iter().enumerate() {
        if adverse(m) {
            if !premier_vu {
                premier_vu = true;
                f.premier = if m.tueur == moi { Some(true) } else if m.victime == moi { Some(false) } else { None };
            }
            if m.tueur == moi {
                f.kills += 1;
                // Sa victime venait de tuer un coéquipier
                f.venges += u8::from(v.morts[..i].iter().any(|a| a.tueur == m.victime && a.victime != moi && adverse(a) && m.t - a.t <= VENGEANCE_S));
            }
        }
        if m.victime == moi {
            f.mort = true;
            f.vengee = adverse(m) && v.morts[i + 1..].iter().any(|s| s.victime == m.tueur && adverse(s) && s.t - m.t <= VENGEANCE_S);
        }
        vivants.retain(|j| j.0 != m.victime);
        let (nous, eux) = (vivants.iter().filter(|j| j.1 == mienne).count(), vivants.iter().filter(|j| j.1 != mienne).count());
        if f.clutch.is_none() && nous == 1 && eux > 0 && vivants.iter().any(|j| j.0 == moi) {
            f.clutch = Some(eux as u8);
        }
        if nous > 0 && eux > 0 {
            avance = avance.max(nous.saturating_sub(eux));
            retard = retard.max(eux.saturating_sub(nous));
        }
    }
    // Équipes incomplètes (joueur parti) : l'écart ne dirait rien de la manche
    if v.joueurs.len() == 10 {
        (f.avance, f.retard) = (Some(avance as u8), Some(retard as u8));
    }
    Some(f)
}

/// Position d'un joueur à `t` dixièmes : dernier point connu, s'il a moins de 4 secondes
fn position(p: &[i32], t: i32) -> Option<[i32; 3]> {
    let q = p.chunks_exact(5).take_while(|q| q[0] <= t).last()?;
    (t - q[0] <= 40 && (q[1] != 0 || q[2] != 0)).then_some([q[1], q[2], q[3]])
}

/// Écart (degrés) entre le regard d'un joueur et la direction d'un autre, à `t` dixièmes
fn ecart_regard(de: &[i32], vers: &[i32], t: i32) -> Option<f64> {
    let q = de.chunks_exact(5).take_while(|q| q[0] <= t).last().filter(|q| t - q[0] <= 40 && q[4] >= 0 && (q[1] != 0 || q[2] != 0))?;
    let o = position(vers, t)?;
    let a = ((o[1] - q[2]) as f64).atan2((o[0] - q[1]) as f64).to_degrees() - q[4] as f64;
    Some(((a + 540.0).rem_euclid(360.0) - 180.0).abs())
}

/// Regard de la victime quand elle prend le premier coup de ce duel
fn angle_victime(v: &crate::degats_r6::Vue, m: &crate::degats_r6::MortPlace, tueur: &[i32], victime: &[i32]) -> Option<u8> {
    let coups = v.coups.iter().filter(|c| c.tireur == m.tueur && c.victime == m.victime && c.t >= m.t - 4.0 && c.t <= m.t + 0.3).map(|c| c.t);
    let t = (coups.fold(m.t, f64::min) * 10.0) as i32 - 2;
    ecart_regard(tueur, victime, t).filter(|e| *e < 30.0)?;
    ecart_regard(victime, tueur, t).map(|e| e.round() as u8)
}

/// Regard d'un joueur à `t` secondes : cap et hauteur en radians, tenue (voir `Trajet::r`)
fn regard(j: &Trajet, t: f64) -> Option<(f64, f64, i32)> {
    let c = (t * 100.0).round() as i32;
    let i = j.r.chunks_exact(4).take_while(|q| q[0] <= c).count().checked_sub(1)?;
    let a = &j.r[i * 4..i * 4 + 4];
    let (mut cap, mut haut) = (a[1] as f64, a[2] as f64);
    // Entre deux points proches, le regard glisse de l'un à l'autre
    if let Some(b) = j.r.get(i * 4 + 4..i * 4 + 8).filter(|b| b[0] - a[0] <= 30) {
        let k = (c - a[0]) as f64 / (b[0] - a[0]).max(1) as f64;
        cap += (((b[1] - a[1] + 5400).rem_euclid(3600)) - 1800) as f64 * k;
        haut += (b[2] - a[2]) as f64 * k;
    }
    (c - a[0] <= 200).then_some(((cap / 10.0).to_radians(), (haut / 10.0).to_radians(), a[3]))
}

/// Hauteur des yeux au-dessus des pieds selon la tenue (m)
fn yeux(tenue: i32) -> f64 {
    match tenue & 3 {
        1 => 1.32,
        2 => 0.47,
        _ => 1.62,
    }
}

/// Écart entre la mire d'un joueur et la tête d'un autre à `t` secondes, en dixièmes de degré ; et s'il vise
fn mire(de: &Trajet, vers: &Trajet, t: f64) -> Option<(u16, bool)> {
    let (cap, haut, tenue) = regard(de, t)?;
    let bas = regard(vers, t).map_or(1.62, |r| yeux(r.2));
    let (a, b) = (position(&de.p, (t * 10.0) as i32)?, position(&vers.p, (t * 10.0) as i32)?);
    let d = [0, 1, 2].map(|k| (b[k] - a[k]) as f64 / 10.0);
    let plat = d[0].hypot(d[1]);
    if plat < 2.0 {
        return None;
    }
    let (az, el) = (d[1].atan2(d[0]), (d[2] + bas - yeux(tenue)).atan2(plat));
    let cos = haut.cos() * el.cos() * (cap - az).cos() + haut.sin() * el.sin();
    Some(((cos.clamp(-1.0, 1.0).acos().to_degrees() * 10.0).round() as u16, tenue & 4 != 0))
}

/// Premier coup du duel qui finit par cette mort (None : aucun coup vu, piège ou grenade)
fn premier_coup(v: &crate::degats_r6::Vue, m: &crate::degats_r6::MortPlace) -> Option<f64> {
    if m.par.is_some() {
        return None;
    }
    v.coups.iter().filter(|c| c.par.is_none() && c.tireur == m.tueur && c.victime == m.victime && c.t >= m.t - 6.0 && c.t <= m.t + 0.1).map(|c| c.t).min_by(f64::total_cmp)
}

const AVANT_COUP_S: f64 = 0.5;

/// Balles tirées vers l'autre pendant le duel : de 2 s avant le premier coup reçu à la mort, l'arme pointée à moins de
/// 12° de lui. None si aucun tir de ce joueur n'est connu dans la manche (arme non reconnue).
fn balles_vers(de: &Trajet, vers: &Trajet, coup: f64, mort: f64) -> Option<u8> {
    if de.f.is_empty() {
        return None;
    }
    let vise = |t: f64| {
        let (cap, _, _) = regard(de, t)?;
        let (a, b) = (position(&de.p, (t * 10.0) as i32)?, position(&vers.p, (t * 10.0) as i32)?);
        let e = ((b[1] - a[1]) as f64).atan2((b[0] - a[0]) as f64) - cap;
        Some(e.sin().atan2(e.cos()).abs().to_degrees() < 12.0)
    };
    let l = de.f.chunks_exact(2).map(|x| x[0] as f64 / 100.0).filter(|t| *t >= coup - 2.0 && *t <= mort + 0.05);
    Some(l.filter(|t| vise(*t) == Some(true)).count().min(255) as u8)
}

/// Kill exceptionnel : degrés tournés pour un flick, et « une balle, une tête ». Même mesure que `exploit` de ui/exploit.js.
fn exploit(v: &crate::degats_r6::Vue, m: &crate::degats_r6::MortPlace, de: &Trajet, vers: &Trajet) -> (Option<u8>, bool) {
    if m.par.is_some() {
        return (None, false);
    }
    let coups: Vec<f64> = v.coups.iter().filter(|c| c.par.is_none() && c.tireur == m.tueur && c.victime == m.victime && c.t > m.t - 6.0 && c.t <= m.t + 0.05).map(|c| c.t).collect();
    let Some(coup) = coups.iter().copied().min_by(f64::total_cmp).filter(|_| !de.f.is_empty()) else { return (None, false) };
    let ecart = |t: f64| {
        let (cap, _, _) = regard(de, t)?;
        let (a, b) = (position(&de.p, (t * 10.0) as i32)?, position(&vers.p, (t * 10.0) as i32)?);
        let e = ((b[1] - a[1]) as f64).atan2((b[0] - a[0]) as f64) - cap;
        Some(e.sin().atan2(e.cos()).abs().to_degrees())
    };
    let tourne = [0.2, 0.3, 0.4, 0.5, 0.6].iter().filter_map(|d| ecart(coup - d)).fold(0.0, f64::max);
    if tourne >= 45.0 && ecart(coup).is_some_and(|e| e <= 10.0) {
        return (Some(tourne.round() as u8), false);
    }
    let tirs = de.f.chunks_exact(2).map(|x| x[0] as f64 / 100.0).filter(|t| *t >= m.t - 3.0 && *t <= m.t + 0.05).count();
    (None, m.headshot && tirs == 1 && coups.len() == 1)
}

/// Balles échangées dans les duels des autres joueurs
fn echanges_des_autres(v: &crate::degats_r6::Vue) -> Vec<[u8; 2]> {
    let trajet = |pseudo: &str| v.joueurs.iter().find(|j| j.pseudo == pseudo);
    let moi = v.moi.as_deref();
    v.morts
        .iter()
        .filter(|m| moi != Some(&m.tueur) && moi != Some(&m.victime))
        .filter_map(|m| {
            let (a, b) = (trajet(&m.tueur)?, trajet(&m.victime)?);
            let c = premier_coup(v, m)?;
            (a.equipe != b.equipe).then(|| Some([balles_vers(a, b, c, m.t)?, balles_vers(b, a, c, m.t)?]))?
        })
        .collect()
}

/// Placement de la mire des autres joueurs avant leurs kills
fn mires_des_autres(v: &crate::degats_r6::Vue) -> Vec<u16> {
    let trajet = |pseudo: &str| v.joueurs.iter().find(|j| j.pseudo == pseudo);
    v.morts
        .iter()
        .filter(|m| v.moi.as_deref() != Some(&m.tueur))
        .filter_map(|m| {
            let (a, b) = (trajet(&m.tueur)?, trajet(&m.victime)?);
            (a.equipe != b.equipe).then(|| mire(a, b, premier_coup(v, m)? - AVANT_COUP_S)).flatten().map(|x| x.0)
        })
        .collect()
}

/// Kills et morts du joueur principal, placés sur la map
pub fn lieux(v: &crate::degats_r6::Vue) -> Vec<Lieu> {
    let Some(moi) = v.moi.as_deref() else { return vec![] };
    let trajet = |pseudo: &str| v.joueurs.iter().find(|j| j.pseudo == pseudo);
    let Some(mien) = trajet(moi) else { return vec![] };
    v.morts
        .iter()
        .filter(|m| (m.tueur == moi) != (m.victime == moi))
        .filter_map(|m| {
            let kill = m.tueur == moi;
            let autre = trajet(if kill { &m.victime } else { &m.tueur });
            // Un tir allié n'est ni un kill ni une mort à étudier
            if autre.is_some_and(|a| a.equipe == mien.equipe) {
                return None;
            }
            let t = (m.t * 10.0) as i32 + 5;
            let angle = autre.filter(|_| m.par.is_none()).and_then(|a| if kill { angle_victime(v, m, &mien.p, &a.p) } else { angle_victime(v, m, &a.p, &mien.p) });
            let coup = premier_coup(v, m);
            let ma_mire = autre.zip(coup).and_then(|(a, c)| mire(mien, a, c - AVANT_COUP_S)).map(|x| x.0);
            let vise = coup.and_then(|c| regard(mien, c)).map(|r| r.2 & 4 != 0);
            let balles = autre.zip(coup).and_then(|(a, c)| balles_vers(mien, a, c, m.t));
            let (flick, seule) = autre.filter(|_| kill).map_or((None, false), |a| exploit(v, m, mien, a));
            let arme = |j: &Trajet| crate::armes_r6::arme_a(j, m.t).map(Into::into);
            Some(Lieu { arme: if kill { m.arme.map(Into::into) } else { arme(mien) }, sienne: if kill { autre.and_then(arme) } else { m.arme.map(Into::into) }, recharge: m.recharge, par: m.par.map(Into::into), flick, seule, mire: ma_mire, vise, balles, kill, moi: position(&mien.p, t)?, lui: autre.and_then(|a| position(&a.p, t)), headshot: m.headshot, t: m.t as u32, op: autre.and_then(|a| a.operateur.clone()), angle })
        })
        .collect()
}

/// Ton plus beau kill de la manche, s'il est exceptionnel : « Flick 94° » (le plus grand) ou « Tir parfait »
pub fn mon_exploit(v: &crate::degats_r6::Vue) -> Option<String> {
    let l = lieux(v);
    l.iter().filter_map(|x| x.flick).max().map(|a| format!("Flick {a}°")).or_else(|| l.iter().any(|x| x.seule).then(|| "Tir parfait".into()))
}

/// Agent adverse contre qui tu perds plus de duels que tu n'en gagnes
#[derive(Serialize, Clone, Debug, PartialEq)]
pub struct AgentBan {
    pub nom: String,
    /// C'est un attaquant : à bannir quand tu défends
    pub attaquant: bool,
    pub kills: u32,
    pub morts: u32,
}
/// Les agents à bannir pour ce compte, le pire d'abord, 5 par camp au plus. Rien sous 4 duels.
pub fn agents_a_bannir(manches: &[MancheLieux], profil: &str) -> Vec<AgentBan> {
    let mut out: Vec<AgentBan> = [true, false].into_iter().flat_map(|attaquant| {
        let mut l: Vec<AgentBan> = duels(manches.iter().filter(|m| m.profil == profil && m.attaque == Some(!attaquant))).into_iter()
            .filter(|(_, (k, m))| k + m >= 4 && m > k).map(|(nom, (kills, morts))| AgentBan { nom, attaquant, kills, morts }).collect();
        l.sort_by_key(|a| std::cmp::Reverse((a.morts - a.kills, a.morts)));
        l.truncate(5);
        l
    }).collect();
    out.sort_by_key(|a| std::cmp::Reverse((a.morts - a.kills, a.morts)));
    out
}

/// Duels contre chaque opérateur adverse : nom → (tes kills, tes morts)
pub fn duels<'a>(manches: impl Iterator<Item = &'a MancheLieux>) -> std::collections::BTreeMap<String, (u32, u32)> {
    let mut out = std::collections::BTreeMap::<String, (u32, u32)>::new();
    for l in manches.flat_map(|m| &m.lieux) {
        let Some(op) = &l.op else { continue };
        let d = out.entry(op.clone()).or_default();
        if l.kill {
            d.0 += 1;
        } else {
            d.1 += 1;
        }
    }
    out
}

pub struct Lieux {
    chemin: PathBuf,
    pub manches: Vec<MancheLieux>,
}

impl Lieux {
    pub fn ouvrir(dossier: &Path) -> Self {
        let chemin = dossier.join("lieux-r6.json");
        let manches = crate::secours::lire_json(&chemin);
        Lieux { chemin, manches }
    }

    pub fn connue(&self, partie: &str, manche: u32) -> bool {
        self.manches.iter().any(|m| m.partie == partie && m.manche == manche && m.faits.is_some() && m.lu >= LU)
    }

    /// Range une manche (même sans kill ni mort : elle ne sera pas relue). Vrai si elle est nouvelle.
    pub fn noter(&mut self, m: MancheLieux) -> bool {
        if self.connue(&m.partie, m.manche) {
            return false;
        }
        self.manches.retain(|a| a.partie != m.partie || a.manche != m.manche);
        self.manches.push(m);
        if self.manches.len() > MAX_MANCHES {
            self.manches.sort_by_key(|m| m.date_ms);
            self.manches.drain(..self.manches.len() - MAX_MANCHES);
        }
        true
    }

    pub fn sauver(&self) {
        crate::secours::ecrire_serre(&self.chemin, &self.manches);
    }
}

#[derive(Serialize, Debug, PartialEq)]
pub struct SiteDefendu {
    pub site: String,
    pub jouees: u32,
    pub gagnees: u32,
    /// Déjà gagné dans cette moitié de la partie : le jeu ne le propose plus (0 fois sur 39 parties ; un site perdu revient souvent)
    pub bloque: bool,
}

/// Résultats en défense sur une map, site par site. `suivante` : la partie en cours et le numéro de la manche à venir
pub fn sites_defendus(manches: &[MancheLieux], profil: &str, map: &str, suivante: (&str, u32)) -> Vec<SiteDefendu> {
    let moitie = |n: u32| n.saturating_sub(1) / 3;
    let mut l: Vec<SiteDefendu> = vec![];
    for m in manches.iter().filter(|m| m.attaque == Some(false) && m.map == map && m.profil == profil) {
        let (Some(site), Some(gagnee)) = (&m.site, m.faits.as_ref().and_then(|f| f.gagnee)) else { continue };
        let i = l.iter().position(|x| x.site == *site).unwrap_or_else(|| {
            l.push(SiteDefendu { site: site.clone(), jouees: 0, gagnees: 0, bloque: false });
            l.len() - 1
        });
        l[i].jouees += 1;
        l[i].gagnees += u32::from(gagnee);
        l[i].bloque |= gagnee && m.partie == suivante.0 && moitie(m.manche) == moitie(suivante.1);
    }
    l
}

/// Sites joués sur une map, par les deux équipes, le plus joué d'abord ; sans la partie en cours
pub fn sites_joues(manches: &[MancheLieux], map: &str, partie: &str) -> Vec<(String, u32)> {
    let mut n = std::collections::BTreeMap::<&String, u32>::new();
    for site in manches.iter().filter(|m| m.map == map && m.partie != partie).filter_map(|m| m.site.as_ref()) {
        *n.entry(site).or_default() += 1;
    }
    let mut l: Vec<_> = n.into_iter().map(|(site, n)| (site.clone(), n)).collect();
    l.sort_by_key(|x| std::cmp::Reverse(x.1));
    l
}

/// Sites relevés sur 225 manches classées : le site probable marche dès la première partie, avant que tes manches ne comptent
#[rustfmt::skip]
const SITES_RELEVES: &[(&str, &str, u32)] = &[
    ("Bank", "2F Executive Lounge<br/>2F CEO Office", 4),
    ("Bank", "B Lockers<br/>B CCTV Room", 2),
    ("Border", "2F Armory Lockers<br/>2F Archives", 14),
    ("Border", "1F Bathroom<br/>1F Tellers", 8),
    ("Border", "1F Ventilation Room<br/>1F Workshop", 2),
    ("Chalet", "2F Master Bedroom<br/>2F Office", 7),
    ("Chalet", "B Wine Cellar<br/>B Snowmobile Garage", 5),
    ("Chalet", "1F Bar<br/>1F Gaming Room", 1),
    ("Chalet", "1F Kitchen<br/>1F Dining Room", 1),
    ("Clubhouse", "B Church<br/>B Arsenal Room", 4),
    ("Clubhouse", "2F CCTV Room<br/>2F Cash Room", 3),
    ("Clubhouse", "2F Gym<br/>2F Bedroom", 2),
    ("Coastline", "1F Kitchen<br/>1F Service Entrance", 3),
    ("Coastline", "2F Hookah Lounge<br/>2F Billiards Room", 2),
    ("Consulate", "2F Consul Office<br/>2F Meeting Room", 13),
    ("Consulate", "B Cafeteria<br/>B Garage", 12),
    ("Consulate", "1F Exposition Room<br/>1F Piano Room", 1),
    ("Fortress", "2F Bathroom<br/>2F Commander's Office", 4),
    ("Fortress", "2F Dormitory<br/>2F Games Room", 2),
    ("Kafe", "3F Bar<br/>3F Cocktail Lounge", 5),
    ("Kafe", "1F Kitchen Service<br/>1F Kitchen Cooking", 4),
    ("Kafe", "2F Reading Room<br/>2F Fireplace Hall", 1),
    ("Kanal", "B1 Kayaks<br/>B1 Supply Room", 7),
    ("Kanal", "2F Server Room<br/>2F Radar Room", 6),
    ("Kanal", "1F Security Room<br/>1F Map Room", 2),
    ("Lair", "2F Master Office<br/>2F R6 Room", 5),
    ("Lair", "B Lab Support<br/>B Lab", 5),
    ("Lair", "1F Bunks<br/>1F Briefing", 1),
    ("Nighthaven Labs", "2F Command Center<br/>2F Servers", 16),
    ("Nighthaven Labs", "B Assembly<br/>B Tank", 7),
    ("Nighthaven Labs", "1F Kitchen<br/>1F Cafeteria", 5),
    ("Nighthaven Labs", "1F Storage<br/>1F Control Room", 1),
    ("Oregon", "2F Kids' Dorms<br/>2F Dorms Main Hall", 18),
    ("Oregon", "B Laundry Room<br/>B Supply Room", 12),
    ("Oregon", "1F Kitchen<br/>1F Dining Hall", 2),
    ("Outback", "2F Laundry<br/>2F Piano Room", 3),
    ("Outback", "2F Party Room<br/>2F Office", 1),
    ("Villa", "2F Aviator Room<br/>2F Games Room", 19),
    ("Villa", "2F Trophy Room<br/>2F Statuary Room", 8),
    ("Villa", "B Art Storage<br/>B Old Office", 7),
];

/// Les sites relevés, plus ceux de tes manches, le plus joué d'abord
pub fn sites_connus(manches: &[MancheLieux], map: &str, partie: &str) -> Vec<(String, u32)> {
    let mut l = sites_joues(manches, map, partie);
    for (_, site, n) in SITES_RELEVES.iter().filter(|x| x.0 == map) {
        match l.iter_mut().find(|x| x.0 == *site) {
            Some(x) => x.1 += n,
            None => l.push((site.to_string(), *n)),
        }
    }
    l.sort_by_key(|x| std::cmp::Reverse(x.1));
    l
}

/// Les sites de la manche à venir, pour le téléphone (mêmes règles que `sitesExclus`, `siteProbable` et `sitesAChoisir` du tableau en jeu)
#[derive(Serialize, Debug, PartialEq)]
pub struct ConseilSites {
    pub map: String,
    pub manche: u32,
    /// Ton camp à la manche à venir ; vide si on ne peut pas le savoir
    pub attaque: Option<bool>,
    /// Site que les adversaires vont sans doute défendre, et ceux que le jeu ne leur propose plus
    pub probable: Option<String>,
    pub exclus: Vec<String>,
    /// Tes meilleurs sites en défense
    pub a_prendre: Vec<SiteDefendu>,
}

pub fn conseil_sites(manches: &[MancheLieux], profil: &str, map: &str, partie: &str, manche: u32, attaque: Option<bool>) -> ConseilSites {
    let moitie = |n: u32| n.saturating_sub(1) / 3;
    let mut exclus: Vec<&String> = vec![];
    for m in manches.iter().filter(|m| m.partie == partie && m.manche < manche && moitie(m.manche) == moitie(manche) && m.attaque == Some(true)) {
        if let Some(site) = m.site.as_ref().filter(|s| m.faits.as_ref().is_some_and(|f| f.gagnee == Some(false)) && !exclus.contains(s)) {
            exclus.push(site);
        }
    }
    let joues = sites_connus(manches, map, partie);
    let probable = joues.iter().find(|x| !exclus.contains(&&x.0)).filter(|_| joues.iter().map(|x| x.1).sum::<u32>() >= 6).map(|x| nom_site(&x.0));
    let mut a_prendre = sites_defendus(manches, profil, map, (partie, manche));
    a_prendre.retain(|s| !s.bloque && s.jouees >= 3 && s.gagnees * 2 >= s.jouees);
    a_prendre.sort_by(|a, b| {
        let note = |s: &SiteDefendu| f64::from(s.gagnees + 1) / f64::from(s.jouees + 2);
        note(b).total_cmp(&note(a))
    });
    a_prendre.truncate(2);
    a_prendre.iter_mut().for_each(|s| s.site = nom_site(&s.site));
    ConseilSites { map: map.into(), manche, attaque, probable, exclus: exclus.into_iter().map(|s| nom_site(s)).collect(), a_prendre }
}

/// « 1F Kitchen<br/>1F Cafeteria » → « Kitchen · Cafeteria » ; l'étage reste si les deux bombes n'ont pas le même (`nomSite` de tracker.js)
fn nom_site(texte: &str) -> String {
    let l: Vec<(&str, &str)> = texte
        .split("<br/>")
        .map(|x| x.trim())
        .map(|x| x.split_once(' ').filter(|(e, _)| matches!(e.as_bytes(), [b'B' | b'S'] | [b'B' | b'S' | b'0'..=b'9', b'0'..=b'9' | b'F'])).map_or(("", x), |(e, n)| (e, n.trim())))
        .collect();
    let meme = l.iter().all(|x| x.0 == l[0].0);
    l.iter().map(|(e, n)| if meme || e.is_empty() { n.to_string() } else { format!("{e} {n}") }).collect::<Vec<_>>().join(" · ")
}

/// Une manche lue dans son replay, prête à être rangée
pub fn manche_lieux(flux: &[u8], m: &crate::replays_r6::Manche, bilan: Option<&crate::degats_r6::Bilan>, partie: &str, date_ms: u64) -> Option<MancheLieux> {
    manche_de_vue(&crate::degats_r6::vue(flux, m, bilan)?, m, bilan, partie, date_ms)
}

/// La même, quand la manche est déjà analysée
pub fn manche_de_vue(v: &crate::degats_r6::Vue, m: &crate::replays_r6::Manche, bilan: Option<&crate::degats_r6::Bilan>, partie: &str, date_ms: u64) -> Option<MancheLieux> {
    let moi = m.joueurs.iter().find(|j| Some(&j.pseudo) == m.moi.as_ref())?;
    Some(MancheLieux {
        partie: partie.into(),
        manche: m.manche,
        date_ms,
        map: m.map.clone()?,
        profil: crate::rencontres::cle(&moi.profil, &moi.pseudo),
        operateur: moi.operateur.clone().unwrap_or_default(),
        attaque: bilan.and_then(|b| b.attaque),
        site: m.mon_site(bilan.and_then(|b| b.attaque)).cloned(),
        lieux: lieux(v),
        faits: faits(v),
        mires: mires_des_autres(v),
        echanges: echanges_des_autres(v),
        armes: mes_armes(v),
        lu: LU,
    })
}

/// Où arrivent les attaquants (décimètres), relevé sur 224 manches : chaque lieu tient dans 10 m, deux lieux sont à 28 m au moins
#[rustfmt::skip]
const ARRIVEES: &[(&str, i32, i32, &str)] = &[
    ("Bank", -223, 374, "Jewelry Front"),
    ("Bank", -227, -340, "Alley Access"),
    ("Bank", -1327, 463, "Parking Front"),
    ("Border", 791, -1327, "Valley"),
    ("Border", 1476, -797, "East Vehicle Entrance"),
    ("Border", 268, -855, "West Vehicle Exit"),
    ("Chalet", -471, -161, "Lakeside"),
    ("Chalet", 483, -227, "Cliffside"),
    ("Chalet", 247, 506, "Campfire"),
    ("Clubhouse", -128, 680, "Warehouse"),
    ("Clubhouse", -1457, 763, "Shipping Dock"),
    ("Clubhouse", -658, 401, "Main Gate"),
    ("Clubhouse", -439, 1321, "Construction Site"),
    ("Coastline", 1030, 424, "Main Entrance"),
    ("Coastline", -9, 180, "Ruins"),
    ("Coastline", 214, 938, "Pool Side"),
    ("Consulate", -157, -268, "Police Line"),
    ("Consulate", 544, -252, "Riot Barricade"),
    ("Consulate", -348, 548, "Gas Station"),
    ("Consulate", 315, 593, "Parking"),
    ("Consulate", 472, 533, "Parking"),
    ("Fortress", -722, 434, "Garden"),
    ("Fortress", -441, 452, "Stable"),
    ("Fortress", -968, 1518, "Main Gate"),
    ("Kafe", -683, -165, "Christmas Market"),
    ("Kafe", -90, 464, "River Docks"),
    ("Kafe", 1, -505, "Park"),
    ("Kafe", -691, -24, "Christmas Market"),
    ("Kafe", -133, -501, "Park"),
    ("Kanal", -758, -1650, "Sailboats"),
    ("Kanal", 279, -881, "Construction Site"),
    ("Kanal", 285, -1021, "Construction Site"),
    ("Kanal", -1148, -875, "Floating Dock"),
    ("Lair", 596, -530, "Gate"),
    ("Lair", -64, 33, "Shooting Range"),
    ("Lair", 1194, -98, "Dock"),
    ("Lair", 505, 536, "Lift"),
    ("Nighthaven Labs", 404, -535, "Helipad"),
    ("Nighthaven Labs", 237, 505, "Park"),
    ("Nighthaven Labs", 209, -505, "Helipad"),
    ("Nighthaven Labs", -129, -106, "Generator"),
    ("Oregon", 402, -22, "Construction Site"),
    ("Oregon", 157, -726, "Street"),
    ("Oregon", -815, -523, "Junkyard"),
    ("Oregon", 322, -670, "Street"),
    ("Oregon", -775, -658, "Junkyard"),
    ("Outback", -101, 316, "Camping"),
    ("Outback", 632, -348, "Fuel Pumps"),
    ("Villa", 1141, 72, "Fountain"),
    ("Villa", 646, -758, "Ruins"),
    ("Villa", 517, -746, "Ruins"),
    ("Villa", 195, 90, "Main Road"),
];

/// Lieu d'arrivée d'un attaquant, d'après sa première position. Le nom écrit dans le replay est faux une fois sur dix
/// (choix changé au dernier moment) : il ne sert que pour une map pas encore relevée.
pub fn arrivee(map: Option<&str>, trajet: &[i32], ecrit: &str) -> Option<String> {
    let p = trajet.chunks_exact(5).find(|q| q[1] != 0 || q[2] != 0)?;
    // Un défenseur est déjà placé pendant la préparation ; un attaquant n'apparaît qu'après
    if p[0] <= 200 {
        return None;
    }
    let map = map?;
    if !ARRIVEES.iter().any(|a| a.0 == map) {
        return (!ecrit.is_empty() && ecrit != "RANDOM").then(|| ecrit.to_string());
    }
    let loin = |a: &(&str, i32, i32, &str)| (a.1 - p[1]).pow(2) + (a.2 - p[2]).pow(2);
    ARRIVEES.iter().filter(|a| a.0 == map).min_by_key(|a| loin(a)).filter(|a| loin(a) < 180 * 180).map(|a| a.3.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::degats_r6::{CoupPlace, MortPlace, Vue};

    fn vue() -> Vue {
        let j = |pseudo: &str, equipe, p: &[i32]| Trajet { pseudo: pseudo.into(), operateur: None, equipe, p: p.to_vec(), r: vec![], pv: vec![], f: vec![], a: vec![], b: vec![], armes: vec![] };
        let mort = |t: f64, tueur: &str, victime: &str| MortPlace { arme: None, recharge: false, par: None, t, tueur: tueur.into(), victime: victime.into(), headshot: false };
        Vue {
            v: 1, map: None, manche: 1, moi: Some("moi".into()), duree: 60, gagnee: None, chrono: vec![], gadgets: vec![], effets: vec![], coups: vec![],
            joueurs: vec![j("moi", 0, &[0, 1, 1, 0, 0, 100, 50, 60, 30, 0, 200, 70, 80, 30, 0]), j("ami", 0, &[0, 5, 5, 5, 0]), j("lui", 1, &[90, 10, 20, 30, 0]), j("loin", 1, &[0, 9, 9, 9, 0])],
            morts: vec![mort(10.0, "moi", "lui"), mort(10.0, "moi", "ami"), mort(12.0, "ami", "loin"), mort(20.0, "loin", "moi")],
        }
    }

    #[test]
    fn sites_de_la_manche_a_venir() {
        assert_eq!([nom_site("1F Kitchen<br/>1F Cafeteria"), nom_site("B1 Kayaks<br/>B1 Supply Room"), nom_site("B Lab<br/>B Lab Support"), nom_site("1F Bar<br/>2F Office"), nom_site("Big Room")],
            ["Kitchen · Cafeteria", "Kayaks · Supply Room", "Lab · Lab Support", "1F Bar · 2F Office", "Big Room"]);
        let m = |partie: &str, manche, site: &str, attaque, gagnee| MancheLieux { partie: partie.into(), manche, date_ms: 1, map: "Essai".into(), profil: "x".into(), operateur: "Ash".into(), attaque: Some(attaque), site: Some(site.into()), lieux: vec![], faits: Some(Faits { gagnee: Some(gagnee), ..Default::default() }), lu: LU, mires: Default::default(), echanges: Default::default(), armes: Default::default() };
        let mut l: Vec<_> = (1..=4).map(|i| m("vieille", i, "1F A<br/>1F B", false, true)).collect();
        l.extend([m("vieille", 5, "B C<br/>B D", true, true), m("vieille", 6, "B C<br/>B D", true, false), m("p", 1, "1F A<br/>1F B", true, false)]);
        let c = conseil_sites(&l, "x", "Essai", "p", 2, Some(true));
        assert_eq!((c.probable.as_deref(), c.exclus, c.a_prendre.len()), (Some("C · D"), vec!["A · B".to_string()], 1));
        // Moitié suivante : tout redevient possible ; map inconnue : rien
        assert_eq!(conseil_sites(&l, "x", "Essai", "p", 4, None).probable.as_deref(), Some("A · B"));
        let rien = conseil_sites(&l, "x", "Inconnue", "z", 1, None);
        assert!(rien.probable.is_none() && rien.exclus.is_empty() && rien.a_prendre.is_empty());
        // Sans aucune manche à toi, les sites relevés suffisent
        assert_eq!(conseil_sites(&[], "x", "Villa", "z", 1, None).probable.as_deref(), Some("Aviator Room · Games Room"));
        assert_eq!(sites_connus(&[], "Villa", "z").iter().map(|x| x.1).sum::<u32>(), 34);
    }

    #[test]
    fn lieu_d_arrivee() {
        let border = |t, x, y, ecrit| arrivee(Some("Border"), &[10, 0, 0, 0, 0, t, x, y, 49, 0], ecrit);
        // La position l'emporte sur le nom écrit ; trop loin de tout, ou déjà placé pendant la préparation : rien
        assert_eq!(border(432, 792, -1328, "East Vehicle Entrance").as_deref(), Some("Valley"));
        assert_eq!((border(432, 0, 0, "Valley"), border(10, 792, -1328, "Valley")), (None, None));
        let neuve = |ecrit| arrivee(Some("Nouvelle map"), &[432, 5, 5, 0, 0], ecrit);
        assert_eq!((neuve("Quai").as_deref(), neuve("RANDOM"), neuve("")), (Some("Quai"), None, None));
    }

    #[test]
    fn placement_de_la_mire() {
        // Moi à l'origine, lui à 10 m sur l'axe des x, tous deux debout et immobiles
        let j = |pseudo: &str, equipe, p: Vec<i32>, r: Vec<i32>| Trajet { pseudo: pseudo.into(), operateur: None, equipe, p, r, pv: vec![], f: vec![], a: vec![], b: vec![], armes: vec![] };
        let moi = j("moi", 0, vec![90, 1, 0, 0, 0, 110, 1, 0, 0, 0], vec![900, 3550, 0, 0, 920, 50, 0, 4, 1050, 0, 0, 4]);
        let lui = j("lui", 1, vec![90, 101, 0, 0, 180, 110, 101, 0, 0, 180], vec![900, 1800, 0, 0]);
        // 5° à droite, puis 5° à gauche : le regard passe par 0° sans faire le tour
        assert_eq!(mire(&moi, &lui, 9.0), Some((50, false)));
        assert_eq!(mire(&moi, &lui, 9.1).map(|x| x.0), Some(0));
        assert_eq!(mire(&moi, &lui, 9.2), Some((50, true)));
        // Lui accroupi : sa tête est 30 cm plus bas, 1,7° à 10 m
        assert_eq!(mire(&moi, &Trajet { r: vec![900, 1800, 0, 1], ..lui.clone() }, 9.1).map(|x| x.0), Some(17));
        let v = Vue {
            v: 1, map: None, manche: 1, moi: Some("moi".into()), duree: 20, gagnee: None, chrono: vec![], gadgets: vec![], effets: vec![],
            morts: vec![MortPlace { arme: None, recharge: false, par: None, t: 9.8, tueur: "moi".into(), victime: "lui".into(), headshot: true }],
            coups: vec![CoupPlace { par: None, t: 9.7, tireur: "moi".into(), victime: "lui".into(), degats: 50, tete: false }, CoupPlace { par: None, t: 9.8, tireur: "moi".into(), victime: "lui".into(), degats: 60, tete: true }],
            joueurs: vec![moi, lui],
        };
        assert_eq!((lieux(&v)[0].mire, lieux(&v)[0].vise), (Some(50), Some(true)));
        // Trois tirs : trop tôt, pile sur lui, pendant le duel ; et lui, arme connue mais aucune balle vers moi
        assert_eq!(lieux(&v)[0].balles, None);
        let mut w = v.clone();
        w.joueurs[0].f = vec![700, 0, 910, 0, 970, 0];
        w.joueurs[1].f = vec![100, 0];
        assert_eq!(lieux(&w)[0].balles, Some(2));
        // Une seule balle en pleine tête, puis le même kill après avoir tourné de 90°
        let mut x = v.clone();
        x.joueurs[0].f = vec![980, 0];
        x.coups.remove(0);
        assert_eq!((lieux(&x)[0].flick, lieux(&x)[0].seule), (None, true));
        assert_eq!(mon_exploit(&x).as_deref(), Some("Tir parfait"));
        x.joueurs[0].r = vec![900, 900, 0, 0, 945, 900, 0, 0, 970, 0, 0, 4, 1050, 0, 0, 4];
        assert_eq!((lieux(&x)[0].flick, lieux(&x)[0].seule), (Some(90), false));
        assert_eq!(mon_exploit(&x).as_deref(), Some("Flick 90°"));
        assert_eq!(mon_exploit(&v), None);
        w.moi = Some("spectateur".into());
        assert_eq!(echanges_des_autres(&w), vec![[2, 0]]);
        assert!(mires_des_autres(&v).is_empty());
        assert_eq!(mires_des_autres(&Vue { moi: Some("lui".into()), ..v }), vec![50]);
    }

    #[test]
    fn kills_et_morts_places() {
        let mut v = vue();
        v.joueurs[2].operateur = Some("Doc".into());
        let l = lieux(&v);
        // Le tir allié et le kill d'un ami ne comptent pas ; l'adversaire plus vu depuis 20 s n'a pas de position
        assert_eq!(l, [
            Lieu { kill: true, moi: [50, 60, 30], lui: Some([10, 20, 30]), headshot: false, t: 10, op: Some("Doc".into()), angle: None, mire: None, vise: None, balles: None, flick: None, seule: false, par: None, arme: None, sienne: None, recharge: false },
            Lieu { kill: false, moi: [70, 80, 30], lui: None, headshot: false, t: 20, op: None, angle: None, mire: None, vise: None, balles: None, flick: None, seule: false, par: None, arme: None, sienne: None, recharge: false },
        ]);
    }

    #[test]
    fn ma_mort_de_la_manche() {
        let l = |kill, lui| Lieu { kill, moi: [0; 3], lui, headshot: false, t: 0, op: None, angle: Some(120), mire: None, vise: None, balles: Some(0), flick: None, seule: false, par: None, arme: None, sienne: None, recharge: false };
        assert_eq!(ma_mort(&[l(true, None), l(false, Some([30, 40, 0]))]), Some(MaMort { distance: Some(5), angle: Some(120), balles: Some(0), arme: None, recharge: false }));
        assert_eq!(ma_mort(&[l(false, None)]).unwrap().distance, None);
        assert_eq!(ma_mort(&[l(true, None)]), None);
    }

    #[test]
    fn duels_par_operateur() {
        let l = |kill, op: Option<&str>| Lieu { kill, moi: [0; 3], lui: None, headshot: false, t: 0, op: op.map(Into::into), angle: None, mire: None, vise: None, balles: None, flick: None, seule: false, par: None, arme: None, sienne: None, recharge: false };
        let m = |lieux| MancheLieux { partie: "a".into(), manche: 1, date_ms: 1, map: "Bank".into(), profil: "x".into(), operateur: "Ash".into(), attaque: None, site: None, lieux, faits: None, mires: vec![], echanges: vec![], armes: vec![], lu: LU };
        let d = duels([m(vec![l(true, Some("Doc")), l(false, None)]), m(vec![l(false, Some("Doc")), l(false, Some("Mute"))])].iter());
        assert_eq!(d.into_iter().collect::<Vec<_>>(), [("Doc".to_string(), (1, 1)), ("Mute".to_string(), (0, 1))]);
    }

    #[test]
    fn regard_de_la_victime() {
        // Je suis à l'ouest et je regarde l'est (0°) ; lui aussi : il me tourne le dos
        let mut v = vue();
        v.joueurs = vec![Trajet { pseudo: "moi".into(), operateur: None, equipe: 0, p: vec![90, 10, 10, 0, 0], r: vec![], pv: vec![], f: vec![], a: vec![], b: vec![], armes: vec![] }, Trajet { pseudo: "lui".into(), operateur: None, equipe: 1, p: vec![90, 110, 10, 0, 0], r: vec![], pv: vec![], f: vec![], a: vec![], b: vec![], armes: vec![] }];
        v.morts.truncate(1);
        assert_eq!(lieux(&v)[0].angle, Some(180));
        v.joueurs[1].p[4] = 225;
        assert_eq!(lieux(&v)[0].angle, Some(45));
        // Je ne le visais pas (piège) ou son regard est inconnu : rien
        v.joueurs[0].p[4] = 90;
        assert_eq!(lieux(&v)[0].angle, None);
        v.joueurs[0].p[4] = 0;
        v.joueurs[1].p[4] = -1;
        assert_eq!(lieux(&v)[0].angle, None);
    }

    #[test]
    fn sites_en_defense() {
        let m = |partie: &str, site: Option<&str>, attaque, gagnee, map: &str| MancheLieux { partie: partie.into(), manche: 1, date_ms: 1, map: map.into(), profil: "x".into(), operateur: "Doc".into(), attaque: Some(attaque), site: site.map(String::from), lieux: vec![], faits: Some(Faits { gagnee, ..Default::default() }), mires: vec![], echanges: vec![], armes: vec![], lu: LU };
        let l = [m("a", Some("A"), false, Some(true), "Bank"), m("b", Some("A"), false, Some(false), "Bank"), m("b", Some("A"), true, Some(true), "Bank"), m("a", Some("B"), false, Some(true), "Bank"),
            m("a", None, false, Some(true), "Bank"), m("a", Some("B"), false, None, "Bank"), m("a", Some("B"), false, Some(true), "Lair")];
        let s = |site: &str, jouees, gagnees, bloque| SiteDefendu { site: site.into(), jouees, gagnees, bloque };
        // Perdu dans cette partie : toujours proposé ; gagné : plus dans cette moitié, puis de nouveau
        assert_eq!(sites_defendus(&l, "x", "Bank", ("b", 2)), vec![s("A", 2, 1, false), s("B", 1, 1, false)]);
        assert_eq!(sites_defendus(&l, "x", "Bank", ("a", 3)), vec![s("A", 2, 1, true), s("B", 1, 1, true)]);
        assert_eq!(sites_defendus(&l, "x", "Bank", ("a", 7)), vec![s("A", 2, 1, false), s("B", 1, 1, false)]);
        assert!(sites_defendus(&l, "y", "Bank", ("b", 2)).is_empty());
        // Toutes les manches de la map comptent, sauf celles de la partie en cours
        let joues: Vec<(String, u32)> = sites_joues(&l, "Bank", "?");
        assert!(joues.windows(2).all(|x| x[0].1 >= x[1].1) && joues.iter().map(|x| x.1).sum::<u32>() as usize == l.iter().filter(|m| m.map == "Bank" && m.site.is_some()).count());
        assert!(sites_joues(&l, "Bank", "a").iter().map(|x| x.1).sum::<u32>() < joues.iter().map(|x| x.1).sum());
    }

    #[test]
    fn une_manche_une_seule_fois() {
        let mut l = Lieux { chemin: PathBuf::new(), manches: vec![] };
        let m = MancheLieux { partie: "a".into(), manche: 1, date_ms: 1, map: "Bank".into(), profil: "x".into(), operateur: "Ash".into(), attaque: Some(true), site: None, lieux: vec![], faits: Some(Faits::default()), mires: vec![], echanges: vec![], armes: vec![], lu: LU };
        assert!(l.noter(m.clone()) && !l.noter(m.clone()) && l.noter(MancheLieux { manche: 2, ..m.clone() }));
        // Rangée par une ancienne version, sans ses faits : remplacée, pas doublée
        l.manches[0].faits = None;
        assert!(!l.connue("a", 1) && l.noter(m.clone()) && l.manches.len() == 2);
        // Rangée avant les opérateurs adverses : relue une fois, puis plus jamais
        l.manches[0].lu = 0;
        l.manches[1].lu = 0;
        assert!(l.noter(m.clone()) && !l.noter(m) && l.manches.len() == 2);
    }

    #[test]
    fn faits_de_la_manche() {
        let j = |pseudo: &str, equipe| Trajet { pseudo: pseudo.into(), operateur: None, equipe, p: vec![], r: vec![], pv: vec![], f: vec![], a: vec![], b: vec![], armes: vec![] };
        let mort = |t: f64, tueur: &str, victime: &str| MortPlace { arme: None, recharge: false, par: None, t, tueur: tueur.into(), victime: victime.into(), headshot: false };
        let v = |morts| Vue { joueurs: vec![j("moi", 0), j("ami", 0), j("x", 1), j("y", 1), j("z", 1)], morts, gagnee: Some(true), ..vue() };
        // y tue ami, je le venge et je finis seul contre trois
        let f = faits(&v(vec![mort(5.0, "y", "ami"), mort(12.0, "moi", "y"), mort(30.0, "moi", "x"), mort(31.0, "moi", "z")])).unwrap();
        assert_eq!(f, Faits { gagnee: Some(true), kills: 3, mort: false, premier: None, vengee: false, venges: 1, clutch: Some(3), avance: None, retard: None });
        // Je tombe en premier, vengé 8 s plus tard ; un tir allié ne compte pas
        let f = faits(&v(vec![mort(1.0, "moi", "ami"), mort(5.0, "x", "moi"), mort(13.0, "ami", "x")])).unwrap();
        assert_eq!((f.kills, f.mort, f.premier, f.vengee), (0, true, Some(false), true));
        // Trop tard pour une vengeance
        assert!(!faits(&v(vec![mort(5.0, "x", "moi"), mort(16.0, "ami", "x")])).unwrap().vengee);
        assert_eq!(faits(&v(vec![mort(5.0, "moi", "x")])).unwrap().premier, Some(true));
        // À cinq contre cinq : deux de retard, puis un d'avance ; l'équipe d'en face éliminée ne compte pas
        let noms = ["moi", "a", "b", "c", "d", "v", "w", "x", "y", "z"];
        let mut cinq = v(vec![mort(1.0, "x", "a"), mort(2.0, "x", "b"), mort(3.0, "moi", "x"), mort(4.0, "moi", "y"), mort(5.0, "moi", "z"), mort(6.0, "moi", "w"), mort(7.0, "moi", "v")]);
        cinq.joueurs = noms.iter().enumerate().map(|(i, p)| j(p, (i / 5) as u8)).collect();
        let f = faits(&cinq).unwrap();
        assert_eq!((f.avance, f.retard), (Some(2), Some(2)));
    }
}
