// Requête GET par WinHTTP, le client réseau de Windows : rien à démarrer, contrairement à PowerShell, qui coûte
// un processus par demande en plein jeu.

use std::ffi::c_void;
use std::ptr::{null, null_mut};
use windows_sys::Win32::Networking::WinHttp::*;

/// Réponse la plus grosse acceptée
const TAILLE_MAX: usize = 16 << 20;

struct Poignee(*mut c_void);
impl Drop for Poignee {
    fn drop(&mut self) {
        if !self.0.is_null() {
            unsafe { WinHttpCloseHandle(self.0) };
        }
    }
}

fn large(s: &str) -> Vec<u16> {
    s.encode_utf16().chain(Some(0)).collect()
}

fn erreur(etape: &str) -> String {
    format!("{etape} : {}", std::io::Error::last_os_error())
}

/// (https, hôte, port, chemin) ; None si l'adresse n'est pas comprise
fn decouper(url: &str) -> Option<(bool, String, u16, String)> {
    let (https, reste) = url.strip_prefix("https://").map(|r| (true, r)).or_else(|| url.strip_prefix("http://").map(|r| (false, r)))?;
    let (hote, chemin) = reste.find('/').map_or((reste, "/"), |i| reste.split_at(i));
    let (nom, port) = match hote.split_once(':') {
        Some((n, p)) => (n, p.parse().ok()?),
        None => (hote, if https { 443 } else { 80 }),
    };
    (!nom.is_empty() && !nom.contains('@')).then(|| (https, nom.to_string(), port, chemin.to_string()))
}

/// Code HTTP et texte de la réponse. Err : pas de réponse (réseau coupé, certificat refusé, délai dépassé…)
pub fn lire(url: &str, entetes: &str, attente_s: u32) -> Result<(u32, String), String> {
    let (https, hote, port, chemin) = decouper(url).ok_or("Adresse invalide")?;
    let (agent, hote, chemin, entetes) = (large("R6 Cagoule"), large(&hote), large(&chemin), large(entetes));
    unsafe {
        let session = Poignee(WinHttpOpen(agent.as_ptr(), WINHTTP_ACCESS_TYPE_AUTOMATIC_PROXY, null(), null(), 0));
        if session.0.is_null() {
            return Err(erreur("WinHttpOpen"));
        }
        WinHttpSetTimeouts(session.0, 8000, 8000, 8000, (attente_s * 1000) as i32);
        let connexion = Poignee(WinHttpConnect(session.0, hote.as_ptr(), port, 0));
        if connexion.0.is_null() {
            return Err(erreur("WinHttpConnect"));
        }
        let requete = Poignee(WinHttpOpenRequest(connexion.0, large("GET").as_ptr(), chemin.as_ptr(), null(), null(), null(), if https { WINHTTP_FLAG_SECURE } else { 0 }));
        if requete.0.is_null() {
            return Err(erreur("WinHttpOpenRequest"));
        }
        if WinHttpSendRequest(requete.0, entetes.as_ptr(), u32::MAX, null(), 0, 0, 0) == 0 {
            return Err(erreur("WinHttpSendRequest"));
        }
        if WinHttpReceiveResponse(requete.0, null_mut()) == 0 {
            return Err(erreur("WinHttpReceiveResponse"));
        }
        let (mut code, mut taille) = (0u32, 4u32);
        if WinHttpQueryHeaders(requete.0, WINHTTP_QUERY_STATUS_CODE | WINHTTP_QUERY_FLAG_NUMBER, null(), &mut code as *mut u32 as *mut c_void, &mut taille, null_mut()) == 0 {
            return Err(erreur("WinHttpQueryHeaders"));
        }
        let (mut corps, mut bloc) = (Vec::new(), vec![0u8; 32 << 10]);
        loop {
            let mut lus = 0u32;
            if WinHttpReadData(requete.0, bloc.as_mut_ptr() as *mut c_void, bloc.len() as u32, &mut lus) == 0 {
                return Err(erreur("WinHttpReadData"));
            }
            if lus == 0 {
                break;
            }
            corps.extend_from_slice(&bloc[..lus as usize]);
            if corps.len() > TAILLE_MAX {
                return Err("Réponse trop grosse".into());
            }
        }
        Ok((code, String::from_utf8_lossy(&corps).into_owned()))
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::{Read, Write};

    #[test]
    fn adresses() {
        assert_eq!(decouper("https://a.ch/v1/x?y=1:2"), Some((true, "a.ch".into(), 443, "/v1/x?y=1:2".into())));
        assert_eq!(decouper("http://127.0.0.1:81"), Some((false, "127.0.0.1".into(), 81, "/".into())));
        assert_eq!(decouper("ftp://a.ch/"), None);
        assert_eq!(decouper("https://moi@a.ch/"), None);
    }

    /// Vraie requête à un serveur local : chemin, en-tête, code et accents (réponse en deux morceaux)
    #[test]
    fn requete_locale() {
        let ecoute = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let port = ecoute.local_addr().unwrap().port();
        let serveur = std::thread::spawn(move || {
            let (mut s, _) = ecoute.accept().unwrap();
            let (mut recu, mut b) = (Vec::new(), [0u8; 1024]);
            while !recu.windows(4).any(|w| w == b"\r\n\r\n") {
                let n = s.read(&mut b).unwrap();
                assert!(n > 0);
                recu.extend_from_slice(&b[..n]);
            }
            let corps = "{\"é\":1}".as_bytes();
            s.write_all(format!("HTTP/1.1 429 Trop\r\nContent-Length: {}\r\nConnection: close\r\n\r\n", corps.len()).as_bytes()).unwrap();
            s.write_all(&corps[..3]).unwrap();
            s.flush().unwrap();
            std::thread::sleep(std::time::Duration::from_millis(50));
            s.write_all(&corps[3..]).unwrap();
            String::from_utf8_lossy(&recu).to_string()
        });
        assert_eq!(lire(&format!("http://127.0.0.1:{port}/v1/x?j=a:b"), "X-Essai: 1\r\n", 5), Ok((429, "{\"é\":1}".into())));
        let recu = serveur.join().unwrap();
        assert!(recu.starts_with("GET /v1/x?j=a:b HTTP/1.1\r\n") && recu.contains("X-Essai: 1"), "{recu}");
    }

    #[test]
    fn requete_https() {
        let debut = std::time::Instant::now();
        let r = lire("https://api.github.com/zen", "Accept: text/plain\r\n", 10);
        println!("https : code {:?} en {} ms", r.as_ref().map(|x| x.0), debut.elapsed().as_millis());
        assert!(r.is_ok_and(|(code, _)| code >= 200));
    }

    #[test]
    fn serveur_absent() {
        let port = std::net::TcpListener::bind("127.0.0.1:0").unwrap().local_addr().unwrap().port();
        assert!(lire(&format!("http://127.0.0.1:{port}/"), "", 3).is_err());
    }
}
