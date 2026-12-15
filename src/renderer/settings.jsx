import { useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import { ICONS } from "./icons.js";
import "./settings.css";

const PAGES = [
  ["dial", "Dial"],
  ["apps", "Apps"],
  ["shortcuts", "Shortcuts"],
  ["appearance", "Appearance"],
  ["behavior", "Behavior"],
  ["knob", "Knob & keyboard"],
  ["about", "About"],
];

const GLYPHS = ["chat", "language", "code", "folder", "terminal", "camera"];
const GLYPH_STYLE = {
  chat: ["#25d366", "#fff"],
  language: ["#e8e8ea", "#333"],
  code: ["#0078d4", "#fff"],
  folder: ["#e8b84a", "#333"],
  terminal: ["#1c1c1e", "#fff"],
  camera: ["#5b8def", "#fff"],
};

const KNOWN = [
  { label: "VS Code", process: "Code.exe", icon: "code" },
  { label: "Photoshop", process: "Photoshop.exe", icon: "camera" },
  { label: "Steam", process: "steam.exe", icon: "folder" },
  { label: "Chrome", process: "chrome.exe", icon: "language" },
  { label: "Explorer", process: "explorer.exe", icon: "folder" },
  { label: "Terminal", process: "WindowsTerminal.exe", icon: "terminal" },
];

const RESET_SHORTCUTS = {
  open: "CommandOrControl+Alt+Space",
  next: "CommandOrControl+Alt+Right",
  prev: "CommandOrControl+Alt+Left",
  close: "Escape",
};

function accelKey(event) {
  const map = {
    ArrowRight: "Right",
    ArrowLeft: "Left",
    ArrowUp: "Up",
    ArrowDown: "Down",
    " ": "Space",
    Escape: "Escape",
    Enter: "Enter",
    Tab: "Tab",
  };
  if (map[event.key]) return map[event.key];
  if (event.key.length === 1) return event.key.toUpperCase();
  return "";
}

function caps(accel) {
  if (!accel) return [];
  return String(accel)
    .split("+")
    .map((part) => (part === "CommandOrControl" ? "Ctrl" : part));
}

function actionOf(item) {
  const launch = item?.launch || {};
  if (launch.kind === "keys") return "keys";
  if (launch.kind === "script") return "script";
  if (launch.kind === "shell" && /^https?:/i.test(launch.target || "")) return "link";
  if (launch.kind === "shell") return "link";
  return "app";
}

function actionLabel(item) {
  const kind = actionOf(item);
  if (kind === "link") return "Opens a link";
  if (kind === "keys") return "Sends a shortcut";
  if (kind === "script") return "Runs a script";
  return "Opens an app";
}

function targetText(item) {
  const launch = item.launch || {};
  if (launch.kind === "exe") return (launch.candidates || [])[0] || "";
  if (launch.kind === "keys") return launch.keys || "";
  if (launch.kind === "script") return launch.command || "";
  return launch.target || "";
}

function withItems(settings, items) {
  return {
    ...settings,
    items,
    profiles: settings.profiles.map((profile) =>
      profile.id === settings.activeProfile ? { ...profile, items } : profile,
    ),
  };
}

function blankItem() {
  return {
    label: "New app",
    icon: "folder",
    iconMode: "glyph",
    iconImage: "",
    shortcut: "",
    launch: { kind: "exe", candidates: [] },
  };
}

function conflicts(settings) {
  const owners = new Map();
  const add = (accel, owner) => {
    if (!accel || accel === "Escape") return;
    const key = accel.toLowerCase();
    const list = owners.get(key) || [];
    list.push(owner);
    owners.set(key, list);
  };
  add(settings.shortcuts.open, "open");
  add(settings.shortcuts.next, "next");
  add(settings.shortcuts.prev, "prev");
  add(settings.shortcuts.close, "close");
  settings.items.forEach((item, index) => add(item.shortcut, `item:${index}`));
  add("CommandOrControl+Alt+K", "studio");
  return owners;
}

function Glyph({ name, stroke, size = "54%" }) {
  const kind = ICONS[name] ? name : "folder";
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" style={{ width: size, height: size, stroke }}>
      <g dangerouslySetInnerHTML={{ __html: ICONS[kind] }} />
    </svg>
  );
}

function SlotFace({ item, image, size, radius, selected }) {
  const src = item.iconMode === "glyph" ? null : image || item.iconImage || null;
  const [bg, stroke] = GLYPH_STYLE[item.icon] || GLYPH_STYLE.folder;
  return (
    <span
      className="slot-icon"
      style={{
        width: size,
        height: size,
        borderRadius: radius,
        background: src ? "#1c1e24" : bg,
        boxShadow: selected ? "0 0 0 2px #fff, 0 6px 14px rgba(0,0,0,.3)" : "0 6px 14px rgba(0,0,0,.25)",
      }}
    >
      {src ? <img alt="" src={src} /> : <Glyph name={item.icon} stroke={stroke} />}
    </span>
  );
}

function RingPreview({ items, images, size, selected, hole, icon, theme, dots, radius, onSelect, wallpaper, blur, boost, tint }) {
  const count = Math.max(items.length, 1);
  const positions = items.map((_, index) => {
    const angle = ((-90 + index * (360 / count)) * Math.PI) / 180;
    const orbit = size * 0.365;
    return {
      x: size / 2 + Math.cos(angle) * orbit,
      y: size / 2 + Math.sin(angle) * orbit,
    };
  });
  const glass = (
    <div className="disc" style={{ width: size, height: size }}>
      <div
        className={`glass-preview ${theme}`}
        style={{
          width: size,
          height: size,
          backdropFilter: wallpaper ? `blur(${blur}px) saturate(${boost})` : undefined,
          WebkitBackdropFilter: wallpaper ? `blur(${blur}px) saturate(${boost})` : undefined,
          background: wallpaper ? `rgba(255,255,255,${Math.max(0.08, tint / 140)})` : undefined,
          WebkitMaskImage: `radial-gradient(circle at 50% 50%, transparent ${hole / 2}px, #000 ${hole / 2 + 1}px)`,
          maskImage: `radial-gradient(circle at 50% 50%, transparent ${hole / 2}px, #000 ${hole / 2 + 1}px)`,
        }}
      />
      <div className="hole-ring" style={{ width: hole, height: hole }} />
      {items.map((item, index) => (
        <button
          key={`${item.label}:${index}`}
          className={index === selected ? "slot sel" : "slot"}
          style={{ left: positions[index].x, top: positions[index].y }}
          title={item.label}
          onClick={() => onSelect?.(index)}
        >
          <SlotFace item={item} image={images?.[index]} size={icon} radius={radius} selected={index === selected} />
        </button>
      ))}
      {dots &&
        items.map((item, index) => (
          <b
            key={`dot:${index}`}
            className={index === selected ? "pdot sel" : "pdot"}
            style={{ left: positions[index].x, top: positions[index].y + icon / 2 + 8 }}
          />
        ))}
    </div>
  );
  if (!wallpaper) return glass;
  return (
    <div className="wall">
      <i className="sun" />
      <i className="blob" />
      {glass}
    </div>
  );
}

function Keys({ accel, listening }) {
  const parts = listening ? ["…"] : caps(accel);
  if (!parts.length) return <span className="muted">None</span>;
  return parts.map((part) => (
    <span className="kb" key={part}>
      {part}
    </span>
  ));
}

function Slider({ label, value, min, max, step = 1, onChange }) {
  const ref = useRef(null);
  const pct = ((value - min) / (max - min)) * 100;
  function pick(event) {
    const box = ref.current.getBoundingClientRect();
    const ratio = Math.min(1, Math.max(0, (event.clientX - box.left) / box.width));
    const next = min + ratio * (max - min);
    const stepped = Math.round(next / step) * step;
    onChange(Math.min(max, Math.max(min, stepped)));
  }
  return (
    <div
      ref={ref}
      className="tr"
      role="slider"
      aria-label={label}
      aria-valuenow={Math.round(pct)}
      aria-valuemin={0}
      aria-valuemax={100}
      onPointerDown={(event) => {
        event.currentTarget.setPointerCapture(event.pointerId);
        pick(event);
      }}
      onPointerMove={(event) => {
        if (event.currentTarget.hasPointerCapture(event.pointerId)) pick(event);
      }}
    >
      <div className="tf" style={{ width: `${pct}%` }} />
      <div className="th" style={{ left: `calc(${pct}% - 9px)` }} />
    </div>
  );
}

function Switch({ on, label, disabled, onChange }) {
  return (
    <button className={on ? "sw on" : "sw"} role="switch" aria-checked={on} aria-label={label} disabled={disabled} onClick={() => onChange(!on)}>
      <b />
    </button>
  );
}

function MenuButton({ value, options, onChange, width = 150 }) {
  const [open, setOpen] = useState(false);
  const label = options.find((option) => option.value === value)?.label || value;
  return (
    <div className="menu" style={{ minWidth: width }}>
      <button className="bt menu-btn" style={{ minWidth: width }} onClick={() => setOpen((next) => !next)}>
        <span>{label}</span>
        <span className="caret">▾</span>
      </button>
      {open && (
        <div className="menu-pop">
          {options.map((option) => (
            <button
              key={option.value}
              className={option.value === value ? "on" : ""}
              onClick={() => {
                onChange(option.value);
                setOpen(false);
              }}
            >
              {option.label}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

function PageHead({ title, sub, children }) {
  return (
    <div className="head">
      <div>
        <div className="h1">{title}</div>
        <div className="sub">{sub}</div>
      </div>
      {children}
    </div>
  );
}

function SettingRow({ title, sub, children }) {
  return (
    <>
      <div className="sr">
        <div>
          {title}
          <small>{sub || ""}</small>
        </div>
        {children}
      </div>
      <div className="rule" />
    </>
  );
}

function scaleDock(look, dialSize) {
  const prev = look.dialSize || 340;
  const next = Math.max(200, Math.min(560, Math.round(dialSize)));
  const ratio = next / prev;
  return {
    ...look,
    dialSize: next,
    iconSize: Math.max(18, Math.min(128, Math.round(look.iconSize * ratio))),
    holeSize: Math.max(48, Math.min(next - 28, Math.round(look.holeSize * ratio))),
    liveGlass: false,
  };
}

function iconRadius(shape, size) {
  if (shape === "circle") return "50%";
  if (shape === "square") return "4px";
  return `${Math.max(4, Math.round(size * 0.27))}px`;
}

function App() {
  const [settings, setSettings] = useState(null);
  const [images, setImages] = useState([]);
  const [status, setStatus] = useState({});
  const [page, setPage] = useState("dial");
  const [selected, setSelected] = useState(2);
  const [listen, setListen] = useState(null);
  const [saved, setSaved] = useState(false);
  const settingsRef = useRef(null);
  const ticket = useRef(0);
  settingsRef.current = settings;

  useEffect(() => {
    let stop = () => {};
    window.studio.get().then((snap) => {
      setSettings(snap.settings);
      setImages(snap.images || []);
      setStatus(snap.status || {});
      setSelected(Math.min(2, Math.max(0, (snap.settings.items.length || 1) - 1)));
    });
    stop = window.studio.onStatus((snap) => {
      if (snap.status) setStatus(snap.status);
      if (snap.images) setImages(snap.images);
      if (snap.settings && ticket.current === 0) setSettings(snap.settings);
    });
    return () => stop?.();
  }, []);

  useEffect(() => {
    if (!listen) return undefined;
    const onKey = (event) => {
      event.preventDefault();
      event.stopPropagation();
      if (event.key === "Escape") {
        setListen(null);
        return;
      }
      if (["Control", "Alt", "Shift", "Meta"].includes(event.key)) return;
      const key = accelKey(event);
      if (!key) return;
      const parts = [];
      if (event.ctrlKey || event.metaKey) parts.push("CommandOrControl");
      if (event.altKey) parts.push("Alt");
      if (event.shiftKey) parts.push("Shift");
      if (!parts.length) return;
      const accel = [...parts, key].join("+");
      const current = settingsRef.current;
      if (listen.kind === "item" || listen.kind === "keys") {
        const items = current.items.map((item, index) => {
          if (index !== listen.index) return item;
          if (listen.kind === "keys") return { ...item, launch: { kind: "keys", keys: accel } };
          return { ...item, shortcut: accel };
        });
        save(withItems(current, items));
      } else {
        save({ ...current, shortcuts: { ...current.shortcuts, [listen.kind]: accel } });
      }
      setListen(null);
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [listen]);

  async function save(next) {
    const id = ++ticket.current;
    setSettings(next);
    settingsRef.current = next;
    const savedSnap = await window.studio.save(next);
    if (id !== ticket.current || !savedSnap?.settings) return;
    setSettings(savedSnap.settings);
    settingsRef.current = savedSnap.settings;
    setImages(savedSnap.images || []);
    setStatus(savedSnap.status || {});
    ticket.current = 0;
  }

  if (!settings) {
    return (
      <div className="d">
        <header className="titlebar">
          <span className="brand">
            <i />
            Knob Mod
          </span>
        </header>
      </div>
    );
  }

  const profile = settings.profiles.find((item) => item.id === settings.activeProfile) || settings.profiles[0];
  const owners = conflicts(settings);
  const clash = (accel, owner) => (owners.get(String(accel || "").toLowerCase()) || []).length > 1 && owners.get(String(accel || "").toLowerCase()).includes(owner);

  function updateItem(patch) {
    const items = settings.items.map((item, index) => (index === selected ? { ...item, ...patch } : item));
    save(withItems(settings, items));
  }

  function addSlot() {
    if (settings.items.length >= 12) return;
    const items = [...settings.items, blankItem()];
    setSelected(items.length - 1);
    save(withItems(settings, items));
  }

  function removeSlot() {
    const items = settings.items.filter((_, index) => index !== selected);
    setSelected(Math.max(0, selected - 1));
    save(withItems(settings, items));
  }

  function moveSlot(index, dir) {
    const from = Number.isInteger(index) ? index : selected;
    const next = from + dir;
    if (next < 0 || next >= settings.items.length) return;
    const items = settings.items.slice();
    const [moved] = items.splice(from, 1);
    items.splice(next, 0, moved);
    setSelected(next);
    save(withItems(settings, items));
  }

  function activate(id) {
    const current = withItems(settings, settings.items);
    const next = current.profiles.find((item) => item.id === id);
    if (!next) return;
    setSelected(0);
    save({ ...current, activeProfile: id, items: next.items });
  }

  const item = settings.items[selected];
  const appearance = settings.appearance;

  return (
    <div className="d">
      <header className="titlebar">
        <span className="brand">
          <i />
          Knob Mod
        </span>
        <span className="win">
          <button aria-label="Minimize" onClick={() => window.studio.minimize()}>
            —
          </button>
          <button aria-label="Maximize" onClick={() => window.studio.maximize()}>
            ▢
          </button>
          <button aria-label="Close" onClick={() => window.studio.close()}>
            ✕
          </button>
        </span>
      </header>
      <div className="body">
        <aside className="side">
          {PAGES.map(([id, label]) => (
            <button key={id} className={page === id ? "nv on" : "nv"} onClick={() => setPage(id)}>
              <i />
              {label}
            </button>
          ))}
          <button className={page === "profiles" ? "profile-card on" : "profile-card"} onClick={() => setPage("profiles")}>
            <div className="muted">Profile</div>
            <div className="strong">{profile?.name || "Work"}</div>
            <div className="muted" style={{ marginTop: 2 }}>
              {settings.profiles.length} {settings.profiles.length === 1 ? "profile" : "profiles"}
            </div>
          </button>
        </aside>
        {page === "dial" ? (
          <DialPage
            settings={settings}
            images={images}
            selected={selected}
            setSelected={setSelected}
            onAdd={addSlot}
            onTest={() => window.studio.testDial()}
            onResize={(dialSize) => save({ ...settings, appearance: scaleDock(settings.appearance, dialSize) })}
          />
        ) : (
          <section className="page">
            {page === "apps" && (
              <AppsPage
                settings={settings}
                images={images}
                onEdit={(index) => {
                  setSelected(index);
                  setPage("dial");
                }}
                onAdd={addSlot}
                onMove={moveSlot}
              />
            )}
            {page === "shortcuts" && (
              <ShortcutsPage settings={settings} listen={listen} setListen={setListen} clash={clash} onReset={() => save({ ...settings, shortcuts: { ...RESET_SHORTCUTS } })} save={save} />
            )}
            {page === "appearance" && (
              <AppearancePage
                settings={settings}
                images={images}
                save={save}
                onPreview={() => window.studio.testDial()}
              />
            )}
            {page === "behavior" && <BehaviorPage settings={settings} save={save} mac={status.platform === "darwin"} />}
            {page === "knob" && <KnobPage settings={settings} status={status} save={save} onTest={() => window.studio.testDial()} />}
            {page === "about" && <AboutPage mac={status.platform === "darwin"} version={status.version} />}
            {page === "profiles" && (
              <ProfilesPage settings={settings} save={save} activate={activate} images={images} />
            )}
          </section>
        )}
        {page === "dial" && (
          <Editor
            item={item}
            image={images[selected]}
            index={selected}
            listen={listen}
            setListen={setListen}
            saved={saved}
            clash={item ? clash(item.shortcut, `item:${selected}`) : false}
            onPatch={updateItem}
            onRemove={removeSlot}
            onSave={async () => {
              await save(settings);
              setSaved(true);
              setTimeout(() => setSaved(false), 1200);
            }}
          />
        )}
      </div>
    </div>
  );
}

function DialPage({ settings, images, selected, setSelected, onAdd, onTest, onResize }) {
  const count = settings.items.length;
  const appearance = settings.appearance;
  const preview = Math.min(appearance.dialSize, 400);
  return (
    <section className="dial-stage">
      <PageHead title="Dial" sub="Press the knob to open. Smaller and Larger change the whole dock.">
        <button className="bt" onClick={onTest}>
          Test dial
        </button>
      </PageHead>
      <div className="stage">
        <RingPreview
          items={settings.items}
          images={images}
          size={preview}
          selected={selected}
          hole={appearance.holeSize}
          icon={appearance.iconSize}
          theme={appearance.theme}
          dots={appearance.dots}
          radius={iconRadius(appearance.iconShape, appearance.iconSize)}
          onSelect={setSelected}
        />
      </div>
      <div className="controls">
        <button className="bt" disabled={appearance.dialSize <= 200} onClick={() => onResize(appearance.dialSize - 20)}>
          Smaller
        </button>
        <span className="muted">Dock {appearance.dialSize} px</span>
        <button className="bt" disabled={appearance.dialSize >= 560} onClick={() => onResize(appearance.dialSize + 20)}>
          Larger
        </button>
      </div>
      <div className="controls">
        <button className="bt" aria-label="Turn left" onClick={() => count && setSelected((selected - 1 + count) % count)}>
          ↺
        </button>
        <span className="muted">
          {count} of 12 slots used
        </span>
        <button className="bt" aria-label="Turn right" onClick={() => count && setSelected((selected + 1) % count)}>
          ↻
        </button>
        <button className="bt bp" disabled={count >= 12} onClick={onAdd}>
          + Add slot
        </button>
      </div>
    </section>
  );
}

function Editor({ item, image, index, listen, setListen, saved, clash, onPatch, onRemove, onSave }) {
  if (!item) {
    return (
      <aside className="editor">
        <div className="h1">No slots</div>
        <div className="sub">Add a slot to choose an app, link, shortcut, or script.</div>
      </aside>
    );
  }
  const kind = actionOf(item);
  const [bg, stroke] = GLYPH_STYLE[item.icon] || GLYPH_STYLE.folder;
  return (
    <aside className="editor">
      <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
        <SlotFace item={item} image={image} size={44} radius={12} />
        <div>
          <div style={{ fontWeight: 600, fontSize: 15 }}>
            Slot {index + 1} · {item.label}
          </div>
          <div className="muted">{actionLabel(item)}</div>
        </div>
      </div>
      <label className="lb" htmlFor="slot-label">
        Label
      </label>
      <input id="slot-label" className="in" value={item.label} onChange={(event) => onPatch({ label: event.target.value })} />
      <span className="lb">Action</span>
      <div>
        {[
          ["app", "Open app"],
          ["link", "Open link"],
          ["keys", "Shortcut"],
          ["script", "Script"],
        ].map(([value, label]) => (
          <button key={value} className={kind === value || (value === "link" && kind === "link") ? "ch on" : "ch"} onClick={() => onPatch({ launch: launchFor(value, item) })}>
            {label}
          </button>
        ))}
      </div>
      {kind === "app" && (
        <>
          <label className="lb" htmlFor="slot-app">
            App
          </label>
          <div className="field-row">
            <input id="slot-app" className="in" value={targetText(item)} onChange={(event) => onPatch({ launch: { kind: "exe", candidates: [event.target.value] } })} />
            <button
              className="bt"
              onClick={async () => {
                const picked = await window.studio.pickExe();
                if (!picked?.launch) return;
                onPatch({
                  iconMode: "app",
                  iconImage: picked.icon || "",
                  label: item.label === "New app" ? picked.name : item.label,
                  launch: picked.launch,
                });
              }}
            >
              Browse
            </button>
          </div>
        </>
      )}
      {kind === "link" && (
        <>
          <label className="lb" htmlFor="slot-link">
            Link
          </label>
          <input id="slot-link" className="in" value={item.launch.target || ""} onChange={(event) => onPatch({ launch: { kind: "shell", target: event.target.value } })} />
        </>
      )}
      {kind === "keys" && (
        <>
          <span className="lb">Shortcut to send</span>
          <div style={{ display: "flex", alignItems: "center" }}>
            <Keys accel={item.launch.keys} listening={listen?.kind === "keys" && listen.index === index} />
            <button className="bt" style={{ height: 30, marginLeft: 10 }} onClick={() => setListen({ kind: "keys", index })}>
              {listen?.kind === "keys" && listen.index === index ? "Press keys" : "Change"}
            </button>
          </div>
        </>
      )}
      {kind === "script" && (
        <>
          <label className="lb" htmlFor="slot-script">
            Script
          </label>
          <textarea id="slot-script" className="in" value={item.launch.command || ""} onChange={(event) => onPatch({ launch: { kind: "script", command: event.target.value } })} />
        </>
      )}
      <span className="lb">Icon</span>
      <div>
        {[
          ["app", "From app"],
          ["glyph", "Glyph"],
          ["upload", "Upload"],
        ].map(([value, label]) => (
          <button key={value} className={item.iconMode === value ? "ch on" : "ch"} onClick={() => onPatch({ iconMode: value })}>
            {label}
          </button>
        ))}
      </div>
      {item.iconMode === "glyph" && (
        <div style={{ display: "flex", gap: 8, marginTop: 8 }}>
          {GLYPHS.map((name) => (
            <button key={name} className="slot" style={{ position: "relative", transform: "none" }} onClick={() => onPatch({ icon: name })}>
              <span className="slot-icon" style={{ width: 36, height: 36, borderRadius: 10, background: GLYPH_STYLE[name][0], boxShadow: item.icon === name ? "0 0 0 2px #fff" : "none" }}>
                <Glyph name={name} stroke={GLYPH_STYLE[name][1]} />
              </span>
            </button>
          ))}
        </div>
      )}
      {item.iconMode === "upload" && (
        <button
          className="bt"
          style={{ marginTop: 8 }}
          onClick={async () => {
            const iconImage = await window.studio.pickIcon();
            if (iconImage) onPatch({ iconMode: "upload", iconImage });
          }}
        >
          Upload icon
        </button>
      )}
      <span className="lb">Direct shortcut</span>
      <div style={{ display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
        <Keys accel={item.shortcut} listening={listen?.kind === "item" && listen.index === index} />
        <button className="bt" style={{ height: 30 }} onClick={() => setListen({ kind: "item", index })}>
          {listen?.kind === "item" && listen.index === index ? "Press keys" : "Change"}
        </button>
        {item.shortcut && (
          <button className="bt" style={{ height: 30 }} onClick={() => onPatch({ shortcut: "" })}>
            Clear
          </button>
        )}
        {clash && <span className="warn">Conflict</span>}
        <span className="muted" style={{ marginLeft: 6 }}>
          press to launch without the dial
        </span>
      </div>
      <div style={{ marginTop: 34, display: "flex", justifyContent: "space-between" }}>
        <button className="bt danger" onClick={onRemove}>
          Remove slot
        </button>
        <button className="bt bp" onClick={onSave}>
          {saved ? "Saved" : "Save"}
        </button>
      </div>
      <span style={{ display: "none" }}>{bg}{stroke}</span>
    </aside>
  );
}

function launchFor(kind, item) {
  const launch = item.launch || {};
  if (kind === "app") return launch.kind === "exe" ? launch : { kind: "exe", candidates: launch.target ? [launch.target] : [] };
  if (kind === "link") return { kind: "shell", target: /^https?:/i.test(launch.target || "") ? launch.target : "https://" };
  if (kind === "keys") return { kind: "keys", keys: launch.keys || "" };
  return { kind: "script", command: launch.command || "" };
}

function AppsPage({ settings, images, onEdit, onAdd, onMove }) {
  return (
    <>
      <PageHead title="Apps" sub="Every app, link, shortcut, and script on the dial.">
        <button className="bt bp" disabled={settings.items.length >= 12} onClick={onAdd}>
          + Add app
        </button>
      </PageHead>
      <div className="cd" style={{ paddingTop: 8, paddingBottom: 8 }}>
        {settings.items.map((item, index) => (
          <div key={`${item.label}:${index}`}>
            <div className="sr" style={{ padding: "6px 0" }}>
              <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
                <SlotFace item={item} image={images[index]} size={32} radius={9} />
                <div>
                  {item.label}
                  <small>{targetText(item) || actionLabel(item)}</small>
                </div>
              </div>
              <div style={{ display: "flex", alignItems: "center" }}>
                <Keys accel={item.shortcut} />
                <button className="bt" style={{ height: 30, marginLeft: 8 }} onClick={() => onMove(index, -1)}>
                  ↑
                </button>
                <button className="bt" style={{ height: 30, marginLeft: 6 }} onClick={() => onMove(index, 1)}>
                  ↓
                </button>
                <button className="bt" style={{ height: 30, marginLeft: 8 }} onClick={() => onEdit(index)}>
                  Edit
                </button>
              </div>
            </div>
            {index < settings.items.length - 1 && <div className="rule" />}
          </div>
        ))}
        {!settings.items.length && <div className="muted">No apps yet. Add one, then place it on the dial.</div>}
      </div>
    </>
  );
}

function ShortcutsPage({ settings, listen, setListen, clash, onReset }) {
  const rows = [
    ["open", "Open dial", "Alternative to pressing the knob"],
    ["next", "Next slot", "Same as turning right"],
    ["prev", "Previous slot", "Same as turning left"],
    ["close", "Close dial", ""],
  ];
  return (
    <>
      <PageHead title="Shortcuts" sub="Keyboard shortcuts that work with or without the knob.">
        <button className="bt" onClick={onReset}>
          Reset all
        </button>
      </PageHead>
      <div className="cd">
        <div style={{ fontWeight: 600, marginBottom: 4 }}>Dial controls</div>
        {rows.map(([key, title, sub], index) => (
          <div key={key}>
            <div className="sr" style={{ padding: "6px 0" }}>
              <div>
                {title}
                <small>{sub}</small>
              </div>
              <div style={{ display: "flex", alignItems: "center" }}>
                <Keys accel={settings.shortcuts[key]} listening={listen?.kind === key} />
                {clash(settings.shortcuts[key], key) && <span className="warn">Conflict</span>}
                <button className="bt" style={{ height: 30, marginLeft: 10 }} onClick={() => setListen({ kind: key })}>
                  {listen?.kind === key ? "Press keys" : "Change"}
                </button>
              </div>
            </div>
            {index < rows.length - 1 && <div className="rule" />}
          </div>
        ))}
      </div>
      <div className="cd" style={{ marginTop: 14 }}>
        <div style={{ fontWeight: 600, marginBottom: 4 }}>App shortcuts</div>
        {settings.items.filter((item) => item.shortcut).length === 0 && <div className="muted">Set a direct shortcut on a dial slot to launch it without opening the dial.</div>}
        {settings.items.map((item, index) =>
          item.shortcut ? (
            <div key={`${item.label}:${index}`}>
              <div className="sr" style={{ padding: "6px 0" }}>
                <div>
                  {item.label}
                  <small>Opens without the dial</small>
                </div>
                <div style={{ display: "flex", alignItems: "center" }}>
                  <Keys accel={item.shortcut} listening={listen?.kind === "item" && listen.index === index} />
                  {clash(item.shortcut, `item:${index}`) && <span className="warn">Conflict</span>}
                  <button className="bt" style={{ height: 30, marginLeft: 10 }} onClick={() => setListen({ kind: "item", index })}>
                    Change
                  </button>
                </div>
              </div>
              <div className="rule" />
            </div>
          ) : null,
        )}
      </div>
    </>
  );
}

function AppearancePage({ settings, images, save, onPreview }) {
  const look = settings.appearance;
  function setLook(patch) {
    save({ ...settings, appearance: { ...look, ...patch, liveGlass: false } });
  }
  const preview = Math.min(look.dialSize, 280);
  const scale = preview / look.dialSize;
  const themes = [
    ["frosted", "Frosted", "linear-gradient(#cfd6e6,#9aa6c2)"],
    ["smoke", "Smoke", "linear-gradient(#3a3d46,#1a1b20)"],
    ["clear", "Clear", "linear-gradient(#e6e9f2,#c9ceda)"],
    ["tinted", "Tinted", "linear-gradient(#7aa7ff,#3a5bd9)"],
  ];
  return (
    <>
      <PageHead title="Appearance" sub="Changes show instantly in the preview.">
        <button className="bt" onClick={onPreview}>
          Preview on screen
        </button>
      </PageHead>
      <div className="appear">
        <div className="appear-preview">
          <RingPreview
            items={settings.items}
            images={images}
            size={preview}
            selected={2}
            hole={look.holeSize * scale}
            icon={Math.max(22, look.iconSize * scale)}
            theme={look.theme}
            dots={look.dots}
            radius={iconRadius(look.iconShape, look.iconSize * scale)}
            wallpaper
            blur={look.blur}
            boost={look.boost}
            tint={look.tint}
          />
          <div className="swatches">
            {themes.map(([id, label, background]) => (
              <button key={id} className={look.theme === id ? "swatch on" : "swatch"} onClick={() => setLook({ theme: id })}>
                <b style={{ background }} />
                <span>{label}</span>
              </button>
            ))}
          </div>
        </div>
        <div style={{ flex: 1 }}>
          <div className="cd" style={{ paddingTop: 8, paddingBottom: 8 }}>
            <SettingRow title="Dial size">
              <Slider label="Dial size" value={look.dialSize} min={200} max={560} step={10} onChange={(dialSize) => save({ ...settings, appearance: scaleDock(look, dialSize) })} />
              <span className="v">{look.dialSize} px</span>
            </SettingRow>
            <SettingRow title="Icon size">
              <Slider label="Icon size" value={look.iconSize} min={28} max={60} onChange={(iconSize) => setLook({ iconSize })} />
              <span className="v">{look.iconSize} px</span>
            </SettingRow>
            <SettingRow title="Hole size">
              <Slider label="Hole size" value={look.holeSize} min={80} max={254} onChange={(holeSize) => setLook({ holeSize })} />
              <span className="v">{look.holeSize} px</span>
            </SettingRow>
            <SettingRow title="Blur">
              <Slider label="Blur" value={look.blur} min={0} max={28} onChange={(blur) => setLook({ blur })} />
              <span className="v">{look.blur} px</span>
            </SettingRow>
            <SettingRow title="Tint">
              <Slider label="Tint" value={look.tint} min={0} max={80} onChange={(tint) => setLook({ tint })} />
              <span className="v">{look.tint} %</span>
            </SettingRow>
            <SettingRow title="Color boost">
              <Slider label="Color boost" value={look.boost} min={1} max={2.4} step={0.1} onChange={(boost) => setLook({ boost })} />
              <span className="v">{look.boost.toFixed(1)}×</span>
            </SettingRow>
          </div>
          <div className="cd" style={{ marginTop: 12, paddingTop: 6, paddingBottom: 6 }}>
            <SettingRow title="Icon shape">
              <MenuButton
                value={look.iconShape}
                options={[
                  { value: "rounded", label: "Rounded square" },
                  { value: "circle", label: "Circle" },
                  { value: "square", label: "Square" },
                ]}
                onChange={(iconShape) => setLook({ iconShape })}
              />
            </SettingRow>
            <SettingRow title="Dots under icons">
              <Switch label="Dots under icons" on={look.dots} onChange={(dots) => setLook({ dots })} />
            </SettingRow>
            <div className="sr">
              <div>
                Live glass
                <small>Screen capture stays off</small>
              </div>
              <Switch label="Live glass" on={false} disabled onChange={() => {}} />
            </div>
          </div>
        </div>
      </div>
    </>
  );
}

function BehaviorPage({ settings, save, mac }) {
  const idleLabel = `${(settings.idleMs / 1000).toFixed(1)} s`;
  const speed = settings.animationMs < 100 ? "Fast" : settings.animationMs < 220 ? "Normal" : "Slow";
  return (
    <>
      <PageHead title="Behavior" sub="How the dial opens, moves and closes." />
      <div className="cd" style={{ paddingTop: 6, paddingBottom: 6 }}>
        <SettingRow title="Open position" sub="Where the dial appears">
          <MenuButton
            value={settings.openPosition}
            width={168}
            options={[
              { value: "cursor", label: "At cursor" },
              { value: "center", label: "Screen center" },
              { value: "top-left", label: "Top left" },
              { value: "top-center", label: "Top center" },
              { value: "top-right", label: "Top right" },
              { value: "middle-left", label: "Left center" },
              { value: "middle-right", label: "Right center" },
              { value: "bottom-left", label: "Bottom left" },
              { value: "bottom-center", label: "Bottom center" },
              { value: "bottom-right", label: "Bottom right" },
            ]}
            onChange={(openPosition) => save({ ...settings, openPosition })}
          />
        </SettingRow>
        <SettingRow title="Launch app" sub="The knob sends one press">
          <MenuButton
            value={settings.launchTiming}
            options={[
              { value: "press", label: "On knob press" },
              { value: "release", label: "On press release" },
            ]}
            onChange={(launchTiming) => save({ ...settings, launchTiming })}
          />
        </SettingRow>
        <SettingRow title="Close after idle" sub="Dial closes if you stop turning">
          <Slider label="Close after idle" value={settings.idleMs} min={400} max={4000} step={100} onChange={(idleMs) => save({ ...settings, idleMs })} />
          <span className="v">{idleLabel}</span>
        </SettingRow>
        <SettingRow title="Animation speed">
          <Slider label="Animation speed" value={settings.animationMs} min={40} max={320} step={10} onChange={(animationMs) => save({ ...settings, animationMs })} />
          <span className="v">{speed}</span>
        </SettingRow>
        <SettingRow title="Wrap around" sub="After the last slot, go to the first">
          <Switch label="Wrap around" on={settings.wrap} onChange={(wrap) => save({ ...settings, wrap })} />
        </SettingRow>
        <div className="sr">
          <div>
            Reverse direction
            <small>Swap clockwise and counter-clockwise</small>
          </div>
          <Switch label="Reverse direction" on={settings.invert} onChange={(invert) => save({ ...settings, invert })} />
        </div>
      </div>
      <div className="cd" style={{ marginTop: 14, paddingTop: 6, paddingBottom: 6 }}>
        <SettingRow title={mac ? "Start at login" : "Start with Windows"}>
          <Switch label={mac ? "Start at login" : "Start with Windows"} on={settings.startWithWindows} onChange={(startWithWindows) => save({ ...settings, startWithWindows })} />
        </SettingRow>
        <SettingRow title="Show tray icon">
          <Switch label="Show tray icon" on={settings.showTray} onChange={(showTray) => save({ ...settings, showTray })} />
        </SettingRow>
        <SettingRow title="Tick sound when moving">
          <Switch label="Tick sound when moving" on={settings.tickSound} onChange={(tickSound) => save({ ...settings, tickSound })} />
        </SettingRow>
        <div className="sr">
          <div>
            Pause in full-screen games
            <small>Knob goes back to normal volume</small>
          </div>
          <Switch label="Pause in full-screen games" on={settings.pauseFullscreen} onChange={(pauseFullscreen) => save({ ...settings, pauseFullscreen })} />
        </div>
      </div>
    </>
  );
}

function KnobPage({ settings, status, save, onTest }) {
  const knob = settings.knob;
  function setKnob(patch) {
    const next = { ...knob, ...patch };
    save({
      ...settings,
      knob: next,
      pressWhenClosed: next.closedPress === "mute" ? "mute" : "open",
    });
  }
  const right = status.lastTurn === "left" ? -35 : 35;
  return (
    <>
      <PageHead title="Knob & keyboard" sub="Your keyboard knob and what each action does.">
        <button className="bt bp" onClick={onTest}>
          Test knob
        </button>
      </PageHead>
      <div className="cd" style={{ display: "flex", alignItems: "center", gap: 18 }}>
        <div className="knob-face">
          <span className="needle" style={{ transform: `translateY(-14px) rotate(${right}deg)` }} />
        </div>
        <div style={{ flex: 1 }}>
          <div style={{ fontWeight: 600, fontSize: 15 }}>{status.platform === "darwin" ? "Volume knob" : "Kreo Hive 75 V2"}</div>
          <div className="muted" style={{ marginTop: 4 }}>
            Sending volume keys. Nothing is written to the keyboard.
          </div>
          <div style={{ marginTop: 8, display: "flex", gap: 8 }}>
            <span className={status.hook ? "ch on" : "ch"} style={{ margin: 0 }}>
              {status.hook ? "Hook active" : "Hook off"}
            </span>
            <span className="ch" style={{ margin: 0 }}>
              Last turn: {status.lastTurn || "—"}
            </span>
          </div>
        </div>
      </div>
      <div className="cd" style={{ marginTop: 14, paddingTop: 8, paddingBottom: 8 }}>
        <div style={{ fontWeight: 600, marginBottom: 2 }}>When the dial is open</div>
        <KnobRow label="Turn right" hint="Move to next slot" value={knob.openRight} options={moveOptions} onChange={(openRight) => setKnob({ openRight })} />
        <KnobRow label="Turn left" hint="Move to previous slot" value={knob.openLeft} options={moveOptions} onChange={(openLeft) => setKnob({ openLeft })} />
        <KnobRow label="Press" hint="Launch the highlighted app" value={knob.openPress} options={pressOpenOptions} onChange={(openPress) => setKnob({ openPress })} />
        <KnobRow label="Double press" hint="" value={knob.openDouble} options={doubleOptions} onChange={(openDouble) => setKnob({ openDouble })} last />
      </div>
      <div className="cd" style={{ marginTop: 14, paddingTop: 8, paddingBottom: 8 }}>
        <div style={{ fontWeight: 600, marginBottom: 2 }}>When the dial is closed</div>
        <KnobRow label="Turn" hint="Normal system volume" value={knob.closedTurn} options={closedTurnOptions} onChange={(closedTurn) => setKnob({ closedTurn })} />
        <KnobRow label="Press" hint="Opens the dial" value={knob.closedPress} options={closedPressOptions} onChange={(closedPress) => setKnob({ closedPress })} last />
      </div>
    </>
  );
}

const moveOptions = [
  { value: "next", label: "Next slot" },
  { value: "prev", label: "Previous slot" },
  { value: "none", label: "Do nothing" },
];
const pressOpenOptions = [
  { value: "launch", label: "Launch app" },
  { value: "close", label: "Close dial" },
  { value: "none", label: "Do nothing" },
];
const doubleOptions = [
  { value: "close", label: "Close dial" },
  { value: "none", label: "Do nothing" },
];
const closedTurnOptions = [
  { value: "volume", label: "Change volume" },
  { value: "open", label: "Open dial" },
  { value: "none", label: "Do nothing" },
];
const closedPressOptions = [
  { value: "open", label: "Open dial" },
  { value: "mute", label: "Do nothing" },
];

function KnobRow({ label, hint, value, options, onChange, last }) {
  return (
    <>
      <div className="sr" style={{ padding: "6px 0" }}>
        <div style={{ width: 150 }}>{label}</div>
        <div style={{ flex: 1, color: "#9aa0aa" }}>{hint}</div>
        <MenuButton value={value} options={options} width={160} onChange={onChange} />
      </div>
      {!last && <div className="rule" />}
    </>
  );
}

function AboutPage({ mac, version }) {
  return (
    <>
      <PageHead title="About" sub="The knob stays a volume dial until this app is running." />
      <div className="cd">
        <div style={{ fontWeight: 600, marginBottom: 8 }}>Knob Mod</div>
        {version && <div className="muted">Version {version}</div>}
        <p style={{ margin: "12px 0", lineHeight: 1.5 }}>
          While Knob Mod is open, pressing the knob shows the dial and turning it highlights an app. Closing or quitting the app gives the knob back. Nothing is written to the keyboard, so it still changes volume on another computer.
        </p>
        <p style={{ margin: "12px 0", lineHeight: 1.5 }}>
          {mac
            ? "The ring icon sits in the menu bar. Choose Configure there to open this window. If it is hidden, press Command Option K. The first launch asks for Accessibility permission."
            : "The ring icon sits in the hidden tray icons next to the clock. Choose Configure there to open this window. If the tray is hidden, press Ctrl Alt K."}
        </p>
        <div style={{ display: "flex", gap: 8 }}>
          <button className="bt" onClick={() => window.studio.openPath("menu")}>
            Menu file
          </button>
          <button className="bt" onClick={() => window.studio.openPath("log")}>
            Log
          </button>
        </div>
      </div>
    </>
  );
}

function ProfilesPage({ settings, save, activate, images }) {
  function addProfile(blank) {
    const id = `p${Date.now().toString(36)}`;
    const items = blank ? [] : settings.items.map((item) => ({ ...item, launch: { ...item.launch } }));
    const profiles = [...settings.profiles, { id, name: blank ? "Blank" : `Profile ${settings.profiles.length + 1}`, items }];
    save({ ...withItems(settings, settings.items), profiles, activeProfile: id, items });
  }
  function rename(id, name) {
    save({
      ...settings,
      profiles: settings.profiles.map((profile) => (profile.id === id ? { ...profile, name } : profile)),
    });
  }
  function remove(id) {
    if (settings.profiles.length < 2) return;
    const profiles = settings.profiles.filter((profile) => profile.id !== id);
    const activeProfile = settings.activeProfile === id ? profiles[0].id : settings.activeProfile;
    const items = profiles.find((profile) => profile.id === activeProfile).items;
    save({
      ...settings,
      profiles,
      activeProfile,
      items,
      rules: settings.rules.filter((rule) => rule.profileId !== id),
    });
  }
  return (
    <>
      <PageHead title="Profiles" sub="Different dials for different work. Switch by hand or automatically.">
        <button className="bt bp" onClick={() => addProfile(false)}>
          + New profile
        </button>
      </PageHead>
      <div className="cards">
        {settings.profiles.map((profile) => (
          <div key={profile.id} className={profile.id === settings.activeProfile ? "cd pcard on" : "cd pcard"} onClick={() => activate(profile.id)}>
            <div className="mini-wrap">
              <RingPreview
                items={profile.id === settings.activeProfile ? settings.items : profile.items}
                images={profile.id === settings.activeProfile ? images : []}
                size={120}
                selected={-1}
                hole={46}
                icon={16}
                theme={settings.appearance.theme}
                dots
                radius={4}
              />
            </div>
            <input
              className="name-in"
              value={profile.name}
              onClick={(event) => event.stopPropagation()}
              onChange={(event) => rename(profile.id, event.target.value)}
            />
            <div className="muted" style={{ marginTop: 2 }}>
              {(profile.id === settings.activeProfile ? settings.items : profile.items).length} slots
            </div>
            {profile.id === settings.activeProfile && (
              <span className="ch" style={{ marginTop: 10 }}>
                Active
              </span>
            )}
            {settings.profiles.length > 1 && (
              <button
                className="bt danger"
                style={{ height: 30, marginTop: 10 }}
                onClick={(event) => {
                  event.stopPropagation();
                  remove(profile.id);
                }}
              >
                Remove
              </button>
            )}
          </div>
        ))}
        <button className="cd pcard add" onClick={() => addProfile(true)}>
          <span className="plus">+</span>
          Blank profile
        </button>
      </div>
      <div className="cd" style={{ marginTop: 16, paddingTop: 8, paddingBottom: 8 }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
          <div style={{ fontWeight: 600 }}>Switch automatically</div>
          <Switch label="Switch automatically" on={settings.autoSwitch} onChange={(autoSwitch) => save({ ...settings, autoSwitch })} />
        </div>
        {settings.rules.map((rule, index) => {
          const known = KNOWN.find((app) => app.process === rule.process) || KNOWN[3];
          const [bg, stroke] = GLYPH_STYLE[known.icon] || GLYPH_STYLE.folder;
          return (
            <div key={`${rule.process}:${index}`}>
              <div className="sr" style={{ padding: "6px 0" }}>
                <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
                  <span className="row-icon" style={{ background: bg }}>
                    <Glyph name={known.icon} stroke={stroke} size={18} />
                  </span>
                  <span>
                    When <b style={{ fontWeight: 600 }}>{rule.label}</b> is in front
                  </span>
                </div>
                <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                  <span className="muted">use</span>
                  <MenuButton
                    value={rule.profileId}
                    width={130}
                    options={settings.profiles.map((profile) => ({ value: profile.id, label: profile.name }))}
                    onChange={(profileId) => {
                      const rules = settings.rules.map((entry, entryIndex) => (entryIndex === index ? { ...entry, profileId } : entry));
                      save({ ...settings, rules });
                    }}
                  />
                  <button
                    className="bt"
                    style={{ height: 30 }}
                    onClick={() => save({ ...settings, rules: settings.rules.filter((_, entryIndex) => entryIndex !== index) })}
                  >
                    ✕
                  </button>
                </div>
              </div>
              <div className="rule" />
            </div>
          );
        })}
        <div style={{ paddingTop: 10, display: "flex", gap: 8, flexWrap: "wrap" }}>
          {KNOWN.map((app) => (
            <button
              key={app.process}
              className="bt"
              onClick={() =>
                save({
                  ...settings,
                  rules: [...settings.rules, { process: app.process, label: app.label, profileId: settings.activeProfile }],
                })
              }
            >
              + {app.label}
            </button>
          ))}
        </div>
      </div>
    </>
  );
}

createRoot(document.getElementById("root")).render(<App />);
