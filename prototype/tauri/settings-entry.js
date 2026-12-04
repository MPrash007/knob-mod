const { core, event } = window.__TAURI__;
const get = () => core.invoke("studio_get");

window.studio = {
  get,
  save: (settings) => core.invoke("studio_save", { settings }).catch((error) => {
    window.alert(`Could not save your changes: ${error}`);
    return get();
  }),
  pickExe: () => core.invoke("studio_pick_exe"),
  pickIcon: () => core.invoke("studio_pick_icon"),
  testDial: () => core.invoke("studio_test"),
  openPath: (which) => core.invoke("studio_open_path", { which }),
  minimize: () => core.invoke("studio_window", { action: "minimize" }),
  maximize: () => core.invoke("studio_window", { action: "maximize" }),
  close: () => core.invoke("studio_window", { action: "close" }),
  onStatus(callback) {
    let active = true;
    const listener = event.listen("studio-status", ({ payload }) => {
      if (active) callback(payload);
    });
    return () => {
      active = false;
      listener.then((unlisten) => unlisten()).catch(console.error);
    };
  },
};

import("../../src/renderer/settings.jsx");
