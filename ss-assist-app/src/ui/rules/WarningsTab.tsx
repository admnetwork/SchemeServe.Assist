import { useEffect, useRef, useState } from "react";
import { checkSummary, STATE_LABEL, type PlainState } from "../../domain/checks/check-words";
import type { RuleCheckResult } from "../../domain/checks/rules/types";
import { warningCount } from "../../domain/checks/rules/run-rule-checks";
import { warningCards, type WarningCard } from "../../jobs/rules/warning-cards";
import { useDebug } from "../debug";
import { plural } from "../text";
import { warningsLabel } from "./rule-marks";

// The Warnings tab of the rules view, artboard R03: one card for each rule check (row RU1 of slice 19). A card has the state,
// the count, one sentence, and the ids of the rules. A press on an id opens the rule, which has the full text of its
// warnings. A warning never blocks anything: every rule check is a warn check, and the view has no Confirm.

const STATE_PILL: Readonly<Record<PlainState, string>> = {
  passed: "mapping-pill--matched",
  problem: "mapping-pill--unresolved",
  note: "mapping-pill--choice",
  "not run": "mapping-pill--quiet",
};

// A card shows this many rule ids. A button shows the rest.
const SHOWN_RULES = 12;

function RuleIds({ card, onOpenRule, startAll }: { card: WarningCard; onOpenRule: (ruleId: number) => void; startAll: boolean }) {
  const [all, setAll] = useState(startAll);
  const shown = all ? card.ruleIds : card.ruleIds.slice(0, SHOWN_RULES);
  const rest = card.ruleIds.length - shown.length;
  return (
    <div className="warning-rules">
      <span className="rule-row__label">Rules named</span>
      {shown.map((ruleId) => (
        <button key={ruleId} type="button" className="warning-rules__rule" aria-label={`Open rule ${ruleId}`} onClick={() => onOpenRule(ruleId)}>
          {ruleId}
        </button>
      ))}
      {rest > 0 && (
        <button type="button" className="export-link" onClick={() => setAll(true)}>
          {`Show ${plural(rest, "more rule", "more rules")}`}
        </button>
      )}
    </div>
  );
}

// A long source also says what the check leaves out. The card then shows the first sentence, and the rest is behind a control.
const LONG_SOURCE = 160;

function CardSource({ source }: { source: string }) {
  const { debug } = useDebug();
  const end = source.indexOf(". ");
  if (end === -1 || source.length <= LONG_SOURCE || debug) return <p className="warning-card__source">{source}</p>;
  return (
    <details className="warning-card__source">
      <summary>{source.slice(0, end + 1)}</summary>
      <p>{source.slice(end + 2)}</p>
    </details>
  );
}

function Card({ card, focused, onOpenRule }: { card: WarningCard; focused: boolean; onOpenRule: (ruleId: number) => void }) {
  const { debug } = useDebug();
  return (
    <li className="warning-card" data-check-id={card.id} tabIndex={focused ? -1 : undefined}>
      <div className="warning-card__head">
        <span className="warning-card__title">
          {`Check ${card.number}: `}
          <span>{card.title}</span>
        </span>
        <span className={`mapping-pill ${STATE_PILL[card.state]}`}>{STATE_LABEL[card.state]}</span>
        {card.state === "note" && <span className="warning-card__count">{warningsLabel(card.count)}</span>}
      </div>
      {debug && <code className="warning-card__source mono">{card.id}</code>}
      <CardSource source={card.source} />
      {card.sentence !== null && <p className="warning-card__text">{card.sentence}</p>}
      {card.lines.map((line, index) => (
        <p key={index} className="warning-card__text">
          {line}
        </p>
      ))}
      {card.reason !== null && <p className="warning-card__text">{card.reason}</p>}
      {card.ruleIds.length > 0 && <RuleIds card={card} onOpenRule={onOpenRule} startAll={focused} />}
    </li>
  );
}

// The rules that the checks read: the switched-on rules. They do not read the switched-off rules or the rules that
// Assist did not read. Slice 2a Task 17: the tab says so, so its count agrees with the Rules tab or says why it differs.
export type RuleCounts = { on: number; off: number; notRead: number };

function checkedRulesText({ on, off, notRead }: RuleCounts): string {
  let text = `The checks read the ${plural(on, "switched-on rule", "switched-on rules")}`;
  if (on === 0 && off === 0) text = "No check read a rule, because no rule was read.";
  else text += off === 0 ? "." : `, not the ${plural(off, "switched-off rule", "switched-off rules")}, because a switched-off rule does not run.`;
  if (notRead > 0) text += ` Assist did not read ${plural(notRead, "rule", "rules")}, so no check reads ${notRead === 1 ? "it" : "them"}.`;
  return text;
}

// The line above the check list, for example "3 warnings. 2 checks: 1 passed, 1 note. The checks read the 9
// switched-on rules. A warning never blocks anything."
export function warningsLine(results: readonly RuleCheckResult[], rules?: RuleCounts): string {
  const read = rules ? ` ${checkedRulesText(rules)}` : "";
  return `${warningsLabel(warningCount(results))}. ${checkSummary(results)}${read} A warning never blocks anything.`;
}

// focusCheck names a check that a request in words asked about. The tab expands that check, scrolls to it, and moves
// the focus to it once for each seq.
export type FocusCheck = { id: string; seq: number };

export function WarningsTab({
  results,
  rules,
  onOpenRule,
  focusCheck,
}: {
  results: readonly RuleCheckResult[];
  rules?: RuleCounts;
  onOpenRule: (ruleId: number) => void;
  focusCheck?: FocusCheck;
}) {
  const container = useRef<HTMLDivElement>(null);
  const seq = focusCheck?.seq;
  const checkId = focusCheck?.id;
  useEffect(() => {
    if (checkId === undefined) return;
    const row = Array.from(container.current?.querySelectorAll<HTMLElement>("[data-check-id]") ?? []).find((item) => item.dataset.checkId === checkId);
    if (!row) return;
    // jsdom has no scrollIntoView.
    row.scrollIntoView?.({ block: "start" });
    row.focus();
  }, [checkId, seq]);
  const cards = warningCards(results);
  const toRead = cards.filter((card) => card.state !== "passed");
  const passed = cards.filter((card) => card.state === "passed");
  const inPassed = passed.some((card) => card.id === checkId);
  const list = (items: readonly WarningCard[], label: string) => (
    <ul className="check-list" aria-label={label}>
      {items.map((card) => (
        <Card key={card.id === checkId ? `${card.id}-${seq}` : card.id} card={card} focused={card.id === checkId} onOpenRule={onOpenRule} />
      ))}
    </ul>
  );

  return (
    <div ref={container} className="warnings-tab">
      <p className="warnings-tab__summary">{warningsLine(results, rules)}</p>
      {toRead.length > 0 && list(toRead, "Checks to read")}
      {passed.length > 0 && (
        <details key={inPassed ? `open-${seq}` : "all"} className="check-list__all" open={inPassed || undefined}>
          <summary className="check-list__toggle">
            Show the {passed.length} {passed.length === 1 ? "check" : "checks"} that passed
          </summary>
          {list(passed, "Checks that passed")}
        </details>
      )}
    </div>
  );
}
