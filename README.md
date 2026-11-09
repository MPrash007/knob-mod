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

## Develop

```powershell
npm install
npm start
```

`npm start` builds the dial, then opens the tray app. `npm test` runs the launcher and dial checks. `npm run dist` builds the Windows installer into `release/`.

## Limits

Full-screen games can cover the dock. If the Windows volume popup still appears while the dock is open, the keyboard is not sending normal volume keys. The log is `%APPDATA%\knob-mod\knob-mod.log`.
