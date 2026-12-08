import "@fontsource-variable/ibm-plex-sans/wght.css";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "./ui/base.css";
import { App } from "./ui/App";
import { applyAppearance, loadAppearance } from "./ui/appearance";

applyAppearance(loadAppearance());

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
