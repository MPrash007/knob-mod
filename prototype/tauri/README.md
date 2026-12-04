# Knob Mod Tauri beta

The Tauri app runs beside the existing Electron source. On Ubuntu it uses a Rust tray and a WebKitGTK webview, with the existing React dial and Python keyboard helper. There is no webview at startup. The dial stays warm for 30 seconds after it closes, and closing Configure destroys its window.

It imports the existing Electron `knob-mod/menu.json` on first run, then saves to a separate Tauri configuration directory (`~/.config/com.knobmod.tauri/` on Ubuntu). Imports preserve custom actions, profiles, icons, and settings, and translate the original Windows stock actions on Ubuntu. The original Electron file remains intact.

## Build and try it on Ubuntu

Install a current stable Rust toolchain, Node.js 22.12 or newer, and these build dependencies:

```bash
sudo apt install build-essential pkg-config libwebkit2gtk-4.1-dev libayatana-appindicator3-dev
```

From the repository root:

```bash
npm ci
npm run prototype:ui
cargo build --locked --release --manifest-path prototype/tauri/Cargo.toml
GDK_BACKEND=x11 ./prototype/tauri/target/release/knob-mod-tauri --demo
```

Choose **Configure** or **Open dial** from the ring icon in the tray. `--demo` leaves the physical keyboard alone, so the Electron app can keep running. To try the real knob, quit Electron and the demo and restart Tauri without `--demo`, using the same Ubuntu keyboard permissions as the [existing app](../../README.md#ubuntu-from-source). The terminal should report `Kreo keyboard hook ready`. The Tauri log is beside its `menu.json`.

`GDK_BACKEND=x11` uses XWayland on the Ubuntu GNOME session so the overlay can be positioned at the cursor. Run the prototype as your regular user.

## Ubuntu installer

Run `npm run prototype:deb` from the repository root with the prerequisites above. The package goes into `prototype/tauri/target/release/bundle/deb/`. It declares the keyboard and webview dependencies, installs its own copy of the udev rules, and starts through XWayland from the app menu. Reboot after the first installation if the keyboard permissions are not already active. The package does not replace the Electron installer. Quit one app before enabling the physical hook in the other.

## Platform status

Ubuntu supports `.desktop` apps, links, executables, scripts, automatic and uploaded icons, manual profiles, direct shortcut bindings, appearance, and knob settings. Windows has a native keyboard adapter and a manual GitHub workflow for building the NSIS preview. Do not replace the Electron Windows installer until the real keyboard, window switcher, foreground profiles, fullscreen pause, and installer are checked on Windows. The old Windows Core Audio fallback, login startup, and updater are not included in this beta. macOS stays on Electron.

## Compare performance

Run the release binary with `--benchmark` instead of `--demo`. It opens the dial first with a cold webview and then with a warm one. The terminal reports both timings through the first two animation frames of the shared dial. These timings start in the Rust event handler and exclude physical input latency.

For an idle-memory comparison, measure each app separately before opening its dial or Configure. Include child processes and use proportional set size (PSS) from `/proc/<pid>/smaps_rollup` where available; summed RSS counts shared pages more than once. Repeat after closing the dial and waiting 30 seconds. Compare steady idle CPU separately from the CPU used to create or animate the first window.

### Prototype baseline on Ubuntu 26.04

The Electron app's default background state was about 254 MiB PSS; the Tauri prototype was about 25 MiB before opening the dial. The keyboard helper was excluded from both measurements. With the Tauri dial visible, memory was about 206 MiB. Two seconds after unloading the dial, it was about 112 MiB and the WebKit network process was still running.

The Tauri dial took 436 ms with a cold webview and 39 ms with a warm one, measured through the first two animation frames. On XWayland, opening the dial did not change the focused window. These figures are for the original prototype, before the Configure screen and saved menus were ported.

### Beta benchmark on the same Ubuntu machine

With the Kreo hook enabled and the stock six-slot menu, the beta measured 44 MiB PSS before use, 210 MiB while visible (median of three opens), and 103 MiB after the 35-second cooldown. It took 358 ms for the first window to become visible and 32–34 ms for warm reopens. The matching Electron baseline was 267 MiB before use, 291 MiB while visible, and 287 MiB after the cooldown. Timings start at the tray action and do not include hardware input latency.
