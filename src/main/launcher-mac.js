const { spawn } = require("child_process");
const fs = require("fs");
const path = require("path");

function openTarget(target, deps) {
  const spawnImpl = deps.spawn || spawn;
  const child = spawnImpl("open", [target], { detached: true, stdio: "ignore" });
  child.unref?.();
  return child;
}

function launchItem(item, deps = {}) {
  const launch = item?.launch;
  if (!launch) {
    const error = new Error(`${item?.label || "Item"} has no launch action`);
    throw error;
  }
  const exists = deps.exists || fs.existsSync;

  if (launch.kind === "app" || launch.kind === "exe") {
    const target = (launch.candidates || []).find((candidate) => candidate && exists(candidate));
    if (!target) {
      const error = new Error(`${item.label} is not installed`);
      throw error;
    }
    openTarget(target, deps);
    return { type: "app", target };
  }

  if (launch.kind === "shell") {
    openTarget(String(launch.target), deps);
    return { type: "shell", target: launch.target };
  }

  if (launch.kind === "keys") {
    if (!launch.keys) {
      const error = new Error(`${item.label} has no key shortcut`);
      throw error;
    }
    const spawnImpl = deps.spawn || spawn;
    const child = spawnImpl("osascript", ["-e", keystroke(launch.keys)], { detached: true, stdio: "ignore" });
    child.unref?.();
    return { type: "keys", keys: launch.keys };
  }

  if (launch.kind === "script") {
    if (!launch.command) {
      const error = new Error(`${item.label} has no script`);
      throw error;
    }
    const spawnImpl = deps.spawn || spawn;
    const child = spawnImpl("bash", ["-lc", launch.command], { detached: true, stdio: "ignore" });
    child.unref?.();
    return { type: "script", command: launch.command };
  }

  const error = new Error(`Unknown launch kind for ${item.label}`);
  throw error;
}

function keystroke(accel) {
  const parts = String(accel).split("+");
  const key = parts.pop();
  const using = parts
    .map((part) => {
      if (part === "CommandOrControl" || part === "Ctrl" || part === "Control" || part === "Meta") return "command down";
      if (part === "Alt") return "option down";
      if (part === "Shift") return "shift down";
      return "";
    })
    .filter(Boolean);
  const token = key.length === 1 ? key.toLowerCase() : key;
  const mods = using.length ? ` using {${using.join(", ")}}` : "";
  return `tell application "System Events" to keystroke "${token.replace(/"/g, "")}"${mods}`;
}

async function describeApp(file, fileIcon) {
  const name = path.basename(file, path.extname(file));
  const icon = fileIcon ? await fileIcon(file) : null;
  return { name, icon, launch: { kind: "app", candidates: [file] } };
}

function iconFile(item, exists = fs.existsSync) {
  const launch = item?.launch || {};
  const candidates = launch.candidates || [];
  const file = candidates.find((candidate) => candidate && exists(candidate));
  if (file) return file;
  const target = String(launch.target || "");
  if (target && exists(target)) return target;
  return null;
}

module.exports = { launchItem, describeApp, iconFile, keystroke };
