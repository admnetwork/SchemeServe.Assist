import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { mainCapture, parseCaptureArgs, type CaptureDeps } from "./capture-tier.mjs";

// The launcher of pnpm e2e:capture (slice 5 Task 31), with a fake browser step. Every value is made up.

const folders: string[] = [];

afterEach(() => {
  for (const folder of folders.splice(0)) rmSync(folder, { recursive: true, force: true });
});

const MOCK = { name: "schemes-id.json", file: { openapi: { method: "GET", route: "/schemes/910055" }, data: { schemeId: 910055 } } };

function setup(overrides: Partial<CaptureDeps> = {}) {
  const root = mkdtempSync(join(tmpdir(), "assist-capture-"));
  folders.push(root);
  mkdirSync(join(root, "inputs"));
  const syntheticDir = join(root, "corpus");
  mkdirSync(join(syntheticDir, "presentation"), { recursive: true });
  const asked: { environment: string; port: number }[] = [];
  const logs: string[] = [];
  const errors: string[] = [];
  const deps: CaptureDeps = {
    args: ["case-1", "--env", "labs"],
    env: {},
    gitCommonDir: () => join(root, ".git"),
    workTreeRoots: () => [root],
    isIgnored: (tree, path) => path.startsWith(join(tree, "inputs") + "/"),
    syntheticDir,
    now: () => new Date("2026-03-04T05:06:07.890Z"),
    capture: async (input) => {
      asked.push(input);
      return { mocks: [MOCK], notes: ["Needs a mock by hand: POST /quote/{requestId}:validate-all."] };
    },
    log: (text) => logs.push(text),
    error: (text) => errors.push(text),
    ...overrides,
  };
  return { deps, asked, logs, errors, root, mocksDir: join(root, "inputs", "e2e-corpus", "case-1", "mocks") };
}

describe("parseCaptureArgs", () => {
  it("reads the entry id and the environment", () => {
    for (const environment of ["dev", "labs", "beta"]) expect(parseCaptureArgs(["16-a", "--env", environment])).toEqual({ entryId: "16-a", environment });
  });

  it("refuses live by name, each other environment, and each other form", () => {
    expect(() => parseCaptureArgs(["case-1", "--env", "live"])).toThrow(/live.*Usage: pnpm e2e:capture <entry-id> --env <dev\|labs\|beta>/);
    for (const args of [[], ["case-1"], ["case-1", "--env"], ["case-1", "--env", "LABS"], ["case-1", "--env", "toString"], ["../x", "--env", "labs"], ["case-1", "--env", "labs", "--force"]]) {
      expect(() => parseCaptureArgs(args), args.join(" ")).toThrow(/Usage: pnpm e2e:capture/);
    }
  });
});

describe("mainCapture", () => {
  it("saves the mocks in inputs/ of the primary checkout, and says what the person must add", async () => {
    const { deps, asked, logs, errors, root, mocksDir } = setup();
    expect(await mainCapture(deps)).toBe(0);
    expect(errors).toEqual([]);
    expect(asked).toEqual([{ environment: "labs", port: 5174 }]);
    expect(readdirSync(join(root, "inputs", "e2e-corpus", "case-1"))).toEqual(["mocks"]);
    expect(JSON.parse(readFileSync(join(mocksDir, "schemes-id.json"), "utf8"))).toEqual(MOCK.file);
    const text = logs.join("\n");
    for (const part of ["submission.pdf", "entry.json", "schemeId", "schemeName", "2026-03-04T05:06:07Z", "Needs a mock by hand: POST /quote/{requestId}:validate-all."]) expect(text).toContain(part);
  });

  it("says before the capture how to copy the reply of the check, and after it which file to write", async () => {
    const { deps, logs } = setup();
    expect(await mainCapture(deps)).toBe(0);
    // The reply is gone when the window is closed, so the first text must name it.
    expect(logs[0]).toMatch(/Network tab.*validate-all/s);
    const end = logs.at(-1) ?? "";
    for (const part of ["mocks/quote-validate-all.json", "e2e/corpus/presentation/mocks/quote-validate-all.json", "real reply of this capture", "An Invalid reply changes which calls come next"]) expect(end).toContain(part);
  });

  it("names the steps after the live run in order, and the limit of the client search mock", async () => {
    const { deps, logs } = setup();
    expect(await mainCapture(deps)).toBe(0);
    const end = logs.at(-1) ?? "";
    const places = ["pnpm e2e:live case-1\n", "pnpm e2e:baseline case-1 --from <run-folder>", "pnpm e2e:live case-1 --update-recordings --from-runs <folder>", "pnpm e2e:transcript case-1"].map((step) => end.indexOf(`ASSIST_E2E_CORPUS=real ${step}`));
    expect(places.every((place) => place >= 0)).toBe(true);
    expect(places).toEqual([...places].sort((a, b) => a - b));
    expect(end).toMatch(/client search.*exact text/);
  });

  it("uses ASSIST_PORT, and refuses a bad port before a browser opens", async () => {
    const good = setup({ env: { ASSIST_PORT: "6001" } });
    expect(await mainCapture(good.deps)).toBe(0);
    expect(good.asked).toEqual([{ environment: "labs", port: 6001 }]);
    const bad = setup({ env: { ASSIST_PORT: "x" } });
    expect(await mainCapture(bad.deps)).toBe(1);
    expect(bad.asked).toEqual([]);
  });

  it("refuses an entry that has mocks already, before a browser opens, and changes no file", async () => {
    const { deps, asked, errors, mocksDir } = setup();
    mkdirSync(mocksDir, { recursive: true });
    writeFileSync(join(mocksDir, "old.json"), "old");
    expect(await mainCapture(deps)).toBe(1);
    expect(asked).toEqual([]);
    expect(errors.join("\n")).toMatch(/already has mocks/);
    expect(readFileSync(join(mocksDir, "old.json"), "utf8")).toBe("old");
  });

  it("does not overwrite mocks that appeared during the capture, and keeps the new ones beside them", async () => {
    const { deps, errors, root, mocksDir } = setup();
    const capture = async () => {
      mkdirSync(mocksDir, { recursive: true });
      writeFileSync(join(mocksDir, "old.json"), "old");
      return { mocks: [MOCK], notes: [] };
    };
    expect(await mainCapture({ ...deps, capture })).toBe(1);
    expect(readdirSync(mocksDir)).toEqual(["old.json"]);
    const kept = readdirSync(join(root, "inputs", "e2e-corpus", "case-1")).find((name) => name !== "mocks") ?? "";
    expect(readdirSync(join(root, "inputs", "e2e-corpus", "case-1", kept))).toEqual(["schemes-id.json"]);
    expect(errors.join("\n")).toContain(kept);
  });

  it("refuses live, a synthetic id, a missing inputs/, and a target that git does not ignore, before a browser opens", async () => {
    const cases = [
      { given: setup({ args: ["case-1", "--env", "live"] }), message: /live/ },
      { given: setup({ args: ["presentation", "--env", "labs"] }), message: /synthetic corpus/ },
      { given: setup({ isIgnored: () => false }), message: /git does not ignore/ },
      { given: setup({ gitCommonDir: () => "/nowhere/.git" }), message: /no \/nowhere\/inputs/ },
    ];
    for (const { given, message } of cases) {
      expect(await mainCapture(given.deps)).toBe(1);
      expect(given.errors.join("\n")).toMatch(message);
      expect(given.asked).toEqual([]);
      expect(existsSync(given.mocksDir)).toBe(false);
    }
  });

  it("writes nothing when no reply was saved, and gives the notes", async () => {
    const { deps, errors, logs, root } = setup({ capture: async () => ({ mocks: [], notes: ["Not saved: GET /schemes/{id} (HTTP 500)."] }) });
    expect(await mainCapture(deps)).toBe(1);
    expect(errors.join("\n")).toMatch(/no reply/);
    expect(logs.join("\n")).toContain("Not saved: GET /schemes/{id} (HTTP 500).");
    expect(existsSync(join(root, "inputs", "e2e-corpus"))).toBe(false);
  });
});
