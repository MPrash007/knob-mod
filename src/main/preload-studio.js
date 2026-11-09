const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("studio", {
  get: () => ipcRenderer.invoke("studio:get"),
  save: (settings) => ipcRenderer.invoke("studio:save", settings),
  pickExe: () => ipcRenderer.invoke("studio:pick-exe"),
  pickIcon: () => ipcRenderer.invoke("studio:pick-icon"),
  testDial: () => ipcRenderer.invoke("studio:test"),
  openPath: (which) => ipcRenderer.invoke("studio:open-path", which),
  minimize: () => ipcRenderer.invoke("studio:minimize"),
  maximize: () => ipcRenderer.invoke("studio:maximize"),
  close: () => ipcRenderer.invoke("studio:close"),
  onStatus(callback) {
    const listener = (_event, status) => callback(status);
    ipcRenderer.on("studio:status", listener);
    return () => ipcRenderer.removeListener("studio:status", listener);
  },
});
