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
    { name: "Site_Addr_Row#0", value: null },
    { name: "Cover", value: "Yes" },
    { name: "Fact about the cellar", value: null, answers: [{ name: "Home", value: "1 Mill Lane, ZZ1 1ZZ", state: "open" }, { name: "Cellar", value: "9", state: "open" }, { name: "CellarArea", value: "9", state: "not-in-play" }] },
    { name: "Years", value: "3" },
    { name: "Roof", value: "Slate" },
  ],
};

describe("normal", () => {
  it.each([["25132.00", "25132"], ["1,200,000", "1200000"], ["2026-12-01 00:00:00", "2026-12-01"], ["Owls Barn, Mill Lane", "owls barn mill lane"], ["No.", "no"]])("reads %s as %s", (given, wanted) => expect(normal(given)).toBe(wanted));
  it("keeps the first zero and each digit", () => {
    expect(normal("01782000000")).not.toBe(normal("1782000000"));
    expect(normal("12345678901234567")).not.toBe(normal("12345678901234568"));
    expect([normal("309.50"), normal("0.00")]).toEqual(["309.5", "0"]);
  });
  it("keeps a lost digit apart", () => expect(normal("340000")).not.toBe(normal("3400000")));
});

describe("resultOf", () => {
  it("says right for the body and for a proposal", () => {
    expect(resultOf(signature, "Start", "2026-12-01 00:00:00").result).toBe("right");
    expect(resultOf(signature, "Years", "3").result).toBe("right");
  });
  it("marks a proposal that waits for the person", () => {
    expect(resultOf(signature, "Years", "3").waits).toBe(true);
    expect(resultOf(signature, "Start", "2026-12-01").waits).toBeUndefined();
  });
  it("says asked for a part of a whole address that a pick offers", () => expect(resultOf(signature, "Home_Postcode", "ZZ1 1ZZ").result).toBe("asked"));
  it("says wrong for a part that the body has, while the whole address waits for another part", () => {
    const own: ScoreSignature = { body: [{ name: "Home_Postcode", value: "ZZ9 9ZZ", source: "fact" }], decisions: [{ name: "Home", value: null }] };
    expect(resultOf(own, "Home_Postcode", "ZZ1 1ZZ").result).toBe("wrong");
    expect(resultOf(own, "Home_AddressLine1", "1 Mill Lane").result).toBe("asked");
  });
  it("says asked when two picks give one question different values", () => {
    const pick = (value: string) => ({ name: `Fact ${value}`, value: null, answers: [{ name: "Rooms", value, state: "open" }] });
    expect(resultOf({ body: [], decisions: [pick("1"), pick("2")] }, "Rooms", "1").result).toBe("asked");
  });
  it("says asked for a part in a table row", () => expect(resultOf(signature, "Site_Addr_Postcode_Row#0", "ZZ1 1ZZ").result).toBe("asked"));
  it("does not take the decision of another question with the same first word", () => {
    expect(resultOf(signature, "Cover_Terrorism", "Yes").result).toBe("wrong");
    expect(resultOf(signature, "Roof_Type", "Slate").result).toBe("wrong");
  });
  it("reads the picks of a fact with more than one answer", () => {
    expect(resultOf(signature, "Cellar", "9")).toEqual({ result: "right", value: "9", waits: true });
    expect(resultOf(signature, "Cellar", "12").result).toBe("proposed");
    expect(resultOf(signature, "CellarArea", "1200").result).toBe("wrong");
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

it("wants a question to the person when the submission does not give the answer", () => {
  const ask = (name: string) => scoreOf({ [name]: { value: "", state: "ask" } }, signature);
  expect(ask("Address")).toMatchObject({ total: 1, asked: 1, wrong: [] });
  // A proposal that waits for the person is a question too.
  expect(ask("Years")).toMatchObject({ asked: 1, proposed: [], wrong: [] });
  expect(ask("Period").wrong).toMatchObject([{ name: "Period", value: "12 months", source: "default" }]);
  expect(ask("Alarm").wrong).toHaveLength(1);
});

it("refuses a key or a command that it cannot read", () => {
  expect(() => parseKey({})).toThrow("no answers");
  expect(() => parseKey({ answers: { A: { value: "x", state: "maybe" } } })).toThrow("agreed, ask, or open");
  expect(() => parseKey({ answers: { A: { value: "", state: "agreed" } } })).toThrow("not empty");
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
  const run = (n: number, complete = true, entry = "made-up") => {
    mkdirSync(join(root, "runs", `run-${n}`), { recursive: true });
    writeFileSync(join(root, "runs", `run-${n}`, "run.json"), JSON.stringify({ version: 1, entry, complete }));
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
  it("does not run with no agreed answer, a run of another entry, or a file that it cannot read", () => {
    const key = { Start: { value: "2026-12-01", state: "agreed" } };
    run(1);
    expect(score({}).exit).toBe(2);
    expect(score({ Start: { value: "", state: "open" } }).exit).toBe(2);
    writeFileSync(join(root, "runs", "run-1", "signature.json"), "{");
    expect(score(key)).toMatchObject({ exit: 2, text: expect.stringContaining("not valid JSON") });
    rmSync(join(root, "runs", "run-1", "run.json"));
    expect(score(key).exit).toBe(2);
    run(1, true, "other");
    expect(score(key)).toMatchObject({ exit: 2, text: expect.stringContaining("a run of other") });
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
