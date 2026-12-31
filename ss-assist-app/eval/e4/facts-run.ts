// One suggestion call of E4 for the facts that the rules lack (slice 18). It takes the saved replies of a rules run, so two versions of the
// prompt get the same facts, with one call each. The calls of suggest.ts have no such facts. README.md, "The missing facts", has the steps.
//
// The report is not a score. A person reads the questions and the notes.

import { parseArgs } from "node:util";
import type { MissingFact, CheckedSuggestions, SuggestInput } from "../../src/domain/build/spec-suggest";
import { checkReplies, factsInput, parseSuggestReply } from "../../src/domain/build/spec-suggest";
import { specEndorsements } from "../../src/domain/build/rules/endorsement-record";
import { matchedUnits } from "../../src/domain/build/rules/match";
import { buildReview } from "../../src/domain/build/rules/review";
import { NO_CHOICES } from "../../src/domain/build/rules/review-choice";
import type { QuestionSet } from "../../src/domain/question-set/types";
import { refuseOtherRuns } from "../active-runs";
import { e4SuggestWorkerHash } from "../prompt";
import { DEFAULT_BASE_URL, readBase } from "../runner";
import { loadE4 } from "./build";
import { savedMatch, type RulesIo } from "./rules-run";

export const FACTS_FILE = "e4-facts.json";
// The parts of the case id do not say what the call reads, because the call has the texts of many sections.
const CASE_ID = "suggest~section-1~section-1";

export type FactsArgs = { rules: string; out: string; base: string };

export function readFactsArgs(argv: readonly string[]): FactsArgs {
  const { values } = parseArgs({ args: [...argv], options: { rules: { type: "string" }, out: { type: "string" }, base: { type: "string" } } });
  if (values.rules === undefined || values.out === undefined) throw new Error("Give --rules with the folder of a rules run, and --out with a new folder.");
  return { rules: values.rules, out: values.out, base: readBase(values.base ?? DEFAULT_BASE_URL) };
}

export type FactsReport = { promptHash: string; facts: MissingFact[]; durationMs: number; promptTokens: number | null; completionTokens: number | null; value: unknown } & Pick<CheckedSuggestions, "suggestions" | "dropped" | "notes" | "droppedNotes">;

// The facts that the product sends after the reading of the rules (useRulesReview.ts), the declines first, with no suggested question.
export async function missingFacts(folder: string, read: RulesIo["read"]): Promise<{ facts: MissingFact[]; set: QuestionSet }> {
  const { sections } = loadE4();
  const { match, set } = await savedMatch(folder, read);
  const { items } = buildReview({ units: matchedUnits(match, set), set, endorsements: specEndorsements(sections), sections, pictures: [], toPlain: (text) => text }, NO_CHOICES);
  const lacking = items.filter((item) => item.kind === "rule" && item.open.includes("untested") && item.can.question);
  const isDecline = ({ rule }: (typeof items)[number]) => rule?.result.kind === "decline";
  const facts = [...lacking.filter(isDecline), ...lacking.filter((item) => !isDecline(item))].flatMap(({ sum, sources }) =>
    sources.flatMap(({ decides, unit, lead, untested, untestedKinds }) => (decides && ((untested !== null && untestedKinds.includes("missing-fact")) || sum !== null) ? [{ text: unit.text, sectionTitle: unit.sectionTitle, lead, start: unit.start, fact: untested ?? "The rule needs the total of the amounts." }] : [])),
  );
  return { facts, set };
}

export function factsText({ promptHash, facts, durationMs, promptTokens, completionTokens, suggestions, dropped, notes, droppedNotes }: FactsReport): string {
  const list = (title: string, items: readonly string[]) => [`${title}: ${items.length}`, ...items.map((item) => `  - ${item}`)];
  return [
    `Prompt: ${promptHash}. One call, ${Math.round(durationMs / 1000)} s, ${promptTokens ?? "?"} tokens in, ${completionTokens ?? "?"} out. This is not a score.`,
    ...list("Facts that the rules lack", facts.map(({ text, fact }) => `${text.trim()} ${fact}`)),
    ...list("Suggested questions", suggestions.map(({ text, type, options, reason }) => `"${text}" (${type}${options.length === 0 ? "" : `: ${options.join(", ")}`}) ${reason}`)),
    ...list("Notes about questions of the build", notes.map(({ name, text, note }) => `"${text}" (${name}): ${note}`)),
    ...list("Suggestions that code dropped", dropped.map(({ text, why }) => `"${text}": ${why}`)),
    `Notes about no question of the build: ${droppedNotes}`,
  ].join("\n");
}

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null;

export async function runFacts({ rules, out, base }: FactsArgs, io: RulesIo): Promise<FactsReport> {
  const file = `${out.replace(/\/+$/, "")}/${FACTS_FILE}`;
  if (io.read(file) !== undefined) throw new Error("The folder of --out has such a run. Give a new --out.");
  refuseOtherRuns(io.processes(), io.ownPid);
  const { sections } = loadE4();
  const { facts, set } = await missingFacts(rules, io.read);
  if (facts.length === 0) throw new Error("The rules run has no rule that lacks a fact, so there is nothing to ask.");
  const input: SuggestInput = factsInput(set, sections, facts);
  const started = io.now();
  const response = await io.fetch(`${base}/e4`, { method: "POST", headers: { "content-type": "application/json", origin: base }, body: JSON.stringify({ caseId: CASE_ID, method: "response_format", strict: true, effort: "high", ...input }) }).catch(() => {
    throw new Error("The eval Worker gives no answer. Start it with pnpm eval:worker.");
  });
  const body: unknown = await response.json().catch(() => null);
  const promptHash = await e4SuggestWorkerHash();
  if (!isObject(body)) throw new Error(`The eval Worker gave no result (status ${response.status}).`);
  if (body.promptHash !== undefined && body.promptHash !== promptHash) throw new Error("The eval Worker has another prompt. Start it again from the folder of this code.");
  const parsed = parseSuggestReply(body.value);
  if (!response.ok || !parsed.ok) throw new Error(`The call failed: ${typeof body.message === "string" ? body.message : typeof body.error === "string" ? body.error : "Assist cannot read the reply"} (status ${response.status}).`);
  const { suggestions, dropped, notes, droppedNotes } = checkReplies([{ reply: parsed.reply }], set, sections);
  const count = (value: unknown) => (typeof value === "number" ? value : null);
  const report = { promptHash, facts, durationMs: io.now() - started, promptTokens: count(body.promptTokens), completionTokens: count(body.completionTokens), value: body.value, suggestions, dropped, notes, droppedNotes };
  io.write(file, JSON.stringify(report, null, 2));
  io.progress(factsText(report));
  return report;
}
