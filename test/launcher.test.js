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
