// pnpm e2e:score <entry-id> --runs <folder> [--from <n>]: score live runs against key.json of the corpus entry. It makes no
// model call and changes no file. For a real entry, set ASSIST_E2E_CORPUS=real. See score-tier.mjs.
import { fileURLToPath } from "node:url";
import { gitCommonDirOf } from "./corpus-dirs.mjs";
import { mainScore } from "./score-tier.mjs";

process.exitCode = mainScore({
  args: process.argv.slice(2),
  env: process.env,
  corpusDir: fileURLToPath(new URL("../corpus", import.meta.url)),
  gitCommonDir: () => gitCommonDirOf(fileURLToPath(new URL("../..", import.meta.url))),
  cwd: process.env.INIT_CWD || process.cwd(),
  log: (text) => console.log(text),
  error: (text) => console.error(text),
});
