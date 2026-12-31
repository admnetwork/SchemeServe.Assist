import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { checkIgnoredDir, corporaOf, corpusDirOf, inputsDirOf } from "./corpus-dirs.mjs";

// The corpora of the e2e tests (slice 5 Task 31): the committed synthetic corpus, and the real corpus in inputs/ of the
// primary checkout, which ASSIST_E2E_CORPUS turns on.

const folders: string[] = [];

afterEach(() => {
  for (const folder of folders.splice(0)) rmSync(folder, { recursive: true, force: true });
});

function corpus(...ids: string[]): string {
  const dir = mkdtempSync(join(tmpdir(), "assist-corpora-"));
  folders.push(dir);
  for (const id of ids) {
    mkdirSync(join(dir, id));
    writeFileSync(join(dir, id, "entry.json"), "{}");
  }
  return dir;
}

const never = (): string => {
  throw new Error("read inputs/");
};

describe("corporaOf", () => {
  it("gives the synthetic corpus only by default", () => {
    expect(corporaOf({})).toEqual(["synthetic"]);
    expect(corporaOf({ ASSIST_E2E_CORPUS: "" })).toEqual(["synthetic"]);
  });

  it("reads a comma list, with the synthetic corpus first", () => {
    expect(corporaOf({ ASSIST_E2E_CORPUS: "real, synthetic" })).toEqual(["synthetic", "real"]);
    expect(corporaOf({ ASSIST_E2E_CORPUS: "real" })).toEqual(["real"]);
  });

  it("refuses an unknown or an empty item", () => {
    for (const value of ["all", "synthetic,Real", "synthetic,", ","]) expect(() => corporaOf({ ASSIST_E2E_CORPUS: value }), value).toThrow(/ASSIST_E2E_CORPUS.*synthetic.*real/);
  });
});

describe("inputsDirOf", () => {
  it("gives inputs/ of the primary checkout from the common git folder", () => {
    expect(inputsDirOf("/repo/.git")).toBe("/repo/inputs");
    expect(() => inputsDirOf(".git")).toThrow(/absolute/);
  });
});

describe("corpusDirOf", () => {
  it("finds a synthetic entry, and does not touch the real corpus by default", () => {
    const synthetic = corpus("alpha");
    expect(corpusDirOf({ entryId: "alpha", env: {}, syntheticDir: synthetic, realDir: never })).toEqual({ corpus: "synthetic", dir: synthetic });
    expect(() => corpusDirOf({ entryId: "beta", env: {}, syntheticDir: synthetic, realDir: never })).toThrow(/No corpus entry beta.*ASSIST_E2E_CORPUS=real/s);
  });

  it("finds a real entry with the real corpus on, and refuses an id of both corpora", () => {
    const synthetic = corpus("alpha", "both");
    const real = corpus("beta", "both");
    const find = (entryId: string) => corpusDirOf({ entryId, env: { ASSIST_E2E_CORPUS: "synthetic,real" }, syntheticDir: synthetic, realDir: () => real });
    expect(find("beta")).toEqual({ corpus: "real", dir: real });
    expect(find("alpha")).toEqual({ corpus: "synthetic", dir: synthetic });
    expect(() => find("both")).toThrow(/both.*both corpora/);
    expect(() => find("gamma")).toThrow(/No corpus entry gamma/);
  });
});

describe("checkIgnoredDir", () => {
  it("refuses a folder in a work tree that git does not ignore, and names it", () => {
    const input = { workTreeRoots: ["/repo"], what: "The mocks folder", isIgnored: (_root: string, path: string) => path.startsWith("/repo/inputs/") };
    expect(() => checkIgnoredDir({ ...input, dir: "/repo/docs/mocks" })).toThrow(/The mocks folder \/repo\/docs\/mocks.*git does not ignore/);
    expect(() => checkIgnoredDir({ ...input, dir: "/repo/inputs/e2e-corpus/x/mocks" })).not.toThrow();
  });
});
