import react from "@vitejs/plugin-react";
import { defineConfig, type Plugin } from "vite";

const CSP =
  "default-src 'self'; connect-src 'none'; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline'; worker-src 'self' blob:; script-src 'self'";

// Build-only so the dev server (HMR inline scripts) keeps working.
function cspMeta(): Plugin {
  return {
    name: "csp-meta",
    apply: "build",
    transformIndexHtml: () => [
      {
        tag: "meta",
        attrs: { "http-equiv": "Content-Security-Policy", content: CSP },
        injectTo: "head-prepend",
      },
    ],
  };
}

export default defineConfig({
  plugins: [react(), cspMeta()],
  // Plotly's `has-hover` dependency reads `global.matchMedia`; browsers have no `global`.
  define: { global: "globalThis" },
});
