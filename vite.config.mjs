import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { fileURLToPath } from "node:url";

const shim = (name) => fileURLToPath(new URL(`./shim/${name}.ts`, import.meta.url));
export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: [
      { find: "@tauri-apps/api/core", replacement: shim("core") },
      { find: "@tauri-apps/plugin-fs", replacement: shim("fs") },
      { find: /^@tauri-apps\/(api\/(path|window|app|event|webview|webviewWindow)|plugin-dialog|plugin-opener)$/, replacement: shim("misc") },
      { find: "tauri-plugin-libmpv-api", replacement: shim("mpv") },
    ],
  },
});
