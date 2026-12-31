// pnpm e2e:baseline <entry-id> --from <run-folder>: write baseline.json of a corpus entry from a complete live run
// (slice 5 Task 29). Nic approves each baseline. Only this command writes it. See live-tier.mjs.
import { fileURLToPath } from "node:url";
import { gitCommonDirOf } from "./corpus-dirs.mjs";
import { mainBaseline } from "./live-tier.mjs";

process.exitCode = mainBaseline({
  args: process.argv.slice(2),
  corpusDir: fileURLToPath(new URL("../corpus", import.meta.url)),
  env: process.env,
  gitCommonDir: () => gitCommonDirOf(fileURLToPath(new URL("../..", import.meta.url))),
  cwd: process.env.INIT_CWD || process.cwd(),
  log: (text) => console.log(text),
  error: (text) => console.error(text),
});
