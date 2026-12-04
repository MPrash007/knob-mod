use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::{
    fs,
    io::{self, Write},
    path::{Path, PathBuf},
};

const WINDOWS_DEFAULTS: &str = include_str!("../../../default-menu.json");
const LINUX_DEFAULTS: &str = include_str!("../linux-menu.json");
const MAX_SLOTS: usize = 12;

#[derive(Clone, Debug, Default, Deserialize, PartialEq, Serialize)]
#[serde(tag = "kind", rename_all = "lowercase")]
pub enum Launch {
    Exe {
        #[serde(default)]
        candidates: Vec<String>,
        #[serde(default, skip_serializing_if = "Vec::is_empty")]
        args: Vec<String>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        fallback: Option<String>,
    },
    App {
        #[serde(default)]
        candidates: Vec<String>,
    },
    Shell {
        target: String,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        fallback: Option<String>,
    },
    Keys {
        keys: String,
    },
    Script {
        command: String,
    },
    #[default]
    #[serde(other)]
    Unknown,
}

#[derive(Clone, Debug, Default, Deserialize, Serialize)]
#[serde(default, rename_all = "camelCase")]
pub struct Item {
    pub label: String,
    pub icon: String,
    pub icon_mode: String,
    pub icon_image: String,
    pub shortcut: String,
    pub launch: Launch,
}

#[derive(Clone, Debug, Default, Deserialize, Serialize)]
#[serde(default, rename_all = "camelCase")]
pub struct Profile {
    pub id: String,
    pub name: String,
    pub items: Vec<Item>,
}

#[derive(Clone, Debug, Deserialize, Serialize)]
#[serde(default, rename_all = "camelCase")]
pub struct Appearance {
    pub theme: String,
    pub dial_size: u32,
    pub icon_size: u32,
    pub hole_size: u32,
    pub blur: u32,
    pub tint: u32,
    pub boost: f64,
    pub icon_shape: String,
    pub dots: bool,
    pub live_glass: bool,
}

impl Default for Appearance {
    fn default() -> Self {
        Self {
            theme: "frosted".into(),
            dial_size: 340,
            icon_size: 44,
            hole_size: 160,
            blur: 10,
            tint: 12,
            boost: 1.8,
            icon_shape: "rounded".into(),
            dots: true,
            live_glass: false,
        }
    }
}

#[derive(Clone, Debug, Deserialize, Serialize)]
#[serde(default, rename_all = "camelCase")]
pub struct Knob {
    pub open_right: String,
    pub open_left: String,
    pub open_press: String,
    pub open_double: String,
    pub closed_turn: String,
    pub closed_press: String,
}

impl Default for Knob {
    fn default() -> Self {
        Self {
            open_right: "next".into(),
            open_left: "prev".into(),
            open_press: "launch".into(),
            open_double: "close".into(),
            closed_turn: "volume".into(),
            closed_press: "open".into(),
        }
    }
}

#[derive(Clone, Debug, Deserialize, Serialize)]
#[serde(default)]
pub struct Shortcuts {
    pub open: String,
    pub next: String,
    pub prev: String,
    pub close: String,
}

impl Default for Shortcuts {
    fn default() -> Self {
        Self {
            open: "CommandOrControl+Alt+Space".into(),
            next: "CommandOrControl+Alt+Right".into(),
            prev: "CommandOrControl+Alt+Left".into(),
            close: "Escape".into(),
        }
    }
}

#[derive(Clone, Debug, Deserialize, Serialize)]
#[serde(default, rename_all = "camelCase")]
pub struct Settings {
    pub debounce_ms: u64,
    pub idle_ms: u64,
    pub invert: bool,
    pub press_when_closed: String,
    pub wrap: bool,
    pub open_position: String,
    pub launch_timing: String,
    pub animation_ms: u64,
    pub start_with_windows: bool,
    pub show_tray: bool,
    pub tick_sound: bool,
    pub pause_fullscreen: bool,
    pub appearance: Appearance,
    pub shortcuts: Shortcuts,
    pub knob: Knob,
    pub profiles: Vec<Profile>,
    pub active_profile: String,
    pub rules: Vec<Value>,
    pub auto_switch: bool,
    pub items: Vec<Item>,
}

impl Default for Settings {
    fn default() -> Self {
        Self {
            debounce_ms: 110,
            idle_ms: 1500,
            invert: false,
            press_when_closed: "open".into(),
            wrap: true,
            open_position: "cursor".into(),
            launch_timing: "press".into(),
            animation_ms: 160,
            start_with_windows: false,
            show_tray: true,
            tick_sound: false,
            pause_fullscreen: false,
            appearance: Appearance::default(),
            shortcuts: Shortcuts::default(),
            knob: Knob::default(),
            profiles: vec![],
            active_profile: String::new(),
            rules: vec![],
            auto_switch: false,
            items: vec![],
        }
    }
}

fn normalize_items(items: &mut Vec<Item>) {
    items.truncate(MAX_SLOTS);
    for (index, item) in items.iter_mut().enumerate() {
        if item.label.is_empty() {
            item.label = format!("Slot {}", index + 1);
        }
        if item.icon.is_empty() {
            item.icon = "folder".into();
        }
        if !matches!(item.icon_mode.as_str(), "app" | "glyph" | "upload") {
            item.icon_mode = if item.icon_image.is_empty() {
                "app"
            } else {
                "upload"
            }
            .into();
        }
    }
}

impl Settings {
    pub fn normalize(mut self, from_editor: bool) -> Self {
        self.debounce_ms = self.debounce_ms.clamp(40, 400);
        self.idle_ms = self.idle_ms.clamp(400, 4000);
        self.animation_ms = self.animation_ms.clamp(40, 320);
        self.appearance.dial_size = self.appearance.dial_size.clamp(200, 560);
        self.appearance.icon_size = self.appearance.icon_size.clamp(18, 128);
        self.appearance.hole_size = self
            .appearance
            .hole_size
            .clamp(48, self.appearance.dial_size - 28);
        self.appearance.tint = self.appearance.tint.min(60);
        self.appearance.blur = self.appearance.blur.min(28);
        self.appearance.boost = self.appearance.boost.clamp(1.0, 2.4);
        self.appearance.live_glass = false;
        normalize_items(&mut self.items);
        if self.profiles.is_empty() {
            self.profiles.push(Profile {
                id: "work".into(),
                name: "Work".into(),
                items: self.items.clone(),
            });
        }
        for (index, profile) in self.profiles.iter_mut().enumerate() {
            if profile.id.is_empty() {
                profile.id = format!("profile-{}", index + 1);
            }
            if profile.name.is_empty() {
                profile.name = "Profile".into();
            }
            normalize_items(&mut profile.items);
        }
        let active = self
            .profiles
            .iter()
            .position(|profile| profile.id == self.active_profile)
            .unwrap_or(0);
        let profile = &mut self.profiles[active];
        self.active_profile.clone_from(&profile.id);
        if from_editor {
            profile.items.clone_from(&self.items);
        } else {
            self.items.clone_from(&profile.items);
        }
        if !from_editor && self.press_when_closed == "mute" {
            self.knob.closed_press = "mute".into();
        }
        self.press_when_closed.clone_from(&self.knob.closed_press);
        self
    }

    pub fn defaults() -> Self {
        serde_json::from_str::<Settings>(if cfg!(target_os = "linux") {
            LINUX_DEFAULTS
        } else {
            WINDOWS_DEFAULTS
        })
        .expect("valid bundled defaults")
        .normalize(false)
    }

    fn import(mut self) -> Self {
        if cfg!(target_os = "linux") {
            let windows: Settings =
                serde_json::from_str(WINDOWS_DEFAULTS).expect("valid Windows defaults");
            let linux: Settings =
                serde_json::from_str(LINUX_DEFAULTS).expect("valid Linux defaults");
            for item in self.items.iter_mut().chain(
                self.profiles
                    .iter_mut()
                    .flat_map(|profile| &mut profile.items),
            ) {
                if let Some(index) = windows
                    .items
                    .iter()
                    .position(|stock| stock.launch == item.launch)
                {
                    item.launch = linux.items[index].launch.clone();
                }
            }
        }
        self.normalize(false)
    }
}

pub struct Store {
    pub menu: PathBuf,
    pub log: PathBuf,
}

impl Store {
    pub fn open(directory: PathBuf, legacy: &Path, demo: bool) -> io::Result<(Self, Settings)> {
        fs::create_dir_all(&directory)?;
        let store = Self {
            menu: directory.join("menu.json"),
            log: directory.join("knob-mod.log"),
        };
        if demo {
            return Ok((store, Settings::defaults()));
        }
        let read = |path| -> io::Result<Settings> {
            let contents = fs::read(path)?;
            let raw: Value = serde_json::from_slice(&contents)?;
            if !raw["items"].is_array() && !raw["profiles"].is_array() {
                return Err(io::Error::new(
                    io::ErrorKind::InvalidData,
                    "menu.json needs an items or profiles array",
                ));
            }
            Ok(serde_json::from_value(raw)?)
        };
        if store.menu.exists() {
            let settings = read(store.menu.as_path())?.normalize(false);
            return Ok((store, settings));
        }
        let settings = if legacy.exists() {
            match read(legacy) {
                Ok(settings) => settings.import(),
                Err(error) => {
                    eprintln!(
                        "Could not import {}: {error}. The original menu was left untouched.",
                        legacy.display()
                    );
                    return Ok((store, Settings::defaults()));
                }
            }
        } else {
            Settings::defaults()
        };
        store.save(&settings)?;
        Ok((store, settings))
    }

    pub fn save(&self, settings: &Settings) -> io::Result<()> {
        let mut temp =
            tempfile::NamedTempFile::new_in(self.menu.parent().expect("menu directory"))?;
        serde_json::to_writer_pretty(&mut temp, settings)?;
        temp.write_all(b"\n")?;
        temp.as_file().sync_all()?;
        temp.persist(&self.menu)?;
        Ok(())
    }

    pub fn log(&self, message: &str) {
        eprintln!("{message}");
        if let Ok(mut log) = fs::OpenOptions::new()
            .create(true)
            .append(true)
            .open(&self.log)
        {
            let _ = writeln!(log, "{message}");
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn migrates_only_once_without_editing_the_electron_file() {
        let directory = tempfile::tempdir().unwrap();
        let legacy = directory.path().join("electron.json");
        let source = r#"{"items":[{"label":"My app","icon":"code","iconMode":"upload","iconImage":"data:image/png;base64,example","launch":{"kind":"script","command":"true"}}]}"#;
        fs::write(&legacy, source).unwrap();
        let target = directory.path().join("tauri");
        let (store, mut settings) = Store::open(target.clone(), &legacy, false).unwrap();
        assert_eq!(
            settings.items[0].icon_image,
            "data:image/png;base64,example"
        );
        settings.items[0].label = "Edited in Tauri".into();
        store.save(&settings.normalize(true)).unwrap();
        let (_, reloaded) = Store::open(target, &legacy, false).unwrap();
        assert_eq!(reloaded.items[0].label, "Edited in Tauri");
        assert_eq!(fs::read_to_string(&legacy).unwrap(), source);
    }

    #[test]
    fn a_corrupt_import_is_not_overwritten_or_migrated() {
        let directory = tempfile::tempdir().unwrap();
        let legacy = directory.path().join("electron.json");
        fs::write(&legacy, "{broken").unwrap();
        let (store, settings) =
            Store::open(directory.path().join("tauri"), &legacy, false).unwrap();
        assert!(!store.menu.exists());
        assert_eq!(fs::read_to_string(&legacy).unwrap(), "{broken");
        assert!(!settings.items.is_empty());
    }
}
