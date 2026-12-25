// Petit serveur HTTP local (127.0.0.1) : le strict nécessaire pour que Deck Cagoule, sur le même PC, lise le tracker.
// Rien n'est ouvert sur le réseau. Chaque demande doit porter le jeton écrit dans pont.json ; une page web (en-tête
// Origin) est refusée. Une réponse par connexion.
use serde_json::Value;
use std::io::{Read, Write};
use std::net::{TcpListener, TcpStream};
use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::{Arc, Condvar, Mutex};
use std::time::{Duration, Instant};

const ENTETES_MAX: usize = 8 << 10;
const CORPS_MAX: usize = 64 << 10;
const EN_MEME_TEMPS: usize = 12;

pub struct Demande {
    pub methode: String,
    pub chemin: String,
    pub requete: String,
    pub corps: Value,
}

impl Demande {
    /// Nombre de l'adresse : /v1/attendre?revision=12
    pub fn nombre(&self, nom: &str) -> Option<u64> {
        self.requete.split('&').filter_map(|p| p.split_once('=')).find(|(n, _)| *n == nom)?.1.parse().ok()
    }
}

/// Même durée que le jeton soit presque juste ou tout faux
fn pareil(a: &str, b: &str) -> bool {
    a.len() == b.len() && a.bytes().zip(b.bytes()).fold(0, |d, (x, y)| d | (x ^ y)) == 0
}

/// Lit la demande ; Err(code) si elle est refusée
fn lire(s: &mut impl Read, jeton: &str) -> Result<Demande, u16> {
    let (mut recu, mut bout) = (Vec::new(), [0u8; 4096]);
    let fin = loop {
        if let Some(i) = recu.windows(4).position(|w| w == b"\r\n\r\n") {
            break i;
        }
        let n = s.read(&mut bout).map_err(|_| 408u16)?;
        if n == 0 || recu.len() + n > ENTETES_MAX + CORPS_MAX {
            return Err(400);
        }
        recu.extend_from_slice(&bout[..n]);
    };
    if fin > ENTETES_MAX {
        return Err(431);
    }
    let tete = std::str::from_utf8(&recu[..fin]).map_err(|_| 400u16)?;
    let mut lignes = tete.split("\r\n");
    let mut premiere = lignes.next().unwrap_or("").split(' ');
    let (methode, adresse) = (premiere.next().unwrap_or("").to_string(), premiere.next().unwrap_or("").to_string());
    let entetes: Vec<(String, &str)> = lignes.filter_map(|l| l.split_once(':')).map(|(n, v)| (n.trim().to_lowercase(), v.trim())).collect();
    let entete = |nom: &str| entetes.iter().find(|(n, _)| n == nom).map(|(_, v)| *v);
    // Une page web ouverte dans un navigateur du PC n'a rien à faire ici, même avec une adresse détournée vers 127.0.0.1
    let hote = entete("host").unwrap_or("").rsplit_once(':').map_or("", |(h, _)| h);
    if entete("origin").is_some() || !matches!(hote, "127.0.0.1" | "localhost") {
        return Err(403);
    }
    if !entete("x-jeton").is_some_and(|j| pareil(j, jeton)) {
        return Err(401);
    }
    let taille: usize = entete("content-length").map_or(Ok(0), str::parse).map_err(|_| 400u16)?;
    if taille > CORPS_MAX {
        return Err(413);
    }
    let mut corps = recu[fin + 4..].to_vec();
    while corps.len() < taille {
        let n = s.read(&mut bout).map_err(|_| 408u16)?;
        if n == 0 {
            return Err(400);
        }
        corps.extend_from_slice(&bout[..n]);
    }
    corps.truncate(taille);
    let corps = if taille == 0 { Value::Null } else { serde_json::from_slice(&corps).map_err(|_| 400u16)? };
    let (chemin, requete) = adresse.split_once('?').unwrap_or((&adresse, ""));
    Ok(Demande { methode, chemin: chemin.into(), requete: requete.into(), corps })
}

fn repondre(s: &mut impl Write, code: u16, corps: &Value) {
    let t = corps.to_string();
    let _ = s.write_all(format!("HTTP/1.1 {code} R\r\nContent-Type: application/json; charset=utf-8\r\nCache-Control: no-store\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{t}", t.len()).as_bytes());
}

/// Répond aux demandes jusqu'à la fin de l'app. `traiter` rend (code, réponse).
pub fn servir(ecoute: TcpListener, jeton: String, traiter: impl Fn(&Demande) -> (u16, Value) + Send + Sync + 'static) {
    let (traiter, jeton, ouvertes) = (Arc::new(traiter), Arc::new(jeton), Arc::new(AtomicUsize::new(0)));
    for s in ecoute.incoming() {
        let Ok(mut s) = s else {
            std::thread::sleep(Duration::from_millis(200));
            continue;
        };
        if ouvertes.fetch_add(1, Ordering::SeqCst) >= EN_MEME_TEMPS {
            repondre(&mut s, 503, &Value::Null);
            ouvertes.fetch_sub(1, Ordering::SeqCst);
            continue;
        }
        let (traiter, jeton, ouvertes) = (traiter.clone(), jeton.clone(), ouvertes.clone());
        std::thread::spawn(move || {
            // Rendue même si la réponse échoue
            struct Place(Arc<AtomicUsize>);
            impl Drop for Place {
                fn drop(&mut self) {
                    self.0.fetch_sub(1, Ordering::SeqCst);
                }
            }
            let _place = Place(ouvertes);
            une(&mut s, &jeton, &*traiter);
        });
    }
}

fn une(s: &mut TcpStream, jeton: &str, traiter: &dyn Fn(&Demande) -> (u16, Value)) {
    let _ = s.set_read_timeout(Some(Duration::from_secs(3)));
    let _ = s.set_write_timeout(Some(Duration::from_secs(5)));
    let (code, corps) = match lire(s, jeton) {
        Ok(d) => traiter(&d),
        Err(code) => (code, Value::Null),
    };
    repondre(s, code, &corps);
}

/// Numéro qui monte à chaque changement, et de quoi l'attendre sans redemander sans arrêt
#[derive(Default)]
pub struct Revision(Mutex<u64>, Condvar);

impl Revision {
    pub fn actuelle(&self) -> u64 {
        *self.0.lock().unwrap()
    }

    pub fn monter(&self) {
        *self.0.lock().unwrap() += 1;
        self.1.notify_all();
    }

    /// Rend la main dès que la révision n'est plus `vue`, au plus tard après `au_plus`
    pub fn attendre(&self, vue: u64, au_plus: Duration) {
        let fin = Instant::now() + au_plus;
        let mut r = self.0.lock().unwrap();
        while *r == vue {
            let Some(reste) = fin.checked_duration_since(Instant::now()) else { return };
            r = self.1.wait_timeout(r, reste).unwrap().0;
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn demander(port: u16, texte: &str) -> (u16, String) {
        let mut s = TcpStream::connect(("127.0.0.1", port)).unwrap();
        s.write_all(texte.as_bytes()).unwrap();
        let mut r = String::new();
        let _ = s.read_to_string(&mut r);
        (r.split(' ').nth(1).and_then(|c| c.parse().ok()).unwrap_or(0), r.split_once("\r\n\r\n").map(|x| x.1.to_string()).unwrap_or_default())
    }

    #[test]
    fn jeton_origine_et_reponses() {
        let ecoute = TcpListener::bind("127.0.0.1:0").unwrap();
        let port = ecoute.local_addr().unwrap().port();
        std::thread::spawn(move || servir(ecoute, "abc".into(), |d| (200, json!([d.methode, d.chemin, d.nombre("revision"), d.corps]))));
        let h = format!("Host: 127.0.0.1:{port}\r\n");
        assert_eq!(demander(port, &format!("GET /v1/x?a=1&revision=12 HTTP/1.1\r\n{h}X-Jeton: abc\r\n\r\n")), (200, r#"["GET","/v1/x",12,null]"#.into()));
        assert_eq!(demander(port, &format!("POST /v1/y HTTP/1.1\r\n{h}x-jeton: abc\r\nContent-Length: 9\r\n\r\n{{\"a\":\"é\"}}")).0, 400);
        assert_eq!(demander(port, &format!("POST /v1/y HTTP/1.1\r\n{h}x-jeton: abc\r\nContent-Length: 10\r\n\r\n{{\"a\":\"é\"}}")), (200, r#"["POST","/v1/y",null,{"a":"é"}]"#.into()));
        for (code, lignes) in [
            (401, format!("{h}")),
            (401, format!("{h}X-Jeton: abd\r\n")),
            (403, format!("{h}X-Jeton: abc\r\nOrigin: https://pirate.example\r\n")),
            (403, "Host: pirate.example:80\r\nX-Jeton: abc\r\n".to_string()),
            (403, "X-Jeton: abc\r\n".to_string()),
            (413, format!("{h}X-Jeton: abc\r\nContent-Length: 99999999\r\n")),
        ] {
            assert_eq!(demander(port, &format!("GET / HTTP/1.1\r\n{lignes}\r\n")).0, code, "{lignes}");
        }
    }

    #[test]
    fn attente() {
        let r = Arc::new(Revision::default());
        let debut = Instant::now();
        r.attendre(0, Duration::from_millis(60));
        assert!(debut.elapsed() >= Duration::from_millis(55) && r.actuelle() == 0);
        let r2 = r.clone();
        std::thread::spawn(move || {
            std::thread::sleep(Duration::from_millis(50));
            r2.monter();
        });
        r.attendre(0, Duration::from_secs(10));
        assert!(r.actuelle() == 1 && debut.elapsed() < Duration::from_secs(5));
        r.attendre(0, Duration::from_secs(10));
        assert!(debut.elapsed() < Duration::from_secs(5));
    }
}
