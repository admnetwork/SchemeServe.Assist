import { NO_RULE_CONTROL_SHORT } from "../../change/can-build";
import { runRuleChecks, warningsOnRules, type RuleWarning } from "../../checks/rules/run-rule-checks";
import { insurerLabel, scopeGroupText } from "../../rules/insurer-label";
import { ALL_CONDITIONS, NO_DELETED_MARKER } from "../../rules/readings";
import { isAnyInsurer, rulesInRunOrder } from "../../rules/run-order";
import type { Rule, RuleAction, RuleCondition, RuleParameter } from "../../rules/types";
import { actionWords, conditionSubject, conditionWords, ruleSummary, wordsText, type Words } from "../../rules/words";
import { groupsOf, pageFrom, tally, WHOLE_LIST_CHARS } from "../index-text";
import { sourceText } from "../source-text";
import type { ChatTool, SchemeRules } from "../tool";
import { safeRule, WITHHELD_NOTE, type SafeRule } from "../withheld";
import { failed, FROM_SCHEMA, idSchema, needsScheme, NO_VERSION, numberArgs, onOpenScheme, pastEnd, readLine, refused } from "./common";

// The tool that reads the rules of the open scheme (slice 13 Task 13). It uses the load and the words of the rules view.

const UNREADABLE = "Assist could not read the rules.";
const SOURCE = "the rules of the open scheme";

// The kinds of fields that no result has, as the note names them.
export const RULE_LEFT_OUT = { ids: "the internal ids of the conditions, actions, parameters, and types" } as const;

type Use = "shown" | keyof typeof RULE_LEFT_OUT;

// The use of each field of a rule. A field that is new in the types does not compile here, and a test checks that each
// "shown" field is in the result.
export const RULE_USE = {
  rule: {
    ...{ ruleId: "shown", insurerId: "shown", enabled: "shown", priority: "shown", caseRecordType: "shown", caseRecordStatus: "shown", conditions: "shown", actions: "shown" },
    ...{ schemeId: "ids", masterAccountId: "ids" },
  } satisfies Record<keyof Rule, Use>,
  // The type id shows only for a type with no name, as in the rules view.
  condition: { conditionTypeName: "shown", operator: "shown", testValue: "shown", parameters: "shown", conditionId: "ids", conditionTypeId: "ids" } satisfies Record<keyof RuleCondition, Use>,
  action: { actionTypeName: "shown", parameters: "shown", actionId: "ids", actionTypeId: "ids" } satisfies Record<keyof RuleAction, Use>,
  parameter: { name: "shown", value: "shown", parameterValueId: "ids" } satisfies Record<keyof RuleParameter, Use>,
} as const;

const textOf = (words: Words | null): string | undefined => (words === null ? undefined : wordsText(words));

export function scopeOf(rule: Rule, { insurerNames }: Pick<SchemeRules, "insurerNames">) {
  return { insurer: insurerLabel(rule.insurerId, insurerNames), recordType: rule.caseRecordType, status: rule.caseRecordStatus, priority: rule.priority, on: rule.enabled };
}

// The one line of a rule. The words of a rule with a part that code held back would not be the whole rule.
export function ruleLine({ rule, withheld }: SafeRule, { questionTexts }: Pick<SchemeRules, "questionTexts">): string | undefined {
  return withheld.size > 0 ? undefined : textOf(ruleSummary(rule, questionTexts));
}

function indexItem(safe: SafeRule, data: SchemeRules) {
  const summary = ruleLine(safe, data);
  const words = safe.withheld.size > 0 ? { withheld: true } : summary === undefined ? { noWords: true } : { summary };
  return { id: safe.rule.ruleId, ...words, ...scopeOf(safe.rule, data) };
}

function onOff(group: readonly Rule[]) {
  const on = group.filter(({ enabled }) => enabled).length;
  return { rules: group.length, on, off: group.length - on };
}

export const actionTypesOf = ({ actions }: Rule): string[] => [...new Set(actions.map((item) => item.actionTypeName ?? `Type ${item.actionTypeId}`))];

// A rule counts one time for each type of action that it has.
function byAction(group: readonly Rule[]) {
  const names = Object.keys(tally(group.flatMap(actionTypesOf)));
  return Object.fromEntries(names.map((name) => [name, onOff(group.filter((rule) => actionTypesOf(rule).includes(name)))]));
}

// The different endorsements that the rules include, with the first and the last code in the order of the text. EndorsementValue splits on
// "," and "/", as in bundle/rules.ts. A part that code holds back gives no code.
function includedEndorsements(group: readonly Rule[]): { different: number; first: string; last: string } | undefined {
  const includes = group.filter(({ actions }) => actions.some(({ actionTypeName }) => actionTypeName === "Include Endorsement"));
  const values = includes.flatMap((rule) => safeRule(rule).rule.actions.flatMap(({ actionTypeName, parameters }) => (actionTypeName === "Include Endorsement" ? parameters.flatMap(({ name, value }) => (name === "EndorsementValue" ? [value ?? ""] : [])) : [])));
  const codes = [...new Set(values.flatMap((value) => value.split(/[,/]/)).map((code) => code.trim()).filter((code) => code !== ""))].sort();
  return codes.length === 0 ? undefined : { different: codes.length, first: codes[0]!, last: codes.at(-1)! };
}

function byRecordType(group: readonly Rule[]) {
  const typeOf = ({ caseRecordType }: Rule) => caseRecordType ?? "no record type";
  return Object.fromEntries(Object.keys(tally(group.map(typeOf))).map((type) => [type, onOff(group.filter((rule) => typeOf(rule) === type))]));
}

function countsOf(group: readonly Rule[]) {
  return {
    ...onOff(group),
    rulesWithAction: byAction(group),
    includedEndorsements: includedEndorsements(group),
    recordType: byRecordType(group),
    status: tally(group.map(({ caseRecordStatus }) => caseRecordStatus ?? "no status")),
  };
}

// The most questions of an insurer, values of a question, and characters of a value in tests. chars is for the tests of all insurers: each later
// model call of the conversation sends the result again.
const TESTS_MOST = { questions: 8, values: 8, value: 40, chars: 20_000 } as const;

// The condition types that compare the answer to a question that they name. Other types name a question too, but compare a count of rows, a
// number of years, or a column that has only an index.
const COMPARES_ANSWER: ReadonlySet<string | null> = new Set(["Get Answer", "Get Multipage Child (by name)", "Get Table Column (by name)"]);

// The question whose answer a condition compares, or undefined. A column has the name of its table before it.
function questionOf(condition: RuleCondition): string | undefined {
  // No subject: a name is missing, or the condition has a parameter that Assist cannot read.
  if (!COMPARES_ANSWER.has(condition.conditionTypeName) || conditionSubject(condition, new Map()) === null) return undefined;
  const valuesOf = (wanted: string) => condition.parameters.flatMap(({ name, value }) => (name === wanted && value !== null && value.trim() !== "" ? [value] : [])).slice(0, 1);
  return [...valuesOf("QuestionName"), ...valuesOf("ColumnName")].join("_");
}

const HELD_BACK = Symbol("held back");

const mostFirst = <Item extends { ids: ReadonlySet<number> }>(items: Iterable<Item>): Item[] => [...items].sort((a, b) => b.ids.size - a.ids.size);

// The questions and the values that the rules of a group test, for the rules that are on. ids has the rules, so a rule counts one time.
function testsOf(group: readonly Rule[], choices: SchemeRules["choiceQuestions"]) {
  type Value = { text: string; isShown: boolean; ids: Set<number> };
  const questions = new Map<string, { question: string; ids: Set<number>; values: Map<string | symbol, Value> }>();
  const others = new Set<number>();
  for (const { rule, withheld } of group.filter(({ enabled }) => enabled).map((item) => safeRule(item, choices))) {
    for (const condition of rule.conditions) {
      const question = questionOf(condition);
      if (question === undefined) {
        others.add(rule.ruleId);
        continue;
      }
      const { operator, testValue } = condition;
      const name = operator.known ? operator.name : operator.text;
      const value = testValue === null || testValue.trim() === "" ? "(empty)" : testValue;
      const text = name === "Equal_To" ? value : `${name} ${value}`;
      const entry = questions.get(question) ?? { question, ids: new Set(), values: new Map<string | symbol, Value>() };
      // A value that code held back is empty here. So it has its own key, which no text of a record can have.
      const isHeld = withheld.has(condition);
      const key = isHeld ? HELD_BACK : text;
      const found = entry.values.get(key) ?? { text, isShown: value.length <= TESTS_MOST.value && !isHeld, ids: new Set() };
      questions.set(question, entry);
      entry.values.set(key, found);
      entry.ids.add(rule.ruleId);
      found.ids.add(rule.ruleId);
    }
  }
  const tests = mostFirst(questions.values()).slice(0, TESTS_MOST.questions).map(({ question, values }) => {
    const shown = mostFirst(values.values()).filter(({ isShown }) => isShown).slice(0, TESTS_MOST.values);
    return { question, values: Object.fromEntries(shown.map(({ text, ids }) => [text, ids.size])), ...(values.size > shown.length ? { valuesNotShown: values.size - shown.length } : {}) };
  });
  return {
    tests,
    ...(questions.size > tests.length ? { questionsNotShown: questions.size - tests.length } : {}),
    ...(others.size > 0 ? { otherConditions: others.size } : {}),
  };
}

// The counts of read_rules: those of ruleCounts, and what the rules of each insurer test.
function indexCounts(data: SchemeRules) {
  const counts = ruleCounts(data);
  let size = 0;
  const insurers = counts.insurers.map((item) => {
    if (item.rules === 0) return item;
    const found = testsOf(data.rules.filter(({ insurerId }) => insurerId === (item.id ?? 0)), data.choiceQuestions);
    const length = JSON.stringify(found).length;
    if (size + length > TESTS_MOST.chars) return { ...item, testsNotShown: true };
    size += length;
    return { ...item, ...found };
  });
  return { ...counts, insurers };
}

// The counts of the whole list, and of each insurer. A model that counts a long list makes errors, so code counts. An
// insurer of the scheme with no rule is in the counts too, because the list of rules does not name it.
export function ruleCounts({ rules, insurerNames, checkSources }: Pick<SchemeRules, "rules" | "insurerNames" | "checkSources">) {
  // By the id: two insurers can have the same name.
  const byInsurer = groupsOf(rules, (rule) => String(rule.insurerId)).map(([, group]) => ({ id: group[0]!.insurerId, group }));
  const nameOf = (id: number) => ({ insurer: insurerLabel(id, insurerNames), ...(id === 0 ? {} : { id }) });
  const withRules = new Set(rules.map(({ insurerId }) => insurerId));
  const empty = [...new Set(checkSources.insurerIds ?? [])].filter((id) => id !== 0 && !withRules.has(id));
  return {
    all: countsOf(rules),
    insurers: [...byInsurer.map(({ id, group }) => ({ ...nameOf(id), ...countsOf(group) })), ...empty.map((id) => ({ ...nameOf(id), rules: 0 }))],
    insurersWithNoOwnRule: checkSources.insurerIds ? empty.length : "not known",
  };
}

const isFilled = ({ value }: RuleParameter): boolean => value !== null && value.trim() !== "";

// The parts of a condition or an action. A part that code held back has no words, because they would leave it out.
function partOf(item: RuleCondition | RuleAction, type: string, words: Words | null, { withheld }: SafeRule) {
  const parameters = item.parameters.filter(isFilled).map(({ name, value }) => ({ name, value }));
  const held = withheld.has(item);
  return {
    type,
    words: held ? undefined : textOf(words),
    noWords: words === null && !held ? true : undefined,
    parameters: parameters.length > 0 ? parameters : undefined,
    withheld: held || undefined,
  };
}

// Each condition and action of a rule. The scheme facts use it too (slice 13 Task 30).
export function rulePartsOf(safe: SafeRule, { questionTexts }: Pick<SchemeRules, "questionTexts">) {
  const { rule } = safe;
  return {
    conditions: rule.conditions.map((item) => ({
      ...partOf(item, item.conditionTypeName ?? `Type ${item.conditionTypeId}`, conditionWords(item, questionTexts), safe),
      operator: item.operator.known ? item.operator.name : item.operator.text,
      testValue: item.testValue ?? undefined,
    })),
    actions: rule.actions.map((item) => partOf(item, item.actionTypeName ?? `Type ${item.actionTypeId}`, actionWords(item, questionTexts), safe)),
  };
}

function runOf(rule: Rule, { rules, insurerNames }: SchemeRules) {
  if (!rule.enabled || rule.caseRecordStatus === null) return undefined;
  const order = rulesInRunOrder(rules, rule.caseRecordStatus, { runs: (other) => other.enabled });
  const item = order.find((other) => other.rule.ruleId === rule.ruleId);
  if (!item || item.position === null) return undefined;
  return {
    position: item.position,
    of: order.filter(({ position }) => position !== null).length,
    group: scopeGroupText(item, insurerNames),
    tieWith: item.tieWith.length > 0 ? item.tieWith : undefined,
  };
}

function warningOf({ title, finding }: RuleWarning) {
  return { title, message: finding.message };
}

function oneRule(safe: SafeRule, data: SchemeRules) {
  const { rule } = safe;
  const { checkSources, insurerNames, rules } = data;
  return {
    ...indexItem(safe, data),
    ...rulePartsOf(safe, data),
    run: runOf(rule, data),
    warnings: (warningsOnRules(runRuleChecks({ ...checkSources, insurerNames, rules })).get(rule.ruleId) ?? []).map(warningOf),
  };
}

const NO_WORDS = "noWords is true where code has no words for the rule or the part. Do not guess what it does. Give its type and its parameters.";

// The rules engine is not in Core, so this is the reading of Assist (RULES_THAT_APPLY and ANY_INSURER in rules/readings.ts).
export const ANY_INSURER_NOTE = 'A rule for "Any insurer" also runs for each named insurer. So an insurer with 0 rules of its own can still get these rules.';
// The reading RULES_THAT_APPLY in rules/readings.ts.
const RECORD_TYPE_NOTE = "A rule with the record type All runs for each record type, also for a renewal and an adjustment. The status Quotation is a stage of a case of each record type, and does not mean new business only.";
// How to read the counts of the rules.
export const COUNTS_NOTE = `${RECORD_TYPE_NOTE} rulesWithAction has the rules with each action, and recordType those of each record type. status also counts the rules that are off. A rule that is off does not run, so use on for what happens to a case. includedEndorsements has the different endorsements that these rules include, on or off, with the first and the last code.`;

const TESTS_NOTE = "tests has the questions in the conditions of the own rules of the insurer that are on. values has each tested value with the count of these rules, and an operator only when it is not Equal_To. questionsNotShown and valuesNotShown count what is left out, and testsNotShown is true for an insurer with no list. The held-back values of a question count as one in valuesNotShown. otherConditions counts the rules with a condition that compares no answer by its name, such as a formula or a count of rows. Make no other count from these. Say that two insurers have the same rules only after compare_insurers.";

const INDEX_NOTE = [
  "counts is about each rule of the scheme, also the rules that are not on this page. Code counted them. Give a number or a range only from counts, and do not count the list yourself. For the number of rules with a condition, call search_scheme with the text of the condition: code counts them. counts.insurers also has each insurer of the scheme with no rule of its own. Name such an insurer when you describe the insurers.",
  COUNTS_NOTE,
  TESTS_NOTE,
  "withheld is true for a rule with a part that code held back. The part can hold a password or a key, or Assist does not know its type. The list has no words for the rule. Read the rule by its id for its other parts.",
  "The order is not the run order.",
  "The words leave out the reason of a Refer or a Decline. The list also leaves out the parameters, the place in the run order, and the warnings. Read one rule by its id for them.",
  NO_WORDS,
  NO_RULE_CONTROL_SHORT,
].join(" ");

const RULE_NOTE = [
  `Assumption of Assist: ${ALL_CONDITIONS.reading}`,
  NO_DELETED_MARKER.reading,
  RECORD_TYPE_NOTE,
  "run is the place of the rule among the rules that are switched on at its status, as Assist reads the order. A rule that is switched off does not run.",
  "A parameter with no value is not in the list.",
  NO_WORDS,
  WITHHELD_NOTE,
  NO_RULE_CONTROL_SHORT,
  `The result leaves out ${Object.values(RULE_LEFT_OUT).join("; ")}.`,
].join(" ");

// What each result says about the data: the count of SchemeServe, the version, and each part that was not read.
// Core lists only the rules of the master account of the person (RulesApi/DAL/RulesDb.cs:181), as it does for the ratings.
export const NO_RULES = "SchemeServe gives an empty list of rules also for a scheme of another master account. So do not say that the scheme has no rule.";

export function rulesNote({ total, notRead }: SchemeRules): string {
  return [
    `SchemeServe gave ${total === 1 ? "1 rule" : `${total} rules`} for this scheme.`,
    ...(total === 0 ? [NO_RULES] : []),
    ...(notRead.length > 0 ? [`Assist did not read these parts: ${notRead.join(" ")}`] : []),
  ].join(" ");
}

export const RULES_VERSION = `${NO_VERSION("rules")} The question texts come from the Published question set.`;

const parts = ({ notRead }: SchemeRules): string => (notRead.length > 0 ? ", and some parts were not read" : "");

export const readRules: ChatTool<{ ruleId?: number; from?: number }> = {
  name: "read_rules",
  class: "read",
  source: "scheme",
  description:
    "Read the rules of the open scheme. With no argument, it gives each rule in one line of words, with its id and its scope. With ruleId, it gives one rule: each condition and action in words, the reason of a referral, the run order, and the warnings. To find a rule about a subject, use search_scheme first.",
  help: "Reads the rules of the open scheme, or one rule with its conditions in words.",
  schema: {
    type: "object",
    properties: { ruleId: idSchema("The id of one rule."), from: FROM_SCHEMA },
    required: [],
    additionalProperties: false,
  },
  parse(value) {
    const read = numberArgs(value, ["ruleId", "from"]);
    if (read.ok && read.args.ruleId !== undefined && read.args.from !== undefined) return { ok: false, issues: [{ path: "$.from", message: "expected no from with ruleId" }] };
    return read;
  },
  blocked: needsScheme,
  run: onOpenScheme(UNREADABLE, async ({ ruleId, from = 1 }, { environment, scheme }, { reads }) => {
    const read = await reads.loadRules(scheme.schemeId);
    if (!read.ok) return failed(UNREADABLE, read);
    const { data } = read;

    if (ruleId !== undefined) {
      const rule = data.rules.find((item) => item.ruleId === ruleId);
      if (!rule) {
        const unread = data.problems.some((problem) => problem.ruleId === ruleId);
        const reason = unread ? "SchemeServe has this rule, but Assist could not read its fields." : "The open scheme has no rule with this id that Assist can read. Use read_rules with no argument to find the id.";
        return refused(reason, unread ? `Could not read rule ${ruleId}` : `Found no rule ${ruleId} in the open scheme`);
      }
      return {
        state: "done",
        text: sourceText({ source: SOURCE, environment, scheme, note: `One rule. ${rulesNote(data)} ${RULES_VERSION} ${RULE_NOTE}`, data: { rule: oneRule(safeRule(rule, data.choiceQuestions), data) } }),
        line: `Read rule ${ruleId}${parts(data)}`,
      };
    }

    const page = pageFrom(data.rules.map((rule) => indexItem(safeRule(rule, data.choiceQuestions), data)), from, "rule", undefined, WHOLE_LIST_CHARS);
    if (!page) return pastEnd(data.rules.length);
    return {
      state: "done",
      text: sourceText({ source: SOURCE, environment, scheme, note: `${rulesNote(data)} ${page.note} ${RULES_VERSION} ${INDEX_NOTE}${data.rules.some(isAnyInsurer) ? ` ${ANY_INSURER_NOTE}` : ""}`, data: { counts: indexCounts(data), rules: page.items } }),
      line: `${readLine(page, "rule")}${parts(data)}`,
    };
  }),
};
