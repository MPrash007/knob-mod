function createController(options = {}) {
  let debounceMs = options.debounceMs ?? 110;
  let idleMs = options.idleMs ?? 1500;
  let wrap = options.wrap !== false;
  let openPress = options.openPress ?? "launch";
  let itemCount = options.itemCount ?? 0;
  let pressWhenClosed = options.pressWhenClosed ?? "open";
  let open = false;
  let index = 0;
  let paused = false;
  let lastAccepted = 0;
  let lastInput = 0;

  function clampIndex() {
    if (itemCount <= 0) {
      index = 0;
      open = false;
      return;
    }
    index = ((index % itemCount) + itemCount) % itemCount;
  }

  return {
    tick(dir, now) {
      if (paused || !dir || itemCount <= 0) return { handled: false };
      if (now - lastAccepted < debounceMs) {
        lastInput = now;
        return { handled: true, ignored: true, open, index };
      }
      if (!open) return { handled: false };
      lastAccepted = now;
      lastInput = now;
      const step = dir > 0 ? 1 : -1;
      if (wrap) index = (index + step + itemCount) % itemCount;
      else index = Math.min(itemCount - 1, Math.max(0, index + step));
      return { handled: true, ignored: false, open, index, action: "move" };
    },

    press(now) {
      if (paused || itemCount <= 0) return { handled: false };
      lastInput = now;
      if (!open) {
        if (pressWhenClosed === "mute") return { handled: false };
        open = true;
        index = 0;
        return { handled: true, open, index, action: "open" };
      }
      const launchIndex = index;
      if (openPress === "none") return { handled: true, ignored: true, open, index };
      open = false;
      if (openPress === "close") return { handled: true, open, index: launchIndex, action: "close" };
      return { handled: true, open, index: launchIndex, action: "launch" };
    },

    escape() {
      if (!open) return { handled: false };
      open = false;
      return { handled: true, open, action: "close" };
    },

    idle(now) {
      if (!open || now - lastInput < idleMs) return { closed: false, open };
      open = false;
      return { closed: true, open };
    },

    setPaused(next) {
      paused = Boolean(next);
      if (paused) open = false;
    },

    setItemCount(count) {
      itemCount = count;
      clampIndex();
    },

    setPressWhenClosed(mode) {
      pressWhenClosed = mode === "mute" ? "mute" : "open";
    },

    setIdleMs(ms) {
      idleMs = ms;
    },

    setDebounceMs(ms) {
      debounceMs = ms;
    },

    setWrap(next) {
      wrap = next !== false;
    },

    setOpenPress(mode) {
      openPress = mode === "close" || mode === "none" ? mode : "launch";
    },

    getState() {
      return { open, index, paused, itemCount };
    },
  };
}

module.exports = { createController };
