// The vitest configuration of break.mjs. It changes one source file in memory when vitest loads it. The file on disk stays
// as it is, so a stop at any time leaves no broken code. BREAK_EDITS holds { file, edits: [[start, end, text]] }.
import { join } from "node:path";
import base from "../../ss-assist-app/vitest.config.ts";

const { file, edits } = JSON.parse(process.env.BREAK_EDITS);
const target = join(import.meta.dirname, "../../ss-assist-app", file);

export default {
  ...base,
  plugins: [
    ...(base.plugins ?? []),
    {
      name: "break-source",
      enforce: "pre",
      transform(code, id) {
        if (id !== target) return null;
        let out = code;
        for (const [start, end, text] of [...edits].sort((a, b) => b[0] - a[0])) out = out.slice(0, start) + text + out.slice(end);
        return { code: out, map: null };
      },
    },
  ],
  // The cache of vitest would give the code without the break.
  test: { ...base.test, fsModuleCache: false },
};
