# Knob Mod

Borrow your keyboard’s volume knob and turn it into an app launcher. Nothing is written to the keyboard. Quit the app, and the knob is a normal volume dial again.

<p align="center">
  <img src="docs/images/dock.png" width="340" alt="The round dock with WhatsApp, Chrome, VS Code, Explorer, Terminal, and Camera">
  <img src="docs/images/configure.png" width="720" alt="The Configure window, with the dial on the left and the selected app on the right">
</p>

<p align="center">
  <a href="https://github.com/MPrash007/knob-mod/releases/latest">Download for Windows</a>
</p>

## What it does

Press the knob. A glass dock opens at the cursor. Turn to highlight an app, then press again to launch it. Close the dock, or wait a moment, and turning the knob changes the volume once more.

It works with any keyboard whose knob sends the normal volume keys: volume up, volume down, and mute. It does not need to be a Kreo Hive 75 V2. A knob that only talks to the keyboard maker’s own software will not be seen.

## Install

Download the Windows setup from the [latest release](https://github.com/MPrash007/knob-mod/releases/latest).

Run `Knob-Mod-Setup-0.1.1.exe`. It installs for the current user and adds a Start menu shortcut. Windows may show a SmartScreen warning because the installer is not signed. Choose **More info**, then **Run anyway**.

After this version, quit Knob mod when a newer release is published. The installed app checks GitHub and installs the update on quit. Choose **Restart to update** in the tray menu if you want it immediately.

The ring icon sits in the hidden icons next to the clock. Right-click it and choose **Configure**.

## Use the knob

| Action | Dock closed | Dock open |
| --- | --- | --- |
| Turn | Changes the system volume | Moves the highlight |
| Press | Opens the dock | Launches the highlighted app |
| Esc or idle | — | Closes the dock |

Pause from the tray menu if you want the knob back without quitting.

On Windows and Ubuntu, hold **Ctrl** and turn the knob to open the system window switcher. Turn right to go forward or left to go backward. Release Ctrl to switch to the highlighted window, or press Esc to cancel. On Ubuntu, use Ctrl on the same keyboard as the knob.

## Configure

The settings window is the control panel for the dock.

- Add, remove, and reorder apps, links, shortcuts, and scripts
- Pick an app from the desktop and use that app’s own icon
- Make the whole dock smaller or larger
- Change the glass, icon shape, idle time, and turn direction
- Save profiles, and switch them when another app is in front

## Keyboards

If turning the knob changes the volume before Knob Mod is running, this app can borrow it. While Knob Mod is running, those volume keys are used for the dock. Closing the app gives them back, including on another computer. The keyboard firmware is never changed.

## Mac

A Mac installer is not built here yet. On a MacBook, clone this repo, install the Xcode command line tools, then run `npm install` and `npm start`. The first launch asks for Accessibility permission. Allow Knob Mod, then start it again.

With the dock closed, the knob should change the Mac volume. With the dock open, turning highlights an app and does not change the volume. Quit the app and the knob is a volume control again.

## Ubuntu

Run from source with Node.js 22.12 or newer. The app uses XWayland on a GNOME Wayland session so the dock can open at the cursor.

For the Kreo Hive 75, install the Python input dependency and the udev rules once. These rules give the active local desktop session access to this keyboard's two input interfaces and to `/dev/uinput`, which lets the app pass ordinary keys through a virtual keyboard. Other programs in that session with the same permissions can also read those interfaces and create virtual input. Run Knob Mod as your regular user.

```bash
sudo apt install python3-evdev
sudo modprobe uinput
sudo install -m 644 scripts/70-knob-mod.rules /etc/udev/rules.d/70-knob-mod.rules
sudo udevadm control --reload-rules
sudo udevadm trigger --action=change \
  /dev/input/by-id/usb-Tecware_Alloy_75_Kreo_Hive_75-event-kbd \
  /dev/input/by-id/usb-Tecware_Alloy_75_Kreo_Hive_75-event-if01 \
  /dev/uinput
npm install
npm start
```

Quit an older running instance before starting the updated app. If you unplug the keyboard, restart Knob Mod after reconnecting it. If `/dev/uinput` is absent again after reboot, configure Ubuntu to load `uinput` at boot through `/etc/modules-load.d/`.

For other keyboards, set `KNOB_MOD_DEVICES` to their colon-separated `/dev/input/by-id/` event paths and grant access to those interfaces in your local udev rule.

Configure accepts `.desktop` files, Linux executables, web links, and shell scripts. The stock Windows launch actions get Ubuntu equivalents when loaded; custom launch actions are preserved. Sending keystrokes to other apps, login startup, and switching profiles based on the foreground app are not supported on Ubuntu.

To use an application's own icon, select its `.desktop` file and choose **From app**. The icon lookup uses `python3-gi` and `gir1.2-gtk-3.0`, both included on standard Ubuntu Desktop.

## Develop

```powershell
npm install
npm start
```

`npm start` builds the dial, then opens the tray app. `npm test` runs the launcher and dial checks. `npm run dist` builds the Windows installer into `release/`.

## Limits

Full-screen games can cover the dock. If the Windows volume popup still appears while the dock is open, the keyboard is not sending normal volume keys. The log is `%APPDATA%\knob-mod\knob-mod.log`.
