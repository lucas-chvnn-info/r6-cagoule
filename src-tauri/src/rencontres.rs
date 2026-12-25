// Joueurs croisés dans Rainbow Six Siege : historique local (rencontres.json) tiré des replays.
// Pour chaque partie : le compte qui joue (tu peux en avoir plusieurs) et chaque autre joueur, avec ou contre toi.
// Sert à « Contre 3× · Avec 1× » et aux groupes (joueurs souvent dans la même équipe) de la fenêtre des dégâts.

use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::path::{Path, PathBuf};

/// Au-delà, les plus vieilles parties sont oubliées (~300 Ko de JSON)
const MAX_PARTIES: usize = 3000;
/// Parties dont le tableau des scores est gardé (~1 Ko chacune)
const MAX_SCORES: usize = 300;

#[derive(Serialize, Deserialize, Clone, Default)]
pub struct JoueurVu {
    /// Profil Ubisoft (ou « pseudo:… » si le replay ne le donne pas)
    pub profil: String,
    pub pseudo: String,
    /// Dans l'équipe du compte qui joue
    pub avec: bool,
}

#[derive(Serialize, Deserialize, Clone, Default)]
pub struct PartieVue {
    /// Dossier du match dans « MatchReplay »
    pub partie: String,
    pub date_ms: u64,
    /// Compte qui joue : profil et pseudo
    pub moi: String,
    pub moi_pseudo: String,
    pub joueurs: Vec<JoueurVu>,
    #[serde(default)]
    pub map: Option<String>,
    /// Mode de jeu (Manche::mode) ; absent des parties notées avant la 1.9
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub mode: Option<String>,
    /// Ton résultat (parties vues depuis la version 0.30 : les anciennes relues n'ont que les joueurs)
    #[serde(default)]
    pub resultat: Option<Resultat>,
}

#[derive(Serialize, Deserialize, Clone, Default, Debug, PartialEq)]
pub struct Resultat {
    pub manches: u32,
    pub nous: u32,
    pub eux: u32,
    pub kills: u32,
    pub morts: u32,
    pub assists: u32,
    pub degats: u32,
    pub score: Option<u32>,
    /// Opérateurs joués, dans l'ordre des manches
    pub operateurs: Vec<String>,
    /// Partie relue après coup : seulement le score final (dernier replay), pas les K/D/A ni les dégâts
    #[serde(default)]
    pub partiel: bool,
    /// Tes manches une par une (parties suivies depuis la version 0.33)
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub detail: Vec<MancheJouee>,
    /// Tableau des scores : les 10 joueurs, toi compris (parties suivies depuis la version 1.92)
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub scores: Vec<ScoreJoueur>,
}

/// Total d'un joueur sur la partie
#[derive(Serialize, Deserialize, Clone, Default, Debug, PartialEq)]
pub struct ScoreJoueur {
    pub profil: String,
    pub pseudo: String,
    /// Dans ton équipe
    pub avec: bool,
    pub kills: u32,
    pub morts: u32,
    pub assists: u32,
    pub degats: u32,
    pub tete: u32,
    /// Opérateurs joués, dans l'ordre, sans répétition
    pub ops: Vec<String>,
}

/// Une de tes manches : sert aux stats par opérateur et par camp
#[derive(Serialize, Deserialize, Clone, Default, Debug, PartialEq)]
pub struct MancheJouee {
    pub op: String,
    pub kills: u32,
    pub mort: bool,
    pub gagnee: Option<bool>,
    pub attaque: Option<bool>,
    /// Dégâts infligés (absent des manches notées avant la 1.17)
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub degats: Option<u32>,
    /// PV rendus à ton équipe, quand tu joues Doc
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub soins: Option<u32>,
}

#[derive(Serialize, Clone, Default, Debug, PartialEq)]
pub struct AutreCompte {
    pub pseudo: String,
    pub avec: u32,
    pub contre: u32,
}

/// Ce qu'on sait d'un joueur du lobby, hors partie en cours
#[derive(Serialize, Clone, Default, Debug, PartialEq)]
pub struct Resume {
    /// Parties avec / contre lui sur le compte qui joue
    pub avec: u32,
    pub contre: u32,
    /// Et sur tes autres comptes
    pub autres_comptes: Vec<AutreCompte>,
    /// Autres joueurs du lobby déjà vus dans la même équipe que lui : profil → nombre de parties
    pub ensemble: HashMap<String, u32>,
}

pub struct Rencontres {
    chemin: PathBuf,
    pub parties: Vec<PartieVue>,
}

pub fn cle(profil: &str, pseudo: &str) -> String {
    if profil.is_empty() {
        format!("pseudo:{}", pseudo.to_lowercase())
    } else {
        profil.to_lowercase()
    }
}

impl Rencontres {
    pub fn ouvrir(dossier: &Path) -> Self {
        let chemin = dossier.join("rencontres.json");
        let parties = crate::secours::lire_json(&chemin);
        Rencontres { chemin, parties }
    }

    /// Ajoute les joueurs d'une manche à sa partie (les remplaçants arrivés en cours de partie aussi). Vrai si changé.
    pub fn noter(&mut self, partie: &str, date_ms: u64, m: &crate::replays_r6::Manche) -> bool {
        let Some(moi) = m.moi.as_ref().and_then(|n| m.joueurs.iter().find(|j| &j.pseudo == n)) else { return false };
        let mien = cle(&moi.profil, &moi.pseudo);
        let joueurs: Vec<JoueurVu> = m
            .joueurs
            .iter()
            .filter(|j| j.pseudo != moi.pseudo && !j.pseudo.is_empty())
            .map(|j| JoueurVu { profil: cle(&j.profil, &j.pseudo), pseudo: j.pseudo.clone(), avec: j.equipe == moi.equipe })
            .collect();
        let pos = match self.parties.iter().position(|p| p.partie == partie) {
            Some(i) => i,
            None => {
                self.parties.push(PartieVue { partie: partie.into(), date_ms, moi: mien, moi_pseudo: moi.pseudo.clone(), joueurs: vec![], map: m.map.clone(), mode: None, resultat: None });
                if self.parties.len() > MAX_PARTIES {
                    self.parties.sort_by_key(|p| p.date_ms);
                    self.parties.drain(..self.parties.len() - MAX_PARTIES);
                }
                self.parties.iter().position(|p| p.partie == partie).unwrap_or(0)
            }
        };
        let p = &mut self.parties[pos];
        let mut change = p.joueurs.is_empty();
        if p.map.is_none() && m.map.is_some() {
            p.map = m.map.clone();
            change = true;
        }
        // « autre » : mode lu mais inconnu, pour ne pas relire le replay à chaque fois
        if p.mode.is_none() {
            p.mode = Some(m.mode().unwrap_or("autre").into());
            change = true;
        }
        for j in joueurs {
            if !p.joueurs.iter().any(|x| x.profil == j.profil) {
                p.joueurs.push(j);
                change = true;
            }
        }
        change
    }

    /// Ajoute une manche au résultat de la partie (manches lues dans l'ordre ; une manche déjà comptée est ignorée)
    pub fn noter_manche(&mut self, partie: &str, b: &crate::degats_r6::Bilan) {
        let Some(p) = self.parties.iter_mut().find(|p| p.partie == partie) else { return };
        let Some(moi) = b.joueurs.iter().find(|j| Some(&j.pseudo) == b.moi.as_ref()) else { return };
        let r = p.resultat.get_or_insert_with(Resultat::default);
        if r.partiel {
            *r = Resultat::default();
        }
        if b.manche <= r.manches {
            return;
        }
        // Kills de la manche d'après le compteur du jeu : il crédite celui qui a mis à terre, le fil des kills parfois celui qui achève
        let suivie = b.manche == r.manches + 1;
        let kills = moi.partie.and_then(|c| c.kills.checked_sub(r.kills)).filter(|k| suivie && *k <= 5).unwrap_or(moi.kills);
        r.manches = b.manche;
        (r.nous, r.eux) = (b.nous, b.eux);
        r.morts += u32::from(moi.mort);
        r.degats += moi.inflige;
        match moi.partie {
            Some(c) => (r.kills, r.assists, r.score) = (c.kills, c.assists, Some(c.score)),
            None => {
                r.kills += moi.kills;
                r.assists += moi.assists;
            }
        }
        r.operateurs.push(moi.operateur.clone().unwrap_or_default());
        r.detail.push(MancheJouee { op: moi.operateur.clone().unwrap_or_default(), kills, mort: moi.mort, gagnee: b.gagnee, attaque: b.attaque,
            degats: Some(moi.inflige), soins: (moi.soins > 0).then_some(moi.soins) });
        for j in b.joueurs.iter().filter(|j| !j.pseudo.is_empty()) {
            let profil = cle(&j.profil, &j.pseudo);
            // Un joueur qui quitte la partie garde son pseudo dans les replays suivants, mais plus son profil : c'est toujours lui
            let sans = |p: &str| p.starts_with("pseudo:");
            let connu = r.scores.iter().position(|s| s.profil == profil)
                .or_else(|| r.scores.iter().position(|s| (sans(&s.profil) || sans(&profil)) && s.pseudo.eq_ignore_ascii_case(&j.pseudo)));
            if let Some(s) = connu.map(|i| &mut r.scores[i]).filter(|s| sans(&s.profil)) {
                s.profil = profil.clone();
            }
            let i = connu.unwrap_or_else(|| {
                r.scores.push(ScoreJoueur { profil, pseudo: j.pseudo.clone(), avec: j.equipe == moi.equipe, ..Default::default() });
                r.scores.len() - 1
            });
            let s = &mut r.scores[i];
            s.morts += u32::from(j.mort);
            s.degats += j.inflige;
            s.tete += j.kills_tete;
            match j.partie {
                Some(c) => (s.kills, s.assists) = (c.kills, c.assists),
                None => {
                    s.kills += j.kills;
                    s.assists += j.assists;
                }
            }
            if let Some(op) = j.operateur.as_ref().filter(|o| !s.ops.contains(o)) {
                s.ops.push(op.clone());
            }
        }
        self.oublier_vieux_scores();
    }

    /// Parties sans tableau des scores parmi les plus récentes (au-delà, il serait oublié), la plus récente d'abord
    pub fn sans_scores(&self) -> Vec<String> {
        let mut l: Vec<&PartieVue> = self.parties.iter().collect();
        l.sort_by_key(|p| std::cmp::Reverse(p.date_ms));
        l.into_iter().take(MAX_SCORES).filter(|p| p.resultat.as_ref().is_none_or(|r| r.scores.is_empty())).map(|p| p.partie.clone()).collect()
    }

    /// Complète une partie d'après ses manches relues après coup : son tableau des scores, et tout ton résultat si seul le score
    /// final était connu. Rien ne change s'il manque une manche ou si le score final n'est pas celui déjà noté.
    pub fn completer(&mut self, partie: &str, bilans: &[crate::degats_r6::Bilan]) -> bool {
        let Some(i) = self.parties.iter().position(|p| p.partie == partie) else { return false };
        if bilans.is_empty() || bilans.iter().enumerate().any(|(n, b)| b.manche != n as u32 + 1) {
            return false;
        }
        let mut essai = Rencontres { chemin: PathBuf::new(), parties: vec![PartieVue { resultat: None, ..self.parties[i].clone() }] };
        bilans.iter().for_each(|b| essai.noter_manche(partie, b));
        let Some(neuf) = essai.parties.pop().and_then(|p| p.resultat).filter(|r| r.manches as usize == bilans.len() && r.detail.len() == bilans.len()) else { return false };
        match &mut self.parties[i].resultat {
            Some(r) if (r.nous, r.eux) != (neuf.nous, neuf.eux) => return false,
            // Suivie en direct : tes chiffres restent ceux du moment
            Some(r) if !r.partiel => r.scores = neuf.scores,
            r => *r = Some(neuf),
        }
        true
    }

    fn oublier_vieux_scores(&mut self) {
        let mut l: Vec<&mut PartieVue> = self.parties.iter_mut().filter(|p| p.resultat.as_ref().is_some_and(|r| !r.scores.is_empty())).collect();
        if l.len() > MAX_SCORES {
            l.sort_by_key(|p| std::cmp::Reverse(p.date_ms));
            for r in l.into_iter().skip(MAX_SCORES).filter_map(|p| p.resultat.as_mut()) {
                r.scores = Vec::new();
            }
        }
    }

    /// Score final d'une partie relue après coup, d'après l'en-tête de son dernier replay
    pub fn noter_score_final(&mut self, partie: &str, m: &crate::replays_r6::Manche) -> bool {
        let Some(p) = self.parties.iter_mut().find(|p| p.partie == partie) else { return false };
        let Some(i) = m.mon_equipe_entete.map(|e| e as usize & 1) else { return false };
        if p.resultat.is_some() {
            return false;
        }
        p.resultat = Some(Resultat { manches: m.manche, nous: m.scores[i], eux: m.scores[1 - i], partiel: true, ..Default::default() });
        if p.map.is_none() {
            p.map = m.map.clone();
        }
        true
    }

    pub fn sauver(&self) {
        crate::secours::ecrire_serre(&self.chemin, &self.parties);
    }

    /// Ce qu'on sait de chaque joueur du lobby (`profils`), hors partie en cours, vu du compte `mien`
    pub fn resume(&self, partie_actuelle: &str, mien: &str, profils: &[String]) -> HashMap<String, Resume> {
        let mut out: HashMap<String, Resume> = profils.iter().map(|p| (p.clone(), Resume::default())).collect();
        for partie in self.parties.iter().filter(|p| p.partie != partie_actuelle) {
            // Équipe de chaque joueur dans cette partie : true = celle du compte qui jouait (lui compris)
            let cote = |profil: &str| -> Option<bool> {
                if profil == partie.moi {
                    Some(true)
                } else {
                    partie.joueurs.iter().find(|j| j.profil == profil).map(|j| j.avec)
                }
            };
            for p in profils {
                let Some(c) = cote(p) else { continue };
                let r = out.get_mut(p).unwrap();
                if p != mien {
                    if partie.moi == mien {
                        if c {
                            r.avec += 1;
                        } else {
                            r.contre += 1;
                        }
                    } else if partie.moi != *p {
                        let autre = match r.autres_comptes.iter_mut().find(|a| a.pseudo == partie.moi_pseudo) {
                            Some(a) => a,
                            None => {
                                r.autres_comptes.push(AutreCompte { pseudo: partie.moi_pseudo.clone(), avec: 0, contre: 0 });
                                r.autres_comptes.last_mut().unwrap()
                            }
                        };
                        if c {
                            autre.avec += 1;
                        } else {
                            autre.contre += 1;
                        }
                    }
                }
                for q in profils.iter().filter(|q| *q != p) {
                    if cote(q) == Some(c) {
                        *r.ensemble.entry(q.clone()).or_default() += 1;
                    }
                }
            }
        }
        out
    }
}

/// Un de tes comptes R6 (celui qui enregistrait les replays)
#[derive(Serialize, Clone, Debug)]
pub struct Compte {
    pub profil: String,
    pub pseudo: String,
    pub parties: u32,
    pub derniere_ms: u64,
}

impl Rencontres {
    /// Tes comptes, le plus récemment joué d'abord
    pub fn comptes(&self) -> Vec<Compte> {
        let mut out: Vec<Compte> = Vec::new();
        for p in &self.parties {
            match out.iter_mut().find(|c| c.profil == p.moi) {
                Some(c) => {
                    c.parties += 1;
                    if p.date_ms >= c.derniere_ms {
                        (c.derniere_ms, c.pseudo) = (p.date_ms, p.moi_pseudo.clone());
                    }
                }
                None => out.push(Compte { profil: p.moi.clone(), pseudo: p.moi_pseudo.clone(), parties: 1, derniere_ms: p.date_ms }),
            }
        }
        out.sort_by_key(|c| std::cmp::Reverse(c.derniere_ms));
        out
    }

    /// Parties d'un profil : les tiennes (si c'est un de tes comptes) ou celles où tu l'as croisé, les plus récentes d'abord
    pub fn parties_de(&self, profil: &str, max: usize) -> Vec<PartieVue> {
        let profil = profil.to_lowercase();
        let mut l: Vec<PartieVue> = self.parties.iter().filter(|p| p.moi == profil || p.joueurs.iter().any(|j| j.profil == profil)).cloned().collect();
        l.sort_by_key(|p| std::cmp::Reverse(p.date_ms));
        l.truncate(max);
        l
    }
}

/// Un coéquipier avec qui tu as joué plusieurs fois (tous tes comptes confondus)
#[derive(Serialize, Clone, Debug, PartialEq)]
pub struct Duo {
    pub profil: String,
    pub pseudo: String,
    /// Parties ensemble, et celles dont on connaît le score
    pub parties: u32,
    pub jouees: u32,
    pub victoires: u32,
    /// Tes kills / morts avec lui (parties suivies en entier)
    pub kills: u32,
    pub morts: u32,
    pub derniere_ms: u64,
}

/// Tes duos et, pour comparer, ton taux de victoire sur toutes tes parties
#[derive(Serialize, Clone, Debug, Default)]
pub struct Duos {
    pub duos: Vec<Duo>,
    pub jouees: u32,
    pub victoires: u32,
}

impl Rencontres {
    /// Coéquipiers vus au moins `min` fois avec un score connu, le meilleur taux de victoire d'abord
    pub fn duos(&self, min: u32) -> Duos {
        let mes_comptes: std::collections::HashSet<&str> = self.parties.iter().map(|p| p.moi.as_str()).collect();
        let mut out = Duos::default();
        let mut tous: HashMap<&str, Duo> = HashMap::new();
        for partie in &self.parties {
            let r = partie.resultat.as_ref();
            let gagnee = r.is_some_and(|r| r.nous > r.eux);
            if r.is_some() {
                out.jouees += 1;
                out.victoires += gagnee as u32;
            }
            for j in partie.joueurs.iter().filter(|j| j.avec && !mes_comptes.contains(j.profil.as_str())) {
                let d = tous.entry(j.profil.as_str()).or_insert_with(|| Duo {
                    profil: j.profil.clone(),
                    pseudo: j.pseudo.clone(),
                    parties: 0,
                    jouees: 0,
                    victoires: 0,
                    kills: 0,
                    morts: 0,
                    derniere_ms: 0,
                });
                d.parties += 1;
                if partie.date_ms >= d.derniere_ms {
                    (d.derniere_ms, d.pseudo) = (partie.date_ms, j.pseudo.clone());
                }
                if let Some(r) = r {
                    d.jouees += 1;
                    d.victoires += gagnee as u32;
                    if !r.partiel {
                        d.kills += r.kills;
                        d.morts += r.morts;
                    }
                }
            }
        }
        let taux = |d: &Duo| d.victoires as f64 / d.jouees.max(1) as f64;
        out.duos = tous.into_values().filter(|d| d.jouees >= min).collect();
        out.duos.sort_by(|a, b| taux(b).total_cmp(&taux(a)).then(b.jouees.cmp(&a.jouees)));
        out
    }
}

/// Tes chiffres sur une map, un opérateur ou un camp
#[derive(Serialize, Clone, Debug, Default, PartialEq)]
pub struct Ligne {
    pub nom: String,
    /// Parties (maps) ou manches (opérateurs, camps) jouées, celles dont on connaît l'issue, et les gagnées
    pub jouees: u32,
    pub connues: u32,
    pub gagnees: u32,
    /// Kills et morts, et sur combien de manches ils portent
    pub kills: u32,
    pub morts: u32,
    pub manches: u32,
}

/// Tes stats d'après les parties suivies par l'app, pour un compte
#[derive(Serialize, Clone, Debug, Default)]
pub struct BilanCompte {
    pub maps: Vec<Ligne>,
    pub operateurs: Vec<Ligne>,
    pub attaque: Ligne,
    pub defense: Ligne,
    /// Issue des dernières parties, de la plus ancienne à la plus récente
    pub forme: Vec<bool>,
    pub parties: u32,
}

impl Rencontres {
    pub fn bilan_compte(&self, profil: &str) -> BilanCompte {
        let profil = profil.to_lowercase();
        let mut parties: Vec<&PartieVue> = self.parties.iter().filter(|p| p.moi == profil && p.resultat.is_some()).collect();
        parties.sort_by_key(|p| p.date_ms);
        let (mut maps, mut ops): (HashMap<String, Ligne>, HashMap<String, Ligne>) = Default::default();
        let mut out = BilanCompte { parties: parties.len() as u32, ..Default::default() };
        for p in parties {
            let r = p.resultat.as_ref().unwrap();
            // Égalité (partie quittée ou replay manquant) : l'issue n'est pas connue
            let issue = (r.nous != r.eux).then_some(r.nous > r.eux);
            out.forme.extend(issue);
            if let Some(map) = &p.map {
                let l = maps.entry(map.clone()).or_default();
                l.jouees += 1;
                l.connues += u32::from(issue.is_some());
                l.gagnees += u32::from(issue == Some(true));
                if !r.partiel {
                    (l.kills, l.morts, l.manches) = (l.kills + r.kills, l.morts + r.morts, l.manches + r.operateurs.len() as u32);
                }
            }
            for (i, op) in r.operateurs.iter().enumerate() {
                // Le détail des manches n'existe que pour les parties suivies depuis la 0.33
                let d = r.detail.get(i).filter(|d| &d.op == op && r.detail.len() == r.operateurs.len());
                let ajouter = |l: &mut Ligne| {
                    l.jouees += 1;
                    if let Some(d) = d {
                        l.manches += 1;
                        l.kills += d.kills;
                        l.morts += u32::from(d.mort);
                        l.connues += u32::from(d.gagnee.is_some());
                        l.gagnees += u32::from(d.gagnee == Some(true));
                    }
                };
                if !op.is_empty() {
                    ajouter(ops.entry(op.clone()).or_default());
                }
                match d.and_then(|d| d.attaque) {
                    Some(true) => ajouter(&mut out.attaque),
                    Some(false) => ajouter(&mut out.defense),
                    None => {}
                }
            }
        }
        let ranger = |m: HashMap<String, Ligne>| {
            let mut l: Vec<Ligne> = m.into_iter().map(|(nom, l)| Ligne { nom, ..l }).collect();
            l.sort_by(|a, b| b.jouees.cmp(&a.jouees).then(a.nom.cmp(&b.nom)));
            l
        };
        (out.maps, out.operateurs) = (ranger(maps), ranger(ops));
        let trop = out.forme.len().saturating_sub(20);
        out.forme.drain(..trop);
        out
    }

    /// Tes parties suivies depuis `depuis_ms`, la plus récente d'abord (bilan de la session à l'accueil)
    pub fn parties_depuis(&self, depuis_ms: u64) -> Vec<PartieVue> {
        let mut l: Vec<PartieVue> = self.parties.iter().filter(|p| p.date_ms >= depuis_ms && p.resultat.is_some()).cloned().collect();
        l.sort_by_key(|p| std::cmp::Reverse(p.date_ms));
        l.truncate(40);
        l
    }

    /// Tes maps, la pire d'abord, et le profil du compte concerné (celui de la dernière partie). Même calcul que le coach (ui/coach.js).
    pub fn maps_a_bannir(&self) -> (String, Bans) {
        let Some(derniere) = self.parties.iter().max_by_key(|p| p.date_ms) else { return Default::default() };
        let mut maps = HashMap::<&str, (u32, u32)>::new();
        for p in self.parties.iter().filter(|p| p.moi == derniere.moi) {
            if let (Some(map), Some(r)) = (p.map.as_deref(), p.resultat.as_ref().filter(|r| r.nous != r.eux)) {
                let x = maps.entry(map).or_default();
                (x.0, x.1) = (x.0 + u32::from(r.nous > r.eux), x.1 + 1);
            }
        }
        let (g, n) = maps.values().fold((0, 0), |t, x| (t.0 + x.0, t.1 + x.1));
        let moyenne = f64::from(g) / f64::from(n.max(1));
        let mut maps: Vec<MapBan> = maps.into_iter().map(|(nom, (gagnees, jouees))| {
            let note = (100.0 * (f64::from(gagnees) + 4.0 * moyenne) / f64::from(jouees + 4)).round() as u32;
            MapBan { nom: nom.into(), gagnees, jouees, note }
        }).collect();
        maps.sort_by(|a, b| a.note.cmp(&b.note).then(b.jouees.cmp(&a.jouees)).then(a.nom.cmp(&b.nom)));
        (derniere.moi.clone(), Bans { compte: derniere.moi_pseudo.clone(), maps, agents: vec![] })
    }

    /// Dernière session (moins de 3 h entre deux débuts de partie), la plus récente d'abord, tous comptes confondus.
    /// Même découpage que l'accueil (derniereSession, ui/accueil.js) et mêmes totaux : une partie relue après coup ne compte pas dans le KD.
    pub fn derniere_session(&self) -> Session {
        let (mut s, mut avant) = (Session::default(), None::<u64>);
        for p in self.parties_depuis(0) {
            if avant.is_some_and(|a| a - p.date_ms > 3 * 3_600_000) {
                break;
            }
            avant = Some(p.date_ms);
            let Some(r) = p.resultat else { continue };
            s.gagnees += u32::from(r.nous > r.eux);
            s.perdues += u32::from(r.nous < r.eux);
            if !r.partiel {
                s.kills += r.kills;
                s.morts += r.morts;
            }
            let meilleur = r.scores.iter().max_by_key(|j| (j.kills, j.degats, std::cmp::Reverse(j.morts)));
            let mvp = meilleur.is_some_and(|j| j.kills > 0 && j.profil == p.moi);
            s.parties.push(PartieSession { date_ms: p.date_ms, compte: p.moi_pseudo, map: p.map, mode: p.mode, nous: r.nous, eux: r.eux, score: (!r.partiel).then_some((r.kills, r.morts, r.assists)), mvp });
        }
        s
    }
}

/// Pour la phase de bans, sur le téléphone : tes maps, la pire d'abord, et les agents adverses qui gagnent leurs duels contre toi
#[derive(Serialize, Default, Debug, PartialEq)]
pub struct Bans {
    /// Compte de ta dernière partie : le bilan ne porte que sur lui
    pub compte: String,
    pub maps: Vec<MapBan>,
    pub agents: Vec<crate::lieux_r6::AgentBan>,
}
#[derive(Serialize, Debug, PartialEq)]
pub struct MapBan {
    pub nom: String,
    pub gagnees: u32,
    pub jouees: u32,
    /// Part de victoires en %, ramenée vers ta moyenne quand il y a peu de parties : 0 sur 1 ne passe pas devant 1 sur 6
    pub note: u32,
}

/// Bilan de la dernière session, pour le téléphone
#[derive(Serialize, Default, Debug, PartialEq)]
pub struct Session {
    pub gagnees: u32,
    pub perdues: u32,
    pub kills: u32,
    pub morts: u32,
    pub parties: Vec<PartieSession>,
}
#[derive(Serialize, Debug, PartialEq)]
pub struct PartieSession {
    pub date_ms: u64,
    pub compte: String,
    pub map: Option<String>,
    pub mode: Option<String>,
    pub nous: u32,
    pub eux: u32,
    /// Kills, morts, assists ; absent d'une partie relue après coup
    pub score: Option<(u32, u32, u32)>,
    pub mvp: bool,
}

/// Parties des dossiers « MatchReplay » à relire : pas encore dans l'historique, ou sans résultat, ou sans mode de jeu.
/// (dossier du match, premier replay, dernier replay, date, joueurs et mode déjà connus)
pub fn parties_a_relire(dossiers: &[PathBuf], connues: &Rencontres) -> Vec<(String, PathBuf, PathBuf, u64, bool)> {
    let mut out = Vec::new();
    for d in dossiers {
        let Ok(liste) = std::fs::read_dir(d) else { continue };
        for partie in liste.flatten().filter(|e| e.path().is_dir()) {
            let nom = partie.file_name().to_string_lossy().to_string();
            let connue = connues.parties.iter().find(|p| p.partie == nom);
            // Le mode de jeu manque aux parties notées avant la 1.9 : relues une fois si le replay est encore là
            let complete = connue.is_some_and(|p| p.mode.is_some());
            if complete && connue.is_some_and(|p| p.resultat.is_some()) {
                continue;
            }
            let Ok(fichiers) = std::fs::read_dir(partie.path()) else { continue };
            let mut recs: Vec<PathBuf> = fichiers.flatten().map(|f| f.path()).filter(|p| p.extension().is_some_and(|x| x.eq_ignore_ascii_case("rec"))).collect();
            recs.sort();
            let (Some(premier), Some(dernier)) = (recs.first().cloned(), recs.last().cloned()) else { continue };
            // Partie peut-être encore en cours : ses manches seront lues en direct
            let recente = std::fs::metadata(&dernier).and_then(|m| m.modified()).ok().and_then(|t| t.elapsed().ok()).is_some_and(|d| d.as_secs() < 30 * 60);
            if recente {
                continue;
            }
            let date = std::fs::metadata(&premier)
                .and_then(|m| m.modified())
                .ok()
                .and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok())
                .map_or(0, |d| d.as_millis() as u64);
            out.push((nom, premier, dernier, date, complete));
        }
    }
    out.sort_by_key(|x| x.3);
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    fn partie(nom: &str, moi: &str, joueurs: &[(&str, bool)]) -> PartieVue {
        PartieVue {
            partie: nom.into(),
            date_ms: 0,
            moi: moi.into(),
            moi_pseudo: moi.to_uppercase(),
            joueurs: joueurs.iter().map(|(p, a)| JoueurVu { profil: (*p).into(), pseudo: p.to_uppercase(), avec: *a }).collect(),
            map: None,
            mode: None,
            resultat: None,
        }
    }

    #[test]
    fn avec_contre_et_autres_comptes() {
        let r = Rencontres {
            chemin: PathBuf::new(),
            parties: vec![
                partie("m1", "moi", &[("kalls", true), ("x", false), ("y", false)]),
                partie("m2", "moi", &[("kalls", true), ("x", true)]),
                partie("m3", "luc4s", &[("x", false), ("y", false)]),
                partie("actuelle", "moi", &[("x", false), ("y", false)]),
            ],
        };
        let lobby = vec!["moi".to_string(), "kalls".into(), "x".into(), "y".into()];
        let s = r.resume("actuelle", "moi", &lobby);
        assert_eq!((s["x"].avec, s["x"].contre), (1, 1));
        assert_eq!(s["x"].autres_comptes, vec![AutreCompte { pseudo: "LUC4S".into(), avec: 0, contre: 1 }]);
        assert_eq!((s["kalls"].avec, s["kalls"].contre), (2, 0));
        // Ensemble : x et y dans la même équipe en m1 et m3 ; kalls avec moi en m1 et m2
        assert_eq!(s["x"].ensemble.get("y"), Some(&2));
        assert_eq!(s["kalls"].ensemble.get("moi"), Some(&2));
        assert_eq!(s["moi"].avec + s["moi"].contre, 0);
    }

    #[test]
    fn session_du_telephone() {
        const H: u64 = 3_600_000;
        let joue = |nom: &str, heure: u64, nous, eux, partiel| {
            let mut p = partie(nom, "moi", &[]);
            p.date_ms = heure * H;
            let scores = vec![ScoreJoueur { profil: "moi".into(), kills: 5, ..Default::default() }, ScoreJoueur { profil: "x".into(), kills: 4, ..Default::default() }];
            p.resultat = Some(Resultat { nous, eux, kills: 5, morts: 2, assists: 1, partiel, scores: if partiel { vec![] } else { scores }, ..Default::default() });
            p
        };
        // m0 est à 4 h de la suivante : une autre session
        let r = Rencontres { chemin: PathBuf::new(), parties: vec![joue("m0", 10, 4, 0, false), joue("m1", 14, 4, 2, false), joue("m2", 15, 3, 4, true), joue("m3", 18, 3, 3, false)] };
        let s = r.derniere_session();
        assert_eq!((s.gagnees, s.perdues, s.kills, s.morts, s.parties.len()), (1, 1, 10, 4, 3));
        assert_eq!(s.parties[0], PartieSession { date_ms: 18 * H, compte: "MOI".into(), map: None, mode: None, nous: 3, eux: 3, score: Some((5, 2, 1)), mvp: true });
        assert_eq!((s.parties[1].score, s.parties[1].mvp), (None, false));
        assert_eq!(Rencontres { chemin: PathBuf::new(), parties: vec![] }.derniere_session(), Session::default());
    }

    #[test]
    fn maps_a_bannir() {
        let mut parties = vec![];
        for (i, (map, nous, eux)) in [("Bank", 4, 1), ("Bank", 4, 2), ("Villa", 1, 4), ("Oregon", 0, 4), ("Oregon", 2, 4), ("Oregon", 4, 3), ("Oregon", 1, 4), ("Oregon", 3, 4), ("Bank", 3, 3)].into_iter().enumerate() {
            let mut p = partie(&format!("m{i}"), "moi", &[]);
            (p.date_ms, p.map) = (10 + i as u64, Some(map.into()));
            p.resultat = Some(Resultat { nous, eux, ..Default::default() });
            parties.push(p);
        }
        // Un autre compte, plus ancien : pas mélangé
        let mut autre = partie("a", "autre", &[]);
        (autre.date_ms, autre.map, autre.resultat) = (1, Some("Kanal".into()), Some(Resultat { nous: 0, eux: 4, ..Default::default() }));
        parties.push(autre);
        let (profil, b) = Rencontres { chemin: PathBuf::new(), parties }.maps_a_bannir();
        assert_eq!((profil.as_str(), b.compte.as_str()), ("moi", "MOI"));
        // 1 sur 5 passe devant 0 sur 1 ; la partie sans vainqueur ne compte pas
        assert_eq!(b.maps.iter().map(|m| (m.nom.as_str(), m.gagnees, m.jouees, m.note)).collect::<Vec<_>>(), [("Oregon", 1, 5, 28), ("Villa", 0, 1, 30), ("Bank", 2, 2, 58)]);
        assert_eq!(Rencontres { chemin: PathBuf::new(), parties: vec![] }.maps_a_bannir(), Default::default());
    }

    #[test]
    fn duos() {
        let score = |nous, eux, partiel| Some(Resultat { nous, eux, kills: 5, morts: 2, partiel, ..Default::default() });
        let mut parties = vec![
            partie("m1", "moi", &[("kalls", true), ("x", false)]),
            partie("m2", "moi", &[("kalls", true), ("luc4s", true)]),
            partie("m3", "luc4s", &[("kalls", true)]),
            partie("m4", "moi", &[("kalls", true), ("z", true)]),
        ];
        parties[0].resultat = score(4, 2, false);
        parties[1].resultat = score(1, 4, false);
        parties[2].resultat = score(4, 3, true);
        let r = Rencontres { chemin: PathBuf::new(), parties };
        let d = r.duos(3);
        // Mon autre compte (luc4s) n'est pas un duo ; z n'a pas assez de parties ; m4 sans score
        assert_eq!(d.duos.len(), 1);
        let k = &d.duos[0];
        assert_eq!((k.parties, k.jouees, k.victoires, k.kills, k.morts), (4, 3, 2, 10, 4));
        assert_eq!((d.jouees, d.victoires), (3, 2));
    }

    #[test]
    fn bilan_par_map_et_operateur() {
        let manche = |op: &str, kills, mort, gagnee, attaque| MancheJouee { op: op.into(), kills, mort, gagnee: Some(gagnee), attaque: Some(attaque), ..Default::default() };
        let mut parties = vec![partie("m1", "moi", &[]), partie("m2", "moi", &[]), partie("m3", "autre", &[]), partie("m4", "moi", &[])];
        for (i, p) in parties.iter_mut().enumerate() {
            p.date_ms = i as u64;
            p.map = Some("Border".into());
        }
        parties[0].resultat = Some(Resultat { nous: 1, eux: 1, kills: 3, morts: 1, operateurs: vec!["Ash".into(), "Doc".into()], detail: vec![manche("Ash", 2, false, true, true), manche("Doc", 1, true, false, false)], ..Default::default() });
        // Partie d'avant la 0.33 : opérateurs sans détail
        parties[1].resultat = Some(Resultat { nous: 4, eux: 1, kills: 5, morts: 2, operateurs: vec!["Ash".into()], ..Default::default() });
        parties[2].resultat = Some(Resultat { nous: 4, eux: 0, ..Default::default() });
        parties[3].resultat = Some(Resultat { nous: 2, eux: 4, partiel: true, ..Default::default() });
        let r = Rencontres { chemin: PathBuf::new(), parties };
        let b = r.bilan_compte("MOI");
        assert_eq!((b.parties, b.forme.clone()), (3, vec![true, false]));
        assert_eq!(b.maps, vec![Ligne { nom: "Border".into(), jouees: 3, connues: 2, gagnees: 1, kills: 8, morts: 3, manches: 3 }]);
        assert_eq!(b.operateurs[0], Ligne { nom: "Ash".into(), jouees: 2, connues: 1, gagnees: 1, kills: 2, morts: 0, manches: 1 });
        assert_eq!((b.attaque.jouees, b.defense.jouees, b.defense.morts), (1, 1, 1));
        assert_eq!(r.parties_depuis(2).len(), 2);
    }

    #[test]
    fn tableau_des_scores_garde() {
        use crate::degats_r6::{Bilan, Compteurs, JoueurDegats};
        let j = |pseudo: &str, equipe, op: &str, kills, mort, total: Option<u32>| JoueurDegats { pseudo: pseudo.into(), profil: format!("ID-{pseudo}"), equipe, operateur: Some(op.into()), inflige: 100, kills, kills_tete: 1, mort,
            partie: total.map(|kills| Compteurs { score: 0, kills, assists: 2 }), ..Default::default() };
        let b = |manche, joueurs| Bilan { partie: "m1".into(), manche, moi: Some("Moi".into()), nous: manche, joueurs, ..Default::default() };
        let mut r = Rencontres { chemin: PathBuf::new(), parties: vec![partie("m1", "id-moi", &[])] };
        r.noter_manche("m1", &b(1, vec![j("Moi", 1, "Ash", 2, false, None), j("Lui", 0, "Doc", 1, true, Some(1))]));
        let deux = b(2, vec![j("Moi", 1, "Ash", 1, true, None), j("Lui", 0, "Mute", 1, true, Some(4))]);
        r.noter_manche("m1", &deux);
        // La même manche relue ne compte pas deux fois
        r.noter_manche("m1", &deux);
        let s = &r.parties[0].resultat.as_ref().unwrap().scores;
        assert_eq!(s.len(), 2);
        assert_eq!((s[0].profil.as_str(), s[0].avec, s[0].kills, s[0].morts, s[0].degats, s[0].tete, s[0].ops.len()), ("id-moi", true, 3, 1, 200, 2, 1));
        // Compteurs du jeu quand ils existent
        assert_eq!((s[1].avec, s[1].kills, s[1].morts, s[1].assists, s[1].ops.join(",")), (false, 4, 2, 2, "Doc,Mute".into()));
        // Les plus vieux tableaux sont oubliés, pas les parties
        for i in 0..MAX_SCORES {
            let mut p = r.parties[0].clone();
            (p.partie, p.date_ms) = (format!("n{i}"), 10 + i as u64);
            r.parties.push(p);
        }
        r.oublier_vieux_scores();
        assert!(r.parties[0].resultat.as_ref().unwrap().scores.is_empty() && r.parties.len() == MAX_SCORES + 1);
        assert!(!r.parties[1].resultat.as_ref().unwrap().scores.is_empty());
    }

    #[test]
    fn kills_de_manche_comme_le_jeu() {
        use crate::degats_r6::{Bilan, Compteurs, JoueurDegats};
        let b = |manche, kills, total: Option<u32>| Bilan { partie: "m1".into(), manche, moi: Some("Moi".into()),
            joueurs: vec![JoueurDegats { pseudo: "Moi".into(), kills, partie: total.map(|kills| Compteurs { score: 0, kills, assists: 0 }), ..Default::default() }], ..Default::default() };
        let mut r = Rencontres { chemin: PathBuf::new(), parties: vec![partie("m1", "moi", &[])] };
        // 2e : un coéquipier l'avait mis à terre ; 3e : l'inverse ; 5e : la 4e n'a pas été lue ; 6e : pas de compteur
        for x in [b(1, 2, Some(2)), b(2, 1, Some(2)), b(3, 0, Some(3)), b(5, 1, Some(6)), b(6, 2, None)] {
            r.noter_manche("m1", &x);
        }
        let x = r.parties[0].resultat.as_ref().unwrap();
        assert_eq!((x.detail.iter().map(|d| d.kills).collect::<Vec<_>>(), x.kills), (vec![2, 0, 1, 1, 2], 8));
    }

    #[test]
    fn joueur_parti_reste_une_seule_ligne() {
        use crate::degats_r6::{Bilan, JoueurDegats};
        let j = |pseudo: &str, profil: &str, equipe, mort| JoueurDegats { pseudo: pseudo.into(), profil: profil.into(), equipe, mort, ..Default::default() };
        let b = |manche, autres: Vec<JoueurDegats>| Bilan { partie: "m1".into(), manche, moi: Some("Moi".into()), nous: manche, joueurs: [vec![j("Moi", "ID", 0, false)], autres].concat(), ..Default::default() };
        let mut r = Rencontres { chemin: PathBuf::new(), parties: vec![partie("m1", "id", &[])] };
        // « Parti » quitte après la manche 1 et revient à la 3 ; « Tard » n'a son profil qu'à la 2
        r.noter_manche("m1", &b(1, vec![j("Parti", "P1", 1, true), j("Tard", "", 1, false)]));
        r.noter_manche("m1", &b(2, vec![j("parti", "", 1, false), j("Tard", "T1", 1, true)]));
        r.noter_manche("m1", &b(3, vec![j("Parti", "P1", 1, true), j("Tard", "", 1, true)]));
        let l: Vec<_> = r.parties[0].resultat.as_ref().unwrap().scores.iter().map(|s| (s.profil.as_str(), s.morts)).collect();
        assert_eq!(l, [("id", 0), ("p1", 2), ("t1", 2)]);
    }

    #[test]
    fn partie_completee_apres_coup() {
        use crate::degats_r6::{Bilan, JoueurDegats};
        let j = |pseudo: &str, equipe, kills| JoueurDegats { pseudo: pseudo.into(), profil: pseudo.into(), equipe, kills, inflige: 50, ..Default::default() };
        let b = |manche, nous, eux| Bilan { partie: "m1".into(), manche, moi: Some("Moi".into()), nous, eux, joueurs: vec![j("Moi", 0, 2), j("Lui", 1, 1)], ..Default::default() };
        let score = |nous, eux, partiel| Some(Resultat { manches: 3, nous, eux, kills: 9, partiel, ..Default::default() });
        let neuve = |resultat| Rencontres { chemin: PathBuf::new(), parties: vec![PartieVue { date_ms: 5, resultat, ..partie("m1", "moi", &[("lui", false)]) }] };
        let manches = [b(1, 1, 0), b(2, 1, 1), b(3, 2, 1)];
        let r = |x: &Rencontres| x.parties[0].resultat.clone().unwrap();
        // Score seul : tout est rempli ; rien à refaire ensuite
        let mut a = neuve(score(2, 1, true));
        assert_eq!(a.sans_scores(), ["m1"]);
        assert!(a.completer("m1", &manches) && a.sans_scores().is_empty());
        assert_eq!((r(&a).partiel, r(&a).kills, r(&a).degats, r(&a).detail.len(), r(&a).scores.len()), (false, 6, 150, 3, 2));
        assert_eq!((a.parties[0].date_ms, a.parties[0].joueurs.len()), (5, 1));
        // Suivie en direct : seul le tableau s'ajoute
        let mut d = neuve(score(2, 1, false));
        assert!(d.completer("m1", &manches));
        assert_eq!((r(&d).kills, r(&d).scores.len()), (9, 2));
        // Une manche manque, un autre score final, une partie inconnue : rien ne change
        let mut n = neuve(score(4, 1, true));
        assert!(!n.completer("m1", &manches) && !n.completer("m1", &manches[1..]) && !n.completer("m1", &[]) && !n.completer("m2", &manches));
        assert_eq!(n.parties[0].resultat, score(4, 1, true));
    }

    #[test]
    fn historique_abime_garde_les_autres_parties() {
        let d = std::env::temp_dir().join(format!("r6-cagoule-historique-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&d);
        std::fs::create_dir_all(&d).unwrap();
        let mut r = Rencontres::ouvrir(&d);
        r.parties = vec![partie("m1", "moi", &[]), partie("m2", "moi", &[]), partie("m3", "moi", &[])];
        r.sauver();
        // Une partie illisible au milieu : les deux autres restent
        let f = d.join("rencontres.json");
        let t = std::fs::read_to_string(&f).unwrap().replace("\"partie\":\"m2\"", "\"partie\":12");
        std::fs::write(&f, t).unwrap();
        let lu = Rencontres::ouvrir(&d);
        assert_eq!(lu.parties.iter().map(|p| p.partie.as_str()).collect::<Vec<_>>(), ["m1", "m3"]);
        // Fichier plein de zéros après une coupure : la copie de secours
        lu.sauver();
        lu.sauver();
        std::fs::write(&f, [0u8; 300]).unwrap();
        assert_eq!(Rencontres::ouvrir(&d).parties.len(), 2);
        let _ = std::fs::remove_dir_all(&d);
    }
}
