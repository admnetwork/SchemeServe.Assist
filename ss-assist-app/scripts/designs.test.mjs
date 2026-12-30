import { existsSync, readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { BOARDS } from "../test/designs";
import { boardFile, boardLook, handoffPath, parseArgs } from "./designs.mjs";

// The pictures of `pnpm designs` (slice 19 Task 1). src/ui/designs.test.tsx opens each state.

const HANDOFF = fileURLToPath(new URL("../../design/handoff/assist-main-screen/", import.meta.url));
const inAssistRepo = existsSync(HANDOFF);
const FILES = ["B02-components.dc.html", "E03-export-plan.dc.html", "E19a-dark-export-plan.dc.html", "Main.dc.html"];

describe("parseArgs", () => {
  const known = ["E03", "E19a", "Main"];

  it("lists the boards when there is no argument", () => {
    expect(parseArgs([], known)).toEqual({ kind: "list" });
  });

  it("takes each board one time, in the given order, in any case", () => {
    expect(parseArgs(["main", "e03", "E19A", "E03"], known)).toEqual({ kind: "boards", ids: ["Main", "E03", "E19a"] });
  });

  it("names each unknown board and the known boards", () => {
    expect(parseArgs(["E03", "X9", "Z1"], known)).toEqual({ kind: "error", text: "No state for X9, Z1. Boards with a state: E03, E19a, Main." });
  });
});

describe("The files of the handoff", () => {
  it("finds the artboard of a board", () => {
    expect(boardFile("E03", FILES)).toBe("E03-export-plan.dc.html");
    expect(boardFile("Main", FILES)).toBe("Main.dc.html");
    expect(boardFile("E1", FILES)).toBeUndefined();
  });

  it("gives the size of the canvas and the theme of the file name", () => {
    const canvas = { boards: { "E03-export-plan.dc.html": { w: 1440, h: 2019 }, "E19a-dark-export-plan.dc.html": { w: 1440, h: 2019 } } };
    expect(boardLook("E03-export-plan.dc.html", canvas)).toEqual({ width: 1440, height: 2019, theme: "light" });
    expect(boardLook("E19a-dark-export-plan.dc.html", canvas).theme).toBe("dark");
  });

  it("maps the runtime scripts to their folder, and gives no path outside the handoff", () => {
    expect(handoffPath("/support.js")).toBe("_runtime/support.js");
    expect(handoffPath("/ds/schemeserve/styles.css")).toBe("ds/schemeserve/styles.css");
    expect(handoffPath("/_blob/9d5d")).toBeUndefined();
    expect(handoffPath("/%2e%2e/%2e%2e/README.md")).toBeUndefined();
  });

  // The copy in the Workers repo has no design folder.
  it.skipIf(!inAssistRepo)("have one artboard with a size for each board with a state", () => {
    const files = readdirSync(HANDOFF);
    const canvas = JSON.parse(readFileSync(`${HANDOFF}canvas.json`, "utf8"));
    const ids = Object.keys(BOARDS);
    expect(ids).toEqual(expect.arrayContaining(["Main", "E01", "E03", "E06", "E10", "E12", "E13"]));
    expect(ids.filter((id) => boardFile(id, files) === undefined)).toEqual([]);
    expect(ids.filter((id) => !(boardLook(boardFile(id, files), canvas).width > 0))).toEqual([]);
  });
});

describe("The build", () => {
  // vite build starts at index.html and follows the imports. So no file of the app may name the test folder.
  it("has no file of the app that imports a state or the script", () => {
    const root = fileURLToPath(new URL("../", import.meta.url));
    const app = readdirSync(`${root}src`, { recursive: true }).filter((file) => /\.(ts|tsx|css)$/.test(file) && !/\.test\.tsx?$/.test(file));
    expect(app.length).toBeGreaterThan(100);
    const reaches = (text) => /["'(][^"'()\n]*\/(test|scripts)\//.test(text);
    expect(app.filter((file) => reaches(readFileSync(`${root}src/${file}`, "utf8")))).toEqual([]);
    expect(reaches(readFileSync(`${root}index.html`, "utf8"))).toBe(false);
  });
});
