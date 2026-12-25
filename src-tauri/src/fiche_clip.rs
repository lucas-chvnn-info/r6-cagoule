// Fiche R6 d'un clip (JSON rangé à côté) : la recaler quand on connaît le vrai décalage, la suivre dans un montage.
use serde_json::{json, Value};

/// Pauses du chrono : (secondes de jeu écoulées, secondes réelles perdues)
pub type Pauses = Vec<(u32, f64)>;

pub fn reel(pauses: &[(u32, f64)], t: f64) -> f64 {
    t + pauses.iter().filter(|(e, _)| t > *e as f64).map(|(_, p)| p).sum::<f64>()
}

/// Chrono affiché et pauses d'une manche, d'après la manche rangée avec le clip (sauts du chrono et durée)
pub fn affichage(vue: &Value) -> Option<(Vec<(f64, u32)>, Pauses)> {
    let sauts: Vec<(u32, u32)> = vue["chrono"].as_array()?.iter().filter_map(|s| Some((s[0].as_u64()? as u32, s[1].as_u64()? as u32))).collect();
    let duree = vue["duree"].as_u64()? as u32;
    // Le passage à l'action coûte une seconde ; à la pose, le chrono disparaît
    let pauses: Pauses = sauts.iter().skip(1).filter(|s| s.1 > 45).map(|s| (s.0, 1.0)).collect();
    let mut out = Vec::new();
    for (i, &(e0, valeur)) in sauts.iter().enumerate() {
        let debut = if i == 0 { e0 as f64 } else { reel(&pauses, e0 as f64 + 0.01) - 0.01 };
        if i > 0 && valeur <= 45 {
            out.push((debut, crate::chrono_video::RIEN));
            return Some((out, pauses));
        }
        let fin = sauts.get(i + 1).map_or(duree, |s| s.0);
        out.extend((0..=fin.saturating_sub(e0).min(valeur)).map(|k| (debut + k as f64, valeur - k)));
    }
    out.push((reel(&pauses, duree as f64) + 1.5, crate::chrono_video::RIEN));
    (out.len() > 5).then_some((out, pauses))
}

/// Temps de jeu au début du clip dans une fiche faite avant le calage (retrouvé avec un kill si elle n'en a pas)
pub fn ancien_debut(fiche: &Value, vue: &Value) -> Option<f64> {
    fiche["debut"].as_f64().or_else(|| {
        let morts = vue["morts"].as_array()?;
        fiche["kills"].as_array()?.iter().find_map(|k| Some(morts.iter().find(|m| m["victime"] == k["victime"])?["t"].as_f64()? - k["t"].as_f64()?))
    })
}

/// Moment précis de la chute de chaque victime (KO compris) : tick du fil des kills et horloge du bilan
fn chute(fiche: &Value, victime: &Value) -> Option<f64> {
    let b = &fiche["bilan"];
    let tick = b["feed"].as_array()?.iter().find(|f| f[1] == *victime)?[0].as_u64()? as u32;
    let h: Vec<(u32, u32)> = b["horloge"].as_array()?.iter().filter_map(|x| Some((x[0].as_u64()? as u32, x[1].as_u64()? as u32))).collect();
    crate::degats_r6::ecoule_precis(&h, tick)
}

/// Avant la 1.41, une victime écrite deux fois dans le fil des kills était notée « à terre » puis tuée quelques secondes
/// plus tard, alors qu'elle était déjà morte. Le kill reprend sa vraie place dans la fiche et les repères.
/// Renvoie vrai si quelque chose a bougé ; la fiche est notée relue dans tous les cas.
pub fn corriger_morts(fiche: &mut Value, mut vue: Option<&mut Value>, reperes: &mut Vec<Repere>) -> bool {
    if fiche["morts"] == "etat" {
        return false;
    }
    fiche["morts"] = json!("etat");
    let moi = fiche["moi"].clone();
    let mut change = false;
    for i in 0..fiche["kills"].as_array().map_or(0, |k| k.len()) {
        let k = fiche["kills"][i].clone();
        if k["ko"] != true {
            continue;
        }
        change = true;
        fiche["kills"][i]["t"] = k["t_ko"].clone();
        fiche["kills"][i]["t_ko"] = Value::Null;
        fiche["kills"][i]["ko"] = json!(false);
        if let (Some(t), Some(m)) = (chute(fiche, &k["victime"]), vue.as_mut().and_then(|v| v["morts"].as_array_mut()).and_then(|l| l.iter_mut().find(|m| m["victime"] == k["victime"]))) {
            m["t"] = json!((t * 100.0).round() / 100.0);
        }
        let (genre, detail) = if k["tueur"] == moi { ("kill", &k["victime"]) } else if k["victime"] == moi { ("mort", &k["tueur"]) } else { continue };
        // Le repère « à terre » est au bon endroit : le kill le remplace
        let ko = reperes.iter().position(|r| genre == "kill" && r.1 == "ko" && *detail == r.2.as_str()).map(|p| reperes.remove(p).0);
        let Some(p) = reperes.iter().position(|r| r.1 == genre && *detail == r.2.as_str()) else {
            if let Some(t) = ko {
                reperes.push((t, genre.into(), k["victime"].as_str().unwrap_or_default().into()));
            }
            continue;
        };
        match ko.or(k["t_ko"].as_f64()) {
            Some(t) => reperes[p].0 = t,
            // Mort avant le début du clip
            None => {
                reperes.remove(p);
            }
        }
    }
    change
}

/// Repère d'un clip : (secondes, genre, détail)
pub type Repere = (f64, String, String);

/// Replace les kills, les coups, les gadgets et les repères d'une ancienne fiche.
/// `origine` : secondes réelles de la manche au début du clip, lues sur la vidéo.
pub fn recaler(fiche: &mut Value, vue: &Value, pauses: &Pauses, reperes: &mut [Repere], origine: f64, duree: f64) -> Option<()> {
    let avant = ancien_debut(fiche, vue)?;
    let place = |t: f64| reel(pauses, t) - origine;
    let dedans = |t: f64| (0.0..=duree).contains(&t).then(|| (t * 1000.0).round() / 1000.0);
    let moi = fiche["moi"].clone();
    let morts = vue["morts"].as_array().cloned().unwrap_or_default();
    let mut poses: Vec<(&str, Value, f64)> = Vec::new();
    for i in 0..fiche["kills"].as_array().map_or(0, |k| k.len()) {
        let k = fiche["kills"][i].clone();
        let ko = k["ko"].as_bool().unwrap_or(false);
        // Dans les anciennes vues, la mort est à la seconde près : au milieu de cette seconde
        let mort = morts.iter().find(|m| m["victime"] == k["victime"]).and_then(|m| m["t"].as_f64()).map(|t| if t.fract() == 0.0 { t + 0.5 } else { t });
        let chute = chute(fiche, &k["victime"]);
        let (t, t_ko) = if ko { (mort, chute) } else { (chute.or(mort), None) };
        if k["tueur"] == moi {
            if let Some(t) = t_ko {
                poses.push(("ko", k["victime"].clone(), place(t)));
            }
            if let Some(t) = t {
                poses.push(("kill", k["victime"].clone(), place(t)));
            }
        } else if let Some(t) = t.filter(|_| k["victime"] == moi) {
            poses.push(("mort", k["tueur"].clone(), place(t)));
        }
        fiche["kills"][i]["t"] = json!(t.and_then(|t| dedans(place(t))));
        fiche["kills"][i]["t_ko"] = json!(t_ko.and_then(|t| dedans(place(t))));
    }
    for liste in ["touches", "gadgets"] {
        for x in fiche[liste].as_array_mut().into_iter().flatten() {
            if let Some(t) = x["t"].as_f64() {
                x["t"] = json!(dedans(place(t + avant)));
            }
        }
    }
    // Un coup sorti du clip n'a plus de place sur la barre
    if let Some(l) = fiche["touches"].as_array_mut() {
        l.retain(|x| x["t"].is_f64());
    }
    for r in reperes.iter_mut() {
        let pose = poses.iter().filter(|p| p.0 == r.1 && p.1 == r.2.as_str()).map(|p| p.2).next();
        r.0 = pose.unwrap_or_else(|| place(r.0 + avant)).clamp(0.0, duree);
    }
    fiche["debut"] = json!(origine);
    fiche["pauses"] = json!(pauses);
    fiche["cale"] = json!(true);
    Some(())
}

/// Décale tous les moments d'une fiche (réglage à la main) ; la manche suit
pub fn decaler(fiche: &mut Value, dt: f64) {
    for liste in ["kills", "touches", "gadgets"] {
        for x in fiche[liste].as_array_mut().into_iter().flatten() {
            for cle in ["t", "t_ko"] {
                if let Some(t) = x[cle].as_f64() {
                    x[cle] = json!(((t + dt) * 1000.0).round() / 1000.0);
                }
            }
        }
    }
    if let Some(d) = fiche["debut"].as_f64() {
        fiche["debut"] = json!(d - dt);
    }
    // Réglé à la main : le calage automatique n'y touche plus
    fiche["cale"] = json!(true);
}

/// Fiche d'un montage : les moments gardés suivent la coupe. `place` : nouveau moment, None s'il est coupé ;
/// `debut` : secondes retirées au début quand un seul passage est gardé, None si le clip a été découpé.
pub fn monter(fiche: &mut Value, place: impl Fn(f64) -> Option<f64>, debut: Option<f64>) {
    for liste in ["kills", "touches", "gadgets"] {
        for x in fiche[liste].as_array_mut().into_iter().flatten() {
            for cle in ["t", "t_ko"] {
                if let Some(t) = x[cle].as_f64() {
                    x[cle] = json!(place(t));
                }
            }
        }
    }
    if let Some(l) = fiche["touches"].as_array_mut() {
        l.retain(|x| x["t"].is_f64());
    }
    match (debut, fiche["debut"].as_f64()) {
        (Some(d), Some(avant)) => fiche["debut"] = json!(avant + d),
        // Plusieurs passages : la manche ne peut plus suivre la vidéo
        _ => {
            fiche["debut"] = Value::Null;
            fiche["coupe"] = json!(true);
        }
    }
}

/// Où est un joueur au dixième de seconde `t` (dernier point vu depuis moins de 1,5 s), en décimètres
fn position(j: &Value, t: f64) -> Option<[f64; 3]> {
    let p = j["p"].as_array()?;
    let i = p.chunks_exact(5).rposition(|x| x[0].as_f64().is_some_and(|a| a <= t))? * 5;
    let v = |k: usize| p.get(i + k).and_then(|x| x.as_f64());
    // Entre deux points proches : au milieu du trajet, à sa vraie place
    let k = v(5).zip(v(0)).filter(|(b, a)| b > a && b - a <= 20.0).map_or(0.0, |(b, a)| (t - a) / (b - a));
    if k == 0.0 && t - v(0)? > 15.0 {
        return None;
    }
    let mix = |o: usize| Some(v(o)? + if k > 0.0 { (v(o + 5)? - v(o)?) * k } else { 0.0 });
    Some([mix(1)?, mix(2)?, mix(3)?])
}

/// L'essentiel d'un clip, pour sa tuile : score, têtes, armes, kill le plus loin (m), contre combien le clutch a été gagné,
/// et si le premier kill de la manche y est (null sans la manche).
/// Seulement tes kills visibles dans le clip.
pub fn resume(fiche: &Value, vue: Option<&Value>) -> Value {
    let moi = &fiche["moi"];
    let allie = |p: &Value| fiche["joueurs"].as_array().is_some_and(|l| l.iter().any(|j| j["pseudo"] == *p && j["camp"] == "allie"));
    let kills: Vec<&Value> = fiche["kills"].as_array().into_iter().flatten().filter(|k| k["tueur"] == *moi && (k["t"].is_f64() || k["t_ko"].is_f64()) && !allie(&k["victime"])).collect();
    let mut armes: Vec<&str> = Vec::new();
    let (mut loin, mut clutch, mut ouverture) = (None, None, None);
    if let (Some(joueurs), Some(morts)) = (vue.and_then(|v| v["joueurs"].as_array()), vue.and_then(|v| v["morts"].as_array())) {
        let joueur = |p: &Value| joueurs.iter().find(|j| j["pseudo"] == *p);
        let miens: Vec<&Value> = morts.iter().filter(|m| m["tueur"] == *moi && kills.iter().any(|k| k["victime"] == m["victime"])).collect();
        let premiere = morts.iter().filter(|m| m["t"].is_number()).min_by(|a, b| a["t"].as_f64().unwrap().total_cmp(&b["t"].as_f64().unwrap()));
        ouverture = Some(premiere.is_some_and(|p| miens.iter().any(|m| std::ptr::eq(*m, p))));
        for m in &miens {
            if let Some(a) = m["arme"].as_str().filter(|a| !armes.contains(a)) {
                armes.push(a);
            }
            let ou = |p: &Value| position(joueur(p)?, m["t"].as_f64()? * 10.0);
            if let (true, Some(a), Some(b)) = (m["par"].is_null(), ou(moi), ou(&m["victime"])) {
                let d = (a.iter().zip(b).map(|(x, y)| (x - y).powi(2)).sum::<f64>().sqrt() / 10.0).round() as u32;
                loin = loin.max(Some(d));
            }
        }
        // Clutch : manche gagnée après être resté seul, avec au moins un kill ensuite dans le clip
        if let Some(camp) = joueur(moi).map(|j| &j["equipe"]).filter(|_| fiche["gagnee"] == true && joueurs.len() == 10) {
            let mort = |j: &Value| morts.iter().find(|m| m["victime"] == j["pseudo"]).and_then(|m| m["t"].as_f64());
            let equipiers: Vec<_> = joueurs.iter().filter(|j| j["equipe"] == *camp && j["pseudo"] != *moi).map(mort).collect();
            if let Some(seul) = equipiers.into_iter().collect::<Option<Vec<f64>>>().map(|l| l.into_iter().fold(0.0, f64::max)) {
                let contre = joueurs.iter().filter(|j| j["equipe"] != *camp && mort(j).is_none_or(|t| t > seul)).count();
                let reste = joueur(moi).and_then(mort).is_none_or(|t| t > seul);
                if reste && contre > 0 && miens.iter().any(|m| m["t"].as_f64().is_some_and(|t| t > seul)) {
                    clutch = Some(contre);
                }
            }
        }
    }
    let tetes = kills.iter().filter(|k| k["headshot"] == true).count();
    json!({ "gagnee": fiche["gagnee"], "nous": fiche["nous"], "eux": fiche["eux"], "kills": kills.len(), "tetes": tetes, "armes": armes, "loin": loin, "clutch": clutch, "ouverture": ouverture, "site": fiche["site"] })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn exemple() -> (Value, Value) {
        let h: Vec<(u32, u32)> = (1..=120).map(|s| (s * 180, s)).collect();
        let fiche = json!({
            "moi": "Moi", "debut": 80.0,
            "kills": [
                { "tueur": "Moi", "victime": "A", "ko": false, "t": 10.0, "t_ko": null },
                { "tueur": "Moi", "victime": "B", "ko": true, "t": 25.0, "t_ko": 20.0 },
                { "tueur": "C", "victime": "Moi", "ko": false, "t": 39.0, "t_ko": null }
            ],
            "touches": [{ "t": 9.9, "degats": 40 }, { "t": 0.2, "degats": 5 }],
            "gadgets": [{ "t": null }, { "t": 5.0 }],
            "bilan": { "feed": [[90 * 180 + 90, "A"], [100 * 180 + 45, "B"], [119 * 180 + 18, "Moi"]], "horloge": h }
        });
        let vue = json!({ "duree": 120, "chrono": [[0, 45], [44, 180]], "morts": [{ "t": 90, "victime": "A" }, { "t": 105, "victime": "B" }, { "t": 119, "victime": "Moi" }] });
        (fiche, vue)
    }

    #[test]
    fn chrono_de_la_vue() {
        let (_, vue) = exemple();
        let (a, p) = affichage(&vue).unwrap();
        assert_eq!(p, vec![(44, 1.0)]);
        // 0:01 à 44 s, 3:00 une seconde plus tard, 2:59 encore une seconde après
        let v = |t: f64| a.iter().rev().find(|x| x.0 <= t).unwrap().1;
        assert_eq!((v(0.5), v(44.5), v(45.5), v(46.5), v(100.5)), (45, 1, 180, 179, 125));
        assert_eq!(v(123.0), crate::chrono_video::RIEN);
        assert!(a.windows(2).all(|w| w[0].0 < w[1].0));
    }

    #[test]
    fn morts_en_retard_remises() {
        let (mut f, mut vue) = exemple();
        let mut r: Vec<Repere> = vec![(10.0, "kill".into(), "A".into()), (20.0, "ko".into(), "B".into()), (25.0, "kill".into(), "B".into()), (39.0, "mort".into(), "C".into()), (7.0, "main".into(), "".into())];
        assert!(corriger_morts(&mut f, Some(&mut vue), &mut r));
        assert_eq!(r, vec![(10.0, "kill".into(), "A".into()), (20.0, "kill".into(), "B".into()), (39.0, "mort".into(), "C".into()), (7.0, "main".into(), "".into())]);
        assert_eq!((f["kills"][1]["t"].as_f64(), f["kills"][1]["ko"].as_bool(), f["kills"][1]["t_ko"].is_null()), (Some(20.0), Some(false), true));
        assert_eq!((vue["morts"][1]["t"].as_f64(), vue["morts"][0]["t"].as_f64()), (Some(100.25), Some(90.0)));
        // Une seule fois
        let avant = r.clone();
        assert!(!corriger_morts(&mut f, Some(&mut vue), &mut r) && r == avant);
        // Ma mort, et un kill tombé avant le début du clip
        let (mut f, _) = exemple();
        f["kills"][2]["ko"] = json!(true);
        f["kills"][2]["t_ko"] = json!(35.5);
        f["kills"][1]["t_ko"] = Value::Null;
        let mut r: Vec<Repere> = vec![(25.0, "kill".into(), "B".into()), (39.0, "mort".into(), "C".into())];
        assert!(corriger_morts(&mut f, None, &mut r));
        assert_eq!(r, vec![(35.5, "mort".into(), "C".into())]);
    }

    #[test]
    fn decalage_a_la_main() {
        let (mut f, _) = exemple();
        let avant = f.clone();
        decaler(&mut f, 0.4);
        assert_eq!((f["kills"][1]["t"].as_f64(), f["kills"][1]["t_ko"].as_f64(), f["debut"].as_f64()), (Some(25.4), Some(20.4), Some(79.6)));
        assert!(f["kills"][0]["t_ko"].is_null() && f["gadgets"][0]["t"].is_null());
        decaler(&mut f, -0.4);
        assert_eq!((&f["kills"], &f["touches"]), (&avant["kills"], &avant["touches"]));
    }

    #[test]
    fn anciens_reperes_replaces() {
        let (mut f, vue) = exemple();
        let (_, p) = affichage(&vue).unwrap();
        let mut r: Vec<Repere> = vec![(10.0, "kill".into(), "A".into()), (20.0, "ko".into(), "B".into()), (25.0, "kill".into(), "B".into()), (39.0, "mort".into(), "C".into())];
        // La vidéo commence en vrai à 78 s de la manche
        recaler(&mut f, &vue, &p, &mut r, 78.0, 60.0).unwrap();
        let t: Vec<f64> = r.iter().map(|x| (x.0 * 100.0).round() / 100.0).collect();
        assert_eq!(t, vec![13.5, 23.25, 28.5, 42.1]);
        assert_eq!((f["kills"][0]["t"].as_f64(), f["kills"][1]["t_ko"].as_f64()), (Some(13.5), Some(23.25)));
        assert_eq!((f["touches"][0]["t"].as_f64(), f["gadgets"][1]["t"].as_f64()), (Some(12.9), Some(8.0)));
        assert_eq!((f["debut"].as_f64(), f["cale"].as_bool()), (Some(78.0), Some(true)));
    }

    #[test]
    fn resume_pour_la_tuile() {
        let k = |a: &str, b: &str, t: Option<f64>, tete: bool| json!({ "tueur": a, "victime": b, "t": t, "t_ko": null, "headshot": tete });
        let mut f = json!({ "moi": "Moi", "gagnee": true, "nous": 3, "eux": 2, "joueurs": [{ "pseudo": "Ami1", "camp": "allie" }],
            "kills": [k("Moi", "E1", None, true), k("E3", "Ami4", Some(1.0), false), k("Moi", "E2", Some(5.0), true), k("Moi", "E3", Some(9.0), false)] });
        // Sans la manche : seulement ce que dit la fiche
        assert_eq!(resume(&f, None), json!({ "gagnee": true, "nous": 3, "eux": 2, "kills": 2, "tetes": 1, "armes": [], "loin": null, "clutch": null, "ouverture": null, "site": null }));
        f["site"] = json!("1F Bar<br/>1F Hall");
        assert_eq!(resume(&f, None)["site"], f["site"]);
        let j = |p: &str, e: u8, x: i32| json!({ "pseudo": p, "equipe": e, "p": [0, x, 0, 0, 0, 10, x, 0, 0, 0, 1000, x, 0, 0, 0] });
        let m = |t: f64, a: &str, b: &str, arme: &str| json!({ "t": t, "tueur": a, "victime": b, "arme": arme });
        let mut morts: Vec<Value> = (1..=3).map(|i| m(i as f64, "E1", &format!("Ami{i}"), "MP7")).collect();
        morts.extend([m(3.5, "Moi", "E1", "M870"), m(4.0, "E3", "Ami4", "MP7"), m(4.5, "Moi", "E2", "R4-C"), m(5.0, "Moi", "E3", "R4-C")]);
        let mut joueurs = vec![j("Moi", 0, 0), j("E1", 1, 900), j("E2", 1, 120), j("E3", 1, 284), j("E4", 1, 0), j("E5", 1, 0)];
        joueurs.extend((1..=4).map(|i| j(&format!("Ami{i}"), 0, 0)));
        let mut v = json!({ "joueurs": joueurs, "morts": morts });
        // À 4 s il reste seul contre E2 à E5 ; à 5 s le dernier point date de plus de 1,5 s : seul le premier kill a sa distance
        let r = resume(&f, Some(&v));
        assert_eq!((&r["armes"], r["loin"].as_u64(), r["clutch"].as_u64()), (&json!(["R4-C"]), None, Some(4)));
        for x in v["joueurs"].as_array_mut().unwrap() {
            let a = x["p"][1].clone();
            x["p"] = json!([0, a, 0, 0, 0, 40, a, 0, 0, 0, 55, a, 0, 0, 0]);
        }
        assert_eq!((resume(&f, Some(&v))["loin"].as_u64(), &r["ouverture"]), (Some(28), &json!(false)));
        // Son kill de 4,5 s devient la première mort de la manche ; celui de 0,5 s, avant le clip, ne compte pas
        v["morts"][5]["t"] = json!(0.8);
        assert_eq!(resume(&f, Some(&v))["ouverture"], json!(true));
        v["morts"][3]["t"] = json!(0.5);
        assert_eq!(resume(&f, Some(&v))["ouverture"], json!(false));
        (v["morts"][3]["t"], v["morts"][5]["t"]) = (json!(3.5), json!(4.5));
        f["gagnee"] = json!(false);
        assert!(resume(&f, Some(&v))["clutch"].is_null());
    }

    #[test]
    fn montage() {
        let (mut f, _) = exemple();
        // Un seul passage gardé, à partir de 8 s
        monter(&mut f, |t| (t >= 8.0).then_some(t - 8.0), Some(8.0));
        assert_eq!((f["kills"][0]["t"].as_f64(), f["debut"].as_f64()), (Some(2.0), Some(88.0)));
        assert_eq!(f["touches"].as_array().unwrap().len(), 1);
        monter(&mut f, Some, None);
        assert!(f["debut"].is_null() && f["coupe"] == true);
    }
}
