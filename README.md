# Knob mod

A Windows tray app that borrows the volume knob on a keyboard such as the Kreo Hive 75 V2.

Nothing is written to the keyboard. Turning the knob changes the volume. Press the knob to open the dock, then turn to highlight an app and press again to launch it. After the dock closes, the knob is volume again. Quit the app, or choose **Pause knob control**, and the press also goes back to mute.

## Download

A Windows installer is attached to the GitHub release:

https://github.com/MPrash007/knob-mod/releases

Run `Knob Mod Setup 0.1.0.exe`. It installs for the current user and adds a Start menu shortcut. Windows may show a SmartScreen warning because the installer is not signed. Choose **More info**, then **Run anyway**.

The ring icon appears in the hidden icons next to the clock. Right-click it and choose **Configure**.

A Mac installer has to be built on a Mac. Until then, clone this repo on the MacBook and run `npm install` then `npm start`.

## Run

```powershell
npm install
npm start
```

The first launch writes a menu to `%APPDATA%\knob-mod\menu.json`. Edit that file, then choose **Reload menu** in the tray icon. The prototype starts with WhatsApp, Chrome, VS Code, Explorer, Terminal, and Camera.

WhatsApp uses the desktop app when its `whatsapp:` protocol is registered, otherwise WhatsApp Web.

## Tray

- Pause / Resume gives the knob back to Windows without quitting.
- Reverse direction swaps clockwise and counterclockwise.
- Test can open the menu without the knob.
- Quit removes the hook. Volume works again immediately, including if the app crashes.

## Mac

The Windows hook is unchanged. On a Mac, the first start compiles `src/main/mac-hook.swift` with `swiftc` and asks for Accessibility permission. Allow Knob mod in System Settings, Privacy & Security, Accessibility, then start it again.

1. `npm install` and `npm start`.
2. With the dock closed, turning the knob changes the Mac volume.
3. Press the knob. The dock opens, and turning no longer changes the volume.
4. Press again. The highlighted app opens.
5. Quit Knob mod. The knob is a normal volume control again.

Choose a `.app` in Configure. A knob that does not send normal volume keys will not work, same as on Windows.

## Limits

This is a desktop launcher. Full-screen exclusive apps can ignore the overlay. If turning the knob still shows the Windows volume popup, the keyboard is not sending normal volume keys and the hook cannot see them — check `%APPDATA%\knob-mod\knob-mod.log`.
