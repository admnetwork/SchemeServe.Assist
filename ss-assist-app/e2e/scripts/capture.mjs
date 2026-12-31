// pnpm e2e:capture <entry-id> --env <dev|labs|beta>: save the SchemeServe replies of one ingestion as the mocks of a real
// corpus entry (slice 5 Task 31). Only Nic runs it. See capture-tier.mjs, helpers/capture.ts, and helpers/captureFilter.ts.
import { fileURLToPath } from "node:url";
import { createServer } from "vite";
import { mainCapture } from "./capture-tier.mjs";
import { gitCommonDirOf, isIgnored, workTreeRootsOf } from "./corpus-dirs.mjs";

const packageDir = fileURLToPath(new URL("../..", import.meta.url));

// The debug output of Playwright holds URLs, headers, and bodies. Its inspector is not necessary here.
for (const name of ["DEBUG", "DEBUG_FILE", "PWDEBUG"]) delete process.env[name];

// The helpers are TypeScript, so Vite loads them, as in eval/run-submission.mjs. Playwright reads DEBUG when it loads, so
// it loads here.
async function capture({ environment, port }) {
  const { chromium } = await import("@playwright/test");
  const server = await createServer({
    root: packageDir,
    configFile: false,
    logLevel: "error",
    appType: "custom",
    server: { middlewareMode: true, hmr: false, watch: null },
    optimizeDeps: { noDiscovery: true, include: [] },
  });
  try {
    const { runCapture } = await server.ssrLoadModule("/e2e/helpers/capture.ts");
    const stopped = new Promise((resolve) => {
      for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"]) process.on(signal, () => resolve());
    });
    return await runCapture({ chromium, environment, port, stopped });
  } finally {
    await server.close();
  }
}

process.exitCode = await mainCapture({
  args: process.argv.slice(2),
  env: process.env,
  gitCommonDir: () => gitCommonDirOf(packageDir),
  workTreeRoots: () => workTreeRootsOf(packageDir),
  isIgnored,
  syntheticDir: fileURLToPath(new URL("../corpus", import.meta.url)),
  now: () => new Date(),
  capture,
  log: (text) => console.log(text),
  error: (text) => console.error(text),
});
