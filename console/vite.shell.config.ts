import { fileURLToPath } from "node:url";
import { defineConfig, mergeConfig, type Plugin } from "vite";
import base from "./vite.config";

// The shell (docs/ops/PUBLIC-DEMO.md §11): the real console with demo/shim.ts loaded first, built
// for https://deets.solutions/deetshealth/demo/app/. `npm run shell:build`; `npm run shell:dev`
// serves it here on a free port, with no agent behind it.
export const SHELL_BASE = "/deetshealth/demo/app/";
const ENTRY = '<script type="module" src="/src/main.ts"></script>';

const shim: Plugin = {
  name: "deets-shell-shim",
  transformIndexHtml: {
    order: "pre",
    handler(html) {
      // Module scripts run in order, so the shim wraps fetch and WebSocket before the console
      // makes its first request. Fails the build if index.html's entry changes shape.
      if (!html.includes(ENTRY)) throw new Error("vite.shell.config: index.html's entry script moved");
      return html.replace(ENTRY, `<script type="module" src="/demo/shim.ts"></script>\n    ${ENTRY}`);
    },
  },
};

export default mergeConfig(
  base,
  defineConfig({
    base: SHELL_BASE,
    plugins: [shim],
    server: { proxy: undefined },
    build: {
      outDir: fileURLToPath(new URL("./dist-shell", import.meta.url)),
      emptyOutDir: true,
    },
  }),
);
