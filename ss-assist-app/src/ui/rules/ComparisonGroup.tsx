import { useId, useState, type ReactNode } from "react";
import { useDebug } from "../debug";
import { Chevron } from "../icons";
import { plural } from "../text";
import type { ComparisonLine, ComparisonList, ComparisonPair, DifferenceSide, RuleRef, RulesComparison, StatusLines } from "../../jobs/rules/request-text";
import { WordsText } from "./WordsText";

// The group of a comparison or an insurer change on the Rules tab, above the rule list. Code makes each part
// (request-text.ts). The group only reads. Close removes it. The view controls stay editable while it shows.
// The layout follows the rules view: the counts first, then the pairs that differ in a value as change cards with
// Before and After side by side (A05), then the rules on one side only in closed status groups (R01, R04), then the
// rules that are the same behind one closed control.

// The pairs that show before "N more pairs". The rest show on a click.
export const PAIRS_SHOWN = 10;

function RuleLink({ rule, onOpenRule }: { rule: RuleRef; onOpenRule: (ruleId: number) => void }) {
  if (!rule.canOpen) return <code className="rule-row__value">{rule.ruleId}</code>;
  return (
    <button type="button" className="warning-rules__rule" aria-label={`Open rule ${rule.ruleId}`} onClick={() => onOpenRule(rule.ruleId)}>
      {rule.ruleId}
    </button>
  );
}

function RawForms({ forms }: { forms: readonly string[] }) {
  return (
    <>
      {forms.map((raw, index) => (
        <code key={index} className="rule-raw" aria-label="Raw form">
          {raw}
        </code>
      ))}
    </>
  );
}

// A section with an open and close button in its head, as the status groups of the rules view (R01).
function Frame({ name, counts, startOpen, children }: { name: string; counts: string; startOpen: boolean; children: ReactNode }) {
  const [open, setOpen] = useState(startOpen);
  const bodyId = useId();
  return (
    <section className="status-group" aria-label={`${name}, ${counts}`}>
      <div className="status-group__head">
        <button
          type="button"
          className="status-group__toggle"
          aria-expanded={open}
          aria-controls={bodyId}
          aria-label={`${open ? "Close" : "Open"} group ${name}`}
          onClick={() => setOpen((value) => !value)}
        >
          <Chevron open={open} size={14} />
        </button>
        <h3 className="status-group__name comparison-group__heading">{name}</h3>
        <span className="status-group__counts">{counts}</span>
      </div>
      <div id={bodyId} className="status-group__body" hidden={!open}>
        {open && children}
      </div>
    </section>
  );
}

// A closed list with its count, as the scope groups of the rules view (R01). The lines render only when open.
// The button is in a heading of the given level, so that a screen reader lists each group.
function Collapsible({ name, count, level, children }: { name: string; count: number; level: 3 | 4; children: () => ReactNode }) {
  const [open, setOpen] = useState(false);
  const bodyId = useId();
  const Heading = level === 3 ? "h3" : "h4";
  const label = `${name}, ${plural(count, "rule", "rules")}`;
  return (
    <div className="scope-group">
      <Heading className="comparison-group__heading" aria-label={label}>
        <button
          type="button"
          className="scope-group__head"
          aria-expanded={open}
          aria-controls={bodyId}
          aria-label={label}
          onClick={() => setOpen((value) => !value)}
        >
          <Chevron open={open} size={14} />
          <span>{name}</span>
          <span className="scope-group__count">{plural(count, "rule", "rules")}</span>
        </button>
      </Heading>
      <div id={bodyId} className="scope-group__body" hidden={!open}>
        {open && children()}
      </div>
    </div>
  );
}

// One rule: what it does in words, then the id as a link, the record type, and the reason when it has one.
function Line({ line, debug, onOpenRule }: { line: ComparisonLine; debug: boolean; onOpenRule: (ruleId: number) => void }) {
  return (
    <li className="comparison-line" aria-label={`Rule ${line.ruleId}`}>
      <p className="comparison-line__words">
        <WordsText words={line.words} />
      </p>
      <span className="comparison-line__meta">
        <span className="rule-row__label">id</span>
        <RuleLink rule={line} onOpenRule={onOpenRule} />
        <span className="rule-chip">{line.recordType === null ? "No record type" : <code>{line.recordType}</code>}</span>
        {line.reason !== null && <span className="comparison-line__reason">{line.reason}</span>}
      </span>
      {debug && <RawForms forms={line.raw} />}
    </li>
  );
}

function Lines({ lines, debug, onOpenRule }: { lines: readonly ComparisonLine[]; debug: boolean; onOpenRule: (ruleId: number) => void }) {
  return (
    <ul className="comparison-group__lines">
      {lines.map((line) => (
        <Line key={line.ruleId} line={line} debug={debug} onOpenRule={onOpenRule} />
      ))}
    </ul>
  );
}

function StatusGroup({ group, debug, onOpenRule }: { group: StatusLines; debug: boolean; onOpenRule: (ruleId: number) => void }) {
  return (
    <Collapsible name={group.status} count={group.lines.length} level={4}>
      {() => <Lines lines={group.lines} debug={debug} onOpenRule={onOpenRule} />}
    </Collapsible>
  );
}

function OnlyList({ list, debug, onOpenRule }: { list: ComparisonList; debug: boolean; onOpenRule: (ruleId: number) => void }) {
  return (
    <Frame name={list.heading} counts={plural(list.count, "rule", "rules")} startOpen>
      {list.note !== null && <p className="rules-tab__note">{list.note}</p>}
      {list.count === 0 ? (
        <p className="rules-tab__note">No rule.</p>
      ) : (
        list.statuses.map((group) => <StatusGroup key={group.status} group={group} debug={debug} onOpenRule={onOpenRule} />)
      )}
    </Frame>
  );
}

function Side({ name, rule, side, debug, onOpenRule }: { name: string; rule: RuleRef; side: DifferenceSide; debug: boolean; onOpenRule: (ruleId: number) => void }) {
  return (
    <div role="group" aria-label={name} className="change-grid__side">
      <span className="change-grid__title">
        {name}, rule <RuleLink rule={rule} onOpenRule={onOpenRule} />
      </span>
      <div className={side.literal ? "change-grid__box" : "change-grid__box comparison-pair__box"}>
        {side.lines.map((words, index) => (
          <div key={index}>
            <WordsText words={words} />
          </div>
        ))}
        {debug && <RawForms forms={[side.raw]} />}
      </div>
    </div>
  );
}

// A pair as a change card (A05): the rule in words with no value that differs, its status and record type, then each value that differs side by
// side under the two names.
function Pair({ pair, names, debug, onOpenRule }: { pair: ComparisonPair; names: [string, string]; debug: boolean; onOpenRule: (ruleId: number) => void }) {
  return (
    <li className="change-card" aria-label={`Rule ${pair.left.ruleId} and rule ${pair.right.ruleId}`}>
      <div className="change-card__head">
        <span className="change-card__subject comparison-pair__words">
          <WordsText words={pair.words} />
        </span>
      </div>
      <span className="comparison-line__meta">
        <span className="rule-chip">{pair.status === null ? "No status" : <code>{pair.status}</code>}</span>
        <span className="rule-chip">{pair.recordType === null ? "No record type" : <code>{pair.recordType}</code>}</span>
      </span>
      {pair.differences.map((difference, index) => (
        <div key={index} className="comparison-pair__difference">
          <span className="change-card__action">{difference.label}</span>
          <div className="change-grid">
            <Side name={names[0]} rule={pair.left} side={difference.left} debug={debug} onOpenRule={onOpenRule} />
            <Side name={names[1]} rule={pair.right} side={difference.right} debug={debug} onOpenRule={onOpenRule} />
          </div>
        </div>
      ))}
    </li>
  );
}

function Pairs({ pairs, names, debug, onOpenRule }: { pairs: readonly ComparisonPair[]; names: [string, string]; debug: boolean; onOpenRule: (ruleId: number) => void }) {
  const [all, setAll] = useState(false);
  const shown = all ? pairs : pairs.slice(0, PAIRS_SHOWN);
  const rest = pairs.length - shown.length;
  return (
    <Frame name="Differ in a value" counts={plural(pairs.length, "pair", "pairs")} startOpen>
      {pairs.length === 0 ? (
        <p className="rules-tab__note">No pair.</p>
      ) : (
        <ul className="comparison-group__pairs">
          {shown.map((pair) => (
            <Pair key={`${pair.left.ruleId}-${pair.right.ruleId}`} pair={pair} names={names} debug={debug} onOpenRule={onOpenRule} />
          ))}
        </ul>
      )}
      {rest > 0 && (
        <button type="button" className="small-button" onClick={() => setAll(true)}>
          {rest === 1 ? "1 more pair" : `${rest} more pairs`}
        </button>
      )}
    </Frame>
  );
}

export function ComparisonGroup({
  comparison,
  onOpenRule,
  onClose,
}: {
  comparison: RulesComparison;
  onOpenRule: (ruleId: number) => void;
  onClose: () => void;
}) {
  const titleId = useId();
  const { debug } = useDebug();
  const same = comparison.same;
  return (
    <section className="comparison-group" aria-labelledby={titleId}>
      <header className="comparison-group__head">
        <h2 id={titleId} className="comparison-group__title">
          {comparison.title}
        </h2>
        <button type="button" className="small-button" onClick={onClose}>
          Close
        </button>
      </header>
      {comparison.summary.length > 0 && (
        <ul className="comparison-group__summary" aria-label="Counts">
          {comparison.summary.map((line) => (
            <li key={line}>{line}</li>
          ))}
        </ul>
      )}
      {comparison.notes.map((note, index) => (
        <p key={index} className="rules-tab__note">
          {note}
        </p>
      ))}
      {comparison.sideNames !== null && <Pairs pairs={comparison.pairs} names={comparison.sideNames} debug={debug} onOpenRule={onOpenRule} />}
      {comparison.lists.map((list) => (
        <OnlyList key={list.heading} list={list} debug={debug} onOpenRule={onOpenRule} />
      ))}
      {same !== null && (
        <Collapsible name={same.heading} count={same.lines.length} level={3}>
          {() => <Lines lines={same.lines} debug={debug} onOpenRule={onOpenRule} />}
        </Collapsible>
      )}
    </section>
  );
}
