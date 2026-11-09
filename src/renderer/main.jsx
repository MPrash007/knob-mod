import { createRoot } from "react-dom/client";
import { useEffect, useState } from "react";
import { Dial } from "./Dial.jsx";
import "./overlay.css";

function App() {
  const [state, setState] = useState(null);

  useEffect(() => window.knob?.onState(setState), []);

  return <Dial state={state} />;
}

createRoot(document.getElementById("root")).render(<App />);
