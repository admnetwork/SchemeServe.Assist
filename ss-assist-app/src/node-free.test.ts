import { describe, expect, it } from "vitest";
import { nodeViolations } from "../test/import-check";

// The browser and the Worker have no Node runtime. The root type check also sees the Node types, because vite's own
// declaration file references them (Task 26 review, Nic chose this guard on 2026-12-02). So this test refuses Node in
// each source file of src/ that is not a test: an import of a Node built-in, and a use of the global process.

// Every file in src, read as text. Keys are relative to this folder.
const files = import.meta.glob<string>(["./**/*.{ts,tsx}", "!./**/*.test.{ts,tsx}"], { query: "?raw", import: "default", eager: true });

function isTest(file: string): boolean {
  return /\.test\.tsx?$/.test(file);
}

describe("Node checker", () => {
  it.each([
    'import { readFileSync } from "node:fs";',
    'import { join } from "path";',
    'import { spawn } from "child_process";',
    'import { readFile } from "fs/promises";',
    'export { createHash } from "crypto";',
    'const m = import("node:os");',
    'import"node:url";',
    "const mode = process.env.MODE;",
    'const mode = process["env"];',
    "const mode = globalThis.process;",
    "const mode = process?.env.MODE;",
    "const { env } = process;",
    'const node = typeof process !== "undefined";',
    'const p = globalThis["process"];',
    'const u = "https://example.invalid"; const g = process.env.X;',
    'const fs = require("fs");',
    'import fs = require("fs");',
    'const b = Buffer.from("x");',
    "const here = __dirname;",
    "const file = __filename;",
    "const g = global;",
  ])("finds Node in %s", (source) => {
    expect(nodeViolations("./a.ts", source).length).toBeGreaterThan(0);
  });

  it.each([
    'import { x } from "./path";',
    'import { x } from "../domain/url";',
    'import { it } from "vitest";',
    'import pdf from "pdfjs-dist";',
    "// The process of the review ends here.",
    "/* process.env is not read here. */",
    "const processed = items.length;",
    "const text = describeProcess(step);",
    'const text = "process.env and require(\"fs\") in a string";',
    "// require(\"fs\") and Buffer.from in a comment",
    "const value = obj.process;",
    "const record = { process: 1, global: 2, Buffer: 3 };",
    "type Step = { process: string };",
    'const name = record["process"];',
  ])("accepts %s", (source) => {
    expect(nodeViolations("./a.ts", source)).toEqual([]);
  });
});

describe("source files of src", () => {
  const sources = Object.entries(files).filter(([file]) => !isTest(file));

  it("finds the source files of each layer", () => {
    expect(sources.map(([file]) => file)).toEqual(
      expect.arrayContaining(["./domain/environments.ts", "./client/api.ts", "./worker/index.ts", "./ui/App.tsx"]),
    );
  });

  it("import no Node built-in and use no global process", () => {
    const bad = sources.flatMap(([file, source]) => nodeViolations(file, source));
    expect(bad).toEqual([]);
    // It parses each source file, so it needs more than 5 s when the computer is busy.
  }, 30_000);
});
