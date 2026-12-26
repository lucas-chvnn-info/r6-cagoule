// Fenêtres et icône de la zone de notification.
// L'interface n'existe que tant qu'elle est ouverte : la fermer libère toute sa mémoire (WebView2).

use tauri::menu::{Menu, MenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::webview::PageLoadEvent;
use tauri::window::Color;
use tauri::{AppHandle, Manager, WebviewUrl, WebviewWindowBuilder};

const ICONE: &str = "principale";

/// Base commune des fenêtres. Dans l'essai de la CI (jamais dans une version publiée), elles se laissent piloter à distance.
fn fenetre<'a>(app: &'a AppHandle, nom: &str, page: WebviewUrl) -> WebviewWindowBuilder<'a, tauri::Wry, AppHandle> {
    let f = WebviewWindowBuilder::new(app, nom, page);
    #[cfg(debug_assertions)]
    if let Ok(port) = std::env::var("R6_CAGOULE_ESSAI_PORT") {
        return f.additional_browser_args(&format!("--disable-features=msWebOOUI,msPdfOOUI,msSmartScreenProtection --remote-debugging-port={port}"));
    }
    f
}

/// Essai de la CI : deux manches inventées, la fenêtre de fin de manche, puis le tableau s'ouvre et se referme comme avec Ctrl+X
#[cfg(debug_assertions)]
pub fn essai_tableau(app: &AppHandle) {
    use crate::degats_r6::{Bilan, JoueurDegats};
    let manche = |n: u32| Bilan {
        partie: "Match-2026-12-23_00-00-00-1".into(),
        mode: Some("solo_duo"),
        map: Some("Chalet".into()),
        manche: n,
        nous: 1,
        eux: n - 1,
        ma_mort: Some(crate::lieux_r6::MaMort { distance: Some(12), angle: Some(140), balles: Some(0), arme: Some("MP5".into()), recharge: true }),
        attaque: Some(true),
        moi: Some("Essai_0".into()),
        joueurs: (0..10u32)
            .map(|i| JoueurDegats {
                pseudo: format!("Essai_{i}"),
                equipe: if i < 5 { 0 } else { 1 },
                operateur: Some(if i < 5 { "Ash" } else { "Doc" }.into()),
                inflige: 40 + i * 10,
                soins: if i == 5 { 60 } else { 0 },
                ..Default::default()
            })
            .collect(),
        ..Default::default()
    };
    *app.state::<std::sync::Arc<crate::jeux::Etat>>().degats.lock().unwrap() = vec![manche(1), manche(2)];
    basculer_tableau(app, "scores");
    // Refermé comme avec Ctrl+X
    let app = app.clone();
    std::thread::spawn(move || {
        // Touche maintenue (Tab) : relâchée, la fenêtre se cache ; rappuyée, elle revient. Un raté se voit dans le diagnostic.
        let vue = |voulu: bool| {
            (0..150).any(|_| {
                std::thread::sleep(std::time::Duration::from_millis(100));
                app.get_webview_window("tableau").and_then(|f| f.hwnd().ok()).is_some_and(|h| {
                    (unsafe { windows_sys::Win32::UI::WindowsAndMessaging::IsWindowVisible(h.0 as windows_sys::Win32::Foundation::HWND) } != 0) == voulu
                })
            })
        };
        assert!(vue(true), "essai : tableau jamais affiché");
        cacher_tableau(&app);
        assert!(vue(false), "essai : tableau pas caché");
        montrer_tableau(&app, "scores");
        assert!(vue(true), "essai : tableau pas revenu");
        // Après : ouvrir le tableau enlève la fenêtre des dégâts
        ouvrir_degats(&app);
        // Clic molette : le tableau passe devant, puis rend la main. Noté pour l'essai, qui le vérifie.
        std::thread::sleep(std::time::Duration::from_secs(12));
        let prise = prendre_souris(&app) && souris_prise();
        std::thread::sleep(std::time::Duration::from_millis(500));
        let jeu = JEU.load(Ordering::SeqCst);
        rendre_souris(&app, true);
        std::thread::sleep(std::time::Duration::from_millis(300));
        let rendue = jeu != 0 && unsafe { windows_sys::Win32::UI::WindowsAndMessaging::GetForegroundWindow() } as isize == jeu;
        println!("ESSAI souris prise={prise} rendue={rendue}");
        std::thread::sleep(std::time::Duration::from_secs(18));
        // L'essai a pu passer sur le tracker : la touche de la vue montrée referme la fenêtre
        basculer_tableau(&app, vue_tableau(None));
    });
}

pub fn ouvrir_principale(app: &AppHandle) {
    if let Some(f) = app.get_webview_window("main") {
        let _ = f.unminimize();
        let _ = f.show();
        let _ = f.set_focus();
        return;
    }
    let app2 = app.clone();
    let _ = app.run_on_main_thread(move || {
        // Cachée et sur fond sombre jusqu'au chargement de la page : pas d'éclair blanc avant l'écran de démarrage
        let _ = fenetre(&app2, "main", WebviewUrl::App("index.html".into()))
            .title("R6 Cagoule")
            // Barre de titre sombre, même si Windows est en thème clair
            .theme(Some(tauri::Theme::Dark))
            .inner_size(1120.0, 740.0)
            .min_inner_size(920.0, 620.0)
            .center()
            .visible(false)
            // Fond du thème (--fond)
            .background_color(Color(21, 22, 24, 255))
            .on_page_load(|f, p| {
                if p.event() == PageLoadEvent::Finished {
                    // Ouverte agrandie sur tout l'écran
                    let _ = f.maximize();
                    let _ = f.show();
                    let _ = f.set_focus();
                }
            })
            .build();
    });
}

/// Change à chaque nouvelle manche : seule la dernière fenêtre ouverte se referme à son heure
static GENERATION_DEGATS: std::sync::atomic::AtomicU64 = std::sync::atomic::AtomicU64::new(0);

const DEGATS_TAILLE: (f64, f64) = (442.0, 470.0);

const DEGATS_DUREE: std::time::Duration = std::time::Duration::from_secs(20);

/// Après un clic : encore 25 s
const DEGATS_GARDEE: std::time::Duration = std::time::Duration::from_secs(25);

/// Dégâts de la manche, à gauche au milieu de l'écran pendant 20 s. Jamais activée, même quand on clique
/// sur ses boutons (le jeu garde le clavier et ne se réduit pas).
pub fn ouvrir_degats(app: &AppHandle) {
    // En train d'être placée : elle reste là, avec son exemple
    if PLACEMENT.load(Ordering::SeqCst) {
        return;
    }
    creer_degats(app);
    fermer_degats_dans(app, DEGATS_DUREE);
}

/// Ouverte depuis les réglages pour choisir sa place : elle attend, avec un exemple
static PLACEMENT: AtomicBool = AtomicBool::new(false);

pub fn degats_en_placement() -> bool {
    PLACEMENT.load(Ordering::SeqCst)
}

/// Place choisie par l'utilisateur (pixels de l'écran), gardée à part des réglages
fn fichier_place(app: &AppHandle) -> std::path::PathBuf {
    app.state::<std::sync::Arc<crate::jeux::Etat>>().stock.dossier().join("degats-place.json")
}

pub fn placer_degats(app: &AppHandle) {
    fermer_degats(app);
    PLACEMENT.store(true, Ordering::SeqCst);
    let app = app.clone();
    // La fenêtre d'avant finit de se fermer : deux fenêtres ne peuvent pas porter le même nom
    let _ = std::thread::Builder::new().name("degats-placer".into()).spawn(move || {
        for _ in 0..40 {
            if app.get_webview_window("degats").is_none() {
                break;
            }
            std::thread::sleep(std::time::Duration::from_millis(50));
        }
        creer_degats(&app);
    });
}

pub fn fermer_degats(app: &AppHandle) {
    PLACEMENT.store(false, Ordering::SeqCst);
    GENERATION_DEGATS.fetch_add(1, Ordering::SeqCst);
    if let Some(f) = app.get_webview_window("degats") {
        let _ = f.destroy();
    }
}

/// Glisser la fenêtre à la souris. `etape` : 0 = attrapée, 1 = déplacée, 2 = lâchée (sa place est gardée), 3 = place d'origine
pub fn glisser_degats(app: &AppHandle, etape: u8) {
    use windows_sys::Win32::UI::WindowsAndMessaging::*;
    static ECART: std::sync::Mutex<(i32, i32)> = std::sync::Mutex::new((0, 0));
    let Some(f) = app.get_webview_window("degats") else { return };
    let Ok(h) = f.hwnd() else { return };
    let h = h.0 as windows_sys::Win32::Foundation::HWND;
    if etape == 3 {
        // Vide plutôt qu'effacé : un fichier absent est relu dans sa copie de secours
        crate::secours::ecrire_serre(&fichier_place(app), &None::<(i32, i32)>);
        let (x, y) = place_degats(app);
        let _ = f.set_position(tauri::PhysicalPosition::new(x, y));
        return;
    }
    let (souris, cadre) = unsafe {
        let (mut p, mut c) = (std::mem::zeroed(), std::mem::zeroed());
        GetCursorPos(&mut p);
        GetWindowRect(h, &mut c);
        (p, c)
    };
    let mut ecart = ECART.lock().unwrap();
    match etape {
        0 => *ecart = (souris.x - cadre.left, souris.y - cadre.top),
        1 => unsafe {
            SetWindowPos(h, HWND_TOPMOST, souris.x - ecart.0, souris.y - ecart.1, 0, 0, SWP_NOSIZE | SWP_NOACTIVATE);
        },
        _ => crate::secours::ecrire_serre(&fichier_place(app), &Some((cadre.left, cadre.top))),
    }
}

/// Coin de la fenêtre des dégâts : la place choisie si elle est encore sur un écran, sinon à gauche au milieu
fn place_degats(app: &AppHandle) -> (i32, i32) {
    let choisie: Option<(i32, i32)> = crate::secours::lire_json(&fichier_place(app));
    if let Some((x, y)) = choisie {
        let visible = app.available_monitors().unwrap_or_default().iter().any(|e| {
            let (p, t) = (e.position(), e.size());
            // Au moins son en-tête, pour pouvoir la reprendre
            x + 200 > p.x && x + 100 < p.x + t.width as i32 && y >= p.y - 10 && y + 60 < p.y + t.height as i32
        });
        if visible {
            return (x, y);
        }
    }
    match app.primary_monitor() {
        Ok(Some(e)) => {
            let hauteur = DEGATS_TAILLE.1 * e.scale_factor();
            (e.position().x + (24.0 * e.scale_factor()) as i32, e.position().y + ((e.size().height as f64 - hauteur) / 2.0).max(0.0) as i32)
        }
        _ => (24, 160),
    }
}

fn creer_degats(app: &AppHandle) {
    // Déjà ouverte : elle se met à jour seule (signal « degats » envoyé avec le nouveau bilan)
    if app.get_webview_window("degats").is_none() {
        let app2 = app.clone();
        let _ = app.run_on_main_thread(move || {
            let (x, y) = place_degats(&app2);
            let f = fenetre(&app2, "degats", WebviewUrl::App("degats.html".into()))
                .title("R6 Cagoule – dégâts")
                .inner_size(DEGATS_TAILLE.0, DEGATS_TAILLE.1)
                .decorations(false)
                .transparent(true)
                .shadow(false)
                .always_on_top(true)
                .skip_taskbar(true)
                .resizable(false)
                .focused(false)
                // Jamais activable, dès sa création : le jeu ne perd pas la main
                .focusable(false)
                .visible(false)
                .build();
            if let Ok(f) = f {
                let _ = f.set_position(tauri::PhysicalPosition::new(x, y));
                // Ses boutons ne servent que si le jeu ne tient pas tout l'écran
                afficher_sans_activer(&f, !degats_en_placement() && crate::plein_ecran::occupe());
            }
        });
    }
}

pub fn garder_degats(app: &AppHandle) {
    fermer_degats_dans(app, DEGATS_GARDEE);
}

/// Ferme la fenêtre des dégâts après `duree`, sauf si elle a été rouverte ou gardée entre-temps
fn fermer_degats_dans(app: &AppHandle, duree: std::time::Duration) {
    use std::sync::atomic::Ordering;
    let generation = GENERATION_DEGATS.fetch_add(1, Ordering::SeqCst) + 1;
    let app3 = app.clone();
    let _ = std::thread::Builder::new().name("degats-fermeture".into()).spawn(move || {
        std::thread::sleep(duree);
        if GENERATION_DEGATS.load(Ordering::SeqCst) == generation {
            if let Some(f) = app3.get_webview_window("degats") {
                let _ = f.destroy();
            }
        }
    });
}

/// Laisse passer la souris au travers de la fenêtre, ou la rend cliquable.
/// C'est aussi ce qui garde l'image du jeu : Windows sort un jeu du plein écran dès qu'une fenêtre qui prend la souris
/// passe devant lui, mais pas pour une fenêtre qu'elle traverse (mesuré sur Windows avec un jeu d'essai DirectX 12).
/// Styles posés d'un coup, sans `set_ignore_cursor_events` qui réécrit les autres.
fn traverser(h: windows_sys::Win32::Foundation::HWND, oui: bool) {
    use windows_sys::Win32::UI::WindowsAndMessaging::*;
    unsafe {
        let ex = GetWindowLongPtrW(h, GWL_EXSTYLE) | (WS_EX_NOACTIVATE | WS_EX_TOOLWINDOW | WS_EX_LAYERED) as isize;
        let t = WS_EX_TRANSPARENT as isize;
        SetWindowLongPtrW(h, GWL_EXSTYLE, if oui { ex | t } else { ex & !t });
        SetLayeredWindowAttributes(h, 0, 255, LWA_ALPHA);
    }
}

/// Affiche une fenêtre par-dessus tout sans l'activer
fn afficher_sans_activer(f: &tauri::WebviewWindow, traverse: bool) {
    use windows_sys::Win32::UI::WindowsAndMessaging::*;
    let Ok(h) = f.hwnd() else { return };
    let h = h.0 as windows_sys::Win32::Foundation::HWND;
    traverser(h, traverse);
    unsafe {
        ShowWindow(h, SW_SHOWNOACTIVATE);
        SetWindowPos(h, HWND_TOPMOST, 0, 0, 0, 0, SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE);
    }
}

use std::sync::atomic::{AtomicBool, Ordering};
/// Le tableau est à l'écran (caché, il reste prêt un moment)
static VISIBLE: AtomicBool = AtomicBool::new(false);
/// Souris prise au jeu par le tableau : fenêtre du jeu, à remettre devant ensuite (0 = souris au jeu)
static JEU: std::sync::atomic::AtomicIsize = std::sync::atomic::AtomicIsize::new(0);
/// Le jeu était en plein écran exclusif quand le tableau s'est ouvert
static EXCLUSIF: AtomicBool = AtomicBool::new(false);
/// Clic molette depuis l'ouverture : le tableau passe devant parce qu'on l'a demandé
static DEMANDEE: AtomicBool = AtomicBool::new(false);
static VUE: std::sync::Mutex<&str> = std::sync::Mutex::new("scores");

pub fn tableau_visible() -> bool {
    VISIBLE.load(Ordering::SeqCst)
}

pub fn ouvert_en_exclusif() -> bool {
    EXCLUSIF.load(Ordering::SeqCst)
}

/// Le jeu doit rester devant pendant que le tableau s'affiche. S'il perd la main au profit de l'app, elle la lui rend.
/// Noté une fois par partie : le journal dit si l'image a pu se couper.
fn surveiller_devant(app: &AppHandle) {
    use crate::raccourci::premier_plan;
    use windows_sys::Win32::UI::WindowsAndMessaging::{GetForegroundWindow, SetForegroundWindow};
    static NOTE: std::sync::atomic::AtomicU32 = std::sync::atomic::AtomicU32::new(0);
    let (jeu, pid) = (unsafe { GetForegroundWindow() } as isize, premier_plan());
    if pid == std::process::id() || jeu == 0 {
        return;
    }
    let (app, exclusif) = (app.clone(), EXCLUSIF.load(Ordering::SeqCst));
    let _ = std::thread::Builder::new().name("jeu-devant".into()).spawn(move || {
        let (mut perdu, mut coupee) = (false, false);
        for _ in 0..20 {
            std::thread::sleep(std::time::Duration::from_millis(50));
            if DEMANDEE.load(Ordering::SeqCst) {
                return;
            }
            coupee |= exclusif && !crate::plein_ecran::exclusif();
            if premier_plan() == std::process::id() {
                perdu = true;
                unsafe { SetForegroundWindow(jeu as windows_sys::Win32::Foundation::HWND) };
            }
        }
        if NOTE.swap(pid, Ordering::SeqCst) != pid {
            let etat = app.state::<std::sync::Arc<crate::jeux::Etat>>();
            let garde = match (exclusif, coupee) {
                (false, _) => "non",
                (true, false) => "gardé",
                (true, true) => "perdu (l'image s'est coupée)",
            };
            crate::clips::noter(&etat.stock, &format!("Tableau ouvert : plein écran exclusif {garde}, le jeu {}", if perdu { "a perdu la main (rendue)" } else if premier_plan() == pid { "est resté devant" } else { "n'est plus devant" }));
        }
    });
}

pub fn souris_prise() -> bool {
    JEU.load(Ordering::SeqCst) != 0 || crate::souris::active()
}

/// Clic molette : le tableau passe au premier plan, le jeu lâche donc la souris. Faux si Windows refuse.
/// En plein écran exclusif, le jeu reste devant : la souris est lue à part (souris.rs).
pub fn prendre_souris(app: &AppHandle) -> bool {
    use tauri::Emitter;
    use windows_sys::Win32::UI::Input::KeyboardAndMouse::{SendInput, INPUT, INPUT_MOUSE};
    use windows_sys::Win32::UI::WindowsAndMessaging::{GetForegroundWindow, SetForegroundWindow};
    let Some(h) = app.get_webview_window("tableau").and_then(|f| f.hwnd().ok()) else { return false };
    let h = h.0 as windows_sys::Win32::Foundation::HWND;
    // En plein écran exclusif, prendre la main au jeu le réduirait (comme Alt+Tab)
    if EXCLUSIF.load(Ordering::SeqCst) || crate::plein_ecran::exclusif() {
        return crate::souris::prendre(app, h);
    }
    DEMANDEE.store(true, Ordering::SeqCst);
    traverser(h, false);
    let devant = unsafe {
        let jeu = GetForegroundWindow();
        SetForegroundWindow(h);
        if GetForegroundWindow() != h {
            // Windows réserve le premier plan au dernier programme qui a eu une entrée : un mouvement de souris nul suffit
            let mut rien: INPUT = std::mem::zeroed();
            rien.r#type = INPUT_MOUSE;
            SendInput(1, &rien, std::mem::size_of::<INPUT>() as i32);
            SetForegroundWindow(h);
        }
        let devant = (0..10).any(|_| {
            let oui = GetForegroundWindow() == h;
            if !oui {
                std::thread::sleep(std::time::Duration::from_millis(20));
            }
            oui
        });
        if devant && jeu != h {
            JEU.store(jeu as isize, Ordering::SeqCst);
        }
        devant
    };
    if !devant {
        traverser(h, true);
    }
    let _ = app.emit_to("tableau", "tableau_souris", souris_prise());
    devant
}

/// Rend la souris au jeu. `devant` : remettre aussi sa fenêtre au premier plan (non si l'utilisateur est parti ailleurs)
pub fn rendre_souris(app: &AppHandle, devant: bool) {
    use tauri::Emitter;
    crate::souris::lacher();
    let jeu = JEU.swap(0, Ordering::SeqCst);
    if jeu == 0 {
        return;
    }
    if let Some(h) = app.get_webview_window("tableau").and_then(|f| f.hwnd().ok()) {
        traverser(h.0 as windows_sys::Win32::Foundation::HWND, true);
    }
    if devant {
        unsafe { windows_sys::Win32::UI::WindowsAndMessaging::SetForegroundWindow(jeu as windows_sys::Win32::Foundation::HWND) };
    }
    let _ = app.emit_to("tableau", "tableau_souris", false);
}

/// Vue montrée par le tableau en jeu, changée d'abord si `nouvelle` est donnée
pub fn vue_tableau(nouvelle: Option<&str>) -> &'static str {
    let mut v = VUE.lock().unwrap();
    if let Some(n) = nouvelle {
        *v = if n == "tracker" { "tracker" } else { "scores" };
    }
    *v
}

/// Tableau de la partie : grand, au centre, par-dessus le jeu sans l'activer. Deux vues, une touche chacune :
/// la touche de la vue montrée referme la fenêtre, l'autre change de vue.
pub fn basculer_tableau(app: &AppHandle, vue: &'static str) {
    let avant = vue_tableau(None);
    vue_tableau(Some(vue));
    if let Some(f) = app.get_webview_window("tableau") {
        if avant != vue || !VISIBLE.load(Ordering::SeqCst) {
            return montrer_tableau(app, vue);
        }
        rendre_souris(app, true);
        VISIBLE.store(false, Ordering::SeqCst);
        let _ = f.destroy();
        touches_navigation(app, false);
        return;
    }
    montrer_tableau(app, vue);
}

/// Affiche le tableau sur cette vue ; la fenêtre cachée depuis peu revient aussitôt
pub fn montrer_tableau(app: &AppHandle, vue: &'static str) {
    vue_tableau(Some(vue));
    if !VISIBLE.swap(true, Ordering::SeqCst) {
        // Ouvrir le tableau enlève la fenêtre des dégâts : en plein écran, elle ne peut pas être cliquée
        fermer_degats(app);
        EXCLUSIF.store(crate::plein_ecran::exclusif(), Ordering::SeqCst);
        DEMANDEE.store(false, Ordering::SeqCst);
        surveiller_devant(app);
        touches_navigation(app, true);
    }
    if let Some(f) = app.get_webview_window("tableau") {
        use tauri::Emitter;
        let _ = app.emit_to("tableau", "tableau_vue", vue);
        let _ = app.run_on_main_thread(move || afficher_sans_activer(&f, !souris_prise()));
        return;
    }
    let app2 = app.clone();
    let _ = app.run_on_main_thread(move || {
        let (mut l, mut h): (f64, f64) = (1400.0, 780.0);
        let (mut x, mut y) = (40.0, 40.0);
        if let Ok(Some(ecran)) = app2.primary_monitor() {
            let echelle = ecran.scale_factor();
            let p = ecran.position().to_logical::<f64>(echelle);
            let t = ecran.size().to_logical::<f64>(echelle);
            l = l.min(t.width - 40.0);
            h = h.min(t.height - 20.0);
            x = p.x + ((t.width - l) / 2.0).max(0.0);
            y = p.y + ((t.height - h) / 2.0).max(0.0);
        }
        let f = fenetre(&app2, "tableau", WebviewUrl::App("tableau.html".into()))
            .title("R6 Cagoule – tableau")
            .inner_size(l, h)
            .position(x, y)
            .decorations(false)
            .transparent(true)
            .shadow(false)
            .always_on_top(true)
            .skip_taskbar(true)
            .resizable(false)
            .focused(false)
            // Jamais activable, dès sa création : le jeu ne perd pas la main
            .focusable(false)
            .visible(false)
            .build();
        // Touche déjà relâchée pendant l'ouverture : la fenêtre reste cachée, prête pour la prochaine fois
        if let Some(f) = f.ok().filter(|_| VISIBLE.load(Ordering::SeqCst)) {
            afficher_sans_activer(&f, true);
        }
    });
}

/// Touche relâchée : le tableau disparaît mais reste prêt, pour revenir sans attendre
pub fn cacher_tableau(app: &AppHandle) {
    rendre_souris(app, true);
    if VISIBLE.swap(false, Ordering::SeqCst) {
        touches_navigation(app, false);
    }
    if let Some(f) = app.get_webview_window("tableau") {
        let _ = app.run_on_main_thread(move || {
            if let Ok(h) = f.hwnd() {
                unsafe { windows_sys::Win32::UI::WindowsAndMessaging::ShowWindow(h.0 as windows_sys::Win32::Foundation::HWND, windows_sys::Win32::UI::WindowsAndMessaging::SW_HIDE) };
            }
        });
    }
}

/// Ferme le tableau seulement s'il est caché
pub fn oublier_tableau_cache(app: &AppHandle) {
    if !VISIBLE.load(Ordering::SeqCst) {
        fermer_tableau(app);
    }
}

pub fn fermer_tableau(app: &AppHandle) {
    rendre_souris(app, true);
    VISIBLE.store(false, Ordering::SeqCst);
    if let Some(f) = app.get_webview_window("tableau") {
        let _ = f.destroy();
    }
    touches_navigation(app, false);
}

/// ↑ ↓ Entrée pris seulement tant que le tableau est ouvert (le jeu et le chat les retrouvent ensuite)
fn touches_navigation(app: &AppHandle, prendre: bool) {
    let etat = app.state::<std::sync::Arc<crate::jeux::Etat>>();
    for (r, vk) in etat.touches_navigation.lock().unwrap().iter() {
        r.changer(0, if prendre { *vk } else { 0 });
    }
}

pub fn infobulle(app: &AppHandle, texte: &str) {
    if let Some(t) = app.tray_by_id(ICONE) {
        let _ = t.set_tooltip(Some(texte));
    }
}

pub fn creer_icone(app: &AppHandle) -> tauri::Result<()> {
    let ouvrir = MenuItem::with_id(app, "ouvrir", "Ouvrir R6 Cagoule", true, None::<&str>)?;
    let quitter = MenuItem::with_id(app, "quitter", "Quitter", true, None::<&str>)?;
    let menu = Menu::with_items(app, &[&ouvrir, &quitter])?;
    let mut icone = TrayIconBuilder::with_id(ICONE).tooltip("R6 Cagoule").menu(&menu).show_menu_on_left_click(false);
    if let Some(i) = app.default_window_icon() {
        icone = icone.icon(i.clone());
    }
    icone
        .on_menu_event(|app, e| match e.id.as_ref() {
            "ouvrir" => ouvrir_principale(app),
            "quitter" => app.exit(0),
            _ => {}
        })
        .on_tray_icon_event(|t, e| {
            if let TrayIconEvent::Click { button: MouseButton::Left, button_state: MouseButtonState::Up, .. } = e {
                ouvrir_principale(t.app_handle());
            }
        })
        .build(app)?;
    Ok(())
}
