import "@fontsource-variable/ibm-plex-sans/wght.css";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "./ui/base.css";
import { tokensCss } from "./ui/tokens";

const style = document.createElement("style");
style.textContent = tokensCss();
document.head.append(style);

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <h1 className="t-wordmark">Nostos</h1>
  </StrictMode>,
);
