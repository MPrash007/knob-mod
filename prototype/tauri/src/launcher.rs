use crate::settings::{Item, Launch};
use base64::{engine::general_purpose::STANDARD, Engine};
use image::ImageFormat;
use std::{
    env,
    io::{self, Cursor},
    path::{Path, PathBuf},
    process::{Command, Stdio},
};

fn expand(value: &str) -> String {
    let mut output = String::new();
    for (index, part) in value.split('%').enumerate() {
        if index % 2 == 0 {
            output.push_str(part);
        } else if let Ok(value) = env::var(part) {
            output.push_str(&value);
        } else {
            output.push('%');
            output.push_str(part);
            output.push('%');
        }
    }
    if value.matches('%').count() % 2 == 1 {
        value.to_string()
    } else {
        output
    }
}

fn find_program(candidates: &[String]) -> Option<PathBuf> {
    candidates
        .iter()
        .map(|candidate| PathBuf::from(expand(candidate)))
        .find(|path| path.is_file())
}

pub fn icon_path(item: &Item) -> Option<PathBuf> {
    match &item.launch {
        Launch::Exe { candidates, .. } | Launch::App { candidates } => find_program(candidates),
        Launch::Shell { target, .. } => {
            let path = PathBuf::from(expand(target));
            path.is_file().then_some(path)
        }
        _ => None,
    }
}

pub fn icon_image(path: &Path, uploaded: bool) -> Option<String> {
    if cfg!(target_os = "linux")
        && path
            .extension()
            .is_some_and(|extension| extension == "desktop")
    {
        let output = Command::new("/usr/bin/python3")
            .args([
                "-c",
                include_str!("../../../src/main/desktop-icon-linux.py"),
            ])
            .arg(path)
            .output()
            .ok()?;
        let encoded = String::from_utf8(output.stdout).ok()?;
        return (output.status.success() && !encoded.is_empty())
            .then(|| format!("data:image/png;base64,{encoded}"));
    }
    if !uploaded {
        #[cfg(windows)]
        {
            let output = powershell(
                "Add-Type -AssemblyName System.Drawing; $i = [System.Drawing.Icon]::ExtractAssociatedIcon($env:KNOB_MOD_ICON_PATH); if ($i) { $s = New-Object IO.MemoryStream; $i.ToBitmap().Save($s, [System.Drawing.Imaging.ImageFormat]::Png); [Console]::Write([Convert]::ToBase64String($s.ToArray())) }",
            ).env("KNOB_MOD_ICON_PATH", path).output().ok()?;
            return (output.status.success() && !output.stdout.is_empty()).then(|| {
                format!(
                    "data:image/png;base64,{}",
                    String::from_utf8_lossy(&output.stdout)
                )
            });
        }
        #[cfg(not(windows))]
        return None;
    }
    let icon = image::ImageReader::open(path)
        .ok()?
        .with_guessed_format()
        .ok()?
        .decode()
        .ok()?;
    let mut png = Cursor::new(Vec::new());
    icon.thumbnail(64, 64)
        .write_to(&mut png, ImageFormat::Png)
        .ok()?;
    Some(format!(
        "data:image/png;base64,{}",
        STANDARD.encode(png.into_inner())
    ))
}

#[cfg(windows)]
fn powershell(script: &str) -> Command {
    use std::os::windows::process::CommandExt;
    let mut command = Command::new("powershell.exe");
    command
        .creation_flags(0x08000000)
        .args(["-NoProfile", "-NonInteractive", "-Command", script]);
    command
}

#[cfg(windows)]
fn shell_execute(target: &str) -> io::Result<()> {
    use std::ptr::null;
    use windows_sys::Win32::UI::{Shell::ShellExecuteW, WindowsAndMessaging::SW_SHOWNORMAL};
    let target = target.encode_utf16().chain([0]).collect::<Vec<_>>();
    let result = unsafe {
        ShellExecuteW(
            std::ptr::null_mut(),
            null(),
            target.as_ptr(),
            null(),
            null(),
            SW_SHOWNORMAL,
        )
    } as usize;
    if result > 32 {
        Ok(())
    } else {
        Err(io::Error::other(format!(
            "Windows could not open this target (code {result})"
        )))
    }
}

#[cfg(windows)]
fn send_keys(keys: &str) -> io::Result<Command> {
    let mut parts = keys.split('+').collect::<Vec<_>>();
    let key = parts
        .pop()
        .filter(|key| !key.is_empty())
        .ok_or_else(|| io::Error::other("No shortcut was assigned"))?;
    let mut sequence = String::new();
    for part in parts {
        match part {
            "CommandOrControl" | "Ctrl" | "Control" => sequence.push('^'),
            "Alt" => sequence.push('%'),
            "Shift" => sequence.push('+'),
            _ => return Err(io::Error::other("Unsupported shortcut modifier")),
        }
    }
    match key {
        "Space" => sequence.push(' '),
        "Escape" => sequence.push_str("{ESC}"),
        "Enter" | "Tab" | "Left" | "Right" | "Up" | "Down" => {
            sequence.push_str(&format!("{{{}}}", key.to_ascii_uppercase()));
        }
        key if key.len() == 1 && key.bytes().all(|byte| byte.is_ascii_alphanumeric()) => {
            sequence.push_str(&key.to_ascii_lowercase())
        }
        key if key
            .strip_prefix('F')
            .and_then(|value| value.parse::<u8>().ok())
            .is_some_and(|number| (1..=16).contains(&number)) =>
        {
            sequence.push_str(&format!("{{{key}}}"))
        }
        _ => return Err(io::Error::other("Unsupported shortcut key")),
    }
    let mut command = powershell("Add-Type -AssemblyName System.Windows.Forms; [System.Windows.Forms.SendKeys]::SendWait($env:KNOB_MOD_SEND_KEYS)");
    command.env("KNOB_MOD_SEND_KEYS", sequence);
    Ok(command)
}

fn open_target(target: &str) -> Command {
    if cfg!(target_os = "linux") {
        let mut command = Command::new("gio");
        command.args([
            if target.ends_with(".desktop") {
                "launch"
            } else {
                "open"
            },
            "--",
            target,
        ]);
        command
    } else if cfg!(windows) {
        let mut command = Command::new("rundll32.exe");
        command.args(["url.dll,FileProtocolHandler", target]);
        command
    } else {
        let mut command = Command::new("open");
        command.args(["--", target]);
        command
    }
}

fn has_protocol(target: &str) -> bool {
    let Some(scheme) = target
        .strip_suffix(':')
        .filter(|scheme| !scheme.contains(':'))
    else {
        return true;
    };
    if cfg!(target_os = "linux") {
        return Command::new("xdg-mime")
            .args(["query", "default", &format!("x-scheme-handler/{scheme}")])
            .output()
            .is_ok_and(|result| result.status.success() && !result.stdout.trim_ascii().is_empty());
    }
    if cfg!(windows) {
        return Command::new("reg.exe")
            .args(["query", &format!("HKCR\\{scheme}")])
            .output()
            .is_ok_and(|result| result.status.success());
    }
    true
}

pub fn launch(item: &Item) -> io::Result<()> {
    let missing = || {
        io::Error::new(
            io::ErrorKind::NotFound,
            format!("{} has no available launch target", item.label),
        )
    };
    let mut command = match &item.launch {
        Launch::Exe {
            candidates,
            args,
            fallback,
        } => match find_program(candidates) {
            Some(target) => {
                #[cfg(windows)]
                if target
                    .extension()
                    .is_some_and(|extension| extension.eq_ignore_ascii_case("lnk"))
                {
                    return shell_execute(target.to_str().ok_or_else(missing)?);
                }
                let mut command = if target
                    .extension()
                    .is_some_and(|extension| extension == "desktop")
                {
                    open_target(target.to_str().ok_or_else(missing)?)
                } else {
                    Command::new(target)
                };
                command.args(args.iter().map(|arg| expand(arg)));
                command
            }
            None => {
                let target = expand(fallback.as_deref().ok_or_else(missing)?);
                #[cfg(windows)]
                return shell_execute(&target);
                #[cfg(not(windows))]
                open_target(&target)
            }
        },
        Launch::App { candidates } => {
            let target = find_program(candidates).ok_or_else(missing)?;
            #[cfg(windows)]
            return shell_execute(target.to_str().ok_or_else(missing)?);
            #[cfg(not(windows))]
            open_target(target.to_str().ok_or_else(missing)?)
        }
        Launch::Shell { target, fallback } => {
            let target =
                if let Some(fallback) = fallback.as_deref().filter(|_| !has_protocol(target)) {
                    fallback
                } else {
                    target
                };
            if target.trim().is_empty() {
                return Err(missing());
            }
            #[cfg(windows)]
            return shell_execute(&expand(target));
            #[cfg(not(windows))]
            open_target(&expand(target))
        }
        Launch::Script { command } if !command.trim().is_empty() => {
            let mut shell = Command::new(if cfg!(windows) { "cmd.exe" } else { "/bin/sh" });
            shell
                .arg(if cfg!(windows) { "/c" } else { "-c" })
                .arg(command);
            shell
        }
        #[cfg(windows)]
        Launch::Keys { keys } => send_keys(keys)?,
        #[cfg(not(windows))]
        Launch::Keys { .. } => {
            return Err(io::Error::new(
                io::ErrorKind::Unsupported,
                "Sending shortcuts to other apps is not supported by this beta.",
            ))
        }
        _ => return Err(missing()),
    };
    let status = command
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .status()?;
    if status.success() {
        Ok(())
    } else {
        Err(io::Error::other(format!(
            "{} exited with {status}",
            item.label
        )))
    }
}

pub fn open_path(path: &Path) -> io::Result<()> {
    let target = path
        .to_str()
        .ok_or_else(|| io::Error::new(io::ErrorKind::InvalidInput, "Invalid file path"))?;
    #[cfg(windows)]
    return shell_execute(target);
    #[cfg(not(windows))]
    let status = open_target(target).status()?;
    #[cfg(not(windows))]
    if status.success() {
        Ok(())
    } else {
        Err(io::Error::other(format!(
            "Could not open {target}: {status}"
        )))
    }
}
