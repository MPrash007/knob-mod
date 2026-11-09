const { app, BrowserWindow, ipcMain } = require("electron");
const fs = require("fs");
const path = require("path");

const root = path.join(__dirname, "..");
const outDir = path.join(root, "docs", "images");

const items = [
  { label: "WhatsApp", icon: "chat", iconMode: "glyph", shortcut: "", launch: { kind: "shell", target: "whatsapp:" } },
  { label: "Chrome", icon: "language", iconMode: "glyph", shortcut: "CommandOrControl+Alt+C", launch: { kind: "exe", candidates: ["chrome.exe"] } },
  { label: "VS Code", icon: "code", iconMode: "glyph", shortcut: "", launch: { kind: "exe", candidates: ["Code.exe"] } },
  { label: "Explorer", icon: "folder", iconMode: "glyph", shortcut: "", launch: { kind: "exe", candidates: ["explorer.exe"] } },
  { label: "Terminal", icon: "terminal", iconMode: "glyph", shortcut: "", launch: { kind: "shell", target: "wt" } },
  { label: "Camera", icon: "camera", iconMode: "glyph", shortcut: "", launch: { kind: "shell", target: "microsoft.windows.camera:" } },
];

const settings = {
  debounceMs: 110,
  idleMs: 1500,
  invert: false,
  pressWhenClosed: "open",
  wrap: true,
  openPosition: "cursor",
  launchTiming: "press",
  animationMs: 160,
  startWithWindows: false,
  showTray: true,
  tickSound: false,
  pauseFullscreen: false,
  appearance: {
    theme: "frosted",
    dialSize: 340,
    iconSize: 44,
    holeSize: 160,
    blur: 10,
    tint: 12,
    boost: 1.8,
    iconShape: "rounded",
    dots: true,
    liveGlass: false,
  },
  shortcuts: {
    open: "CommandOrControl+Alt+Space",
    next: "CommandOrControl+Alt+Right",
    prev: "CommandOrControl+Alt+Left",
    close: "Escape",
  },
  knob: {
    openRight: "next",
    openLeft: "prev",
    openPress: "launch",
    openDouble: "close",
    closedTurn: "volume",
    closedPress: "open",
  },
  profiles: [{ id: "work", name: "Work", items }],
  activeProfile: "work",
  rules: [],
  autoSwitch: false,
  items,
};

const snap = {
  settings,
  images: [],
  status: { hook: true, lastTurn: "right", paused: false, frontApp: "", misses: [], gameHold: false, platform: "win32" },
};

function wait(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

ipcMain.handle("studio:get", () => snap);
ipcMain.handle("studio:save", () => snap);

app.whenReady().then(async () => {
  fs.mkdirSync(outDir, { recursive: true });

  const configure = new BrowserWindow({
    width: 1040,
    height: 660,
    show: false,
    frame: false,
    backgroundColor: "#121316",
    webPreferences: {
      preload: path.join(__dirname, "shoot-preload.js"),
      contextIsolation: true,
      sandbox: true,
    },
  });
  await configure.loadFile(path.join(root, "dist", "renderer", "settings.html"));
  await wait(900);
  fs.writeFileSync(path.join(outDir, "configure.png"), (await configure.webContents.capturePage()).toPNG());

  const dock = new BrowserWindow({
    width: 340,
    height: 340,
    show: false,
    frame: false,
    backgroundColor: "#1b2434",
    webPreferences: {
      preload: path.join(root, "src", "main", "preload.js"),
      contextIsolation: true,
      sandbox: true,
    },
  });
  await dock.loadFile(path.join(root, "dist", "renderer", "index.html"));
  await dock.webContents.executeJavaScript(
    "document.documentElement.style.background='radial-gradient(circle at 30% 20%, #f2cc8f, transparent 28%), linear-gradient(145deg, #1b2434, #3d5a80 42%, #e07a5f 78%, #f2cc8f)'; document.body.style.background='transparent';",
  );
  await wait(200);
  dock.webContents.send("state", {
    visible: true,
    index: 2,
    appearance: settings.appearance,
    animationMs: 160,
    tickSound: false,
    tick: 0,
    items: items.map((item) => ({ label: item.label, icon: item.icon, image: null })),
  });
  await wait(500);
  fs.writeFileSync(path.join(outDir, "dock.png"), (await dock.webContents.capturePage()).toPNG());
  app.quit();
});
