// Local dev: start wrangler dev and the Vite dev server together.
// Vite sends /apps/assist/api/* to wrangler dev on 127.0.0.1:8787 (see vite.config.ts).
// When one process stops, this script stops the other one and exits.
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url));
const bin = (name) => fileURLToPath(new URL(`../node_modules/.bin/${name}`, import.meta.url));

// --local turns off remote bindings, so wrangler dev needs no Cloudflare login.
// The cost: env.AI is not available in local dev.
// --infer-origin-from-routes=false keeps the real loopback origin in request.url.
// Without it, the Worker may see the route host and skip local dev mode.
const commands = [
  [
    bin("wrangler"),
    ["dev", "--env", "dev", "--local", "--infer-origin-from-routes=false", "--ip", "127.0.0.1", "--port", "8787"],
  ],
  [bin("vite"), []],
];

const children = commands.map(([command, args]) =>
  spawn(command, args, { cwd: root, stdio: "inherit", shell: process.platform === "win32" }),
);

let stopping = false;

function running(child) {
  return child.exitCode === null && child.signalCode === null;
}

function stopAll(code) {
  if (stopping) return;
  stopping = true;
  for (const child of children) {
    if (running(child)) child.kill("SIGTERM");
  }
  process.exitCode = code;
}

// A second signal means that the person wants to stop now. Kill any child that still runs.
function killAll() {
  for (const child of children) {
    if (running(child)) child.kill("SIGKILL");
  }
}

for (const child of children) {
  child.on("exit", (code) => stopAll(code ?? 1));
  child.on("error", (error) => {
    console.error(error.message);
    stopAll(1);
  });
}

for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"]) {
  process.on(signal, () => (stopping ? killAll() : stopAll(0)));
}
