import { describe, expect, it } from "vitest";
import { packageReachesTests, selectFiles } from "./test-changed.mjs";

const sources = new Map([
  ["src/a.ts", "export const a = 1;"],
  ["src/a.test.ts", 'import { a } from "./a";'],
  ["src/style.test.tsx", 'import css from "./parts.css?raw";'],
  ["test/bundle.ts", 'import set from "./fixtures/set.json?raw";'],
  ["src/guard.test.ts", 'const files = import.meta.glob("./**/*.ts");'],
  ["vitest.config.ts", "css: { include: [/parts.css/] }"],
  ["src/reader.test.ts", 'readFileSync("src/a.ts");'],
]);

describe("selectFiles", () => {
  it("gives a changed code file to vitest, and adds the tests that list the tree or read the file as text", () => {
    expect(selectFiles(["src/a.ts"], sources)).toEqual({ all: [], files: ["src/a.ts", "src/guard.test.ts", "src/reader.test.ts"] });
  });

  it("adds each file that names a changed fixture or CSS file", () => {
    expect(selectFiles(["test/fixtures/set.json", "src/parts.css"], sources).files).toEqual([
      "src/guard.test.ts",
      "src/style.test.tsx",
      "test/bundle.ts",
    ]);
  });

  it("does not give the vitest config to vitest, because vitest then runs each test", () => {
    expect(selectFiles(["src/parts.css"], sources).files).not.toContain("vitest.config.ts");
  });

  it("adds a test that reads a guide of the repo, also when it builds the name from the folder", () => {
    const readers = new Map([["src/rules.test.ts", "readFileSync(new URL(`rules-guide/${name}`, DOCS));"]]);
    expect(selectFiles(["docs/rules-guide/pages.md"], readers).files).toEqual(["src/rules.test.ts"]);
    expect(selectFiles(["docs/other.md"], readers).files).toEqual([]);
  });

  it("does not give vite.config.ts to vitest, because vitest then runs each test", () => {
    const withConfig = new Map([...sources, ["vite.config.ts", "export default {};"]]);
    expect(selectFiles(["vite.config.ts", "src/a.ts"], withConfig)).toEqual(selectFiles(["src/a.ts"], sources));
  });

  it("does not select a file that only names a guide in a comment", () => {
    const named = new Map([["src/a.ts", "// See README.md."], ["src/readme.test.ts", 'readFileSync("README.md");']]);
    expect(selectFiles(["README.md"], named).files).toEqual(["src/readme.test.ts"]);
  });

  it("leaves out a deleted code file, which vitest cannot load", () => {
    expect(selectFiles(["src/gone.ts"], sources).files).toEqual(["src/guard.test.ts"]);
  });

  it("selects the tests of a changed tool outside the package", () => {
    const tools = new Map([...sources, ["../tools/tool.test.mjs", 'join(dir, "tool.sh");'], ["../tools/other.mjs", "export {};"]]);
    expect(selectFiles(["../tools/tool.sh"], tools).files).toEqual(["../tools/tool.test.mjs", "src/guard.test.ts"]);
    expect(selectFiles(["../tools/other.mjs"], tools).files).toEqual(["../tools/other.mjs", "src/guard.test.ts"]);
  });

  it("names a changed file that can change each test", () => {
    expect(selectFiles(["vitest.config.ts", "src/a.ts"], sources).all).toEqual(["vitest.config.ts"]);
  });
});

describe("packageReachesTests", () => {
  const text = (value) => JSON.stringify({ scripts: { a: "x" }, devDependencies: { vitest: "5.1.0" }, ...value });

  it("ignores a change of the scripts only", () => {
    expect(packageReachesTests(text({}), text({ scripts: { a: "x", b: "y" } }))).toBe(false);
  });

  it("finds a change of a dependency", () => {
    expect(packageReachesTests(text({}), text({ devDependencies: { vitest: "5.1.1" } }))).toBe(true);
  });
});
