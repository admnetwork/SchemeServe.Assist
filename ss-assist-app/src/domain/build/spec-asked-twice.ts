import { parseControlType } from "../question-set/control-types";
import type { QuestionSet, Rule } from "../question-set/types";
import { conditionRecords, type SpecBuild } from "./spec-build";
import { isChangeOf, type Change } from "./spec-changes";
import type { Checklist } from "./spec-checklist";
import { builtFields, matchesOf, NO_QUESTION, type BuiltField } from "./spec-compare";
import { isListType } from "./spec-conditions";
import { conditionWords } from "./spec-fault-words";
import type { SpecSection } from "./spec-sections";
import { plainWords } from "./spec-texts";

// A question that two sections built (slice 11). The page calls do not see each other. When a later sentence adds a new question, more than one
// section can build it. The broker then answers it two times.
//
// This is a step between the build and all that reads it: the rules, the rates, the documents, and the bundle get the set without the second
// question. The build itself keeps both, so the person can change the choice at any time and loses nothing.
//
// Two questions are one when the text, the type, the options, and the times that show them are equal, and both are in the policy or in the same
// table. Code then keeps one. It removes nothing and asks the person:
// - conditions: they show for different answers.
// - asked: the specification clearly asks for it in each of the sections, so the two can be about two things, such as the names of two people.
// - order: a question on an earlier page would then wait for an answer on a later page.
export type TwiceWhy = "conditions" | "asked" | "order";
// keep: the id of the section whose question stays.
export type TwiceChoice = { keep: string | "both" };
export type TwiceChoices = ReadonlyMap<string, TwiceChoice>;

// shows: the condition in words, or null for a question that always shows.
export type TwiceQuestion = { text: string; copies: { sectionId: string; name: string; shows: string | null }[] };
// A question and its follow-up questions are one group. sides has each section with a part of the group, in the order of the specification.
// page: the title of its page, also when another side is on the same page.
export type TwiceGroup = { id: string; state: "kept" | "open" | "both"; kept: string | null; why?: TwiceWhy; byPerson: boolean; sides: { sectionId: string; page: string }[]; questions: TwiceQuestion[] };
// names: each removed question with the one that has its place.
export type AskedTwice = { set: QuestionSet; groups: TwiceGroup[]; names: ReadonlyMap<string, string> };

const NO_NAMES: ReadonlyMap<string, string> = new Map();
export const TWICE_NONE: { groups: readonly TwiceGroup[]; names: ReadonlyMap<string, string> } = { groups: [], names: NO_NAMES };

type Input = { build: SpecBuild; checklist: Checklist; sections: readonly SpecSection[]; changes?: readonly Change[]; choices: TwiceChoices };
type Copy = { sectionId: string; built: BuiltField; page: number };
type Class = { key: string; copies: Copy[] };

const pagesOf = (set: QuestionSet) => new Map(set.questionPages.flatMap(({ questions }, page) => questions.map((question) => [question.formName ?? "", page] as const)));

// The questions with one text, type, and list of options, in two or more sections.
function classesOf({ build, sections }: Input): Class[] {
  const order = new Map(sections.map(({ id }, index) => [id, index]));
  const pages = pagesOf(build.set);
  const found = new Map<string, Copy[]>();
  const states = build.pages.flatMap((page) => page.sections).sort((a, b) => (order.get(a.sectionId) ?? 0) - (order.get(b.sectionId) ?? 0));
  for (const state of states) {
    for (const built of builtFields(build.set, state)) {
      const { field, table, text } = built;
      const type = parseControlType(field.controlType);
      const options = (field.options ?? []).map(({ key, value }) => [key, value]);
      const isTable = "columns" in field && field.columns.length > 0;
      // The key column names the row, so it is not a second question. A list with no option has a fault, so nobody can compare it.
      if (isTable || NO_QUESTION.includes(type) || type === "Total" || plainWords(text) === "" || (table !== null && "key" in field && field.key === true) || (type !== "YesNo" && type !== "YesNoDropDown" && isListType(field.controlType) && options.length === 0)) continue;
      const times = [field.showOnFirstPremiumQuote, field.showOnMtaQuote, field.showOnRenewalQuote];
      const key = JSON.stringify([table?.formName ?? null, plainWords(text), type, options, times]);
      found.set(key, [...(found.get(key) ?? []), { sectionId: state.sectionId, built, page: pages.get(table?.formName ?? built.name) ?? 0 }]);
    }
  }
  // One section can ask "Give details" two times, and it saw both.
  return [...found].flatMap(([key, copies]) => (copies.length > 1 && new Set(copies.map(({ sectionId }) => sectionId)).size === copies.length ? [{ key, copies }] : []));
}

// All that decides when a question shows: its conditions and those of its page. Two copies of one question have one name here.
function whenOf(set: QuestionSet, { built, page }: Copy, nameOf: (name: string) => string): string {
  const rules = (list: readonly Rule[]) => list.map(({ testQuestionName, testType, testValue }) => JSON.stringify([nameOf(testQuestionName ?? ""), testType, testValue])).sort();
  const own = set.questionPages.flatMap(({ questionTriggers }) => questionTriggers).filter(({ targetQuestion }) => targetQuestion === built.name);
  const ofPage = set.pageTriggers.filter(({ pageName }) => pageName === set.questionPages[page]?.questionPageId);
  return JSON.stringify([own, ofPage].map((triggers) => triggers.map((one) => JSON.stringify([one.action, rules(one.rules)])).sort()));
}

// The questions that a condition of the question tests.
const testedBy = (set: QuestionSet, name: string) => set.questionPages.flatMap(({ questionTriggers }) => questionTriggers).filter(({ targetQuestion }) => targetQuestion === name).flatMap(({ rules }) => rules.map(({ testQuestionName }) => testQuestionName ?? ""));

// A class and each class with a condition on it are one group.
function groupsOf(set: QuestionSet, classes: readonly Class[]): Class[][] {
  const classOf = new Map(classes.flatMap((one) => one.copies.map(({ built }) => [built.name, one] as const)));
  const groupOf = new Map(classes.map((one) => [one, [one]]));
  for (const one of classes) {
    for (const other of one.copies.flatMap(({ built }) => testedBy(set, built.name)).flatMap((name) => classOf.get(name) ?? [])) {
      const [to, from] = [groupOf.get(other)!, groupOf.get(one)!];
      if (to === from) continue;
      to.push(...from);
      for (const moved of from) groupOf.set(moved, to);
    }
  }
  return [...new Set(groupOf.values())];
}

// The texts that a person reads, and the answers. A form name can be the same word there.
const WORDS = new Set(["text", "value", "key", "testValue", "pageTitle", "stubTitle", "warningText", "helpText", "description"]);

// The set with one name in place of each removed question, also in a formula and in the name of a row.
function withoutQuestions(set: QuestionSet, names: ReadonlyMap<string, string>): QuestionSet {
  const isGone = (table: string | null, name: string | null) => names.has(table === null ? (name ?? "") : `${table}_${name ?? ""}`);
  const cut: QuestionSet = {
    ...set,
    questionPages: set.questionPages.map((page) => ({
      ...page,
      questionTriggers: page.questionTriggers.filter(({ targetQuestion }) => !names.has(targetQuestion ?? "")),
      questions: page.questions.filter(({ formName }) => !isGone(null, formName)).map((question) => ({ ...question, columns: question.columns.filter(({ formName }) => !isGone(question.formName ?? "", formName)) })),
    })),
  };
  const all = [...names.keys()].sort((a, b) => b.length - a.length).map((name) => name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  const pattern = new RegExp(`(?<![A-Za-z0-9_])(?:${all.join("|")})(?![A-Za-z0-9])(?!_(?!Row))`, "g");
  const renamed = (value: unknown, key = ""): unknown => {
    if (typeof value === "string") return WORDS.has(key) ? value : value.replace(pattern, (name) => names.get(name) ?? name);
    if (Array.isArray(value)) return value.map((one) => renamed(one, key));
    return value === null || typeof value !== "object" ? value : Object.fromEntries(Object.entries(value).map(([name, one]) => [name, renamed(one, name)]));
  };
  const once = <T>(list: readonly T[]) => [...new Map(list.map((one) => [JSON.stringify(one), one])).values()];
  const next = renamed(cut) as QuestionSet;
  // A page that had only questions that go. A broker would see a page with nothing on it.
  const isEmpty = (index: number) => set.questionPages[index]!.questions.length > 0 && next.questionPages[index]!.questions.length === 0 && next.questionPages[index]!.questionTriggers.length === 0;
  const empty = new Set(next.questionPages.flatMap(({ questionPageId }, index) => (isEmpty(index) ? [questionPageId] : [])));
  return {
    ...next,
    pageTriggers: once(next.pageTriggers).filter(({ pageName }) => !empty.has(pageName)),
    questionPages: next.questionPages.filter(({ questionPageId }) => !empty.has(questionPageId)).map((page) => ({ ...page, questionTriggers: once(page.questionTriggers) })),
  };
}

// The notes about the questions that stay. A note about a question that goes is then about the one in its place.
export function notesOfKept<T extends { name: string; note: string }>(notes: readonly T[], names: ReadonlyMap<string, string>): T[] {
  const all = notes.map((one) => (names.has(one.name) ? { ...one, name: names.get(one.name)! } : one));
  return all.filter((one, index) => all.findIndex((other) => other.name === one.name && other.note === one.note) === index);
}

export function askedTwice(input: Input): AskedTwice {
  const { build, checklist, sections, changes = [], choices } = input;
  const { set } = build;
  const classes = classesOf(input);
  if (classes.length === 0) return { set, groups: [], names: NO_NAMES };
  const keyOf = new Map(classes.flatMap(({ key, copies }) => copies.map(({ built }) => [built.name, key] as const)));
  const own = new Set(matchesOf(checklist, build).map(({ item, built }) => `${item.sectionId}\n${built.name}`));
  const isAsked = ({ sectionId, built }: Copy) => own.has(`${sectionId}\n${built.name}`);
  const records = conditionRecords(build).filter(({ state }) => state === "built");
  const texts = new Map(build.pages.flatMap((page) => page.sections).flatMap((state) => builtFields(set, state)).map(({ name, text }) => [name, text]));
  const pages = pagesOf(set);
  const tests = set.questionPages.flatMap(({ questionTriggers }, page) => questionTriggers.flatMap(({ targetQuestion, rules }) => rules.map(({ testQuestionName }) => ({ target: targetQuestion ?? "", page, name: testQuestionName ?? "" }))));
  const names = new Map<string, string>();

  const groups = groupsOf(set, classes).map((group): TwiceGroup => {
    const copies = group.flatMap((one) => one.copies);
    const sides = sections.flatMap(({ id }) => {
      const first = copies.find(({ sectionId }) => sectionId === id);
      return first === undefined ? [] : [{ sectionId: id, page: set.questionPages[first.page]?.pageTitle ?? "" }];
    });
    const id = JSON.stringify(copies.map(({ built }) => built.name).sort());
    const hasSide = (sectionId: string | undefined) => sides.some((side) => side.sectionId === sectionId);
    // The section that holds the sentence about the question, or else the one with the question in its text, or else the first.
    const holders = copies.flatMap(({ built }) => changes.filter(({ text }) => isChangeOf(text, built.text)).flatMap(({ start }) => sections.filter((one) => one.start <= start && start < one.end).map((one) => one.id)));
    const keep = holders.find(hasSide) ?? (holders.length > 0 ? undefined : copies.find(isAsked)?.sectionId) ?? sides[0]!.sectionId;
    const keptOf = ({ copies: all }: Class, sectionId: string) => all.find((one) => one.sectionId === sectionId) ?? all[0]!;
    const inGroup = new Set(copies.map(({ built }) => built.name));
    // A condition of a question that is not in the group.
    const waits = () => group.some((one) => {
      const kept = keptOf(one, keep);
      return tests.some(({ target, page, name }) => name !== kept.built.name && one.copies.some(({ built }) => built.name === name) && !inGroup.has(target) && (pages.get(target) ?? page) < kept.page);
    });
    const differs = group.some((one) => new Set(one.copies.map((copy) => whenOf(set, copy, (name) => keyOf.get(name) ?? name))).size > 1);
    const why: TwiceWhy | undefined = differs ? "conditions" : group.some((one) => one.copies.filter(isAsked).length > 1) ? "asked" : waits() ? "order" : undefined;
    const choice = choices.get(id);
    const chosen = choice?.keep === "both" || hasSide(choice?.keep) ? choice!.keep : undefined;
    const kept = chosen === "both" ? null : (chosen ?? (why === undefined ? keep : null));
    if (kept !== null) {
      for (const one of group) {
        const stays = keptOf(one, kept).built.name;
        for (const { built } of one.copies) if (built.name !== stays) names.set(built.name, stays);
      }
    }
    return {
      id,
      state: chosen === "both" ? "both" : kept === null ? "open" : "kept",
      kept,
      ...(why === undefined ? {} : { why }),
      byPerson: chosen !== undefined,
      sides,
      questions: group.map((one) => ({
        text: one.copies[0]!.built.text,
        copies: one.copies.map(({ sectionId, built }) => ({ sectionId, name: built.name, shows: conditionWords(records.filter(({ target }) => target === built.name), (name) => texts.get(name) ?? "") })),
      })),
    };
  });
  return { set: names.size === 0 ? set : withoutQuestions(set, names), groups, names };
}
