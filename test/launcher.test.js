const test = require("node:test");
const assert = require("node:assert/strict");
const { pickExecutable, planLaunch, resolveShortcut, launchItem } = require("../src/main/launcher");

test("expands environment variables and picks the first installed executable", () => {
  const picked = pickExecutable(
    ["%LOCALAPPDATA%\\Missing.exe", "%ProgramFiles%\\Google\\Chrome\\Application\\chrome.exe"],
    (file) => file.endsWith("chrome.exe"),
    { LOCALAPPDATA: "C:\\Users\\Prash\\AppData\\Local", ProgramFiles: "C:\\Program Files" },
  );
  assert.equal(picked, "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe");
});

test("falls back when a protocol is not registered", () => {
  const plan = planLaunch(
    {
      label: "WhatsApp",
      launch: { kind: "shell", target: "whatsapp:", fallback: "https://web.whatsapp.com" },
    },
    { hasProtocol: () => false },
  );
  assert.deepEqual(plan, { type: "shell", target: "https://web.whatsapp.com" });
});

test("a desktop shortcut resolves to the app it points at", () => {
  const resolved = resolveShortcut("C:\\Users\\Prash\\Desktop\\Chrome.lnk", {
    exists: (file) => file.endsWith(".lnk") || file.endsWith("chrome.exe"),
    spawnSync: () => ({ stdout: "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe\n" }),
  });
  assert.equal(resolved, "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe");
});

test("mac launch opens the app bundle and does not use the Windows launcher", () => {
  const calls = [];
  const plan = launchItem(
    { label: "Safari", launch: { kind: "app", candidates: ["/Applications/Safari.app"] } },
    {
      platform: "darwin",
      exists: () => true,
      spawn: (cmd, args) => {
        calls.push([cmd, args]);
        return { unref() {} };
      },
    },
  );
  assert.equal(plan.type, "app");
  assert.deepEqual(calls, [["open", ["/Applications/Safari.app"]]]);
});

test("reports a missing app instead of launching a guess", () => {
  const plan = planLaunch(
    { label: "VS Code", launch: { kind: "exe", candidates: ["%LOCALAPPDATA%\\Code.exe"] } },
    { exists: () => false, env: { LOCALAPPDATA: "C:\\Users\\Prash\\AppData\\Local" } },
  );
  assert.equal(plan.type, "error");
});

test("Linux launches desktop entries, URLs, and scripts with native commands", () => {
  const calls = [];
  const deps = {
    platform: "linux",
    exists: () => true,
    hasLinuxProtocol: () => false,
    spawn: (command, args) => {
      calls.push([command, args]);
      return { unref() {} };
    },
  };
  launchItem({ label: "Files", launch: { kind: "exe", candidates: ["/apps/Files.desktop"] } }, deps);
  launchItem({
    label: "WhatsApp",
    launch: { kind: "shell", target: "whatsapp:", fallback: "https://web.whatsapp.com" },
  }, deps);
  launchItem({ label: "Script", launch: { kind: "script", command: "pwd" } }, deps);
  assert.deepEqual(calls, [
    ["gio", ["launch", "--", "/apps/Files.desktop"]],
    ["gio", ["open", "--", "https://web.whatsapp.com"]],
    ["/bin/sh", ["-c", "pwd"]],
  ]);
});

test("Ubuntu adapts stock actions without overwriting customized actions or profiles", () => {
  const { linuxMenu } = require("../src/main/launcher-linux");
  const defaults = require("../default-menu.json");
  const chrome = defaults.items.find((item) => item.label === "Chrome");
  const custom = { ...chrome, launch: { kind: "shell", target: "https://example.org" } };
  const menu = { items: [], profiles: [{ id: "work", items: [custom, { ...chrome, label: "Browser" }] }] };
  const result = linuxMenu(menu);
  assert.equal(result.profiles[0].id, "work");
  assert.deepEqual(result.profiles[0].items[0], custom);
  assert.equal(result.profiles[0].items[1].label, "Browser");
  assert.equal(result.profiles[0].items[1].launch.candidates[0], "/usr/share/applications/google-chrome.desktop");
  assert.equal(menu.profiles[0].items[1].launch, chrome.launch);
});

test("Windows still launches shell targets with cmd.exe", () => {
  const calls = [];
  launchItem({ label: "Terminal", launch: { kind: "shell", target: "wt" } }, {
    platform: "win32",
    spawn: (command, args) => {
      calls.push([command, args]);
      return { unref() {} };
    },
  });
  assert.deepEqual(calls, [["cmd.exe", ["/d", "/c", "start", "", "wt"]]]);
});
