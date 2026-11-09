const test = require("node:test");
const assert = require("node:assert/strict");
const { normalizeSettings, syncActive, MAX_SLOTS } = require("../src/main/settings-model");

test("an existing menu becomes the Work profile without dropping apps", () => {
  const settings = normalizeSettings({
    invert: true,
    idleMs: 2000,
    items: [
      { label: "Chrome", icon: "language", launch: { kind: "exe", candidates: ["C:\\Chrome\\chrome.exe"] } },
      { label: "Notes", icon: "nope", launch: { kind: "shell", target: "https://example.com" } },
    ],
  });
  assert.equal(settings.invert, true);
  assert.equal(settings.idleMs, 2000);
  assert.equal(settings.activeProfile, "work");
  assert.equal(settings.profiles.length, 1);
  assert.equal(settings.items.length, 2);
  assert.equal(settings.items[0].launch.candidates[0], "C:\\Chrome\\chrome.exe");
  assert.equal(settings.items[1].icon, "folder");
  assert.equal(settings.appearance.dialSize, 340);
  assert.equal(settings.appearance.liveGlass, false);
  assert.equal(MAX_SLOTS, 12);
});

test("saving the active dial writes those slots back into the profile", () => {
  const settings = syncActive({
    activeProfile: "work",
    profiles: [{ id: "work", name: "Work", items: [] }],
    items: [{ label: "Terminal", icon: "terminal", launch: { kind: "shell", target: "wt" } }],
  });
  assert.equal(settings.profiles[0].items[0].label, "Terminal");
  assert.equal(settings.items[0].label, "Terminal");
});
