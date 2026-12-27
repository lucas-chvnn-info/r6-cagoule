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

/// Essai de la CI : deux manches inventées, que le pont de Deck Cagoule doit rendre
#[cfg(debug_assertions)]
pub fn essai_partie(app: &AppHandle) {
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
