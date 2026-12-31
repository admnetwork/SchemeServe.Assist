import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const ROOT = fileURLToPath(new URL("../..", import.meta.url));
const inAssistRepo = existsSync(`${ROOT}/docs/rewrite-brief.md`);
const gate = readFileSync(new URL("gate.sh", import.meta.url), "utf8");
const listed = /READ_BY_TESTS=\(([^)]*)\)/.exec(gate)[1].split(" ");

// The test files that read a file of docs/ or design/. When this list changes, check READ_BY_TESTS in gate.sh too.
const READERS = {
  "scripts/designs.test.mjs": ["design/handoff"],
  "scripts/gate.test.mjs": ["docs/rewrite-brief.md"],
  "src/domain/build/conventions.test.ts": ["docs/rewrite-brief.md", "docs/acturis-conventions.md"],
  "src/domain/build/schemeserve-rules.test.ts": ["docs/rewrite-brief.md", "docs/schemeserve-rules.md", "docs/schemeserve-rules"],
  "src/ui/build/spec-build-path.test.tsx": ["docs/rewrite-brief.md"],
};

describe.skipIf(!inAssistRepo)("The files outside the package that the gate records", () => {
  it("has each file that a test reads, and each one is there", () => {
    expect([...new Set(Object.values(READERS).flat())].filter((file) => !listed.includes(file))).toEqual([]);
    expect(listed.filter((file) => !existsSync(`${ROOT}/${file}`))).toEqual([]);
  });

  it("knows each test file that goes out of the package to docs/ or design/", () => {
    const found = execFileSync("git", ["grep", "-lE", "[\"'`](\\.\\./)+(docs|design)/|\\$\\{ROOT\\}/(docs|design)/", "--", "*.test.ts", "*.test.tsx", "*.test.mjs"], { cwd: `${ROOT}/ss-assist-app`, encoding: "utf8" });
    expect([...new Set([...found.trim().split("\n"), "scripts/gate.test.mjs"])].sort()).toEqual(Object.keys(READERS).sort());
  });
});
