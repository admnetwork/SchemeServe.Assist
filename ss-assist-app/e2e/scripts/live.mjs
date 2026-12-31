// pnpm e2e:live <entry-id> [--runs <n>]: the live tier on one corpus entry (slice 5 Task 29). See live-tier.mjs.
// It runs the real model N times, one run at a time. Run it at low load, after other test runs stop.
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { lookupToken } from "../../scripts/dev-env.mjs";
import { gitCommonDir, isIgnored, workTreeRoots } from "./git-roots.mjs";
import { mainLive } from "./live-tier.mjs";

const packageDir = fileURLToPath(new URL("../..", import.meta.url));

// A child with the terminal as its output. The env goes to the child only, never to its command line.
function run(command, args, env) {
  return new Promise((done) => {
    const child = spawn(command, args, { cwd: packageDir, env, stdio: "inherit" });
    child.on("error", (error) => {
      console.error(error.message);
      done(1);
    });
    child.on("exit", (code, signal) => done(code ?? (signal ? 1 : 0)));
  });
}

process.exitCode = await mainLive({
  args: process.argv.slice(2),
  env: process.env,
  lookup: () => lookupToken(),
  gitCommonDir: () => gitCommonDir(packageDir),
  workTreeRoots: () => workTreeRoots(packageDir),
  isIgnored,
  now: () => new Date(),
  packageDir,
  corpusDir: fileURLToPath(new URL("../corpus", import.meta.url)),
  run,
  log: (text) => console.log(text),
  error: (text) => console.error(text),
});
