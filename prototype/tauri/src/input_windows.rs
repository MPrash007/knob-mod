use crate::{post, Action};
use serde_json::Value;
use std::{
    cell::RefCell,
    collections::HashSet,
    io,
    mem::{size_of, zeroed},
    ptr::{null, null_mut},
    sync::{mpsc, Mutex},
    thread::{self, JoinHandle},
};
use tauri::{AppHandle, Manager};
use windows_sys::Win32::{
    Foundation::{CloseHandle, HWND, LPARAM, LRESULT, RECT, WPARAM},
    Graphics::Gdi::{GetMonitorInfoW, MonitorFromWindow, MONITORINFO, MONITOR_DEFAULTTONEAREST},
    System::{
        LibraryLoader::GetModuleHandleW,
        Threading::{
            GetCurrentThreadId, OpenProcess, QueryFullProcessImageNameW,
            PROCESS_QUERY_LIMITED_INFORMATION,
        },
    },
    UI::{
        Accessibility::{SetWinEventHook, UnhookWinEvent, HWINEVENTHOOK},
        Input::KeyboardAndMouse::{
            GetAsyncKeyState, SendInput, INPUT, INPUT_0, INPUT_KEYBOARD, KEYBDINPUT,
            KEYEVENTF_EXTENDEDKEY, KEYEVENTF_KEYUP,
        },
        WindowsAndMessaging::{
            CallNextHookEx, DispatchMessageW, GetForegroundWindow, GetMessageW, GetWindowRect,
            GetWindowThreadProcessId, PeekMessageW, PostThreadMessageW, SetWindowsHookExW,
            TranslateMessage, UnhookWindowsHookEx, EVENT_OBJECT_LOCATIONCHANGE,
            EVENT_SYSTEM_FOREGROUND, KBDLLHOOKSTRUCT, LLKHF_INJECTED, LLKHF_UP, MSG, PM_NOREMOVE,
            WH_KEYBOARD_LL, WINEVENT_OUTOFCONTEXT, WM_APP, WM_QUIT,
        },
    },
};

const UPDATE: u32 = WM_APP + 1;
const FLUSH: u32 = WM_APP + 2;
const CTRL: [u16; 2] = [0xa2, 0xa3];
const ALT: u16 = 0xa4;
const SHIFT: u16 = 0xa0;
const TAB: u16 = 0x09;
const ESCAPE: u16 = 0x1b;
const UP: u16 = 0xaf;
const DOWN: u16 = 0xae;
const MUTE: u16 = 0xad;

struct Host {
    app: AppHandle,
    pause: bool,
    open: bool,
    active: bool,
    closed_keys: HashSet<String>,
    open_keys: HashSet<String>,
    held: HashSet<u16>,
    swallowed: HashSet<u16>,
    outgoing: Vec<(u16, bool)>,
    watch_front: bool,
    last_front: Option<(usize, bool)>,
}

impl Host {
    fn finish(&mut self, cancel: bool) {
        if !self.active {
            return;
        }
        if cancel {
            self.outgoing.extend([(ESCAPE, true), (ESCAPE, false)]);
        }
        self.outgoing.push((ALT, false));
        self.outgoing
            .extend(self.held.iter().map(|&key| (key, true)));
        self.active = false;
    }

    fn command(&mut self, command: Value) {
        match command["cmd"].as_str() {
            Some("pause") => {
                self.pause = true;
                self.finish(true);
            }
            Some("resume") => self.pause = false,
            Some("menu") => self.open = command["open"] == true,
            Some("capture") => {
                let bindings = |mode| {
                    command["bindings"][mode]
                        .as_array()
                        .into_iter()
                        .flatten()
                        .filter_map(Value::as_str)
                        .map(str::to_owned)
                        .collect()
                };
                self.closed_keys = bindings("closed");
                self.open_keys = bindings("open");
            }
            Some("foreground") => {
                let enabled = command["on"] == true;
                if self.watch_front != enabled {
                    self.watch_front = enabled;
                    self.last_front = None;
                    if enabled {
                        unsafe { self.foreground(GetForegroundWindow()) };
                    }
                }
            }
            _ => {}
        }
    }

    unsafe fn foreground(&mut self, window: HWND) {
        if !self.watch_front || window.is_null() {
            return;
        }
        let mut rect: RECT = unsafe { zeroed() };
        let mut area = MONITORINFO {
            cbSize: size_of::<MONITORINFO>() as u32,
            ..unsafe { zeroed() }
        };
        let monitor = unsafe { MonitorFromWindow(window, MONITOR_DEFAULTTONEAREST) };
        let fullscreen = unsafe {
            GetWindowRect(window, &mut rect) != 0 && GetMonitorInfoW(monitor, &mut area) != 0
        } && rect.right - rect.left >= 400
            && rect.bottom - rect.top >= 300
            && (rect.left - area.rcMonitor.left).abs() < 8
            && (rect.top - area.rcMonitor.top).abs() < 8
            && (rect.right - area.rcMonitor.right).abs() < 16
            && (rect.bottom - area.rcMonitor.bottom).abs() < 16;
        let signature = (window as usize, fullscreen);
        if self.last_front == Some(signature) {
            return;
        }
        let mut pid = 0;
        unsafe { GetWindowThreadProcessId(window, &mut pid) };
        if pid == std::process::id() {
            return;
        }
        let process = unsafe { OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, 0, pid) };
        if process.is_null() {
            return;
        }
        let mut path = [0_u16; 1024];
        let mut len = path.len() as u32;
        let found = unsafe { QueryFullProcessImageNameW(process, 0, path.as_mut_ptr(), &mut len) };
        unsafe { CloseHandle(process) };
        if found == 0 {
            return;
        }
        self.last_front = Some(signature);
        let path = String::from_utf16_lossy(&path[..len as usize]);
        let name = path.rsplit('\\').next().unwrap_or(&path).to_owned();
        let is_shell = name.eq_ignore_ascii_case("explorer.exe");
        crate::foreground(&self.app, name, fullscreen && !is_shell);
    }

    fn key(&mut self, key: u16, down: bool) -> bool {
        if CTRL.contains(&key) {
            if down {
                self.held.insert(key);
            } else {
                self.held.remove(&key);
            }
            if self.active {
                if self.held.is_empty() {
                    self.finish(false);
                }
                return true;
            }
        }
        if self.swallowed.contains(&key) {
            if !down {
                self.swallowed.remove(&key);
            }
            return true;
        }
        if self.pause || !down {
            return false;
        }
        if self.active && key == ESCAPE {
            self.finish(true);
        } else if matches!(key, UP | DOWN)
            && !self.held.is_empty()
            && (self.active
                || ![0x10, 0x12, 0x5b, 0x5c]
                    .iter()
                    .any(|&key| unsafe { GetAsyncKeyState(key) < 0 }))
        {
            if !self.active {
                self.active = true;
                self.outgoing
                    .extend(self.held.iter().map(|&key| (key, false)));
                self.outgoing.push((ALT, true));
                post(&self.app, Action::Hide);
            }
            if key == DOWN {
                self.outgoing.push((SHIFT, true));
            }
            self.outgoing.extend([(TAB, true), (TAB, false)]);
            if key == DOWN {
                self.outgoing.push((SHIFT, false));
            }
        } else {
            let (name, action) = match key {
                UP => ("volume-up", Action::Turn(1)),
                DOWN => ("volume-down", Action::Turn(-1)),
                MUTE => ("volume-mute", Action::Press),
                ESCAPE if self.open => ("escape", Action::Hide),
                _ => return false,
            };
            let bindings = if self.open {
                &self.open_keys
            } else {
                &self.closed_keys
            };
            if key != ESCAPE && !bindings.contains(name) {
                return false;
            }
            post(&self.app, action);
        }
        self.swallowed.insert(key);
        true
    }
}

thread_local! { static HOST: RefCell<Option<Host>> = const { RefCell::new(None) }; }

unsafe extern "system" fn front_event(
    _: HWINEVENTHOOK,
    event: u32,
    hwnd: HWND,
    object: i32,
    child: i32,
    _: u32,
    _: u32,
) {
    if event == EVENT_OBJECT_LOCATIONCHANGE
        && (object != 0 || child != 0 || hwnd != unsafe { GetForegroundWindow() })
    {
        return;
    }
    HOST.with_borrow_mut(|host| {
        if let Some(host) = host {
            unsafe { host.foreground(hwnd) };
        }
    });
}

unsafe extern "system" fn keyboard(code: i32, message: WPARAM, data: LPARAM) -> LRESULT {
    if code == 0 {
        let event = unsafe { &*(data as *const KBDLLHOOKSTRUCT) };
        let key = event.vkCode as u16;
        if accepts_key_event(key, event.flags) {
            let swallowed = HOST.with_borrow_mut(|host| {
                let Some(host) = host else { return false };
                let consumed = host.key(key, event.flags & LLKHF_UP == 0);
                if !host.outgoing.is_empty() {
                    unsafe { PostThreadMessageW(GetCurrentThreadId(), FLUSH, 0, 0) };
                }
                consumed
            });
            if swallowed {
                return 1;
            }
        }
    }
    unsafe { CallNextHookEx(null_mut(), code, message, data) }
}

fn accepts_key_event(key: u16, flags: u32) -> bool {
    // Some keyboards deliver their knob events as injected media keys.
    // The switcher's own synthetic modifiers, Tab and Escape must pass through.
    flags & LLKHF_INJECTED == 0 || matches!(key, MUTE | UP | DOWN)
}

fn inject(keys: Vec<(u16, bool)>) -> bool {
    if keys.is_empty() {
        return true;
    }
    let inputs = keys
        .into_iter()
        .map(|(key, down)| INPUT {
            r#type: INPUT_KEYBOARD,
            Anonymous: INPUT_0 {
                ki: KEYBDINPUT {
                    wVk: key,
                    wScan: 0,
                    dwFlags: (if key == 0xa3 {
                        KEYEVENTF_EXTENDEDKEY
                    } else {
                        0
                    }) | (if down { 0 } else { KEYEVENTF_KEYUP }),
                    time: 0,
                    dwExtraInfo: 0,
                },
            },
        })
        .collect::<Vec<_>>();
    unsafe {
        SendInput(
            inputs.len() as u32,
            inputs.as_ptr(),
            size_of::<INPUT>() as i32,
        ) == inputs.len() as u32
    }
}

fn flush(app: &AppHandle) {
    let keys = HOST.with_borrow_mut(|host| {
        host.as_mut()
            .map(|host| std::mem::take(&mut host.outgoing))
            .unwrap_or_default()
    });
    if !inject(keys) {
        let recovery = HOST.with_borrow_mut(|host| {
            let host = host.as_mut().unwrap();
            host.active = false;
            let mut keys = vec![(SHIFT, false), (ALT, false)];
            keys.extend(host.held.iter().map(|&key| (key, true)));
            keys
        });
        inject(recovery);
        app.state::<crate::Store>()
            .log("Windows rejected some switcher input");
    }
}

struct Worker {
    sender: mpsc::Sender<Value>,
    id: u32,
    job: JoinHandle<()>,
}

#[derive(Default)]
pub struct Input(Mutex<Option<Worker>>);

impl Input {
    pub fn send(&self, command: Value) {
        if let Some(worker) = self.0.lock().unwrap().as_ref() {
            if worker.sender.send(command).is_ok() {
                unsafe { PostThreadMessageW(worker.id, UPDATE, 0, 0) };
            }
        }
    }

    pub fn close(&self) {
        if let Some(worker) = self.0.lock().unwrap().take() {
            unsafe { PostThreadMessageW(worker.id, WM_QUIT, 0, 0) };
            let _ = worker.job.join();
        }
    }
}

pub fn start(app: AppHandle) -> io::Result<()> {
    let (send, read) = mpsc::channel();
    let (ready, starting) = mpsc::sync_channel(1);
    let handle = app.clone();
    let job = thread::spawn(move || unsafe {
        let mut message: MSG = zeroed();
        PeekMessageW(&mut message, null_mut(), 0, 0, PM_NOREMOVE);
        HOST.replace(Some(Host {
            app: handle.clone(),
            pause: false,
            open: false,
            active: false,
            held: CTRL
                .into_iter()
                .filter(|key| GetAsyncKeyState(i32::from(*key)) < 0)
                .collect(),
            swallowed: HashSet::new(),
            closed_keys: HashSet::new(),
            open_keys: HashSet::new(),
            outgoing: vec![],
            watch_front: false,
            last_front: None,
        }));
        let hook = SetWindowsHookExW(WH_KEYBOARD_LL, Some(keyboard), GetModuleHandleW(null()), 0);
        if hook.is_null() {
            let _ = ready.send(Err(io::Error::last_os_error()));
            return;
        }
        let _ = ready.send(Ok(GetCurrentThreadId()));
        let events = [EVENT_SYSTEM_FOREGROUND, EVENT_OBJECT_LOCATIONCHANGE].map(|event| {
            SetWinEventHook(
                event,
                event,
                null_mut(),
                Some(front_event),
                0,
                0,
                WINEVENT_OUTOFCONTEXT,
            )
        });
        while GetMessageW(&mut message, null_mut(), 0, 0) > 0 {
            if message.message == UPDATE {
                HOST.with_borrow_mut(|host| {
                    if let Some(host) = host {
                        for command in read.try_iter() {
                            host.command(command);
                        }
                    }
                });
                flush(&handle);
            } else if message.message == FLUSH {
                flush(&handle);
            } else {
                TranslateMessage(&message);
                DispatchMessageW(&message);
            }
        }
        HOST.with_borrow_mut(|host| {
            if let Some(host) = host {
                host.finish(true);
            }
        });
        flush(&handle);
        UnhookWindowsHookEx(hook);
        for event in events {
            if !event.is_null() {
                UnhookWinEvent(event);
            }
        }
    });
    let id = starting.recv().map_err(io::Error::other)??;
    *app.state::<Input>().0.lock().unwrap() = Some(Worker {
        sender: send,
        id,
        job,
    });
    post(&app, Action::InputReady(true));
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn injected_media_keys_are_routed_without_recapturing_switcher_keys() {
        for key in [MUTE, UP, DOWN] {
            assert!(accepts_key_event(key, LLKHF_INJECTED));
            assert!(accepts_key_event(key, LLKHF_INJECTED | LLKHF_UP));
        }
        for key in [ALT, SHIFT, TAB, ESCAPE, CTRL[0], CTRL[1]] {
            assert!(!accepts_key_event(key, LLKHF_INJECTED));
            assert!(accepts_key_event(key, 0));
        }
    }
}
