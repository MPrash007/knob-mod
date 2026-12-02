const { spawn, spawnSync } = require("child_process");
const os = require("os");
const { isDeepStrictEqual } = require("util");
const { planLaunch } = require("./launcher");
const defaults = require("../../default-menu.json");

function linuxMenu(menu) {
  const actions = {
    WhatsApp: { kind: "shell", target: "https://web.whatsapp.com" },
    Chrome: { kind: "exe", candidates: ["/usr/share/applications/google-chrome.desktop", "/usr/bin/google-chrome"], fallback: "https://www.google.com" },
    "VS Code": { kind: "exe", candidates: ["/usr/share/applications/com.microsoft.VSCode.desktop", "/usr/bin/code", "/snap/bin/code"] },
    Explorer: { kind: "exe", candidates: ["/usr/share/applications/org.gnome.Nautilus.desktop"], fallback: os.homedir() },
    Terminal: { kind: "exe", candidates: ["/usr/bin/xdg-terminal-exec", "/usr/bin/ptyxis", "/usr/bin/gnome-terminal"] },
    Camera: { kind: "exe", candidates: ["/usr/share/applications/org.gnome.Snapshot.desktop", "/usr/bin/cheese"] },
  };
  function adaptItems(items) {
    if (!Array.isArray(items)) return items;
    return items.map((item) => {
      const original = defaults.items.find((entry) => isDeepStrictEqual(entry.launch, item?.launch));
      return original ? { ...item, launch: actions[original.label] } : item;
    });
  }
  return {
    ...menu,
    items: adaptItems(menu.items),
    profiles: Array.isArray(menu.profiles)
      ? menu.profiles.map((profile) => {
          if (!profile || typeof profile !== "object") return profile;
          return { ...profile, items: adaptItems(profile.items) };
        })
      : menu.profiles,
  };
}

function launchLinuxItem(item, deps) {
  const hasProtocol = deps.hasLinuxProtocol || ((scheme) => {
    const result = spawnSync("xdg-mime", ["query", "default", `x-scheme-handler/${scheme}`], {
      encoding: "utf8",
      timeout: 2000,
    });
    return result.status === 0 && Boolean(result.stdout.trim());
  });
  const plan = planLaunch(item, { ...deps, hasProtocol });
  let command;
  let args;
  switch (plan.type) {
    case "error":
      throw new Error(plan.message);
    case "keys":
      throw new Error("Sending keystrokes to other apps is not supported on Ubuntu.");
    case "script":
      command = "/bin/sh";
      args = ["-c", plan.command];
      break;
    case "exe":
      command = plan.target;
      args = plan.args;
      if (!plan.target.endsWith(".desktop")) break;
      command = "gio";
      args = ["launch", "--", plan.target, ...plan.args];
      break;
    default:
      if (!plan.target) throw new Error(`${item.label} has no launch target`);
      command = "gio";
      args = [plan.target.endsWith(".desktop") ? "launch" : "open", "--", plan.target];
  }

  const child = (deps.spawn || spawn)(command, args, { detached: true, stdio: "ignore" });
  child.once?.("error", (error) => deps.onError?.(error));
  child.once?.("exit", (code) => {
    if (code) deps.onError?.(new Error(`${item.label}: ${command} exited with code ${code}`));
  });
  child.unref?.();
  return plan;
}

module.exports = { linuxMenu, launchLinuxItem };
