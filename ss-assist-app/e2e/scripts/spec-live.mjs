// pnpm e2e:spec-live [<file> ...]: "Build from a specification" from start to end, with the real model and a fake SchemeServe. See
// spec-live-tier.mjs. The files run one after the other, with one build of the page. The default files are in defaultFiles there. The
// results of each file go to inputs/eval-runs/spec-live-<date>-<n> of the primary checkout. Run it at low load, after other test runs stop.
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { lookupToken } from "../../scripts/dev-env.mjs";
import { gitCommonDirOf, isIgnored, workTreeRootsOf } from "./corpus-dirs.mjs";
import { mainSpecLive } from "./spec-live-tier.mjs";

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

process.exitCode = await mainSpecLive({
  args: process.argv.slice(2),
  env: process.env,
  // pnpm gives the folder of the shell as INIT_CWD, because it runs the script in the package folder.
  cwd: process.env.INIT_CWD ?? process.cwd(),
  lookup: () => lookupToken(),
  gitCommonDir: () => gitCommonDirOf(packageDir),
  workTreeRoots: () => workTreeRootsOf(packageDir),
  isIgnored,
  now: () => new Date(),
  packageDir,
  run,
  log: (text) => console.log(text),
  error: (text) => console.error(text),
});
