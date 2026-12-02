const koffi = require("koffi");

const CTRL = new Set([0xa2, 0xa3]);
const OTHER_MODIFIERS = [0x10, 0x12, 0x5b, 0x5c]; // Shift, Alt, Windows
const VOLUME_UP = 0xaf;
const VOLUME_DOWN = 0xae;
const ALT = 0xa4;
const SHIFT = 0xa0;
const TAB = 0x09;
const ESCAPE = 0x1b;

function installSwitcher(user32, kernel32, onStart, log) {
  const keyboardInput = koffi.struct({
    vk: "uint16", scan: "uint16", flags: "uint32", time: "uint32", extra: "uintptr",
  });
  const mouseInput = koffi.struct({
    x: "int32", y: "int32", data: "uint32", flags: "uint32", time: "uint32", extra: "uintptr",
  });
  const input = koffi.struct({ type: "uint32", event: koffi.union({ keyboard: keyboardInput, mouse: mouseInput }) });
  const event = koffi.struct({ vk: "uint32", scan: "uint32", flags: "uint32", time: "uint32", extra: "uintptr" });
  const callbackType = koffi.proto("intptr __stdcall KnobSwitchCallback(int code, uintptr message, void *data)");
  const setHook = user32.func("void * __stdcall SetWindowsHookExW(int type, KnobSwitchCallback *callback, void *module, uint32 thread)");
  const nextHook = user32.func("intptr __stdcall CallNextHookEx(void *hook, int code, uintptr message, void *data)");
  const removeHook = user32.func("int __stdcall UnhookWindowsHookEx(void *hook)");
  const sendInput = user32.func("__stdcall", "SendInput", "uint32", ["uint32", koffi.pointer(input), "int"]);
  const getKey = user32.func("int16 __stdcall GetAsyncKeyState(int vk)");
  const moduleHandle = kernel32.func("void * __stdcall GetModuleHandleW(const void *name)");
  const heldCtrl = new Set([...CTRL].filter((key) => getKey(key) & 0x8000));
  const swallowed = new Set();
  const pending = [];
  let active = false;
  let paused = false;
  let started = false;
  let hook = null;

  function queue(vk, down) {
    const flags = (down ? 0 : 2) | (vk === 0xa3 ? 1 : 0); // Right Ctrl is an extended key.
    pending.push({ type: 1, event: { keyboard: { vk, scan: 0, flags, time: 0, extra: 0 } } });
  }

  function tap(key) {
    queue(key, true);
    queue(key, false);
  }

  function finish(cancel) {
    if (!active) return;
    active = false;
    if (cancel) tap(ESCAPE);
    queue(ALT, false);
    for (const key of heldCtrl) queue(key, true);
  }

  function flush() {
    if (started) {
      started = false;
      onStart();
    }
    if (!pending.length) return;
    const batch = pending.splice(0);
    if (sendInput(batch.length, batch, koffi.sizeof(input)) !== batch.length) {
      active = false;
      queue(SHIFT, false);
      queue(ALT, false);
      for (const key of heldCtrl) queue(key, true);
      const cleanup = pending.splice(0);
      sendInput(cleanup.length, cleanup, koffi.sizeof(input));
      log("Windows did not accept all app-switcher keys");
    }
  }

  const callback = koffi.register((code, message, data) => {
    if (code === 0) {
      const { vk, flags } = koffi.decode(data, event);
      if (!(flags & 0x10)) { // Physical events only; SendInput comes back through this hook.
        const down = !(flags & 0x80);
        if (CTRL.has(vk)) {
          if (down) heldCtrl.add(vk);
          else heldCtrl.delete(vk);
          if (active) {
            if (!heldCtrl.size) finish(false);
            return 1;
          }
        } else if (swallowed.has(vk)) {
          if (!down) swallowed.delete(vk);
          return 1;
        } else if (vk === VOLUME_UP || vk === VOLUME_DOWN) {
          if (down && !paused && heldCtrl.size && (active || !OTHER_MODIFIERS.some((key) => getKey(key) & 0x8000))) {
            swallowed.add(vk);
            if (!active) {
              active = true;
              started = true;
              // The shell must see Alt+Tab, without the physically held Ctrl.
              for (const key of heldCtrl) queue(key, false);
              queue(ALT, true);
            }
            if (vk === VOLUME_DOWN) queue(SHIFT, true);
            tap(TAB);
            if (vk === VOLUME_DOWN) queue(SHIFT, false);
            return 1;
          }
        } else if (active && vk === ESCAPE && down) {
          swallowed.add(vk);
          finish(true);
          return 1;
        }
      }
    }
    return nextHook(null, code, message, data);
  }, koffi.pointer(callbackType));

  hook = setHook(13, callback, moduleHandle(null), 0); // WH_KEYBOARD_LL
  if (!hook) {
    koffi.unregister(callback);
    throw new Error("Windows did not install the Ctrl+knob hook");
  }

  return {
    flush,
    setPaused(next) {
      paused = next;
      if (paused) finish(true);
    },
    close() {
      finish(true);
      flush();
      if (removeHook(hook)) koffi.unregister(callback);
    },
  };
}

module.exports = { installSwitcher };
