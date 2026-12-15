#![cfg_attr(all(windows, not(debug_assertions)), windows_subsystem = "windows")]

#[cfg(not(windows))]
mod input;
#[cfg(windows)]
#[path = "input_windows.rs"]
mod input;
mod launcher;
mod settings;
mod studio;

use input::Input;
use serde::Serialize;
use serde_json::json;
use settings::{Appearance, Item, Settings, Store};
use std::{
    collections::HashMap,
    env,
    path::PathBuf,
    sync::Mutex,
    thread,
    time::{Duration, Instant},
};
use tauri::{
    menu::{Menu, MenuItem},
    tray::TrayIconBuilder,
    AppHandle, Emitter, Manager, PhysicalPosition, RunEvent, State, WebviewUrl, WebviewWindow,
    WebviewWindowBuilder,
};
use tauri_plugin_global_shortcut::{GlobalShortcutExt, ShortcutState};

const KEEP_WARM: Duration = Duration::from_secs(30);

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct Payload {
    visible: bool,
    index: usize,
    opening: u64,
    revision: u64,
    items: Vec<Slot>,
    appearance: Appearance,
    animation_ms: u64,
    tick_sound: bool,
    tick: u64,
}

#[derive(Clone, Serialize)]
struct Slot {
    label: String,
    icon: String,
    image: Option<String>,
}

#[derive(Default)]
struct Dial {
    settings: Settings,
    index: usize,
    visible: bool,
    ready: bool,
    opening: u64,
    revision: u64,
    last_turn: Option<Instant>,
    started: Option<Instant>,
    cold: bool,
    timer: Option<tauri::async_runtime::JoinHandle<()>>,
    timer_epoch: u64,
    press_timer: Option<tauri::async_runtime::JoinHandle<()>>,
    icons: HashMap<PathBuf, Option<String>>,
    paused: bool,
    game_hold: bool,
    front_app: String,
    hook: bool,
    direction: String,
    misses: Vec<String>,
    tick: u64,
}

fn icon(item: &Item, icons: &HashMap<PathBuf, Option<String>>) -> Option<String> {
    match item.icon_mode.as_str() {
        "glyph" => None,
        "upload" => (!item.icon_image.is_empty()).then(|| item.icon_image.clone()),
        _ => launcher::icon_path(item)
            .and_then(|path| icons.get(&path).cloned().flatten())
            .or_else(|| (!item.icon_image.is_empty()).then(|| item.icon_image.clone())),
    }
}

impl Dial {
    fn payload(&self) -> Payload {
        Payload {
            visible: self.visible,
            index: self.index,
            opening: self.opening,
            revision: self.revision,
            items: self
                .settings
                .items
                .iter()
                .map(|item| Slot {
                    label: item.label.clone(),
                    icon: item.icon.clone(),
                    image: icon(item, &self.icons),
                })
                .collect(),
            appearance: self.settings.appearance.clone(),
            animation_ms: self.settings.animation_ms,
            tick_sound: self.settings.tick_sound,
            tick: self.tick,
        }
    }

    fn status(&self) -> serde_json::Value {
        json!({
            "hook": self.hook, "lastTurn": self.direction, "paused": self.paused,
            "frontApp": self.front_app, "gameHold": self.game_hold, "misses": self.misses,
            "version": env!("CARGO_PKG_VERSION"),
            "platform": if cfg!(windows) { "win32" } else if cfg!(target_os = "macos") { "darwin" } else { "linux" },
        })
    }

    fn suspended(&self) -> bool {
        self.paused || self.game_hold
    }
}

#[derive(Clone, Copy)]
enum Action {
    Open,
    Press,
    Turn(isize),
    Nudge(isize),
    Hide,
    Unload,
    Launch(usize),
    FinishPress(u64),
    Pause,
    InputReady(bool),
    Configure,
}

fn post(app: &AppHandle, action: Action) {
    let handle = app.clone();
    let _ = app.run_on_main_thread(move || {
        if let Err(error) = handle_action(&handle, action) {
            handle.state::<Store>().log(&format!("Dial: {error}"));
        }
    });
}

fn schedule(app: &AppHandle, dial: &mut Dial, action: Action, after: Duration) {
    if let Some(timer) = dial.timer.take() {
        timer.abort();
    }
    dial.timer_epoch += 1;
    let epoch = dial.timer_epoch;
    let app = app.clone();
    dial.timer = Some(tauri::async_runtime::spawn(async move {
        tokio::time::sleep(after).await;
        let handle = app.clone();
        let _ = app.run_on_main_thread(move || {
            let current = handle.state::<Mutex<Dial>>().lock().unwrap().timer_epoch;
            if current == epoch {
                if let Err(error) = handle_action(&handle, action) {
                    eprintln!("Prototype dial: {error}");
                }
            }
        });
    }));
}

fn position(window: &WebviewWindow, settings: &Settings) -> tauri::Result<()> {
    let cursor = window.cursor_position()?;
    let Some(monitor) = window.monitor_from_point(cursor.x, cursor.y)? else {
        return window.center();
    };
    let size = (f64::from(settings.appearance.dial_size) * monitor.scale_factor()).round() as i32;
    let area = monitor.work_area();
    let width = (area.size.width as i32 - size).max(0);
    let height = (area.size.height as i32 - size).max(0);
    let (x, y) = if settings.open_position == "cursor" {
        (
            cursor.x.round() as i32 - size / 2,
            cursor.y.round() as i32 - size / 2,
        )
    } else {
        let spot = settings.open_position.as_str();
        let x = if spot.ends_with("left") {
            24
        } else if spot.ends_with("right") {
            width - 24
        } else {
            width / 2
        };
        let y = if spot.starts_with("top") {
            24
        } else if spot.starts_with("bottom") {
            height - 24
        } else {
            height / 2
        };
        (area.position.x + x, area.position.y + y)
    };
    let x = x.clamp(area.position.x, area.position.x + width);
    let y = y.clamp(area.position.y, area.position.y + height);
    window.set_position(PhysicalPosition::new(x, y))
}

fn show(window: &WebviewWindow) -> tauri::Result<()> {
    window.show()?;
    // The X11 window must exist before Tao can set its input shape.
    window.set_ignore_cursor_events(true)
}

fn open(app: &AppHandle, dial: &mut Dial) -> tauri::Result<()> {
    if dial.settings.items.is_empty() || dial.suspended() {
        return Ok(());
    }
    let started = Instant::now();
    let size = f64::from(dial.settings.appearance.dial_size);
    let existing = app.get_webview_window("dial");
    let cold = existing.is_none();
    let window = match existing {
        Some(window) => window,
        None => {
            let window =
                WebviewWindowBuilder::new(app, "dial", WebviewUrl::App("index.html".into()))
                    .title("Knob Mod Tauri Dial")
                    .inner_size(size, size)
                    .visible(false)
                    .focused(false)
                    .focusable(false)
                    .resizable(false)
                    .decorations(false)
                    .shadow(false)
                    .transparent(true)
                    .always_on_top(true)
                    .skip_taskbar(true)
                    .build()?;
            dial.ready = false;
            window
        }
    };
    window.set_size(tauri::LogicalSize::new(size, size))?;
    if let Err(error) = position(&window, &dial.settings) {
        eprintln!("Could not position the dial at the cursor: {error}");
    }
    dial.visible = true;
    dial.index = 0;
    dial.last_turn = None;
    dial.opening += 1;
    dial.revision += 1;
    dial.started = Some(started);
    dial.cold = cold;
    if dial.ready {
        window.emit("dial-state", dial.payload())?;
        show(&window)?;
    }
    app.state::<Input>()
        .send(json!({ "cmd": "menu", "open": true }));
    let idle = Duration::from_millis(dial.settings.idle_ms);
    schedule(app, dial, Action::Hide, idle);
    refresh_icons(app, dial);
    Ok(())
}

fn launch(app: &AppHandle, item: &Item) {
    let item = item.clone();
    let app = app.clone();
    thread::spawn(move || {
        if let Err(error) = launcher::launch(&item) {
            app.state::<Store>()
                .log(&format!("Could not launch {}: {error}", item.label));
        }
    });
}

fn push_status(app: &AppHandle, dial: &Dial) {
    let _ = app.emit_to(
        "configure",
        "studio-status",
        json!({ "status": dial.status() }),
    );
}

fn refresh_icons(app: &AppHandle, dial: &mut Dial) {
    let mut pending = Vec::new();
    for item in &dial.settings.items {
        if item.icon_mode != "app" {
            continue;
        }
        if let Some(path) = launcher::icon_path(item) {
            if let std::collections::hash_map::Entry::Vacant(entry) = dial.icons.entry(path.clone())
            {
                entry.insert(None);
                pending.push(path);
            }
        }
    }
    if pending.is_empty() {
        return;
    }
    let handle = app.clone();
    thread::spawn(move || {
        let images: Vec<_> = pending
            .into_iter()
            .map(|path| {
                let image = launcher::icon_image(&path, false);
                (path, image)
            })
            .collect();
        let app = handle.clone();
        let _ = handle.run_on_main_thread(move || {
            let state = app.state::<Mutex<Dial>>();
            let mut dial = state.lock().unwrap();
            dial.icons.extend(images);
            dial.revision += 1;
            if dial.visible {
                if let Some(window) = app.get_webview_window("dial") {
                    let _ = window.emit("dial-state", dial.payload());
                }
            }
            let images = dial
                .settings
                .items
                .iter()
                .map(|item| icon(item, &dial.icons))
                .collect::<Vec<_>>();
            let _ = app.emit_to("configure", "studio-status", json!({ "images": images }));
        });
    });
}

fn sync_input(app: &AppHandle, dial: &Dial) {
    let knob = &dial.settings.knob;
    let mut closed = Vec::new();
    let mut open = vec!["volume-mute"];
    if knob.closed_turn != "volume" {
        closed.extend(["volume-up", "volume-down"]);
    }
    if knob.closed_press != "mute" {
        closed.push("volume-mute");
    }
    for (sign, event) in [(true, "volume-up"), (false, "volume-down")] {
        let action = if sign ^ dial.settings.invert {
            &knob.open_right
        } else {
            &knob.open_left
        };
        if action != "volume" {
            open.push(event);
        }
    }
    let hook = app.state::<Input>();
    hook.send(json!({"cmd": "capture", "on": knob.closed_turn != "volume", "bindings": { "closed": closed, "open": open }}));
    hook.send(json!({"cmd": if dial.suspended() { "pause" } else { "resume" }}));
    hook.send(json!({"cmd": "menu", "open": dial.visible}));
    hook.send(json!({"cmd": "foreground", "on": dial.settings.auto_switch || dial.settings.pause_fullscreen}));
}

#[cfg(windows)]
fn foreground(handle: &AppHandle, name: String, fullscreen: bool) {
    let app = handle.clone();
    let _ = handle.run_on_main_thread(move || {
        let state = app.state::<Mutex<Dial>>();
        let mut dial = state.lock().unwrap();
        dial.front_app = name;
        let game_hold = dial.settings.pause_fullscreen && fullscreen;
        let mut changed = dial.game_hold != game_hold;
        dial.game_hold = game_hold;
        if game_hold {
            let _ = hide(&app, &mut dial);
        }
        if dial.settings.auto_switch
            && !app
                .get_webview_window("configure")
                .is_some_and(|window| window.is_focused().unwrap_or(false))
        {
            let profile = dial
                .settings
                .rules
                .iter()
                .find(|rule| {
                    rule["process"]
                        .as_str()
                        .is_some_and(|process| process.eq_ignore_ascii_case(&dial.front_app))
                })
                .and_then(|rule| rule["profileId"].as_str());
            if let Some(profile) = profile.filter(|id| {
                *id != dial.settings.active_profile
                    && dial
                        .settings
                        .profiles
                        .iter()
                        .any(|profile| profile.id == *id)
            }) {
                let mut settings = dial.settings.clone();
                settings.active_profile = profile.into();
                let settings = settings.normalize(false);
                if let Err(error) = app.state::<Store>().save(&settings) {
                    app.state::<Store>()
                        .log(&format!("Could not save the active profile: {error}"));
                } else {
                    let _ = hide(&app, &mut dial);
                    dial.settings = settings;
                    bind_shortcuts(&app, &mut dial);
                    refresh_icons(&app, &mut dial);
                    studio::send_snapshot(&app, &dial);
                    changed = true;
                }
            }
        }
        if changed {
            sync_input(&app, &dial);
        }
        push_status(&app, &dial);
    });
}

fn bind_shortcuts(app: &AppHandle, dial: &mut Dial) {
    let global = app.global_shortcut();
    let _ = global.unregister_all();
    dial.misses.clear();
    let s = &dial.settings.shortcuts;
    let configure = "CommandOrControl+Alt+K";
    let shortcuts = [
        (configure, Action::Configure),
        (&s.open, Action::Open),
        (&s.next, Action::Nudge(1)),
        (&s.prev, Action::Nudge(-1)),
        (&s.close, Action::Hide),
    ];
    for (shortcut, action) in shortcuts.into_iter().chain(
        dial.settings
            .items
            .iter()
            .enumerate()
            .map(|(index, item)| (item.shortcut.as_str(), Action::Launch(index))),
    ) {
        if shortcut.is_empty() || shortcut == "Escape" {
            continue;
        }
        if global
            .on_shortcut(shortcut, move |app, _, event| {
                if event.state == ShortcutState::Pressed {
                    post(app, action);
                }
            })
            .is_err()
        {
            dial.misses.push(shortcut.into());
        }
    }
    if let Some(tray) = app.tray_by_id("main") {
        // Keep a way back to Configure if the global shortcut is unavailable.
        let _ = tray.set_visible(
            dial.settings.show_tray || dial.misses.iter().any(|shortcut| shortcut == configure),
        );
    }
}

fn update_turn(
    app: &AppHandle,
    dial: &mut Dial,
    direction: isize,
    use_binding: bool,
) -> tauri::Result<()> {
    let right = (direction > 0) ^ (use_binding && dial.settings.invert);
    dial.direction = if right { "right" } else { "left" }.into();
    push_status(app, dial);
    let knob = &dial.settings.knob;
    let action = if !use_binding {
        if right {
            "next"
        } else {
            "prev"
        }
    } else if dial.visible {
        if right {
            &knob.open_right
        } else {
            &knob.open_left
        }
    } else {
        &knob.closed_turn
    };
    if !dial.visible {
        if action == "open" {
            return open(app, dial);
        }
        return Ok(());
    }
    let now = Instant::now();
    let delay = Duration::from_millis(dial.settings.debounce_ms);
    if matches!(action, "next" | "prev")
        && dial
            .last_turn
            .is_none_or(|last| now.duration_since(last) >= delay)
    {
        let delta = if action == "prev" { -1 } else { 1 };
        let count = dial.settings.items.len() as isize;
        let next = dial.index as isize + delta;
        dial.index = if dial.settings.wrap {
            next.rem_euclid(count)
        } else {
            next.clamp(0, count - 1)
        } as usize;
        dial.last_turn = Some(now);
        dial.revision += 1;
        dial.tick += 1;
        if let Some(window) = app.get_webview_window("dial") {
            window.emit("dial-state", dial.payload())?;
        }
    }
    let idle = Duration::from_millis(dial.settings.idle_ms);
    schedule(app, dial, Action::Hide, idle);
    Ok(())
}

fn hide(app: &AppHandle, dial: &mut Dial) -> tauri::Result<()> {
    if let Some(timer) = dial.press_timer.take() {
        timer.abort();
    }
    if !dial.visible {
        return Ok(());
    }
    dial.visible = false;
    dial.started = None;
    dial.revision += 1;
    app.state::<Input>()
        .send(json!({"cmd": "menu", "open": false}));
    schedule(app, dial, Action::Unload, KEEP_WARM);
    if let Some(window) = app.get_webview_window("dial") {
        window.emit("dial-state", dial.payload())?;
        let handle = app.clone();
        let ticket = dial.opening;
        let animation = Duration::from_millis(dial.settings.animation_ms);
        tauri::async_runtime::spawn(async move {
            tokio::time::sleep(animation).await;
            let app = handle.clone();
            let _ = handle.run_on_main_thread(move || {
                let state = app.state::<Mutex<Dial>>();
                let dial = state.lock().unwrap();
                if !dial.visible && dial.opening == ticket {
                    let _ = window.hide();
                }
            });
        });
    }
    Ok(())
}

fn handle_action(app: &AppHandle, action: Action) -> tauri::Result<()> {
    if matches!(action, Action::Configure) {
        handle_action(app, Action::Hide)?;
        return studio::open(app);
    }
    let state = app.state::<Mutex<Dial>>();
    let mut dial = state.lock().unwrap();
    match action {
        Action::Open if !dial.visible => return open(app, &mut dial),
        Action::Press if !dial.visible && dial.settings.knob.closed_press != "mute" => {
            return open(app, &mut dial)
        }
        Action::Turn(direction) if !dial.suspended() => {
            return update_turn(app, &mut dial, direction, true)
        }
        Action::Nudge(direction) if !dial.suspended() => {
            if !dial.visible {
                open(app, &mut dial)?;
            }
            return update_turn(app, &mut dial, direction, false);
        }
        Action::Press if dial.visible => {
            if dial.press_timer.is_some() || dial.settings.knob.open_press == "close" {
                hide(app, &mut dial)?;
            } else if dial.settings.knob.open_press == "launch" {
                if dial.settings.knob.open_double == "close" {
                    let opening = dial.opening;
                    let app = app.clone();
                    dial.press_timer = Some(tauri::async_runtime::spawn(async move {
                        tokio::time::sleep(Duration::from_millis(260)).await;
                        post(&app, Action::FinishPress(opening));
                    }));
                } else {
                    let item = dial.settings.items[dial.index].clone();
                    hide(app, &mut dial)?;
                    launch(app, &item);
                }
            }
        }
        Action::FinishPress(opening)
            if dial.visible && dial.opening == opening && dial.press_timer.is_some() =>
        {
            let item = dial.settings.items[dial.index].clone();
            hide(app, &mut dial)?;
            launch(app, &item);
        }
        Action::Launch(index) if !dial.suspended() => {
            if let Some(item) = dial.settings.items.get(index).cloned() {
                hide(app, &mut dial)?;
                launch(app, &item);
            }
        }
        Action::Hide => hide(app, &mut dial)?,
        Action::Pause => {
            dial.paused = !dial.paused;
            hide(app, &mut dial)?;
            sync_input(app, &dial);
            push_status(app, &dial);
            if let Some(tray) = app.tray_by_id("main") {
                let _ = tray.set_tooltip(Some(if dial.paused {
                    "Knob Mod — paused"
                } else {
                    "Knob Mod Tauri"
                }));
            }
        }
        Action::InputReady(ready) => {
            dial.hook = ready;
            if ready {
                sync_input(app, &dial);
            }
            push_status(app, &dial);
        }
        Action::Unload if !dial.visible => {
            if let Some(window) = app.get_webview_window("dial") {
                window.destroy()?;
                dial.ready = false;
                println!("idle webview unloaded");
            }
        }
        _ => {}
    }
    Ok(())
}

#[tauri::command]
fn dial_ready(window: WebviewWindow, state: State<Mutex<Dial>>) -> Result<Payload, String> {
    let mut dial = state.lock().unwrap();
    dial.ready = true;
    if dial.visible {
        show(&window).map_err(|error| error.to_string())?;
    }
    Ok(dial.payload())
}

#[tauri::command]
fn dial_painted(opening: u64, state: State<Mutex<Dial>>) {
    let mut dial = state.lock().unwrap();
    if dial.opening == opening {
        if let Some(started) = dial.started.take() {
            let kind = if dial.cold { "cold" } else { "warm" };
            println!(
                "{kind} dial ready after {} ms",
                started.elapsed().as_millis()
            );
        }
    }
}

fn main() {
    let benchmark = env::args().any(|argument| argument == "--benchmark");
    let demo = benchmark || env::args().any(|argument| argument == "--demo");
    let app = tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, _, _| {
            post(app, Action::Configure)
        }))
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_global_shortcut::Builder::new().build())
        .manage(Mutex::new(Dial::default()))
        .manage(Input::default())
        .invoke_handler(tauri::generate_handler![
            dial_ready,
            dial_painted,
            studio::studio_get,
            studio::studio_save,
            studio::studio_pick_exe,
            studio::studio_pick_icon,
            studio::studio_test,
            studio::studio_open_path,
            studio::studio_window,
        ])
        .setup(move |app| {
            let directory = app.path().app_config_dir()?;
            let legacy = app.path().config_dir()?.join("knob-mod/menu.json");
            let (store, settings) = Store::open(directory, &legacy, benchmark)?;
            store.log("Knob Mod Tauri started");
            app.manage(store);
            let state = app.state::<Mutex<Dial>>();
            let mut dial = state.lock().unwrap();
            dial.settings = settings;
            let menu = Menu::with_items(
                app,
                &[
                    &MenuItem::with_id(app, "configure", "Configure", true, None::<&str>)?,
                    &MenuItem::with_id(app, "open", "Open dial", true, None::<&str>)?,
                    &MenuItem::with_id(app, "press", "Test knob press", true, None::<&str>)?,
                    &MenuItem::with_id(app, "left", "Turn left", true, None::<&str>)?,
                    &MenuItem::with_id(app, "right", "Turn right", true, None::<&str>)?,
                    &MenuItem::with_id(
                        app,
                        "pause",
                        "Pause / resume knob control",
                        true,
                        None::<&str>,
                    )?,
                    &MenuItem::with_id(app, "quit", "Quit Knob Mod Tauri", true, None::<&str>)?,
                ],
            )?;
            TrayIconBuilder::with_id("main")
                .icon(app.default_window_icon().expect("prototype icon").clone())
                .menu(&menu)
                .on_menu_event(|app, event| match event.id().as_ref() {
                    "configure" => post(app, Action::Configure),
                    "open" => post(app, Action::Open),
                    "press" => post(app, Action::Press),
                    "left" => post(app, Action::Turn(-1)),
                    "right" => post(app, Action::Turn(1)),
                    "pause" => post(app, Action::Pause),
                    "quit" => app.exit(0),
                    _ => {}
                })
                .build(app)?;
            if !benchmark {
                bind_shortcuts(app.handle(), &mut dial);
            }
            drop(dial);
            println!("Knob Mod Tauri tray ready");
            if !demo && cfg!(any(target_os = "linux", windows)) {
                if let Err(error) = input::start(app.handle().clone()) {
                    eprintln!("Could not start keyboard hook: {error}");
                }
            }
            if benchmark {
                let handle = app.handle().clone();
                thread::spawn(move || {
                    thread::sleep(Duration::from_secs(2));
                    post(&handle, Action::Open);
                    thread::sleep(Duration::from_secs(4));
                    post(&handle, Action::Open);
                });
            }
            Ok(())
        })
        .build(tauri::generate_context!())
        .expect("start the Knob Mod Tauri prototype");
    app.run(|handle, event| match event {
        RunEvent::ExitRequested {
            api, code: None, ..
        } => api.prevent_exit(),
        RunEvent::Exit => handle.state::<Input>().close(),
        _ => {}
    });
}
