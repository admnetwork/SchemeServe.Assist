import { describe, expect, it } from "vitest";
import { violations } from "../../test/import-check";

// Every file in src/domain, read as text. Keys are relative to this folder.
const files = import.meta.glob<string>("./**/*.{ts,tsx}", { query: "?raw", import: "default", eager: true });

describe("import checker", () => {
  it.each([
    'import { x } from "../client/api";',
    'export * from "../ui/App";',
    'import { OFF_TEXT } from "../jobs/off";',
    'const m = import("../worker/index");',
    "const m = import(`../client/x`);",
    'import { a } from "../client.ts";',
    'export * from "../ui.tsx";',
    'import x from "/src/client/api";',
    'import x from "../client/api?raw";',
    'const g = import.meta.glob("../client/*");',
    'const g = import.meta.glob(["./a.ts", "../worker/*.ts"]);',
    'const g = import.meta.glob("../**/*.ts");',
    'const u = new URL("../worker/x", import.meta.url);',
    "const m = import(name);",
    'import"../client/x";',
    'import { a } from"../ui/x";',
    "const m = import(`../${dir}/x`);",
  ])("finds a forbidden import in %s", (source) => {
    expect(violations("./a.ts", source).length).toBeGreaterThan(0);
  });

  it.each([
    'import { x } from "./proposal";',
    'import type { A } from "./environments.ts";',
    'import { it } from "vitest";',
    'const f = import.meta.glob<string>("./**/*.ts", { eager: true });',
    'type P = import("./proposal").Proposal;',
    'const u = new URL("./data.json", import.meta.url);',
  ])("accepts %s", (source) => {
    expect(violations("./a.ts", source)).toEqual([]);
  });
});

describe("domain imports", () => {
  it("finds the domain source files", () => {
    expect(Object.keys(files)).toEqual(
      expect.arrayContaining(["./environments.ts", "./proposal.ts", "./validate-proposal.ts"]),
    );
  });

  it("imports nothing from client, worker, ui, or jobs", () => {
    const bad = Object.entries(files).flatMap(([file, source]) => violations(file, source));
    expect(bad).toEqual([]);
  });
});
