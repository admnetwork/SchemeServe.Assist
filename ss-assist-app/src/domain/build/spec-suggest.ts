import { RESERVED_PAGE_IDS, isSelect, takesAnswer, type NewQuestion } from "../change/one-change";
import { isMultiRow } from "../question-set/control-types";
import type { ParseIssue } from "../question-set/parse";
import type { Question, QuestionSet, TableColumn } from "../question-set/types";
import { changesOf, type Change } from "./spec-changes";
import { shownWhen, type ShownWhen } from "./rules/shown-when";
import { checkBodyHtml } from "./endorsements/markdown";
import { applyAll, checksOf, newFailures, object, text, type BuildChange } from "./spec-build";
import { canMisread, readNames } from "./spec-names";
import { specQuoteFinder } from "./spec-quote";
import { specOutline, type Marked } from "./spec-rule-text";
import { isPromptOption } from "./spec-rule-notes";
import type { SpecSection } from "./spec-sections";
import { specParts, type SuggestPart } from "./spec-suggest-parts";
import { MAX_OPTION_CHARS, canBeSameWords, contentWords, countWords, hasAllOf, optionKey, plainWords } from "./spec-texts";

// The questions that a specification needs but does not ask for (slice 11 Task 34). A rating, referral, or decline rule can
// need an answer that no question gives. Each model call reads one part of the specification (spec-suggest-parts.ts) and the
// questions of the finished build. The calls run after the correction (spec-correct-loop.ts), and they change nothing. The module makes no network call.
//
// A suggestion is never in the set before the person accepts it. The accepted suggestions are not a part of SpecBuild:
// withAccepted puts them on the set of the build each time. There are two reasons:
// - The compare with the specification would call such a question invented, and the correction would remove it.
// - An undo removes one item of a list, and a section can run again under it.
//
// The specification is the text of a client, so the reply can have wrong or strange suggestions. Code checks each one, and it
// drops and counts each one that fails. The quote that a person reads is the text of the specification, not of the reply.

// The compact list of the questions. columns is for a table only, and moreOptions is the count of the options that are not
// in the list. The name of a column is "<table>_<column>".
export type SetField = { name: string; text: string; type: string; options?: string[]; moreOptions?: number };
export type SetPage = { id: string; title: string; questions: (SetField & { columns?: SetField[] })[] };
export type SuggestInput = { sections: { title: string; above: string[]; text: string }[]; otherSections: string[]; pages: SetPage[]; shownWhen?: ShownWhen[]; changes?: string[]; facts?: { rule: string; fact: string }[] };

// A list of a reference scheme can have thousands of answers, and the model needs only their kind.
export const MAX_SHOWN_OPTIONS = 40;

function fieldOf(name: string, { text: words, controlType, options }: Question | TableColumn): SetField {
  const answers = (options ?? []).flatMap(({ value }) => value ?? []);
  const more = answers.length - MAX_SHOWN_OPTIONS;
  return { name, text: words ?? "", type: controlType ?? "", ...(answers.length === 0 ? {} : { options: answers.slice(0, MAX_SHOWN_OPTIONS) }), ...(more > 0 ? { moreOptions: more } : {}) };
}

const isAnswered = ({ controlType }: Question | TableColumn) => controlType !== null && takesAnswer(controlType);

// Core's own pages are not in the list, because no new question can go there. The check of the suggestions reads them.
export function pagesOf(set: QuestionSet): SetPage[] {
  return set.questionPages.flatMap(({ questionPageId: id, pageTitle, isPostQuote, questions }) => {
    if (id === null || id.trim() === "" || isPostQuote || RESERVED_PAGE_IDS.includes(id)) return [];
    const list = questions.filter(isAnswered).map((question) => {
      const name = question.formName ?? "";
      return { ...fieldOf(name, question), ...(isMultiRow(question.controlType) ? { columns: question.columns.filter(isAnswered).map((column) => fieldOf(`${name}_${column.formName ?? ""}`, column)) } : {}) };
    });
    return [{ id, title: pageTitle ?? "", questions: list }];
  });
}

const MAX_REPEAT_CHARS = 100;

// The input of the call of one part. A text above goes with the first section that needs it. The next sections get only its
// first line, so that the input does not grow with the number of the sections. The model gets the titles of the other sections, so that it knows what it does not see.
export function suggestInput(set: QuestionSet, sections: readonly SpecSection[], { pieces }: SuggestPart, changes?: readonly Change[]): SuggestInput {
  const sent = new Set<string>();
  const once = (words: string) => {
    if (!sent.has(words)) return sent.add(words), words;
    const line = words.split("\n")[0]!.slice(0, MAX_REPEAT_CHARS);
    return line === words ? words : `${line}\n[…]`;
  };
  const own = new Set(pieces.map(({ key }) => key.replace(/\..*$/, "")));
  return {
    sections: pieces.map(({ title, above, text: words, lead }) => ({ title, above: above.map(once), text: `${lead}${words}` })),
    otherSections: sections.filter(({ id }) => !own.has(id)).map(({ title }) => title),
    pages: pagesOf(set),
    shownWhen: shownWhen(set),
    ...changesOf(changes, sections.find(({ id }) => own.has(id))),
  };
}

// The types that a suggestion can have. Each one works on a page and in each kind of table. The "Client." types are not here,
// because SchemeServe has one place for each of them.
export const SUGGEST_TYPES = ["YesNo", "DropDown", "Number", "Money", "Percentage", "DatePicker", "Postcode", "Text", "TextArea"] as const;

// quotes has the words of each rule that needs the answer. table is the form name of the table, or null for a question of the
// policy. page is then the id of its page.
export type SuggestedQuestion = { quotes: string[]; question: string; controlType: string; options: string[]; table: string | null; page: string | null; reason: string };
// question is the form name of a question of the set.
export type SuggestedNote = { question: string; note: string };
// A question of the set that gives the fact of a rule, but not in each case of the rule. hidden: its conditions hide it in some of them.
// options: its list stops before the limit of the rule. The person then changes that question, and the set gets no second one.
export const GIVEN_REASONS = ["hidden", "options"] as const;
export type GivenFact = SuggestedNote & { why: (typeof GIVEN_REASONS)[number] };
// A reply from before this field has no given.
export type SuggestReply = { suggestions: SuggestedQuestion[]; notes: SuggestedNote[]; given?: GivenFact[] };

const nameOrNull = (description: string) => ({ anyOf: [text, { type: "null" }], description });

// The schema of the reply. It is the same for each call.
export const SUGGEST_REPLY_SCHEMA = object(
  {
    suggestions: {
      type: "array",
      description: "The questions that a rule of the specification needs and that the set does not ask.",
      items: object(
        {
          quotes: { type: "array", description: "The exact words of each rule that needs the answer, with one item for each rule.", items: text },
          question: { ...text, description: "The text of the new question." },
          controlType: { type: "string", enum: SUGGEST_TYPES },
          options: { type: "array", description: "The answers of a DropDown, or an empty list.", items: text },
          table: nameOrNull("The name of the table when each item needs its own answer, or null for a question of the policy."),
          page: nameOrNull("The id of the page for a question of the policy, or null for a question of a table."),
          reason: { ...text, description: "One plain sentence: why the rule needs the answer." },
        },
        "One question that is missing.",
      ),
    },
    notes: {
      type: "array",
      description: "The questions of the set whose words and answer type do not fit.",
      items: object({ question: { ...text, description: "The name of the question." }, note: { ...text, description: "One plain sentence: what does not fit." } }, "One question that is odd."),
    },
    given: {
      type: "array",
      description: "The questions of the set that give the fact of a rule, but not in each case of the rule.",
      items: object(
        {
          question: { ...text, description: "The name of the question." },
          why: { type: "string", enum: GIVEN_REASONS, description: "hidden: its conditions hide it in some cases of the rule. options: its list stops before the number that the rule tests." },
          note: { ...text, description: "One plain sentence: which rule needs the fact, and what the question does not give." },
        },
        "One question that gives the fact only in part.",
      ),
    },
  },
  "The questions that are missing, and the questions that are odd.",
);

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);
const hasExactly = (value: unknown, keys: readonly string[]): value is Record<string, unknown> => isRecord(value) && Object.keys(value).length === keys.length && keys.every((key) => Object.hasOwn(value, key));
const isFull = (value: unknown): value is string => typeof value === "string" && value.trim() !== "";
const isName = (value: unknown): value is string | null => value === null || typeof value === "string";

const SUGGESTION_KEYS = ["question", "controlType", "options", "table", "page", "reason"];

// The quotes of a suggestion, or null. A reply from before 2026-12-31 has one text in "quote".
function quotesOf(value: unknown): string[] | null {
  if (hasExactly(value, ["quote", ...SUGGESTION_KEYS])) return isFull(value.quote) ? [value.quote.trim()] : null;
  if (!hasExactly(value, ["quotes", ...SUGGESTION_KEYS]) || !Array.isArray(value.quotes)) return null;
  const quotes: unknown[] = value.quotes;
  return quotes.every((quote) => typeof quote === "string") ? quotes.map((quote) => quote.trim()).filter((quote) => quote !== "") : null;
}

function readSuggestion(value: unknown): SuggestedQuestion | null {
  const quotes = quotesOf(value);
  if (quotes === null || !isRecord(value)) return null;
  const { question, controlType, options, table, page, reason } = value;
  if (!isFull(question) || !isFull(controlType) || !isFull(reason) || !isName(table) || !isName(page)) return null;
  if (!Array.isArray(options) || !options.every((option): option is string => typeof option === "string")) return null;
  // An empty name says the same as null.
  return { quotes, question: question.trim(), controlType, options: [...options], table: table?.trim() || null, page: page?.trim() || null, reason: reason.trim() };
}

function readNote(value: unknown): SuggestedNote | null {
  return hasExactly(value, ["question", "note"]) && isFull(value.question) && isFull(value.note) ? { question: value.question.trim(), note: value.note.trim() } : null;
}

function readGivenFact(value: unknown): GivenFact | null {
  if (!hasExactly(value, ["question", "why", "note"])) return null;
  const { why, ...rest } = value;
  const [note, reason] = [readNote(rest), GIVEN_REASONS.find((one) => one === why)];
  return note === null || reason === undefined ? null : { ...note, why: reason };
}

// Read the form of a reply strictly. checkSuggestions judges the contents, so that one wrong suggestion does not lose the
// others. It never throws.
export function parseSuggestReply(value: unknown): { ok: true; reply: SuggestReply } | { ok: false; issues: ParseIssue[] } {
  try {
    const hasGiven = isRecord(value) && Object.hasOwn(value, "given");
    if (!hasExactly(value, ["suggestions", "notes", ...(hasGiven ? ["given"] : [])])) return { ok: false, issues: [{ path: "$", message: "expected an object with only suggestions, notes, given" }] };
    const issues: ParseIssue[] = [];
    const listOf = <T>(key: string, list: unknown, read: (item: unknown) => T | null): T[] => {
      const items = Array.isArray(list) ? list.map(read) : [null];
      if (items.includes(null)) issues.push({ path: `$.${key}`, message: "expected a list of items in the form of the schema" });
      return items.filter((item) => item !== null);
    };
    const reply = { suggestions: listOf("suggestions", value.suggestions, readSuggestion), notes: listOf("notes", value.notes, readNote), ...(hasGiven ? { given: listOf("given", value.given, readGivenFact) } : {}) };
    return issues.length > 0 ? { ok: false, issues } : { ok: true, reply };
  } catch {
    // A getter or a proxy in the input can throw. Fixed text only.
    return { ok: false, issues: [{ path: "$", message: "could not be read" }] };
  }
}

// A rule that needs the answer of a suggestion. quote is the text of the specification around the words that the model quoted
// (spec-rule-text.ts), and mark is the place of these words in it. whole has all the text of the section and of what it is
// under, and sectionId is the section. at is the place of these words in the specification.
export type RulePlace = { quote: string; mark: { start: number; end: number }; whole: Marked; sectionId: string; at: number };

// A suggestion that code accepted. It has the first rule itself, and more has the other rules in the order of the
// specification. near has the text of each other suggestion that can ask for the same fact. unused has the words of the model
// that name no rule. more and unused are not there when they are empty.
// isWritten: the person wrote the question, so reason is empty.
export type Suggestion = RulePlace & { id: string; text: string; type: string; options: string[]; table: string | null; page: string | null; reason: string; near: string[]; more?: RulePlace[]; unused?: string[]; isWritten?: true };

// Each rule that needs the answer, in the order of the specification.
export function placesOf({ quote, mark, whole, sectionId, at, more = [] }: RulePlace & Pick<Suggestion, "more">): RulePlace[] {
  return [{ quote, mark, whole, sectionId, at }, ...more];
}

// Why code does not use a suggestion.
// - quote: the specification does not have the words. short-quote: one word does not name a rule. no-quote: the model gave none.
//   One good quote is sufficient.
// - type, options, long-option: SchemeServe or this module does not permit them.
// - table: the set has no such table.
// - asked: the set has a question with the same words in the same place.
// - refused: the apply or a check of the set refuses the question.
export type WhyNot = "quote" | "short-quote" | "no-quote" | "type" | "options" | "long-option" | "table" | "asked" | "refused";
// - quote: the words of the model that the specification does not have. The sign between two quotes is '", "'.
// - same: the text of the question that has the same words.
export type DroppedSuggestion = { text: string; why: WhyNot; quote?: string; same?: string };
export type SuggestionNote = { name: string; text: string; note: string };
export type CheckedSuggestions = { suggestions: Suggestion[]; dropped: DroppedSuggestion[]; notes: SuggestionNote[]; droppedNotes: number };

// place is the form name of the table, or null for a question of the policy.
type Asked = { name: string; text: string; place: string | null; isTable: boolean; answers: string[] };

function askedIn(set: QuestionSet): Asked[] {
  return set.questionPages.flatMap((page) => page.questions).filter(isAnswered).flatMap((question) => {
    const name = question.formName ?? "";
    const answers = ({ options }: Question | TableColumn) => answersOf((options ?? []).flatMap(({ value }) => value ?? []));
    return [{ name, text: question.text ?? "", place: null, isTable: isMultiRow(question.controlType), answers: answers(question) }, ...question.columns.filter(isAnswered).map((column) => ({ name: `${name}_${column.formName ?? ""}`, text: column.text ?? "", place: name, isTable: false, answers: answers(column) }))];
  });
}

// The text in lower case, with one space between its words, and without the signs at its end.
function sameKey(words: string): string {
  const plain = words.normalize("NFC").toLowerCase().trim().replace(/\s+/g, " ");
  let end = plain.length;
  while (end > 0 && " .,:;?!".includes(plain[end - 1]!)) end -= 1;
  return plain.slice(0, end);
}

// True only when nothing but capital letters, spaces, and the signs at the end differ. "Over 5?" and "Over -5?" are two
// questions. Each other near match is for the person (likeFinder).
const isSameText = (a: string, b: string) => sameKey(a) === sameKey(b);

const askedAs = (set: QuestionSet, { text: words, table }: Pick<Suggestion, "text" | "table">) => askedIn(set).find((one) => one.place === table && isSameText(one.text, words))?.text;

const MIN_SAME_ANSWERS = 3;

// True when two lists have the same answers, but one of them can have one more, such as "Other". Two answers, such as Yes and No, show nothing.
function hasSameAnswers(a: readonly string[], b: readonly string[]): boolean {
  const [short, long] = [a, b].map((list) => new Set(list.map(optionKey))).sort((x, y) => x.size - y.size) as [Set<string>, Set<string>];
  return short.size >= MIN_SAME_ANSWERS && long.size - short.size <= 1 && [...short].every((answer) => long.has(answer));
}
const hasSameWord = (a: ReadonlySet<string>, b: ReadonlySet<string>) => [...a].some((word) => b.has(word));

// Finds the text of a question of the set that can be the same as a suggestion, for the person to compare, or null. The set
// changes when a section runs again, so the caller makes a finder for each set. It reads the words of the set one time. own
// is the name of the suggestion in the set.
export function likeFinder(set: QuestionSet): (suggestion: Compared, own?: string) => string | null {
  const find = nearFinder(set);
  return (suggestion, own) => find(suggestion, own)?.text ?? null;
}

type Compared = Pick<Suggestion, "text" | "table"> & Partial<Pick<Suggestion, "options">>;
export type NearQuestion = { name: string; text: string };
// The same, with the name of the question in the set.
export function nearFinder(set: QuestionSet): (suggestion: Compared, own?: string) => NearQuestion | null {
  const asked = askedIn(set).map((one) => ({ ...one, content: contentWords(one.text), count: countWords(one.text) }));
  // The questions that have a word. A question with no equal word is never a near match.
  const byWord = new Map<string, number[]>();
  for (const [index, { content, count }] of asked.entries()) {
    for (const word of new Set([...content, ...count])) {
      const list = byWord.get(word);
      if (list === undefined) byWord.set(word, [index]);
      else list.push(index);
    }
  }
  return ({ text: words, table, options = [] }, own) => {
    const [content, count] = [contentWords(words), countWords(words)];
    const found = new Set([...content, ...count].flatMap((word) => byWord.get(word) ?? []));
    const others = [...found].sort((a, b) => a - b).map((index) => asked[index]!).filter(({ name }) => name !== own && name !== table);
    // "Heating" can be "What type of heating does the property have?". The name of a table only says what its items are.
    const near = others.find((other) => canBeSameWords(other.content, content)) ?? others.find((other) => !other.isTable && hasAllOf(other.count, count)) ?? others.find((other) => hasSameWord(other.content, content) && hasSameAnswers(other.answers, options));
    return near === undefined ? null : { name: near.name, text: near.text };
  };
}

type FoundQuote = RulePlace & { words: string };
export type PlaceInSpec = { start: number; end: number };
type Place = PlaceInSpec;

const spanOf = ({ at, mark }: RulePlace): Place => ({ start: at, end: at + mark.end - mark.start });
const isShared = (a: Place, b: Place) => a.start < b.end && b.start < a.end;

// The places in order, without one that shares words with an earlier one.
function apart<T extends RulePlace>(places: readonly T[]): T[] {
  return places.reduce<T[]>((kept, place) => (kept.some((other) => isShared(spanOf(other), spanOf(place))) ? kept : [...kept, place]), []).sort((a, b) => a.at - b.at);
}

// The first place of the quote in the part that the model read, or else in the specification, with its section, or null. The
// model also sees a header of a table or a list that is in another part. With after, the first place in the part that starts
// there or later: the model can quote the same words again for another rule.
function quoteReader(sections: readonly SpecSection[]): (quote: string, part?: Place, after?: number) => FoundQuote | null {
  // The sections hold each character of the specification in order.
  const all = sections.map((section) => section.text).join("");
  const outline = specOutline(sections);
  const finders = new Map<string, ReturnType<typeof specQuoteFinder>>();
  const findIn = (from: number, to: number, quote: string) => {
    const key = `${from}:${to}`;
    const find = finders.get(key) ?? specQuoteFinder(all.slice(from, to));
    finders.set(key, find);
    const place = find(quote);
    return place === null ? null : { start: from + place.start, end: from + place.end };
  };
  const next = (quote: string, from: number, to: number) => (from < to ? findIn(from, to, quote) : null);
  return (quote, part, after) => {
    const place = after === undefined ? ((part === undefined ? null : findIn(part.start, part.end, quote)) ?? findIn(0, all.length, quote)) : next(quote, after, part?.end ?? all.length);
    if (place === null) return null;
    const { start, end } = place;
    let last = 0;
    const section = sections.find(({ text: words }) => (last += words.length) > start)!;
    const { text: around, mark } = outline.around(place);
    return { quote: around, mark, whole: outline.whole(place), sectionId: section.id, at: start, words: all.slice(start, end) };
  };
}

// The answers of a list, without a prompt such as "- Select -" and without a repeat.
function answersOf(options: readonly string[]): string[] {
  const answers = options.filter((option, index) => !isPromptOption(option, index)).map((option) => option.trim());
  return answers.filter((answer, index) => answers.findIndex((other) => optionKey(other) === optionKey(answer)) === index);
}

// The words for a country. A rule can name a country, a list can have it as an answer, and a question can ask for "the country".
const COUNTRY = /\b(?:united kingdom|great britain|northern ireland|england|scotland|wales|uk|gb|countr(?:y|ies)|territor(?:y|ies))\b/gi;

function factWords({ text: words, options }: Pick<Suggestion, "text" | "options">): { content: Set<string>; count: Set<string> } {
  const plain = `${words.replace(COUNTRY, " country ")}${options.some((option) => option.search(COUNTRY) !== -1) ? " country" : ""}`;
  return { content: contentWords(plain), count: countWords(plain) };
}

// Puts the suggestions in the order of the specification. The ones that can ask for the same fact go beside the first of them.
function inOrder(suggestions: readonly Suggestion[]): Suggestion[] {
  const all = [...suggestions].sort((a, b) => a.at - b.at || (a.id < b.id ? -1 : 1)).map((one) => ({ one, ...factWords(one), rules: placesOf(one).map((place) => ({ span: spanOf(place), words: plainWords(place.quote.slice(place.mark.start, place.mark.end)) })) }));
  // Two questions about the same words of the specification can ask for the same fact in other words.
  const isSameRule = (a: (typeof all)[number], b: (typeof all)[number]) => a.rules.some((rule) => b.rules.some((other) => rule.words === other.words || isShared(rule.span, other.span)));
  const isNear = (a: (typeof all)[number], b: (typeof all)[number]) => a !== b && (isSameRule(a, b) || canBeSameWords(a.content, b.content) || hasAllOf(a.count, b.count) || (hasSameWord(a.content, b.content) && hasSameAnswers(a.one.options, b.one.options)));
  const placed = new Set<(typeof all)[number]>();
  for (const item of all) {
    if (placed.has(item)) continue;
    placed.add(item);
    for (const other of all) if (isNear(item, other)) placed.add(other);
  }
  return [...placed].map((item) => ({ ...item.one, near: all.filter((other) => isNear(item, other)).map(({ one }) => one.text) }));
}

// The reply of one call, with the place of its part. With no place, the call read the whole specification.
export type PartReply = { reply: SuggestReply; part?: Place };

// The place of each good quote of a suggestion, and the words that name no rule. The same words again are for the next rule that
// has them. With no such rule, the model gave one quote two times.
function readQuotes({ quotes }: SuggestedQuestion, part: Place | undefined, read: ReturnType<typeof quoteReader>) {
  const found: FoundQuote[] = [];
  const unknown: string[] = [];
  const short: string[] = [];
  for (const quote of quotes) {
    let one = read(quote, part);
    if (one === null) unknown.push(quote);
    else if (plainWords(one.words).split(" ").length < 2) short.push(quote);
    else {
      while (one !== null && found.some((other) => other.at === one!.at && other.words === one!.words)) one = read(quote, part, spanOf(one).end);
      if (one !== null) found.push(one);
    }
  }
  return { places: apart(found.map(({ words: _words, ...place }) => place)), unknown, short };
}

// Two suggestions are the same question only when the text, the table, the type, and the answers agree.
const answerKey = ({ type, options }: Pick<Suggestion, "type" | "options">) => JSON.stringify([type, ...options.map(optionKey).sort()]);
const isSameQuestion = (a: Suggestion, b: Suggestion) => a.table === b.table && isSameText(a.text, b.text) && answerKey(a) === answerKey(b);

// The first suggestion with the rules of the two. It keeps its id and its reason.
function joined(first: Suggestion, other: Suggestion): Suggestion {
  const { more: _more, unused: _unused, ...one } = first;
  const [place, ...more] = apart([...placesOf(first), ...placesOf(other)]);
  const unused = [...new Set([...(first.unused ?? []), ...(other.unused ?? [])])];
  return { ...one, ...place!, ...(more.length === 0 ? {} : { more }), ...(unused.length === 0 ? {} : { unused }) };
}

// Checks the replies of all the calls together. The result does not depend on the order of the replies: code reads the
// suggestions in the order of the specification. The same question of two calls is one suggestion with the rules of the two.
// kept has the suggestions that the person accepted, and set has them too.
export function checkReplies(replies: readonly PartReply[], set: QuestionSet, sections: readonly SpecSection[], kept: readonly Suggestion[] = []): CheckedSuggestions {
  const read = quoteReader(sections);
  const suggestions: Suggestion[] = [...kept];
  const dropped: DroppedSuggestion[] = [];
  const check = (one: SuggestedQuestion, { places: [first, ...more], unknown, short }: ReturnType<typeof readQuotes>): Suggestion | Omit<DroppedSuggestion, "text"> => {
    if (first === undefined) return unknown.length > 0 ? { why: "quote", quote: unknown.join('", "') } : { why: short.length > 0 ? "short-quote" : "no-quote" };
    if (!(SUGGEST_TYPES as readonly string[]).includes(one.controlType)) return { why: "type" };
    // A type with no list has no use for answers.
    const options = one.controlType === "DropDown" ? answersOf(one.options) : [];
    if (one.controlType === "DropDown" && options.length < 2) return { why: "options" };
    if (options.some((option) => option.length > MAX_OPTION_CHARS)) return { why: "long-option" };
    const { question: words, table, controlType: type, reason } = one;
    if (table !== null && tableOf(set, table) === undefined) return { why: "table" };
    const place = { text: words, table };
    // The set has the accepted questions. One of them with another type or other answers does not remove this suggestion.
    const same = kept.some((other) => other.table === table && isSameText(other.text, words)) ? undefined : askedAs(set, place);
    if (same !== undefined) return { why: "asked", same };
    const unused = [...unknown, ...short];
    const id = `${table ?? ""}:${sameKey(words)}:${answerKey({ type, options })}`;
    const suggestion: Suggestion = { ...first, id, ...place, type, options, page: table === null ? one.page : null, reason, near: [], ...(more.length === 0 ? {} : { more }), ...(unused.length === 0 ? {} : { unused }) };
    if (suggestions.some((other) => isSameQuestion(other, suggestion))) return suggestion;
    return addSuggestion(set, suggestion) === null ? { why: "refused" } : suggestion;
  };
  const ordered = [...replies].sort((a, b) => (a.part?.start ?? 0) - (b.part?.start ?? 0));
  const given = ordered.flatMap(({ reply, part }) => reply.suggestions.map((one) => {
    const found = readQuotes(one, part, read);
    return { one, found, at: found.places[0]?.at ?? part?.start ?? 0 };
  }));
  for (const { one, found } of given.sort((a, b) => a.at - b.at)) {
    const result = check(one, found);
    if ("why" in result) {
      dropped.push({ text: one.question, ...result });
      continue;
    }
    const index = suggestions.findIndex((other) => isSameQuestion(other, result));
    if (index === -1) suggestions.push(result);
    else suggestions[index] = joined(suggestions[index]!, result);
  }
  const textIn = new Map(askedIn(set).map(({ name, text: words }) => [name, words]));
  // The person sees a question that gives a fact only in part as a note.
  const givenNotes = ordered.flatMap(({ reply }) => [...reply.notes, ...(reply.given ?? [])]);
  const known = givenNotes.flatMap(({ question: name, note }) => (textIn.has(name) ? [{ name, text: textIn.get(name)!, note }] : []));
  // Two calls can give the same note, because each one gets all the questions.
  const notes = known.filter(({ name, note }, index) => known.findIndex((other) => other.name === name && isSameText(other.note, note)) === index);
  return { suggestions: inOrder(suggestions), dropped, notes, droppedNotes: givenNotes.length - known.length };
}

export const checkSuggestions = (reply: SuggestReply, set: QuestionSet, sections: readonly SpecSection[]): CheckedSuggestions => checkReplies([{ reply }], set, sections);

function tableOf(set: QuestionSet, name: string): Question | undefined {
  return set.questionPages.flatMap((page) => page.questions).find(({ formName, controlType }) => formName === name && isMultiRow(controlType));
}

// Small words that make a form name long and say nothing.
const SMALL = new Set("a an and any are at be been by can did do does for from had has have how if in is it its many of on or that the their there this to was were what when where which who will with you your".split(" "));
const MAX_NAME_WORDS = 5;

export function nameFor({ text: words, type }: Pick<Suggestion, "text" | "type">): string {
  const all = plainWords(words).split(" ").map((word) => word.replace(/[^a-z0-9]/g, "")).filter((word) => word !== "" && !SMALL.has(word));
  const name = all.slice(0, MAX_NAME_WORDS).map((word) => word[0]!.toUpperCase() + word.slice(1)).join("");
  return `${/^[A-Z]/.test(name) ? "" : "Question"}${name}${type === "YesNo" ? "YN" : ""}`;
}

// The page of a question of the policy: the page of the suggestion. When the set does not have it, the page that has a
// question with the most equal words, or else the first page.
function pageFor(set: QuestionSet, { page, text: words }: Suggestion): string | null {
  const pages = pagesOf(set);
  if (pages.some(({ id }) => id === page)) return page;
  const own = contentWords(words);
  const near = ({ questions }: SetPage) => Math.max(0, ...questions.map((question) => [...contentWords(question.text)].filter((word) => own.has(word)).length));
  return [...pages].sort((a, b) => near(b) - near(a))[0]?.id ?? null;
}

const MAX_NAME_TRIES = 100;

type Added = { set: QuestionSet; name: string; page: string | null };

// Put a suggestion at the end of its page or its table. Null when SchemeServe does not permit it. The question is optional,
// because the specification does not ask for it. A required one could stop a quote: in a table with no row, or on a page
// that does not show. A decline or a referral that uses the question can make it required (decision-questions.ts).
function addSuggestion(set: QuestionSet, suggestion: Suggestion): Added | null {
  const { text: words, type, options, table, sectionId } = suggestion;
  const field = {
    controlType: type,
    text: words,
    required: false,
    options: options.map((value) => ({ key: value, value })),
    showOnFirstPremiumQuote: true,
    showOnMtaQuote: true,
    showOnRenewalQuote: true,
  };
  return addField(set, { base: nameFor(suggestion), field, table, page: table === null ? pageFor(set, suggestion) : null, sectionId });
}

// Put a question at the end of its page, or a column at the end of its table, with the operations and the checks of a
// section. The form name is base, or base with a number. Null when SchemeServe does not permit it.
export function addField(set: QuestionSet, { base, field: fields, table, page, sectionId }: { base: string; field: Omit<NewQuestion, "formName">; table: string | null; page: string | null; sectionId: string }): Added | null {
  const names = readNames(set);
  for (let n = 1; n <= MAX_NAME_TRIES; n += 1) {
    const formName = n === 1 ? base : `${base}${n}`;
    const name = table === null ? formName : `${table}_${formName}`;
    // A section has the same rule for its new names (joinReply in spec-assemble.ts).
    if (canMisread(name, table === null ? "question" : "column", names)) continue;
    const field: NewQuestion = { formName, ...fields };
    const operation: BuildChange = table === null ? { op: "add-question", page: page ?? "", question: field } : { op: "add-columns", formName: table, columns: [field] };
    const applied = applyAll(set, [operation], sectionId, []);
    if (applied.failed.length === 0) {
      return newFailures(checksOf(set, {}), checksOf(applied.set, {})).length > 0 ? null : { set: applied.set, name, page };
    }
    // The name is in use, or SchemeServe keeps it. Another name can be right.
    if (!applied.failed.flatMap(({ problems }) => problems).every(({ kind }) => kind.startsWith("name-"))) return null;
  }
  return null;
}

// An accepted suggestion in the set, with its name and its place. sectionId and quote are of the first rule, and more has the
// other rules, if any.
export type AcceptedQuestion = { id: string; sectionId: string; quote: string; more?: Pick<RulePlace, "sectionId" | "quote">[]; text: string; name: string; table: string | null; page: string | null };
export type WithAccepted = { set: QuestionSet; added: AcceptedQuestion[]; notAdded: { id: string; why: WhyNot; same?: string }[] };

// The set of the build with the accepted suggestions. The set can change after the person accepted one, because a section can
// run again. A suggestion that then does not fit is not in the result, and notAdded has the reason. With no suggestion the
// result has the same set object.
export function withAccepted(set: QuestionSet, accepted: readonly Suggestion[]): WithAccepted {
  return accepted.reduce<WithAccepted>(
    (result, suggestion) => {
      const { id, sectionId, quote, more, text: words, table } = suggestion;
      const without = (why: WhyNot, same?: string) => ({ ...result, notAdded: [...result.notAdded, { id, why, ...(same === undefined ? {} : { same }) }] });
      if (table !== null && tableOf(result.set, table) === undefined) return without("table");
      const same = askedAs(result.set, suggestion);
      if (same !== undefined) return without("asked", same);
      if (isSelect(suggestion.type) && answersOf(suggestion.options).length === 0) return without("options");
      const added = addSuggestion(result.set, suggestion);
      if (added === null) return without("refused");
      return { ...result, set: added.set, added: [...result.added, { id, sectionId, quote, ...(more === undefined ? {} : { more: more.map((place) => ({ sectionId: place.sectionId, quote: place.quote })) }), text: words, name: added.name, table, page: added.page }] };
    },
    { set, added: [], notAdded: [] },
  );
}

// Why a part has no reply. message is the fixed text of the act route. too-large: the part and the questions do not fit in one call, so a new call
// fails again. failures: the run stopped before this call, because too many calls in a row failed.
export type SuggestFailure = { kind: "call-failed"; message?: string } | { kind: "too-large" } | { kind: "unreadable" } | { kind: "stopped" } | { kind: "failures" };
export type SuggestOutcome = { reply: SuggestReply } | { failure: SuggestFailure };

// A part with no reply. failure is null while its call runs or waits.
export type MissingPart = { part: SuggestPart; failure: SuggestFailure | null };

// - seen: the questions of the build that the list is for, without the accepted suggestions.
// - replies: the good replies for that build.
// - asked: the questions of the build that the last run is for. It differs from seen until the first good reply of that run.
// - missing: the parts of the last run with no reply, in the order of the specification.
// - accepted: the ids of the suggestions that the person accepted, in that order.
export type SuggestState = CheckedSuggestions & { seen: string | null; replies: PartReply[]; asked: string | null; missing: MissingPart[]; accepted: string[] };

const seenOf = (set: QuestionSet) => JSON.stringify(pagesOf(set));
// The state before the first call.
export const NO_CALL: SuggestState = { seen: null, replies: [], asked: null, missing: [], accepted: [], suggestions: [], dropped: [], notes: [], droppedNotes: 0 };

export function acceptedOf(state: SuggestState | undefined): Suggestion[] {
  return (state?.accepted ?? []).flatMap((id) => state!.suggestions.find((one) => one.id === id) ?? []);
}

// True when the list is for this build. set is the set of the build with no accepted suggestion.
export function isCurrent(state: SuggestState, set: QuestionSet): boolean {
  return state.seen === seenOf(set);
}

// True when the last run was for this build.
export function isLastRun(state: SuggestState, set: QuestionSet): boolean {
  return state.asked === seenOf(set);
}

const isTooLarge = ({ failure }: MissingPart) => failure?.kind === "too-large";
const hasReply = ({ asked, seen }: SuggestState) => asked === seen;

// True when a call can give something for this build that the state does not have.
export function needsSuggestions(state: SuggestState | undefined, set: QuestionSet): boolean {
  if (state === undefined) return true;
  const { missing } = state;
  if (isLastRun(state, set)) return missing.some((one) => !isTooLarge(one));
  return missing.length === 0 || hasReply(state) || !missing.every(isTooLarge);
}

// Starts a run. For the build of the last run, only the parts with no reply are open. For another build, each part is open,
// and the old list stays until the first good reply. A part that was too large stays closed.
export function beginSuggestions(old: SuggestState = NO_CALL, set: QuestionSet, sections: readonly SpecSection[]): SuggestState {
  const large = old.missing.filter(isTooLarge);
  const parts = isLastRun(old, set) ? old.missing.map(({ part }) => part) : specParts(sections);
  return { ...old, asked: seenOf(set), missing: parts.map((part) => large.find((one) => one.part.id === part.id) ?? { part, failure: null }) };
}

export const openParts = ({ missing }: SuggestState): SuggestPart[] => missing.filter(({ failure }) => failure === null).map(({ part }) => part);

// How many parts have an end, a good one or a failure.
export function progressOf(state: SuggestState): { done: number; of: number } {
  const of = state.missing.length + (hasReply(state) ? state.replies.length : 0);
  return { done: of - openParts(state).length, of };
}

// Records the end of the call of one part. A new list keeps the accepted suggestions.
export function recordPart(state: SuggestState, set: QuestionSet, sections: readonly SpecSection[], id: string, outcome: SuggestOutcome): SuggestState {
  const own = state.missing.find(({ part }) => part.id === id);
  if (own === undefined) return state;
  if ("failure" in outcome) return { ...state, missing: state.missing.map((one) => (one === own ? { ...one, failure: outcome.failure } : one)) };
  const { start, end } = own.part;
  const replies = [...(isCurrent(state, set) ? state.replies : []), { reply: outcome.reply, part: { start, end } }];
  const kept = acceptedOf(state);
  return { ...state, ...checkReplies(replies, withAccepted(set, kept).set, sections, kept), seen: seenOf(set), replies, missing: state.missing.filter((one) => one !== own) };
}

// Ends each open part with one failure.
export function stopSuggestions(state: SuggestState, failure: SuggestFailure = { kind: "stopped" }): SuggestState {
  return { ...state, missing: state.missing.map((one) => (one.failure === null ? { ...one, failure } : one)) };
}

export function acceptSuggestion(state: SuggestState, id: string): SuggestState {
  return state.accepted.includes(id) || !state.suggestions.some((one) => one.id === id) ? state : { ...state, accepted: [...state.accepted, id] };
}

// A rule whose fact no question gives. The reading of the rules finds it, and fact says what is missing. text is the text of the rule, start is
// its place in the specification, and lead is the sentence above its list.
export type MissingFact = { text: string; sectionTitle: string; lead: string | null; start: number; fact: string };

// The input of the one call after the reading of the rules. A call for the full specification can miss a fact that a rule needs, so this one
// has only the texts of these rules, each with its fact. set has the accepted suggestions.
export function factsInput(set: QuestionSet, sections: readonly SpecSection[], facts: readonly MissingFact[], changes?: readonly Change[]): SuggestInput {
  const titles = facts.map(({ sectionTitle }) => sectionTitle);
  return {
    sections: facts.map(({ sectionTitle: title, lead, text: words }) => ({ title, above: lead === null ? [] : [lead], text: words })),
    otherSections: sections.map(({ title }) => title).filter((title) => !titles.includes(title)),
    pages: pagesOf(set),
    shownWhen: shownWhen(set),
    facts: facts.map(({ text: rule, fact }) => ({ rule, fact })),
    ...changesOf(changes, sections[0]),
  };
}

// Adds the reply of this call to the replies of the parts, so that its suggestions stay when another call ends later.
export function recordFacts(state: SuggestState = NO_CALL, set: QuestionSet, sections: readonly SpecSection[], reply: SuggestReply): SuggestState {
  const kept = acceptedOf(state);
  const replies = [...(isCurrent(state, set) ? state.replies : []), { reply }];
  return { ...state, ...checkReplies(replies, withAccepted(set, kept).set, sections, kept), seen: seenOf(set), replies };
}

// A question that the person writes for rules that need a fact, when no suggestion gives it. It has only the types that a rule can test.
export const WRITTEN_TYPES = ["DropDown", "YesNo", "Number", "Money", "Percentage", "DatePicker"] as const;
export type WrittenQuestion = Pick<SuggestedQuestion, "question" | "controlType" | "options" | "table" | "page">;
export type NotWritten = { why: WhyNot | "no-text" | "unsafe"; same?: string };

// Adds the question as an accepted suggestion. places has the words of each rule that needs it. set is the set of the build with no accepted
// suggestion. The state stays as it is when the set cannot have the question.
export function writeQuestion(state: SuggestState = NO_CALL, set: QuestionSet, sections: readonly SpecSection[], { question, controlType: type, options: given, table, page }: WrittenQuestion, places: readonly PlaceInSpec[]): { state: SuggestState; id: string } | NotWritten {
  const words = question.trim();
  if (!/[\p{L}\p{N}]/u.test(words)) return { why: "no-text" };
  if (!(WRITTEN_TYPES as readonly string[]).includes(type)) return { why: "type" };
  const options = type === "DropDown" ? answersOf(given) : [];
  if (type === "DropDown" && options.length < 2) return { why: "options" };
  if (options.some((option) => option.length > MAX_OPTION_CHARS)) return { why: "long-option" };
  if ([words, ...options].some((one) => checkBodyHtml(one).unsafe.length > 0)) return { why: "unsafe" };
  const outline = specOutline(sections);
  const rules = apart(places.map((place): RulePlace => {
    const { text: quote, mark } = outline.around(place);
    let last = 0;
    return { quote, mark, whole: outline.whole(place), sectionId: sections.find((section) => (last += section.text.length) > place.start)!.id, at: place.start };
  }));
  const [first, ...more] = rules;
  if (first === undefined) return { why: "no-quote" };
  const id = `written:${table ?? ""}:${sameKey(words)}:${answerKey({ type, options })}`;
  const own: Suggestion = { ...first, id, text: words, type, options, table, page: table === null ? page : null, reason: "", near: [], ...(more.length === 0 ? {} : { more }), isWritten: true };
  const suggestions = [...state.suggestions.filter((one) => one.id !== id), own];
  const next = { ...state, suggestions: inOrder(suggestions), accepted: [...state.accepted.filter((one) => one !== id), id] };
  const lost = withAccepted(set, acceptedOf(next)).notAdded.find((one) => one.id === id);
  return lost === undefined ? { state: next, id } : { why: lost.why, ...(lost.same === undefined ? {} : { same: lost.same }) };
}

export function undoSuggestion(state: SuggestState, id: string): SuggestState {
  return { ...state, accepted: state.accepted.filter((one) => one !== id) };
}
