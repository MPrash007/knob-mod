const test = require("node:test");
const assert = require("node:assert/strict");
const { makeIcon } = require("../src/main/icon");

test("tray icon is a png", () => {
  const png = makeIcon(false);
  assert.equal(png.subarray(0, 8).toString("hex"), "89504e470d0a1a0a");
  assert.ok(png.length > 100);
});
