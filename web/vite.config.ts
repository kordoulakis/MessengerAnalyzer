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
  build: {
    rolldownOptions: {
      output: {
        // One lazy chunk for everything the charts need, loaded when a chat is opened.
        // React gets its own chunk so the app shell never has to import from "charts".
        codeSplitting: {
          groups: [
            { name: "react", test: /node_modules[\\/](react|react-dom|scheduler)[\\/]/, priority: 2 },
            { name: "charts", test: /node_modules[\\/](@nivo|d3-|@react-spring)/, priority: 1 },
          ],
        },
      },
    },
  },
});
