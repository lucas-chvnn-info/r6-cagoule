// Souris du tableau quand R6 tient l'écran en plein écran exclusif. Une fenêtre qui prend la souris y coupe l'image du jeu :
// ici le jeu reste devant et le tableau reste traversé. Les mouvements sont lus par Windows (crochet WH_MOUSE_LL, dans l'app,
// rien dans le jeu) et la page dessine son propre curseur. Le crochet n'existe que pendant ce temps.
// Mesuré sur Windows avec un jeu d'essai : l'image ne se coupe pas, les messages de souris sont retenus, mais un jeu qui lit
// la souris brute (WM_INPUT) reçoit quand même mouvements et clics. La page agit donc au survol : cliquer pourrait tirer.

use std::sync::atomic::{AtomicBool, AtomicI32, AtomicU32, Ordering::SeqCst};
use std::sync::{mpsc, Mutex};
use std::time::{Duration, Instant};
use tauri::{AppHandle, Emitter};
use windows_sys::Win32::Foundation::{HWND, LPARAM, LRESULT, RECT, WPARAM};
use windows_sys::Win32::UI::WindowsAndMessaging::*;

static ACTIVE: AtomicBool = AtomicBool::new(false);
/// Curseur du tableau, en pixels depuis le coin de sa fenêtre, et taille de celle-ci
static X: AtomicI32 = AtomicI32::new(0);
static Y: AtomicI32 = AtomicI32::new(0);
static L: AtomicI32 = AtomicI32::new(0);
static H: AtomicI32 = AtomicI32::new(0);
static CLICS: AtomicU32 = AtomicU32::new(0);
static ROULETTE: AtomicI32 = AtomicI32::new(0);
/// Boutons dont l'appui a été gardé : leur relâchement l'est aussi (le jeu ne voit pas une moitié de clic)
static GARDES: AtomicU32 = AtomicU32::new(0);
static FIN: Mutex<Option<Instant>> = Mutex::new(None);

pub fn active() -> bool {
    ACTIVE.load(SeqCst)
}

/// Rendue à l'instant : le clic molette qui l'a rendue ne la reprend pas
pub fn vient_de_finir() -> bool {
    FIN.lock().unwrap().is_some_and(|t| t.elapsed() < Duration::from_millis(500))
}

unsafe extern "system" fn crochet(code: i32, w: WPARAM, l: LPARAM) -> LRESULT {
    if code == HC_ACTION as i32 {
        let m = unsafe { &*(l as *const MSLLHOOKSTRUCT) };
        let active = active();
        let bouton = |n: u32, bas: bool| {
            if bas {
                active && {
                    GARDES.fetch_or(n, SeqCst);
                    true
                }
            } else {
                GARDES.fetch_and(!n, SeqCst) & n != 0
            }
        };
        let garder = match w as u32 {
            WM_MOUSEMOVE if active => {
                // Le vrai curseur ne bouge pas : l'écart avec lui est le mouvement de la main
                let mut p = unsafe { std::mem::zeroed() };
                unsafe { GetCursorPos(&mut p) };
                X.store((X.load(SeqCst) + m.pt.x - p.x).clamp(0, L.load(SeqCst)), SeqCst);
                Y.store((Y.load(SeqCst) + m.pt.y - p.y).clamp(0, H.load(SeqCst)), SeqCst);
                true
            }
            WM_LBUTTONDOWN => {
                if active {
                    CLICS.fetch_add(1, SeqCst);
                }
                bouton(1, true)
            }
            WM_LBUTTONUP => bouton(1, false),
            WM_RBUTTONDOWN => bouton(2, true),
            WM_RBUTTONUP => bouton(2, false),
            WM_MBUTTONDOWN => {
                let garde = bouton(4, true);
                ACTIVE.store(false, SeqCst);
                garde
            }
            WM_MBUTTONUP => bouton(4, false),
            WM_MOUSEWHEEL if active => {
                ROULETTE.fetch_add((m.mouseData >> 16) as i16 as i32, SeqCst);
                true
            }
            _ => false,
        };
        if garder {
            return 1;
        }
    }
    unsafe { CallNextHookEx(std::ptr::null_mut(), code, w, l) }
}

/// La souris passe au tableau, sans que sa fenêtre passe devant le jeu
pub fn prendre(app: &AppHandle, fenetre: HWND) -> bool {
    if active() {
        return true;
    }
    let mut r: RECT = unsafe { std::mem::zeroed() };
    if unsafe { GetWindowRect(fenetre, &mut r) } == 0 {
        return false;
    }
    let (l, h) = (r.right - r.left - 1, r.bottom - r.top - 1);
    (L.store(l, SeqCst), H.store(h, SeqCst), X.store(l / 2, SeqCst), Y.store(h / 2, SeqCst));
    (CLICS.store(0, SeqCst), ROULETTE.store(0, SeqCst), GARDES.store(0, SeqCst));
    let (envoi, pose) = mpsc::channel();
    // Un fil qui ne fait que ça : Windows attend sa réponse à chaque mouvement
    let _ = std::thread::Builder::new().name("souris-tableau".into()).spawn(move || unsafe {
        let c = SetWindowsHookExW(WH_MOUSE_LL, Some(crochet), windows_sys::Win32::System::LibraryLoader::GetModuleHandleW(std::ptr::null()), 0);
        ACTIVE.store(!c.is_null(), SeqCst);
        let _ = envoi.send(!c.is_null());
        if c.is_null() {
            return;
        }
        let minuteur = SetTimer(std::ptr::null_mut(), 0, 15, None);
        let mut msg: MSG = std::mem::zeroed();
        let mut finie: Option<Instant> = None;
        while GetMessageW(&mut msg, std::ptr::null_mut(), 0, 0) > 0 {
            // Fini : encore le temps de garder le relâchement du dernier clic
            if !active() && (GARDES.load(SeqCst) == 0 || finie.get_or_insert_with(Instant::now).elapsed() > Duration::from_secs(1)) {
                break;
            }
        }
        KillTimer(std::ptr::null_mut(), minuteur);
        UnhookWindowsHookEx(c);
    });
    if !pose.recv_timeout(Duration::from_secs(1)).unwrap_or(false) {
        ACTIVE.store(false, SeqCst);
        return false;
    }
    let app = app.clone();
    let _ = std::thread::Builder::new().name("curseur-tableau".into()).spawn(move || {
        let _ = app.emit_to("tableau", "tableau_souris", true);
        let mut avant = (-1, -1);
        while active() {
            let ici = (X.load(SeqCst), Y.load(SeqCst));
            let (clics, roulette) = (CLICS.swap(0, SeqCst), ROULETTE.swap(0, SeqCst));
            if ici != avant || clics > 0 || roulette != 0 {
                avant = ici;
                let _ = app.emit_to("tableau", "tableau_curseur", (ici.0, ici.1, clics, roulette));
            }
            std::thread::sleep(Duration::from_millis(8));
        }
        *FIN.lock().unwrap() = Some(Instant::now());
        let _ = app.emit_to("tableau", "tableau_souris", false);
    });
    true
}

pub fn lacher() {
    ACTIVE.store(false, SeqCst);
}
