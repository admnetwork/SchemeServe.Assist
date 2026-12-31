import { parseControlType } from "../../question-set/control-types";
import type { Question, QuestionSet, TableColumn } from "../../question-set/types";
import type { AddPart } from "../built-parts";
import type { CoverNeeds, PriceCovers, PricedQuestions } from "../ratings/priced-questions";
import { withConditions } from "../spec-conditions";
import { withFlags } from "../spec-required";
import type { AcceptedQuestion } from "../spec-suggest";
import { coverGate, nameOf, ruleName, type CoverGate } from "./cover-condition";
import { conditionsOf } from "./cover-shown";
import { eachAnswerShows, isCoverOfRating, isShownByRow, whenItMatters, type WhenItMatters } from "./page-questions";
import type { RuleSource } from "./record";

// The questions that a decline or a referral uses, and that the broker can leave empty (slice 18). A test of a rule is not true for an
// empty answer (waysOf in result.ts), so the decline or the referral then does not happen, and nobody sees that.
//
// Decision of Nic (2026-12-31): a suggested question that the person accepted becomes required when a built decline or referral uses it. The
// person can make it optional.
//
// The same applies to each other question of the pages (agreed by Nic on 2026-12-31), but only after the rating, when the caller gives limited:
// the questions that the specification asks of some clients only, and that always show (settingsOf in spec-compare.ts). Code does not force
// these, or the ones that the specification makes optional. They are in one group, and each one needs a choice of the person before the import,
// because nobody sees that a decline did not run. The first choice shows the question only when a rule needs it (whenItMatters). An answer that itself shows
// that the client wants a cover stays optional too, and its line says so (page-questions.ts).
//
// The same applies to a price (Nic's reason for a decline, taken over on 2026-12-31): with no answer, no rate or loading fits, and the price is
// too low. A question whose empty answer refers the case is not in this (priced-questions.ts).
//
// A question that the price of a cover needs is also required when it comes from the specification, but only for a client who takes the cover
// (cover-condition.ts). It stays optional when the specification says so. The person has the same switch. An empty number of a cover gives a
// premium of 0, and nobody sees that.
//
// The setting follows the rules each time, so it goes back when the last rule goes. Only the choice of the person stays. Core does not check a
// hidden question, so a condition needs no change.

// By the id of the suggestion, or by ofBuild for a question of the specification. No entry: the setting follows the rules.
export type RequiredChoice = "required" | "optional";
// when-it-matters: only for a question of the group with when. Without when, it is no choice.
// optional, with a list: the rules and the price that the person saw with the choice (optionalFor). A new one makes the choice void, because
// the person did not see what it does with an empty answer.
export type SettingChoice = RequiredChoice | "when-it-matters" | { optional: readonly string[] };
export type RequiredChoices = ReadonlyMap<string, SettingChoice>;
const OF_BUILD = "question:";
export const ofBuild = (name: string) => `${OF_BUILD}${name}`;
const nameOfChoice = (id: string) => (id.startsWith(OF_BUILD) ? id.slice(OF_BUILD.length) : undefined);
export type DecisionUse = "decline" | "price" | "refer";
// The choices with the new name of each question that got one. A choice about the new name wins.
export function followed(choices: RequiredChoices, names: ReadonlyMap<string, string>): RequiredChoices {
  const lastOf = (name: string, seen: readonly string[] = []): string => (names.has(name) && !seen.includes(name) ? lastOf(names.get(name)!, [...seen, name]) : name);
  const moved = [...choices].flatMap(([id, choice]) => {
    const name = nameOfChoice(id);
    return name === undefined || lastOf(name) === name ? [] : [[ofBuild(lastOf(name)), choice] as const];
  });
  if (moved.length === 0) return choices;
  return new Map([...moved, ...[...choices].filter(([id]) => {
    const name = nameOfChoice(id) ?? "";
    return lastOf(name) === name;
  })]);
}
// What an empty answer does.
const EFFECTS = ["rule", "total", "price", "refer"] as const;
export type EmptyEffect = (typeof EFFECTS)[number];

// - required, optional: the setting in the bundle. The person can change it.
// - table: a column of a TableControl. Core also checks its required columns when the table has no row, and it then refuses the quote.
// - can-be-empty: a column of a MultiPage that needs no item now. Core always checks the first row, so a first required column would refuse
//   each quote with no item. See table-can-be-empty in spec-compare.ts.
// why: only for a question that is optional and that the person did not choose.
// - specification: the specification says that it is optional.
// - everyone, condition, rule: Assist cannot ask it only of a client with the cover (CoverGate in cover-condition.ts). readBy has what reads it.
// isWithCover: a client without the cover does not see it.
// mustAnswer: it is required, and a client without the cover must answer it too. seen: only the clients that see it, because it, its table, or its page has a condition.
// shown: the same, for a question that is not about a cover.
// isCoverChoice: it is optional, because its answer shows that the client wants a cover. In the group, each answer shows another question, so it
// can mean that.
// optionalFor: the choice "optional" for the rules and the prices that read it now.
// totals: the rules with a total of the column. Assist gave the column the condition of the cover, so the total has only the items with it.
export type DecisionQuestion = { id: string; name: string; text: string; table: string | null; uses: DecisionUse[]; empty: EmptyEffect[]; state: RequiredChoice | "table" | "can-be-empty"; why?: "specification" | Extract<CoverGate, { kind: "none" }>["why"]; readBy?: string[]; isWithCover?: true; mustAnswer?: keyof typeof EACH_TEXT; totals?: string[]; isCoverChoice?: true; optionalFor?: SettingChoice };
// A question that code does not force.
// choice: absent when the person did not choose. It then blocks the import.
// when: the condition in words, when code can show the question only when a rule or a price needs it. It is then the first choice.
// isAssumed: when is the choice of a cover, and nothing proves that each rule needs it. The view says so.
// cannotRequire: Core would refuse each quote whose list has no item, so "required" is not a choice.
// onlyFor: the words of the specification that say which clients must answer it.
// blank: what does not happen with an empty answer. It names each rule.
export type GroupQuestion = DecisionQuestion & { choice?: RequiredChoice | "when-it-matters"; when?: string; isAssumed?: true; cannotRequire?: "table" | "can-be-empty"; onlyFor?: string; blank: string[] };
export type DecisionGroup = { toMake: number; questions: GroupQuestion[] };

const line = (one: string, more: string, why: string, end = "") => (texts: readonly string[]) =>
  `${texts.length === 1 ? `This ${one} is` : `These ${texts.length} ${one}s are`} ${more}, ${why} ${texts.length === 1 ? "it" : "each one"}: ${texts.join(", ")}.${end === "" ? "" : ` ${end}`}`;
export const EMPTY_TEXT: Readonly<Record<EmptyEffect, string>> = {
  rule: "An empty answer does not start the rule.",
  total: "An empty answer counts as 0 in the total.",
  price: "With an empty answer, that part of the price is missing.",
  refer: "An empty answer refers the case.",
};
export const EACH_TEXT = {
  each: "Each client must answer it, also a client without the cover.",
  seen: "Each client who sees it must answer it, also a client without the cover.",
  shown: "Only a client who sees it must answer it.",
} as const;
export const TOTAL_TEXT = "The total of these rules counts only the items with the cover:";
const OPEN = "Choose if a client must answer";
// True for the reason of an open choice of the group, so that the page can go to its place.
export const isOpenChoice = (reason: string) => reason.startsWith(`${OPEN} `);
export const decisionQuestionsText = {
  required: line("suggested question", "required", "because a decline or a referral uses"),
  requiredForPrice: line("suggested question", "required", "because a price uses"),
  requiredForCover: line("question", "required when the client takes the cover", "because the price of the cover uses"),
  requiredOfEach: line("question", "required", "because the price of a cover uses", EACH_TEXT.each),
  requiredOfSeen: line("question", "required", "because the price of a cover uses", EACH_TEXT.seen),
  requiredOfPages: line("question", "required", "because a decline, a referral, or a price uses"),
  requiredWhen: line("question", "required, but only when a rule or a price needs the answer", "and Assist added a condition to"),
  optionalForCover: line("question", "optional", "because an answer shows that the client wants a cover, but a decline or a referral uses", "Nobody sees an empty answer."),
  totalWithCover: (texts: readonly string[]) => `${TOTAL_TEXT} ${texts.join(", ")}.`,
  shownWithCover: (texts: readonly string[]) => `Assist gave ${texts.length === 1 ? "this question" : `these ${texts.length} questions`} a condition, so that only a client who takes the cover sees ${texts.length === 1 ? "it" : "them"}: ${texts.join(", ")}.`,
  lost: (names: readonly string[]) => `You chose if ${names.length === 1 ? "this question is" : "these questions are"} required, but the build has no such question now: ${names.join(", ")}. Look at the setting of the question in its place.`,
  optional: line("question", "optional", "and a decline or a referral uses", EMPTY_TEXT.rule),
  optionalForEndorsement: line("question", "optional", "and a rule that adds an endorsement uses", EMPTY_TEXT.rule),
  optionalForTotal: line("question", "optional", "and a total in a decline or a referral uses", EMPTY_TEXT.total),
  optionalForPrice: line("question", "optional", "and a price uses", EMPTY_TEXT.price),
  open: (text: string, blank: readonly string[]) => `${OPEN} ${text}. ${blank.join(" ")}`,
} as const;
export const BLANK_TEXT = {
  rule: (kind: "decline" | "refer", names: readonly string[]) => `With no answer, ${names.length === 1 ? `this ${KIND[kind]} does` : `these ${KIND[kind]}s do`} not start: ${names.join(", ")}.`,
  total: (kind: "decline" | "refer", names: readonly string[]) => `With no answer, the value counts as 0 in the total of ${names.length === 1 ? `this ${KIND[kind]}` : `these ${KIND[kind]}s`}: ${names.join(", ")}.`,
  price: "With no answer, the case still gets a price, but without that part.",
} as const;
const KIND = { decline: "decline", refer: "referral" } as const;

// rules can have the warnings too, because a warning can read the sum of a cover.
// priced: the questions that a price uses. needs: the ones that the price of a cover needs. optional: the names of the questions that the
// specification says are optional. limited: by the name of a question, the words that say which clients must answer it. Without limited, each
// question of the pages keeps its setting, except the ones in needs. sections: the section that built each question. covers: the covers of each
// price. Absent before the rating, because the rating reads the set after the rules.
type Input = { set: QuestionSet; rules: readonly RuleSource[]; added: readonly AcceptedQuestion[]; choices: RequiredChoices; priced?: PricedQuestions; needs?: CoverNeeds; optional?: ReadonlySet<string>; limited?: ReadonlyMap<string, string>; sections?: ReadonlyMap<string, string>; covers?: PriceCovers };
type Decided = { set: QuestionSet; lines: DecisionQuestion[]; group?: DecisionGroup; reasons: string[]; lost: string[]; notes: string[] };
const NO_PRICES: PricedQuestions = new Map();
const NO_NEEDS: CoverNeeds = new Map();
const NO_COVERS: PriceCovers = { onlyWith: new Map(), covers: [] };
const NO_SECTIONS: ReadonlyMap<string, string> = new Map();
const NO_NAMES: ReadonlySet<string> = new Set();
type Field = { name: string; field: Question | TableColumn; table: Question | null };

const fieldsOf = (set: QuestionSet): Field[] =>
  set.questionPages.flatMap(({ questions }) => questions).flatMap((question): Field[] => [
    { name: question.formName ?? "", field: question, table: null },
    ...question.columns.map((column) => ({ name: `${question.formName ?? ""}_${column.formName ?? ""}`, field: column, table: question })),
  ]);

// An empty tick box is an answer, and SchemeServe calculates a total.
const canMissAnswer = ({ field }: Field) => !["CheckBox", "Total"].includes(parseControlType(field.controlType) ?? "");

type Used = { uses: ReadonlySet<DecisionUse>; empty: ReadonlySet<EmptyEffect> };
const NOT_USED: Used = { uses: new Set(), empty: new Set() };

// The questions that the rule tests, and that can have no answer. The count of the rows is never empty. A referral of the rating for no answer
// (empty-number.ts) needs the empty answer.
const testsOf = ({ rules }: RuleSource["result"]) =>
  rules.flat().flatMap(({ measure, question, column, operator, testValue }) => (measure === "row-count" || (operator === "Equal_To" && testValue === "") ? [] : [{ name: column === null ? question : `${question}_${column}`, effect: measure === "total" ? ("total" as const) : ("rule" as const) }]));

function usesOf(rules: readonly RuleSource[], priced: PricedQuestions, needs: CoverNeeds): Map<string, Used> {
  const found = new Map<string, Used>();
  const add = (name: string, use: DecisionUse, effect: EmptyEffect) => {
    const own = found.get(name) ?? NOT_USED;
    found.set(name, { uses: new Set([...own.uses, use]), empty: new Set([...own.empty, effect]) });
  };
  for (const { result } of rules) {
    const { kind } = result;
    if (kind !== "decline" && kind !== "refer") continue;
    for (const { name, effect } of testsOf(result)) add(name, kind, effect);
  }
  for (const name of priced.keys()) add(name, "price", "price");
  for (const name of needs.keys()) if (!priced.has(name)) add(name, "price", "refer");
  return found;
}

// What does not happen with an empty answer, with the name of each rule.
function blankOf(results: readonly RuleSource["result"][], name: string, isPriced: boolean): string[] {
  const texts = (["decline", "refer"] as const).flatMap((kind) =>
    (["rule", "total"] as const).flatMap((effect) => {
      const names = [...new Set(results.filter((one) => one.kind === kind && testsOf(one).some((test) => test.name === name && test.effect === effect)).map((one) => `"${ruleName(one).replace(/\.$/, "")}"`))];
      return names.length === 0 ? [] : [BLANK_TEXT[effect](kind, names)];
    }),
  );
  return [...texts, ...(isPriced ? [BLANK_TEXT.price] : [])];
}

export function decisionQuestions({ set, rules, added, choices, priced = NO_PRICES, needs = NO_NEEDS, optional = NO_NAMES, limited, sections: builtBy = NO_SECTIONS, covers = NO_COVERS }: Input): Decided {
  const used = usesOf(rules, priced, needs);
  const fields = fieldsOf(set);
  const byName = new Map(fields.map((one) => [one.name, one]));
  const conditional = new Set(set.questionPages.flatMap(({ questionTriggers }) => questionTriggers.map(({ targetQuestion }) => targetQuestion)));
  const needsItem = (table: Question) => fields.some((one) => one.table === table && one.field.required && !conditional.has(one.name));
  const results = rules.map(({ result }) => result);
  const gates = new Map([...needs].flatMap(([name, need]): [string, CoverGate][] => (byName.has(name) ? [[name, coverGate(set, name, need, results)]] : [])));
  const blockOf = (name: string) => {
    const gate = gates.get(name);
    return gate?.kind === "none" ? gate : undefined;
  };
  const hasGate = (name: string) => gates.has(name) && blockOf(name) === undefined;
  // With no answer in the row, the condition on a column of the same row is not true. So the first row of an empty table is no problem.
  const isInRow = (name: string, table: Question) => hasGate(name) && (needs.get(name)?.covers ?? []).every(({ question }) => question.startsWith(`${table.formName ?? ""}_`));
  const suggested = new Set(added.map(({ name }) => name));
  const isOfPages = (name: string) => limited !== undefined && !suggested.has(name) && !needs.has(name);
  const stateOf = ({ name, table }: Field, choice: RequiredChoice): DecisionQuestion["state"] => {
    if (table !== null && parseControlType(table.controlType) === "TableControl") return "table";
    if (table !== null && !needsItem(table) && !isInRow(name, table) && !(isOfPages(name) && isShownByRow(set, name, table))) return "can-be-empty";
    return choice;
  };
  const totalsOf = (name: string) => [...new Set(results.filter((result) => result.rules.flat().some((one) => one.measure === "total" && nameOf(one) === name)).map(ruleName))];
  const lineOf = (of: Pick<DecisionQuestion, "id" | "name" | "text" | "table">, state: DecisionQuestion["state"], why?: DecisionQuestion["why"]): DecisionQuestion => {
    const own = used.get(of.name);
    const readBy = blockOf(of.name)?.readBy;
    return {
      ...of,
      uses: [...(own?.uses ?? [])].sort(),
      empty: EFFECTS.filter((effect) => own?.empty.has(effect)),
      state,
      ...(limited === undefined ? {} : { optionalFor: { optional: readersOf(of.name) } }),
      ...(state === "optional" && why !== undefined ? { why } : {}),
      ...((state === "can-be-empty" || (state === "optional" && why === "rule")) && readBy !== undefined ? { readBy } : {}),
      ...(state === "required" && hasGate(of.name) ? { isWithCover: true } : {}),
      ...(state === "required" && blockOf(of.name) !== undefined ? { mustAnswer: conditionsOf(set, of.name).length > 0 ? "seen" : "each" } : {}),
      ...(state === "required" && gates.get(of.name)?.kind === "add" && totalsOf(of.name).length > 0 ? { totals: totalsOf(of.name) } : {}),
    };
  };
  // The rules and the price that read a question, by what they test. The words of a reason can change with a new read.
  const readersOf = (name: string) => [...new Set([...results.filter((one) => (one.kind === "decline" || one.kind === "refer") && testsOf(one).some((test) => test.name === name)).map(({ kind, rules: tests }) => JSON.stringify([kind, tests])), ...(priced.has(name) || needs.has(name) ? ["price"] : [])])];
  const settingOf = (id: string, name: string): RequiredChoice | undefined => {
    const choice = choices.get(id);
    if (typeof choice === "object") return limited === undefined || readersOf(name).every((one) => choice.optional.includes(one)) ? "optional" : undefined;
    // Before the rating, a condition of the group is not there, but the question is required for each client who needs it.
    return choice === "when-it-matters" ? (limited === undefined ? "required" : undefined) : choice;
  };
  const ofSuggestions = added.flatMap(({ id, name, text, table }): DecisionQuestion[] => {
    const [own, choice, found] = [used.get(name), settingOf(id, name), byName.get(name)];
    // A question with a choice keeps its line with no rule too, so that the person can undo the choice.
    if (found === undefined || !canMissAnswer(found) || (own === undefined && choice === undefined)) return [];
    const state = stateOf(found, choice ?? "required");
    if (own === undefined && state !== "required" && state !== "optional") return [];
    return [lineOf({ id, name, text, table }, state)];
  });
  // An empty answer that refers the case is no hidden result. An empty choice of a cover can mean that the client does not want it.
  const isHidden = (name: string) => limited !== undefined && (used.get(name)?.empty.has("rule") || used.get(name)?.empty.has("total") || priced.get(name) === "price");
  const ofCovers = fields.flatMap((one): DecisionQuestion[] => {
    const { name, field, table } = one;
    const need = needs.get(name);
    if (need === undefined || suggested.has(name) || field.required || !canMissAnswer(one)) return [];
    // Each client can answer a factor such as the region, so it gets no line when each client sees it. The hand over names it.
    if (!hasGate(name) && !need.isNumber) return [];
    // The person decides when an empty answer has a result that nobody sees, and Assist cannot require the answer with the cover.
    if (isHidden(name) && (!hasGate(name) || optional.has(name) || stateOf(one, "required") !== "required")) return [];
    const why = optional.has(name) ? "specification" : blockOf(name)?.why;
    const id = ofBuild(name);
    const choice = settingOf(id, name);
    const of = { id, name, text: field.text ?? field.formName ?? "", table: table === null ? null : (table.text ?? table.formName) };
    return [lineOf(of, stateOf(one, choice ?? (why === undefined ? "required" : "optional")), choice === undefined ? why : undefined)];
  });
  const ofCover = new Set(ofCovers.map(({ name }) => name));
  // The other questions of the pages that a decline, a referral, or a price reads.
  const asked = fields.filter((one) => isHidden(one.name) && !suggested.has(one.name) && !ofCover.has(one.name) && !one.field.required && canMissAnswer(one));
  const isShown = (name: string) => conditionsOf(set, name).length > 0;
  const onlyForOf = (name: string) => (isShown(name) ? undefined : limited?.get(name));
  // A question that no price reads, in the section of one cover only. It can be about that cover. A cover that the client takes for each item of
  // a list says nothing about a question outside that list.
  const tableOf = new Map(fields.map(({ name, table }) => [name, table?.formName ?? null]));
  const besideOf = (name: string) => {
    const section = builtBy.get(name);
    if (section === undefined || priced.has(name) || isShown(name) || covers.covers.some(({ questions }) => questions.includes(name))) return undefined;
    const found = new Map(covers.covers.filter(({ choice, questions }) => [null, tableOf.get(name)].includes(tableOf.get(choice.question) ?? null) && questions.some((one) => builtBy.get(one) === section)).map(({ choice }) => [JSON.stringify(choice), choice]));
    return found.size === 1 ? [...found.values()] : undefined;
  };
  // The referral of the rating for an empty number of a row fires for each row with no number (empty-number.ts). So the number can hide only with
  // the condition of the cover.
  const canHide = (name: string) => !needs.get(name)?.isNumber || hasGate(name);
  // The condition that each price and each rule needs, or undefined.
  const provenOf = (name: string, open: ReadonlySet<string>) => {
    const own = covers.onlyWith.get(name);
    return !canHide(name) || ((priced.has(name) || needs.has(name)) && own === undefined) ? undefined : whenItMatters({ set, name, results, open, covers: own });
  };
  const isPossible = (one: Field, found: WhenItMatters | undefined) => found !== undefined && (found.isInRow || stateOf(one, "required") === "required");
  const isOnlyWith = (one: Field) => covers.onlyWith.has(one.name) && !isShown(one.name);
  // The choice of a cover, when each rule reads only the answer that takes the cover, and no price reads it for another reason. An empty answer then gives the same result as "No": the
  // client does not get the cover, and no rule about it is necessary.
  const isSameAsNo = (name: string) => {
    const answers = covers.covers.filter(({ choice }) => choice.question === name).map(({ choice }) => choice.answer.toLowerCase());
    const tests = results.flatMap(({ rules: all }) => all.flat()).filter((one) => nameOf(one) === name && one.measure !== "row-count");
    return answers.length > 0 && priced.get(name) !== "price" && tests.every((one) => one.measure === "answer" && one.operator === "Equal_To" && answers.includes(one.testValue.toLowerCase()));
  };
  const mustDecide = (one: Field) => {
    const { name, field } = one;
    if (isCoverOfRating(name, field, priced)) return false;
    if (optional.has(name) || onlyForOf(name) !== undefined || eachAnswerShows(set, name, field, results) || besideOf(name) !== undefined || !canHide(name)) return true;
    return !isOnlyWith(one) && stateOf(one, "required") !== "required" && !isSameAsNo(name);
  };
  const openNames = new Set(asked.filter(mustDecide).map(({ name }) => name));
  // A question of a cover that Assist cannot ask only with the cover. It can control another question, so the search starts again.
  for (let more: Field[] = asked; more.length > 0; ) {
    more = asked.filter((one) => !openNames.has(one.name) && isOnlyWith(one) && !isCoverOfRating(one.name, one.field, priced) && !isPossible(one, provenOf(one.name, openNames)));
    for (const { name } of more) openNames.add(name);
  }
  const ofField = ({ name, field, table }: Field) => ({ id: ofBuild(name), name, text: field.text ?? field.formName ?? "", table: table === null ? null : (table.text ?? table.formName) });
  const addedWhen = new Map<string, WhenItMatters>();
  const ofPages = asked.filter(({ name }) => !openNames.has(name)).map((one): DecisionQuestion => {
    const { name, field } = one;
    const choice = settingOf(ofBuild(name), name);
    const isCoverChoice = choice === undefined && isCoverOfRating(name, field, priced);
    const withCover = isOnlyWith(one) && !isCoverOfRating(name, field, priced) ? provenOf(name, openNames) : undefined;
    const wanted = choice ?? (isCoverChoice ? "optional" : "required");
    const state = withCover === undefined ? stateOf(one, wanted) : wanted;
    const { mustAnswer, ...made } = lineOf(ofField(one), state);
    if (state !== "required") return { ...made, ...(isCoverChoice ? { isCoverChoice } : {}) };
    if (withCover === undefined) return { ...made, ...(mustAnswer !== undefined ? { mustAnswer } : isShown(name) && made.isWithCover === undefined ? { mustAnswer: "shown" as const } : {}) };
    addedWhen.set(name, withCover);
    const totals = totalsOf(name);
    return withCover.isOfCover ? { ...made, isWithCover: true, ...(totals.length === 0 ? {} : { totals }) } : { ...made, mustAnswer: "shown" };
  });
  const questions = asked.filter(({ name }) => openNames.has(name)).map((one): GroupQuestion => {
    const { name, field } = one;
    const proven = provenOf(name, openNames);
    const near = covers.onlyWith.get(name) ?? besideOf(name);
    const assumed = isPossible(one, proven) || near === undefined || !canHide(name) ? undefined : whenItMatters({ set, name, results, open: openNames, covers: near, isAlone: true });
    const when = [proven, assumed].find((found) => isPossible(one, found));
    const most = stateOf(one, "required");
    const given = choices.get(ofBuild(name));
    // "Optional" with no list is a choice that the person made before the question was in the group.
    const choice = given === "when-it-matters" ? (when === undefined ? undefined : given) : given === "required" ? (most === "required" ? given : undefined) : typeof given === "object" ? settingOf(ofBuild(name), name) : undefined;
    if (choice === "when-it-matters") addedWhen.set(name, when!);
    const isAsked = choice === "required" || choice === "when-it-matters";
    const { isWithCover: _isWithCover, mustAnswer, ...made } = lineOf(ofField(one), isAsked ? "required" : "optional");
    const onlyFor = onlyForOf(name);
    return {
      ...made,
      ...(choice === undefined ? {} : { choice }),
      ...(optional.has(name) ? { why: "specification" as const } : {}),
      ...(eachAnswerShows(set, name, field, results) ? { isCoverChoice: true as const } : {}),
      ...(isAsked && (choice === "when-it-matters" || isShown(name)) ? { mustAnswer: "shown" as const } : isAsked && mustAnswer !== undefined ? { mustAnswer } : {}),
      ...(when === undefined ? {} : { when: when.text, ...(when === assumed ? { isAssumed: true as const } : {}) }),
      ...(most === "table" || most === "can-be-empty" ? { cannotRequire: most } : {}),
      ...(onlyFor === undefined ? {} : { onlyFor }),
      blank: blankOf(results, name, priced.get(name) === "price"),
    };
  });
  const lines = [...ofSuggestions, ...ofCovers, ...ofPages];
  const group: DecisionGroup | undefined = questions.length === 0 ? undefined : { toMake: questions.filter(({ choice }) => choice === undefined).length, questions };

  const lost = [...choices.keys()].flatMap((id) => nameOfChoice(id) ?? []).filter((name) => !byName.has(name));
  const flags = new Map([...lines, ...questions].filter(({ state }) => state === "required").map(({ name }) => [name, true]));
  const textOf = ({ field, table }: Field) => `"${field.text ?? field.formName ?? ""}"${table === null ? "" : ` in "${table.text ?? table.formName ?? ""}"`}`;
  // An endorsement makes no question required, so only the hand over tells the person about the empty answer.
  const endorsed = new Set(rules.filter(({ result }) => result.kind === "endorsement-trigger").flatMap(({ result }) => testsOf(result)).map(({ name }) => name));
  const noteOf = (text: (texts: string[]) => string, isIn: (one: Field, own: Used) => boolean) => {
    const own = fields.filter((one) => canMissAnswer(one) && isIn(one, used.get(one.name) ?? NOT_USED));
    return own.length === 0 ? [] : [text(own.map(textOf))];
  };
  const sections = lines.flatMap(({ name, state }) => {
    const gate = gates.get(name);
    return state === "required" && gate?.kind === "add" ? [gate.section] : [];
  });
  // The questions of the pages that show only with a cover, by the decision of Assist.
  const ofLines = new Set(ofPages.map(({ name }) => name));
  const withCover = new Set([...addedWhen].flatMap(([name, { isOfCover }]) => (isOfCover && ofLines.has(name) ? [name] : [])));
  const conditioned = new Set([...withCover, ...sections.flatMap(({ conditions }) => conditions.map(({ target }) => target))]);
  const mustAnswer = new Map(ofCovers.map((one) => [one.name, one.mustAnswer]));
  const totals = [...new Set(lines.flatMap((one) => one.totals ?? []))];
  const isMade = ({ name }: Field) => flags.has(name);
  const pages = new Set([...ofPages, ...questions].map(({ name }) => name));
  const coverChoices = new Set(ofPages.filter((one) => one.isCoverChoice).map(({ name }) => name));
  // Such a question has its own note.
  const isOpen = ({ name, field }: Field) => !flags.has(name) && !field.required && !coverChoices.has(name);
  // An empty choice or sum of a cover in the specification can mean that the client does not want the cover, so it is no doubt.
  const isPrice = ({ name }: Field) => priced.get(name) === "price" || (priced.has(name) && suggested.has(name));
  return {
    set: flags.size === 0 ? set : withFlags(withConditions(set, [...sections, ...[...addedWhen.values()].map(({ section }) => section)]), flags),
    lines,
    ...(group === undefined ? {} : { group }),
    reasons: questions.filter(({ choice }) => choice === undefined).map(({ name, blank }) => decisionQuestionsText.open(textOf(byName.get(name)!), blank)),
    lost,
    notes: [
      ...(lost.length === 0 ? [] : [decisionQuestionsText.lost(lost)]),
      ...noteOf(decisionQuestionsText.required, (one, { uses }) => isMade(one) && suggested.has(one.name) && (uses.has("decline") || uses.has("refer"))),
      ...noteOf(decisionQuestionsText.requiredForPrice, (one) => isMade(one) && suggested.has(one.name) && (isPrice(one) || needs.has(one.name))),
      ...noteOf(decisionQuestionsText.requiredForCover, (one) => isMade(one) && !suggested.has(one.name) && (pages.has(one.name) ? withCover.has(one.name) : hasGate(one.name))),
      ...noteOf(decisionQuestionsText.requiredOfEach, (one) => mustAnswer.get(one.name) === "each"),
      ...noteOf(decisionQuestionsText.requiredOfSeen, (one) => mustAnswer.get(one.name) === "seen"),
      ...noteOf(decisionQuestionsText.requiredOfPages, (one) => isMade(one) && pages.has(one.name) && !addedWhen.has(one.name)),
      ...noteOf(decisionQuestionsText.requiredWhen, ({ name }) => addedWhen.has(name) && !withCover.has(name)),
      ...noteOf(decisionQuestionsText.optionalForCover, ({ name }) => coverChoices.has(name)),
      ...noteOf(decisionQuestionsText.shownWithCover, ({ name }) => conditioned.has(name)),
      ...(totals.length === 0 ? [] : [decisionQuestionsText.totalWithCover(totals.map((one) => `"${one.replace(/\.$/, "")}"`))]),
      ...noteOf(decisionQuestionsText.optional, (one, { empty }) => isOpen(one) && empty.has("rule")),
      ...noteOf(decisionQuestionsText.optionalForEndorsement, (one, { empty }) => isOpen(one) && endorsed.has(one.name) && [...empty].every((effect) => effect === "refer")),
      ...noteOf(decisionQuestionsText.optionalForTotal, (one, { empty }) => isOpen(one) && empty.has("total")),
      ...noteOf(decisionQuestionsText.optionalForPrice, (one) => isOpen(one) && isPrice(one)),
    ],
  };
}

// The last step, after the rating. rules has the rules of the specification and the referrals of the rating. The rating never reads this set, so
// a question cannot take away the reason that made it required, and no new call starts. The notes are here only, so each one has all the
// questions. A question that the rules of the specification use is already required in the set of the rating (rulesParts).
export function settledPart(part: AddPart, input: Omit<Input, "set">): AddPart {
  return (build) => {
    const made = part(build);
    const { set, notes, reasons } = decisionQuestions({ ...input, set: made.set ?? build.set });
    return { ...made, set, ...(reasons.length === 0 ? {} : { reasons: [...(made.reasons ?? []), ...reasons] }), notes: [...(made.notes ?? []), ...notes] };
  };
}
