// Borrow the volume knob while this process is alive.
// RegisterHotKey eats normal volume keys. A small guard reverts volume
// changes that never arrive as keys, which some keyboard knobs do.

const { spawn } = require("child_process");
const fs = require("fs");
const path = require("path");
const koffi = require("koffi");

const VK_ESCAPE = 0x1b;
const VK_VOLUME_MUTE = 0xad;
const VK_VOLUME_DOWN = 0xae;
const VK_VOLUME_UP = 0xaf;
const WM_HOTKEY = 0x0312;
const PM_REMOVE = 0x0001;
const HOTKEY_UP = 1;
const HOTKEY_DOWN = 2;
const HOTKEY_MUTE = 3;
const HOTKEY_ESCAPE = 4;

const user32 = koffi.load("user32.dll");
const kernel32 = koffi.load("kernel32.dll");
koffi.struct("POINT", { x: "int32", y: "int32" });
koffi.struct("RECT", { left: "int32", top: "int32", right: "int32", bottom: "int32" });
koffi.struct("MSG", {
  hwnd: "void *",
  message: "uint32",
  wParam: "uintptr",
  lParam: "intptr",
  time: "uint32",
  pt: "POINT",
});

const RegisterHotKey = user32.func("int RegisterHotKey(void *hwnd, int id, uint32 modifiers, uint32 vk)");
const UnregisterHotKey = user32.func("int UnregisterHotKey(void *hwnd, int id)");
const PeekMessageW = user32.func("int PeekMessageW(_Out_ MSG *lpMsg, void *hwnd, uint32 min, uint32 max, uint32 remove)");
const GetForegroundWindow = user32.func("void * GetForegroundWindow()");
const GetWindowRect = user32.func("int GetWindowRect(void *hwnd, _Out_ RECT *rect)");
const GetWindowThreadProcessId = user32.func("uint32 GetWindowThreadProcessId(void *hwnd, _Out_ uint32 *pid)");
const OpenProcess = kernel32.func("void * OpenProcess(uint32 access, int inherit, uint32 pid)");
const CloseHandle = kernel32.func("int CloseHandle(void *h)");
const QueryFullProcessImageNameW = kernel32.func(
  "int QueryFullProcessImageNameW(void *h, uint32 flags, _Out_ uint16_t *buf, _Inout_ uint32 *size)",
);
const GetLastError = kernel32.func("uint32 GetLastError()");

const ROTATE_HOTKEYS = [
  [HOTKEY_UP, VK_VOLUME_UP, "volume-up"],
  [HOTKEY_DOWN, VK_VOLUME_DOWN, "volume-down"],
];

let closed = false;
let paused = false;
let menuOpen = false;
let captureClosed = false;
let watchTick = 0;
let lastFront = "";
let frontWatchFailed = false;
let guard = null;
let lastEmit = { type: "", at: 0 };
const msg = {};
let switcher = null;

function emit(event, extra = {}) {
  if (closed) return;
  process.stdout.write(`${JSON.stringify({ event, ...extra })}\n`);
}

function emitKnob(type) {
  if (type !== "volume-mute") {
    const now = Date.now();
    if (lastEmit.type === type && now - lastEmit.at < 45) return;
    lastEmit = { type, at: now };
  }
  emit(type);
}

function registerMuteKey() {
  const ok = Boolean(RegisterHotKey(null, HOTKEY_MUTE, 0, VK_VOLUME_MUTE));
  emit("log", { message: `mute hotkey ${ok ? "ok" : `failed ${GetLastError()}`}` });
}

function registerRotateKeys() {
  for (const [id] of ROTATE_HOTKEYS) UnregisterHotKey(null, id);
  const results = {};
  for (const [id, vk, name] of ROTATE_HOTKEYS) {
    const ok = Boolean(RegisterHotKey(null, id, 0, vk));
    results[name] = ok ? "ok" : `failed ${GetLastError()}`;
  }
  emit("log", { message: `rotate hotkeys ${JSON.stringify(results)}` });
}

function unregisterRotateKeys() {
  for (const [id] of ROTATE_HOTKEYS) UnregisterHotKey(null, id);
}

function holdingRotate() {
  return !paused && (menuOpen || captureClosed);
}

function syncRotate() {
  if (holdingRotate()) registerRotateKeys();
  else unregisterRotateKeys();
  tellGuard(holdingRotate() ? "resume" : "pause");
  setEscapeHotkey(menuOpen && !paused);
}

function setNavigation(enabled) {
  menuOpen = enabled && !paused;
  syncRotate();
}

function watchFront() {
  try {
    const hwnd = GetForegroundWindow();
    if (!hwnd) return;
    const rect = {};
    if (!GetWindowRect(hwnd, rect)) return;
    const pid = new Uint32Array(1);
    GetWindowThreadProcessId(hwnd, pid);
    let name = "";
    const handle = OpenProcess(0x1000, 0, pid[0]);
    if (handle) {
      const chars = new Uint16Array(260);
      const size = new Uint32Array([260]);
      if (QueryFullProcessImageNameW(handle, 0, chars, size)) {
        name = Array.from(chars.slice(0, size[0]))
          .map((code) => String.fromCharCode(code))
          .join("")
          .split("\\")
          .pop();
      }
      CloseHandle(handle);
    }
    const key = `${name}|${rect.left},${rect.top},${rect.right},${rect.bottom}`;
    if (key === lastFront) return;
    lastFront = key;
    emit("front", { name, left: rect.left, top: rect.top, right: rect.right, bottom: rect.bottom });
  } catch (error) {
    if (frontWatchFailed) return;
    frontWatchFailed = true;
    emit("log", { message: `front watch failed: ${error.message}` });
  }
}

function setEscapeHotkey(open) {
  if (open) RegisterHotKey(null, HOTKEY_ESCAPE, 0, VK_ESCAPE);
  else UnregisterHotKey(null, HOTKEY_ESCAPE);
}

function guardExe() {
  const bundled = path.join(__dirname, "../../bin/volume-guard.exe");
  const exe = __dirname.includes("app.asar")
    ? path.join(process.env.APPDATA || path.dirname(process.execPath), "knob-mod", "volume-guard.exe")
    : bundled;
  if (fs.existsSync(exe)) return exe;
  const csc = "C:\\Windows\\Microsoft.NET\\Framework64\\v4.0.30319\\csc.exe";
  if (!fs.existsSync(csc)) return null;
  fs.mkdirSync(path.dirname(exe), { recursive: true });
  const compiled = spawn(csc, ["/nologo", "/optimize+", `/out:${exe}`, path.join(__dirname, "volume-guard.cs")], {
    windowsHide: true,
  });
  return new Promise((resolve) => {
    compiled.on("exit", (code) => resolve(code === 0 && fs.existsSync(exe) ? exe : null));
  });
}

async function startGuard() {
  const exe = await guardExe();
  if (!exe) {
    emit("log", { message: "volume guard unavailable" });
    return;
  }
  guard = spawn(exe, [], { stdio: ["pipe", "pipe", "pipe"], windowsHide: true });
  let buffer = "";
  guard.stdout.setEncoding("utf8");
  guard.stdout.on("data", (chunk) => {
    buffer += chunk;
    let nl;
    while ((nl = buffer.indexOf("\n")) >= 0) {
      const line = buffer.slice(0, nl).trim();
      buffer = buffer.slice(nl + 1);
      if (!line) continue;
      try {
        const message = JSON.parse(line);
        if (message.event === "ready") emit("log", { message: "volume guard ready" });
        else if (holdingRotate() && message.event !== "volume-mute") emitKnob(message.event);
      } catch (error) {
        emit("log", { message: `volume guard output: ${error.message}` });
      }
    }
  });
  guard.stderr.setEncoding("utf8");
  guard.stderr.on("data", (chunk) => emit("log", { message: String(chunk).trim() }));
  guard.on("exit", (code) => emit("log", { message: `volume guard exited (${code})` }));
}

function tellGuard(command) {
  if (guard?.stdin.writable) guard.stdin.write(`${command}\n`);
}

function shutdown(code = 0) {
  if (closed) return;
  closed = true;
  clearInterval(pump);
  switcher?.close();
  unregisterRotateKeys();
  UnregisterHotKey(null, HOTKEY_MUTE);
  UnregisterHotKey(null, HOTKEY_ESCAPE);
  tellGuard("quit");
  setTimeout(() => process.exit(code), 150);
}

const pump = setInterval(() => {
  let saw = true;
  while (saw) {
    saw = Boolean(PeekMessageW(msg, null, 0, 0, PM_REMOVE));
    if (!saw || paused) continue;
    if (msg.message !== WM_HOTKEY) continue;
    const id = Number(msg.wParam);
    if (id === HOTKEY_UP && holdingRotate()) emitKnob("volume-up");
    else if (id === HOTKEY_DOWN && holdingRotate()) emitKnob("volume-down");
    else if (id === HOTKEY_MUTE) {
      if (!menuOpen) setNavigation(true);
      emitKnob("volume-mute");
    } else if (id === HOTKEY_ESCAPE && menuOpen) emitKnob("escape");
  }
  switcher?.flush();
  watchTick += 1;
  if (watchTick % 100 === 0) watchFront();
}, 8);

let stdin = "";
process.stdin.setEncoding("utf8");
process.stdin.on("data", (chunk) => {
  stdin += chunk;
  let nl;
  while ((nl = stdin.indexOf("\n")) >= 0) {
    const line = stdin.slice(0, nl).trim();
    stdin = stdin.slice(nl + 1);
    if (!line) continue;
    try {
      const command = JSON.parse(line);
      if (command.cmd === "pause") {
        paused = true;
        switcher?.setPaused(true);
        menuOpen = false;
        unregisterRotateKeys();
        UnregisterHotKey(null, HOTKEY_MUTE);
        setEscapeHotkey(false);
        tellGuard("pause");
      }
      if (command.cmd === "resume") {
        paused = false;
        switcher?.setPaused(false);
        registerMuteKey();
        setNavigation(false);
      }
      if (command.cmd === "menu") setNavigation(Boolean(command.open));
      if (command.cmd === "capture") {
        captureClosed = Boolean(command.on);
        if (!paused) syncRotate();
      }
      if (command.cmd === "quit") shutdown(0);
    } catch (error) {
      emit("log", { message: `bad command: ${error.message}` });
    }
  }
});

process.on("SIGTERM", () => shutdown(0));
process.on("SIGINT", () => shutdown(0));
process.stdin.on("end", () => shutdown(0));

registerMuteKey();
try {
  switcher = require("./hook-switch-windows").installSwitcher(
    user32, kernel32, () => emit("switch-start"), (message) => emit("log", { message }),
  );
} catch (error) {
  emit("log", { message: `app switching unavailable: ${error.message}` });
}
startGuard().then(() => {
  tellGuard("pause");
  emit("ready");
});
