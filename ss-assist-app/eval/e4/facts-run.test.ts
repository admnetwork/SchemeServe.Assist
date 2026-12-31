import { describe, expect, it } from "vitest";
import { startMatch } from "../../src/domain/build/rules/match";
import type { GivenResult } from "../../src/domain/build/rules/match-reply";
import type { SuggestInput } from "../../src/domain/build/spec-suggest";
import baseJson from "../../src/domain/build/new-scheme-set.json";
import { e4SuggestWorkerHash } from "../prompt";
import { loadE4 } from "./build";
import { FACTS_FILE, readFactsArgs, runFacts } from "./facts-run";
import { RULES_FILE, RULES_SET_FILE, type RulesIo } from "./rules-run";

// The call for the facts that a saved rules run lacks. The replies are made up, and no test calls a model.

const { sections } = loadE4();
const { groups, units } = startMatch(sections);
const unitOf = (label: string) => [...units.values()].find(({ unit }) => unit.text.startsWith(`| ${label} |`))!.unit;
const lacks = (label: string, kind: "refer" | "decline"): [string, GivenResult] => [unitOf(label).id, { quote: unitOf(label).cells[1]!, kind, anyOf: [], reason: "A reason", authorityLevel: null, endorsement: null, untested: `No question gives the fact of ${label}.`, untestedKinds: ["missing-fact"] }];
const GIVEN = new Map([lacks("R1", "refer"), lacks("DCL1", "decline")]);
const LINES = groups.map(({ id: groupId, unitIds }) => ({ groupId, unitIds, status: 200, body: { reply: { units: unitIds.map((unitId) => ({ unitId, results: GIVEN.has(unitId) ? [GIVEN.get(unitId)] : [] })) } } }));

function harness(change: { promptHash?: string; value?: unknown } = {}) {
  const files = new Map([[`/rules/${RULES_FILE}`, LINES.map((line) => `${JSON.stringify(line)}\n`).join("")], [`/rules/${RULES_SET_FILE}`, JSON.stringify({ folder: "made-up", set: baseJson })]]);
  const bodies: (SuggestInput & { caseId: string; effort: string })[] = [];
  const io: RulesIo = {
    fetch: async (_url, init) => {
      bodies.push(JSON.parse(String(init.body)) as (typeof bodies)[number]);
      const question = { quotes: [unitOf("DCL1").cells[1]!], question: "Is the made-up fact true?", controlType: "YesNo", options: [], table: null, page: null, reason: "The rule needs it." };
      return new Response(JSON.stringify({ promptHash: change.promptHash ?? (await e4SuggestWorkerHash()), value: change.value ?? { suggestions: [question], notes: [], given: [{ question: "FullName", why: "hidden", note: "The rule needs it." }, { question: "NoSuch", why: "options", note: "A note." }] }, promptTokens: 10, completionTokens: 5 }));
    },
    now: () => 0,
    progress: () => undefined,
    read: (path) => files.get(path),
    append: () => undefined,
    write: (path, text) => void files.set(path, text),
    processes: () => "",
    ownPid: 1,
  };
  return { files, bodies, start: () => runFacts(readFactsArgs(["--rules", "/rules", "--out", "/out"]), io) };
}

describe("the call for the missing facts", () => {
  it("sends the facts of the saved run one time, the declines first, and saves the result", async () => {
    const { files, bodies, start } = harness();
    await start();
    expect(bodies).toHaveLength(1);
    expect(bodies[0]).toMatchObject({ caseId: "suggest~section-1~section-1", effort: "high" });
    expect(bodies[0]!.facts!.map(({ fact }) => fact)).toEqual(["No question gives the fact of DCL1.", "No question gives the fact of R1."]);
    expect(JSON.parse(files.get(`/out/${FACTS_FILE}`)!)).toMatchObject({ suggestions: [{ text: "Is the made-up fact true?" }], notes: [], promptTokens: 10 });
    await expect(start()).rejects.toThrow("Give a new --out.");
  });

  it("refuses an eval Worker with another prompt, and a reply that code cannot read", async () => {
    await expect(harness({ promptHash: "old" }).start()).rejects.toThrow("another prompt");
    await expect(harness({ value: {} }).start()).rejects.toThrow("cannot read the reply");
  });
});
