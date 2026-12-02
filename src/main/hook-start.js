const { startHookProcess } = require("./hook");

function startPlatformHook(onEvent, log = () => {}) {
  if (process.platform === "win32") return startHookProcess(onEvent, log);
  if (process.platform === "darwin") return require("./hook-mac").startMacHook(onEvent, log);
  if (process.platform === "linux") return require("./hook-linux").startLinuxHook(onEvent, log);
  log("this system has no knob hook — the volume keys stay normal");
  onEvent({
    event: "error",
    message: "Knob mod has no keyboard hook for this platform.",
  });
  return { send() {}, uninstall() {} };
}

module.exports = { startPlatformHook };
