import { parseControlType } from "../question-set/control-types";
import { buildNameIndex } from "../question-set/names";
import type { QuestionSet, Rule } from "../question-set/types";
import { conditionRecords, type SpecBuild } from "./spec-build";
import { isChangeOf, laterThan, takesBack, type Change } from "./spec-changes";
import { SENTENCE_END } from "./spec-checklist-text";
import type { Checklist } from "./spec-checklist";
import { boxFieldsOf, builtFields, matchesOf, NO_QUESTION, type BuiltField } from "./spec-compare";
import { mapSetReferences } from "../change/remove-effects";
import { isListType } from "./spec-conditions";
import { conditionWords } from "./spec-fault-words";
import type { SpecSection } from "./spec-sections";
import { withoutMarkup } from "./spec-quote";
import { contentWords, plainWords } from "./spec-texts";

// A question that two sections built (slice 11). The page calls do not see each other. When a later sentence adds a new question, more than one
// section can build it. The broker then answers it two times.
//
// This is a step between the build and all that reads it: the rules, the rates, the documents, and the bundle get the set without the second
// question. The build itself keeps both, so the person can change the choice at any time and loses nothing.
//
// The same words prove nothing: "Full name" can be the name of the owner and of the driver. Code keeps one with no question only with proof (proofOf). In
// each other case it keeps both, and it asks the person if they are one. why has the first reason:
// - conditions: they show for different answers.
// - proof: nothing proves that they ask for the same thing.
// - order: a question or a page would then wait for an answer on a later page.
// There is no group when the texts of the sections name different things, or for the tick boxes that are answers of one question.
export type TwiceWhy = "conditions" | "proof" | "order";
// keep: the id of the section whose question stays.
export type TwiceChoice = { keep: string | "both" };
export type TwiceChoices = ReadonlyMap<string, TwiceChoice>;

// shows: the condition in words, or null for a question that always shows. words: the words of the specification for it, or null when code finds none.
export type TwiceQuestion = { text: string; copies: { sectionId: string; name: string; shows: string | null; words: string | null }[] };
// A question and its follow-up questions are one group. sides has each section with a part of the group, in the order of the specification.
// page: the title of its page, also when another side is on the same page. canKeep is false when the question of that side would then wait for its own
// answer. waits: the texts of the questions and the titles of the pages that come before that question and need its answer.
export type TwiceSide = { sectionId: string; page: string; canKeep: boolean; waits: string[] };
export type TwiceGroup = { id: string; state: "kept" | "open" | "both"; kept: string | null; why?: TwiceWhy; byPerson: boolean; sides: TwiceSide[]; questions: TwiceQuestion[] };
// names: each removed question with the one that has its place.
export type AskedTwice = { set: QuestionSet; groups: TwiceGroup[]; names: ReadonlyMap<string, string> };

const NO_NAMES: ReadonlyMap<string, string> = new Map();
export const TWICE_NONE: { groups: readonly TwiceGroup[]; names: ReadonlyMap<string, string> } = { groups: [], names: NO_NAMES };

type Input = { build: SpecBuild; checklist: Checklist; sections: readonly SpecSection[]; changes?: readonly Change[]; choices: TwiceChoices };
type Copy = { sectionId: string; built: BuiltField; page: number };
type Class = { key: string; copies: Copy[] };

const pagesOf = (set: QuestionSet) => new Map(set.questionPages.flatMap(({ questions }, page) => questions.map((question) => [question.formName ?? "", page] as const)));

// The tick boxes that are answers of one question: the ones that the checklist gives, and two or more boxes of one section with no question between them.
function tickBoxes(build: SpecBuild, checklist: Checklist): ReadonlySet<string> {
  const found = new Set(boxFieldsOf(checklist, build).map(({ built }) => built.name));
  const sectionOf = new Map(build.pages.flatMap((page) => page.sections).flatMap((state) => builtFields(build.set, state).map(({ name }) => [name, state.sectionId] as const)));
  const near = (table: string | null, fields: readonly { formName: string | null; controlType: string | null }[]) => {
    const names = fields.map(({ formName, controlType }) => ({ name: table === null ? (formName ?? "") : `${table}_${formName ?? ""}`, isBox: parseControlType(controlType) === "CheckBox" }));
    names.forEach((one, index) => {
      const next = names[index + 1];
      if (one.isBox && next?.isBox && sectionOf.get(one.name) === sectionOf.get(next.name)) for (const { name } of [one, next]) found.add(name);
    });
  };
  for (const { questions } of build.set.questionPages) {
    near(null, questions);
    for (const { formName, columns } of questions) near(formName ?? "", columns);
  }
  return found;
}

// The questions with one text, type, and list of options, in two or more sections.
function classesOf({ build, checklist, sections }: Input): Class[] {
  const boxes = tickBoxes(build, checklist);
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
      if (boxes.has(built.name) || isTable || NO_QUESTION.includes(type) || type === "Total" || plainWords(text) === "" || (table !== null && "key" in field && field.key === true) || (type !== "YesNo" && type !== "YesNoDropDown" && isListType(field.controlType) && options.length === 0)) continue;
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

// The sentences, the lines, and the rows of a text.
function sentencesOf(text: string): string[] {
  const ends = [...text.matchAll(SENTENCE_END)].map((found) => found.index + found[0].length);
  return [0, ...ends].map((start, index) => text.slice(start, ends[index])).filter((one) => plainWords(one) !== "");
}

const sharedOf = (words: ReadonlySet<string>, sentence: string) => {
  const own = contentWords(sentence);
  return [...words].filter((word) => own.has(word)).length;
};
const hasAll = (question: string, sentence: string) => {
  const words = contentWords(question);
  return words.size > 0 && sharedOf(words, sentence) === words.size;
};

// The things that the sentences name for the question, such as "driver" in "the full name of the driver". "Ask for the date" names no thing.
const THING = /(?<!\bask\s+)\b(?:of|for|about)\s+(?:the|a|an|each|every|any|your|their)\s+((?:(?!(?:and|or|of|for|about)\b)[\p{L}'\u2019-]+[ \t]*){1,4})/giu;
function thingsOf(question: string, text: string): ReadonlySet<string> {
  const words = contentWords(question);
  return new Set(sentencesOf(text).filter((one) => hasAll(question, one)).flatMap((one) => [...one.matchAll(THING)].flatMap(([, thing]) => [...contentWords(thing!)].filter((word) => !words.has(word)))));
}

type Texts = { sections: ReadonlyMap<string, SpecSection>; changes: readonly Change[] };

// True when the text of each section names a thing for the question, and no two sections have a word of it in common.
function areOther({ copies }: Class, { sections }: Texts): boolean {
  const things = copies.map(({ sectionId, built }) => thingsOf(built.text, sections.get(sectionId)?.text ?? ""));
  return things.every((one, index) => one.size > 0 && things.slice(index + 1).every((other) => [...one].every((word) => !other.has(word))));
}

// The words of the specification for the question: the best sentence of its section, or else of the later sentences.
function wordsOf({ sectionId, built }: Copy, { sections, changes }: Texts): string | null {
  const section = sections.get(sectionId);
  if (section === undefined) return null;
  const words = contentWords(built.text);
  const best = (list: readonly string[]) => list.filter((one) => isChangeOf(one, built.text)).sort((a, b) => sharedOf(words, b) - sharedOf(words, a))[0];
  const found = best(sentencesOf(section.text)) ?? best(laterThan(changes, section).map(({ text }) => text));
  return found === undefined ? null : withoutMarkup(found).replace(/\s+/g, " ").replace(/^\s*(?:[-*\u2022]|\d+[.)])\s+/, "").trim();
}

// The later sentence that asks for the question of the class, when it proves that each section built the question from it:
// - The call of each section got the sentence, and the sentence has all the words of the question and takes nothing back.
// - No other text of these sections can ask for the question.
// - The sentence has no word that only one of the questions has, in its name, its help text, its page, or its section. "Ask for the full name of the driver"
//   is not about the name of the owner.
function proofOf({ copies }: Class, set: QuestionSet, { sections, changes }: Texts, isListed: (copy: Copy) => boolean): Change | undefined {
  const own = copies.map(({ sectionId }) => sections.get(sectionId));
  if (own.some((one) => one === undefined)) return undefined;
  const { text } = copies[0]!.built;
  const question = contentWords(text);
  const about = copies.map(({ built, page }, index) => contentWords([built.name.replace(/([a-z\d])([A-Z])/g, "$1 $2").replace(/_/g, " "), built.field.helpText ?? "", set.questionPages[page]?.pageTitle ?? "", own[index]!.title].join(" ")));
  return changes.find((change) => {
    if (!hasAll(text, change.text) || takesBack(change.text) || own.some((section) => laterThan([change], section!).length === 0)) return false;
    const same = plainWords(change.text);
    const holds = (section: SpecSection) => section.start <= change.start && change.start < section.end;
    if (copies.some((copy, index) => !holds(own[index]!) && isListed(copy))) return false;
    if (own.some((section) => sentencesOf(section!.text).some((one) => isChangeOf(one, text) && !(holds(section!) && plainWords(one) === same)))) return false;
    return [...contentWords(change.text)].every((word) => question.has(word) || new Set(about.map((words) => words.has(word))).size === 1);
  });
}

// The types that show no question to a person.
const HEADINGS: readonly (string | null)[] = ["Title", "SmallTitle", "Spacer"];

// The set with one question in place of each pair. Only these fields change, because each one holds the name of a question (mapSetReferences): the target
// of a condition, its test question, the other question that it compares with, percentageOf, and the source column of a charge. No other field of
// a set has a formula or a name.
function withoutQuestions(set: QuestionSet, names: ReadonlyMap<string, string>, required: ReadonlySet<string>): QuestionSet {
  const nameIn = (table: string | null, name: string | null) => (table === null ? (name ?? "") : `${table}_${name ?? ""}`);
  const settled = <T extends { formName: string | null; required: boolean }>(one: T, table: string | null): T => (required.has(nameIn(table, one.formName)) && !one.required ? { ...one, required: true } : one);
  const next = structuredClone({
    ...set,
    questionPages: set.questionPages.map((page) => ({
      ...page,
      questionTriggers: page.questionTriggers.filter(({ targetQuestion }) => !names.has(targetQuestion ?? "")),
      questions: page.questions
        .filter(({ formName }) => !names.has(nameIn(null, formName)))
        .map((question) => ({ ...settled(question, null), columns: question.columns.filter(({ formName }) => !names.has(nameIn(question.formName, formName))).map((column) => settled(column, question.formName)) })),
    })),
  });
  // Also each name that SchemeServe makes from the name of a question, such as a part of an address.
  const known = buildNameIndex(set).entries.map(({ name }) => name).filter((name) => !names.has(name));
  const made = [...names].flatMap(([gone, kept]) => [[gone, kept] as const, ...known.filter((name) => name.startsWith(`${gone}_`)).map((name) => [name, kept + name.slice(gone.length)] as const)]);
  const [exact, byCase] = [new Map(made), new Map(made.map(([from, to]) => [from.toLowerCase(), to] as const))];
  const changed = (name: string, ignoreCase: boolean) => (ignoreCase ? byCase.get(name.toLowerCase()) : exact.get(name));
  mapSetReferences(next, ({ place, name, pageIndex, questionIndex, ignoreCase }) => {
    if (place === "cover-source-column") {
      // This field has the name of the column alone.
      const table = `${next.questionPages[pageIndex!]!.questions[questionIndex!]!.formName ?? ""}_`;
      return changed(table + name, ignoreCase)?.slice(table.length) ?? name;
    }
    const [, base = name, row = ""] = /^(.*)(_Row#\d+)$/.exec(name) ?? [];
    const to = changed(base, ignoreCase);
    return to === undefined ? name : to + row;
  });
  const once = <T>(list: readonly T[]) => [...new Map(list.map((one) => [JSON.stringify(one), one])).values()];
  // A page that lost a question and that has only titles now. A broker would see a page with nothing to answer.
  const empty = new Set(next.questionPages.flatMap(({ questionPageId, questions, questionTriggers }, index) => {
    const own = new Set(questions.map(({ formName }) => formName));
    const isEmpty = questions.length < set.questionPages[index]!.questions.length && questions.every(({ controlType }) => HEADINGS.includes(parseControlType(controlType))) && questionTriggers.every(({ targetQuestion }) => own.has(targetQuestion));
    return isEmpty ? [questionPageId] : [];
  }));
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
  const from: Texts = { sections: new Map(sections.map((one) => [one.id, one])), changes };
  const classes = classesOf(input).filter((one) => !areOther(one, from));
  if (classes.length === 0) return { set, groups: [], names: NO_NAMES };
  const keyOf = new Map(classes.flatMap(({ key, copies }) => copies.map(({ built }) => [built.name, key] as const)));
  const listed = new Set(matchesOf(checklist, build).map(({ item, built }) => `${item.sectionId}\n${built.name}`));
  const isListed = ({ sectionId, built }: Copy) => listed.has(`${sectionId}\n${built.name}`);
  const records = conditionRecords(build).filter(({ state }) => state === "built");
  const texts = new Map(build.pages.flatMap((page) => page.sections).flatMap((state) => builtFields(set, state)).map(({ name, text }) => [name, text]));
  const pages = pagesOf(set);
  const pageIndexes = new Map(set.questionPages.map(({ questionPageId }, index) => [questionPageId, index]));
  // Each question and each page that waits for the answer to a question.
  const waiting = [
    ...set.questionPages.flatMap(({ questionTriggers }, page) => questionTriggers.map(({ targetQuestion, rules }) => ({ target: targetQuestion ?? "", ofPage: false, page: pages.get(targetQuestion ?? "") ?? page, text: texts.get(targetQuestion ?? "") ?? "", rules }))),
    ...set.pageTriggers.map(({ pageName, rules }) => ({ target: "", ofPage: true, page: pageIndexes.get(pageName) ?? 0, text: set.questionPages[pageIndexes.get(pageName) ?? -1]?.pageTitle ?? "", rules })),
  ].flatMap(({ rules, ...one }) => rules.map(({ testQuestionName }) => ({ ...one, name: testQuestionName ?? "" })));
  const names = new Map<string, string>();
  const required = new Set<string>();

  const groups = groupsOf(set, classes).map((group): TwiceGroup => {
    const copies = group.flatMap((one) => one.copies);
    const inGroup = new Set(copies.map(({ built }) => built.name));
    const keptOf = ({ copies: all }: Class, sectionId: string) => all.find((one) => one.sectionId === sectionId) ?? all[0]!;
    const sideOf = (sectionId: string, page: number): TwiceSide => {
      const kept = group.map((one) => ({ stays: keptOf(one, sectionId), all: new Set(one.copies.map(({ built }) => built.name)) }));
      const stayOf = (name: string) => kept.find(({ all }) => all.has(name))?.stays.built.name;
      // The questions of the group that each one that stays waits for, also through its page.
      const needs = new Map(kept.map(({ stays }) => [stays.built.name, waiting.filter((one) => (one.ofPage ? one.page === stays.page : one.target === stays.built.name)).flatMap(({ name }) => stayOf(name) ?? [])] as const));
      const reaches = (name: string, seen = new Set<string>()): ReadonlySet<string> => {
        for (const next of needs.get(name) ?? []) if (!seen.has(next)) reaches(next, seen.add(next));
        return seen;
      };
      const early = kept.flatMap(({ stays, all }) => waiting.filter((one) => all.has(one.name) && one.name !== stays.built.name && !inGroup.has(one.target) && one.page < stays.page).map(({ text }) => text));
      return { sectionId, page: set.questionPages[page]?.pageTitle ?? "", canKeep: [...needs.keys()].every((name) => !reaches(name).has(name)), waits: [...new Set(early)] };
    };
    const sides = sections.flatMap(({ id }) => {
      const first = copies.find(({ sectionId }) => sectionId === id);
      return first === undefined ? [] : [sideOf(id, first.page)];
    });
    const id = JSON.stringify([...inGroup].sort());
    const sideWith = (sectionId: string | undefined) => sides.find((side) => side.sectionId === sectionId && side.canKeep);
    const proofs = group.map((one) => proofOf(one, set, from, isListed));
    // The section that holds the sentence, or else the first one.
    const holder = proofs.flatMap((one) => (one === undefined ? [] : sections.filter(({ start, end }) => start <= one.start && one.start < end))).find((one) => sideWith(one.id) !== undefined);
    const keep = sideWith(holder?.id) ?? sides.find(({ canKeep }) => canKeep);
    const differs = group.some((one) => new Set(one.copies.map((copy) => whenOf(set, copy, (name) => keyOf.get(name) ?? name))).size > 1);
    const why: TwiceWhy | undefined = differs ? "conditions" : proofs.includes(undefined) ? "proof" : keep === undefined || keep.waits.length > 0 ? "order" : undefined;
    const choice = choices.get(id)?.keep;
    const chosen = choice === "both" || sideWith(choice) !== undefined ? choice : undefined;
    const kept = chosen === "both" ? null : (chosen ?? (why === undefined ? keep!.sectionId : null));
    if (kept !== null) {
      for (const one of group) {
        const stays = keptOf(one, kept).built.name;
        if (one.copies.some(({ built }) => built.field.required)) required.add(stays);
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
        copies: one.copies.map((copy) => ({ sectionId: copy.sectionId, name: copy.built.name, shows: conditionWords(records.filter(({ target }) => target === copy.built.name), (name) => texts.get(name) ?? ""), words: wordsOf(copy, from) })),
      })),
    };
  });
  return { set: names.size === 0 ? set : withoutQuestions(set, names, required), groups, names };
}
