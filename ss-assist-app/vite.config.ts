import { defineConfig } from "vite";
import { buildVersion } from "./scripts/build-version.mjs";
import { parsePort } from "./scripts/ports.mjs";
import { CHAT_META_NAME, CHAT_META_ON } from "./src/domain/chat/flag";

// Node runs this file. The package has no @types/node, so declare the one global it reads.
declare const process: { env: Record<string, string | undefined> };

// Ports for local dev. ASSIST_PORT and ASSIST_WORKER_PORT override them, so Assist can run beside other tools.
// A value that is not an integer from 1 to 65535 throws.
const port = parsePort(process.env.ASSIST_PORT, 5174, "ASSIST_PORT");
const workerPort = parsePort(process.env.ASSIST_WORKER_PORT, 8788, "ASSIST_WORKER_PORT");

export default defineConfig({
  base: "/apps/assist/",
  // The version for "Report a problem" (src/ui/build-version.ts).
  define: { __ASSIST_VERSION__: JSON.stringify(buildVersion()) },
  // Vite serves the page in local dev, so it writes the chat flag that the UI Worker of dev writes. A build has no flag.
  plugins: [
    {
      name: "assist-chat-flag",
      apply: "serve",
      transformIndexHtml: () => [{ tag: "meta", attrs: { name: CHAT_META_NAME, content: CHAT_META_ON }, injectTo: "head" }],
    },
  ],
  build: { outDir: "dist", emptyOutDir: true },
  server: {
    // Core maps an Origin that contains "localhost" to a dev site, and answers 404 for 127.0.0.1
    // (SchemeServe.BaseApi/Middleware/OriginHeaderAuthentication.cs:67-74, 105-109). So the page runs on localhost.
    host: "localhost",
    port,
    strictPort: true,
    proxy: {
      // wrangler dev from scripts/dev.mjs. changeOrigin stays false, so the Worker sees the
      // loopback Host of the page over http:, and local dev mode applies (src/worker/access.ts).
      "/apps/assist/api": { target: `http://127.0.0.1:${workerPort}`, changeOrigin: false },
    },
  },
});
