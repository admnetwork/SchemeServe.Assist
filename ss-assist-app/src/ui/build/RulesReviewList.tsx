import { useId, useState, type ReactNode } from "react";
import type { ReviewPair } from "../../domain/build/rules/review";
import { isBroken, nameOf, PAGE_ROWS, type Entry, type Group, type Row, type Seen } from "./rules-review-list";
import { RULES_TEXT } from "./rules-review-text";
import { RulesReviewItem, type ItemContext } from "./RulesReviewItem";
import type { RulesReview } from "./useRulesReview";

// The lists of the review of the rules (slice 18 Task 8b). A closed list has no rows in the page, and an open one shows its first part.

// isOpen of the person wins over startsOpen, which can change with the search.
function useOpen(startsOpen: boolean) {
  const [open, setOpen] = useState<boolean>();
  const isOpen = open ?? startsOpen;
  return { isOpen, toggle: () => setOpen(!isOpen) };
}

function Head({ title, count, isOpen, listId, onToggle }: { title: string; count: number; isOpen: boolean; listId: string; onToggle: () => void }) {
  return (
    <div className="export-row">
      <h3 className="export-card__label">{`${title} (${count})`}</h3>
      <button type="button" className="small-button" aria-expanded={isOpen} aria-controls={isOpen ? listId : undefined} aria-label={RULES_TEXT.openGroup(title, isOpen)} onClick={onToggle}>
        {isOpen ? "Close" : "Open"}
      </button>
    </div>
  );
}

const More = ({ left, onMore }: { left: number; onMore: () => void }) =>
  left <= 0 ? null : (
    <div className="export-row">
      <button type="button" className="small-button" onClick={onMore}>
        {RULES_TEXT.more(Math.min(left, PAGE_ROWS))}
      </button>
    </div>
  );

type GroupProps = { group: Group; startsOpen: boolean; seen: Seen; context: ItemContext; onMore: (first: Row | undefined) => void };

export function RulesReviewGroup({ group: { id, entries, count }, startsOpen, seen, context, onMore }: GroupProps) {
  const listId = useId();
  const { isOpen, toggle } = useOpen(startsOpen);
  const [limit, setLimit] = useState(PAGE_ROWS);
  const title = RULES_TEXT.groups[id];
  return (
    <>
      <Head title={title} count={count} isOpen={isOpen} listId={listId} onToggle={toggle} />
      {isOpen && (
        <>
          <ul id={listId} className="mapping-list" aria-label={title}>
            {entries.slice(0, limit).map((entry) => (
              <EntryItem key={entry.key} entry={entry} seen={seen} context={context} />
            ))}
          </ul>
          <More
            left={entries.length - limit}
            onMore={() => {
              onMore(entries[limit]?.items[0]);
              setLimit(limit + PAGE_ROWS);
            }}
          />
        </>
      )}
    </>
  );
}

function EntryItem({ entry: { items, pairs }, seen, context }: { entry: Entry; seen: Seen; context: ItemContext }) {
  const rows = items.map((row) => <RulesReviewItem key={row.id} row={row} isBroken={isBroken(row, seen)} context={context} />);
  if (items.length === 1) return <li>{rows}</li>;
  return (
    <li className="rule-pair" aria-label={RULES_TEXT.pairTitle(items.length)}>
      <div className="rule-pair__sides">{rows}</div>
      {pairs.map((pair) => (
        <PairChoice key={pair.id} pair={pair} items={items} context={context} />
      ))}
    </li>
  );
}

// The one choice for the two rules of a pair. The buttons stay after the choice, so the person can change it.
function PairChoice({ pair: { id, kind, itemIds, chosen, isOpen }, items, context: { review, run } }: { pair: ReviewPair; items: readonly Row[]; context: ItemContext }) {
  const textId = useId();
  const sides = itemIds.flatMap((itemId) => items.find((row) => row.id === itemId) ?? []);
  const choose = (keep: string, name: string | null) => run(sides[0], RULES_TEXT.done.pair(name), () => review.choosePair(id, keep));
  // Two sides can have the same words, for example for two insurers. The reference or the section then tells them apart.
  const names = sides.map((row) => {
    const [source] = row.sources;
    return sides.filter((other) => nameOf(other) === nameOf(row)).length === 1 || source === undefined ? nameOf(row) : `${nameOf(row)} (${source.reference ?? source.unit.sectionTitle})`;
  });
  return (
    <div role="group" aria-labelledby={textId} className={`rule-pair__choice${isOpen ? " rule-pair__choice--open" : ""}`}>
      <p id={textId} className="mapping-row__name">
        {RULES_TEXT.pair[kind]}
      </p>
      <div className="export-row">
        {sides.map((row, index) => (
          <button key={row.id} type="button" className="small-button rule-pair__keep" aria-pressed={chosen === row.id} onClick={() => choose(row.id, names[index] ?? "")}>
            {RULES_TEXT.keep(names[index] ?? "")}
          </button>
        ))}
        <button type="button" className="small-button" aria-pressed={chosen === "both"} onClick={() => choose("both", null)}>
          {RULES_TEXT.keepBoth}
        </button>
      </div>
    </div>
  );
}

// The texts with no rule, and the lines that no rule uses. They start closed, and the person can find a rule that the model missed.
export function NoRuleLists({ review: { noRule, units } }: { review: RulesReview }) {
  const withLines = units.filter(({ state, openLines }) => state !== "waiting" && openLines.length > 0);
  return (
    <>
      <TextGroup title={RULES_TEXT.noRule} note={RULES_TEXT.noRuleNote} count={noRule.length}>
        {(from, to) => noRule.slice(from, to).map(({ unit }) => <PlainText key={unit.id} section={unit.sectionTitle} texts={[unit.text]} />)}
      </TextGroup>
      <TextGroup title={RULES_TEXT.openLines} note={RULES_TEXT.openLinesNote} count={withLines.length}>
        {(from, to) => withLines.slice(from, to).map(({ unit, openLines }) => <PlainText key={unit.id} section={unit.sectionTitle} texts={openLines} />)}
      </TextGroup>
    </>
  );
}

function TextGroup({ title, note, count, children }: { title: string; note: string; count: number; children: (from: number, to: number) => ReactNode }) {
  const listId = useId();
  const { isOpen, toggle } = useOpen(false);
  const [limit, setLimit] = useState(PAGE_ROWS);
  if (count === 0) return null;
  return (
    <>
      <Head title={title} count={count} isOpen={isOpen} listId={listId} onToggle={toggle} />
      {isOpen && (
        <>
          <p className="compare__note">{note}</p>
          <ul id={listId} className="mapping-list" aria-label={title}>
            {children(0, limit)}
          </ul>
          <More left={count - limit} onMore={() => setLimit(limit + PAGE_ROWS)} />
        </>
      )}
    </>
  );
}

const PlainText = ({ section, texts }: { section: string; texts: readonly string[] }) => (
  <li className="mapping-row">
    <p className="compare__note">{RULES_TEXT.from(section, null)}</p>
    {texts.map((text, index) => (
      <blockquote key={index} className="evidence-item__quote">
        {text}
      </blockquote>
    ))}
  </li>
);
