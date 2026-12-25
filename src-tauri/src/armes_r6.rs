// Nom des armes : le replay ne le dit pas, mais l'opérateur et son nombre de balles au départ (chargeur + réserve) suffisent
// presque toujours. Contrôlé sur 58 vraies manches ; deux armes au même compte sont nommées ensemble (« AUG A2 ou MP5K »).
use crate::degats_r6::Trajet;

type Compte = (u32, &'static str);

/// Opérateur → (balles au départ, arme)
const ARMES: &[(&str, &[Compte])] = &[
    ("Ace", &[(49, "M1014"), (113, "P9"), (181, "AK-12")]),
    ("Alibi", &[(46, "Bailiff 410"), (61, "Keratos .357"), (121, "ACS12"), (181, "Mx4 Storm")]),
    ("Amaru", &[(1, "Gonne-6"), (36, "ITA12S"), (57, "Supernova"), (113, "SMG-11"), (251, "G8A1")]),
    ("Aruni", &[(106, "PRB92"), (121, "Mk 14 EBR"), (181, "P10 Roni")]),
    ("Ash", &[(78, "M45 MEUSOC"), (121, "5.7 USG"), (151, "R4-C"), (181, "G36C")]),
    ("Azami", &[(64, "D-50"), (121, "ACS12"), (181, "9x19VSN")]),
    ("Bandit", &[(50, "M870"), (61, "Keratos .357"), (106, "P12"), (181, "MP7")]),
    ("Blackbeard", &[(141, "SR-25"), (221, "MK17 CQB"), (226, "MK17 CQB")]),
    ("Blitz", &[(106, "P12")]),
    ("Brava", &[(46, "Super Shorty"), (97, "USP40"), (141, "CAMRS"), (181, "Para-308")]),
    ("Buck", &[(36, "Skeleton Key"), (105, "Mk1 9mm"), (141, "CAMRS"), (181, "C8-SFW")]),
    ("Capitão", &[(1, "Gonne-6"), (106, "PRB92"), (141, "PMR90A2"), (181, "Para-308"), (301, "M249")]),
    ("Castle", &[(46, "Super Shorty"), (49, "M1014"), (78, "M45 MEUSOC"), (121, "5.7 USG"), (176, "UMP45")]),
    ("Caveira", &[(49, "SPAS-15"), (91, "Luison"), (181, "M12")]),
    ("Clash", &[(46, "Super Shorty"), (106, "P-10C"), (121, "SPSMG9")]),
    ("Deimos", &[(50, "M590A1"), (66, ".44 Vendetta"), (201, "AK-74M")]),
    ("Denari", &[(44, "Glaive-12"), (97, "P226 Mk 25"), (181, "FMG-9"), (201, "Scorpion Evo 3 A1")]),
    ("Doc", &[(46, "Bailiff 410"), (50, "SG-CQB"), (61, "LFP586"), (113, "P9"), (181, "MP5"), (201, "P90")]),
    ("Dokkaebi", &[(1, "Gonne-6"), (61, "BOSG.12.2"), (121, "Mk 14 EBR"), (131, "C75 Auto"), (111, "SMG-12"), (175, "XK23")]),
    ("Echo", &[(57, "Supernova"), (97, "P229"), (126, "Bearing 9"), (181, "MP5SD")]),
    ("Ela", &[(71, "FO-12"), (106, "RG15"), (201, "Scorpion Evo 3 A1")]),
    ("Fenrir", &[(61, "SASG-12"), (121, "5.7 USG"), (181, "MP7")]),
    ("Finka", &[(61, "SASG-12"), (81, "PMM"), (109, "GSh-18"), (181, "Spear .308"), (301, "6P41")]),
    ("Flores", &[(109, "GSh-18"), (141, "SR-25"), (176, "AR33"), (241, "T-95 LSW")]),
    ("Frost", &[(36, "ITA12S"), (49, "Super 90"), (105, "Mk1 9mm"), (171, "9mm C1")]),
    ("Fuze", &[(81, "PMM"), (109, "GSh-18"), (181, "AK-12"), (301, "6P41")]),
    ("Glaz", &[(1, "Gonne-6"), (81, "PMM"), (106, "OTs-03"), (126, "Bearing 9")]),
    ("Goyo", &[(97, "P229"), (121, "TCSG12"), (176, "Vector .45 ACP")]),
    ("Gridlock", &[(46, "Super Shorty"), (113, "SDP 9mm"), (181, "F90"), (241, "M249 SAW")]),
    ("Grim", &[(46, "Bailiff 410"), (50, "SG-CQB"), (97, "P229"), (181, "552 Commando")]),
    ("Hibana", &[(57, "Supernova"), (97, "P229"), (126, "Bearing 9"), (141, "PMR90A2"), (181, "Type-89")]),
    ("IQ", &[(106, "P12"), (181, "552 Commando ou AUG A2"), (251, "G8A1")]),
    ("Iana", &[(1, "Gonne-6"), (105, "Mk1 9mm"), (181, "ARX200 ou G36C")]),
    ("Jackal", &[(36, "ITA12S"), (57, "ITA12L"), (97, "USP40"), (176, "C7E"), (201, "PDW9")]),
    ("Jäger", &[(50, "M870"), (106, "P-10C ou P12"), (176, "416-C Carbine"), (192, "MBZ-19")]),
    ("Kaid", &[(61, "LFP586"), (71, ".44 Mag Semi-Auto"), (121, "TCSG12"), (187, "AUG A3")]),
    ("Kali", &[(36, "CSRX 300"), (51, "CSRX 300"), (97, "P226 Mk 25"), (121, "SPSMG9"), (131, "C75 Auto")]),
    ("Kapkan", &[(61, "SASG-12"), (81, "PMM"), (109, "GSh-18"), (181, "9x19VSN")]),
    ("Lesion", &[(46, "Super Shorty"), (55, "Six12 SD"), (101, "Q-929"), (181, "T-5 SMG")]),
    ("Lion", &[(50, "SG-CQB"), (61, "LFP586"), (113, "P9"), (161, "417"), (201, "V308")]),
    ("Maestro", &[(46, "Bailiff 410"), (61, "Keratos .357"), (121, "ACS12"), (241, "ALDA 5.56")]),
    ("Maverick", &[(73, "1911 TacOps"), (101, "AR-15.50"), (131, "C75 Auto"), (133, "Reaper Mk2"), (181, "M4")]),
    ("Melusi", &[(36, "ITA12S"), (49, "Super 90"), (106, "RG15"), (181, "MP5")]),
    ("Mira", &[(36, "ITA12S"), (57, "ITA12L"), (97, "USP40"), (176, "Vector .45 ACP")]),
    ("Montagne", &[(61, "LFP586"), (113, "P9")]),
    ("Mozzie", &[(46, "Super Shorty"), (113, "SDP 9mm"), (176, "Commando 9"), (181, "P10 Roni")]),
    ("Mute", &[(50, "M590A1"), (97, "P226 Mk 25"), (113, "SMG-11"), (181, "MP5K")]),
    ("Nomad", &[(71, ".44 Mag Semi-Auto"), (106, "PRB92"), (181, "ARX200"), (201, "AK-74M")]),
    ("Noor", &[(46, "Bailiff 410"), (73, "1911 TacOps"), (176, "Commando 9"), (241, "ALDA 5.56")]),
    ("Nøkk", &[(55, "Six12 SD"), (64, "D-50"), (121, "5.7 USG"), (141, "PMR90A2"), (181, "FMG-9")]),
    ("Oryx", &[(46, "Bailiff 410"), (50, "SPAS-12"), (97, "USP40"), (133, "Reaper Mk2"), (181, "T-5 SMG")]),
    ("Osa", &[(81, "PMM"), (181, "556XI"), (201, "PDW9")]),
    ("Pulse", &[(49, "M1014"), (78, "M45 MEUSOC"), (121, "5.7 USG"), (133, "Reaper Mk2"), (176, "UMP45")]),
    ("Ram", &[(105, "Mk1 9mm"), (151, "R4-C"), (301, "LMG-E")]),
    ("Rauora", &[(109, "GSh-18"), (133, "Reaper Mk2"), (161, "417"), (301, "M249"), (175, "XK23")]),
    ("Rook", &[(50, "SG-CQB"), (61, "LFP586"), (113, "P9"), (133, "Reaper Mk2"), (181, "MP5"), (201, "P90")]),
    ("Sens", &[(113, "SDP 9mm"), (161, "417"), (201, "POF-9"), (175, "XK23")]),
    ("Sentry", &[(46, "Super Shorty"), (50, "M870"), (121, "TCSG12"), (131, "C75 Auto"), (176, "Commando 9")]),
    ("Skopos", &[(97, "P229"), (155, "PCX-33")]),
    ("Sledge", &[(50, "M590A1"), (97, "P226 Mk 25"), (133, "Reaper Mk2"), (181, "L85A2")]),
    ("Smoke", &[(50, "M590A1"), (97, "P226 Mk 25"), (113, "SMG-11"), (181, "FMG-9")]),
    ("Solid Snake", &[(88, "Tacit .45"), (141, "PMR90A2"), (176, "F2")]),
    ("Solis", &[(57, "ITA12L"), (113, "SMG-11"), (201, "P90")]),
    ("Striker", &[(36, "ITA12S"), (121, "5.7 USG"), (141, "SR-25"), (181, "M4"), (301, "M249")]),
    ("Tachanka", &[(81, "PMM"), (109, "GSh-18"), (126, "Bearing 9"), (181, "9x19VSN"), (281, "DP27")]),
    ("Thatcher", &[(50, "M590A1"), (97, "P226 Mk 25"), (141, "PMR90A2"), (176, "AR33"), (181, "L85A2")]),
    ("Thermite", &[(36, "ITA12S"), (49, "M1014"), (78, "M45 MEUSOC"), (121, "5.7 USG"), (181, "556XI")]),
    ("Thorn", &[(50, "M870"), (73, "1911 TacOps"), (131, "C75 Auto"), (177, "UZK50GI")]),
    ("Thunderbird", &[(36, "ITA12S"), (49, "SPAS-15"), (101, "Q-929"), (126, "Bearing 9"), (181, "Spear .308"), (192, "MBZ-19")]),
    ("Tubarão", &[(97, "P226 Mk 25"), (101, "AR-15.50"), (181, "MPX")]),
    ("Twitch", &[(50, "SG-CQB"), (61, "LFP586"), (113, "P9"), (161, "417"), (176, "F2")]),
    ("Valkyrie", &[(44, "Glaive-12"), (50, "SPAS-12"), (64, "D-50"), (181, "MPX")]),
    ("Vigil", &[(61, "BOSG.12.2"), (131, "C75 Auto"), (181, "K1A"), (111, "SMG-12")]),
    ("Wamai", &[(46, "Super Shorty"), (61, "Keratos .357"), (106, "P12"), (181, "AUG A2 ou MP5K")]),
    ("Warden", &[(50, "M590A1"), (106, "P-10C"), (181, "MPX"), (192, "MBZ-19"), (111, "SMG-12")]),
    ("Ying", &[(55, "Six12"), (101, "Q-929"), (133, "Reaper Mk2"), (241, "T-95 LSW")]),
    ("Zero", &[(1, "Gonne-6"), (121, "5.7 USG"), (176, "SC3000K"), (181, "MP7")]),
    ("Zofia", &[(106, "RG15"), (181, "M762"), (301, "LMG-E")]),
];

/// Armes données à d'autres opérateurs au fil des saisons, reconnues à leur chargeur et à leur total : (chargeur, total, nom)
const AILLEURS: &[(u32, u32, &str)] = &[
    (3, 46, "Super Shorty"), (4, 44, "Glaive-12"), (5, 36, "ITA12S"), (23, 111, "SMG-12"), (26, 126, "Bearing 9"),
    (27, 131, "C75 Auto"), (34, 133, "Reaper Mk2"), (36, 175, "XK23"), (65, 192, "MBZ-19"),
];

pub fn nom(operateur: &str, chargeur: u32, reserve: u32) -> Option<&'static str> {
    let total = chargeur + reserve;
    let siennes = ARMES.iter().find(|a| a.0 == operateur).map_or(&[][..], |a| a.1);
    // Seul le chargeur sépare les deux fusils d'Iana
    if operateur == "Iana" && total == 181 {
        return Some(if chargeur <= 21 { "ARX200" } else { "G36C" });
    }
    siennes.iter().find(|a| a.0 == total).map(|a| a.1).or_else(|| AILLEURS.iter().find(|a| (a.0, a.1) == (chargeur, total)).map(|a| a.2))
}

/// Ces armes sont-elles à cet opérateur ? `balles` : (chargeur, total) de la principale puis de la secondaire, ou d'une arme seule.
/// Positif : oui ; nettement négatif : elles sont à un autre
pub fn accord(operateur: Option<&str>, balles: &[(u32, u32)]) -> f64 {
    let Some(siennes) = operateur.and_then(|o| ARMES.iter().find(|a| a.0 == o)) else { return 0.0 };
    let note = |b: &(u32, u32)| {
        if siennes.1.iter().any(|a| a.0 == b.1) {
            6.0
        } else if AILLEURS.iter().any(|a| (a.0, a.1) == *b) {
            2.0
        } else {
            -8.0
        }
    };
    match balles {
        [seule] if note(seule) < 0.0 => -20.0,
        // Blackbeard : son bouclier est monté sur le fusil, rangé seul lui aussi
        [_] => if bouclier(operateur) || operateur == Some("Blackbeard") { 6.0 } else { 0.0 },
        _ => balles.iter().map(note).sum(),
    }
}

/// Leur bouclier tient lieu d'arme principale : il n'a pas de balles
pub fn bouclier(operateur: Option<&str>) -> bool {
    matches!(operateur, Some("Montagne" | "Blitz" | "Clash" | "Fuze"))
}

/// Même nombre de balles : l'arme dont le modèle est chargé dans la manche (contrôlé sur 30 joueurs)
const MODELES: &[(&str, u64)] = &[("552 Commando", 0x37802cc95b), ("AUG A2", 0x37802cca72), ("MP5K", 0x37802ccdfa), ("P-10C", 0x37802cce97), ("P12", 0x37802ccec1)];

/// `autres` : les autres opérateurs de la manche. Si les deux modèles sont chargés, l'un d'eux peut être à quelqu'un d'autre.
pub fn departager(armes: Vec<Option<&'static str>>, autres: &[&str], charge: impl Fn(&[u8]) -> bool) -> Vec<Option<&'static str>> {
    let present = |nom: &str| MODELES.iter().find(|m| m.0 == nom).is_some_and(|m| charge(&[&[0x81, 0x32, 0xCD, 0x9D, 0, 0, 0, 0][..], &m.1.to_le_bytes()].concat()));
    let ailleurs = |nom: &str| ARMES.iter().any(|a| autres.contains(&a.0) && a.1.iter().any(|x| x.1.split(" ou ").any(|n| n == nom)));
    armes
        .into_iter()
        .map(|a| {
            let Some((x, y)) = a.and_then(|a| a.split_once(" ou ")) else { return a };
            match (present(x), present(y)) {
                (true, false) => Some(x),
                (false, true) => Some(y),
                (true, true) if ailleurs(x) && !ailleurs(y) => Some(y),
                (true, true) if ailleurs(y) && !ailleurs(x) => Some(x),
                _ => a,
            }
        })
        .collect()
}

/// Ses armes, principale puis secondaire, d'après ses balles au début de la manche. `b` : voir `Trajet::b`
pub fn armes(operateur: Option<&str>, b: &[i32]) -> Vec<Option<&'static str>> {
    let Some(op) = operateur.filter(|_| !b.is_empty()) else { return vec![] };
    let l: Vec<_> = (0..2).map(|k| b.chunks_exact(5).find(|x| x[1] == k).and_then(|x| nom(op, x[2] as u32, x[3] as u32))).collect();
    match l[..] {
        [None, None] => vec![],
        [None, x] if bouclier(operateur) && !b.chunks_exact(5).any(|x| x[1] == 0) => vec![Some("Bouclier"), x],
        _ => l,
    }
}

/// L'arme dont il se servait à `t` secondes : celle de son dernier tir s'il est récent, sinon celle qu'il a en main
pub fn arme_a(j: &Trajet, t: f64) -> Option<&'static str> {
    arme_lue(&j.armes, &j.f, &j.a, t)
}

fn arme_lue(armes: &[Option<&'static str>], f: &[i32], a: &[i32], t: f64) -> Option<&'static str> {
    let c = (t * 100.0).round() as i32;
    let tir = f.chunks_exact(2).take_while(|x| x[0] <= c + 10).last().filter(|x| c - x[0] <= 150).map(|x| x[1]);
    let main = || a.chunks_exact(2).take_while(|x| x[0] <= c).last().and_then(|x| (2..=3).contains(&x[1]).then(|| x[1] - 2));
    *armes.get(tir.or_else(main)? as usize)?
}

/// Rechargeait-il à `t` secondes ? Un rechargement marqué depuis plus de 8 s est resté bloqué (99 % durent moins de 20 s,
/// 9 sur 10 moins de 5 s) : il ne compte pas.
pub fn recharge_a(j: &Trajet, t: f64) -> bool {
    let c = (t * 100.0).round() as i32;
    (0..2).any(|k| {
        let mut debut = None;
        for x in j.b.chunks_exact(5).take_while(|x| x[0] <= c).filter(|x| x[1] == k) {
            debut = if x[4] == 1 { debut.or(Some(x[0])) } else { None };
        }
        debut.is_some_and(|d| c - d <= 800)
    })
}

/// Ajoute les armes à une manche rangée avec un clip avant la 1.74 (ses balles y sont, pas le nom des armes)
pub fn completer(vue: &mut serde_json::Value) {
    let nombres = |v: &serde_json::Value| -> Vec<i32> { v.as_array().map_or(vec![], |l| l.iter().filter_map(|x| x.as_i64().map(|x| x as i32)).collect()) };
    let mut lues = std::collections::HashMap::new();
    for j in vue["joueurs"].as_array_mut().into_iter().flatten().filter(|j| j["armes"].is_null()) {
        let l = armes(j["operateur"].as_str(), &nombres(&j["b"]));
        if !l.is_empty() {
            j["armes"] = serde_json::json!(l);
            lues.insert(j["pseudo"].as_str().unwrap_or_default().to_string(), (l, nombres(&j["f"]), nombres(&j["a"])));
        }
    }
    for m in vue["morts"].as_array_mut().into_iter().flatten().filter(|m| m["arme"].is_null() && m["par"].is_null()) {
        let nom = m["tueur"].as_str().and_then(|p| lues.get(p)).and_then(|(l, f, a)| arme_lue(l, f, a, m["t"].as_f64()?));
        if let Some(nom) = nom {
            m["arme"] = nom.into();
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn rechargement_bloque_ignore() {
        // Principale : recharge à 10 s, finie à 12 ; secondaire : marquée à 20 s, jamais finie
        let j = Trajet { b: vec![0, 0, 30, 90, 0, 1000, 0, 5, 90, 1, 1100, 0, 5, 90, 1, 1200, 0, 30, 65, 0, 2000, 1, 0, 24, 1], ..Default::default() };
        assert_eq!([9.0, 11.5, 12.5, 21.0, 28.0, 40.0].map(|t| recharge_a(&j, t)), [false, true, false, true, true, false]);
    }

    #[test]
    fn anciens_clips() {
        let mut v = serde_json::json!({ "joueurs": [{ "pseudo": "a", "operateur": "Doc", "b": [0, 0, 31, 150, 0, 0, 1, 5, 41, 0], "f": [900, 1, 1000, 0], "a": [0, 3] }, { "pseudo": "b", "operateur": "Ash" }],
            "morts": [{ "t": 9.0, "tueur": "a", "victime": "b" }, { "t": 10.0, "tueur": "a", "victime": "b" }, { "t": 20.0, "tueur": "a", "victime": "b" }, { "t": 10.0, "tueur": "a", "victime": "b", "par": "C4" }, { "t": 5.0, "tueur": "b", "victime": "a" }] });
        completer(&mut v);
        let l: Vec<_> = v["morts"].as_array().unwrap().iter().map(|m| m["arme"].as_str()).collect();
        assert_eq!(l, [Some("Bailiff 410"), Some("MP5"), Some("Bailiff 410"), None, None]);
        assert!(v["joueurs"][1]["armes"].is_null());
    }

    #[test]
    fn noms() {
        // Chargeur + 1 balle dans la chambre
        assert_eq!(nom("Jäger", 26, 150), Some("416-C Carbine"));
        assert_eq!((nom("Doc", 31, 150), nom("Doc", 51, 150)), (Some("MP5"), Some("P90")));
        assert_eq!((nom("Jäger", 65, 127), nom("Thermite", 5, 31)), (Some("MBZ-19"), Some("ITA12S")));
        assert_eq!(nom("Wamai", 31, 150), Some("AUG A2 ou MP5K"));
        assert_eq!((nom("Nomad", 1, 2), nom("Inconnu", 31, 150)), (None, None));
        assert_eq!((nom("Iana", 31, 150), nom("Iana", 21, 160)), (Some("G36C"), Some("ARX200")));
        assert_eq!((accord(Some("Doc"), &[(31, 181), (5, 46)]), accord(Some("Doc"), &[(26, 176), (9, 88)]), accord(None, &[])), (12.0, -16.0, 0.0));
        let aug = 0x37802cca72u64.to_le_bytes();
        let l = |op| armes(Some(op), &[0, 0, 31, 150, 0]);
        assert_eq!(departager(l("Wamai"), &[], |m| m[8..] == aug), [Some("AUG A2"), None]);
        assert_eq!(departager(l("IQ"), &[], |m| m[8..] != aug), [Some("552 Commando"), None]);
        // Les deux chargées : Grim a la 552, donc IQ a l'AUG ; avec Wamai en plus, impossible à dire
        assert_eq!(departager(l("IQ"), &["Grim"], |_| true), [Some("AUG A2"), None]);
        assert_eq!(departager(l("IQ"), &["Grim", "Wamai"], |_| true), [Some("552 Commando ou AUG A2"), None]);
        assert_eq!(departager(l("Wamai"), &[], |_| false), [Some("AUG A2 ou MP5K"), None]);
        for (o, _) in ARMES {
            assert!(crate::replays_r6::OPERATEURS.iter().any(|x| x.1 == *o), "{o}");
        }
        assert_eq!(armes(Some("Montagne"), &[0, 1, 17, 96, 0]), [Some("Bouclier"), Some("P9")]);
        assert!(armes(Some("Doc"), &[]).is_empty());
        assert_eq!(armes(Some("Doc"), &[0, 0, 31, 150, 0, 0, 1, 5, 41, 0, 90, 0, 3, 150, 1]), vec![Some("MP5"), Some("Bailiff 410")]);
    }
}
