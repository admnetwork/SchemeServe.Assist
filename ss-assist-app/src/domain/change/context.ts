import type { QuestionSet } from "../question-set/types";
import { shortlistLookups, type DataLookup } from "./lookups";

// The curated context: the part of a question set and of the data lookups that the act route sends to the model.
// Spec: docs/specs/doing/slice-2-scheme-edit.md, "Decisions for this slice" (context sent to the Worker) and
// "Lookup questions (decided)", point 2.
//
// It holds page ids, titles, and post-quote marks, and for each question only the fields below. It holds no risk
// group, modifier, trigger, validator, rate, or other field of the set. For the lookups, it holds the shortlist for
// the request, with ids and names only, and the counts for part 1. The browser builds it. The Worker reads it with readCuratedContext.
// Each field is always present. A text that the set does not hold is null.

export type ContextOption = { key: string | null; value: string | null };

export type ContextQuestion = {
  formName: string | null;
  controlType: string;
  text: string | null;
  helpText: string | null;
  infoText: string | null;
  required: boolean;
  showOnFirstPremiumQuote: boolean;
  showOnMtaQuote: boolean;
  showOnRenewalQuote: boolean;
  fileLookup: string | null;
  options: ContextOption[];
};

// postQuote marks a page that shows after the quote. The model needs it to place a new page before those pages
// (QSA/BLL/QuestionSetSerializerService.cs:135-138, :1407-1414).
export type ContextPage = { id: string | null; title: string | null; postQuote: boolean; questions: ContextQuestion[] };

// One data lookup as the model sees it. id is the text that fileLookup takes.
export type ContextLookup = { id: string; name: string };

// The lookup shortlist. sent is the length of the shortlist, and total is the count of loaded lookups.
export type ContextLookups = { shortlist: ContextLookup[]; sent: number; total: number };

export type CuratedContext = { pages: ContextPage[]; lookups: ContextLookups };

// The lookups for the model: the id as text and the name of each lookup. No row and no column goes to the model.
export function contextLookups(lookups: readonly DataLookup[]): ContextLookup[] {
  return lookups.map((lookup) => ({ id: String(lookup.dataLookupId), name: lookup.displayName }));
}

// Build the curated context of a set for one request. lookups is the full loaded list. Only its shortlist for the
// request goes into the context.
export function curatedContext(set: QuestionSet, lookups: readonly DataLookup[], request: string): CuratedContext {
  const shortlist = shortlistLookups(lookups, request);
  return {
    pages: set.questionPages.map((page) => ({
      id: page.questionPageId,
      title: page.pageTitle,
      postQuote: page.isPostQuote,
      questions: page.questions.map((question) => ({
        formName: question.formName,
        controlType: question.controlType,
        text: question.text,
        helpText: question.helpText ?? null,
        infoText: question.infoText ?? null,
        required: question.required,
        showOnFirstPremiumQuote: question.showOnFirstPremiumQuote,
        showOnMtaQuote: question.showOnMtaQuote,
        showOnRenewalQuote: question.showOnRenewalQuote,
        fileLookup: question.fileLookup ?? null,
        options: (question.options ?? []).map((option) => ({ key: option.key, value: option.value })),
      })),
    })),
    lookups: { shortlist: contextLookups(shortlist.lookups), sent: shortlist.sent, total: shortlist.total },
  };
}

export type ReadContextResult = { ok: true; context: CuratedContext } | { ok: false; message: string };

// The reader of a curated context from outside, for the act route. It is strict: each object must have exactly its
// keys, and each value its type. A message is fixed text with a position, and never holds a value or a key from the
// input. It never throws on JSON input.

type Fields = Record<string, unknown>;

class Refusal {
  constructor(readonly message: string) {}
}

function isRecord(value: unknown): value is Fields {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

// The object, when it has exactly these keys. Else a refusal.
function exact(value: unknown, keys: readonly string[], at: string): Fields {
  if (!isRecord(value)) throw new Refusal(`${at} must be an object.`);
  const found = Object.keys(value);
  if (found.length !== keys.length || !keys.every((key) => Object.hasOwn(value, key)))
    throw new Refusal(`${at} must hold exactly these keys: ${keys.join(", ")}.`);
  return value;
}

function list(value: unknown, at: string): unknown[] {
  if (!Array.isArray(value)) throw new Refusal(`${at} must be a list.`);
  return value;
}

function text(value: unknown, at: string): string {
  if (typeof value !== "string") throw new Refusal(`${at} must be text.`);
  return value;
}

function textOrNull(value: unknown, at: string): string | null {
  if (value !== null && typeof value !== "string") throw new Refusal(`${at} must be text or null.`);
  return value;
}

function flag(value: unknown, at: string): boolean {
  if (typeof value !== "boolean") throw new Refusal(`${at} must be true or false.`);
  return value;
}

function count(value: unknown, at: string): number {
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < 0) throw new Refusal(`${at} must be a whole number.`);
  return value;
}

const CONTEXT_KEYS = ["pages", "lookups"] as const;
const PAGE_KEYS = ["id", "title", "postQuote", "questions"] as const;
const QUESTION_KEYS = [
  "formName",
  "controlType",
  "text",
  "helpText",
  "infoText",
  "required",
  "showOnFirstPremiumQuote",
  "showOnMtaQuote",
  "showOnRenewalQuote",
  "fileLookup",
  "options",
] as const;
const OPTION_KEYS = ["key", "value"] as const;
const LOOKUPS_KEYS = ["shortlist", "sent", "total"] as const;
const LOOKUP_KEYS = ["id", "name"] as const;

function readQuestion(value: unknown, at: string): ContextQuestion {
  const fields = exact(value, QUESTION_KEYS, at);
  return {
    formName: textOrNull(fields.formName, `${at} formName`),
    controlType: text(fields.controlType, `${at} controlType`),
    text: textOrNull(fields.text, `${at} text`),
    helpText: textOrNull(fields.helpText, `${at} helpText`),
    infoText: textOrNull(fields.infoText, `${at} infoText`),
    required: flag(fields.required, `${at} required`),
    showOnFirstPremiumQuote: flag(fields.showOnFirstPremiumQuote, `${at} showOnFirstPremiumQuote`),
    showOnMtaQuote: flag(fields.showOnMtaQuote, `${at} showOnMtaQuote`),
    showOnRenewalQuote: flag(fields.showOnRenewalQuote, `${at} showOnRenewalQuote`),
    fileLookup: textOrNull(fields.fileLookup, `${at} fileLookup`),
    options: list(fields.options, `${at} options`).map((option, index) => {
      const item = exact(option, OPTION_KEYS, `${at} option ${index + 1}`);
      return { key: textOrNull(item.key, `${at} option ${index + 1} key`), value: textOrNull(item.value, `${at} option ${index + 1} value`) };
    }),
  };
}

function readPage(value: unknown, at: string): ContextPage {
  const fields = exact(value, PAGE_KEYS, at);
  return {
    id: textOrNull(fields.id, `${at} id`),
    title: textOrNull(fields.title, `${at} title`),
    postQuote: flag(fields.postQuote, `${at} postQuote`),
    questions: list(fields.questions, `${at} questions`).map((question, index) => readQuestion(question, `${at} question ${index + 1}`)),
  };
}

function readLookups(value: unknown): ContextLookups {
  const fields = exact(value, LOOKUPS_KEYS, "context lookups");
  const shortlist = list(fields.shortlist, "context lookups shortlist").map((lookup, index) => {
    const at = `context lookup ${index + 1}`;
    const item = exact(lookup, LOOKUP_KEYS, at);
    return { id: text(item.id, `${at} id`), name: text(item.name, `${at} name`) };
  });
  const sent = count(fields.sent, "context lookups sent");
  const total = count(fields.total, "context lookups total");
  if (sent !== shortlist.length) throw new Refusal("context lookups sent must be the length of the shortlist.");
  if (total < sent) throw new Refusal("context lookups total must not be less than sent.");
  return { shortlist, sent, total };
}

// Read a curated context. The result is a new object with only the known keys.
export function readCuratedContext(value: unknown): ReadContextResult {
  try {
    const fields = exact(value, CONTEXT_KEYS, "context");
    const pages = list(fields.pages, "context pages").map((page, index) => readPage(page, `context page ${index + 1}`));
    return { ok: true, context: { pages, lookups: readLookups(fields.lookups) } };
  } catch (caught) {
    if (caught instanceof Refusal) return { ok: false, message: caught.message };
    // A getter or a proxy in the input can throw. Fixed text only.
    return { ok: false, message: "context could not be read." };
  }
}
