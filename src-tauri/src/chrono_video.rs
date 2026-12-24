// Lecture du chrono de Rainbow Six sur l'image d'un clip (en haut, au centre) pour placer les kills à l'image près.
// Les horloges (heure du PC, heures écrites dans le replay) donnent l'ordre de grandeur ; le chrono affiché, lui, est
// exactement celui du replay : on cherche le décalage pour lequel les chiffres attendus collent aux chiffres filmés.
// Vérifié sur deux vrais clips : même décalage à l'image près quel que soit l'extrait choisi.

/// Zone du chrono, réduite : 120 × 48 points en niveaux de gris
pub const LARGEUR: usize = 120;
pub const HAUTEUR: usize = 48;
pub const IMAGE: usize = LARGEUR * HAUTEUR;
pub const IPS: f64 = 30.0;

/// Le chrono est centré en haut ; sur un écran plus large que le 16:9, l'interface du jeu garde la taille du 16:9
pub const FILTRE: &str = "fps=30,crop='if(gt(iw/ih,1.8),ih/9,iw/16)':'ih*0.0444':'(iw-if(gt(iw/ih,1.8),ih/9,iw/16))/2':'ih*0.1056',scale=120:48,format=gray";

/// Tout le haut de l'écran, au centre : sert quand le chrono n'est pas à sa place habituelle (marge d'interface
/// changée dans R6, image 4:3 ou 16:10 étirée). Mêmes points que FILTRE, 1,5 fois plus large et sur 18 % de la hauteur.
pub const LARGE_L: usize = 180;
pub const LARGE_H: usize = 194;
pub const IMAGE_LARGE: usize = LARGE_L * LARGE_H;
pub const FILTRE_LARGE: &str = "fps=30,crop='if(gt(iw/ih,1.8),ih/6,iw*0.09375)':'ih*0.18':'(iw-if(gt(iw/ih,1.8),ih/6,iw*0.09375))/2':0,scale=180:194,format=gray";

// Modèles des chiffres (moyennés sur de vrais clips), 12 × 16 points : minutes 0 à 3, dizaines 0 à 5, unités 0 à 9
const CHIFFRES: &[u8; 20 * 192] = include_bytes!("chiffres.bin");
const L: usize = 12;
const H: usize = 16;
/// Colonne de gauche de chaque chiffre dans l'image réduite de moitié, et sa première ligne
const COLONNES: [usize; 3] = [10, 27, 39];
const LIGNE: usize = 3;
/// Premier modèle de chaque place, et leur nombre
const PLACES: [(usize, usize); 3] = [(0, 4), (4, 6), (10, 10)];

/// Rien d'affiché, ou un affichage qu'on ne sait pas lire (désamorceur posé, fin de manche)
pub const RIEN: u32 = u32::MAX;

fn normer(v: &mut [f32]) {
    let m = v.iter().sum::<f32>() / v.len() as f32;
    v.iter_mut().for_each(|x| *x -= m);
    let n = v.iter().map(|x| x * x).sum::<f32>().sqrt() + 1e-3;
    v.iter_mut().for_each(|x| *x /= n);
}

fn modeles() -> Vec<Vec<f32>> {
    CHIFFRES
        .chunks_exact(L * H)
        .map(|c| {
            let mut v: Vec<f32> = c.iter().map(|x| *x as f32).collect();
            normer(&mut v);
            v
        })
        .collect()
}

/// Ressemblance de l'image à chacun des 20 modèles (1 = identique)
fn ressemblances(image: &[u8], modeles: &[Vec<f32>]) -> [f32; 20] {
    let point = |x: usize, y: usize| {
        let i = 2 * y * LARGEUR + 2 * x;
        (image[i] as f32 + image[i + 1] as f32 + image[i + LARGEUR] as f32 + image[i + LARGEUR + 1] as f32) / 4.0
    };
    let mut r = [0f32; 20];
    for (place, colonne) in COLONNES.iter().enumerate() {
        let mut zone = [0f32; L * H];
        for y in 0..H {
            for x in 0..L {
                zone[y * L + x] = point(colonne + x, LIGNE + y);
            }
        }
        normer(&mut zone);
        let (premier, n) = PLACES[place];
        for i in premier..premier + n {
            r[i] = zone.iter().zip(&modeles[i]).map(|(a, b)| a * b).sum();
        }
    }
    r
}

/// Découpe la zone du chrono dans une image large : `fx`, `fy` = étirement, `y0` = première ligne
fn decouper(large: &[u8], fx: f32, fy: f32, y0: usize) -> Vec<u8> {
    let gauche = (LARGE_L as f32 - LARGEUR as f32 * fx) / 2.0;
    let mut out = Vec::with_capacity(IMAGE);
    for y in 0..HAUTEUR {
        let v = (y0 as f32 + (y as f32 + 0.5) * fy - 0.5).clamp(0.0, LARGE_H as f32 - 1.001);
        for x in 0..LARGEUR {
            let u = (gauche + (x as f32 + 0.5) * fx - 0.5).clamp(0.0, LARGE_L as f32 - 1.001);
            let (i, j, a, b) = (u as usize, v as usize, u.fract(), v.fract());
            let p = |x: usize, y: usize| large[y * LARGE_L + x] as f32;
            out.push(((p(i, j) * (1.0 - a) + p(i + 1, j) * a) * (1.0 - b) + (p(i, j + 1) * (1.0 - a) + p(i + 1, j + 1) * a) * b) as u8);
        }
    }
    out
}

/// Cherche le chrono dans les images larges et rend les mêmes zones que FILTRE. None : aucun chrono lisible.
pub fn trouver_chrono(larges: &[u8]) -> Option<Vec<u8>> {
    // 16:9, 16:10, 3:2, 4:3, 5:4 : chiffres élargis, ou moins hauts, selon la façon dont le jeu pose son interface
    const ETIREMENTS: [f32; 5] = [1.0, 1.111, 1.185, 1.333, 1.422];
    let m = modeles();
    let images: Vec<&[u8]> = larges.chunks_exact(IMAGE_LARGE).collect();
    if images.is_empty() {
        return None;
    }
    let temoins: Vec<&[u8]> = (0..8).map(|i| images[(images.len() - 1) * i / 7]).collect();
    // Ce que vaut une place : les meilleurs chiffres possibles, en moyenne sur quelques images
    let valeur = |fx: f32, fy: f32, y0: usize| -> f32 {
        let s: f32 = temoins.iter().map(|t| {
            let r = ressemblances(&decouper(t, fx, fy, y0), &m);
            PLACES.iter().map(|&(p, n)| r[p..p + n].iter().copied().fold(f32::MIN, f32::max)).sum::<f32>() / 3.0
        }).sum();
        s / temoins.len() as f32
    };
    let formes: Vec<(f32, f32)> = ETIREMENTS.iter().map(|e| (*e, 1.0)).chain(ETIREMENTS[1..].iter().map(|e| (1.0, 1.0 / e))).collect();
    let mut mieux = (f32::MIN, 1.0, 1.0, 0usize);
    for &(fx, fy) in &formes {
        let bas = LARGE_H - (HAUTEUR as f32 * fy).ceil() as usize;
        for y0 in (0..=bas).step_by(2) {
            let v = valeur(fx, fy, y0);
            if v > mieux.0 {
                mieux = (v, fx, fy, y0);
            }
        }
    }
    let (_, fx, fy, y) = mieux;
    let bas = LARGE_H - (HAUTEUR as f32 * fy).ceil() as usize;
    let (v, y0) = (y.saturating_sub(1)..=(y + 1).min(bas)).map(|k| (valeur(fx, fy, k), k)).max_by(|a, b| a.0.total_cmp(&b.0))?;
    (v >= 0.7).then(|| images.iter().flat_map(|i| decouper(i, fx, fy, y0)).collect())
}

#[derive(Clone, Copy, Debug)]
pub struct Calage {
    /// Temps de la manche au début du clip (même unité que `affiche`)
    pub origine: f64,
    /// Ressemblance moyenne des chiffres (0 à 1), et celle du meilleur autre décalage
    pub score: f32,
    pub suivant: f32,
}

impl Calage {
    /// Assez net pour remplacer les horloges : les chiffres se lisent, et un seul décalage colle
    pub fn sur(&self) -> bool {
        self.score >= 0.7 && self.score - self.suivant >= 0.04
    }
}

/// Cherche le décalage entre le clip et la manche.
/// `images` : zones du chrono (IMAGE octets chacune) à IPS images par seconde, la première à `debut` secondes du clip ;
/// `affiche` : chrono affiché, (moment de la manche, secondes restantes ou RIEN), dans l'ordre ;
/// `attendue` : origine d'après les horloges, cherchée à ± `marge` secondes.
pub fn caler(images: &[u8], debut: f64, affiche: &[(f64, u32)], attendue: f64, marge: f64) -> Option<Calage> {
    let m = modeles();
    let r: Vec<[f32; 20]> = images.chunks_exact(IMAGE).map(|i| ressemblances(i, &m)).collect();
    // Au moins 4 s de chrono lisible, sinon trop de décalages se valent
    let mini = (4.0 * IPS) as usize;
    if r.len() < mini || affiche.is_empty() {
        return None;
    }
    let essai = |origine: f64| -> Option<f32> {
        let premier = origine + debut;
        let mut k = affiche.partition_point(|a| a.0 <= premier);
        let (mut somme, mut n) = (0f32, 0usize);
        for (i, x) in r.iter().enumerate() {
            let t = premier + i as f64 / IPS;
            while k < affiche.len() && affiche[k].0 <= t {
                k += 1;
            }
            let Some((_, v)) = k.checked_sub(1).map(|j| affiche[j]).filter(|a| a.1 < 240) else { continue };
            let (minutes, reste) = ((v / 60) as usize, (v % 60) as usize);
            somme += (x[minutes] + x[4 + reste / 10] + x[10 + reste % 10]) / 3.0;
            n += 1;
        }
        // Un décalage qui ne montre le chrono que sur une petite partie de l'extrait est moins crédible
        (n >= mini).then(|| somme / n as f32 * if n * 2 < r.len() { 0.9 } else { 1.0 })
    };
    let pas = (marge * IPS).ceil() as i32;
    let scores: Vec<(f64, f32)> = (-pas..=pas).filter_map(|i| { let o = attendue + i as f64 / IPS; Some((o, essai(o)?)) }).collect();
    let &(origine, score) = scores.iter().max_by(|a, b| a.1.total_cmp(&b.1))?;
    let suivant = scores.iter().filter(|s| (s.0 - origine).abs() > 0.6).map(|s| s.1).fold(0f32, f32::max);
    // Plusieurs décalages voisins à égalité (l'image change entre deux images) : leur milieu
    let egaux: Vec<f64> = scores.iter().filter(|s| (s.0 - origine).abs() < 0.2 && score - s.1 < 0.002).map(|s| s.0).collect();
    Some(Calage { origine: egaux.iter().sum::<f64>() / egaux.len() as f64, score, suivant })
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Image fabriquée avec les modèles eux-mêmes, sur un fond gris
    fn image(v: u32, fond: u8) -> Vec<u8> {
        let mut i = vec![fond; IMAGE];
        if v == RIEN {
            return i;
        }
        for (place, chiffre) in [(0, v / 60), (1, v % 60 / 10), (2, v % 60 % 10)] {
            let c = &CHIFFRES[(PLACES[place].0 + chiffre as usize) * L * H..][..L * H];
            for y in 0..2 * H {
                for x in 0..2 * L {
                    i[(2 * LIGNE + y) * LARGEUR + 2 * COLONNES[place] + x] = c[y / 2 * L + x / 2];
                }
            }
        }
        i
    }

    fn manche() -> Vec<(f64, u32)> {
        // 45 s de préparation, 1 s perdue, puis 3:00
        (0..=45).map(|i| (i as f64, 45 - i)).chain((0..=100).map(|i| (46.0 + i as f64, 180 - i))).chain([(147.0, RIEN)]).collect()
    }

    fn filmer(affiche: &[(f64, u32)], origine: f64, debut: f64, n: usize) -> Vec<u8> {
        (0..n)
            .flat_map(|i| {
                let t = origine + debut + i as f64 / IPS + 0.01;
                image(affiche.iter().rev().find(|a| a.0 <= t).map_or(RIEN, |a| a.1), 60)
            })
            .collect()
    }

    #[test]
    fn retrouve_le_decalage() {
        let a = manche();
        // Clip qui commence à 83,4 s de la manche alors que les horloges disaient 80 s
        let c = caler(&filmer(&a, 83.4, 5.0, 300), 5.0, &a, 80.0, 6.0).unwrap();
        assert!((c.origine - 83.4).abs() < 0.05 && c.sur(), "{c:?}");
        // À cheval sur le passage à l'action
        let c = caler(&filmer(&a, 40.7, 0.0, 300), 0.0, &a, 43.0, 6.0).unwrap();
        assert!((c.origine - 40.7).abs() < 0.05 && c.sur(), "{c:?}");
    }

    #[test]
    fn retrouve_un_chrono_ailleurs_ou_etire() {
        let a = manche();
        // Même film, chrono élargi de 4/3 et posé tout en haut
        let larges: Vec<u8> = filmer(&a, 83.4, 0.0, 200)
            .chunks_exact(IMAGE)
            .flat_map(|i| {
                let mut g = vec![60u8; IMAGE_LARGE];
                for y in 0..HAUTEUR {
                    for x in 0..160 {
                        g[(12 + y) * LARGE_L + 10 + x] = i[y * LARGEUR + x * 3 / 4];
                    }
                }
                g
            })
            .collect();
        let c = caler(&trouver_chrono(&larges).unwrap(), 0.0, &a, 80.0, 6.0).unwrap();
        assert!((c.origine - 83.4).abs() < 0.05 && c.sur(), "{c:?}");
        assert!(trouver_chrono(&vec![90u8; IMAGE_LARGE * 40]).is_none());
    }

    #[test]
    fn sans_chrono_lisible() {
        let a = manche();
        // Interface masquée, ou clip trop court : on garde les horloges
        assert!(!caler(&vec![90u8; IMAGE * 200], 0.0, &a, 80.0, 6.0).unwrap().sur());
        assert!(caler(&vec![90u8; IMAGE * 50], 0.0, &a, 80.0, 6.0).is_none());
        // Désamorceur posé pendant tout l'extrait
        assert!(caler(&filmer(&a, 150.0, 0.0, 200), 0.0, &a, 160.0, 6.0).is_none());
    }
}
