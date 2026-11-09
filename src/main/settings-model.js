const MAX_SLOTS = 12;
const GLYPHS = ["chat", "language", "code", "folder", "terminal", "camera"];

const SHORTCUTS = {
  open: "CommandOrControl+Alt+Space",
  next: "CommandOrControl+Alt+Right",
  prev: "CommandOrControl+Alt+Left",
  close: "Escape",
};

const KNOB = {
  openRight: "next",
  openLeft: "prev",
  openPress: "launch",
  openDouble: "close",
  closedTurn: "volume",
  closedPress: "open",
};

const APPEARANCE = {
  theme: "frosted",
  dialSize: 340,
  iconSize: 44,
  holeSize: 160,
  blur: 10,
  tint: 12,
  boost: 1.8,
  iconShape: "rounded",
  dots: true,
  liveGlass: false,
};

function clamp(value, min, max, fallback) {
  const number = Number(value);
  if (!Number.isFinite(number)) return fallback;
  return Math.min(max, Math.max(min, number));
}

function blankItem(label = "New app") {
  return {
    label,
    icon: "folder",
    iconMode: "glyph",
    iconImage: "",
    shortcut: "",
    launch: { kind: "exe", candidates: [] },
  };
}

function normalizeItem(item, index) {
  const source = item && typeof item === "object" ? item : {};
  const launch = source.launch && typeof source.launch === "object" ? { ...source.launch } : { kind: "exe", candidates: [] };
  if (launch.kind === "exe" && !Array.isArray(launch.candidates)) launch.candidates = [];
  if (launch.kind === "script") launch.command = String(launch.command || "").slice(0, 2000);
  if (launch.kind === "keys") launch.keys = String(launch.keys || "").slice(0, 80);
  const icon = GLYPHS.includes(source.icon) ? source.icon : "folder";
  const iconMode = ["app", "glyph", "upload"].includes(source.iconMode)
    ? source.iconMode
    : source.iconImage
      ? "upload"
      : "app";
  return {
    label: String(source.label || `Slot ${index + 1}`).slice(0, 40),
    icon,
    iconMode,
    iconImage: typeof source.iconImage === "string" ? source.iconImage.slice(0, 400000) : "",
    shortcut: typeof source.shortcut === "string" ? source.shortcut.slice(0, 80) : "",
    launch,
  };
}

function normalizeProfile(profile, index) {
  if (!profile || typeof profile !== "object") return null;
  const id = String(profile.id || `profile-${index + 1}`).slice(0, 40);
  const items = Array.isArray(profile.items) ? profile.items.slice(0, MAX_SLOTS).map(normalizeItem) : [];
  return { id, name: String(profile.name || "Profile").slice(0, 32), items };
}

function normalizeRule(rule) {
  if (!rule || typeof rule !== "object" || !rule.process || !rule.profileId) return null;
  return {
    process: String(rule.process).slice(0, 80),
    label: String(rule.label || rule.process).slice(0, 40),
    profileId: String(rule.profileId).slice(0, 40),
  };
}

function normalizeSettings(raw) {
  const base = raw && typeof raw === "object" ? raw : {};
  const appearance = { ...APPEARANCE, ...(base.appearance || {}) };
  appearance.theme = ["frosted", "smoke", "clear", "tinted"].includes(appearance.theme) ? appearance.theme : "frosted";
  appearance.dialSize = Math.round(clamp(appearance.dialSize, 200, 560, 340));
  appearance.iconSize = Math.round(clamp(appearance.iconSize, 18, 128, 44));
  appearance.holeSize = Math.round(clamp(appearance.holeSize, 48, Math.max(80, appearance.dialSize - 28), 160));
  appearance.blur = Math.round(clamp(appearance.blur, 0, 28, 10));
  appearance.tint = Math.round(clamp(appearance.tint, 0, 80, 12));
  appearance.boost = Math.round(clamp(appearance.boost, 1, 2.4, 1.8) * 10) / 10;
  appearance.iconShape = ["rounded", "circle", "square"].includes(appearance.iconShape) ? appearance.iconShape : "rounded";
  appearance.dots = appearance.dots !== false;
  appearance.liveGlass = false;

  let profiles = Array.isArray(base.profiles) ? base.profiles.map(normalizeProfile).filter(Boolean) : [];
  if (!profiles.length) {
    const items = Array.isArray(base.items) ? base.items.slice(0, MAX_SLOTS).map(normalizeItem) : [];
    profiles = [{ id: "work", name: "Work", items }];
  }
  let activeProfile = String(base.activeProfile || profiles[0].id);
  if (!profiles.some((profile) => profile.id === activeProfile)) activeProfile = profiles[0].id;
  const active = profiles.find((profile) => profile.id === activeProfile);

  const knob = { ...KNOB, ...(base.knob || {}) };
  for (const key of Object.keys(KNOB)) {
    if (typeof knob[key] !== "string") knob[key] = KNOB[key];
  }

  return {
    debounceMs: Math.round(clamp(base.debounceMs, 40, 400, 110)),
    idleMs: Math.round(clamp(base.idleMs, 400, 4000, 1500)),
    invert: Boolean(base.invert),
    pressWhenClosed: base.pressWhenClosed === "mute" || knob.closedPress === "mute" ? "mute" : "open",
    wrap: base.wrap !== false,
    openPosition: [
      "cursor",
      "center",
      "top-left",
      "top-center",
      "top-right",
      "middle-left",
      "middle-right",
      "bottom-left",
      "bottom-center",
      "bottom-right",
    ].includes(base.openPosition)
      ? base.openPosition
      : "cursor",
    launchTiming: base.launchTiming === "release" ? "release" : "press",
    animationMs: Math.round(clamp(base.animationMs, 40, 320, 160)),
    startWithWindows: Boolean(base.startWithWindows),
    showTray: base.showTray !== false,
    tickSound: Boolean(base.tickSound),
    pauseFullscreen: Boolean(base.pauseFullscreen),
    appearance,
    shortcuts: { ...SHORTCUTS, ...(base.shortcuts || {}) },
    knob,
    profiles,
    activeProfile,
    rules: Array.isArray(base.rules) ? base.rules.map(normalizeRule).filter(Boolean).slice(0, 12) : [],
    autoSwitch: Boolean(base.autoSwitch),
    items: active.items,
  };
}

function syncActive(settings) {
  const incoming = Array.isArray(settings?.items) ? settings.items.slice(0, MAX_SLOTS).map(normalizeItem) : null;
  const next = normalizeSettings(settings);
  if (incoming) next.items = incoming;
  next.profiles = next.profiles.map((profile) =>
    profile.id === next.activeProfile ? { ...profile, items: next.items } : profile,
  );
  return next;
}

module.exports = {
  MAX_SLOTS,
  GLYPHS,
  SHORTCUTS,
  KNOB,
  APPEARANCE,
  blankItem,
  normalizeSettings,
  syncActive,
};
