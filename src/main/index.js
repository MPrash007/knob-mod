const { app, BrowserWindow, Menu, Notification, Tray, globalShortcut, nativeImage, screen, shell } = require("electron");
const { autoUpdater } = require("electron-updater");
const { execFile, spawn } = require("child_process");
const fs = require("fs");
const path = require("path");
const { createController } = require("./controller");
const { startPlatformHook } = require("./hook-start");
const { makeIcon } = require("./icon");
const { launchItem, pickExecutable, protocolRegistered, resolveShortcut } = require("./launcher");
const { loadMenu, saveMenu, updateSettings } = require("./store");
const { normalizeSettings, syncActive } = require("./settings-model");
const { createStudio } = require("./studio");

const linux = process.platform === "linux";
app.commandLine.appendSwitch("disable-http-cache");
app.commandLine.appendSwitch("disable-gpu-shader-disk-cache");

const WINDOW = 340;
let tray = null;
let overlay = null;
let hook = null;
let controller = null;
let menuFile = "";
let settings = null;
let idleTimer = null;
let hideTimer = null;
let paused = false;
let pendingState = null;
let logFile = "";
let itemIcons = [];
let iconKey = "";
let studio = null;
let openWhenReady = false;
let hookReady = false;
let lastTurn = "";
let shortcutMisses = [];
let frontApp = "";
let gameHold = false;
let quitting = false;
let pressTimer = null;
let pressAt = 0;
let tickNonce = 0;
let updateReady = false;

function log(message) {
  const line = `[${new Date().toISOString()}] ${message}`;
  console.log(line);
  if (logFile) fs.appendFileSync(logFile, `${line}\n`);
}

function notify(body) {
  if (!Notification.isSupported()) return;
  new Notification({ title: "Knob mod", body }).show();
}

function loadSettings() {
  const defaults = JSON.parse(fs.readFileSync(path.join(__dirname, "../../default-menu.json"), "utf8"));
  const adaptMenu = linux ? require("./launcher-linux").linuxMenu : (menu) => menu;
  const loaded = loadMenu(app.getPath("userData"), adaptMenu(defaults));
  menuFile = loaded.file;
  settings = normalizeSettings(adaptMenu(loaded.menu));
  if (!controller) {
    controller = createController({
      itemCount: settings.items.length,
      debounceMs: settings.debounceMs,
      idleMs: settings.idleMs,
      pressWhenClosed: settings.pressWhenClosed,
      wrap: settings.wrap,
      openPress: settings.knob.openPress,
    });
  } else {
    applyController();
  }
  if (loaded.created) log(`created ${menuFile}`);
}

function armIdle() {
  clearTimeout(idleTimer);
  const wait = settings.idleMs ?? 1500;
  idleTimer = setTimeout(() => {
    const result = controller.idle(Date.now());
    if (result.closed) hideOverlay();
  }, wait);
}

function iconFile(item) {
  if (process.platform === "darwin") return require("./launcher-mac").iconFile(item);
  const launch = item.launch || {};
  if (launch.kind === "exe") {
    const file = pickExecutable(launch.candidates);
    if (file) return file;
  }
  const target = String(launch.target || "");
  if (target && fs.existsSync(target)) return target;
  if (target === "wt" || target.endsWith("wt.exe")) {
    return pickExecutable([
      "%LOCALAPPDATA%\\Microsoft\\WindowsApps\\wt.exe",
      "%ProgramFiles%\\WindowsApps\\Microsoft.WindowsTerminal_8wekyb3d8bbwe\\wt.exe",
    ]);
  }
  if (target.startsWith("microsoft.windows.camera")) {
    const root = path.join(process.env.SystemRoot || "C:\\Windows", "SystemApps");
    try {
      const folder = fs.readdirSync(root).find((name) => name.startsWith("Microsoft.WindowsCamera"));
      const exe = folder ? path.join(root, folder, "WindowsCamera.exe") : "";
      if (exe && fs.existsSync(exe)) return exe;
    } catch {
      return null;
    }
  }
  if (target.startsWith("whatsapp")) {
    return pickExecutable([
      "%LOCALAPPDATA%\\WhatsApp\\WhatsApp.exe",
      "%LOCALAPPDATA%\\Programs\\WhatsApp\\WhatsApp.exe",
    ]);
  }
  return null;
}

async function fileIcon(file) {
  if (!file || !fs.existsSync(file)) return null;
  if (linux && file.endsWith(".desktop")) {
    return new Promise((resolve) => {
      const helper = require("./hook-linux").linuxHelperPath("desktop-icon-linux.py");
      execFile("/usr/bin/python3", [helper, file], { timeout: 3000 }, (error, png) => {
        resolve(!error && png ? `data:image/png;base64,${png}` : null);
      });
    });
  }
  const resolved = resolveShortcut(file);
  const sources = [resolved, file].filter((item, index, list) => item && list.indexOf(item) === index && fs.existsSync(item));
  for (const source of sources) {
    try {
      const image = await app.getFileIcon(source, { size: "large" });
      if (!image.isEmpty()) return image.resize({ width: 64, height: 64 }).toDataURL();
    } catch (error) {
      log(`icon failed for ${source}: ${error.message}`);
    }
  }
  return null;
}

async function refreshIcons() {
  const items = settings.items;
  const key = iconSignature(items);
  const images = await Promise.all(
    items.map(async (item) => {
      if (item.iconMode === "glyph") return null;
      if (item.iconMode === "upload" && item.iconImage) return item.iconImage;
      const grabbed = await fileIcon(iconFile(item));
      return grabbed || item.iconImage || null;
    }),
  );
  if (iconSignature(settings.items) === key) itemIcons = images;
}

async function describeApp(file) {
  if (process.platform === "darwin") return require("./launcher-mac").describeApp(file, fileIcon);
  if (linux) {
    return {
      name: path.basename(file, path.extname(file)),
      icon: await fileIcon(file),
      launch: { kind: "exe", candidates: [file] },
    };
  }
  const lower = String(file).toLowerCase();
  const resolved = lower.endsWith(".lnk") ? resolveShortcut(file) : file;
  const executable = resolved && fs.existsSync(resolved) && resolved.toLowerCase().endsWith(".exe") ? resolved : null;
  const icon = await fileIcon(executable || file);
  const name = path.basename(file, path.extname(file));
  if (executable) return { name, icon, launch: { kind: "exe", candidates: [executable] } };
  return { name, icon, launch: { kind: "shell", target: file } };
}

function overlayPayload(visible) {
  const state = controller.getState();
  return {
    visible,
    index: state.index,
    appearance: settings.appearance,
    animationMs: settings.animationMs,
    tickSound: Boolean(settings.tickSound),
    tick: tickNonce,
    items: settings.items.map((item, index) => ({
      label: item.label,
      icon: item.icon || "folder",
      image: itemIcons[index] || null,
    })),
  };
}

function sendState(visible) {
  const payload = overlayPayload(visible);
  if (!overlay || overlay.webContents.isLoading()) {
    pendingState = payload;
    return;
  }
  overlay.webContents.send("state", payload);
}

function dialSize() {
  return settings?.appearance?.dialSize || WINDOW;
}

function placeOverlay() {
  const size = dialSize();
  const cursor = screen.getCursorScreenPoint();
  const display = screen.getDisplayNearestPoint(cursor);
  const area = display.workArea;
  const margin = 24;
  const spot = settings?.openPosition || "cursor";
  let left = cursor.x - size / 2;
  let top = cursor.y - size / 2;
  if (spot !== "cursor") {
    const col = spot.endsWith("left") ? 0 : spot.endsWith("right") ? 2 : 1;
    const row = spot.startsWith("top") ? 0 : spot.startsWith("bottom") ? 2 : 1;
    const xs = [area.x + margin, area.x + (area.width - size) / 2, area.x + area.width - size - margin];
    const ys = [area.y + margin, area.y + (area.height - size) / 2, area.y + area.height - size - margin];
    left = xs[col];
    top = ys[row];
  }
  left = Math.round(Math.min(Math.max(left, area.x), area.x + area.width - size));
  top = Math.round(Math.min(Math.max(top, area.y), area.y + area.height - size));
  overlay.setPosition(left, top);
}

function applyOverlaySize() {
  if (!overlay || overlay.isDestroyed()) return;
  const size = dialSize();
  const bounds = overlay.getBounds();
  if (bounds.width === size && bounds.height === size) return;
  overlay.setBounds({ x: bounds.x, y: bounds.y, width: size, height: size });
}

let menuIsOpen = false;

function setMenuOpen(open) {
  const next = Boolean(open);
  if (menuIsOpen === next) return;
  menuIsOpen = next;
  hook?.send({ cmd: "menu", open: next });
}

function clipOverlay() {
  if (!overlay || overlay.isDestroyed()) return;
  const exe = path.join(__dirname, "../../bin/volume-guard.exe");
  if (!fs.existsSync(exe)) return;
  const hwnd = overlay.getNativeWindowHandle().readBigUInt64LE(0).toString();
  const clipped = spawn(exe, ["shape", hwnd], { windowsHide: true });
  clipped.on("exit", (code) => {
    if (code) log(`circle clip failed (${code})`);
  });
}

function showOverlay() {
  clearTimeout(hideTimer);
  const opening = !overlay.isVisible();
  if (opening) {
    applyOverlaySize();
    placeOverlay();
    overlay.showInactive();
    overlay.setAlwaysOnTop(true, "screen-saver");
  }
  setMenuOpen(true);
  sendState(true);
  armIdle();
}

function hideOverlay() {
  clearTimeout(idleTimer);
  setMenuOpen(false);
  sendState(false);
  hideTimer = setTimeout(() => overlay?.hide(), 160);
}

function reportLaunchError(error) {
  log(`launch failed: ${error.message}`);
  notify(error.message);
}

function applyResult(result) {
  if (result?.action === "move" && settings.tickSound) tickNonce += 1;
  if (!result.handled || result.ignored) {
    if (result.handled) armIdle();
    return;
  }
  if (result.action === "launch") {
    hideOverlay();
    try {
      const plan = launchItem(settings.items[result.index], { hasProtocol: protocolRegistered, onError: reportLaunchError });
      log(`launched ${settings.items[result.index].label} via ${plan.target}`);
    } catch (error) {
      reportLaunchError(error);
    }
    return;
  }
  if (result.action === "close") {
    hideOverlay();
    return;
  }
  showOverlay();
}

function onHookEvent(message) {
  if (message.event === "ready") {
    hookReady = true;
    log("keyboard hook installed");
    syncCapture();
    if (linux) {
      hook?.send({ cmd: "menu", open: menuIsOpen });
      if (paused) hook?.send({ cmd: "pause" });
    }
    pushStatus();
    return;
  }
  if (message.event === "log") {
    log(message.message);
    return;
  }
  if (message.event === "error") {
    hookReady = false;
    pushStatus();
    log(message.message);
    notify("Could not install the keyboard hook. The knob is still a normal volume dial.");
    return;
  }
  if (message.event === "front") {
    onFront(message);
    return;
  }
  if (paused || gameHold) return;
  const now = Date.now();
  const type = message.event;
  if (type === "switch-start") {
    clearTimeout(pressTimer);
    applyResult(controller.escape());
    return;
  }
  if (type === "volume-up" || type === "volume-down" || type === "volume-mute") log(`knob ${type}`);
  if (type === "escape") {
    clearTimeout(pressTimer);
    applyResult(controller.escape());
    return;
  }
  if (type === "volume-up" || type === "volume-down") {
    handleRotate(type, now);
    return;
  }
  if (type === "volume-mute") handlePress(now);
}

function handleRotate(type, now) {
  let right = type === "volume-up";
  if (settings.invert) right = !right;
  lastTurn = right ? "right" : "left";
  pushStatus();
  const open = controller.getState().open;
  const action = open ? (right ? settings.knob.openRight : settings.knob.openLeft) : settings.knob.closedTurn;
  if (!open && (action === "volume" || action === "none")) return;
  if (open && (action === "volume" || action === "none")) {
    armIdle();
    return;
  }
  if (action === "open") {
    applyResult(controller.press(now));
    return;
  }
  applyResult(controller.tick(action === "prev" ? -1 : 1, now));
}

function handlePress(now) {
  const state = controller.getState();
  if (!state.open) {
    clearTimeout(pressTimer);
    pressTimer = null;
    applyResult(controller.press(now));
    return;
  }
  if (settings.knob.openDouble === "close" && now - pressAt < 280) {
    clearTimeout(pressTimer);
    pressTimer = null;
    pressAt = 0;
    applyResult(controller.escape());
    return;
  }
  pressAt = now;
  if (settings.knob.openDouble === "close" && settings.knob.openPress === "launch") {
    clearTimeout(pressTimer);
    pressTimer = setTimeout(() => {
      pressTimer = null;
      applyResult(controller.press(Date.now()));
    }, 260);
    return;
  }
  applyResult(controller.press(now));
}

function installHook() {
  hook?.uninstall();
  hook = startPlatformHook(onHookEvent, log);
}

function setPaused(next) {
  paused = next;
  controller.setPaused(next);
  if (linux) clearTimeout(pressTimer);
  hideOverlay();
  hook?.send({ cmd: paused ? "pause" : "resume" });
  rebuildTray();
  log(paused ? "paused — knob is volume" : "resumed — knob is launcher");
}

function rebuildTray() {
  if (settings?.showTray === false) {
    tray?.destroy();
    tray = null;
    return;
  }
  const icon = nativeImage.createFromBuffer(makeIcon(paused));
  if (!tray) {
    tray = new Tray(icon);
    tray.on("double-click", () => openStudio());
  } else tray.setImage(icon);
  tray.setToolTip(paused ? "Knob mod — paused, volume is normal" : "Knob mod — knob launches apps");
  tray.setContextMenu(
    Menu.buildFromTemplate([
      { label: "Configure", click: () => openStudio() },
      ...(updateReady
        ? [{ label: "Restart to update", click: () => { quitting = true; autoUpdater.quitAndInstall(); } }]
        : []),
      { type: "separator" },
      { label: paused ? "Paused" : "Running", enabled: false },
      {
        label: paused ? "Resume knob control" : "Pause knob control",
        click: () => setPaused(!paused),
      },
      { type: "separator" },
      {
        label: "Reverse direction",
        type: "checkbox",
        checked: Boolean(settings.invert),
        click: (item) => {
          settings.invert = item.checked;
          updateSettings(menuFile, { invert: item.checked });
        },
      },
      {
        label: "Test",
        submenu: [
          { label: "Turn right", click: () => handleRotate("volume-up", Date.now()) },
          { label: "Turn left", click: () => handleRotate("volume-down", Date.now()) },
          { label: "Press", click: () => handlePress(Date.now()) },
        ],
      },
      { type: "separator" },
      {
        label: "Reload menu",
        click: () => {
          try {
            loadSettings();
            applyRuntime();
            refreshIcons().then(() => sendState(controller.getState().open));
            notify(`Loaded ${settings.items.length} items`);
          } catch (error) {
            notify(error.message);
          }
        },
      },
      { label: "Edit menu.json", click: () => shell.openPath(menuFile) },
      { type: "separator" },
      { label: "Quit", click: () => app.quit() },
    ]),
  );
}

function circleRegion(size) {
  const rects = [];
  const radius = size / 2 - 1;
  const center = size / 2;
  for (let y = 0; y < size; y += 1) {
    const dy = y + 0.5 - center;
    const remain = radius * radius - dy * dy;
    if (remain <= 0) continue;
    const dx = Math.sqrt(remain);
    const x = Math.max(0, Math.floor(center - dx));
    const right = Math.min(size, Math.ceil(center + dx));
    if (right > x) rects.push({ x, y, width: right - x, height: 1 });
  }
  return rects;
}

function createOverlay() {
  overlay = new BrowserWindow({
    width: dialSize(),
    height: dialSize(),
    show: false,
    frame: false,
    transparent: true,
    resizable: false,
    movable: false,
    focusable: false,
    skipTaskbar: true,
    hasShadow: false,
    thickFrame: false,
    roundedCorners: false,
    alwaysOnTop: true,
    backgroundColor: "#00000000",
    webPreferences: {
      preload: path.join(__dirname, "preload.js"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });
  overlay.setIgnoreMouseEvents(true);
    overlay.setContentProtection(true);
  overlay.setAlwaysOnTop(true, "screen-saver");
  overlay.on("ready-to-show", () => {
    if (pendingState) {
      overlay.webContents.send("state", pendingState);
      pendingState = null;
    }
  });
  overlay.loadFile(path.join(__dirname, "../../dist/renderer/index.html"));
}

function applyController() {
  controller.setItemCount(settings.items.length);
  controller.setPressWhenClosed(linux ? settings.pressWhenClosed : settings.knob?.closedPress === "mute" ? "mute" : "open");
  controller.setIdleMs(settings.idleMs);
  controller.setDebounceMs(settings.debounceMs);
  controller.setWrap(settings.wrap);
  controller.setOpenPress(settings.knob?.openPress);
}

function syncCapture() {
  const knob = settings.knob;
  const on = knob.closedTurn !== "volume";
  if (!linux) {
    hook?.send({ cmd: "capture", on });
    return;
  }
  hook?.send({
    cmd: "capture",
    bindings: {
      closed: [
        ...(on ? ["volume-up", "volume-down"] : []),
        ...(settings.pressWhenClosed === "open" ? ["volume-mute"] : []),
      ],
      open: [
        "volume-mute",
        ...((settings.invert ? knob.openLeft : knob.openRight) !== "volume" ? ["volume-up"] : []),
        ...((settings.invert ? knob.openRight : knob.openLeft) !== "volume" ? ["volume-down"] : []),
      ],
    },
  });
}

function tryRegister(accel, fn) {
  if (!accel || accel === "Escape") return true;
  try {
    const ok = globalShortcut.register(accel, fn);
    if (!ok) shortcutMisses.push(accel);
    return ok;
  } catch (error) {
    log(`shortcut failed ${accel}: ${error.message}`);
    shortcutMisses.push(accel);
    return false;
  }
}

function nudge(dir) {
  if (!controller.getState().open) applyResult(controller.press(Date.now()));
  applyResult(controller.tick(dir, Date.now()));
}

function launchIndex(index) {
  if (controller.getState().open) applyResult(controller.escape());
  else hideOverlay();
  try {
    const plan = launchItem(settings.items[index], { hasProtocol: protocolRegistered, onError: reportLaunchError });
    log(`launched ${settings.items[index].label} via ${plan.target || plan.type}`);
  } catch (error) {
    reportLaunchError(error);
  }
}

function bindShortcuts() {
  globalShortcut.unregisterAll();
  shortcutMisses = [];
  const shortcuts = settings.shortcuts || {};
  tryRegister("CommandOrControl+Alt+K", openStudio);
  tryRegister(shortcuts.open, () => {
    if (!controller.getState().open) applyResult(controller.press(Date.now()));
  });
  tryRegister(shortcuts.next, () => nudge(1));
  tryRegister(shortcuts.prev, () => nudge(-1));
  tryRegister(shortcuts.close, () => {
    if (controller.getState().open) applyResult(controller.escape());
  });
  settings.items.forEach((item, index) => {
    if (!item.shortcut || item.shortcut === "CommandOrControl+Alt+K") {
      if (item.shortcut) shortcutMisses.push(item.shortcut);
      return;
    }
    tryRegister(item.shortcut, () => launchIndex(index));
  });
}

function syncLogin() {
  if (linux) return;
  const args = app.isPackaged ? [] : [path.resolve(app.getAppPath())];
  app.setLoginItemSettings({
    openAtLogin: Boolean(settings.startWithWindows),
    path: process.execPath,
    args,
  });
}

function applyRuntime() {
  applyController();
  applyOverlaySize();
  syncCapture();
  bindShortcuts();
  syncLogin();
  if (settings.showTray === false) {
    tray?.destroy();
    tray = null;
  } else {
    rebuildTray();
  }
  if (overlay && !overlay.isDestroyed()) sendState(controller.getState().open);
}

function snapshot() {
  return {
    settings,
    images: itemIcons,
    status: {
      hook: hookReady,
      lastTurn,
      paused,
      frontApp,
      misses: shortcutMisses,
      gameHold,
      platform: process.platform,
      version: app.getVersion(),
    },
  };
}

function pushStatus() {
  studio?.send({ status: snapshot().status });
}

function openStudio() {
  if (!studio) {
    openWhenReady = true;
    return;
  }
  hideOverlay();
  studio.open();
}

function iconSignature(items) {
  return items
    .map((item) => `${item.iconMode}|${item.iconImage}|${(item.launch?.candidates || []).join("|")}|${item.launch?.target || ""}`)
    .join(";");
}

async function saveFromStudio(next) {
  const hideTray = settings.showTray !== false && next.showTray === false;
  settings = syncActive(next);
  saveMenu(menuFile, settings);
  const key = iconSignature(settings.items);
  applyRuntime();
  if (key !== iconKey) {
    iconKey = key;
    await refreshIcons();
    sendState(controller.getState().open);
  }
  if (hideTray) notify("Tray icon hidden. Press Ctrl+Alt+K to open Configure.");
  const snap = snapshot();
  studio?.send(snap);
  return snap;
}

function openKnown(which) {
  if (which === "menu") return shell.openPath(menuFile);
  if (which === "log") return shell.openPath(logFile);
  return "";
}

function iconData(file) {
  const image = nativeImage.createFromPath(file);
  if (image.isEmpty()) return null;
  return image.resize({ width: 64, height: 64 }).toDataURL();
}

function isFullscreen(message) {
  const width = message.right - message.left;
  const height = message.bottom - message.top;
  if (width < 400 || height < 300) return false;
  const name = String(message.name || "").toLowerCase();
  if (!name || name === "explorer.exe" || name.includes("electron")) return false;
  return screen.getAllDisplays().some((display) => {
    const bounds = display.bounds;
    return (
      Math.abs(message.left - bounds.x) < 8 &&
      Math.abs(message.top - bounds.y) < 8 &&
      Math.abs(width - bounds.width) < 16 &&
      Math.abs(height - bounds.height) < 16
    );
  });
}

function maybeSwitch(name) {
  const rule = settings.rules.find((entry) => entry.process.toLowerCase() === String(name).toLowerCase());
  if (!rule || rule.profileId === settings.activeProfile) return;
  const profile = settings.profiles.find((entry) => entry.id === rule.profileId);
  if (!profile) return;
  settings = syncActive({ ...settings, activeProfile: profile.id, items: profile.items });
  saveMenu(menuFile, settings);
  iconKey = "";
  applyRuntime();
  refreshIcons().then(() => {
    iconKey = iconSignature(settings.items);
    sendState(controller.getState().open);
    studio?.send(snapshot());
  });
  log(`profile ${profile.name} because ${name}`);
}

function onFront(message) {
  frontApp = message.name || "";
  if (settings.autoSwitch && !studio?.isFocused()) maybeSwitch(frontApp);
  const full = Boolean(settings.pauseFullscreen) && !paused && isFullscreen(message);
  if (full && !gameHold) {
    gameHold = true;
    hideOverlay();
    hook?.send({ cmd: "pause" });
    log(`paused for fullscreen ${frontApp}`);
  } else if (!full && gameHold) {
    gameHold = false;
    if (!paused) {
      hook?.send({ cmd: "resume" });
      syncCapture();
    }
    log("resumed after fullscreen");
  }
  pushStatus();
}

function setupUpdates() {
  if (!app.isPackaged || linux) return;
  autoUpdater.autoDownload = true;
  autoUpdater.autoInstallOnAppQuit = true;
  autoUpdater.on("update-available", () => {
    log("update available");
    notify("A newer Knob mod is downloading.");
  });
  autoUpdater.on("update-downloaded", () => {
    updateReady = true;
    log("update downloaded");
    notify("Update ready. Quit Knob mod, or choose Restart to update in the tray menu.");
    rebuildTray();
  });
  autoUpdater.on("error", (error) => log(`update failed: ${error.message}`));
  autoUpdater.checkForUpdates().catch((error) => log(`update check failed: ${error.message}`));
}

app.setAppUserModelId("com.knobmod.app");
const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  console.log("Knob mod is already running. Quit it from the tray icon, then start it again.");
  app.quit();
} else {
  app.on("second-instance", () => openStudio());
  app.whenReady().then(async () => {
    logFile = path.join(app.getPath("userData"), "knob-mod.log");
    loadSettings();
    iconKey = iconSignature(settings.items);
    studio = createStudio({
      snapshot,
      save: saveFromStudio,
      testDial: () => {
        if (linux && !controller.getState().open) applyResult(controller.press(Date.now()));
        else showOverlay();
      },
      describeApp,
      openPath: openKnown,
      iconData,
      quitting: () => quitting,
      log,
    });
    applyRuntime();
    await refreshIcons();
    createOverlay();
    overlay.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
    installHook();
    if (openWhenReady) studio.open();
    setupUpdates();
    notify("Knob mod is running. Right-click the ring icon beside the clock and choose Configure.");
    log(`menu file ${menuFile}`);
  });
}

app.on("before-quit", () => {
  quitting = true;
  clearTimeout(idleTimer);
  clearTimeout(pressTimer);
  globalShortcut.unregisterAll();
  hook?.uninstall();
});

app.on("window-all-closed", () => {});
