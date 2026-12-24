import { RESERVED_PAGE_IDS, takesAnswer, type NewQuestion } from "../change/one-change";
import { isMultiRow } from "../question-set/control-types";
import type { ParseIssue } from "../question-set/parse";
import type { Question, QuestionSet, TableColumn } from "../question-set/types";
import { applyAll, checksOf, newFailures, object, text, type BuildChange } from "./spec-build";
import { specQuoteFinder } from "./spec-quote";
import { isPromptOption } from "./spec-rule-notes";
import type { SpecSection } from "./spec-sections";
import { canBeSame, contentWords, hasAllWords, optionKey, plainWords } from "./spec-texts";

// The questions that a specification needs but does not ask for (slice 11 Task 34). A rating, referral, or decline rule can
// need an answer that no question gives. One model call reads the whole specification and the questions of the finished
// build. It runs after the correction (spec-correct-loop.ts), and it changes nothing. The module makes no network call.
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
export type SuggestInput = { sections: { title: string; text: string }[]; pages: SetPage[] };

// A list of a reference scheme can have thousands of answers, and the model needs only their kind.
export const MAX_SHOWN_OPTIONS = 40;

function fieldOf(name: string, { text: words, controlType, options }: Question | TableColumn): SetField {
  const answers = (options ?? []).flatMap(({ value }) => value ?? []);
  const more = answers.length - MAX_SHOWN_OPTIONS;
  return { name, text: words ?? "", type: controlType ?? "", ...(answers.length === 0 ? {} : { options: answers.slice(0, MAX_SHOWN_OPTIONS) }), ...(more > 0 ? { moreOptions: more } : {}) };
}

const isAnswered = ({ controlType }: Question | TableColumn) => controlType !== null && takesAnswer(controlType);

// Core's own pages are not in the list, because no new question can go there. The check of the suggestions reads them.
function pagesOf(set: QuestionSet): SetPage[] {
  return set.questionPages.flatMap(({ questionPageId: id, pageTitle, isPostQuote, questions }) => {
    if (id === null || id.trim() === "" || isPostQuote || RESERVED_PAGE_IDS.includes(id)) return [];
    const list = questions.filter(isAnswered).map((question) => {
      const name = question.formName ?? "";
      return { ...fieldOf(name, question), ...(isMultiRow(question.controlType) ? { columns: question.columns.filter(isAnswered).map((column) => fieldOf(`${name}_${column.formName ?? ""}`, column)) } : {}) };
    });
    return [{ id, title: pageTitle ?? "", questions: list }];
  });
}

// The whole specification goes in one call. The largest text that the browser accepts fits the model window more than two
// times (build-suggest.test.ts), so no code splits it.
export function suggestInput(set: QuestionSet, sections: readonly SpecSection[]): SuggestInput {
  return { sections: sections.map(({ title, text: words }) => ({ title, text: words })), pages: pagesOf(set) };
}

// The types that a suggestion can have. Each one works on a page and in each kind of table. The "Client." types are not here,
// because SchemeServe has one place for each of them.
export const SUGGEST_TYPES = ["YesNo", "DropDown", "Number", "Money", "Percentage", "DatePicker", "Postcode", "Text", "TextArea"] as const;

// table is the form name of the table, or null for a question of the policy. page is then the id of its page.
export type SuggestedQuestion = { quote: string; question: string; controlType: string; options: string[]; table: string | null; page: string | null; reason: string };
// question is the form name of a question of the set.
export type SuggestedNote = { question: string; note: string };
export type SuggestReply = { suggestions: SuggestedQuestion[]; notes: SuggestedNote[] };

const nameOrNull = (description: string) => ({ anyOf: [text, { type: "null" }], description });

// The schema of the reply. It is the same for each call.
export const SUGGEST_REPLY_SCHEMA = object(
  {
    suggestions: {
      type: "array",
      description: "The questions that a rule of the specification needs and that the set does not ask.",
      items: object(
        {
          quote: { ...text, description: "The exact words of the rule that needs the answer." },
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
  },
  "The questions that are missing, and the questions that are odd.",
);

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);
const hasExactly = (value: unknown, keys: readonly string[]): value is Record<string, unknown> => isRecord(value) && Object.keys(value).length === keys.length && keys.every((key) => Object.hasOwn(value, key));
const isFull = (value: unknown): value is string => typeof value === "string" && value.trim() !== "";
const isName = (value: unknown): value is string | null => value === null || typeof value === "string";

function readSuggestion(value: unknown): SuggestedQuestion | null {
  if (!hasExactly(value, ["quote", "question", "controlType", "options", "table", "page", "reason"])) return null;
  const { quote, question, controlType, options, table, page, reason } = value;
  if (!isFull(quote) || !isFull(question) || !isFull(controlType) || !isFull(reason) || !isName(table) || !isName(page)) return null;
  if (!Array.isArray(options) || !options.every((option): option is string => typeof option === "string")) return null;
  // An empty name says the same as null.
  return { quote: quote.trim(), question: question.trim(), controlType, options: [...options], table: table?.trim() || null, page: page?.trim() || null, reason: reason.trim() };
}

function readNote(value: unknown): SuggestedNote | null {
  return hasExactly(value, ["question", "note"]) && isFull(value.question) && isFull(value.note) ? { question: value.question.trim(), note: value.note.trim() } : null;
}

// Read the form of a reply strictly. checkSuggestions judges the contents, so that one wrong suggestion does not lose the
// others. It never throws.
export function parseSuggestReply(value: unknown): { ok: true; reply: SuggestReply } | { ok: false; issues: ParseIssue[] } {
  try {
    if (!hasExactly(value, ["suggestions", "notes"])) return { ok: false, issues: [{ path: "$", message: "expected an object with only suggestions, notes" }] };
    const issues: ParseIssue[] = [];
    const listOf = <T>(key: string, list: unknown, read: (item: unknown) => T | null): T[] => {
      const items = Array.isArray(list) ? list.map(read) : [null];
      if (items.includes(null)) issues.push({ path: `$.${key}`, message: "expected a list of items in the form of the schema" });
      return items.filter((item) => item !== null);
    };
    const reply = { suggestions: listOf("suggestions", value.suggestions, readSuggestion), notes: listOf("notes", value.notes, readNote) };
    return issues.length > 0 ? { ok: false, issues } : { ok: true, reply };
  } catch {
    // A getter or a proxy in the input can throw. Fixed text only.
    return { ok: false, issues: [{ path: "$", message: "could not be read" }] };
  }
}

// A suggestion that code accepted. quote is the text of the specification, and sectionId the section that has it.
export type Suggestion = { id: string; quote: string; sectionId: string; text: string; type: string; options: string[]; table: string | null; page: string | null; reason: string };

// Why code does not use a suggestion.
// - quote: the specification does not have the words. short-quote: one word does not name a rule.
// - type, options, long-option: SchemeServe or this module does not permit them.
// - table: the set has no such table.
// - asked: the set has a question with the same words in the same place. repeated: an earlier suggestion has them.
// - refused: the apply or a check of the set refuses the question.
export type WhyNot = "quote" | "short-quote" | "type" | "options" | "long-option" | "table" | "asked" | "repeated" | "refused";
// - quote: the words of the model that the specification does not have.
// - same: the text of the question or of the suggestion that has the same words.
export type DroppedSuggestion = { text: string; why: WhyNot; quote?: string; same?: string };
export type SuggestionNote = { name: string; text: string; note: string };
export type CheckedSuggestions = { suggestions: Suggestion[]; dropped: DroppedSuggestion[]; notes: SuggestionNote[]; droppedNotes: number };

// place is the form name of the table, or null for a question of the policy.
type Asked = { name: string; text: string; place: string | null; isTable: boolean };

function askedIn(set: QuestionSet): Asked[] {
  return set.questionPages.flatMap((page) => page.questions).filter(isAnswered).flatMap((question) => {
    const name = question.formName ?? "";
    return [{ name, text: question.text ?? "", place: null, isTable: isMultiRow(question.controlType) }, ...question.columns.filter(isAnswered).map((column) => ({ name: `${name}_${column.formName ?? ""}`, text: column.text ?? "", place: name, isTable: false }))];
  });
}

const sameWords = (words: string) => plainWords(words).replace(/\b(?:a|an|the)\b ?/g, "").trim();

// True only when two texts have the same words in the same order. Only an article has no effect. "When was the kennel
// built?" and "Who built the kennel?" are two questions. Each other near match is for the person (likeOf).
const isSameText = (a: string, b: string) => sameWords(a) === sameWords(b);

const askedAs = (set: QuestionSet, { text: words, table }: Pick<Suggestion, "text" | "table">) => askedIn(set).find((one) => one.place === table && isSameText(one.text, words))?.text;

// The text of a question of the set that can be the same as the suggestion, for the person to compare, or null. The set
// changes when a section runs again, so the caller asks for each set. own is the name of the suggestion in the set.
export function likeOf(set: QuestionSet, { text: words, table }: Suggestion, own?: string): string | null {
  const others = askedIn(set).filter(({ name }) => name !== own && name !== table);
  // "Heating" can be "What type of heating does the property have?". The name of a table only says what its items are.
  return (others.find((other) => canBeSame(other.text, words)) ?? others.find((other) => !other.isTable && hasAllWords(other.text, words)))?.text ?? null;
}

// The first place of the quote in the specification, with its section, or null.
function quoteReader(sections: readonly SpecSection[]): (quote: string) => { quote: string; sectionId: string } | null {
  // The sections hold each character of the specification in order.
  const all = sections.map((section) => section.text).join("");
  const find = specQuoteFinder(all);
  return (quote) => {
    const place = find(quote);
    if (place === null) return null;
    const { start, end } = place;
    let after = 0;
    const section = sections.find(({ text: words }) => start < (after += words.length));
    return section === undefined ? null : { quote: all.slice(start, end).trim(), sectionId: section.id };
  };
}

// SchemeServe and the other checks of a build name no limit for an answer, so this module has its own. A longer text is a
// sentence, not an answer.
export const MAX_OPTION_CHARS = 200;

// The answers of a list, without a prompt such as "- Select -" and without a repeat.
function answersOf(options: readonly string[]): string[] {
  const answers = options.filter((option, index) => !isPromptOption(option, index)).map((option) => option.trim());
  return answers.filter((answer, index) => answers.findIndex((other) => optionKey(other) === optionKey(answer)) === index);
}

export function checkSuggestions({ suggestions: given, notes: givenNotes }: SuggestReply, set: QuestionSet, sections: readonly SpecSection[]): CheckedSuggestions {
  const read = quoteReader(sections);
  const suggestions: Suggestion[] = [];
  const dropped: DroppedSuggestion[] = [];
  const check = (one: SuggestedQuestion): Suggestion | Omit<DroppedSuggestion, "text"> => {
    const found = read(one.quote);
    if (found === null) return { why: "quote", quote: one.quote };
    if (plainWords(found.quote).split(" ").length < 2) return { why: "short-quote" };
    if (!(SUGGEST_TYPES as readonly string[]).includes(one.controlType)) return { why: "type" };
    // A type with no list has no use for answers.
    const options = one.controlType === "DropDown" ? answersOf(one.options) : [];
    if (one.controlType === "DropDown" && options.length < 2) return { why: "options" };
    if (options.some((option) => option.length > MAX_OPTION_CHARS)) return { why: "long-option" };
    const { question: words, table, controlType: type, reason } = one;
    if (table !== null && tableOf(set, table) === undefined) return { why: "table" };
    const place = { text: words, table };
    const same = askedAs(set, place);
    if (same !== undefined) return { why: "asked", same };
    const earlier = suggestions.find((other) => other.table === table && isSameText(other.text, words));
    if (earlier !== undefined) return { why: "repeated", same: earlier.text };
    const suggestion = { ...found, id: `${table ?? ""}:${plainWords(words)}`, ...place, type, options, page: table === null ? one.page : null, reason };
    return addSuggestion(set, suggestion) === null ? { why: "refused" } : suggestion;
  };
  for (const one of given) {
    const result = check(one);
    if ("why" in result) dropped.push({ text: one.question, ...result });
    else suggestions.push(result);
  }
  const textOf = new Map(askedIn(set).map(({ name, text: words }) => [name, words]));
  const notes = givenNotes.flatMap(({ question: name, note }) => (textOf.has(name) ? [{ name, text: textOf.get(name)!, note }] : []));
  return { suggestions, dropped, notes, droppedNotes: givenNotes.length - notes.length };
}

function tableOf(set: QuestionSet, name: string): Question | undefined {
  return set.questionPages.flatMap((page) => page.questions).find(({ formName, controlType }) => formName === name && isMultiRow(controlType));
}

// Small words that make a form name long and say nothing.
const SMALL = new Set("a an and any are at be been by can did do does for from had has have how if in is it its many of on or that the their there this to was were what when where which who will with you your".split(" "));
const MAX_NAME_WORDS = 5;

function nameFor({ text: words, type }: Suggestion): string {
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

// Put a suggestion at the end of its page or its table, with the operations and the checks of a section. Null when
// SchemeServe does not permit it. The question is optional, because the specification does not ask for it. A required one
// could stop a quote: in a table with no row, or on a page that does not show.
function addSuggestion(set: QuestionSet, suggestion: Suggestion): Added | null {
  const { text: words, type, options, table, sectionId } = suggestion;
  const page = table === null ? pageFor(set, suggestion) : null;
  const base = nameFor(suggestion);
  for (let n = 1; n <= MAX_NAME_TRIES; n += 1) {
    const field: NewQuestion = {
      formName: n === 1 ? base : `${base}${n}`,
      controlType: type,
      text: words,
      required: false,
      options: options.map((value) => ({ key: value, value })),
      showOnFirstPremiumQuote: true,
      showOnMtaQuote: true,
      showOnRenewalQuote: true,
    };
    const operation: BuildChange = table === null ? { op: "add-question", page: page ?? "", question: field } : { op: "add-columns", formName: table, columns: [field] };
    const applied = applyAll(set, [operation], sectionId, []);
    if (applied.failed.length === 0) {
      return newFailures(checksOf(set, {}), checksOf(applied.set, {})).length > 0 ? null : { set: applied.set, name: table === null ? field.formName : `${table}_${field.formName}`, page };
    }
    // The name is in use, or SchemeServe keeps it. Another name can be right.
    if (!applied.failed.flatMap(({ problems }) => problems).every(({ kind }) => kind.startsWith("name-"))) return null;
  }
  return null;
}

// An accepted suggestion in the set, with its name and its place.
export type AcceptedQuestion = { id: string; sectionId: string; text: string; name: string; table: string | null; page: string | null };
export type WithAccepted = { set: QuestionSet; added: AcceptedQuestion[]; notAdded: { id: string; why: WhyNot; same?: string }[] };

// The set of the build with the accepted suggestions. The set can change after the person accepted one, because a section can
// run again. A suggestion that then does not fit is not in the result, and notAdded has the reason. With no suggestion the
// result has the same set object.
export function withAccepted(set: QuestionSet, accepted: readonly Suggestion[]): WithAccepted {
  return accepted.reduce<WithAccepted>(
    (result, suggestion) => {
      const { id, sectionId, text: words, table } = suggestion;
      const without = (why: WhyNot, same?: string) => ({ ...result, notAdded: [...result.notAdded, { id, why, ...(same === undefined ? {} : { same }) }] });
      if (table !== null && tableOf(result.set, table) === undefined) return without("table");
      const same = askedAs(result.set, suggestion);
      if (same !== undefined) return without("asked", same);
      const added = addSuggestion(result.set, suggestion);
      if (added === null) return without("refused");
      return { ...result, set: added.set, added: [...result.added, { id, sectionId, text: words, name: added.name, table, page: added.page }] };
    },
    { set, added: [], notAdded: [] },
  );
}

// Why there is no new list. message is the fixed text of the act route. too-large: the specification and the questions do not
// fit in one call, so a new call fails again.
export type SuggestFailure = { kind: "call-failed"; message?: string } | { kind: "too-large" } | { kind: "unreadable" } | { kind: "stopped" };
export type SuggestOutcome = { reply: SuggestReply } | { failure: SuggestFailure };

// - seen: the questions of the build that the last good call read, without the accepted suggestions.
// - problem: the failure of the last call. The list is then from an earlier call, or empty.
// - accepted: the ids of the suggestions that the person accepted, in that order.
export type SuggestState = CheckedSuggestions & { seen: string | null; problem: SuggestFailure | null; accepted: string[] };

const seenOf = (set: QuestionSet) => JSON.stringify(pagesOf(set));
// The state before the first call.
export const NO_CALL: SuggestState = { seen: null, problem: null, accepted: [], suggestions: [], dropped: [], notes: [], droppedNotes: 0 };

export function acceptedOf(state: SuggestState | undefined): Suggestion[] {
  return (state?.accepted ?? []).flatMap((id) => state!.suggestions.find((one) => one.id === id) ?? []);
}

// True when the last good call read this build. set is the set of the build with no accepted suggestion.
export function isCurrent(state: SuggestState, set: QuestionSet): boolean {
  return state.seen === seenOf(set);
}

// True when a call can give a list for this build that the state does not have.
export function needsSuggestions(state: SuggestState | undefined, set: QuestionSet): boolean {
  return state === undefined || (state.problem?.kind !== "too-large" && (state.problem !== null || !isCurrent(state, set)));
}

// Record a call. A new list keeps the accepted suggestions and replaces the others. A failure keeps the list.
export function recordSuggestions(old: SuggestState = NO_CALL, set: QuestionSet, sections: readonly SpecSection[], outcome: SuggestOutcome): SuggestState {
  if ("failure" in outcome) return { ...old, problem: outcome.failure };
  const kept = acceptedOf(old);
  const checked = checkSuggestions(outcome.reply, withAccepted(set, kept).set, sections);
  // An accepted suggestion that is not in the set now can come again.
  const isKept = ({ id }: Suggestion) => kept.some((one) => one.id === id);
  return { ...checked, suggestions: [...kept, ...checked.suggestions.filter((one) => !isKept(one))], seen: seenOf(set), problem: null, accepted: old.accepted };
}

export function acceptSuggestion(state: SuggestState, id: string): SuggestState {
  return state.accepted.includes(id) || !state.suggestions.some((one) => one.id === id) ? state : { ...state, accepted: [...state.accepted, id] };
}

export function undoSuggestion(state: SuggestState, id: string): SuggestState {
  return { ...state, accepted: state.accepted.filter((one) => one !== id) };
}
