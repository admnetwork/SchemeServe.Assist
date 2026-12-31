import { describe, expect, it } from "vitest";
import type { GivenResult, RulesInput } from "../../src/domain/build/rules/match-reply";
import { startMatch } from "../../src/domain/build/rules/match";
import type { SpecPlan } from "../../src/domain/build/spec-plan";
import { BUILD_RULES_OUTPUT_NAME } from "../../src/worker/prompts/build-rules";
import { choicesReply, platformError, withUsage } from "../../test/fake-ai";
import { given } from "../../test/rule-match";
import { test } from "../../test/rule-result";
import { e4RulesPromptHash } from "../prompt";
import worker from "../worker";
import { loadE4 } from "./build";
import { readRulesArgs, replayedRules, RULES_FILE, RULES_SET_FILE, RULES_SUMMARY_FILE, rulesText, runRules, savedBuild, type RulesBuild, type RulesIo, type RulesLine, type RulesReport } from "./rules-run";

// The rules run of E4 (slice 18 Task 6), with the eval Worker and a fake model. No test calls a real model.

const BASE = "http://localhost:8790";
const [BUILD, OUT] = ["/runs/e4-build", "/runs/e4-rules"];
const { sections } = loadE4();
const { groups, units } = startMatch(sections);

// A finished build of E4 with one page. The questions are fewer than in a real build.
const POLICY = "section-8";
const PLAN: SpecPlan = { pages: [{ title: "Policy Details", sectionIds: [POLICY] }], notUsed: sections.filter(({ id }) => id !== POLICY).map(({ id }) => ({ sectionId: id, reason: "It asks no question." })) };
const FLAGS = { showOnFirstPremiumQuote: true, showOnMtaQuote: true, showOnRenewalQuote: true };
const question = (formName: string, controlType: string, text: string) => ({ op: "add-question", page: "PagePolicy", question: { formName, controlType, text, required: true, options: [], ...FLAGS } });
const POLICY_REPLY = {
  operations: [
    { op: "add-page", page: { questionPageId: "PagePolicy", pageTitle: "Policy Details", stubTitle: "Policy", ...FLAGS } },
    question("PriorInsuranceYN", "YesNo", "Has cover been declined?"),
    question("FlatRoof", "Percentage", "Percentage of flat roof"),
    question("TerrorismYN", "YesNo", "Terrorism cover required?"),
  ],
  notBuilt: null,
};
const buildLine = (caseId: string, value: unknown) => ({ caseId, method: "response_format", strict: true, model: "fake", promptHash: "build", durationMs: 1, configuration: "response_format:strict-on", rateLimited: 0, attempts: 1, attemptDurationsMs: [1], value });
const linesText = (lines: readonly object[]) => lines.map((line) => `${JSON.stringify(line)}\n`).join("");
const BUILD_LINES = linesText([buildLine("plan", PLAN), buildLine(`page-1~${POLICY}`, POLICY_REPLY)]);

// Most tests start from the saved set, because the score of the build takes a second for each start with --build.
const SET_TEXT = JSON.stringify(savedBuild(BUILD_LINES, BUILD));
const withSet = () => new Map([[`${OUT}/${RULES_SET_FILE}`, SET_TEXT]]);
const withBuild = () => new Map([[`${BUILD}/e4.jsonl`, BUILD_LINES]]);

const none = { reason: null, authorityLevel: null };
const prior = (quote: string, more: Partial<GivenResult> = {}) => given(quote, { anyOf: [[test("PriorInsuranceYN", "is", "Yes")]], reason: "Prior insurance", authorityLevel: null, ...more });
const terrorism = (quote: string, more: Partial<GivenResult> = {}) => given(quote, { anyOf: [[test("TerrorismYN", "is", "Yes")]], reason: "Terrorism", authorityLevel: 10, ...more });
const roof = (name: string) => given("Flat roof over 50%", { anyOf: [[test(name, "more-than", "50")]], reason: "Flat roof", authorityLevel: 9 });
const FRAUD = given("Proposer has had insurance refused", { kind: "decline", anyOf: [[test("NoSuchQuestion", "is", "Yes")]], reason: "Fraud", authorityLevel: null });

// The results for a unit, by the start of its text.
const RESULTS: [string, (isAgain: boolean) => GivenResult[]][] = [
  ["| R1 |", () => [prior("Prior insurance declined", { authorityLevel: 10 })]],
  ["| Q12 |", () => [prior("Yes triggers referral")]],
  // The second call has the right question.
  ["| R8 |", (isAgain) => [roof(isAgain ? "FlatRoof" : "Roof")]],
  // Each call has the wrong question.
  ["| DCL1 |", () => [FRAUD]],
  ["| R20 |", () => [terrorism("Terrorism cover requested")]],
  ["| R3 |", () => [given("Any property outside England", { anyOf: [], reason: "Territory", authorityLevel: 10, untested: "No question asks the country." })]],
  ["| DCL5 |", () => [terrorism("Property is awaiting demolition", { kind: "decline", authorityLevel: null })]],
  ["| Flat roof over 25% |", () => [given("Flat roof over 25%", { ...none, kind: "warning", anyOf: [[test("FlatRoof", "more-than", "25")]], reason: "Please confirm the roof condition, age, and maintenance arrangements." })]],
  ["| 0010 |", () => [given("Terrorism Exclusion", { ...none, kind: "endorsement", anyOf: [], endorsement: "0010" })]],
  ["| Terrorism cover not selected |", () => [given("Terrorism cover not selected", { ...none, kind: "endorsement-trigger", anyOf: [[test("TerrorismYN", "is", "No")]], endorsement: "0010" })]],
];
const resultsOf = ({ text, earlier }: RulesInput["units"][number]) => RESULTS.find(([start]) => text.startsWith(start))?.[1](earlier !== undefined) ?? [];
const groupWith = (start: string) => groups.find(({ unitIds }) => unitIds.some((id) => units.get(id)!.unit.text.startsWith(start)))!.id;

function harness({ files = withSet(), processes = "" } = {}) {
  const calls: { units: RulesInput["units"]; effort: unknown }[] = [];
  const printed: string[] = [];
  // A call fails when a unit has one of these starts.
  const down = new Set<string>();
  const run = async (_model: string, inputs: Record<string, unknown>) => {
    expect((inputs.response_format as { json_schema: { name: string } }).json_schema.name).toBe(BUILD_RULES_OUTPUT_NAME);
    const user = (inputs.messages as { content: string }[])[1]!.content;
    const own = JSON.parse(user.split("\nThe units, in order:\n").at(-1)!) as RulesInput["units"];
    calls.push({ units: own, effort: inputs.reasoning_effort });
    if (own.some(({ text }) => [...down].some((start) => text.startsWith(start)))) throw platformError(500);
    return withUsage(choicesReply(JSON.stringify({ units: own.map((unit) => ({ unitId: unit.id, results: resultsOf(unit) })) })), 1000, 50);
  };
  let clock = 0;
  const io: RulesIo = {
    fetch: (url, init) => worker.fetch(new Request(url, init), { AI: { run }, AI_MODEL: "@cf/zai-org/glm-5.3" }),
    now: () => (clock += 10),
    progress: (text) => void printed.push(text),
    read: (path) => files.get(path),
    append: (path, text) => void files.set(path, (files.get(path) ?? "") + text),
    write: (path, text) => void files.set(path, text),
    processes: () => processes,
    ownPid: 1,
  };
  const lines = () => (files.get(`${OUT}/${RULES_FILE}`) ?? "").split("\n").filter(Boolean).map((line) => JSON.parse(line) as RulesLine);
  const report = () => JSON.parse(files.get(`${OUT}/${RULES_SUMMARY_FILE}`)!) as RulesReport;
  const start = (...argv: string[]) => runRules(readRulesArgs(["--out", OUT, "--effort", "high", ...argv]), OUT, io);
  return { files, calls, printed, down, io, lines, report, start };
}

describe("a run", () => {
  it("sends each unit one time, and only the wrong ones again, with the effort of the option", async () => {
    const { calls, lines, start } = harness();
    await start();
    const first = calls.filter(({ units: own }) => own.every(({ earlier }) => earlier === undefined));
    expect(first).toHaveLength(groups.length);
    expect(first.flatMap(({ units: own }) => own.map(({ id }) => id)).sort()).toEqual([...units.keys()].sort());
    const again = calls.filter((call) => !first.includes(call)).flatMap(({ units: own }) => own.map(({ text }) => text.split("|")[1]!.trim()));
    // DCL1 has the same fault in its second reply, so a last call asks it alone.
    expect(again.sort()).toEqual(["DCL1", "DCL1", "R8"]);
    expect(lines().filter(({ pass }) => pass === "last").map(({ caseId }) => caseId)).toEqual([`${groupWith("| DCL1 |")}~last`]);
    expect(new Set(calls.map(({ effort }) => effort))).toEqual(new Set(["high"]));
    expect(lines()).toHaveLength(calls.length);
    expect(lines().find(({ groupId, pass }) => groupId === groupWith("| R8 |") && pass === "again")).toMatchObject({ caseId: `${groupWith("| R8 |")}~again`, status: 200, effort: "high", promptTokens: 1000, completionTokens: 50, promptHash: await e4RulesPromptHash() });
  });

  it("reports the rows, the lost units, the items, the pairs, the words, and the endorsement records", async () => {
    const { report, printed, start } = harness();
    await start();
    const { counts, tables, notDone, items, pairs, endorsements, isComplete, build } = report();
    expect(isComplete).toBe(true);
    expect(build).toMatchObject({ folder: "e4-build", isComplete: true });
    expect(counts).toEqual({ done: units.size - 1, notBuilt: 1, failed: 0, waiting: 0 });
    expect(tables.map(({ name, rows, withResult }) => [name, withResult, rows.length])).toEqual([["Referral rules", 4, 22], ["Decline rules", 1, 12], ["Warnings", 1, 6], ["Endorsements", 1, 10], ["Endorsement triggers", 1, 10]]);
    expect(notDone.map(({ label }) => label)).toEqual(["DCL1"]);
    expect(notDone[0]!.why.join(" ")).toContain("NoSuchQuestion");
    const joined = items.find(({ sources }) => sources.length === 2)!;
    expect(joined.sources.map(({ label, quote }) => [label, quote])).toEqual([["Q12", "Yes triggers referral"], ["R1", "Prior insurance declined"]]);
    expect(joined.words).toEqual(["Refers when the answer to “Has cover been declined?” is Yes"]);
    expect(pairs.map(({ kind, items: two }) => [kind, ...two.map(({ labels }) => labels.join())])).toEqual([["conflict", "R20", "DCL5"]]);
    expect(endorsements.built).toHaveLength(10);
    expect(endorsements.built[0]).toMatchObject({ identifier: "0001", needsWording: true, record: expect.any(Object) });
    const text = printed.join("\n");
    expect(text).toContain("Referral rules: 4 of 22 rows have a result. With a fact that no question tests: 1");
    expect(text).toContain("R2: The model gave no result.");
    expect(text).toContain("conflict: R20 and DCL5");
    expect(text).toContain(await e4RulesPromptHash());
    expect(text).toContain("This is not a score");
  });

  it("gives the same report from the saved replies with no call", async () => {
    const { files, calls, report, start } = harness();
    await start();
    const made = calls.length;
    const again = await replayedRules(OUT, (path) => files.get(path));
    expect(calls).toHaveLength(made);
    expect(JSON.parse(JSON.stringify(again))).toEqual(report());
    expect(rulesText(again)).toContain("Referral rules: 4 of 22 rows have a result. With a fact that no question tests: 1");
  });

  it("says when the prompt or the inputs changed after the run", async () => {
    const { files, start } = harness();
    await start();
    files.set(`${OUT}/${RULES_FILE}`, files.get(`${OUT}/${RULES_FILE}`)!.replaceAll(/"inputHash":"\w+"/g, '"inputHash":"old"'));
    const again = await replayedRules(OUT, (path) => files.get(path));
    expect(again.isSameInputs).toBe(false);
    expect(rulesText(again)).toContain("The prompt or the inputs changed after this run.");
  });

  it("refuses the saved replies of other groups", async () => {
    const { files, start } = harness();
    await start();
    files.set(`${OUT}/${RULES_FILE}`, files.get(`${OUT}/${RULES_FILE}`)!.replace(/"unitIds":\["[^"]+"/, '"unitIds":["unit-0000000a"'));
    await expect(replayedRules(OUT, (path) => files.get(path))).rejects.toThrow("The units or the groups changed after the run.");
  });
});

describe("the choices of the person", () => {
  it("counts a group as one, and names the remarks, because they make no question", async () => {
    const own = RESULTS.length;
    const add = (label: string, question: string, untested: string, kind: "exception" | "remark", tests = [test(question, "is", "No")]) =>
      RESULTS.push([`| ${label} |`, () => [given(label, { kind: "decline", anyOf: [tests], reason: label, authorityLevel: null, untested, untestedKinds: [kind] })]]);
    add("DCL8", "TerrorismYN", "An agreement", "exception");
    add("DCL9", "PriorInsuranceYN", "A plan", "exception");
    add("DCL2", "FlatRoof", "A note", "remark", [test("FlatRoof", "more-than", "99")]);
    try {
      const { report, printed, start } = harness();
      await start();
      const { choices } = report();
      expect(choices.groups).toContainEqual({ kind: "exception", isOpen: true, members: ["DCL8", "DCL9"] });
      expect(choices.toMake).toBe(choices.groups.filter(({ isOpen }) => isOpen).length + choices.singles.length + choices.pairs);
      expect(choices.remarks).toEqual([{ label: "DCL2", text: "A note" }]);
      const text = printed.join("\n");
      expect(text).toContain(`Choices to make: ${choices.toMake}`);
      expect(text).toContain("  exception: DCL8, DCL9");
      expect(text).toContain("Remarks, which make no question: 1\n  DCL2: A note");
    } finally {
      RESULTS.length = own;
    }
  });
});

describe("a rule inside a wider rule", () => {
  it("is not an item, and the text names it beside the wider rule", async () => {
    const own = RESULTS.length;
    const sprinkle = (start: string, anyOf: GivenResult["anyOf"], authorityLevel: number | null): [string, () => GivenResult[]] => [start, () => [given(start.slice(2, -2), { anyOf, reason: start, authorityLevel })]];
    const wide = test("TerrorismYN", "is", "No");
    RESULTS.push(sprinkle("| R17 |", [[wide]], 10), sprinkle("| R9 |", [[wide, test("FlatRoof", "more-than", "5")]], null));
    try {
      const { report, printed, start } = harness();
      await start();
      const item = report().items.find(({ sources }) => sources.some(({ label }) => label === "R17"))!;
      expect(item).toMatchObject({ covers: [{ label: "R9" }], sources: [{ label: "R17" }] });
      expect(printed.join("\n")).toContain("Rules inside a wider rule: 1\n  R17 covers R9");
    } finally {
      RESULTS.length = own;
    }
  });
});

describe("a row that is not complete", () => {
  // R8 has a good rule and a rule with a fault. Its second call fails.
  const both = () => {
    const own = harness();
    const { fetch } = own.io;
    own.io.fetch = (url, init) => (String(init.body ?? "").includes('"earlier"') ? Promise.resolve(new Response(JSON.stringify({ error: "failed", message: "The model call failed." }), { status: 502 })) : fetch(url, init));
    return own;
  };
  const twoRules = [roof("FlatRoof"), roof("Roof")];

  it("does not count as a row with a result, and has its name in the table", async () => {
    const at = RESULTS.findIndex(([start]) => start === "| R8 |");
    const old = RESULTS[at]!;
    RESULTS[at] = ["| R8 |", () => twoRules];
    try {
      const { report, printed, start } = both();
      await start();
      const [table] = report().tables;
      expect(table!.rows.find(({ label }) => label === "R8")).toMatchObject({ state: "failed", kinds: ["refer"] });
      expect(table!.withResult).toBe(3);
      expect(printed.join("\n")).toContain("Referral rules: 3 of 22 rows have a result");
      expect(printed.join("\n")).toContain("  failed: R8\n");
    } finally {
      RESULTS[at] = old;
    }
  });

  it("shows an endorsement with no trigger", async () => {
    const { report, start, printed } = harness();
    await start();
    expect(report().tables[3]!.rows.find(({ label }) => label === "0010")!.why).toEqual(["The model gave an endorsement and no trigger."]);
    expect(printed.join("\n")).toContain("0010: The model gave an endorsement and no trigger.");
  });
});

describe("a run that stopped", () => {
  it("does not call a run complete when a group is too large, and does not ask for the same run again", async () => {
    const { io, printed, report, start } = harness();
    const { fetch } = io;
    io.fetch = (url, init) => (String(init.body ?? "").includes("| R8 |") ? Promise.resolve(new Response(JSON.stringify({ error: "too_large_for_model", message: "Too large." }), { status: 413 })) : fetch(url, init));
    await start();
    expect(report().isComplete).toBe(false);
    await start();
    const text = printed.join("\n");
    expect(text).not.toContain("The folder has a complete run.");
    expect(text).not.toContain("Start the same command again");
    expect(text.match(/A group is too large for one call, so the same run fails again\./g)).toHaveLength(2);
  });

  it("names the failed group, and calls only that group in the next run", async () => {
    const { calls, down, printed, report, lines, start } = harness();
    down.add("| R8 |");
    await start();
    const group = groups.find(({ id }) => id === groupWith("| R8 |"))!;
    expect(report()).toMatchObject({ isComplete: false, counts: { failed: group.unitIds.length } });
    expect(report().failures).toEqual([{ groupId: group.id, kind: "call-failed", units: group.unitIds.length, why: expect.stringContaining("The model call failed") }]);
    expect(report().tables[0]!.rows.find(({ label }) => label === "R8")).toMatchObject({ state: "failed" });
    // One line for the group, and one line with the names of its rows in each table.
    expect(printed.at(-2)).toContain(`${group.id}: ${group.unitIds.length} units. `);
    expect(printed.at(-2)).not.toContain("R8:");
    const made = calls.length;
    down.clear();
    await start();
    expect(calls.slice(made).every(({ units: own }) => own.every(({ id }) => group.unitIds.includes(id)))).toBe(true);
    expect(report()).toMatchObject({ isComplete: true, counts: { failed: 0, waiting: 0 } });
    expect(lines()).toHaveLength(calls.length);
  });

  it("makes no call for a complete run, and says so", async () => {
    const { calls, printed, start } = harness();
    await start();
    const made = calls.length;
    await start();
    expect(calls).toHaveLength(made);
    expect(printed.join("\n")).toContain("The folder has a complete run. Give a new --out for another run.");
  });

  it("refuses the folder of a run with another effort", async () => {
    const { calls, start } = harness();
    await start();
    const made = calls.length;
    await expect(start("--effort", "max")).rejects.toThrow("Give a new --out.");
    expect(calls).toHaveLength(made);
  });
});

describe("the checks before the first call", () => {
  it("refuses to start beside another evaluation", async () => {
    const { calls, start } = harness({ processes: "77 node eval/run-e1.mjs --set e4\n" });
    await expect(start()).rejects.toThrow("Another test run is active");
    expect(calls).toEqual([]);
  });

  it("refuses an eval Worker with another prompt", async () => {
    const { io, calls, start } = harness();
    io.fetch = async () => new Response(JSON.stringify({ promptHash: "old" }));
    await expect(start()).rejects.toThrow("The eval Worker has another prompt.");
    expect(calls).toEqual([]);
  });

  it("says when no eval Worker answers", async () => {
    const { io, start } = harness();
    io.fetch = () => Promise.reject(new TypeError("fetch failed"));
    await expect(start()).rejects.toThrow("The eval Worker gives no answer. Start it with pnpm eval:worker.");
  });

  it("refuses a build that is not complete, and a folder with no build", async () => {
    const files = new Map([[`${BUILD}/e4.jsonl`, linesText([buildLine("plan", PLAN)])]]);
    await expect(harness({ files }).start("--build", BUILD)).rejects.toThrow("The build of the folder is not complete.");
    await expect(harness({ files: new Map() }).start("--build", BUILD)).rejects.toThrow("The folder of --build has no e4.jsonl.");
    await expect(harness({ files: new Map() }).start()).rejects.toThrow("The folder of --out has no rules run.");
  });
});

describe("the question set of the run", () => {
  it("comes from the saved calls of the build, and is in the folder before the first call", async () => {
    const { files, down, start } = harness({ files: withBuild() });
    down.add("|");
    await start("--build", BUILD);
    expect(files.get(`${OUT}/${RULES_SET_FILE}`)).toBe(JSON.stringify(JSON.parse(SET_TEXT), null, 2));
    const { set } = JSON.parse(SET_TEXT) as RulesBuild;
    expect(set.questionPages.flatMap(({ questions }) => questions).map(({ formName }) => formName)).toEqual(expect.arrayContaining(["PriorInsuranceYN", "FlatRoof", "TerrorismYN"]));
  });

  it("cannot change in the folder of a run", async () => {
    const other = BUILD_LINES.replaceAll("PriorInsuranceYN", "EarlierInsuranceYN");
    const { calls, start } = harness({ files: new Map([...withSet(), [`${BUILD}/e4.jsonl`, other]]) });
    await expect(start("--build", BUILD)).rejects.toThrow("another question set");
    expect(calls).toEqual([]);
  });
});

describe("the options", () => {
  it.each([
    [["--build", "a"], "--effort"],
    [["--build", "a", "--effort", "low"], "--effort"],
    [["--effort", "high"], "--build"],
    [["--build", "a", "--effort", "high", "--base", "https://example.com"], "localhost"],
    [["--replay", "a", "--effort", "high"], "--replay"],
  ])("refuses %j", (argv, words) => {
    expect(() => readRulesArgs(argv)).toThrow(words);
  });

  it("reads a replay", () => {
    expect(readRulesArgs(["--replay", "a", "--json"])).toMatchObject({ replay: "a", json: true });
  });
});
