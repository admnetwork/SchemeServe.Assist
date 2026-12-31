import type { CaseAnswer } from "../rule-test/case";
import {
  isPlaceholderValue,
  isRatingFigure,
  quoteAnswers,
  rowName,
  type AnswerSource,
  type DraftAnswer,
  type QuoteAnswer,
  type QuoteAnswersOptions,
  type QuoteDraft,
} from "./quote-answers";
import { comparable } from "./quote-read-back";

// The adjustment of slice 5 Task 16. Spec: docs/specs/doing/slice-5-ingestion-and-quotes.md, A13.
// The check sends :initialise with quoteType=Adjustment, the case's answers over the defaults, then the changes. The
// write sends only the changes. So for an adjustment the check body and the write body differ.
// Core takes each answer that is not sent from the record that the adjustment clones, then from the default
// (QA/BLL/CaseRecordCreationService.cs:486-507). A table cell that is not sent stays too: Core counts the rows from the
// names of the request and of the record (CaseRecordCreationService.cs:1242-1253), and takes each cell that is not
// sent from the record (:1326-1334).
// Before comes from the record, never from model text. The values stay in memory, never in browser storage or a log line.

// One answer that the adjustment changes. before is the record's value, or null when the record does not hold the name.
// questionName is in the _Row#<n> form.
export type AdjustmentChange = { questionName: string; before: string | null; after: string; source: AnswerSource };

// The row count names of a table or multi-page. Core works them out from the _Row# names (CRCS:1236-1240), and the
// experiment sent none (spec A13).
const ROW_COUNT = /_(?:Deleted)?RowCount$/i;

// The name as the compare reads it: the _Row#<n> form in lower case. Core matches a name with no regard to case
// (QuoteApi/Models/Answers.cs:43-68).
function nameKey(name: string): string {
  return rowName(name).toLowerCase();
}

function recordValues(record: readonly CaseAnswer[]): Map<string, string | null> {
  const values = new Map<string, string | null>();
  for (const answer of record) {
    const key = nameKey(answer.questionName);
    if (!values.has(key)) values.set(key, answer.value);
  }
  return values;
}

// The answers of the draft that differ from the record. A null record value reads as empty. An unchanged answer is
// left out. The values compare as the read-back compares them (comparable): "250" equals "250.00", and a date token
// equals the date of today. today is yyyy-MM-dd. The order is the order of the draft.
// Two draft names of one cell give one change, the last one, as overCase does for the check. Core would take the first.
// defaults are the answers of :initialise. For a name that the record does not hold, Core takes the default when no answer is
// sent (CaseRecordCreationService.cs:505-516). So an empty answer over a default with a value is a change too.
export function adjustmentDelta(record: readonly CaseAnswer[], today: string, draft: QuoteDraft, defaults: readonly QuoteAnswer[] = []): AdjustmentChange[] {
  const values = recordValues(record);
  const defaultValues = recordValues(defaults);
  const changes = new Map<string, AdjustmentChange>();
  for (const [name, answer] of draft) {
    const key = nameKey(name);
    const before = values.has(key) ? (values.get(key) ?? null) : null;
    changes.delete(key);
    const byDefault = before === null ? (defaultValues.get(key) ?? "") : "";
    const overDefault = answer.value === "" && byDefault !== "" && !isPlaceholderValue(byDefault);
    if (!overDefault && comparable(before ?? "", today) === comparable(answer.value, today)) continue;
    changes.set(key, { questionName: rowName(name), before, after: answer.value, source: answer.source });
  }
  return [...changes.values()];
}

// The answers of the record as a draft of source case. It leaves out a null value, a placeholder, a rating figure, and
// a row count. ratingFigures is as for quoteAnswers.
export function caseDraft(record: readonly CaseAnswer[], ratingFigures: ReadonlySet<string> | undefined): QuoteDraft {
  const draft = new Map<string, DraftAnswer>();
  const seen = new Set<string>();
  for (const answer of record) {
    const name = rowName(answer.questionName);
    const key = name.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    if (answer.value === null || isPlaceholderValue(answer.value)) continue;
    if (ROW_COUNT.test(name) || isRatingFigure(name, ratingFigures)) continue;
    draft.set(name, { value: answer.value, source: "case" });
  }
  return draft;
}

// The draft with the changes over the case answers. A change replaces the case answer of the same name, with no regard
// to case, and goes after the case answers.
export function overCase(base: QuoteDraft, draft: QuoteDraft): QuoteDraft {
  const merged = new Map(base);
  for (const [name, answer] of draft) {
    const key = nameKey(name);
    for (const existing of [...merged.keys()]) if (nameKey(existing) === key) merged.delete(existing);
    merged.set(name, answer);
  }
  return merged;
}

// The body of the check: the defaults, then the case answers over them, then the draft over those (spec A13).
export function adjustmentCheckAnswers(
  defaults: readonly QuoteAnswer[],
  record: readonly CaseAnswer[],
  draft: QuoteDraft,
  options: QuoteAnswersOptions,
): QuoteAnswer[] {
  return quoteAnswers(defaults, overCase(caseDraft(record, options.ratingFigures), draft), options);
}

// The answers of the write: only the changes (spec A13).
export function adjustmentWriteAnswers(record: readonly CaseAnswer[], draft: QuoteDraft, today: string, defaults: readonly QuoteAnswer[] = []): QuoteAnswer[] {
  return adjustmentDelta(record, today, draft, defaults).map((change) => ({ questionName: change.questionName, value: change.after }));
}

// A date that a fact gives for the effective date. inDelta is true when the fact's answer is a change of the case.
export type DateCandidate = { value: string; inDelta: boolean };

const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/;

// The effective date to fill from the facts, or null. A candidate counts when it is a change of the case, or when it is
// after the inception date of the latest record. A fact that only repeats the start of the cover changes nothing. With
// no date, Core uses today once the cover has started (QA/BLL/CaseRecordCreationService.cs:403-405), so such a fact must
// not back-date the adjustment (review R1). recordInception is the record's InceptionDate, such as
// "2026-10-01T00:00:00", or null.
export function effectiveDateFact(candidates: readonly DateCandidate[], recordInception: string | null): string | null {
  const start = recordInception !== null && ISO_DAY.test(recordInception.slice(0, 10)) ? recordInception.slice(0, 10) : null;
  for (const candidate of candidates) {
    if (candidate.inDelta) return candidate.value;
    if (start !== null && ISO_DAY.test(candidate.value) && candidate.value > start) return candidate.value;
  }
  return null;
}
