# Knob Mod: Rust + Tauri migration

The Ubuntu beta replaces Electron's host with Rust and Tauri. It keeps the React dial and Configure screen, and still uses the Python `evdev`/`uinput` helper on Ubuntu. The goal was to reduce the RAM used between knob presses without changing what the knob does.

## What changed

| Area | Implementation |
| --- | --- |
| Tray and dock | Rust owns the tray, knob behavior, shortcuts, selected slot, and timers. The app starts without a webview. The dial opens at the cursor through XWayland, stays warm for 30 seconds after closing, and then unloads. |
| Configure | The existing React UI calls Tauri commands for settings, profile and slot edits, app and icon picking, and dial previews. Closing Configure destroys its window. |
| Settings | On first run, Tauri imports the old Electron `menu.json` into a separate directory. It preserves custom launch actions, uploaded icons, and profiles, adapts stock Windows launch actions on Ubuntu, and writes settings atomically. If import fails, the Electron file remains usable. |
| Ubuntu input | The existing keyboard helper passes through typing and ordinary volume turns, captures the dock controls, and drives the native Alt+Tab switcher for Ctrl+knob. Rust owns the helper process and selects the Kreo's keyboard and consumer-control interfaces. |
| Windows input | A native Win32 keyboard hook and `SendInput` adapter were added for media keys and Ctrl+knob. Foreground-window events feed profile switching and fullscreen pause. The Windows code cross-checks, but physical keyboard and installer behavior still need Windows testing. |
| Packaging | The Ubuntu package installs under its own name and includes the input permissions, `uinput` module configuration, and XWayland desktop entry. The Windows NSIS preview workflow is separate from the stable Electron installer. |

The main entry point is [`prototype/tauri/src/main.rs`](../prototype/tauri/src/main.rs). See [`settings.rs`](../prototype/tauri/src/settings.rs) for migration, [`studio.rs`](../prototype/tauri/src/studio.rs) for the Configure commands, and the [Tauri README](../prototype/tauri/README.md) for building and benchmarking.

## What we measured

On Ubuntu 26.04.1 with the real Kreo hook enabled and the stock six-slot menu:

| State | Electron v0.1.2 | Tauri beta |
| --- | ---: | ---: |
| Tray idle before opening | 267 MiB | 44 MiB |
| Dial visible, median of three opens | 291 MiB | 210 MiB |
| Tray idle after a 35-second cooldown | 287 MiB | 103 MiB |
| First tray action to visible window | 9 ms | 358 ms |
| Warm reopen to visible window | 6–8 ms | 32–34 ms |

Memory is proportional set size (PSS) across the app and its child processes. In a separate run that also opened Configure, Tauri settled at about 121 MiB after both windows closed and the dial unloaded. WebKit retained a background process after unloading. The first-open timing is a local observation, not a guarantee, and excludes the physical keyboard's input latency.

## Install and roll back

1. Download the `.deb` from the [Ubuntu beta release](https://github.com/MPrash007/knob-mod/releases/tag/v0.2.0-beta.1). GitHub requires access to the private repository.
2. Quit Electron before running Tauri with the physical keyboard. Install the `.deb` using your Ubuntu package installer, then open **Knob Mod Tauri** from the app menu. Reboot after the first install if the keyboard permissions are not yet active.
3. Use **Configure** in the tray to check the imported menu. On Ubuntu, the Tauri copy and log are in `~/.config/com.knobmod.tauri/`; the existing Electron settings remain in `~/.config/knob-mod/`.
4. To switch back, quit Tauri and reopen Electron. Settings edited in Tauri are stored separately and do not sync back.

## Release status

The Ubuntu package passed an APT install simulation and a smoke test using the extracted installer binary. The smoke test verified the real Kreo hook, legacy menu import, launching an imported action, and a clean tray quit. The release contains the Ubuntu installer. The existing Electron release remains the stable download, including for Windows. The Windows Core Audio fallback, login startup, updater, and macOS migration are outside this beta.
