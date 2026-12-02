import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { CORPUS_BUILDERS } from "./builders";

// The synthetic corpus of the e2e tests is generated from builders in code (slice 5 Task 26). This test checks that each
// committed file is equal to the output of its builder, and that an entry has no generated file that its builder does
// not give. transcript.txt is not generated here: the browser gives it (pnpm e2e:transcript). baseline.json comes from a
// live run that Nic approves (pnpm e2e:baseline), and recordings/ from that run (Task 30).
// `pnpm e2e:corpus` sets ASSIST_E2E_WRITE_CORPUS=1. Then this test writes the files and checks nothing.

const corpusDir = dirname(fileURLToPath(import.meta.url));
const write = process.env.ASSIST_E2E_WRITE_CORPUS === "1";

// Files of an entry that no builder gives.
const NOT_GENERATED = new Set(["transcript.txt", "baseline.json"]);
const NOT_GENERATED_DIRS = ["recordings"];

function listFiles(dir: string, prefix = ""): string[] {
  return readdirSync(join(dir, prefix), { withFileTypes: true }).flatMap((item) =>
    item.isDirectory() ? listFiles(dir, join(prefix, item.name)) : [join(prefix, item.name)],
  );
}

describe("the synthetic corpus", () => {
  for (const [entryId, build] of Object.entries(CORPUS_BUILDERS)) {
    const entryDir = join(corpusDir, entryId);

    it(`${write ? "writes" : "has"} the generated files of ${entryId}`, () => {
      const files = build();
      for (const [path, content] of Object.entries(files)) {
        const file = join(entryDir, path);
        if (write) {
          mkdirSync(dirname(file), { recursive: true });
          writeFileSync(file, content);
          continue;
        }
        expect(existsSync(file), `${entryId}/${path} is missing. Run pnpm e2e:corpus.`).toBe(true);
        const expected = typeof content === "string" ? Buffer.from(content, "utf8") : Buffer.from(content);
        expect(readFileSync(file).equals(expected), `${entryId}/${path} differs from its builder. Run pnpm e2e:corpus.`).toBe(true);
      }
      if (write) return;
      const extra = listFiles(entryDir).filter((path) => !(path in files) && !NOT_GENERATED.has(path) && !NOT_GENERATED_DIRS.some((dir) => path.startsWith(`${dir}/`)));
      expect(extra, `${entryId} has files that no builder gives`).toEqual([]);
    });
  }
});
