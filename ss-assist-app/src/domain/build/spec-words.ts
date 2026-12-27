import type { SpecBuild } from "./spec-build";
import type { Checklist, ChecklistItem } from "./spec-checklist";
import { compareBuild, type SectionComparison } from "./spec-compare";
import { specQuotePlaces } from "./spec-quote";
import type { SpecSection } from "./spec-sections";
import { plainWords } from "./spec-texts";

// The way from a question or a reason to its words in the specification (slice 11 Task 35, Part D).
//
// - A question that a model read has the place of its quote already (ChecklistItem.from).
// - A question of a table has its row. The compare matches a built question with its item, by its form name.
// - A quote has each place where its words are, first in its own section and then in the whole specification.
//
// Code finds each place in the text of the specification, so a mark is never text of a model. A place that only has the same words, or that comes
// from a match that is not certain, is not certain, and the view says so.

// about has the questions: each one is the id of an item, a form name of the build ("<table>_<column>" for a column), or the text of a question.
export type WordsTarget = { sectionId?: string; about?: readonly string[]; quotes?: readonly string[] };
type Place = { start: number; end: number };
// The places are offsets in the text of the section. marks is empty when code found no words.
export type FoundWords = { section: SpecSection; marks: Place[]; isCertain: boolean };
type Parts = { sections: readonly SpecSection[]; checklist: Checklist | undefined; build: SpecBuild | undefined };

// A quote with more places than this one names no place.
const MOST_PLACES = 5;

export function specWords({ sections, checklist, build }: Parts): (target: WordsTarget) => FoundWords[] {
  const finders = new Map<string, (quote: string) => Place[]>();
  const placesIn = (section: SpecSection, quote: string) => {
    const find = finders.get(section.id) ?? specQuotePlaces(section.text, MOST_PLACES);
    finders.set(section.id, find);
    return find(quote);
  };
  const items = new Map((checklist?.sections ?? []).flatMap((section) => section.items).map((item) => [item.id, item]));
  // The compare can be slow, so it runs only when the person asks for the words of a built question.
  let compared: SectionComparison[] | undefined;
  const comparisons = () => (compared ??= checklist === undefined || build === undefined ? [] : compareBuild(checklist, build));
  const texts = new Map((build?.set.questionPages ?? []).flatMap((page) => page.questions).flatMap((question) => [[question.formName ?? "", question.text ?? ""] as const, ...question.columns.map((column) => [`${question.formName ?? ""}_${column.formName ?? ""}`, column.text ?? ""] as const)]));

  const itemsOf = (about: string, sectionId: string | undefined): { items: ChecklistItem[]; isCertain: boolean } => {
    const own = items.get(about);
    if (own !== undefined) return { items: [own], isCertain: true };
    const isSame = (text: string) => plainWords(text) === plainWords(about);
    const names = texts.has(about) ? [about] : [...texts].flatMap(([name, text]) => (isSame(text) ? [name] : []));
    const pick = (ids: readonly string[]) => {
      const found = [...new Set(ids)].flatMap((id) => items.get(id) ?? []);
      const here = found.filter((item) => item.sectionId === sectionId);
      return here.length > 0 ? here : found;
    };
    const certain = pick(comparisons().flatMap(({ matches }) => matches.flatMap(({ itemId, name }) => (names.includes(name) ? [itemId] : []))));
    if (certain.length > 0) return { items: certain, isCertain: true };
    const asked = [...items.values()].filter((item) => isSame(item.text) && (sectionId === undefined || item.sectionId === sectionId));
    if (asked.length > 0) return { items: asked, isCertain: true };
    return { items: pick(comparisons().flatMap(({ unsure }) => unsure.flatMap(({ item, built }) => (item !== null && built.some(({ name }) => names.includes(name)) ? [item.id] : [])))), isCertain: false };
  };

  return ({ sectionId, about = [], quotes = [] }) => {
    const found = new Map<string, FoundWords>();
    const add = (section: SpecSection, marks: readonly Place[], isCertain = true) => {
      const one = found.get(section.id) ?? { section, marks: [], isCertain: true };
      found.set(section.id, { section, marks: [...one.marks, ...marks], isCertain: one.isCertain && isCertain });
    };
    const byId = (id: string | undefined) => sections.find((section) => section.id === id);
    const own = byId(sectionId);
    // The places of some words in the section of the target. With no place there, the places in the first other section that has the words.
    const addWords = (words: string, first: SpecSection | undefined, isCertain: boolean) => {
      for (const section of [...(first === undefined ? [] : [first]), ...sections.filter((one) => one !== first)]) {
        const places = words.trim() === "" ? [] : placesIn(section, words);
        if (places.length === 0) continue;
        // A short quote, such as "Required for boats", can be in the rows of other questions. Then the nearest place is the one of the question.
        const [mark] = found.get(section.id)?.marks ?? [];
        const distance = ({ start, end }: Place) => (mark === undefined ? 0 : Math.max(start - mark.end, mark.start - end));
        // The row of the question comes first, because the same words can be at the end of the row above it. When its row does not have them, no other
        // row is certain.
        const line = mark === undefined ? undefined : { start: section.text.lastIndexOf("\n", mark.start - 1) + 1, end: (section.text.indexOf("\n", mark.end) + 1 || section.text.length + 1) - 1 };
        const inLine = line === undefined ? [] : places.filter(({ start, end }) => start >= line.start && end <= line.end);
        const isRow = line !== undefined && section.text.slice(line.start, line.end).includes("|");
        const near = (inLine.length > 0 ? inLine : places).reduce((best, place) => (distance(place) < distance(best) ? place : best));
        add(section, mark === undefined ? places : [near], isCertain && (!isRow || inLine.length > 0 || places.length === 1));
        return true;
      }
      return false;
    };
    const addItem = (item: ChecklistItem, isCertain: boolean): boolean => {
      const section = byId(item.sectionId);
      if (section === undefined) return false;
      if (item.from !== undefined) {
        const [start, end] = [item.from.start - section.start, item.from.end - section.start];
        const isInside = start >= 0 && end <= section.text.length && start < end;
        if (isInside) add(section, [{ start, end }], isCertain);
        return isInside;
      }
      // The reference and the text are two cells of one row, so an earlier place with the same text does not count.
      const row = item.ref === null ? [] : placesIn(section, `${item.ref} | ${item.text}`);
      const places = row.length > 0 ? row : placesIn(section, item.text);
      if (places.length === 0) return false;
      add(section, places.slice(0, 1), isCertain && places.length === 1);
      return true;
    };
    for (const one of about) {
      const { items: asked, isCertain } = itemsOf(one, sectionId);
      if (asked.filter((item) => addItem(item, isCertain)).length > 0) continue;
      // Only the same words. They can be about something else.
      const text = texts.get(one) ?? one;
      const places = own === undefined ? [] : placesIn(own, text);
      if (places.length > 0) add(own!, places, false);
    }
    for (const quote of quotes) addWords(quote, own, true);
    if (found.size === 0 && own !== undefined) add(own, []);
    return sections.flatMap(({ id }) => found.get(id) ?? []);
  };
}
