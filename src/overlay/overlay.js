const ICONS = {
  chat: '<path d="M5 16.5 3.5 20.5 8 18.5A8 8 0 1 0 5 16.5Z"/>',
  language: '<circle cx="12" cy="12" r="7"/><path d="M5 12h14M12 5c2 2.2 3 4.6 3 7s-1 4.8-3 7c-2-2.2-3-4.6-3-7s1-4.8 3-7Z"/>',
  code: '<path d="m8 8-4 4 4 4M16 8l4 4-4 4"/>',
  folder: '<path d="M4 8.5V17a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V10a2 2 0 0 0-2-2h-6l-1.5-2H6a2 2 0 0 0-2 2.5Z"/>',
  terminal: '<path d="m7 9 3 3-3 3M12 15h5"/>',
  camera: '<path d="M4 9h3l1.2-2h7.6L17 9h3v8a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V9Z"/><circle cx="12" cy="13" r="2.4"/>',
};

const root = document.getElementById("root");
const ring = document.getElementById("ring");
const plate = document.getElementById("plate");
let builtKey = "";

function glyph(name) {
  const kind = ICONS[name] ? name : "folder";
  const node = document.createElement("span");
  node.className = `glyph ${kind}`;
  node.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true">${ICONS[kind]}</svg>`;
  return node;
}

function render(state) {
  const visible = Boolean(state.visible && state.items?.length);
  root.hidden = false;
  root.classList.toggle("visible", visible);
  if (!visible) return;

  const key = state.items.map((item) => `${item.label}:${item.image ? "img" : item.icon}`).join("|");
  if (key !== builtKey) {
    builtKey = key;
    const size = root.clientWidth || 340;
    const radius = size * 0.365;
    ring.replaceChildren(
      ...state.items.map((item, index) => {
        const angle = ((-90 + index * (360 / state.items.length)) * Math.PI) / 180;
        const node = document.createElement("div");
        node.className = "item";
        node.style.left = `${Math.cos(angle) * radius}px`;
        node.style.top = `${Math.sin(angle) * radius}px`;
        node.title = item.label;
        if (item.image) {
          const img = document.createElement("img");
          img.alt = "";
          img.src = item.image;
          node.append(img);
        } else {
          node.append(glyph(item.icon));
        }
        const dot = document.createElement("b");
        dot.className = "dot";
        // dot sits just below its icon, like the reference
        dot.style.left = `${Math.cos(angle) * radius}px`;
        dot.style.top = `${Math.sin(angle) * radius + 32}px`;
        return [node, dot];
      }).flat(),
    );
  }

  [...ring.querySelectorAll(".item")].forEach((node, index) => node.classList.toggle("sel", index === state.index));
  [...ring.querySelectorAll(".dot")].forEach((node, index) => node.classList.toggle("sel", index === state.index));
  if (state.plate) {
    plate.src = state.plate;
    plate.hidden = false;
  } else {
    plate.hidden = true;
  }
}

window.knob.onState(render);