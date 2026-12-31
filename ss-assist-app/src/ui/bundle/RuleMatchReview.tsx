import { useState } from "react";
import type { ImportEdits, ImportPlan } from "../../domain/bundle/import-plan";
import { RULE_MATCH_TEXT, type RuleChoice, type RuleMatchRow } from "../../domain/bundle/rule-match";
import { WorkingLine } from "../parts/WorkingLine";
import { withRuleChoice, withRulePriority } from "../../jobs/import/edits";
import { RULE_RESULT_TEXT } from "../../jobs/import/words";
import { plural } from "../text";
import { Card } from "./Card";
import { SharedLine, StateMark } from "./ReviewLine";
import { SearchList } from "./SearchList";
import { useStepFold } from "./useStepFold";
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
  equalLine: (count: number) => plural(count, "rule equals a rule of the target", "rules equal a rule of the target"),
  noneLine: (count: number) => plural(count, "rule has no match", "rules have no match"),
} as const;

export type RuleMatchReviewProps = {
  match: NonNullable<ImportPlan["ruleMatch"]>;
  edits: ImportEdits;
  onEdit: (edits: ImportEdits) => void;
  reads?: TargetRuleReads | undefined;
  onReadAgain?: (ids: readonly number[]) => void;
};

// A bundle can have more than 300 rules. So the rules that equal a target rule share one line, and those with no match
// share one. A few rules, and each similar rule, have a line of their own.
const LINES_MAX = 5;

const addsSecond = ({ choice, duplicateOf }: RuleMatchRow) => choice === "add" && duplicateOf !== undefined;

export function RuleMatchReview({ match, edits, onEdit, reads, onReadAgain }: RuleMatchReviewProps) {
  // The text in each priority field, so that the person can type a value that is not a number yet.
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [open, setOpen] = useState<Partial<Record<RuleMatchRow["match"], boolean>>>({});
  // The order of the rules of each open line: first those that add a second rule with the same content. It is set when the
  // line opens, because a typed priority changes which rules those are, and a row must not move under the hands of the person.
  const [orders, setOrders] = useState<Partial<Record<RuleMatchRow["match"], ReadonlyMap<string, number>>>>({});
  const rowsOf = (kind: RuleMatchRow["match"]) => match.rows.filter((row) => row.match === kind);
  const [equal, similar, none] = [rowsOf("equal"), rowsOf("similar"), rowsOf("none")];
  const reading = reads?.reading.length ?? 0;
  const failed = reads?.failed ?? [];
  const isBad = (row: RuleMatchRow) => row.choice === "add" && !row.priorityValid;
  const bad = match.rows.filter(isBad).length;
  const chosenText = (rows: readonly RuleMatchRow[]) => {
    const add = rows.filter(({ choice }) => choice === "add");
    return RULE_REVIEW_TEXT.chosen(add.length, rows.length - add.length, rows.filter(addsSecond).length);
  };
  const problems = [
    ...(bad > 0 ? [`${plural(bad, "priority", "priorities")} not correct`] : []),
    ...(failed.length > 0 ? [`${plural(failed.length, "target rule", "target rules")} not read`] : []),
  ];
  const { fold } = useStepFold({
    line: `${plural(match.rows.length, "rule", "rules")}: ${chosenText(match.rows)}.${similar.length > 0 ? ` ${plural(similar.length, "rule is", "rules are")} similar to a target rule.` : ""}${reading > 0 ? ` ${RULE_REVIEW_TEXT.reading(reading)}` : ""}`,
    problem: problems.length > 0 ? problems.join(", ") : undefined,
  });

  function choose(row: RuleMatchRow, choice: RuleChoice) {
    onEdit(withRuleChoice(edits, row.key, choice));
  }

  function setPriority(row: RuleMatchRow, text: string) {
    setDrafts({ ...drafts, [row.key]: text });
    onEdit(withRulePriority(edits, row.key, text));
  }

  const ruleRow = (row: RuleMatchRow, isHidden = false) => (
    <li key={row.key} hidden={isHidden} className={isBad(row) ? "map-row map-row--unresolved" : "map-row"} aria-label={row.label}>
      <div className="map-row__head">
        <StateMark state={row.match === "equal" ? "matched" : row.match === "similar" ? "choice" : "create"} />
        <span className="map-row__name">{row.label}</span>
        <span className="map-row__note">
          {row.match === "equal" && row.targetId !== undefined
            ? RULE_REVIEW_TEXT.equal(row.targetId)
            : row.match === "similar" && row.targetId !== undefined
              ? RULE_REVIEW_TEXT.similar(row.targetId, row.differs ?? [])
              : RULE_REVIEW_TEXT.none}
        </span>
        <span className="map-row__end">
          <select className="mapping-row__picker" aria-label={RULE_REVIEW_TEXT.choice(row.label)} value={row.choice} onChange={(event) => choose(row, event.target.value as RuleChoice)}>
            <option value="add">{RULE_REVIEW_TEXT.add}</option>
            <option value="skip">{RULE_REVIEW_TEXT.skip}</option>
          </select>
        </span>
      </div>
      <div className="map-row__body">
        {row.choice === "add" ? (
          <div className="map-row__choices">
            <input
              type="number"
              step={1}
              className="input map-row__category"
              aria-label={RULE_REVIEW_TEXT.priority(row.label)}
              value={drafts[row.key] ?? (Number.isNaN(row.priority) ? "" : String(row.priority))}
              onChange={(event) => setPriority(row, event.target.value)}
            />
            <span className="map-row__text">{RULE_REVIEW_TEXT.source(row.sourcePriority)}</span>
            <span className="map-row__text">{RULE_REVIEW_TEXT.near(row.near)}</span>
            {row.duplicateOf !== undefined && <p className="map-row__text map-row__text--warning">{RULE_MATCH_TEXT.duplicate(row.priority, row.duplicateOf)}</p>}
            {!row.priorityValid && (
              <p className="error" role="alert">
                {RULE_MATCH_TEXT.badPriority([row.label])}
              </p>
            )}
          </div>
        ) : (
          <p className="map-row__text">{RULE_REVIEW_TEXT.skipped}</p>
        )}
      </div>
    </li>
  );

  function toggle(kind: "equal" | "none", rows: readonly RuleMatchRow[]) {
    if (!open[kind]) {
      const order = [...rows.filter(addsSecond), ...rows.filter((row) => !addsSecond(row))];
      setOrders({ ...orders, [kind]: new Map(order.map(({ key }, index) => [key, index])) });
    }
    setOpen({ ...open, [kind]: !open[kind] });
  }

  const inOrder = (kind: "equal" | "none", rows: readonly RuleMatchRow[]) => {
    const place = ({ key }: RuleMatchRow) => orders[kind]?.get(key) ?? rows.length;
    return [...rows].sort((a, b) => place(a) - place(b));
  };

  const lineOf = (kind: "equal" | "none", rows: readonly RuleMatchRow[], title: string) =>
    rows.length <= LINES_MAX ? (
      rows.map((row) => ruleRow(row))
    ) : (
      <SharedLine
        key={kind}
        mapKey={kind}
        name={title}
        label={title}
        title={title}
        state={kind === "equal" ? "matched" : "create"}
        note={{ text: chosenText(rows), tone: rows.some(addsSecond) ? "warning" : "quiet" }}
        openCount={rows.filter(isBad).length}
        isOpen={open[kind] === true}
        wasOpen={open[kind] !== undefined}
        onToggle={() => toggle(kind, rows)}
        end={<></>}
      >
        {() => (
          <SearchList label={title} name={`rule-match-${kind}`} className="map-list" items={inOrder(kind, rows).map((row) => ({ key: row.key, text: row.label, isProblem: isBad(row), node: (isHidden: boolean) => ruleRow(row, isHidden) }))} />
        )}
      </SharedLine>
    );

  return (
    <Card title={RULE_REVIEW_TEXT.title} fold={fold}>
      <p className="compare__note">{RULE_REVIEW_TEXT.lead}</p>
      <p className="compare__note">{RULE_REVIEW_TEXT.counts(equal.length, similar.length, none.length)}</p>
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
      <ul className="map-list" aria-label="Rule match">
        {similar.map((row) => ruleRow(row))}
        {lineOf("none", none, RULE_REVIEW_TEXT.noneLine(none.length))}
        {lineOf("equal", equal, RULE_REVIEW_TEXT.equalLine(equal.length))}
      </ul>
    </Card>
  );
}
