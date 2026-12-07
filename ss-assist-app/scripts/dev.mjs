// Local dev: start wrangler dev and the Vite dev server together.
// wrangler dev runs the UI Worker and the API Worker in one process (see dev-env.mjs).
// Vite sends /apps/assist/api/* to the UI Worker on 127.0.0.1:8788 (see vite.config.ts). The UI Worker sends it to the
// API Worker through the service binding API.
// ASSIST_PORT (Vite, default 5174) and ASSIST_WORKER_PORT (wrangler, default 8788) override the ports.
// When one process stops, this script stops the other one and exits.
import { spawn } from "node:child_process";
import { mkdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { NO_TOKEN_TEXT, TOKEN_TEXT, devCommands, lookupToken } from "./dev-env.mjs";
import { parsePort } from "./ports.mjs";

const root = fileURLToPath(new URL("..", import.meta.url));
const bin = (name) => fileURLToPath(new URL(`../node_modules/.bin/${name}`, import.meta.url));

// Check both ports before any child starts. vite.config.ts reads them again with the same rule.
let workerPort;
try {
  parsePort(process.env.ASSIST_PORT, 5174, "ASSIST_PORT");
  workerPort = parsePort(process.env.ASSIST_WORKER_PORT, 8788, "ASSIST_WORKER_PORT");
} catch (error) {
  console.error(error.message);
  process.exit(1);
}

// The model needs the AI binding, and the AI binding needs a Cloudflare token.
// See dev-env.mjs for the keychain lookup and the env of each child.
const token = lookupToken();
if (token) {
  mkdirSync(fileURLToPath(new URL("../.wrangler/xdg", import.meta.url)), { recursive: true });
  console.log(TOKEN_TEXT);
} else {
  console.log(NO_TOKEN_TEXT);
}

const children = devCommands({ token, baseEnv: process.env, root, bin, workerPort }).map(({ command, args, env }) =>
  spawn(command, args, { cwd: root, env, stdio: "inherit", shell: process.platform === "win32" }),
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
