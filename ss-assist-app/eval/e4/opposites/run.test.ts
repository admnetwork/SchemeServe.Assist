import { describe, expect, it } from "vitest";
import type { OppositeInput, OppositeReply } from "../../../src/domain/build/rules/opposite-reply";
import { choicesReply, platformError, withUsage } from "../../../test/fake-ai";
import { e4OppositesPromptHash } from "../../prompt";
import worker from "../../worker";
import { KENNEL_RULES, kennels, OPPOSITES_FILE, OPPOSITES_PAIRS_FILE, OPPOSITES_SUMMARY_FILE, pairsForReader, PLANTED, readOppositesArgs, runOppositesEval, type OppositesIo, type OppositesLine, type OppositesReport } from "./run";

// The run of the call that compares the rules with the whole specification, with the eval Worker and a fake model. No test calls a real model.

const OUT = "/runs/opposites";
const HORSES = "Overnight stabling of horses is a usual part of this trade and needs no contact with us.";
const SIXTY = "The underwriter must see each business that has over 60 animals on one night.";
type Answer = (input: OppositeInput, call: number, effort: unknown) => OppositeReply | Error;
const good: Answer = ({ rules }) => ({
  rules: rules.map(({ id, quotes: [quote] }) => ({ id, against: quote!.includes("horses overnight") ? [{ kind: "opposite", quote: HORSES }] : quote!.includes("40 animals") ? [{ kind: "other-amount", quote: SIXTY }] : [] })),
});
const nothing: Answer = ({ rules }) => ({ rules: rules.map(({ id }) => ({ id, against: [] })) });

function harness(answer: Answer = good) {
  const files = new Map<string, string>();
  const calls: unknown[] = [];
  const printed: string[] = [];
  const run = async (_model: string, inputs: Record<string, unknown>) => {
    calls.push(inputs.reasoning_effort);
    const [, sections, rules] = /in order:\n(.*)\n\nThe rules, in order:\n(.*)$/s.exec((inputs.messages as { content: string }[])[1]!.content)!;
    const reply = answer({ rules: JSON.parse(rules!), sections: JSON.parse(sections!) } as OppositeInput, calls.length, inputs.reasoning_effort);
    if (reply instanceof Error) throw reply;
    return withUsage(choicesReply(JSON.stringify(reply)), 1000, 50);
  };
  let clock = 0;
  const io: OppositesIo = {
    fetch: (url, init) => worker.fetch(new Request(url, init), { AI: { run }, AI_MODEL: "@cf/zai-org/glm-5.3" }),
    now: () => (clock += 1000),
    progress: (text) => void printed.push(text),
    read: (path) => files.get(path),
    append: (path, text) => void files.set(path, (files.get(path) ?? "") + text),
    write: (path, text) => void files.set(path, text),
    processes: () => "",
    ownPid: 1,
  };
  const start = (...argv: string[]) => runOppositesEval(readOppositesArgs(argv), OUT, io);
  const lines = () => (files.get(`${OUT}/${OPPOSITES_FILE}`) ?? "").split("\n").filter(Boolean).map((line) => JSON.parse(line) as OppositesLine);
  return { files, calls, printed, start, lines, text: () => printed.join("\n"), report: () => JSON.parse(files.get(`${OUT}/${OPPOSITES_SUMMARY_FILE}`)!) as OppositesReport };
}

it("has rules and planted places with the words of the kennels", () => {
  const { sections, rules } = kennels();
  const all = sections.map(({ text }) => text).join("");
  expect(rules.map(({ places: [place] }) => all.slice(place!.start, place!.end))).toEqual(KENNEL_RULES.map(([, quote]) => quote));
  expect(rules.map(({ sections: [title] }) => title)).toEqual([...Array(4).fill("When we say no"), ...Array(4).fill("When to ask the underwriter")]);
  for (const { rule, other } of PLANTED) {
    expect(KENNEL_RULES.some(([, quote]) => quote.includes(rule))).toBe(true);
    expect(all).toContain(other);
  }
});

describe("a run", () => {
  it("runs the kennels three times for each effort, one call at a time, and reports the planted places", async () => {
    const { calls, lines, report, start, text } = harness();
    await start();
    expect(calls).toEqual(["max", "max", "max", "high", "high", "high"]);
    expect(lines().map(({ runId }) => runId)).toEqual(["kennels~max~1", "kennels~max~2", "kennels~max~3", "kennels~high~1", "kennels~high~2", "kennels~high~3"]);
    expect(lines()[0]).toMatchObject({ rules: 8, missing: [], dropped: [], pairs: [{ kind: "opposite", rule: "Decline a business that keeps horses overnight.", section: "Who we insure" }, { kind: "other-amount", section: "Notes for the form" }] });
    expect(report()).toMatchObject({ promptHash: await e4OppositesPromptHash(), stopped: [], planted: [{ effort: "max", runs: 3, found: { "Horses overnight": 3, "Animals on one night": 3 }, otherPairs: 0 }, { effort: "high" }] });
    expect(text()).toContain("There is no --rules");
    expect(text()).toContain("1000");
  });

  it("stops after the kennels when an effort lost a planted place in two of three runs, and says how to go on with the other one", async () => {
    const { calls, report, start, text } = harness((input, call, effort) => (effort === "high" && call > 4 ? nothing : good)(input, call, effort));
    await start();
    expect(calls).toHaveLength(6);
    expect(report().stopped).toEqual([{ effort: "high", lost: PLANTED.map(({ name }) => name) }]);
    expect(text()).toContain("start it again with this --out and --effort max");
  });

  it("does not stop for one lost run", async () => {
    const { report, start } = harness((input, call, effort) => (call === 2 ? nothing : good)(input, call, effort));
    await start("--effort", "high");
    expect(report().stopped).toEqual([]);
  });

  it("counts a dropped quote, a rule with no entry, and another pair", async () => {
    const { lines, report, start, text } = harness((input) => {
      const { rules } = good(input, 1, "high") as OppositeReply;
      return { rules: rules.slice(0, input.rules.length === 1 ? 0 : -1).map((one, index) => (index === 2 ? { ...one, against: [{ kind: "opposite" as const, quote: "Not there" }, { kind: "opposite" as const, quote: "A thatched summer house in the owner's garden does not change the price." }] } : one)) };
    });
    await start("--effort", "high");
    expect(lines()[0]).toMatchObject({ calls: [{ status: 200 }, { status: 200 }], missing: ["Refer a request for vet fees above £2,500 for one animal."], dropped: [{ why: "not-found", rule: "Decline a kennel block with a thatched roof.", quote: "Not there" }] });
    expect(report().planted[0]).toMatchObject({ otherPairs: 3 });
    expect(text()).toContain("dropped, not-found: Not there");
  });

  it("stops at a failed call, and goes on from the saved runs", async () => {
    let isDown = true;
    const { calls, lines, report, start, text } = harness((input, call, effort) => (call === 2 && isDown ? platformError(500) : good(input, call, effort)) as OppositeReply | Error);
    await start("--effort", "high");
    expect(lines().map(({ hasFailed }) => hasFailed)).toEqual([false, true]);
    expect(text()).toContain("The call failed");
    isDown = false;
    const before = calls.length;
    await start("--effort", "high");
    expect(calls.length - before).toBe(2);
    expect(report().runs.map(({ runId }) => runId)).toEqual(["kennels~high~1", "kennels~high~2", "kennels~high~3"]);
  });

  it("makes no call and writes no file in a dry run", async () => {
    const { calls, files, start, text } = harness();
    await start("--dry-run");
    expect([calls.length, files.size]).toEqual([0, 0]);
    expect(text()).toMatch(/kennels~max~1: 8 rules, 1 calls, \d+ characters/);
  });
});

it("gives a reader each pair of the property one time, with no effort and no kind", () => {
  const line = (subject: string, effort: "max" | "high", rule: string, other: string) => ({ subject, effort, pairs: [{ kind: "opposite", rule, other, section: "S" }] }) as unknown as OppositesLine;
  const text = pairsForReader([line("kennels", "max", "K", "L"), line("run-1", "max", "One", "Two"), line("run-1", "high", "Two", "One"), line("run-2", "high", "Three", "Four")]);
  expect(text).toBe("1.\nA: Four\nB: Three\n\n2.\nA: One\nB: Two\n");
});
