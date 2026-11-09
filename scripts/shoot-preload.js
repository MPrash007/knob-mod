const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("studio", {
  get: () => ipcRenderer.invoke("studio:get"),
  save: (settings) => ipcRenderer.invoke("studio:save", settings),
  pickExe: async () => null,
  pickIcon: async () => null,
  testDial: async () => {},
  openPath: async () => {},
  minimize: async () => {},
  maximize: async () => {},
  close: async () => {},
  onStatus: () => () => {},
});
