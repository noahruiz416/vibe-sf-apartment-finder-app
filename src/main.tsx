import "leaflet/dist/leaflet.css";
import { useState } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App";
import { Stopped } from "./components/ServerControls";
import "./styles.css";

function Root() {
  const [stopped, setStopped] = useState(false);
  return stopped ? <Stopped /> : <App onStopped={() => setStopped(true)} />;
}

createRoot(document.getElementById("root")!).render(<Root />);
