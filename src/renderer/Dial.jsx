import { Fragment, useEffect, useRef } from "react";
import { ICONS } from "./icons.js";

function Glyph({ name }) {
  const kind = ICONS[name] ? name : "folder";
  return (
    <span className={`glyph ${kind}`}>
      <svg viewBox="0 0 24 24" aria-hidden="true" dangerouslySetInnerHTML={{ __html: ICONS[kind] }} />
    </span>
  );
}

export function Dial({ state }) {
  const rootRef = useRef(null);
  const heard = useRef(0);
  const appearance = state?.appearance || {};
  const iconSize = appearance.iconSize || 44;
  const hole = appearance.holeSize || 160;
  const theme = appearance.theme || "frosted";
  const shape = appearance.iconShape || "rounded";
  const iconRadius = shape === "circle" ? "50%" : shape === "square" ? "4px" : "12px";
  const tintAlpha = (appearance.tint ?? 12) / 100;
  const anim = state?.animationMs || 160;
  const visible = Boolean(state?.visible && state.items?.length);
  const size = appearance.dialSize || rootRef.current?.clientWidth || 340;
  const orbit = size * 0.365;
  const items = state?.items || [];
  const showDots = appearance.dots !== false;

  useEffect(() => {
    if (!state?.tickSound || !state.tick || state.tick === heard.current) return undefined;
    heard.current = state.tick;
    const ctx = new AudioContext();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.frequency.value = 880;
    gain.gain.value = 0.035;
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.03);
    osc.onended = () => ctx.close();
    return undefined;
  }, [state?.tick, state?.tickSound]);

  return (
    <div
      ref={rootRef}
      className={visible ? `root visible theme-${theme}` : `root theme-${theme}`}
      hidden={state == null}
      style={{
        "--icon": `${iconSize}px`,
        "--hole": `${hole}px`,
        "--icon-radius": iconRadius,
        "--tint-alpha": String(tintAlpha),
        "--anim": `${anim}ms`,
        "--anim-scale": `${anim + 20}ms`,
      }}
    >
      <div className="glass">
        <div className="tint"></div>
      </div>
      <div className="ring">
        {items.map((item, index) => {
          const angle = ((-90 + index * (360 / items.length)) * Math.PI) / 180;
          const left = Math.cos(angle) * orbit;
          const top = Math.sin(angle) * orbit;
          const selected = index === state.index;
          return (
            <Fragment key={`${item.label}:${item.image ? "img" : item.icon}`}>
              <div className={selected ? "item sel" : "item"} style={{ left: `${left}px`, top: `${top}px` }} title={item.label}>
                {item.image ? <img alt="" src={item.image} /> : <Glyph name={item.icon} />}
              </div>
              {showDots && (
                <b className={selected ? "dot sel" : "dot"} style={{ left: `${left}px`, top: `${top + iconSize / 2 + 10}px` }}></b>
              )}
            </Fragment>
          );
        })}
      </div>
    </div>
  );
}
