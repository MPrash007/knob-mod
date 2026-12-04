use crate::{
    bind_shortcuts, hide, icon, launcher, post, refresh_icons,
    settings::{Item, Launch, Settings, Store},
    sync_input, Action, Dial,
};
use serde_json::{json, Value};
use std::{path::PathBuf, sync::Mutex};
use tauri::{AppHandle, Manager, WebviewUrl, WebviewWindow, WebviewWindowBuilder};
use tauri_plugin_dialog::DialogExt;

pub fn open(app: &AppHandle) -> tauri::Result<()> {
    if let Some(window) = app.get_webview_window("configure") {
        window.unminimize()?;
        return window.set_focus();
    }
    WebviewWindowBuilder::new(app, "configure", WebviewUrl::App("settings.html".into()))
        .title("Knob Mod Tauri")
        .inner_size(980.0, 640.0)
        .min_inner_size(720.0, 520.0)
        .decorations(false)
        .center()
        .build()?;
    Ok(())
}

fn require_configure(window: &WebviewWindow) -> Result<(), String> {
    if window.label() == "configure" {
        Ok(())
    } else {
        Err("Configure window required".into())
    }
}

fn snapshot(dial: &Dial) -> Value {
    json!({
        "settings": dial.settings,
        "images": dial.settings.items.iter().map(|item| icon(item, &dial.icons)).collect::<Vec<_>>(),
        "status": dial.status(),
    })
}

#[cfg(windows)]
pub fn send_snapshot(app: &AppHandle, dial: &Dial) {
    use tauri::Emitter;
    let _ = app.emit_to("configure", "studio-status", snapshot(dial));
}

#[tauri::command]
pub fn studio_get(app: AppHandle, window: WebviewWindow) -> Result<Value, String> {
    require_configure(&window)?;
    let state = app.state::<Mutex<Dial>>();
    let mut dial = state.lock().unwrap();
    refresh_icons(&app, &mut dial);
    app.state::<Store>().log("Configure opened");
    Ok(snapshot(&dial))
}

#[tauri::command]
pub fn studio_save(
    app: AppHandle,
    window: WebviewWindow,
    settings: Settings,
) -> Result<Value, String> {
    require_configure(&window)?;
    let state = app.state::<Mutex<Dial>>();
    let mut dial = state.lock().unwrap();
    let next = settings.normalize(true);
    app.state::<Store>()
        .save(&next)
        .map_err(|error| error.to_string())?;
    if dial.visible {
        hide(&app, &mut dial).map_err(|error| error.to_string())?;
    }
    let bind = next.show_tray != dial.settings.show_tray
        || serde_json::to_value(&next.shortcuts).ok()
            != serde_json::to_value(&dial.settings.shortcuts).ok()
        || !next.items.iter().map(|item| &item.shortcut).eq(dial
            .settings
            .items
            .iter()
            .map(|item| &item.shortcut));
    dial.settings = next;
    if !dial.settings.pause_fullscreen {
        dial.game_hold = false;
    }
    sync_input(&app, &dial);
    if bind {
        bind_shortcuts(&app, &mut dial);
    }
    refresh_icons(&app, &mut dial);
    Ok(snapshot(&dial))
}

#[tauri::command]
pub async fn studio_pick_exe(
    app: AppHandle,
    window: WebviewWindow,
) -> Result<Option<Value>, String> {
    require_configure(&window)?;
    tauri::async_runtime::spawn_blocking(move || {
        let dialog = app.dialog().file().set_title("Choose an application").set_parent(&window);
        let dialog = if cfg!(target_os = "linux") {
            dialog.set_directory("/usr/share/applications").add_filter("Applications", &["desktop", "AppImage"])
        } else {
            dialog.add_filter("Applications", &["exe", "lnk", "app"])
        };
        let path = dialog.add_filter("All files", &["*"]).blocking_pick_file()?.into_path().ok()?;
        let name = path.file_stem()?.to_string_lossy();
        let item = Item {
            label: name.into_owned(),
            launch: Launch::Exe { candidates: vec![path.to_string_lossy().into_owned()], args: vec![], fallback: None },
            ..Item::default()
        };
        Some(json!({ "name": item.label, "launch": item.launch, "icon": launcher::icon_image(&path,false) }))
    }).await.map_err(|error| error.to_string())
}

#[tauri::command]
pub async fn studio_pick_icon(
    app: AppHandle,
    window: WebviewWindow,
) -> Result<Option<String>, String> {
    require_configure(&window)?;
    tauri::async_runtime::spawn_blocking(move || {
        let path = app
            .dialog()
            .file()
            .set_title("Choose an icon")
            .set_parent(&window)
            .add_filter("Images", &["png", "jpg", "jpeg", "ico", "webp", "bmp"])
            .blocking_pick_file()?
            .into_path()
            .ok()?;
        launcher::icon_image(&path, true)
    })
    .await
    .map_err(|error| error.to_string())
}

#[tauri::command]
pub fn studio_test(app: AppHandle, window: WebviewWindow) -> Result<(), String> {
    require_configure(&window)?;
    post(&app, Action::Open);
    Ok(())
}

#[tauri::command]
pub async fn studio_open_path(
    app: AppHandle,
    window: WebviewWindow,
    which: String,
) -> Result<(), String> {
    require_configure(&window)?;
    let store = app.state::<Store>();
    let file: PathBuf = match which.as_str() {
        "menu" => store.menu.clone(),
        "log" => store.log.clone(),
        _ => return Err("Unknown file".into()),
    };
    tauri::async_runtime::spawn_blocking(move || {
        launcher::open_path(&file).map_err(|error| error.to_string())
    })
    .await
    .map_err(|error| error.to_string())?
}

#[tauri::command]
pub fn studio_window(window: WebviewWindow, action: String) -> Result<(), String> {
    require_configure(&window)?;
    match action.as_str() {
        "close" => window.destroy(),
        "minimize" => window.minimize(),
        "maximize" if window.is_maximized().map_err(|error| error.to_string())? => {
            window.unmaximize()
        }
        "maximize" => window.maximize(),
        _ => return Err("Unknown window action".into()),
    }
    .map_err(|error| error.to_string())
}
