const { app, BrowserWindow, dialog, ipcMain, screen } = require("electron");
const path = require("path");

function createStudio(api) {
  let win = null;
  let hooked = false;

  function parent() {
    return win && !win.isDestroyed() ? win : undefined;
  }

  function ensureIpc() {
    if (hooked) return;
    hooked = true;
    ipcMain.handle("studio:get", () => api.snapshot());
    ipcMain.handle("studio:save", (_event, next) => api.save(next));
    ipcMain.handle("studio:pick-exe", async () => {
      const linux = process.platform === "linux";
      const result = await dialog.showOpenDialog(parent(), {
        title: "Choose an app",
        defaultPath: process.platform === "darwin" ? "/Applications" : linux ? "/usr/share/applications" : app.getPath("desktop"),
        filters:
          process.platform === "darwin"
            ? [
                { name: "Applications", extensions: ["app"] },
                { name: "All files", extensions: ["*"] },
              ]
            : [
                { name: "Applications", extensions: linux ? ["desktop", "AppImage"] : ["lnk", "exe"] },
                { name: "All files", extensions: ["*"] },
              ],
        properties: process.platform === "darwin" ? ["openFile", "openDirectory"] : ["openFile"],
      });
      if (result.canceled || !result.filePaths[0]) return null;
      return api.describeApp(result.filePaths[0]);
    });
    ipcMain.handle("studio:pick-icon", async () => {
      const result = await dialog.showOpenDialog(parent(), {
        title: "Choose an icon",
        filters: [{ name: "Images", extensions: ["png", "jpg", "jpeg", "ico", "webp", "bmp"] }],
        properties: ["openFile"],
      });
      if (result.canceled) return null;
      return api.iconData(result.filePaths[0]);
    });
    ipcMain.handle("studio:test", () => api.testDial());
    ipcMain.handle("studio:open-path", (_event, which) => api.openPath(which));
    ipcMain.handle("studio:minimize", () => parent()?.minimize());
    ipcMain.handle("studio:maximize", () => {
      const window = parent();
      if (!window) return;
      if (window.isMaximized()) window.unmaximize();
      else window.maximize();
    });
    ipcMain.handle("studio:close", () => parent()?.hide());
  }

  function reveal() {
    if (!win || win.isDestroyed()) return;
    if (win.isMinimized()) win.restore();
    win.show();
    win.setAlwaysOnTop(true, "floating");
    win.focus();
    win.moveTop();
    setTimeout(() => {
      if (win && !win.isDestroyed()) win.setAlwaysOnTop(false);
    }, 400);
  }

  function open() {
    try {
      ensureIpc();
      if (win && !win.isDestroyed()) {
        reveal();
        return;
      }
      const area = screen.getDisplayNearestPoint(screen.getCursorScreenPoint()).workArea;
      const width = Math.max(720, Math.min(1040, area.width - 24));
      const height = Math.max(520, Math.min(660, area.height - 24));
      const page = path.join(__dirname, "../../dist/renderer/settings.html");
      win = new BrowserWindow({
        width,
        height,
        minWidth: Math.min(720, area.width),
        minHeight: Math.min(520, area.height),
        x: Math.round(area.x + (area.width - width) / 2),
        y: Math.round(area.y + (area.height - height) / 2),
        show: true,
        frame: false,
        transparent: false,
        resizable: true,
        backgroundColor: "#121316",
        autoHideMenuBar: true,
        title: "Knob Mod",
        webPreferences: {
          preload: path.join(__dirname, "preload-studio.js"),
          contextIsolation: true,
          nodeIntegration: false,
          sandbox: true,
        },
      });
      win.webContents.on("did-fail-load", (_event, code, description, url) => {
        api.log?.(`settings failed to load (${code}) ${description} ${url}`);
      });
      win.webContents.on("console-message", (event, level, message) => {
        const text = event?.message || message;
        const severity = event?.level ?? level ?? 0;
        if (severity >= 2 && text) api.log?.(`settings: ${text}`);
      });
      win.webContents.on("render-process-gone", (_event, details) => {
        api.log?.(`settings crashed: ${details.reason}`);
      });
      win.on("close", (event) => {
        if (api.quitting()) return;
        event.preventDefault();
        win.hide();
      });
      win.loadFile(page);
      reveal();
      api.log?.("opened configure");
    } catch (error) {
      api.log?.(`configure failed: ${error.message}`);
    }
  }

  function send(payload) {
    if (win && !win.isDestroyed() && !win.webContents.isLoading()) {
      win.webContents.send("studio:status", payload);
    }
  }

  function isFocused() {
    return Boolean(win && !win.isDestroyed() && win.isFocused());
  }

  return { open, send, isFocused };
}

module.exports = { createStudio };
