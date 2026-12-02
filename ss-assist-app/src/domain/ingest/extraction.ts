import { hasExactKeys, quoteMatcher, isObject, quoteOfPieces, readDisposition, readQuoteParts, type Disposition, type Fact } from "./facts";
import { repairModelText } from "./mojibake";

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

// repaired is the count of the texts of the reply whose broken encoding code repaired (repairModelText).
export type ParseExtractionResult = { ok: true; facts: ExtractedFact[]; repaired: number } | { ok: false; errors: string[] };

function isText(value: unknown): value is string {
  return typeof value === "string" && value.trim() !== "";
}

// Read the reply of the extract-facts task. It is strict: { facts: [{ quote, quoteMore?, value, label? }] } and no
// other field. A label or a quoteMore of null is absent, because strict mode gives an optional field as null. An empty
// quoteMore is absent too. Code repairs the broken encoding of each text first, so the quote check gets the repaired
// text. It never throws.
export function parseExtraction(reply: unknown): ParseExtractionResult {
  try {
    const { value: json, repaired } = repairModelText(reply);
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
    return errors.length > 0 ? { ok: false, errors } : { ok: true, facts, repaired };
  } catch {
    return { ok: false, errors: ["The reply could not be read."] };
  }
}

// A fact that code dropped. index is its place in the reply, from 0. The quote, the quote pieces, the value, and the
// label let the person see what code dropped (Task 9j, Nic, 2026-11-28). The UI shows them as information only.
export type ExtractDrop = { index: number; reason: "quote-not-found"; quote: string; quoteParts?: string[]; value: string; label?: string };

// The facts of the extraction with the ids that code gives: "fact-<n>" in reply order, from 1, after the drops. Code
// keeps a fact only when quoteMatcher finds its quote, or each of its pieces, in the submission (the evidence
// contract). With no label, the label is the value, or "Fact <n>" for an empty value.
export function factsFromExtraction(extracted: readonly ExtractedFact[], submission: string): { facts: Fact[]; dropped: ExtractDrop[] } {
  const found = quoteMatcher(submission);
  const facts: Fact[] = [];
  const dropped: ExtractDrop[] = [];
  extracted.forEach((item, index) => {
    const pieces = [item.quote, ...(item.quoteMore ?? [])];
    const quote = quoteOfPieces(pieces);
    if (!found(pieces)) {
      dropped.push({ index, reason: "quote-not-found", ...quote, value: item.value, ...(item.label === undefined ? {} : { label: item.label }) });
      return;
    }
    const id = `fact-${facts.length + 1}`;
    const label = item.label ?? (item.value.trim() !== "" ? item.value : `Fact ${facts.length + 1}`);
    facts.push({ id, topic: "submission", label, value: item.value, source: "submission", ...quote });
  });
  return { facts, dropped };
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
// broken encoding of each text first. It never throws.
export function parseUnitReply(reply: unknown): ParseUnitReplyResult {
  try {
    const { value: json, repaired } = repairModelText(reply);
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
