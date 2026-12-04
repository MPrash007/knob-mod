use crate::{post, Action};
use serde_json::Value;
use std::{
    env, fs,
    io::{BufRead, BufReader, Write},
    path::Path,
    process::{ChildStdin, Command, Stdio},
    sync::Mutex,
    thread,
};
use tauri::{AppHandle, Manager};

#[derive(Default)]
pub struct Input(Mutex<Option<ChildStdin>>);

impl Input {
    pub fn send(&self, command: Value) {
        let mut pipe = self.0.lock().unwrap();
        if let Some(stdin) = pipe.as_mut() {
            if writeln!(stdin, "{command}").is_err() {
                *pipe = None;
            }
        }
    }

    pub fn close(&self) {
        self.0.lock().unwrap().take();
    }
}

fn kreo_devices() -> Option<String> {
    const KEYBOARD: &str = "/dev/input/by-id/usb-Tecware_Alloy_75_Kreo_Hive_75-event-kbd";
    let events = Path::new("/sys/class/input");
    let real = fs::canonicalize(KEYBOARD).ok()?;
    let physical = fs::read_to_string(events.join(real.file_name()?).join("device/phys")).ok()?;
    let usb_port = physical.trim().rsplit_once('/')?.0;
    // The interface-01 by-id link can point at the keyboard or consumer-control node.
    let consumer = fs::read_dir(events)
        .ok()?
        .filter_map(Result::ok)
        .find(|entry| {
            let device = entry.path().join("device");
            entry.file_name().to_string_lossy().starts_with("event")
                && fs::read_to_string(device.join("name")).is_ok_and(|name| {
                    name.trim() == "Tecware Alloy 75 Kreo Hive 75 Consumer Control"
                })
                && fs::read_to_string(device.join("phys")).is_ok_and(|physical| {
                    physical
                        .trim()
                        .rsplit_once('/')
                        .is_some_and(|(port, _)| port == usb_port)
                })
        });
    Some(match consumer {
        Some(entry) => format!(
            "{KEYBOARD}:/dev/input/{}",
            entry.file_name().to_string_lossy()
        ),
        None => KEYBOARD.into(),
    })
}

pub fn start(app: AppHandle) -> std::io::Result<()> {
    let mut command = Command::new("/usr/bin/python3");
    if env::var_os("KNOB_MOD_DEVICES").is_none() {
        if let Some(devices) = kreo_devices() {
            command.env("KNOB_MOD_DEVICES", devices);
        }
    }
    let mut child = command
        .args(["-c", include_str!("../../../src/main/hook-linux.py")])
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .spawn()?;
    *app.state::<Input>().0.lock().unwrap() = child.stdin.take();
    let stdout = child.stdout.take().expect("piped stdout");

    thread::spawn(move || {
        for line in BufReader::new(stdout).lines().map_while(Result::ok) {
            let Ok(message) = serde_json::from_str::<Value>(&line) else {
                continue;
            };
            let action = match message["event"].as_str() {
                Some("ready") => {
                    println!("Kreo keyboard hook ready");
                    Some(Action::InputReady(true))
                }
                Some("volume-mute") => Some(Action::Press),
                Some("volume-up") => Some(Action::Turn(1)),
                Some("volume-down") => Some(Action::Turn(-1)),
                Some("escape" | "switch-start") => Some(Action::Hide),
                Some("log" | "error") => {
                    if let Some(text) = message["message"].as_str() {
                        app.state::<crate::Store>().log(text);
                    }
                    None
                }
                _ => None,
            };
            if let Some(action) = action {
                post(&app, action);
            }
        }
        app.state::<Input>().close();
        let _ = child.wait();
        post(&app, Action::InputReady(false));
    });
    Ok(())
}
