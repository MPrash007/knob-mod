const test = require("node:test");
const assert = require("node:assert/strict");
const { createController } = require("../src/main/controller");

test("rotation does not open the menu", () => {
  const controller = createController({ itemCount: 6, debounceMs: 100, idleMs: 1500 });
  assert.equal(controller.tick(1, 1000).handled, false);
  assert.equal(controller.getState().open, false);
  controller.press(1000);
  assert.equal(controller.tick(1, 1200).index, 1);
  assert.equal(controller.tick(-1, 1400).index, 0);
});

test("later turns wrap and debounce bursts", () => {
  const controller = createController({ itemCount: 4, debounceMs: 100 });
  controller.press(1000);
  controller.tick(1, 1100);
  const burst = controller.tick(1, 1150);
  assert.equal(burst.ignored, true);
  assert.equal(burst.index, 1);
  const next = controller.tick(1, 1300);
  assert.equal(next.index, 2);
  assert.equal(controller.tick(-1, 1500).index, 1);
});

test("press opens when closed and launches when open", () => {
  const controller = createController({ itemCount: 3 });
  const opened = controller.press(1000);
  assert.equal(opened.action, "open");
  assert.equal(controller.press(1200).action, "launch");
  assert.equal(controller.getState().open, false);
});

test("press can stay a mute key when closed", () => {
  const controller = createController({ itemCount: 3, pressWhenClosed: "mute" });
  assert.equal(controller.press(1000).handled, false);
  assert.equal(controller.tick(1, 1000).handled, false);
});

test("escape and idle close only an open menu", () => {
  const controller = createController({ itemCount: 3, idleMs: 1500 });
  assert.equal(controller.escape().handled, false);
  controller.press(1000);
  assert.equal(controller.idle(2000).closed, false);
  assert.equal(controller.idle(2600).closed, true);
  assert.equal(controller.escape().handled, false);
});

test("pause closes the menu and ignores the knob", () => {
  const controller = createController({ itemCount: 3 });
  controller.press(1000);
  controller.setPaused(true);
  assert.equal(controller.getState().open, false);
  assert.equal(controller.tick(1, 2000).handled, false);
  assert.equal(controller.press(2000).handled, false);
});
