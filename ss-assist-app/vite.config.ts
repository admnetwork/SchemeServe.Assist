import { defineConfig } from "vite";

export default defineConfig({
  base: "/apps/assist/",
  build: { outDir: "dist", emptyOutDir: true },
  server: {
    host: "127.0.0.1",
    port: 5173,
    strictPort: true,
    proxy: {
      // wrangler dev from scripts/dev.mjs. changeOrigin stays false, so the Worker sees the
      // loopback Host of the page over http:, and local dev mode applies (src/worker/access.ts).
      "/apps/assist/api": { target: "http://127.0.0.1:8787", changeOrigin: false },
    },
  },
});
