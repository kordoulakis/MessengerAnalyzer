import "@fontsource-variable/ibm-plex-sans/wght.css";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "./ui/base.css";
import { App } from "./ui/App";
import { DEFAULT_THEME_ID, themeById } from "./themes";
import { themeCss } from "./themes/css";

const style = document.createElement("style");
style.textContent = themeCss(themeById(DEFAULT_THEME_ID));
document.head.append(style);

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
