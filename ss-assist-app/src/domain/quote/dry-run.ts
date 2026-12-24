import type { QuestionSet } from "../question-set/types";
import { foldedAnswers, questionsInPlay } from "../ingest/in-play";
import { upper as fold } from "../ingest/rule-match";
import type { QuoteType } from "../ingest/set-behaviour";

// The result of the validation check, POST /quote/{requestId}:validate-all.
// The reply is a QuoteResponse (QA/Models/Validation/QuoteResponse.cs:20-38). Its questions and pages are objects
// keyed by name, not lists. A question is a QuestionResponse with isVisible, isValid, and validationError
// (QuestionResponse.cs:6-12). A page is a PageResponse with isVisible and isValid (PageResponse.cs:3-11).

// One visible invalid question. The message is Core's validation text, such as "This question is required for X".
// The UI renders it as plain text only, and no log gets it.
export type InvalidQuestion = { name: string; message: string };

// Valid, or the visible invalid questions and pages. An Invalid result can name no question, for example when only a
// _Row<n> cell failed. It is still not Valid.
export type DryRun = { status: "Valid" } | { status: "Invalid"; questions: InvalidQuestion[]; pages: string[] };

// A Core before 892c59cc9 (2026-11-30) saves _Row<n> cells at :initialise, and the answers add _Row#<n> cells. So the
// reply names each multi-page cell in both forms. Only the # form gives a true check (dev, 2026-11-27, requests 3 and 6).
// A later Core saves and names the # form only.
const PLAIN_ROW = /_Row\d+$/i;

type Entry = { isVisible: boolean; isValid: boolean; message: string };

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

// One question or page entry, or null when its shape is not Core's. A missing isVisible counts as visible.
function readEntry(value: unknown): Entry | null {
  if (!isObject(value) || typeof value.isValid !== "boolean") return null;
  if (value.isVisible !== undefined && typeof value.isVisible !== "boolean") return null;
  if (value.validationError !== undefined && value.validationError !== null && typeof value.validationError !== "string") return null;
  return {
    isVisible: value.isVisible !== false,
    isValid: value.isValid,
    message: typeof value.validationError === "string" ? value.validationError : "",
  };
}

// The visible invalid names of a keyed object, in reply order, or null when an entry has the wrong shape.
function readInvalid(value: unknown): { name: string; message: string }[] | null {
  if (!isObject(value)) return null;
  const invalid: { name: string; message: string }[] = [];
  for (const [name, item] of Object.entries(value)) {
    const entry = readEntry(item);
    if (entry === null) return null;
    if (entry.isVisible && !entry.isValid) invalid.push({ name, message: entry.message });
  }
  return invalid;
}

// The check result, or null when the reply is not a QuoteResponse of Valid or Invalid.
// A Valid status with a visible invalid question gives Invalid, so that the result never claims more than the reply.
export function readDryRun(reply: unknown): DryRun | null {
  if (!isObject(reply)) return null;
  if (reply.status !== "Valid" && reply.status !== "Invalid") return null;
  const questions = readInvalid(reply.questions);
  const pages = readInvalid(reply.pages);
  if (questions === null || pages === null) return null;
  const invalid = questions.filter((question) => !PLAIN_ROW.test(question.name));
  if (reply.status === "Valid" && invalid.length === 0) return { status: "Valid" };
  return { status: "Invalid", questions: invalid, pages: pages.map((page) => page.name) };
}

type SentAnswer = { questionName: string; value: string };

// The result without the messages that an answer of the person made stale (Task 9y). A message is for the answers of
// its check. When the person gives a question an answer that differs from the answer that the check sent, or gives an
// answer to a question that the check sent with none, the message of that question leaves. given holds the answers of
// the person by name. Core matches a name with no regard to case. Any other message stays, also when another answer
// changed, because code cannot tell whether that change affects it.
export function withoutAnsweredSince(result: DryRun, sent: readonly SentAnswer[], given: Readonly<Record<string, string>>): DryRun {
  if (result.status === "Valid") return result;
  const before = new Map(sent.map((answer) => [answer.questionName.toUpperCase(), answer.value]));
  const now = new Map(Object.entries(given).map(([name, value]) => [name.toUpperCase(), value]));
  const questions = result.questions.filter((question) => {
    const key = question.name.toUpperCase();
    return !now.has(key) || now.get(key) === before.get(key);
  });
  return questions.length === result.questions.length ? result : { ...result, questions };
}

// The result without the messages of questions that left play since the check (Task 9ab). The check runs by itself
// only when no decision is open, so an answer can put a question out of play after the check. Core does not ask a
// question that is not in play, so its old message is stale. A message leaves only when code is certain: the local
// in-play check puts its question in play, or possibly in play, for the answers that the check sent, and puts it out
// of play for the current answers. When code called the question not in play also for the sent answers, code and
// Core disagree, and the message of Core stays. A name that is not a question of the set stays.
export function withoutLeftPlay(
  result: DryRun,
  set: QuestionSet,
  quoteType: QuoteType,
  sent: readonly SentAnswer[],
  current: Readonly<Record<string, string>>,
  now?: Date,
): DryRun {
  if (result.status === "Valid") return result;
  const playing = (answers: Readonly<Record<string, string>>) => {
    const inPlay = questionsInPlay(set, answers, quoteType, { now });
    return new Set([...inPlay.questions, ...inPlay.unknown].map((question) => fold(question.name)));
  };
  const before = playing(foldedAnswers(sent.map((answer) => [answer.questionName, answer.value] as const)));
  const after = playing(current);
  const questions = result.questions.filter((question) => {
    const key = fold(question.name);
    return !before.has(key) || after.has(key);
  });
  return questions.length === result.questions.length ? result : { ...result, questions };
}
