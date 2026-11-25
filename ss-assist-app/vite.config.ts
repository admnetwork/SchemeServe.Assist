import { defineConfig } from "vite";

// Node runs this file. The package has no @types/node, so declare the one global it reads.
declare const process: { env: Record<string, string | undefined> };

// Ports for local dev. ASSIST_PORT and ASSIST_WORKER_PORT override them, so Assist can run beside other tools.
const port = Number(process.env.ASSIST_PORT ?? 5174);
const workerPort = Number(process.env.ASSIST_WORKER_PORT ?? 8788);

export default defineConfig({
  base: "/apps/assist/",
  build: { outDir: "dist", emptyOutDir: true },
  server: {
    host: "127.0.0.1",
    port,
    strictPort: true,
    proxy: {
      // wrangler dev from scripts/dev.mjs. changeOrigin stays false, so the Worker sees the
      // loopback Host of the page over http:, and local dev mode applies (src/worker/access.ts).
      "/apps/assist/api": { target: `http://127.0.0.1:${workerPort}`, changeOrigin: false },
    },
  },
});
