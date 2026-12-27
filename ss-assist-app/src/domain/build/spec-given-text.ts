import type { SpecBuild } from "./spec-build";
import type { Checklist, ChecklistItem, ChecklistSection } from "./spec-checklist";
import { NO_QUESTION, builtFields, matchesOf, type BuiltField } from "./spec-compare";
import { parseControlType } from "../question-set/control-types";
import { plainWords, withoutNote } from "./spec-texts";

// The text that the specification gives for a question stays exactly (Nic). The prompt says it (QUESTION_TEXT_RULE in build-page.ts), but the model
// can still write "Is vet cover required?" for the row "Vet cover required?". Code then puts the text of the specification back (slice 11
// Task 35). It changes the text only.
//
// Code must be certain that the two texts are one question. The build has each word of the given text, in the same order, and only words
// with no meaning of their own beside them. Exactly one question of the section and exactly one given text must fit. Else nothing changes,
// and the compare gives its doubt, as before. A lost note is not put back, because a rule of SchemeServe can say to leave it out.

export type GivenText = { sectionId: string; name: string; from: string; text: string };

// The words that a model adds to make a sentence. "Not", "previous", and "for" are not here, because they can change what the question asks.
// "Cover" is here because "Walks required?" in a list of covers and "Is walks cover required?" are one question.
const ADDED = new Set("is are was were be been do does did has have had the a an any there what please cover covers".split(" "));
// "For this dog" in a column says no more than its table.
const OF_ROW = / (?:for|of|at|in|to|on) (?:this|each) \w+$/;

// The words before a text in quotation marks that say that it is the text to show, such as 'the question "Vet on call"'.
const SHOWS = /\b(?:questions?|text|wording|worded|words|labels?|labell?ed)\s*(?:is|are|as|should be|must be|:|,)?\s*$/i;

// The texts that the specification gives for the item, as they are.
function textsOf({ text, from }: ChecklistItem): string[] {
  if (from === undefined) return [text, withoutNote(text)];
  const questions = [from.quote, from.sentence].flatMap((part) => part.split(/(?<=[.!?])\s+/)).filter((part) => part.trim().endsWith("?"));
  const shown = [...from.sentence.matchAll(/["“]([^"“”]+)["”]/g)].filter(({ 1: words, index }) => words!.trim().endsWith("?") || SHOWS.test(from.sentence.slice(0, index)));
  return [...new Set([...questions, ...shown.map((match) => match[1]!)].map((one) => one.trim()))];
}

// True when the built text is the given text with other words that add nothing.
function isGiven(given: string, { text, table }: BuiltField): boolean {
  const own = plainWords(text);
  const words = (table === null ? own : own.replace(OF_ROW, "")).split(" ");
  const asked = plainWords(given).split(" ");
  let at = 0;
  for (const word of words) {
    if (word === asked[at]) at += 1;
    else if (!ADDED.has(word)) return false;
  }
  return at === asked.length;
}

// A later sentence of the specification changes the question, so the given text can be the old one.
function isChanged({ model }: ChecklistSection, { changed, text }: ChecklistItem): boolean {
  return changed !== undefined || (model?.state === "read" && model.refused.some((one) => one.why === "change-unclear" && plainWords(one.text) === plainWords(text)));
}

export function keepGivenTexts(build: SpecBuild, checklist: Checklist): { build: SpecBuild; changes: GivenText[] } {
  const itemOf = new Map(matchesOf(checklist, build).map(({ item, built }) => [built.name, item.id]));
  const states = new Map(build.pages.flatMap((page) => page.sections).map((state) => [state.sectionId, state]));
  const changes = checklist.sections.flatMap((section): GivenText[] => {
    const state = states.get(section.sectionId);
    if (state === undefined) return [];
    const built = builtFields(build.set, state).filter(({ field }) => !NO_QUESTION.includes(parseControlType(field.controlType)));
    const pairs = section.items.flatMap((item) =>
      textsOf(item)
        .filter((text) => plainWords(text) !== "")
        .flatMap((text) => built.filter((one) => isGiven(text, one)).map((one) => ({ item, text, one }))),
    );
    return built.flatMap((one): GivenText[] => {
      const own = pairs.filter((pair) => pair.one === one);
      const [pair] = own;
      if (pair === undefined || own.some(({ item }) => item !== pair.item) || pairs.some((other) => other.item === pair.item && other.one !== one)) return [];
      if (plainWords(pair.text) === plainWords(one.text) || isChanged(section, pair.item) || (itemOf.get(one.name) ?? pair.item.id) !== pair.item.id) return [];
      return [{ sectionId: section.sectionId, name: one.name, from: one.text, text: pair.text.trim() }];
    });
  });
  if (changes.length === 0) return { build, changes };
  const texts = new Map(changes.map(({ name, text }) => [name, text]));
  const questionPages = build.set.questionPages.map((page) => ({
    ...page,
    questions: page.questions.map((question) => ({
      ...question,
      text: texts.get(question.formName ?? "") ?? question.text,
      columns: question.columns.map((column) => ({ ...column, text: texts.get(`${question.formName ?? ""}_${column.formName ?? ""}`) ?? column.text })),
    })),
  }));
  return { build: { ...build, set: { ...build.set, questionPages } }, changes };
}

// The changes of both lists by question, with the first text of the model.
export function mergeGivenTexts(old: readonly GivenText[], next: readonly GivenText[]): GivenText[] {
  const byName = new Map(old.map((change) => [change.name, change]));
  for (const change of next) byName.set(change.name, { ...change, from: byName.get(change.name)?.from ?? change.from });
  return [...byName.values()];
}
