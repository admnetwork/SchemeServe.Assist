import { rowCountNames } from "../../build/names";
import { storedParts } from "../../question-set/control-types";
import { conditionQuestions, knownNames } from "../../checks/rules/missing-reference";
import { parameterValue } from "../../checks/rules/types";
import type { QuoteType } from "../../ingest/set-behaviour";
import { buildNameIndex } from "../../question-set/names";
import type { ParseIssue } from "../../question-set/parse";
import { actionKind } from "../../rule-test/actions";
import { evaluateCondition } from "../../rule-test/conditions";
import { caseFacts } from "../../rule-test/facts";
import { columnsOf } from "../../rule-test/run";
import type { RuleCondition } from "../../rules/types";
import { syntheticCase } from "../../synthetic/case";
import { answerGuard, heldParts } from "../../synthetic/held-values";
import { lookupRows } from "../../synthetic/lookup-rows";
import { makeSets, MAX_SETS, readGenerator, requestProblem, type GeneratorData, type MadeSet, type SetRequest } from "../../synthetic/make-sets";
import { blockerText, countText, firedRules, FIXED_NOTE_TEXT, NOT_SURE_TEXT, openRules, READING_TEXT, reasonsForChat, STOP_TEXT, VERDICT_TEXT, verdictCounts } from "../../synthetic/outcome-words";
import type { ScenarioOutcome } from "../../synthetic/scenario";
import { counted, pageFrom, PAGE_CHARS, tally } from "../index-text";
import { sourceText } from "../source-text";
import { readArgs, type ChatTool, type SchemeRules } from "../tool";
import { safeRule } from "../withheld";
import { failed, FROM_SCHEMA, idSchema, MAX_ID, needsScheme, onOpenScheme, optionalNumber, pastEnd, refused } from "./common";
import { actionTypesOf, ruleLine } from "./rules";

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
  "reasons give no test value of the question set. The person sees it in the panel \"Make answer sets\".",
  "withheld is in the place of a value or a reason that can hold a password or a key.",
  "rulesThatFireWithAction counts all the rules of the set that fire, by the type of action. A rule with two types is in both counts. Code counted them. Give a number of rules only from these counts and from rulesThatFireShown, and do not count the list.",
  "stop says why the search ended, and stoppedBy names each condition that stopped it.",
  "The same outcome, seed, and numbers give the same sets again on the same day.",
].join(" ");
// With "Hide personal data", or with no choice (slice 13 Task 49).
const ROWS_WITHHELD = 'The person did not choose "Use real data", so an answer from a lookup is withheld. In the text of a rule, each value that the rule compares with such an answer is withheld too. The text of a rule is withheld when it names a row of a lookup in another place. The person sees each value in the panel "Make answer sets".';

const text = (fields: Record<string, unknown>, key: string, fallback: string, issues: ParseIssue[]): string => {
  if (!Object.hasOwn(fields, key)) return fallback;
  const value = fields[key];
  if (typeof value === "string" && value.trim() !== "" && value.length <= MAX_TEXT) return value.trim();
  issues.push({ path: `$.${key}`, message: `expected a text of 1 to ${MAX_TEXT} characters` });
  return fallback;
};

// The most rules of each list, from the most to none. The result takes the first limit that fits a page.
const LIST_LIMITS = [400, 100, 40, 15, 5, 1, 0] as const;
const LISTS_CUT = "Some lists of rules are cut. Each one says how many of its rules it shows. read_rules gives each rule.";
// The room of the lists beside a page of answers.
const LISTS_CHARS = 4_000;
const HELD = "withheld";

// The names of the answers of the set. Core also makes the counts of the rows of each multi-row question, and one answer for each cell.
function isAnswerOf(set: GeneratorData["set"]): (name: string) => boolean {
  const index = buildNameIndex(set);
  const tables = index.entries.filter(({ kind, multiRow }) => kind === "question" && multiRow).map(({ name }) => name);
  // The set does not name the parts of an email and password question, but the case has them.
  const parts = set.questionPages.flatMap(({ questions }) => questions.flatMap(({ formName, controlType }) => storedParts(controlType).map((part) => `${formName}_${part}`)));
  const known = new Set([...knownNames(index), ...parts, ...tables.flatMap((name) => [...rowCountNames(name), `${name}_DeletedTableRow`])]);
  return (name) => known.has(name) || known.has(name.replace(/_Row#\d+$/, ""));
}

// The questions that the switched-on rules test, that the set does not have, and that no switched-on rule sets, with the count of the
// rules. The rule test reads such an answer as empty (reading CONDITION_EMPTY_ANSWER), so a condition on it can still be true. A condition on
// a column that a table does not have is false (reading MULTI_ROW_READINGS). A name
// that code holds back is not in the list. noRuleLeft is true when code read each rule, and each rule that can give the outcome has
// such a condition that is false.
type NotInSet = { absent: { name: string; rules: number }[]; noRuleLeft: boolean };
function questionsNotInSet({ rules: data, set }: GeneratorData, outcome: ScenarioOutcome, sets: readonly MadeSet[]): NotInSet {
  if (sets.length === 0 || sets.every(({ state }) => state === "reached")) return { absent: [], noRuleLeft: false };
  const on = data.rules.filter(({ enabled }) => enabled);
  const setByRule = new Set(on.flatMap(({ actions }) => actions.flatMap((action) => (action.actionTypeName?.startsWith("Set Answer") ? (parameterValue(action.parameters, "QuestionName") ?? []) : []))));
  const isKnown = isAnswerOf(set);
  const { isHeldText } = answerGuard({ rules: data, set });
  const absentIn = (rule: (typeof on)[number]) => {
    const held = new Set(heldParts(rule, data.choiceQuestions).conditions);
    return rule.conditions.flatMap((condition) => (held.has(condition) ? [] : conditionQuestions([condition]).flatMap((name) => (isKnown(name) || setByRule.has(name) || isHeldText(name) ? [] : [{ name, condition }]))));
  };
  const found = new Map(on.map((rule) => [rule, absentIn(rule)]));
  const absent = Object.entries(tally([...found.values()].flatMap((items) => [...new Set(items.map(({ name }) => name))]))).map(([name, rules]) => ({ name, rules }));

  const [{ answers, scenario, status, insurerId }] = sets as readonly [MadeSet];
  const facts = caseFacts(syntheticCase(set, answers.answers, scenario, status), { status, insurerId, insurerName: null, now: new Date(scenario.today) });
  const gives = on.filter((rule) => (outcome.kind === "rule" ? rule.ruleId === outcome.ruleId : rule.actions.some((action) => actionKind(action) === outcome.kind)));
  const isWhole = data.problems.length === 0 && data.rules.length === data.total;
  const isReached = sets.some(({ state }) => state === "reached" || state === "not sure");
  const isBlocked = (rule: (typeof on)[number]) => found.get(rule)!.some(({ condition }) => evaluateCondition(condition, facts, { columns: columnsOf(set) }).kind === "false");
  return { absent, noRuleLeft: isWhole && !isReached && gives.length > 0 && gives.every(isBlocked) };
}
const MAX_NOT_IN_SET = 20;
const NOT_IN_SET = "questionsNotInSet names each question that the switched-on rules test and that this version of the question set does not have, with the count of the rules. The rule test reads such an answer as empty. A condition on a column that a table does not have is false. Tell the person the names.";
const NO_RULE_LEFT = "Each rule that can give this outcome needs a value in such an answer. So no other insurer, status, or seed helps: tell the person the cause, and do not call this tool again for this outcome. This is about this version of the question set only. The other version can have the question.";

// The first items of a list, with "x of y" when the list has more.
function cut<K extends string, T>(key: K, list: readonly T[], limit: number) {
  return { [key]: list.slice(0, limit), ...(list.length > limit ? { [`${key}Shown`]: `${limit} of ${list.length}` } : {}) };
}

// A list of rules always says how many it shows.
const cutRules = <K extends string, T>(key: K, list: readonly T[], limit: number) => ({ ...cut(key, list, limit), [`${key}Shown`]: `${Math.min(limit, list.length)} of ${list.length}` });

// The words of the sets for the model. Each text is one of these:
// - a fixed text of Assist, with names, ids, and numbers.
// - the words of a rule or a condition, and the reason of the rule test, only when safeRule holds nothing of it back.
// - an answer that safeTestValue and safeAnswer let through.
// said is a second check: a text or an answer that has a held value of the scheme does not show.
// With hide, no answer and no text has a row of a lookup.
function setsOf({ rules: data, set, lookups }: GeneratorData, hide: boolean) {
  const rows = hide ? lookupRows(set, lookups) : null;
  const { isHeldText, shown } = answerGuard({ rules: data, set });
  const said = (value: string) => (isHeldText(value) || rows?.holdsOption(value) ? HELD : value);
  // The rules as the words show them: with hide, a value that a rule compares with an answer from a lookup is withheld.
  const masked = (rule: SchemeRules["rules"][number]) => rows?.maskedRule(rule) ?? rule;
  const wordRules = data.rules.map(masked);
  const heldIds = new Map<number, ReadonlySet<number>>();
  const hasHeldPart = (rule: SchemeRules["rules"][number]) => safeRule(rule, data.choiceQuestions).withheld.size > 0;
  const isHeld = (ruleId: number) => {
    if (!heldIds.has(ruleId)) heldIds.set(ruleId, new Set(data.rules.filter((rule) => rule.ruleId === ruleId).flatMap((rule) => heldParts(rule, data.choiceQuestions).conditions.map(({ conditionId }) => conditionId))));
    return (condition: RuleCondition) => heldIds.get(ruleId)!.has(condition.conditionId);
  };
  const line = (rule: SchemeRules["rules"][number]) => {
    const summary = hasHeldPart(rule) ? undefined : ruleLine(safeRule(masked(rule), data.choiceQuestions), data);
    return { id: rule.ruleId, summary: summary === undefined ? undefined : said(summary) };
  };
  const answerOf = (questionName: string, value: string) => {
    const text = rows?.isRow(questionName, value) ? null : shown(questionName, value);
    return text === null ? { name: questionName, withheld: true } : { name: questionName, value: text };
  };

  return (made: MadeSet, isWhole: boolean, limit: number) => {
    const { answers, state, stop, tries, blockers, steered } = made;
    const { questions } = made.test;
    return {
      number: made.number,
      outcome: state,
      stop: STOP_TEXT[stop],
      tries,
      status: made.status,
      insurerId: made.insurerId ?? undefined,
      verdict: answers.verdict,
      verdictMeans: VERDICT_TEXT[answers.verdict].text,
      ...cut("reasons", reasonsForChat(answers), limit),
      notes: answers.fixedNotes.map(({ name, note }) => ({ name, text: FIXED_NOTE_TEXT[note] })),
      ...cut("stoppedBy", blockers.map((blocker) => said(blockerText(blocker, wordRules, data.questionTexts, "ruleId" in blocker && blocker.ruleId !== null ? isHeld(blocker.ruleId) : undefined))), Math.max(limit, 5)),
      refused: made.test.refused ?? undefined,
      agentValuesNeeded: questions.length > 0 ? questions : undefined,
      rulesThatFireWithAction: tally(firedRules(made).flatMap(actionTypesOf)),
      ...cutRules("rulesThatFire", firedRules(made).map(line), limit),
      ...cutRules("rulesNotEvaluated", openRules(made).map(({ rule, reason }) => ({ id: rule.ruleId, reason: hasHeldPart(rule) ? HELD : said(reason) })), limit),
      ...cut("setBySearch", steered, Math.max(limit, 5)),
      answerCount: answers.answers.length,
      answers: isWhole ? answers.answers.map(({ questionName, value }) => answerOf(questionName, value)) : undefined,
    };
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
  run: onOpenScheme(UNABLE, async ({ set, from, ...args }, { environment, scheme, hide = false }, { reads, work }) => {
    const read = await readGenerator(scheme, reads, work.stopped);
    if (!read.ok) return failed(`${UNABLE} ${read.what}`, read.failure);
    const { data } = read;
    const request: SetRequest = { ...args, instructions: "", today: work.today(), only: set };
    const problem = requestProblem(request, data);
    if (problem !== null) return refused(problem, "Could not use the request for answer sets");
    const { sets, stopped } = await makeSets(data, scheme, environment, request, work);
    if (stopped) return failed("The work stopped.", { kind: "stopped" });

    const { absent, noRuleLeft } = questionsNotInSet(data, args.outcome, sets);
    const answer = (list: unknown[], note: string) =>
      ({
        state: "done",
        text: sourceText({ source: "made-up answer sets for the open scheme", environment, scheme, from: "the answer generator of Assist, with names from the scheme", note: `${note} ${absent.length > 0 ? `${NOT_IN_SET} ${noRuleLeft ? `${NO_RULE_LEFT} ` : ""}` : ""}${NOTE} ${hide && data.lookups.size > 0 ? `${ROWS_WITHHELD} ` : ""}${data.notRead.join(" ")}`.trim(), data: { ...(absent.length > 0 ? cut("questionsNotInSet", absent, MAX_NOT_IN_SET) : {}), sets: list } }),
        line: `Made ${counted(sets.length, "made-up answer set")}: ${countText(sets)}. ${verdictCounts(sets)}${absent.length > 0 ? `. The rules test ${counted(absent.length, "question")} that the set does not have` : ""}`,
        // The generator reads no case and no client. With real data, an answer can be a row of a lookup, so the result leaves the
        // conversation after a change to "Hide personal data".
        personal: { complete: hide || data.lookups.size === 0 },
      }) as const;

    const words = setsOf(data, hide);
    const sizeOf = (list: unknown) => JSON.stringify(list).length;
    const whole = sets.map((made) => words(made, true, LIST_LIMITS[0]));
    const isCut = (limit: number) => sets.some((made) => firedRules(made).length > limit || openRules(made).length > limit);
    if (sizeOf(whole) <= PAGE_CHARS && from === 1) return answer(whole, `The request is for ${counted(request.count, "set")}.`);
    // The most of the lists that fits the room.
    const fitted = (room: number) => {
      const limit = LIST_LIMITS.find((item) => sizeOf(sets.map((made) => words(made, false, item))) <= room) ?? 0;
      return { list: sets.map((made) => words(made, false, limit)), note: isCut(limit) ? ` ${LISTS_CUT}` : "" };
    };
    if (set === undefined) {
      const { list, note } = fitted(PAGE_CHARS);
      return answer(list, `The list is long, so it gives the count of the answers only. For the answers of one set, call the tool again with the same arguments and set.${note}`);
    }
    const page = pageFrom(whole[0]!.answers!, from, "answer");
    if (!page) return pastEnd(whole[0]!.answerCount);
    const { list, note } = fitted(LISTS_CHARS);
    return answer([{ ...list[0], answers: page.items }], page.note + note);
  }),
};
