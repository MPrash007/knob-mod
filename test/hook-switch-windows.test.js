const test = require("node:test");
const assert = require("node:assert/strict");
const koffi = require("koffi");
const { installSwitcher } = require("../src/main/hook-switch-windows");

test("Windows Ctrl+knob holds Alt across both directions and releases it when Ctrl comes up", () => {
  const CTRL = 0xa2;
  const ALT = 0xa4;
  const SHIFT = 0xa0;
  const TAB = 0x09;
  const UP = 0xaf;
  const DOWN = 0xae;
  let callback;
  let starts = 0;
  const forwarded = [];
  const functions = {
    SetWindowsHookExW(_type, registered) {
      callback = registered;
      return 1;
    },
    CallNextHookEx: () => 0,
    UnhookWindowsHookEx: () => 1,
    GetAsyncKeyState: () => 0,
    GetModuleHandleW: () => 1,
    SendInput(count, events) {
      forwarded.push(events.map(({ event }) => [event.keyboard.vk, event.keyboard.flags]));
      return count;
    },
  };
  const api = {
    func(signature, name) {
      return functions[name || signature.match(/(\w+)\(/)[1]];
    },
  };
  const switcher = installSwitcher(api, api, () => { starts += 1; }, assert.fail);
  function physical(vk, released = false) {
    const data = Buffer.alloc(24);
    data.writeUInt32LE(vk, 0);
    data.writeUInt32LE(released ? 0x80 : 0, 8);
    return koffi.call(callback, koffi.type("KnobSwitchCallback"), 0, 0, data);
  }

  try {
    assert.equal(physical(UP), 0);
    assert.equal(physical(CTRL), 0);
    assert.equal(physical(UP), 1);
    assert.equal(physical(UP, true), 1);
    switcher.flush();
    assert.deepEqual(forwarded, [[[CTRL, 2], [ALT, 0], [TAB, 0], [TAB, 2]]]);

    assert.equal(physical(DOWN), 1);
    assert.equal(physical(DOWN, true), 1);
    switcher.flush();
    assert.deepEqual(forwarded[1], [[SHIFT, 0], [TAB, 0], [TAB, 2], [SHIFT, 2]]);

    assert.equal(physical(CTRL, true), 1);
    switcher.flush();
    assert.deepEqual(forwarded[2], [[ALT, 2]]);
    assert.equal(starts, 1);
  } finally {
    switcher.close();
  }
});
