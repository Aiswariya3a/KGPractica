import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// Tauri expects a fixed dev port; the UI never talks to an HTTP backend (ARCHITECTURE §3.1).
export default defineConfig({
  plugins: [react()],
  clearScreen: false,
  server: {
    port: 1420,
    strictPort: true,
    host: "localhost",
    watch: { ignored: ["**/src-tauri/**"] },
  },
  envPrefix: ["VITE_"],
  build: {
    target: "es2022",
    sourcemap: false,
  },
  // Runtime workers are loaded as module workers from a blob: URL (src/runtime/runtimes.ts).
  worker: { format: "es" },
});
