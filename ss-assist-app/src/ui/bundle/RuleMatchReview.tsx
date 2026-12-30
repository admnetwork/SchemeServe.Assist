import { useId, useState } from "react";
import type { ImportEdits, ImportPlan } from "../../domain/bundle/import-plan";
import { RULE_MATCH_TEXT, type RuleChoice, type RuleMatchRow } from "../../domain/bundle/rule-match";
import { WorkingLine } from "../parts/WorkingLine";
import { withRuleChoice, withRulePriority } from "../../jobs/import/edits";
import { RULE_RESULT_TEXT } from "../../jobs/import/words";
import type { TargetRuleReads } from "../../jobs/import/useTargetScheme";

// The rule match of an import into an existing scheme, slice 10 Task 7. Spec: docs/specs/doing/slice-10-copy-gaps.md,
// Part A, "Rule match" and "Priority". The panel shows each rule of the bundle with its match on the target scheme, the
// person's Add or Skip, and the priority of each added rule with the target rules of the same insurer near it. The
// person's choices go to the edits of the plan. The plan holds the match (rule-match.ts). Replace waits for Core R2
// (Task 8), so the panel does not offer it.

export const RULE_REVIEW_TEXT = {
  ...RULE_RESULT_TEXT,
  title: "Rules of the bundle and of the target scheme",
  lead: "A rule has no name, so Assist compares the content of each rule after the mapping. A rule equal to a rule of the target scheme is skipped by default.",
  readAgain: "Read the rules again",
  choice: (label: string) => `${label}: add or skip`,
  add: "Add",
  skip: "Skip",
  priority: (label: string) => `${label}: priority`,
} as const;

export type RuleMatchReviewProps = {
  match: NonNullable<ImportPlan["ruleMatch"]>;
  edits: ImportEdits;
  onEdit: (edits: ImportEdits) => void;
  reads?: TargetRuleReads | undefined;
  onReadAgain?: (ids: readonly number[]) => void;
};

export function RuleMatchReview({ match, edits, onEdit, reads, onReadAgain }: RuleMatchReviewProps) {
  const titleId = useId();
  // The text in each priority field, so that the person can type a value that is not a number yet.
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const count = (kind: RuleMatchRow["match"]) => match.rows.filter((row) => row.match === kind).length;
  const reading = reads?.reading.length ?? 0;
  const failed = reads?.failed ?? [];

  function choose(row: RuleMatchRow, choice: RuleChoice) {
    onEdit(withRuleChoice(edits, row.key, choice));
  }

  function setPriority(row: RuleMatchRow, text: string) {
    setDrafts({ ...drafts, [row.key]: text });
    onEdit(withRulePriority(edits, row.key, text));
  }

  return (
    <section className="export-card" aria-labelledby={titleId}>
      <h2 id={titleId} className="export-card__title" tabIndex={-1}>
        {RULE_REVIEW_TEXT.title}
      </h2>
      <p className="compare__note">{RULE_REVIEW_TEXT.lead}</p>
      <p className="compare__note">{RULE_REVIEW_TEXT.counts(count("equal"), count("similar"), count("none"))}</p>
      {reading > 0 ? (
        <WorkingLine text={RULE_REVIEW_TEXT.reading(reading)} className="compare__note" />
      ) : (
        match.unverified.length > 0 && <p className="compare__note">{RULE_MATCH_TEXT.reread(match.unverified.length)}</p>
      )}
      {failed.length > 0 && (
        <div className="export-row">
          {failed.map((item) => (
            <p key={item.id} className="error" role="alert">
              {item.reason}
            </p>
          ))}
          {onReadAgain && (
            <button type="button" className="small-button" onClick={() => onReadAgain(failed.map(({ id }) => id))}>
              {RULE_REVIEW_TEXT.readAgain}
            </button>
          )}
        </div>
      )}
      <ul className="mapping-list" aria-label="Rule match">
        {match.rows.map((row) => (
          <li key={row.key} className={row.choice === "skip" ? "mapping-row mapping-row--left-out" : "mapping-row"} aria-label={row.label}>
            <div className="mapping-row__head">
              <span className="mapping-row__name">{row.label}</span>
              <span className="compare__note">
                {row.match === "equal" && row.targetId !== undefined
                  ? RULE_REVIEW_TEXT.equal(row.targetId)
                  : row.match === "similar" && row.targetId !== undefined
                    ? RULE_REVIEW_TEXT.similar(row.targetId, row.differs ?? [])
                    : RULE_REVIEW_TEXT.none}
              </span>
              <select className="mapping-row__picker" aria-label={RULE_REVIEW_TEXT.choice(row.label)} value={row.choice} onChange={(event) => choose(row, event.target.value as RuleChoice)}>
                <option value="add">{RULE_REVIEW_TEXT.add}</option>
                <option value="skip">{RULE_REVIEW_TEXT.skip}</option>
              </select>
            </div>
            {row.choice === "add" ? (
              <div className="export-row">
                <input
                  type="number"
                  step={1}
                  className="input"
                  aria-label={RULE_REVIEW_TEXT.priority(row.label)}
                  value={drafts[row.key] ?? (Number.isNaN(row.priority) ? "" : String(row.priority))}
                  onChange={(event) => setPriority(row, event.target.value)}
                />
                <span className="compare__note">{RULE_REVIEW_TEXT.source(row.sourcePriority)}</span>
                <span className="compare__note">{RULE_REVIEW_TEXT.near(row.near)}</span>
                {row.duplicateOf !== undefined && <p className="compare__note">{RULE_MATCH_TEXT.duplicate(row.priority, row.duplicateOf)}</p>}
                {!row.priorityValid && (
                  <p className="error" role="alert">
                    {RULE_MATCH_TEXT.badPriority([row.label])}
                  </p>
                )}
              </div>
            ) : (
              <p className="compare__note">{RULE_REVIEW_TEXT.skipped}</p>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}
