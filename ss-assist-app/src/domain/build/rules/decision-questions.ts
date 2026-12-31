import { parseControlType } from "../../question-set/control-types";
import type { Question, QuestionSet, TableColumn } from "../../question-set/types";
import type { AddPart } from "../built-parts";
import type { CoverNeeds, PricedQuestions } from "../ratings/priced-questions";
import { withConditions, type ConditionsOfSection } from "../spec-conditions";
import { withFlags } from "../spec-required";
import type { AcceptedQuestion } from "../spec-suggest";
import { coverGate, nameOf, ruleName, type CoverGate } from "./cover-condition";
import { conditionsOf } from "./cover-shown";
import { isShownByRow, showsCoverWanted, whenItMatters } from "./page-questions";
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
export type SettingChoice = RequiredChoice | "when-it-matters";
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
// isCoverChoice: it is optional, because its answer shows that the client wants a cover.
// totals: the rules with a total of the column. Assist gave the column the condition of the cover, so the total has only the items with it.
export type DecisionQuestion = { id: string; name: string; text: string; table: string | null; uses: DecisionUse[]; empty: EmptyEffect[]; state: RequiredChoice | "table" | "can-be-empty"; why?: "specification" | Extract<CoverGate, { kind: "none" }>["why"]; readBy?: string[]; isWithCover?: true; mustAnswer?: keyof typeof EACH_TEXT; totals?: string[]; isCoverChoice?: true };
// A question that code does not force.
// choice: absent when the person did not choose. It then blocks the import.
// when: the condition in words, when code can show the question only when a rule needs it. It is then the first choice.
// onlyFor: the words of the specification that say which clients must answer it.
// blank: what does not happen with an empty answer. It names each rule.
export type GroupQuestion = DecisionQuestion & { choice?: SettingChoice; when?: string; onlyFor?: string; blank: string[] };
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
  requiredWhen: line("question", "required, and it shows only when a rule needs it", "because you chose this for"),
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
// question of the pages keeps its setting, except the ones in needs. Absent before the rating, because the rating reads the set after the rules.
type Input = { set: QuestionSet; rules: readonly RuleSource[]; added: readonly AcceptedQuestion[]; choices: RequiredChoices; priced?: PricedQuestions; needs?: CoverNeeds; optional?: ReadonlySet<string>; limited?: ReadonlyMap<string, string> };
type Decided = { set: QuestionSet; lines: DecisionQuestion[]; group?: DecisionGroup; reasons: string[]; lost: string[]; notes: string[] };
const NO_PRICES: PricedQuestions = new Map();
const NO_NEEDS: CoverNeeds = new Map();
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

export function decisionQuestions({ set, rules, added, choices, priced = NO_PRICES, needs = NO_NEEDS, optional = NO_NAMES, limited }: Input): Decided {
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
      ...(state === "optional" && why !== undefined ? { why } : {}),
      ...((state === "can-be-empty" || (state === "optional" && why === "rule")) && readBy !== undefined ? { readBy } : {}),
      ...(state === "required" && hasGate(of.name) ? { isWithCover: true } : {}),
      ...(state === "required" && blockOf(of.name) !== undefined ? { mustAnswer: conditionsOf(set, of.name).length > 0 ? "seen" : "each" } : {}),
      ...(state === "required" && gates.get(of.name)?.kind === "add" && totalsOf(of.name).length > 0 ? { totals: totalsOf(of.name) } : {}),
    };
  };
  const settingOf = (id: string): RequiredChoice | undefined => {
    const choice = choices.get(id);
    return choice === "when-it-matters" ? undefined : choice;
  };
  const ofSuggestions = added.flatMap(({ id, name, text, table }): DecisionQuestion[] => {
    const [own, choice, found] = [used.get(name), settingOf(id), byName.get(name)];
    // A question with a choice keeps its line with no rule too, so that the person can undo the choice.
    if (found === undefined || !canMissAnswer(found) || (own === undefined && choice === undefined)) return [];
    const state = stateOf(found, choice ?? "required");
    if (own === undefined && state !== "required" && state !== "optional") return [];
    return [lineOf({ id, name, text, table }, state)];
  });
  const ofCovers = fields.flatMap((one): DecisionQuestion[] => {
    const { name, field, table } = one;
    const need = needs.get(name);
    if (need === undefined || suggested.has(name) || field.required || !canMissAnswer(one)) return [];
    // Each client can answer a factor such as the region, so it gets no line when each client sees it. The hand over names it.
    if (!hasGate(name) && !need.isNumber) return [];
    const why = optional.has(name) ? "specification" : blockOf(name)?.why;
    const id = ofBuild(name);
    const choice = settingOf(id);
    const of = { id, name, text: field.text ?? field.formName ?? "", table: table === null ? null : (table.text ?? table.formName) };
    return [lineOf(of, stateOf(one, choice ?? (why === undefined ? "required" : "optional")), choice === undefined ? why : undefined)];
  });
  const ofCover = new Set(ofCovers.map(({ name }) => name));
  const inGroup: { one: Field; made: DecisionQuestion; onlyFor?: string }[] = [];
  const ofPages = limited === undefined ? [] : fields.flatMap((one): DecisionQuestion[] => {
    const { name, field, table } = one;
    const own = used.get(name);
    if (own === undefined || suggested.has(name) || ofCover.has(name) || field.required || !canMissAnswer(one)) return [];
    const isOfRule = own.empty.has("rule") || own.empty.has("total");
    // An empty answer that refers the case is no hidden result. An empty choice of a cover can mean that the client does not want it.
    if (!isOfRule && priced.get(name) !== "price") return [];
    const id = ofBuild(name);
    const choice = settingOf(id);
    const isCoverWanted = showsCoverWanted(set, name, field, priced);
    const isCoverChoice = isCoverWanted && choice === undefined;
    const isShown = conditionsOf(set, name).length > 0;
    const onlyFor = isShown ? undefined : limited.get(name);
    const isInGroup = !isCoverWanted && (optional.has(name) || onlyFor !== undefined);
    const state = stateOf(one, choice ?? (isCoverChoice || isInGroup ? "optional" : "required"));
    const why = isInGroup && choice === undefined && optional.has(name) ? "specification" : undefined;
    const made: DecisionQuestion = {
      ...lineOf({ id, name, text: field.text ?? field.formName ?? "", table: table === null ? null : (table.text ?? table.formName) }, state, why),
      ...(state === "optional" && isCoverChoice ? { isCoverChoice } : {}),
    };
    const asked: DecisionQuestion = state === "required" && isShown && made.mustAnswer === undefined && made.isWithCover === undefined ? { ...made, mustAnswer: "shown" } : made;
    // Assist cannot make it required, so its own line says why.
    if (!isInGroup || state === "table" || state === "can-be-empty") return [asked];
    inGroup.push({ one, made: asked, ...(onlyFor === undefined ? {} : { onlyFor }) });
    return [];
  });
  const openNames = new Set(inGroup.map(({ made }) => made.name));
  const matters = new Map<string, ConditionsOfSection>();
  const questions = inGroup.map(({ one, made, onlyFor }): GroupQuestion => {
    const { name } = made;
    // A price needs the answer in each case, so a condition of a rule is not sufficient.
    const when = priced.has(name) || needs.has(name) ? undefined : whenItMatters(set, name, results, openNames);
    const given = choices.get(made.id);
    const choice = given === "when-it-matters" && when === undefined ? undefined : given;
    if (choice === "when-it-matters") matters.set(name, when!.section);
    const { why: _why, mustAnswer, ...plain } = made;
    const isAsked = choice === "required" || choice === "when-it-matters";
    const isShown = choice === "when-it-matters" || conditionsOf(set, name).length > 0;
    return {
      ...plain,
      state: isAsked ? stateOf(one, "required") : "optional",
      ...(choice === undefined ? {} : { choice }),
      ...(optional.has(name) ? { why: "specification" as const } : {}),
      ...(isAsked && isShown ? { mustAnswer: "shown" as const } : isAsked && mustAnswer !== undefined ? { mustAnswer } : {}),
      ...(when === undefined ? {} : { when: when.text }),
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
  const conditioned = new Set(sections.flatMap(({ conditions }) => conditions.map(({ target }) => target)));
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
    set: flags.size === 0 ? set : withFlags(withConditions(set, [...sections, ...matters.values()]), flags),
    lines,
    ...(group === undefined ? {} : { group }),
    reasons: questions.filter(({ choice }) => choice === undefined).map(({ name, blank }) => decisionQuestionsText.open(textOf(byName.get(name)!), blank)),
    lost,
    notes: [
      ...(lost.length === 0 ? [] : [decisionQuestionsText.lost(lost)]),
      ...noteOf(decisionQuestionsText.required, (one, { uses }) => isMade(one) && suggested.has(one.name) && (uses.has("decline") || uses.has("refer"))),
      ...noteOf(decisionQuestionsText.requiredForPrice, (one) => isMade(one) && suggested.has(one.name) && (isPrice(one) || needs.has(one.name))),
      ...noteOf(decisionQuestionsText.requiredForCover, (one) => isMade(one) && !suggested.has(one.name) && !pages.has(one.name) && hasGate(one.name)),
      ...noteOf(decisionQuestionsText.requiredOfEach, (one) => mustAnswer.get(one.name) === "each"),
      ...noteOf(decisionQuestionsText.requiredOfSeen, (one) => mustAnswer.get(one.name) === "seen"),
      ...noteOf(decisionQuestionsText.requiredOfPages, (one) => isMade(one) && pages.has(one.name) && !matters.has(one.name)),
      ...noteOf(decisionQuestionsText.requiredWhen, ({ name }) => matters.has(name)),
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
