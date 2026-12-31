import { hasExactKeys, foldWhiteSpace, quoteLocator, quoteMatcher, isObject, quoteOfPieces, readDisposition, readQuoteParts, type Disposition, type Fact } from "./facts";
import { repairMojibake, repairModelText } from "./mojibake";
import { readLines, statementPieces, type Line } from "./quote-lines";

// Extract once (Nic, 2026-11-27, slice 5 Task 9b). The mapping of a submission has two steps:
// 1. The extract-facts task: the model gets the submission alone, with no question set, and gives the list of facts.
//    Each fact has a quote, a value, and an optional short label. Code gives each fact its id, and drops a fact whose
//    quote is not in the submission. When a label stands between the lines of a value, the quote comes in pieces:
//    quote is the first piece, and the optional quoteMore holds the next pieces (Task 9j).
// 2. The map-submission task, once for each unit: the model gets the whole submission, the fixed list of facts with
//    their ids, and the pages of the unit. It gives dispositions only for the facts that the pages of the unit take.
// joinUnits (units.ts) merges the dispositions of the units by fact id.

// One fact as the model gives it. The model gives no id. quoteMore holds the next pieces of the quote, when it has more
// than one piece.
export type ExtractedFact = { quote: string; quoteMore?: string[]; value: string; label?: string };

export type ParseExtractionResult = { ok: true; facts: ExtractedFact[] } | { ok: false; errors: string[] };

function isText(value: unknown): value is string {
  return typeof value === "string" && value.trim() !== "";
}

// Read the reply of the extract-facts task. It is strict: { facts: [{ quote, quoteMore?, value, label? }] } and no
// other field. A label or a quoteMore of null is absent, because strict mode gives an optional field as null. An empty
// quoteMore is absent too. It gives the text of the model as it is: factsFromExtraction repairs a fact only where the
// repair proves right. It never throws.
export function parseExtraction(json: unknown): ParseExtractionResult {
  try {
    if (!isObject(json) || !hasExactKeys(json, ["facts"]) || !Array.isArray(json.facts)) return { ok: false, errors: ["The reply must have a list of facts, and no other field."] };
    const errors: string[] = [];
    const facts: ExtractedFact[] = [];
    json.facts.forEach((item: unknown, index: number) => {
      if (!isObject(item) || !hasExactKeys(item, ["quote", "value"], ["label", "quoteMore"]) || !isText(item.quote) || typeof item.value !== "string") {
        errors.push(`facts[${index}] is not a valid fact.`);
        return;
      }
      const label = item.label;
      if (label !== null && label !== undefined && !isText(label)) {
        errors.push(`facts[${index}] has a label that is not text.`);
        return;
      }
      const more = item.quoteMore;
      const quoteMore = more === null || more === undefined || (Array.isArray(more) && more.length === 0) ? [] : readQuoteParts(more);
      if (quoteMore === null) {
        errors.push(`facts[${index}] has quote pieces that are not text.`);
        return;
      }
      facts.push({ quote: item.quote, ...(quoteMore.length > 0 ? { quoteMore } : {}), value: item.value, ...(isText(label) ? { label } : {}) });
    });
    return errors.length > 0 ? { ok: false, errors } : { ok: true, facts };
  } catch {
    return { ok: false, errors: ["The reply could not be read."] };
  }
}

// A fact that code dropped. index is its place in the reply, from 0. The quote, the quote pieces, the value, and the
// label let the person see what code dropped (Task 9j, Nic, 2026-11-28). The UI shows them as information only.
export type ExtractDrop = { index: number; reason: "quote-not-found"; quote: string; quoteParts?: string[]; value: string; label?: string };

// A fact whose quote code repaired: broken encoding (2026-12-02), or one wrong punctuation mark (withRightMark). index is its place in the reply, from 0. before is the quote
// of the model and after is the repaired quote, each with its pieces joined. label is the repaired label of the model.
// The UI shows them as information only.
export type ExtractRepair = { index: number; before: string; after: string; label?: string };

// The fact with each text repaired by repairMojibake. Null when no piece of the quote changed.
function repairedFact(item: ExtractedFact): ExtractedFact | null {
  const pieces = [item.quote, ...(item.quoteMore ?? [])].map(repairMojibake);
  if (!pieces.some((piece) => piece.repaired)) return null;
  const [quote, ...quoteMore] = pieces.map((piece) => piece.text);
  if (quote === undefined) return null;
  const label = item.label === undefined ? {} : { label: repairMojibake(item.label).text };
  return { quote, ...(quoteMore.length > 0 ? { quoteMore } : {}), value: repairMojibake(item.value).text, ...label };
}

// The fact with the pieces of its quote in the order of the page, when the model moved the tick marks to the end of a
// statement that wraps (quote-lines.ts). The fact stays as it is when its own quote passes or the new pieces do not.
function inPageOrder(item: ExtractedFact, found: ReturnType<typeof quoteMatcher>, lines: () => readonly Line[]): ExtractedFact {
  if (found(piecesOf(item))) return item;
  const [quote, ...quoteMore] = statementPieces(piecesOf(item).join(" "), lines()) ?? [];
  if (quote === undefined || !found([quote, ...quoteMore])) return item;
  const { quoteMore: _old, ...rest } = item;
  return { ...rest, quote, ...(quoteMore.length > 0 ? { quoteMore } : {}) };
}

// The marks that the model can swap when it copies a quote. A tick box, a currency sign, and a percent sign are not here,
// because they carry an answer.
const MARK = /[,;:.()'"\u2018\u2019\u201C\u201D\u2013\u2014-]/u;
const WORD = /[\p{L}\p{N}]/u;
// A piece with more marks or characters than this is a list or a row of dots. It stays dropped, which keeps the check fast.
const MOST_MARKS = 12;
const LONGEST_PIECE = 400;

// True when a wrong mark at this place can change what the text says: a mark in a number or before an amount, a mark inside
// an email address, a name, or a reference, and a mark that stands alone, such as "-" in the cell of a table.
function markCarriesMeaning(before: string, after: string): boolean {
  const left = before.at(-1) ?? " ";
  const right = after[0] ?? " ";
  if (/\d\s*$/u.test(before) || /^\s*[\d\u00A3$\u20AC]/u.test(after)) return true;
  return (WORD.test(left) && WORD.test(right)) || (!WORD.test(left) && !WORD.test(right));
}

type Submission = { folded: string; places: (quote: string) => number };

// The piece in the words of the submission, when the model swapped one punctuation mark for another, such as "apprentices,
// paid" for "apprentices) paid". A live run lost a fact so, and the default of the scheme stood. The rule is narrow on
// purpose: another live run left out one digit of a sum insured, and no rule may accept that. So the piece has three words
// or more, the mark carries no meaning, all other characters are equal, and the text fits one place only.
// null when no such place exists.
function withRightMark(piece: string, submission: Submission): string | null {
  const text = foldWhiteSpace(piece);
  const marks = [...text].length === text.length ? [...text].flatMap((character, index) => (MARK.test(character) ? [index] : [])) : [];
  if (marks.length === 0 || marks.length > MOST_MARKS || text.length > LONGEST_PIECE || (text.match(/[\p{L}\p{N}]+/gu) ?? []).length < 3) return null;
  const { folded } = submission;
  const places = new Map<number, string>();
  for (const index of marks) {
    const before = text.slice(0, index);
    const after = text.slice(index + 1);
    if (markCarriesMeaning(before, after)) continue;
    // Find the longer side, then compare the other side beside it.
    const [part, offset] = before.length >= after.length ? [before, 0] : [after, index + 1];
    for (let at = folded.indexOf(part); at !== -1; at = folded.indexOf(part, at + 1)) {
      const start = at - offset;
      const words = start < 0 ? "" : folded.slice(start, start + text.length);
      if (words.length !== text.length || !words.startsWith(before) || !words.endsWith(after) || !MARK.test(words[index]!)) continue;
      if (WORD.test(folded[start - 1] ?? " ") && WORD.test(words[0]!)) continue;
      if (WORD.test(folded[start + text.length] ?? " ") && WORD.test(words.at(-1)!)) continue;
      places.set(start, words);
    }
  }
  const [words] = places.values();
  return places.size === 1 && words !== undefined && submission.places(words) === 1 ? words : null;
}

// The fact with each piece that fails in the words of the submission (withRightMark). Null when a piece has no such words,
// and when the value or the label holds the wrong mark too, because the fact would then carry it to the case.
function rightMarksFact(item: ExtractedFact, found: ReturnType<typeof quoteMatcher>, submission: () => Submission): ExtractedFact | null {
  const pieces = piecesOf(item).map((piece) => (found(piece) ? piece : withRightMark(piece, submission())));
  const [quote, ...quoteMore] = pieces.filter((piece) => piece !== null);
  if (quote === undefined || quoteMore.length + 1 < pieces.length) return null;
  const plain = (text: string): string => foldWhiteSpace(text).toLowerCase();
  const given = plain(piecesOf(item).join(" "));
  const right = plain([quote, ...quoteMore].join(" "));
  const lost = (text: string | undefined): boolean => text !== undefined && given.includes(plain(text)) && !right.includes(plain(text));
  if (lost(item.value) || lost(item.label)) return null;
  const { quoteMore: _old, ...rest } = item;
  return { ...rest, quote, ...(quoteMore.length > 0 ? { quoteMore } : {}) };
}

const YES_OR_NO = /^\s*(?:yes|no)\.?\s*$/iu;
const NOT = /\bnot\b|n['’]t\b/iu;
const NEGATION = /\b(?:not|no|non|never|without|cannot)\b|n['’]t\b/iu;
// The first answer place of a form: a tick box, or a printed Yes or No after a bar or a colon.
const ANSWER_PLACE = /\[[ x]?\]|[☐☑☒]|[|:][\s|:*]*(?:yes|no)\b/iu;

// The words of the form as the label of a Yes or No fact, when the statement of the form says "not" and the label of the
// model leaves it out. "The business is not self contained: No" with the label "Business self contained" reads as the
// opposite answer, and a live run mapped it so. The statement is the text before the first answer place. A "not" with no
// answer place after it can be the answer itself, such as "The property is not listed", so that label stays.
// null when the label can stay.
function negatedLabel(item: ExtractedFact): string | null {
  if (item.label === undefined || !YES_OR_NO.test(item.value) || NEGATION.test(item.label)) return null;
  const quote = piecesOf(item).join(" ").replace(/\s+/gu, " ");
  const place = ANSWER_PLACE.exec(quote);
  if (place === null) return null;
  // The word beside the first box, as in "Yes [ ] No [x]", is a part of the answer.
  const statement = quote.slice(0, place.index).replace(/[\s|:*]+(?:yes|no)\s*$/iu, "").replace(/[\s|:*]+$/u, "").trim();
  // An instruction in brackets, such as "(if not, give details)", does not negate the statement.
  return NOT.test(statement.replace(/\([^)]*\)?/gu, " ")) ? statement : null;
}

function piecesOf(item: ExtractedFact): string[] {
  return [item.quote, ...(item.quoteMore ?? [])];
}

// The facts of the extraction with the ids that code gives: "fact-<n>" in reply order, from 1, after the drops. Code
// keeps a fact only when quoteMatcher finds its quote, or each of its pieces, in the submission (the evidence
// contract). With no label, the label is the value, or "Fact <n>" for an empty value.
// Review R2 (2026-12-02): code checks the quote of the model first. Only when it fails and the repaired quote passes
// does code use the repaired quote, value, and label, and list the fact in repaired. A submission that itself holds
// "Â£" thus keeps a quote of "Â£".
export function factsFromExtraction(
  extracted: readonly ExtractedFact[],
  submission: string,
): { facts: Fact[]; dropped: ExtractDrop[]; repaired: ExtractRepair[] } {
  const found = quoteMatcher(submission);
  let lines: Line[] | undefined;
  let read: Submission | undefined;
  const places = (): Submission => {
    if (read === undefined) {
      const locate = quoteLocator(submission);
      read = { folded: foldWhiteSpace(submission), places: (quote) => locate(quote)?.places ?? 0 };
    }
    return read;
  };
  const facts: Fact[] = [];
  const dropped: ExtractDrop[] = [];
  const repaired: ExtractRepair[] = [];
  extracted.forEach((reply, index) => {
    const given = inPageOrder(reply, found, () => (lines ??= readLines(submission)));
    let item = given;
    if (!found(piecesOf(given))) {
      const repair = [repairedFact(given), rightMarksFact(given, found, places)].find((fact) => fact !== null && found(piecesOf(fact)));
      if (!repair) {
        dropped.push({ index, reason: "quote-not-found", ...quoteOfPieces(piecesOf(given)), value: given.value, ...(given.label === undefined ? {} : { label: given.label }) });
        return;
      }
      item = repair;
      repaired.push({ index, before: quoteOfPieces(piecesOf(given)).quote, after: quoteOfPieces(piecesOf(repair)).quote, ...(repair.label === undefined ? {} : { label: repair.label }) });
    }
    const id = `fact-${facts.length + 1}`;
    const label = negatedLabel(item) ?? item.label ?? (item.value.trim() !== "" ? item.value : `Fact ${facts.length + 1}`);
    facts.push({ id, topic: "submission", label, value: item.value, source: "submission", ...quoteOfPieces(piecesOf(item)) });
  });
  return { facts, dropped, repaired };
}

// The fact list of a unit prompt: the id that code gave, the label, the value, and the quote of each fact, as JSON. The
// map-submission prompt sends it, and sliceForModel counts it.
export function factListText(facts: readonly Pick<Fact, "id" | "label" | "value" | "quote">[]): string {
  return JSON.stringify(facts.map(({ id, label, value, quote }) => ({ id, label, value, quote })));
}

// repaired is the count of the texts of the reply whose broken encoding code repaired (repairModelText).
export type ParseUnitReplyResult = { ok: true; dispositions: Disposition[]; repaired: number } | { ok: false; errors: string[] };

// A conversion that is only the word "Part" (task 9g). In E3 run 4 the model wrote a raw double quote after "Part " in
// a JSON string, and the reply stopped there. The reply was valid JSON, so each later fact of the unit got a silent
// "not mapped". Such a conversion makes the unit fail, so that its pages show as not covered.
const CUT_PART_MARKER = /^\s*part\s*$/iu;

// Read the reply of one unit: { dispositions } and no other field. A unit gives no fact and no "not mapped": code gives
// "not mapped" to a fact that no unit takes. A conversion cut at the part marker refuses the reply. Code repairs the
// broken encoding of each text first (repairModelText), unless repair is false. The browser reads the body of the route
// again with repair false, so it repairs nothing a second time. It never throws.
export function parseUnitReply(reply: unknown, options: { repair: boolean } = { repair: true }): ParseUnitReplyResult {
  try {
    const { value: json, repaired } = options.repair ? repairModelText(reply) : { value: reply, repaired: 0 };
    if (!isObject(json) || !hasExactKeys(json, ["dispositions"]) || !Array.isArray(json.dispositions)) {
      return { ok: false, errors: ["The reply must have a list of dispositions, and no other field."] };
    }
    const errors: string[] = [];
    const dispositions: Disposition[] = [];
    json.dispositions.forEach((item: unknown, index: number) => {
      const disposition = readDisposition(item);
      const cutAtPart = disposition?.state === "mapped" && disposition.conversion !== undefined && CUT_PART_MARKER.test(disposition.conversion);
      if (disposition === null || disposition.state === "not mapped" || cutAtPart) errors.push(`dispositions[${index}] is not a valid disposition.`);
      else dispositions.push(disposition);
    });
    return errors.length > 0 ? { ok: false, errors } : { ok: true, dispositions, repaired };
  } catch {
    return { ok: false, errors: ["The reply could not be read."] };
  }
}
