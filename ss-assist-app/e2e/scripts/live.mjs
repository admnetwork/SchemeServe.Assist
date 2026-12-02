// pnpm e2e:live <entry-id> [--runs <n>] [--update-recordings [--from-runs <folder>]]: the live tier on one corpus entry
// (slice 5 Tasks 29 and 30). See live-tier.mjs. It runs the real model N times, one run at a time. Run it at low load,
// after other test runs stop. With --from-runs it makes no model call and only copies recordings.
import { spawn, spawnSync } from "node:child_process";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { lookupToken } from "../../scripts/dev-env.mjs";
import { mainLive } from "./live-tier.mjs";

const packageDir = fileURLToPath(new URL("../..", import.meta.url));

function gitCommonDir() {
  const result = spawnSync("git", ["rev-parse", "--git-common-dir"], { cwd: packageDir, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] });
  if (result.status !== 0) throw new Error("git rev-parse --git-common-dir failed.");
  return resolve(packageDir, result.stdout.trim());
}

// The roots of the work trees that can hold a runs folder: the work tree of this package, and the primary checkout.
function workTreeRoots() {
  const result = spawnSync("git", ["rev-parse", "--show-toplevel"], { cwd: packageDir, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] });
  if (result.status !== 0) throw new Error("git rev-parse --show-toplevel failed.");
  return [result.stdout.trim(), dirname(gitCommonDir())];
}

// Exit 0 of git check-ignore means ignored. Any other exit, such as a path that git cannot check, counts as not ignored.
function isIgnored(workTree, path) {
  return spawnSync("git", ["-C", workTree, "check-ignore", "-q", "--", path], { stdio: "ignore" }).status === 0;
}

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
  gitCommonDir,
  workTreeRoots,
  isIgnored,
  now: () => new Date(),
  packageDir,
  corpusDir: fileURLToPath(new URL("../corpus", import.meta.url)),
  // pnpm runs the script in the package folder, and gives the folder of the shell as INIT_CWD.
  cwd: process.env.INIT_CWD || process.cwd(),
  run,
  log: (text) => console.log(text),
  error: (text) => console.error(text),
});
