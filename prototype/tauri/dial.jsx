import { useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import { Dial } from "../../src/renderer/Dial.jsx";
import "../../src/renderer/overlay.css";

const { core, event } = window.__TAURI__;

function App() {
  const [state, setState] = useState(null);

  useEffect(() => {
    let disposed = false;
    const update = (next) => {
      if (!disposed) {
        setState((current) => !current || next.revision >= current.revision ? next : current);
      }
    };
    const unsubscribe = event.listen("dial-state", ({ payload }) => update(payload));
    unsubscribe.then(() => core.invoke("dial_ready")).then(update).catch(console.error);
    return () => {
      disposed = true;
      unsubscribe.then((unlisten) => unlisten()).catch(console.error);
    };
  }, []);

  const opening = state?.visible ? state.opening : null;
  useEffect(() => {
    if (opening == null) return;
    let nextFrame;
    const frame = requestAnimationFrame(() => {
      nextFrame = requestAnimationFrame(() => core.invoke("dial_painted", { opening }).catch(console.error));
    });
    return () => {
      cancelAnimationFrame(frame);
      if (nextFrame != null) cancelAnimationFrame(nextFrame);
    };
  }, [opening]);

  return <Dial state={state} />;
}

createRoot(document.getElementById("root")).render(<App />);
