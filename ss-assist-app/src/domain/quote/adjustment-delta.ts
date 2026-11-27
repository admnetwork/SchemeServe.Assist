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
// left out. The order is the order of the draft.
export function adjustmentDelta(record: readonly CaseAnswer[], draft: QuoteDraft): AdjustmentChange[] {
  const values = recordValues(record);
  const changes: AdjustmentChange[] = [];
  for (const [name, answer] of draft) {
    const key = nameKey(name);
    const before = values.has(key) ? (values.get(key) ?? null) : null;
    if ((before ?? "") === answer.value) continue;
    changes.push({ questionName: rowName(name), before, after: answer.value, source: answer.source });
  }
  return changes;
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
export function adjustmentWriteAnswers(record: readonly CaseAnswer[], draft: QuoteDraft): QuoteAnswer[] {
  return adjustmentDelta(record, draft).map((change) => ({ questionName: change.questionName, value: change.after }));
}
