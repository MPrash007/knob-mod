# Knob mod

A Windows tray app that borrows the volume knob on a keyboard such as the Kreo Hive 75 V2.

Nothing is written to the keyboard. Turning the knob changes the volume. Press the knob to open the dock, then turn to highlight an app and press again to launch it. After the dock closes, the knob is volume again. Quit the app, or choose **Pause knob control**, and the press also goes back to mute.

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

## Limits

This is a desktop launcher. Full-screen exclusive apps can ignore the overlay. If turning the knob still shows the Windows volume popup, the keyboard is not sending normal volume keys and the hook cannot see them — check `%APPDATA%\knob-mod\knob-mod.log`.
