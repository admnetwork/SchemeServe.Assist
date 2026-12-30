import { isOnlyRule, tellsOnly } from "./spec-asks";
import { object } from "./spec-build";
import { answerType } from "./spec-answer-types";
import { hasConditionWords, isRule, sectionLimit, type Checklist, type ChecklistItem, type ChecklistSection, type RequiredSetting, type TextRead as TextState } from "./spec-checklist";
import { boxText, oneBoxes, thingsIn } from "./spec-one-box";
import { changeWith, changedRows, changesOf, hasTakeAway, isChangeOf, isClearChangeOf, laterThan, takesAway, namesType, takesBack, type Change } from "./spec-changes";
import { isTextOf } from "./spec-compare";
import { findAnswers, findItem, type ResolvedCondition } from "./spec-condition-text";
import { PAGE_LINES, specQuotePlaces } from "./spec-quote";
import { headingText, ownTitle, type SpecSection } from "./spec-sections";
import { MAX_OPTION_CHARS, contentWords, optionKey, plainWords } from "./spec-texts";

// The questions that the text of a specification asks for (slice 11 Task 35, Part B). specChecklist reads tables only. For a text, a
// model call gives the questions, and code checks each one against the words of the specification.
//
// The model is less certain than a table, so each part of an item needs a quote of its own:
// - The item: the quote is in the text that code did not read, and it shares a word with the question. If not, code refuses the item.
// - The options, the required setting, the condition, and the place: the quote must support the value. If not, the item loses that part.
// - The required setting: the whole sentence must give it, and the sentence must be about the question.
// - A condition must name a question of the checklist and answers of that question. If that is not certain, the item has a doubt.
// The section keeps the count and the reason of each refusal (TextRead in spec-checklist.ts), and the text stays in notRead.
//
// The faults that an item of the model can give (spec-compare.ts):
// - missing, when no question of the build is near to it
// - options, for the answers that are missing, and only when the build has at least half of the list
// - required, and a condition that the build does not have
// - no-options, as for each list.
// Code changes no required setting from such an item. The fault goes to the correction call, which can keep the setting with a reason.
// It never gives a fault for a question, an answer, a type, or another condition that the build has. Those are doubts for the person. So
// Assist never removes a question because the model did not find it in the text.

// A quote is the words for one question. A longer one can support each question of a paragraph.
export const MAX_QUOTE_CHARS = 600;
// The text of a section with a table of questions is an introduction when it has no "?" and no more characters than this. It gets no
// call, and the person sees it (textNotChecked).
export const MAX_LEAD_CHARS = 200;
// The words about a question can be in the next sentences.
const NEAR_CHARS = 400;
// A quote with more places than this names no place.
const MAX_PLACES = 50;
const MAX_SHOWN_CHARS = 200;

const NOT_SAID = "not said";
// The setting of a question that a later sentence takes back. Only a call with later sentences can give it.
const NOT_ASKED_NOW = "not asked";
// Words that spec-answer-types.ts knows.
const TYPES = ["yes/no", "dropdown", "multi select", "tick box", "text", "text area", "number", "money", "percentage", "date", "address", "postcode", "email", "telephone", "table", "file upload", NOT_SAID];
const SETTINGS = ["required", "optional", NOT_SAID];

export type ListedQuestion = {
  quote: string;
  text: string;
  type: string;
  options: string[];
  optionsQuote: string;
  required: string;
  requiredQuote: string;
  conditionQuote: string;
  conditionQuestion: string;
  conditionAnswers: string[];
  placeQuote: string;
};

const described = (description: string) => ({ type: "string", description });
const PROPERTIES = {
  quote: described("The exact words of the specification that ask for this question."),
  text: described("The question for the client, in the words of the specification."),
  type: { type: "string", enum: TYPES, description: 'The type of the answer. "not said" when the text does not show it.' },
  options: { type: "array", items: { type: "string" }, description: "Each answer that the text lists. Empty when it lists none." },
  optionsQuote: described("The exact words that list the answers. Empty with no options."),
  required: { type: "string", enum: SETTINGS, description: "Only what the text says about this question." },
  requiredQuote: described('The exact words that say it. Empty for "not said".'),
  conditionQuote: described("The exact words that say when to ask the question. Empty when the text asks it in every case."),
  conditionQuestion: described("The text of the other question that the condition tests, as in your list or in the known questions. Empty with no condition."),
  conditionAnswers: { type: "array", items: { type: "string" }, description: "The answers of that other question that show this question. Empty with no condition." },
  placeQuote: described("The exact words that say if the question is for each item or one time for the policy. Empty when the text does not say it."),
};

const listedSchema = (properties: Record<string, unknown>) => object({ questions: { type: "array", description: "One item for each question that the section asks for.", items: object(properties, "One question.") } }, "The questions of one section.");
export const LISTED_SCHEMA = listedSchema(PROPERTIES);
export const CHANGED_LISTED_SCHEMA = listedSchema({ ...PROPERTIES, required: { ...PROPERTIES.required, enum: [...SETTINGS, NOT_ASKED_NOW], description: `Only what the text says about this question. "${NOT_ASKED_NOW}" when a later sentence takes the question back.` } });

const KEYS = Object.keys(PROPERTIES) as (keyof ListedQuestion)[];
const isObject = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);
const isTexts = (value: unknown): value is string[] => Array.isArray(value) && value.every((one) => typeof one === "string");

function isListed(value: unknown): value is ListedQuestion {
  if (!isObject(value) || Object.keys(value).length !== KEYS.length) return false;
  return KEYS.every((key) => (key === "options" || key === "conditionAnswers" ? isTexts(value[key]) : typeof value[key] === "string")) && TYPES.includes(value.type as string) && (SETTINGS.includes(value.required as string) || value.required === NOT_ASKED_NOW);
}

// Reads the shape of a reply strictly. withTextReads checks each value.
export function parseListed(value: unknown): { ok: true; questions: ListedQuestion[] } | { ok: false } {
  if (!isObject(value) || Object.keys(value).length !== 1 || !Array.isArray(value.questions) || !value.questions.every(isListed)) return { ok: false };
  return { ok: true, questions: value.questions };
}

// What the call of a section gave. failure is a text for the person.
export type TextRead = { questions: readonly ListedQuestion[] } | { failure: string };
// By the id of the section. A section with no entry had no call yet.
export type TextReads = Readonly<Record<string, TextRead>>;

const isLead = ({ text }: { text: string }) => !text.includes("?") && text.length <= MAX_LEAD_CHARS;

// True when a model must read the section:
// - code read no question in it, or
// - it has questions from a table, and also another table or more text than an introduction.
// A row with no clear question gives no call, because the compare shows each such row.
export function needsRead({ items, notRead }: ChecklistSection): boolean {
  return items.length === 0 ? notRead.length > 0 : notRead.some((part) => part.kind === "table" || (part.kind === "text" && !isLead(part)));
}

// The sections that get a call, in the order of the plan. A section on no page makes no question, so it gets none: the rules, the prices,
// and the wordings of a specification are mostly there. checklist is the one of code, with no reads.
// sections and changes are for the later sentences that change a question of a table (spec-changes.ts). Such a section gets a call too.
export function sectionsToRead(checklist: Checklist, { pages }: { pages: readonly { sectionIds: readonly string[] }[] }, sections: readonly SpecSection[] = [], changes: readonly Change[] = []): string[] {
  const needed = new Set(checklist.sections.filter((section) => needsRead(section) || hasChangedRow(section, sections, changes)).map(({ sectionId }) => sectionId));
  return pages.flatMap(({ sectionIds }) => sectionIds).filter((id) => needed.has(id));
}

export function hasChangedRow(section: ChecklistSection, sections: readonly SpecSection[], changes: readonly Change[]): boolean {
  const own = changes.length === 0 ? undefined : sections.find(({ id }) => id === section.sectionId);
  return own !== undefined && changedRows(section, laterThan(changes, own)).length > 0;
}

const unreadParts = ({ notRead }: ChecklistSection) => notRead.filter(({ kind }) => kind !== "row").map(({ text }) => text);

// The text that no call reads and that no table gives, for the person. It is empty for a section that gets a call.
export const textNotChecked = (section: ChecklistSection): string[] => (section.model !== undefined || section.items.length === 0 || needsRead(section) ? [] : unreadParts(section));

// general has the sentences about more than one subject that are not in the section (spec-general.ts). The caller adds them.
export type ListInput = { section: { title: string; text: string }; known: string[]; general?: string[]; changes?: string[] };

// The input of the call of one section: the whole text, or the parts that code did not read with the questions that code has. With a later sentence
// about a question of a table, the call gets the table too, because it must see what the sentence changes.
export function listInput(checklist: Checklist, sections: readonly SpecSection[], sectionId: string, changes: readonly Change[] = []): ListInput {
  const read = checklist.sections.find((one) => one.sectionId === sectionId);
  const section = sections.find(({ id }) => id === sectionId);
  if (read === undefined || section === undefined) throw new Error("The section is not in the specification.");
  const known = read.items.filter(({ from }) => from === undefined).map(({ text }) => text);
  return { section: { title: section.title, text: known.length === 0 || hasChangedRow(read, sections, changes) ? section.text : unreadParts(read).join("\n\n") }, known, ...changesOf(changes, section) };
}

const oneLine = (text: string) => text.replace(PAGE_LINES, " ").replace(/\s+/g, " ").trim();
const cut = (text: string) => (text.length > MAX_SHOWN_CHARS ? `${text.slice(0, MAX_SHOWN_CHARS)}…` : text);
const shares = (a: string, b: string) => {
  const words = contentWords(b);
  return [...contentWords(a)].some((word) => words.has(word));
};

const NEGATIVE = /\b(no|not|never|none|without|unless|except|nor)\b|n['’]t\b/i;
export const MUST = /\b(must|requir(e|es|ed)|mandatory|compulsory|needs?|needed|necessary|essential|always|ha(ve|s) to)\b/i;
export const NEED_NOT = /\b(optional(ly)?|not (be )?(required|mandatory|compulsory|needed|necessary|essential)|need not|do(es)? not (need|have)|no need|(can|may) be (left )?(empty|blank))\b|\bif (it is |they are )?(known|available)\b/i;
// "The optional legal cover" says nothing about the answer, so a word must not follow "optional" there.
const OPTIONAL_WORD = /\boptional(ly)?\b(?!\s+(?!(and|but|or|for|unless|when|if|here|now|too|also|in|on|questions?|answers?|fields?|details?)\b)\p{L})/iu;
// "Every answer is needed, except where we say that it is optional" is about each question, also about the ones that it does not mean. So
// it supports no setting.
export const ABOUT_ALL = /\b(every|each|all)( of)?( (the|these|those))? (answers?|questions?|facts?|fields?|details)\b/i;
// "We do not need the date of birth". With a condition, the text can ask for the fact in the other cases.
const NOT_ASKED = /\b(do(es)? not|do(es)?n['\u2019]t|never|no longer|need not|no need to)\s+(need|ask|want|require|collect|record|capture)\b/i;
const CLAUSE = /[,;]\s+|\bbut\b|\band (?=(we|you|they|it) )/i;
const LIMITED = /\b(if|when|where|unless|except|until|only)\b/i;
// The next sentence is about the same fact: "It is optional for a farm."
const GOES_ON = /^(it|this|that|they|these|those|the answer|both)\b/i;
export const PLACE_WORDS = /\b(each|every|per|all|policy|policies|whole|overall|once)\b/i;

// "We ask if there is a dog" asks for a fact, and it is no condition.
const ASKS_IF = /\b(asks?|know|says?|states?|confirms?|checks?|tells? us)( (them|you|the (client|customer|proposer|owner|broker)))? if\b/gi;

type Place = { start: number; end: number };
// sentencesAt gives the sentences that the place touches, and more of the next ones. An item of a list and a row of a table end a sentence.
type Finder = { find: (quote: string) => Place[]; wordsAt: (place: Place) => string; sentencesAt: (place: Place, more?: number) => Place[] };

export const SENTENCE_END = /[.!?]["'\u2019)\]]?\s+(?=[^\sa-z])|\n[ \t]*\n\s*|\n(?=[ \t]*([-*\u2022]|\d+[.)]|\|)\s?)/g;

// Finds a quote in the text of the section that no table of questions holds.
function finderOf(section: SpecSection, read: ChecklistSection): Finder {
  // The line of the heading is no part of the first sentence.
  const line = section.text.split("\n", 1)[0]!;
  const heading = headingText(line) === ownTitle(section) && line.trim() !== "" ? [line.length + 1] : [];
  const starts = [0, ...heading, ...[...section.text.matchAll(SENTENCE_END)].map((found) => found.index + found[0].length)];
  starts.sort((a, b) => a - b);
  const sentences = starts.map((start, index) => ({ start, end: starts[index + 1] ?? section.text.length }));
  const find = specQuotePlaces(section.text, MAX_PLACES);
  const known = read.items.map(({ text }) => plainWords(text));
  const parts = known.length === 0 ? [] : read.notRead.map(({ text }) => specQuotePlaces(text));
  const isKnownRow = ({ start }: Place) => {
    const from = section.text.lastIndexOf("\n", start - 1) + 1;
    const end = section.text.indexOf("\n", start);
    const line = section.text.slice(from, end === -1 ? undefined : end);
    return line.includes("|") && known.some((text) => ` ${plainWords(line)} `.includes(` ${text} `));
  };
  return {
    // The places with the same capital letters come first: "If there is a dog" can also be in "We ask if there is a dog".
    find: (quote) => {
      if (quote.trim() === "" || (known.length > 0 && !parts.some((one) => one(quote).length > 0))) return [];
      const places = find(quote).filter((place) => !isKnownRow(place));
      const isExact = ({ start, end }: Place) => section.text.slice(start, end) === quote.trim();
      return [...places.filter(isExact), ...places.filter((place) => !isExact(place))];
    },
    wordsAt: ({ start, end }) => oneLine(section.text.slice(start, end)),
    sentencesAt: ({ start, end }, more = 0) => {
      const first = sentences.findIndex((one) => one.end > start);
      const next = sentences.findIndex((one) => one.start >= end);
      return sentences.slice(first, (next === -1 ? sentences.length : next) + more);
    },
  };
}

type Dropped = Extract<TextState, { state: "read" }>["dropped"][number];
type Refused = Extract<TextState, { state: "read" }>["refused"][number];
// at is the place of the quote in the section.
// later has the later sentences that can change the question, and before has the old words near it. changed is what they changed.
type Draft = { item: ChecklistItem; listed: ListedQuestion; at: Place; finder: Finder; dropped: Dropped[]; later: readonly Change[]; before: string; changed?: NonNullable<ChecklistItem["changed"]> };

const markChanged = (draft: Draft, { text }: Change, more: { hasType?: true; hasCondition?: true; list?: string[] } = {}) => void (draft.changed = { text, before: draft.before, ...draft.changed, ...more });

// The place of the words about one part of an item: near the question, or with a word of it.
// A later sentence about the question comes first, because it wins.
function supportOf(draft: Draft, quote: string, part: { hasCondition?: true } = {}): string | null {
  const { item, at, finder, later } = draft;
  const change = changeWith(later, quote, item.text);
  if (change !== null) {
    markChanged(draft, change, part);
    return change.text;
  }
  const places = finder.find(quote).filter(({ start, end }) => (start <= at.end + NEAR_CHARS && end >= at.start - NEAR_CHARS) || shares(finder.wordsAt({ start, end }), item.text));
  return places.length === 0 ? null : finder.wordsAt(places[0]!);
}

function readOptions(draft: Draft): Pick<ChecklistItem, "options" | "optionsAre" | "other"> {
  const { listed, item } = draft;
  const none = { options: null, other: [] };
  const options = listed.options.map((option) => option.trim()).filter((option, index, all) => option !== "" && all.findIndex((one) => optionKey(one) === optionKey(option)) === index);
  if (options.length === 0) return none;
  if (item.type !== null && answerType(item.type).kind === "yes-no") {
    if (!options.every((option) => ["yes", "no"].includes(optionKey(option)))) draft.dropped.push({ itemId: item.id, part: "options", text: cut(options.join(", ")) });
    return none;
  }
  // A later sentence can give the whole list, or only the answer that it adds. Each answer must be in that sentence or in the old words.
  const inWords = (text: string, option: string) => plainWords(option) !== "" && ` ${plainWords(text)} `.includes(` ${plainWords(option)} `);
  const isOld = (option: string) => inWords(draft.before, option);
  const change = draft.later.find(({ text }) => isChangeOf(text, item.text) && (changeWith([{ text, start: 0, end: 0 }], listed.optionsQuote, item.text) !== null || options.some((option) => !isOld(option) && inWords(text, option)) || hasTakeAway(text)));
  if (change !== undefined && options.length > 1 && options.every((option) => option.length <= MAX_OPTION_CHARS && (isOld(option) || inWords(change.text, option)))) {
    markChanged(draft, change, { list: draft.later.filter(({ text }) => isChangeOf(text, item.text)).map(({ text }) => text) });
    return { options, optionsAre: { isOpen: true }, other: [] };
  }
  const words = supportOf(draft, listed.optionsQuote);
  const has = (option: string) => plainWords(option) !== "" && ` ${plainWords(words ?? "")} `.includes(` ${plainWords(option)} `);
  if (words !== null && options.length > 1 && options.every((option) => option.length <= MAX_OPTION_CHARS && has(option))) return { options, optionsAre: { isOpen: true }, other: [] };
  draft.dropped.push({ itemId: item.id, part: "options", text: cut(options.join(", ")) });
  return words === null ? none : { options: null, other: [{ heading: "Options", text: words }] };
}

const SETTINGS_READ: ReadonlySet<string> = new Set(["required", "optional"]);

// The required setting that a whole sentence gives, and that sentence. A quote can leave out the word that changes the meaning, and the
// sentence next to a question can be about another fact.
function readSetting(draft: Draft): { required: RequiredSetting | null; words: string | null } {
  const { listed, item, finder, at } = draft;
  const none = { required: null, words: null };
  if (listed.required === NOT_SAID) return none;
  const isRequired = (words: string) => MUST.test(words) && !NEED_NOT.test(words) && !NEGATIVE.test(words);
  const isOptional = (words: string) => NEED_NOT.test(words) && (OPTIONAL_WORD.test(words) || NEED_NOT.test(words.replace(/\boptional(ly)?\b/gi, " ")));
  const change = changeWith(draft.later, listed.requiredQuote, item.text);
  if (change !== null && ((listed.required === "optional" && isOptional(change.text)) || (listed.required === "required" && isRequired(change.text)))) {
    markChanged(draft, change);
    return { required: listed.required as RequiredSetting, words: change.text };
  }
  const quoted = finder.find(listed.requiredQuote).flatMap((place) => finder.sentencesAt(place));
  const wordsOf = (place: Place) => finder.wordsAt(place);
  const general = quoted.map(wordsOf).find((words) => ABOUT_ALL.test(words));
  if (general !== undefined) {
    draft.dropped.push({ itemId: item.id, part: "general", text: general });
    return none;
  }
  const asked = contentWords(item.text);
  const isAbout = (words: string) => sharedWith(asked, words) * 2 > asked.size;
  const isOwn = (place: Place) => (place.start < at.end && place.end > at.start) || isAbout(wordsOf(place));
  const found = quoted.find((place) => isOwn(place) && (listed.required === "optional" ? isOptional : isRequired)(wordsOf(place)));
  const own = finder.sentencesAt(at);
  const next = finder.sentencesAt(at, 1).slice(own.length).map(wordsOf).filter((words) => GOES_ON.test(words) || isAbout(words));
  const isTakenBack = listed.required === "required" && [...own.map(wordsOf), ...next].some((words) => NEED_NOT.test(words));
  if (found !== undefined && !isTakenBack) return { required: listed.required as RequiredSetting, words: wordsOf(found) };
  draft.dropped.push({ itemId: item.id, part: "required", text: cut(listed.requiredQuote || listed.required), ...(SETTINGS_READ.has(listed.required) ? { setting: listed.required as RequiredSetting } : {}) });
  return none;
}

function readPlace(draft: Draft): string | null {
  const { listed, item } = draft;
  if (listed.placeQuote.trim() === "") return null;
  const words = supportOf(draft, listed.placeQuote);
  if (words !== null && PLACE_WORDS.test(words)) return words;
  draft.dropped.push({ itemId: item.id, part: "place", text: cut(listed.placeQuote) });
  return null;
}

const sentenceOf = (finder: Finder, place: Place) => finder.sentencesAt(place).map(finder.wordsAt).join(" ");

// True when the part of the sentence up to the end of the quote says that the fact is not needed.
function isNotAsked(finder: Finder, at: Place): boolean {
  const start = finder.sentencesAt(at)[0]?.start ?? at.start;
  return NOT_ASKED.test(finder.wordsAt({ start, end: at.end }).split(CLAUSE).at(-1) ?? "") && !LIMITED.test(sentenceOf(finder, at));
}

// True when the sentence of a question asks a person for nothing. asks is the answer of the call that found the parts of a specification with no
// heading. When it says that a part asks nothing, a sentence about a document or a message is also a sign. In each other part, only a sentence that
// is a rule and no more is left out. The call for the suggestions can still give a question for the rule.
function asksNobody({ asks, text }: SpecSection, finder: Finder, at: Place): boolean {
  const sentences = finder.sentencesAt(at);
  return asks === undefined ? false : asks ? isOnlyRule(text, sentences) : tellsOnly(text, at, sentences);
}

const typeOf = (type: string) => (type === NOT_SAID ? null : type);

// Makes the items of one reply, with no condition. A question that a table has gives no item. One question two times at one place gives one item, and a line when its parts differ.
function draftsOf(section: SpecSection, read: ChecklistSection, listed: readonly ListedQuestion[], allLater: readonly Change[], earlier: readonly ChecklistItem[], texts: readonly string[]): { drafts: Draft[]; refused: Refused[] } {
  const finder = finderOf(section, read);
  // A question that a later sentence took back leaves its number free, and no other question gets it.
  const firstNumber = 1 + Math.max(0, ...read.items.map(({ id }) => Number(/item:(\d+)$/.exec(id)?.[1] ?? 0)));
  const drafts: Draft[] = [];
  const refused: Refused[] = [];
  for (const one of listed) {
    const text = oneLine(one.text);
    // A sentence that is more about another question changes nothing here.
    const later = allLater.filter((sentence) => isClearChangeOf(sentence.text, text, texts));
    if (read.items.some((item) => isTextOf(item, text))) continue;
    const places = finder.find(one.quote);
    const isSame = (draft: Draft) => plainWords(draft.item.text) === plainWords(text);
    const free = places.filter(({ start }) => !drafts.some((draft) => isSame(draft) && draft.at.start === start));
    const at = free.find((place) => !isNotAsked(finder, place)) ?? free[0];
    // The place of a later sentence that only changes a question of an earlier section.
    const inChange = places.length === 0 ? undefined : allLater.find(({ start, end }) => section.start + places[0]!.start < end && section.start + places[0]!.end > start);
    const back = one.required === NOT_ASKED_NOW ? changeWith(later, one.requiredQuote, text) : null;
    const unclear = one.required === NOT_ASKED_NOW && back === null ? changeWith(allLater, one.requiredQuote, text) : null;
    const refuse = (why: Refused["why"]) => void refused.push({ text: cut(text === "" ? one.quote : text), why });
    if (places.length === 0) refuse("no-quote");
    else if (places[0]!.end - places[0]!.start > MAX_QUOTE_CHARS) refuse("long-quote");
    else if (!shares(finder.wordsAt(places[0]!), text)) refuse("other-words");
    else if (back !== null && takesBack(back.text)) refused.push({ text: cut(text), why: "taken-back", sentence: back.text });
    else if (inChange !== undefined && earlier.some((item) => isTextOf(item, text))) refused.push({ text: cut(text), why: "changes-earlier", sentence: inChange.text });
    else if (at !== undefined && isNotAsked(finder, at)) refused.push({ text: cut(text), why: "not-asked", sentence: sentenceOf(finder, at) });
    else if (at !== undefined && asksNobody(section, finder, at)) refused.push({ text: cut(text), why: "no-ask", sentence: sentenceOf(finder, at) });
    else if (at !== undefined) {
      const item: ChecklistItem = {
        id: `${read.sectionId}/item:${firstNumber + drafts.length}`,
        sectionId: read.sectionId,
        ref: null,
        text,
        type: typeOf(one.type),
        options: null,
        required: null,
        condition: null,
        notes: null,
        other: [],
        from: { by: "model", quote: finder.wordsAt(at), start: section.start + at.start, end: section.start + at.end, sentence: sentenceOf(finder, at) },
      };
      const draft: Draft = { item, listed: one, at, finder, dropped: [], later, before: finder.wordsAt({ start: Math.max(0, at.start - NEAR_CHARS), end: at.end + NEAR_CHARS }) };
      if (unclear !== null) refused.push({ text: cut(text), why: "change-unclear", sentence: unclear.text });
      const change = item.type === null ? undefined : later.find((sentence) => isChangeOf(sentence.text, text) && namesType(sentence.text, one.type));
      if (change !== undefined) markChanged(draft, change, { hasType: true });
      drafts.push(draft);
    } else {
      const partsOf = ({ quote: _quote, text: _text, ...parts }: ListedQuestion) => JSON.stringify(parts);
      if (!drafts.some((draft) => isSame(draft) && partsOf(draft.listed) === partsOf(one))) refuse("two-times");
    }
  }
  return inOneBox(section, drafts, refused);
}

// The questions that the text puts in one box are one question (spec-one-box.ts). A list of answers or a yes/no question is never a part of a box, and
// two questions for one thing are not clear, so nothing changes then.
function inOneBox({ text }: SpecSection, from: Draft[], refused: Refused[]): { drafts: Draft[]; refused: Refused[] } {
  let drafts = from;
  for (const box of oneBoxes(text)) {
    const inside = drafts.filter(({ at }) => at.start < box.end && at.end > box.start).map((draft) => ({ draft, things: thingsIn(box, draft.item.text) })).filter(({ things }) => things.length > 0);
    const whole = inside.find(({ things }) => things.length > 1)?.draft;
    const single = inside.filter(({ things }) => things.length === 1);
    if (inside.length < 2 || inside.length - single.length > 1 || new Set(single.map(({ things }) => things[0])).size < single.length) continue;
    if (inside.some(({ draft: { listed } }) => listed.options.length > 0 || listed.type === "yes/no" || listed.type === "table")) continue;
    const kept = whole ?? single[0]!.draft;
    const { finder } = kept;
    const place = { start: box.start, end: box.end };
    const offset = kept.item.from!.start - kept.at.start;
    const joined: Draft = whole ?? { ...kept, at: place, item: { ...kept.item, text: boxText(box), type: null, from: { ...kept.item.from!, quote: finder.wordsAt(place), start: offset + place.start, end: offset + place.end, sentence: sentenceOf(finder, place) } } };
    refused.push(...inside.flatMap(({ draft }) => (draft === whole ? [] : [{ text: cut(draft.item.text), why: "in-one-box" as const, sentence: sentenceOf(finder, place) }])));
    const parts = new Set(inside.map(({ draft }) => draft));
    drafts = drafts.flatMap((draft) => (draft === kept ? [joined] : parts.has(draft) ? [] : [draft]));
  }
  return { drafts, refused };
}

const sharedWith = (words: ReadonlySet<string>, text: string) => [...contentWords(text)].filter((word) => words.has(word)).length;

// The question and the answers that the words of a condition name, or null when that is not certain. The model chose them, and code
// checks that both exist, that the words support them, and that no other question or answer fits as well.
function resolve(words: string, draft: Draft, items: readonly ChecklistItem[]): ResolvedCondition | null {
  const { listed, item } = draft;
  const controller = findItem(listed.conditionQuestion, items, item.sectionId);
  if (controller === null || controller.id === item.id || listed.conditionAnswers.length === 0) return null;
  const read = listed.conditionAnswers.map((answer) => findAnswers(answer, controller));
  if (read.some((answers) => answers === null)) return null;
  const answers = [...new Set(read.flatMap((one) => one ?? []))];
  const own = contentWords(words);
  const named = sharedWith(own, controller.text);
  const others = items.filter((one) => one.id !== controller.id && one.id !== item.id && plainWords(one.text) !== plainWords(controller.text));
  const isNegative = NEGATIVE.test(words);
  const kindOf = ({ type }: ChecklistItem) => (type === null ? null : answerType(type).kind);
  if (controller.options === null) {
    const isClear = named > 0 && !others.some((one) => kindOf(one) === "yes-no" && sharedWith(own, one.text) > named);
    return isClear && answers.length === 1 && isNegative === (optionKey(answers[0]!) === "no") ? { itemId: controller.id, answers } : null;
  }
  const fit = (option: string) => sharedWith(own, option) / Math.max(contentWords(option).size, 1);
  const least = Math.min(...answers.map(fit));
  const isClear = !isNegative && least > 0 && !controller.options.some((option) => !answers.includes(option) && fit(option) >= least);
  const isOther = named === 0 && others.some((one) => answers.every((answer) => one.options?.some((option) => optionKey(option) === optionKey(answer))));
  return isClear && !isOther ? { itemId: controller.id, answers } : null;
}

function withCondition(draft: Draft, items: readonly ChecklistItem[], limit: string | null): ChecklistItem {
  const item = withParts(draft, items, limit);
  return draft.changed === undefined ? item : { ...item, changed: draft.changed };
}

// The question of a table after a later sentence. null is a question that the sentence takes back. Each part that the sentence does not give
// stays. refused is there when code cannot read what the sentence changes.
function changeRow(item: ChecklistItem, listed: ListedQuestion, allLater: readonly Change[], items: readonly ChecklistItem[], texts: readonly string[]): { item: ChecklistItem | null; refused?: Refused; dropped?: Dropped[] } | null {
  const later = allLater.filter((sentence) => isClearChangeOf(sentence.text, item.text, texts));
  const changeIn = (sentences: readonly Change[]) => changeWith(sentences, listed.quote, item.text) ?? changeWith(sentences, listed.requiredQuote, item.text);
  const change = changeIn(later);
  if (change === null) {
    const other = changeIn(allLater);
    return other === null ? null : { item, refused: { text: cut(item.text), why: "change-unclear", sentence: other.text } };
  }
  if (listed.required === NOT_ASKED_NOW && takesBack(change.text)) return { item: null, refused: { text: cut(item.text), why: "taken-back", sentence: change.text } };
  const finder: Finder = { find: () => [], wordsAt: () => "", sentencesAt: () => [] };
  const draft: Draft = { item, listed, at: { start: 0, end: 0 }, finder, dropped: [], later, before: [...(item.options ?? []), item.notes ?? "", ...item.other.map(({ text }) => text)].join("\n") };
  const next = { ...item };
  const { options, optionsAre } = readOptions(draft);
  if (options !== null && draft.changed !== undefined) {
    // The model can leave out an old answer. It stays when no sentence takes it away.
    const old = (item.options ?? []).filter((option) => !options.some((one) => optionKey(one) === optionKey(option)) && !takesAway(draft.changed?.list ?? [], option));
    Object.assign(next, { options: [...old, ...options], optionsAre: item.optionsAre ?? { isOpen: optionsAre?.isOpen === true && item.options === null } });
  }
  const { required } = readSetting(draft);
  if (required !== null) next.required = required;
  // A later sentence can change the setting in words that code cannot read. The other parts of the row are old words, so they have no line.
  const dropped = required === null && SETTINGS_READ.has(listed.required) && listed.required !== item.required ? draft.dropped.filter(({ part }) => part === "required") : [];
  if (listed.type !== NOT_SAID && listed.type !== item.type && namesType(change.text, listed.type)) {
    next.type = listed.type;
    markChanged(draft, change, { hasType: true });
  }
  const words = listed.conditionQuote.trim() === "" ? null : supportOf(draft, listed.conditionQuote, { hasCondition: true });
  if (words !== null) {
    const shownBy = resolve(words, draft, items);
    const { doubt: _doubt, shownBy: _shownBy, ...rest } = next;
    if (shownBy === null) return { item: { ...rest, condition: null, required: null, ...(next.required === "required" ? { requiredWords: change.text } : {}), doubt: { text: words, canHide: true }, changed: draft.changed! }, dropped };
    return { item: { ...rest, condition: words, shownBy, required: next.required === "optional" ? "optional" : "conditional", changed: draft.changed! }, dropped };
  }
  return draft.changed === undefined ? { item, refused: { text: cut(item.text), why: "change-unclear", sentence: change.text } } : { item: { ...next, changed: draft.changed }, dropped };
}

function withParts(draft: Draft, items: readonly ChecklistItem[], limit: string | null): ChecklistItem {
  const { listed, finder, dropped } = draft;
  const parts = { ...draft.item, ...readOptions(draft) };
  const { required, words: settingWords } = readSetting(draft);
  const from = parts.from === undefined || settingWords === null ? {} : { from: { ...parts.from, setting: settingWords } };
  const item = { ...parts, ...from, required, notes: readPlace(draft) };
  const lost = required === "required" && settingWords !== null ? { requiredWords: settingWords } : {};
  const isAsked = `${listed.conditionQuote}${listed.conditionQuestion}${listed.conditionAnswers.join("")}`.trim() !== "";
  const words = isAsked ? supportOf(draft, listed.conditionQuote, { hasCondition: true }) : null;
  if (isAsked && words === null) {
    dropped.push({ itemId: item.id, part: "condition", text: cut(listed.conditionQuote || listed.conditionQuestion) });
    return { ...item, required: null, ...lost };
  }
  const shownBy = words === null ? null : resolve(words, draft, items);
  if (words !== null && shownBy !== null) return { ...item, required: required === "required" ? "conditional" : required, condition: words, shownBy };
  // The words that can limit the question: those of the model, of the setting, of the quote, or of a sentence about the whole section.
  const own = [finder.wordsAt(draft.at), settingWords, required === "required" ? sentenceOf(finder, draft.at) : null].find((one) => one !== null && hasConditionWords(one.replace(ASKS_IF, " ")) && !isRule(one) && !(required === "optional" && NEED_NOT.test(one)));
  const doubt = words ?? own ?? limit;
  return doubt === null ? item : { ...item, required: null, ...lost, doubt: { text: doubt, canHide: true } };
}

// A sentence about all questions is there one time.
function droppedOf(drafts: readonly Draft[]): Dropped[] {
  const all = drafts.flatMap(({ dropped }) => dropped);
  return all.filter((one, index) => one.part !== "general" || all.findIndex(({ part, text }) => part === "general" && text === one.text) === index);
}

// The checklist with the questions of the calls. sectionIds are the sections that need a call (sectionsToRead). It never changes the items
// of code, and the text stays in notRead. Only a row with an accepted question leaves it.
// Only a later sentence changes an item of code (changes, spec-changes.ts).
export function withTextReads(from: Checklist, sections: readonly SpecSection[], sectionIds: readonly string[], reads: TextReads, changes: readonly Change[] = []): Checklist {
  const byId = new Map(sections.map((section) => [section.id, section]));
  const needed = new Set(sectionIds);
  const rowChanges = new Map<string, Refused[]>();
  const rowDropped = new Map<string, Dropped[]>();
  const all = from.sections.flatMap(({ items }) => items);
  const texts = [...all.map(({ text }) => text), ...Object.values(reads).flatMap((one) => ("questions" in one ? one.questions.map(({ text }) => oneLine(text)) : []))];
  const checklist: Checklist = {
    ...from,
    sections: from.sections.map((section) => {
      const [own, given] = [byId.get(section.sectionId), reads[section.sectionId]];
      if (own === undefined || given === undefined || !needed.has(section.sectionId) || !("questions" in given) || changes.length === 0) return section;
      const later = laterThan(changes, own);
      const refused: Refused[] = [];
      const dropped: Dropped[] = [];
      const items = section.items.flatMap((item) => {
        const listed = given.questions.find(({ text }) => isTextOf(item, oneLine(text)));
        const next = listed === undefined ? null : changeRow(item, listed, later, all, texts);
        if (next === null) return [item];
        if (next.refused !== undefined) refused.push(next.refused);
        dropped.push(...(next.dropped ?? []));
        return next.item === null ? [] : [next.item];
      });
      rowChanges.set(section.sectionId, refused);
      rowDropped.set(section.sectionId, dropped);
      return { ...section, items };
    }),
  };
  const isRow = (sectionId: string, text: string) => from.sections.some((section) => section.sectionId === sectionId && section.items.some((item) => isTextOf(item, oneLine(text))));
  // The questions of the sections so far. A later sentence that changes one of them is no question of its own section.
  const earlier: ChecklistItem[] = [];
  const read = checklist.sections.map((section) => {
    const [own, given] = [byId.get(section.sectionId), reads[section.sectionId]];
    if (own === undefined || given === undefined || !needed.has(section.sectionId) || !("questions" in given)) {
      earlier.push(...section.items);
      return null;
    }
    const found = draftsOf(own, section, given.questions.filter(({ text }) => !isRow(section.sectionId, text)), laterThan(changes, own), earlier, texts);
    earlier.push(...section.items, ...found.drafts.map(({ item }) => item));
    return { section: own, drafts: found.drafts, refused: [...(rowChanges.get(section.sectionId) ?? []), ...found.refused] };
  });
  // A condition can name a question of another section, so all the items come first.
  const items = checklist.sections.flatMap((section, index) => {
    const drafts = read[index]?.drafts ?? [];
    return [...section.items, ...drafts.map((draft) => ({ ...draft.item, ...readOptions({ ...draft, dropped: [] }) }))];
  });
  return {
    ...checklist,
    sections: checklist.sections.map((section, index): ChecklistSection => {
      if (!needed.has(section.sectionId)) return section;
      const found = read[index];
      const given = reads[section.sectionId];
      if (found === null || found === undefined) return { ...section, model: given !== undefined && "failure" in given ? { state: "failed", why: given.failure } : { state: "not-run" } };
      const { drafts, refused, section: own } = found;
      const limit = sectionLimit(section);
      const added = drafts.map((draft) => withCondition(draft, items, limit));
      const rows = new Set(drafts.map(({ at }) => own.text.slice(own.text.lastIndexOf("\n", at.start - 1) + 1).split("\n", 1)[0]!.trim()));
      return { ...section, items: [...section.items, ...added], notRead: section.notRead.filter(({ kind, text }) => kind !== "row" || !rows.has(text)), model: { state: "read", refused, dropped: [...(rowDropped.get(section.sectionId) ?? []), ...droppedOf(drafts)] } };
    }),
  };
}
