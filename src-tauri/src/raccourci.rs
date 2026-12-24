// Touche de sauvegarde des clips : raccourci global de Windows (RegisterHotKey), reçu même en plein jeu.
// Un seul fil qui dort dans sa boucle de messages.

use std::sync::mpsc;
use std::thread;
use std::time::Duration;
use windows_sys::Win32::System::Threading::GetCurrentThreadId;
use windows_sys::Win32::UI::Input::KeyboardAndMouse::{GetAsyncKeyState, RegisterHotKey, UnregisterHotKey, MOD_NOREPEAT};
use windows_sys::Win32::UI::WindowsAndMessaging::{GetForegroundWindow, GetMessageW, GetWindowThreadProcessId, PostThreadMessageW, MSG, WM_APP, WM_HOTKEY};

const ID: i32 = 1;

pub struct Raccourci {
    fil: u32,
    resultats: mpsc::Receiver<bool>,
}

/// Touches qui peuvent servir seules sans gêner la frappe (F1–F24, Pause, Inser…, pavé numérique)
pub fn seule_permise(vk: u32) -> bool {
    matches!(vk, 0x70..=0x87 | 0x13 | 0x91 | 0x2D | 0x24 | 0x23 | 0x21 | 0x22 | 0x60..=0x6F)
}

/// Touches à maintenir, lues sans les prendre au jeu : Tab et les deux boutons de côté de la souris
pub fn a_maintenir(modificateurs: u32, vk: u32) -> bool {
    modificateurs == 0 && matches!(vk, 0x09 | 0x05 | 0x06)
}

/// La touche est enfoncée en ce moment (Alt+Tab, Ctrl+Tab… ne comptent pas)
pub fn enfoncee(vk: u32) -> bool {
    let bas = |v: i32| unsafe { GetAsyncKeyState(v) } < 0;
    bas(vk as i32) && !(vk == 0x09 && [0x11, 0x12, 0x5B, 0x5C].into_iter().any(bas))
}

/// Programme de la fenêtre au premier plan
pub fn premier_plan() -> u32 {
    let mut pid = 0;
    unsafe { GetWindowThreadProcessId(GetForegroundWindow(), &mut pid) };
    pid
}

impl Raccourci {
    pub fn lancer(rappel: impl Fn() + Send + 'static) -> Option<Self> {
        let (envoi_fil, reception_fil) = mpsc::channel();
        let (envoi_res, resultats) = mpsc::channel();
        thread::Builder::new()
            .name("touche-clips".into())
            .spawn(move || unsafe {
                let _ = envoi_fil.send(GetCurrentThreadId());
                let mut msg: MSG = std::mem::zeroed();
                while GetMessageW(&mut msg, std::ptr::null_mut(), 0, 0) > 0 {
                    match msg.message {
                        WM_HOTKEY if msg.wParam == ID as usize => rappel(),
                        // Changement de touche : wParam = modificateurs, lParam = touche (0 = aucune)
                        WM_APP => {
                            UnregisterHotKey(std::ptr::null_mut(), ID);
                            let vk = msg.lParam as u32;
                            let ok = vk == 0 || RegisterHotKey(std::ptr::null_mut(), ID, msg.wParam as u32 | MOD_NOREPEAT, vk) != 0;
                            let _ = envoi_res.send(ok);
                        }
                        _ => {}
                    }
                }
            })
            .ok()?;
        let fil = reception_fil.recv_timeout(Duration::from_secs(2)).ok()?;
        Some(Self { fil, resultats })
    }

    /// Enregistre la touche (vk = 0 pour la retirer). Faux si une autre appli l'utilise déjà.
    pub fn changer(&self, modificateurs: u32, vk: u32) -> bool {
        while self.resultats.try_recv().is_ok() {}
        // Le fil peut ne pas avoir encore sa file de messages : on réessaie un peu
        for _ in 0..20 {
            if unsafe { PostThreadMessageW(self.fil, WM_APP, modificateurs as usize, vk as isize) } != 0 {
                return self.resultats.recv_timeout(Duration::from_secs(2)).unwrap_or(false);
            }
            thread::sleep(Duration::from_millis(50));
        }
        false
    }
}
