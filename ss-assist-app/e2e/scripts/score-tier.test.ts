import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { mainScore, normal, parseKey, parseScoreArgs, resultOf, scoreOf, type ScoreSignature } from "./score-tier.mjs";

// The score of live runs against an answer key. Synthetic data only.
const signature: ScoreSignature = {
  body: [
    { name: "Period", value: "12 months", source: "default" },
    { name: "Sum", value: "340000", source: "fact" },
    { name: "Start", value: "2026-12-01", source: "fact" },
    { name: "Roof", value: "Tile", source: "default" },
  ],
  decisions: [
    { name: "Address, HouseName", value: null },
    { name: "Years", value: "3" },
    { name: "Roof", value: "Slate" },
  ],
};

describe("normal", () => {
  it.each([["25132.00", "25132"], ["1,200,000", "1200000"], ["2026-12-01 00:00:00", "2026-12-01"], ["Owls Barn, Mill Lane", "owls barn mill lane"], ["No.", "no"]])("reads %s as %s", (given, wanted) => expect(normal(given)).toBe(wanted));
  it("keeps a lost digit apart", () => expect(normal("340000")).not.toBe(normal("3400000")));
});

describe("resultOf", () => {
  it("says right for the body and for a proposal", () => {
    expect(resultOf(signature, "Start", "2026-12-01 00:00:00").result).toBe("right");
    expect(resultOf(signature, "Years", "3").result).toBe("right");
  });
  it("says asked for a part of a question that waits for the person", () => expect(resultOf(signature, "Address_Postcode", "ZZ1 1ZZ").result).toBe("asked"));
  it("says proposed when another value waits for the person", () => expect(resultOf(signature, "Roof", "Thatch")).toEqual({ result: "proposed", value: "Slate" }));
  it("says wrong for a default, a wrong fact, and a missing answer", () => {
    expect(resultOf(signature, "Period", "24 months")).toEqual({ result: "wrong", value: "12 months", source: "default" });
    expect(resultOf(signature, "Sum", "3400000").result).toBe("wrong");
    expect(resultOf(signature, "Alarm", "Yes")).toEqual({ result: "wrong", value: "", source: null });
  });
});

it("counts no question that a person must still decide", () => {
  const score = scoreOf({ Period: { value: "24 months", state: "open" }, Start: { value: "2026-12-01", state: "agreed" } }, signature);
  expect(score).toMatchObject({ total: 1, right: 1, wrong: [], open: [{ name: "Period" }] });
});

it("refuses a key or a command that it cannot read", () => {
  expect(() => parseKey({})).toThrow("no answers");
  expect(() => parseKey({ answers: { A: { value: "x", state: "maybe" } } })).toThrow("agreed or open");
  expect(() => parseScoreArgs(["entry"])).toThrow("Usage");
  expect(() => parseScoreArgs(["entry", "--runs", "x", "--from", "0"])).toThrow("Usage");
});

describe("mainScore", () => {
  let root = "";
  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), "score-"));
    mkdirSync(join(root, "corpus", "made-up"), { recursive: true });
    writeFileSync(join(root, "corpus", "made-up", "entry.json"), "{}");
  });
  afterEach(() => rmSync(root, { recursive: true, force: true }));
  const run = (n: number, complete = true) => {
    mkdirSync(join(root, "runs", `run-${n}`), { recursive: true });
    writeFileSync(join(root, "runs", `run-${n}`, "run.json"), JSON.stringify({ complete }));
    if (complete) writeFileSync(join(root, "runs", `run-${n}`, "signature.json"), JSON.stringify(signature));
  };
  const score = (answers: Record<string, unknown>, ...more: string[]) => {
    writeFileSync(join(root, "corpus", "made-up", "key.json"), JSON.stringify({ answers }));
    const lines: string[] = [];
    const exit = mainScore({ args: ["made-up", "--runs", "runs", ...more], env: {}, corpusDir: join(root, "corpus"), gitCommonDir: () => root, cwd: root, log: (text) => lines.push(text), error: (text) => lines.push(text) });
    return { exit, text: lines.join("\n") };
  };

  it("passes when no answer is wrong, and names each wrong answer", () => {
    run(1);
    expect(score({ Start: { value: "2026-12-01", state: "agreed" } })).toMatchObject({ exit: 0 });
    const failed = score({ Period: { value: "24 months", state: "agreed" } });
    expect(failed.exit).toBe(1);
    expect(failed.text).toContain('WRONG Period: "12 months" (default), the key says "24 months".');
  });
  it("does not pass with a run that is not complete, and leaves out the earlier runs", () => {
    run(1, false);
    run(2);
    const key = { Start: { value: "2026-12-01", state: "agreed" } };
    expect(score(key)).toMatchObject({ exit: 1, text: expect.stringContaining("not complete: run-1") });
    expect(score(key, "--from", "2").exit).toBe(0);
    expect(score(key, "--from", "3").exit).toBe(2);
  });
});
