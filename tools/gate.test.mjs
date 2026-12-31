import { execFileSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const gate = readFileSync(new URL("gate.sh", import.meta.url), "utf8");
const listOf = (name) => new RegExp(`${name}=\\(([^)]*)\\)`).exec(gate)[1].split(" ");
const listed = listOf("READ_BY_TESTS");

// The test files that read a file of docs/ or design/. When this list changes, check READ_BY_TESTS in gate.sh too.
const READERS = {
  "ss-assist-app/scripts/designs.test.mjs": ["design/handoff"],
  "ss-assist-app/src/domain/build/conventions.test.ts": ["docs/rewrite-brief.md", "docs/acturis-conventions.md"],
  "ss-assist-app/src/domain/build/schemeserve-rules.test.ts": ["docs/rewrite-brief.md", "docs/schemeserve-rules.md", "docs/schemeserve-rules"],
  "ss-assist-app/src/ui/build/spec-build-path.test.tsx": ["docs/rewrite-brief.md"],
};

describe("The files outside the package that the gate records", () => {
  it("has each file that a test reads, and each one is there", () => {
    expect([...new Set(Object.values(READERS).flat())].filter((file) => !listed.includes(file))).toEqual([]);
    expect(listed.filter((file) => !existsSync(`${ROOT}/${file}`))).toEqual([]);
  });

  it("knows each test file that goes out of the package to docs/ or design/", () => {
    const found = execFileSync("git", ["grep", "-lE", "[\"'`](\\.\\./)+(docs|design)/|\\$\\{ROOT\\}/(docs|design)/", "--", "ss-assist-app/*.test.ts", "ss-assist-app/*.test.tsx", "ss-assist-app/*.test.mjs", "tools/*.test.mjs"], { cwd: ROOT, encoding: "utf8" });
    expect(found.trim().split("\n").sort()).toEqual(Object.keys(READERS).sort());
  });

  it("has each script of tools/, because the tests there run in the full suite", () => {
    expect(listOf("TOOLS").sort()).toEqual(readdirSync(`${ROOT}/tools`).filter((name) => /\.(sh|mjs)$/.test(name)).map((name) => `tools/${name}`).sort());
  });
});
