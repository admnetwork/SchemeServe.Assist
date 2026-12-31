import { useId, useState, type ReactNode } from "react";
import { endorsementsByHand } from "../../domain/build/rules/decision-groups";
import type { ReviewPair } from "../../domain/build/rules/review";
import { isBroken, levelledRules, PAGE_ROWS, placeOf, quotedOf, titleOf, type Entry, type Group, type ListState, type Row, type Seen } from "./rules-review-list";
import { byHandLine } from "./LastLook";
import { RULES_TEXT } from "./rules-review-text";
import { RulesReviewItem, UnitText, type ItemContext } from "./RulesReviewItem";
import type { RulesReview } from "./useRulesReview";

// The lists of the review of the rules (slice 18 Task 8b). A closed list has no rows in the page, and an open one shows its first part.

// open: the decisions of the list that are open. A closed list must show them too.
function Head({ title, count, open = 0, isOpen, listId, onToggle }: { title: string; count: number; open?: number; isOpen: boolean; listId: string; onToggle: () => void }) {
  return (
    <div className="export-row">
      <h3 className="export-card__label">{RULES_TEXT.heading(title, count, open)}</h3>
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

// labels has the name of each item (namesOf). list is in the review, so a reset of the lists keeps each item with its open details. Its isOpen
// wins over startsOpen, which can change with the search. openIn gives the open choices of an entry that no decision group asks.
export type ListProps = { entry: Entry; seen: Seen; labels: ReadonlyMap<string, string>; context: ItemContext };
type GroupProps = Omit<ListProps, "entry"> & { group: Group; list: ListState; onList: (next: ListState) => void; startsOpen: boolean; openIn: (entry: Entry) => number; onMore: (first: Row | undefined) => void };

export function RulesReviewGroup({ group: { id, entries, count }, list: { isOpen: chosen, limit }, onList, startsOpen, openIn, seen, labels, context, onMore }: GroupProps) {
  const listId = useId();
  const isOpen = chosen ?? startsOpen;
  const title = RULES_TEXT.groups[id];
  return (
    <>
      <Head title={title} count={count} open={entries.reduce((sum, entry) => sum + openIn(entry), 0)} isOpen={isOpen} listId={listId} onToggle={() => onList({ isOpen: !isOpen, limit })} />
      {isOpen && (
        <>
          <ul id={listId} className="mapping-list" aria-label={title}>
            {entries.slice(0, limit).map((entry) => (
              <EntryItem key={entry.key} entry={entry} seen={seen} labels={labels} context={context} />
            ))}
          </ul>
          <More
            left={entries.length - limit}
            onMore={() => {
              onMore(entries[limit]?.items[0]);
              onList({ isOpen, limit: limit + PAGE_ROWS });
            }}
          />
        </>
      )}
    </>
  );
}

export function EntryItem({ entry: { items, pairs }, seen, labels, context }: ListProps) {
  const [first] = items;
  // The rules of one text show its words one time.
  const isOneText = items.length > 1 && first !== undefined && first.textId !== null && items.every(({ textId }) => textId === first.textId);
  const rows = items.map((row) => <RulesReviewItem key={row.id} row={row} label={labels.get(row.id) ?? ""} isBroken={isBroken(row, seen)} isQuoted={isOneText} context={context} />);
  if (items.length === 1) return <li>{rows}</li>;
  const [source] = first?.sources ?? [];
  return (
    <li className="rule-pair" aria-label={isOneText ? RULES_TEXT.sameText(items.length) : RULES_TEXT.pairTitle(items.length)}>
      {isOneText && first !== undefined && source !== undefined && (
        <>
          <p className="rule-question">{`“${quotedOf(first, source) ?? titleOf(first)}”. ${placeOf(source, first.rule?.result.kind === "refer" ? source.authorityLevel : null)}`}</p>
          {source.lead !== null && <p className="compare__note">{RULES_TEXT.aboveList(source.lead)}</p>}
        </>
      )}
      <div className="rule-pair__sides">{rows}</div>
      {pairs.map((pair) => (
        <PairChoice key={pair.id} pair={pair} pairs={pairs} items={items} labels={labels} context={context} />
      ))}
    </li>
  );
}

// The one choice for the two rules of a pair. The buttons stay after the choice, so the person can change it.
function PairChoice({ pair: { id, kind, itemIds, chosen, isOpen }, pairs, items, labels, context: { choosePair, run } }: { pair: ReviewPair; pairs: readonly ReviewPair[]; items: readonly Row[]; labels: ReadonlyMap<string, string>; context: ItemContext }) {
  const textId = useId();
  // The entry has the order of a conflict (entriesOf).
  const sides = kind === "conflict" ? items.filter((row) => itemIds.includes(row.id)) : itemIds.flatMap((itemId) => items.find((row) => row.id === itemId) ?? []);
  const choose = (keep: string, name: string | null) => run(sides[0], RULES_TEXT.done.pair(name), () => choosePair(id, keep));
  // Two sides can have the same words, for example for two insurers. The names tell them apart.
  const names = sides.map((row) => labels.get(row.id) ?? "");
  // The pair opened again, because the person kept another rule in place of the one that this pair keeps.
  const keptFor = isOpen && chosen !== null ? pairs.find((other) => other.chosen !== null && other.chosen !== "both" && other.chosen !== chosen && other.itemIds.includes(chosen))?.chosen : undefined;
  return (
    <div role="group" aria-labelledby={textId} className="rule-pair__choice">
      <p id={textId} className="mapping-row__name">
        {RULES_TEXT.pair[kind]}
      </p>
      {chosen && keptFor && <p className="compare__note">{RULES_TEXT.alreadyOut(labels.get(chosen) ?? "", labels.get(keptFor) ?? "")}</p>}
      {sides.map((row, index) => (
        <div key={row.id}>
          <button type="button" className="small-button rule-pair__keep" aria-pressed={chosen === row.id} aria-describedby={`${textId}-${index}`} onClick={() => choose(row.id, names[index] ?? "")}>
            {RULES_TEXT.keep(names[index] ?? "")}
          </button>
          <p id={`${textId}-${index}`} className="compare__note">
            {row.sources.filter(({ decides, isCovered }) => decides || (kind === "wider" && isCovered)).map((source) => `“${quotedOf(row, source) ?? titleOf(row)}”. ${placeOf(source, null)}`).join(" ")}
          </p>
        </div>
      ))}
      {/* With both rules of such a pair, the narrower one does nothing. */}
      {kind !== "wider" && (
        <div className="export-row">
          <button type="button" className="small-button" aria-pressed={chosen === "both"} aria-label={RULES_TEXT.keepBothOf(names)} onClick={() => choose("both", null)}>
            {RULES_TEXT.keepBoth}
          </button>
        </div>
      )}
    </div>
  );
}

// The referrals that a rule with a level replaces, the endorsements that no rule adds, the rows that Assist possibly missed, and the texts that can change each rule of their section. They start open, because the person must
// read them before the rules.
export function SectionNotes({ review: { notes: all, units, items }, labels, insurers }: { review: RulesReview; labels: ReadonlyMap<string, string>; insurers: ItemContext["insurers"] }) {
  const byId = new Map(units.map(({ unit }) => [unit.id, unit]));
  const group = (title: string, note: string, notes: RulesReview["notes"]) => (
    <TextGroup title={title} note={note} count={notes.length} startsOpen>
      {(from, to) => notes.slice(from, to).map(({ unitId, sectionTitle }) => {
        const unit = byId.get(unitId);
        return (
          unit && (
            <PlainText key={unitId} section={sectionTitle}>
              <UnitText unit={unit} of={sectionTitle} />
            </PlainText>
          )
        );
      })}
    </TextGroup>
  );
  const byLevelId = useId();
  const byLevel = levelledRules(items);
  const byHandId = useId();
  const insurerName = (id: number) => insurers.find((one) => one.id === id)?.name ?? String(id);
  const byHand = endorsementsByHand({ items });
  return (
    <>
      {byLevel.length > 0 && (
        <>
          <p id={byLevelId} className="rule-question">
            {RULES_TEXT.byLevel(byLevel.reduce((sum, { texts }) => sum + texts.length, 0))}
          </p>
          <ul className="build-limits" aria-labelledby={byLevelId}>
            {byLevel.map(({ id, level, texts }) => (
              <li key={id}>{RULES_TEXT.byLevelRule(labels.get(id) ?? "", level, texts)}</li>
            ))}
          </ul>
        </>
      )}
      {byHand.length > 0 && (
        <>
          <p id={byHandId} className="rule-question">
            {RULES_TEXT.byHand(byHand.length)}
          </p>
          <ul className="build-limits" aria-labelledby={byHandId}>
            {byHand.map((one, index) => (
              <li key={`${one.identifier} ${index}`}>{byHandLine(one, insurerName)}</li>
            ))}
          </ul>
        </>
      )}
      {group(RULES_TEXT.missedRows, RULES_TEXT.missedRowsNote, all.filter(({ isMissedRow }) => isMissedRow))}
      {group(RULES_TEXT.notes, RULES_TEXT.notesNote, all.filter(({ isAboutRules }) => isAboutRules))}
    </>
  );
}

// The texts with no rule, and the lines that no rule uses. They start closed, and the person can find a rule that the model missed.
export function NoRuleLists({ review: { noRule: all, notes, units } }: { review: RulesReview }) {
  const isAbove = new Map(notes.map(({ unitId, isAboutRules, isMissedRow }) => [unitId, isAboutRules || isMissedRow]));
  // A text in a section with rules comes first, because Assist can have missed a rule there.
  const beside = all.filter(({ unit }) => isAbove.get(unit.id) === false);
  const noRule = [...beside, ...all.filter(({ unit }) => !isAbove.has(unit.id))];
  const withLines = units.filter(({ state, openLines }) => state !== "waiting" && openLines.length > 0);
  return (
    <>
      <TextGroup title={RULES_TEXT.noRule} note={[RULES_TEXT.noRuleNote, ...(beside.length > 0 ? [RULES_TEXT.noRuleFirst] : []), ...(beside.length < notes.length ? [RULES_TEXT.noRuleNotes] : [])].join(" ")} count={noRule.length}>
        {(from, to) => noRule.slice(from, to).map(({ unit }) => (
            <PlainText key={unit.id} section={unit.sectionTitle}>
              <UnitText unit={unit} of={unit.sectionTitle} />
              {isAbove.has(unit.id) && <p className="compare__note">{RULES_TEXT.besideRules}</p>}
            </PlainText>
          ))}
      </TextGroup>
      <TextGroup title={RULES_TEXT.openLines} note={RULES_TEXT.openLinesNote} count={withLines.length}>
        {(from, to) => withLines.slice(from, to).map(({ unit, openLines }) => (
            <PlainText key={unit.id} section={unit.sectionTitle}>
              {openLines.map((text, index) => (
                <blockquote key={index} className="evidence-item__quote">
                  {text}
                </blockquote>
              ))}
            </PlainText>
          ))}
      </TextGroup>
    </>
  );
}

function TextGroup({ title, note, count, startsOpen = false, children }: { title: string; note: string; count: number; startsOpen?: boolean; children: (from: number, to: number) => ReactNode }) {
  const listId = useId();
  const [isOpen, setOpen] = useState(startsOpen);
  const [limit, setLimit] = useState(PAGE_ROWS);
  if (count === 0) return null;
  return (
    <>
      <Head title={title} count={count} isOpen={isOpen} listId={listId} onToggle={() => setOpen(!isOpen)} />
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

const PlainText = ({ section, children }: { section: string; children: ReactNode }) => (
  <li className="mapping-row">
    <p className="compare__note">{RULES_TEXT.from(RULES_TEXT.place(section, null))}</p>
    {children}
  </li>
);
