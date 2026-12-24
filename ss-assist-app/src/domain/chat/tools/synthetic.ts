import type { QuoteType } from "../../ingest/set-behaviour";
import type { ParseIssue } from "../../question-set/parse";
import type { RuleCondition } from "../../rules/types";
import { makeSets, MAX_SETS, readGenerator, requestProblem, type MadeSet, type SetRequest } from "../../synthetic/make-sets";
import { blockerText, countText, firedRules, FIXED_NOTE_TEXT, NOT_SURE_TEXT, openRules, READING_TEXT, reasonsOf, STOP_TEXT, VERDICT_TEXT } from "../../synthetic/outcome-words";
import type { ScenarioOutcome } from "../../synthetic/scenario";
import { counted, pageFrom, PAGE_CHARS } from "../index-text";
import { sourceText } from "../source-text";
import { readArgs, type ChatTool, type SchemeRules } from "../tool";
import { safeAnswer, safeRule } from "../withheld";
import { failed, FROM_SCHEMA, idSchema, MAX_ID, needsScheme, onOpenScheme, optionalNumber, pastEnd, refused } from "./common";
import { ruleLine } from "./rules";

// The tool that makes answer sets (slice 13 Task 37). It uses the reads and the search of the generator panel, so the same
// request gives the same sets. It makes data in memory only.

const UNABLE = "Assist could not make the answer sets.";
const OUTCOMES = ["clean", "refer", "decline", "rule"] as const;
const QUOTE_TYPES: readonly QuoteType[] = ["FirstPremium", "Adjustment", "Renewal"];
const MAX_TEXT = 200;

type Args = { outcome: ScenarioOutcome; count: number; quoteType: QuoteType; status: string; insurerId: number | null; seed: string; set?: number; from: number };

const NOTE = [
  "Assist made up these answers. They are not a case, and no person or company in them is real. Say so when you show them.",
  "Nothing was written to SchemeServe, and Assist keeps no copy.",
  READING_TEXT,
  'verdict says if the answers pass the checks of the question set. "Unknown" is not "Valid".',
  `"not sure" means: ${NOT_SURE_TEXT}`,
  "stop says why the search ended, and stoppedBy names each condition that stopped it.",
  "The same outcome, seed, and numbers give the same sets again on the same day.",
].join(" ");

const text = (fields: Record<string, unknown>, key: string, fallback: string, issues: ParseIssue[]): string => {
  if (!Object.hasOwn(fields, key)) return fallback;
  const value = fields[key];
  if (typeof value === "string" && value.trim() !== "" && value.length <= MAX_TEXT) return value.trim();
  issues.push({ path: `$.${key}`, message: `expected a text of 1 to ${MAX_TEXT} characters` });
  return fallback;
};

function setOf(made: MadeSet, data: SchemeRules, isWhole: boolean) {
  const { answers, state, stop, tries, blockers, steered } = made;
  const held = new Map<number, ReadonlySet<unknown>>();
  const isHeld = (ruleId: number) => (condition: RuleCondition) => {
    // safeRule gives a copy of a part that it held back, so compare the ids.
    if (!held.has(ruleId)) {
      const rule = data.rules.find((item) => item.ruleId === ruleId);
      held.set(ruleId, new Set(rule ? [...safeRule(rule, data.choiceQuestions).withheld].flatMap((item) => ("conditionId" in item ? [item.conditionId] : [])) : []));
    }
    return held.get(ruleId)!.has(condition.conditionId);
  };
  const line = (rule: SchemeRules["rules"][number]) => ({ id: rule.ruleId, summary: ruleLine(safeRule(rule, data.choiceQuestions), data) });
  return {
    number: made.number,
    outcome: state,
    stop: STOP_TEXT[stop],
    tries,
    status: made.status,
    insurerId: made.insurerId ?? undefined,
    verdict: answers.verdict,
    verdictMeans: VERDICT_TEXT[answers.verdict].text,
    reasons: reasonsOf(answers),
    notes: answers.fixedNotes.map(({ name, note }) => ({ name, text: FIXED_NOTE_TEXT[note] })),
    stoppedBy: blockers.map((blocker) => blockerText(blocker, data.rules, data.questionTexts, "ruleId" in blocker ? isHeld(blocker.ruleId) : undefined)),
    refused: made.test.refused ?? undefined,
    agentValuesNeeded: made.test.questions.length > 0 ? made.test.questions : undefined,
    rulesThatFire: firedRules(made).map(line),
    rulesNotEvaluated: openRules(made).map(({ rule, reason }) => ({ id: rule.ruleId, reason })),
    setBySearch: steered,
    answerCount: answers.answers.length,
    answers: isWhole
      ? answers.answers.map(({ questionName, value }) => {
          const shown = safeAnswer(questionName, data.questionTexts.get(questionName) ?? null, value, data.choiceQuestions?.has(questionName) ?? false);
          return shown === null ? { name: questionName, withheld: true } : { name: questionName, value: shown };
        })
      : undefined,
  };
}

export const makeAnswerSets: ChatTool<Args> = {
  name: "make_answer_sets",
  class: "generate",
  source: "scheme",
  description: `Make up to ${MAX_SETS} sets of made-up answers for the open scheme. Each set aims at one outcome of the rules: clean, refer, decline, or one rule that fires. It gives the answers, and says if they are valid. It also gives the rules that fire, the rules that Assist could not evaluate, and the condition that stopped the search. It writes nothing.`,
  help: `Makes up to ${MAX_SETS} sets of made-up answers that give an outcome of the rules. It writes nothing.`,
  schema: {
    type: "object",
    properties: {
      outcome: { type: "string", enum: OUTCOMES, description: "The outcome: clean is no referral and no decline. For rule, give ruleId." },
      ruleId: idSchema("The id of the rule that must fire. Only with the outcome rule."),
      count: { type: "integer", minimum: 1, maximum: MAX_SETS, description: "How many sets to make. The default is 1." },
      quoteType: { type: "string", enum: QUOTE_TYPES, description: "The default is FirstPremium, which is new business." },
      status: { type: "string", description: "The case status of the rule test. The default is Quotation. A named rule uses its own status." },
      insurerId: idSchema("The insurer of the rule test. The rules of a named insurer need it."),
      seed: { type: "string", description: 'Another seed gives other answers. The default is "1".' },
      set: { type: "integer", minimum: 1, maximum: MAX_SETS, description: "Give only this set of the count, with its answers." },
      from: FROM_SCHEMA,
    },
    required: ["outcome"],
    additionalProperties: false,
  },
  parse(value) {
    const read = readArgs(value, ["outcome", "ruleId", "count", "quoteType", "status", "insurerId", "seed", "set", "from"]);
    if (!read.ok) return read;
    const { fields } = read;
    const issues: ParseIssue[] = [];
    const kind = OUTCOMES.find((item) => item === fields.outcome);
    if (kind === undefined) issues.push({ path: "$.outcome", message: `expected one of ${OUTCOMES.join(", ")}` });
    const number = (key: string, max = MAX_ID) => {
      const found = optionalNumber(fields, key, issues);
      if (found !== undefined && found > max) issues.push({ path: `$.${key}`, message: `expected an integer from 1 to ${max}` });
      return found;
    };
    const ruleId = number("ruleId");
    if ((kind === "rule") !== Object.hasOwn(fields, "ruleId")) issues.push({ path: "$.ruleId", message: "expected ruleId with the outcome rule, and only then" });
    const count = number("count", MAX_SETS) ?? 1;
    const set = number("set", MAX_SETS);
    if (set !== undefined && set > count) issues.push({ path: "$.set", message: "expected a set of the count" });
    const from = number("from");
    if (from !== undefined && set === undefined) issues.push({ path: "$.from", message: "expected no from without set" });
    const quoteType = Object.hasOwn(fields, "quoteType") ? QUOTE_TYPES.find((item) => item === fields.quoteType) : "FirstPremium";
    if (quoteType === undefined) issues.push({ path: "$.quoteType", message: `expected one of ${QUOTE_TYPES.join(", ")}` });
    const status = text(fields, "status", "Quotation", issues);
    const seed = text(fields, "seed", "1", issues);
    const insurerId = number("insurerId") ?? null;
    if (issues.length > 0) return { ok: false, issues };
    return { ok: true, args: { outcome: kind === "rule" ? { kind, ruleId: ruleId! } : { kind: kind! }, count, quoteType: quoteType!, status, insurerId, seed, set, from: from ?? 1 } };
  },
  blocked: needsScheme,
  run: onOpenScheme(UNABLE, async ({ set, from, ...args }, { environment, scheme }, { reads, work }) => {
    const read = await readGenerator(scheme, reads, work.stopped);
    if (!read.ok) return failed(`${UNABLE} ${read.what}`, read.failure);
    const { data } = read;
    const request: SetRequest = { ...args, instructions: "", today: work.today(), only: set };
    const problem = requestProblem(request, data);
    if (problem !== null) return refused(problem, "Could not use the request for answer sets");
    const { sets, stopped } = await makeSets(data, scheme, environment, request, work);
    if (stopped) return failed("The work stopped.", { kind: "stopped" });

    const answer = (list: unknown[], note: string) =>
      ({
        state: "done",
        text: sourceText({ source: "made-up answer sets for the open scheme", environment, scheme, from: "the answer generator of Assist, with names from the scheme", note: `${note} ${NOTE} ${data.notRead.join(" ")}`.trim(), data: { sets: list } }),
        line: `Made ${counted(sets.length, "made-up answer set")}: ${countText(sets)}`,
        // The generator makes each value, and reads no case and no client.
        personal: { complete: true },
      }) as const;

    const whole = sets.map((made) => setOf(made, data.rules, true));
    if (JSON.stringify(whole).length <= PAGE_CHARS && from === 1) return answer(whole, `Request: ${counted(request.count, "set")}, seed "${request.seed}".`);
    if (set === undefined) return answer(sets.map((made) => setOf(made, data.rules, false)), "The list is long, so it gives the count of the answers only. For the answers of one set, call the tool again with the same arguments and set.");
    const page = pageFrom(whole[0]!.answers!, from, "answer");
    if (!page) return pastEnd(whole[0]!.answerCount);
    return answer([{ ...whole[0], answers: page.items }], page.note);
  }),
};
