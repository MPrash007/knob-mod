const { spawn } = require("child_process");
const fs = require("fs");

function resolveShortcut(file, deps = {}) {
  const target = String(file || "");
  if (!target.toLowerCase().endsWith(".lnk")) return target || null;
  const exists = deps.exists || fs.existsSync;
  if (!exists(target)) return null;
  const spawnSync = deps.spawnSync || require("child_process").spawnSync;
  const escaped = target.replace(/'/g, "''");
  const result = spawnSync(
    "powershell.exe",
    ["-NoProfile", "-WindowStyle", "Hidden", "-Command", `(New-Object -ComObject WScript.Shell).CreateShortcut('${escaped}').TargetPath`],
    { encoding: "utf8", windowsHide: true, timeout: 4000 },
  );
  const resolved = String(result.stdout || "").replace(/^\uFEFF/, "").trim();
  if (resolved && exists(resolved)) return resolved;
  return target;
}

function expand(value, env = process.env) {
  return String(value).replace(/%([^%]+)%/g, (_, name) => env[name] ?? "");
}

function pickExecutable(candidates, exists = fs.existsSync, env = process.env) {
  for (const candidate of candidates || []) {
    const resolved = expand(candidate, env);
    if (resolved && exists(resolved)) return resolved;
  }
  return null;
}

function planLaunch(item, deps = {}) {
  const launch = item?.launch;
  if (!launch) return { type: "error", message: `${item?.label || "Item"} has no launch action` };

  if (launch.kind === "exe") {
    const exe = pickExecutable(launch.candidates, deps.exists, deps.env);
    if (exe) {
      return {
        type: "exe",
        target: exe,
        args: (launch.args || []).map((arg) => expand(arg, deps.env)),
      };
    }
    if (launch.fallback) return { type: "shell", target: launch.fallback };
    return { type: "error", message: `${item.label} is not installed` };
  }

  if (launch.kind === "keys") {
    if (!launch.keys) return { type: "error", message: `${item.label} has no key shortcut` };
    return { type: "keys", keys: String(launch.keys) };
  }

  if (launch.kind === "script") {
    if (!launch.command) return { type: "error", message: `${item.label} has no script` };
    return { type: "script", command: String(launch.command) };
  }

  if (launch.kind === "shell") {
    const scheme = String(launch.target).replace(/:$/, "");
    const looksLikeProtocol = scheme.includes(":") === false && String(launch.target).endsWith(":");
    if (launch.fallback && looksLikeProtocol && deps.hasProtocol && !deps.hasProtocol(scheme)) {
      return { type: "shell", target: launch.fallback };
    }
    return { type: "shell", target: launch.target };
  }

  return { type: "error", message: `Unknown launch kind for ${item.label}` };
}

function launchItem(item, deps = {}) {
  const platform = deps.platform || process.platform;
  if (platform === "darwin") {
    return require("./launcher-mac").launchItem(item, deps);
  }
  if (platform === "linux") return require("./launcher-linux").launchLinuxItem(item, deps);
  const plan = planLaunch(item, deps);
  if (plan.type === "error") {
    const error = new Error(plan.message);
    error.plan = plan;
    throw error;
  }

  const spawnImpl = deps.spawn || spawn;
  if (plan.type === "exe") {
    const child = spawnImpl(plan.target, plan.args || [], {
      detached: true,
      stdio: "ignore",
      windowsHide: true,
    });
    child.unref?.();
    return plan;
  }

  if (plan.type === "keys") {
    const child = spawnImpl(
      "powershell.exe",
      ["-NoProfile", "-WindowStyle", "Hidden", "-Command", sendKeysCommand(plan.keys)],
      { detached: true, stdio: "ignore", windowsHide: true },
    );
    child.unref?.();
    return plan;
  }

  if (plan.type === "script") {
    const child = spawnImpl("cmd.exe", ["/d", "/c", plan.command], {
      detached: true,
      stdio: "ignore",
      windowsHide: true,
    });
    child.unref?.();
    return plan;
  }

  const child = spawnImpl("cmd.exe", ["/d", "/c", "start", "", plan.target], {
    detached: true,
    stdio: "ignore",
    windowsHide: true,
  });
  child.unref?.();
  return plan;
}

function sendKeysCommand(accel) {
  const parts = String(accel).split("+");
  const key = parts[parts.length - 1];
  let prefix = "";
  for (const part of parts.slice(0, -1)) {
    if (part === "CommandOrControl" || part === "Ctrl" || part === "Control") prefix += "^";
    else if (part === "Alt") prefix += "%";
    else if (part === "Shift") prefix += "+";
  }
  const named = {
    Space: " ",
    Enter: "{ENTER}",
    Tab: "{TAB}",
    Escape: "{ESC}",
    Left: "{LEFT}",
    Right: "{RIGHT}",
    Up: "{UP}",
    Down: "{DOWN}",
  };
  const token = named[key] || (key.length === 1 ? `{${key.toLowerCase()}}` : `{${key}}`);
  const send = (prefix + token).replace(/'/g, "''");
  return `Add-Type -AssemblyName System.Windows.Forms; [System.Windows.Forms.SendKeys]::SendWait('${send}')`;
}

function protocolRegistered(scheme) {
  const { spawnSync } = require("child_process");
  const keys = [`HKCU\\Software\\Classes\\${scheme}`, `HKCR\\${scheme}`];
  return keys.some((key) => {
    const result = spawnSync("reg.exe", ["query", key], { windowsHide: true, encoding: "utf8" });
    return result.status === 0;
  });
}

module.exports = { expand, pickExecutable, planLaunch, launchItem, protocolRegistered, resolveShortcut };
