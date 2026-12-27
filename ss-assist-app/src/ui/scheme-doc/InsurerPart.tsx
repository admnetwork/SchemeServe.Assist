import { useId, useState, type ReactNode } from "react";
import { itemWords, upperFirst } from "../../domain/scheme-doc/document";
import type { InsurerName, LeftItem, LeftReason } from "../../domain/scheme-doc/insurer";
import { countedPlaces, decisionOf, LEAVE, type Match, type WordPlaces } from "../../domain/scheme-doc/other-insurer-check";
import { plural } from "../text";
import type { InsurerFile, InsurerState, Reader, Wait } from "./useInsurerVersion";

// The choices for the version of one insurer, and what the person must look at before the download (slice 13 Task 34). The names of the
// other insurers show here on purpose: this is the page of the person, and no text of it goes into the file.

export const INSURER_TEXT = {
  who: "Who reads the document?",
  readers: { internal: "People of the account", insurer: "One insurer" } satisfies Record<Reader, string>,
  insurer: "Insurer",
  pick: "Pick an insurer",
  notOnScheme: "not on the scheme",
  maybeOnScheme: "Assist does not know if it is on the scheme",
  before: "Pick the insurer. Then the document shows.",
  none: "Assist knows the name of no insurer of this scheme. So it cannot make a document for an insurer.",
  lead: "The document has the items of this insurer and the items for each insurer. All other items stay out. Read the whole file before you send it.",
  drops: "A new insurer or reader drops the summary. The same applies to a change of the notes or the rating values, and to a text that you leave out or take back.",
  hasValues: "Include rating values?",
  values: { yes: "Yes, include rating values", no: "No, leave rating values out" },
  valuesNote: "Rating values are the rates, fees, loads, discounts, and commissions of this insurer, and those of the whole scheme.",
  notes: "Notes for this insurer",
  notesNote: "No note goes in before you pick it.",
  noNotes: "The scheme has no note that Assist read.",
  author: "The document leaves out the name of the author of each note. A name inside the text of a note stays.",
  cannotPick: "The document does not have this item, so its note stays out.",
  left: "What stays out",
  leftNote: "Only you see this list. The document gives the number of the rules that it leaves out, and no reason.",
  nothingLeft: "Nothing stays out.",
  matches: "Data of other insurers, and ids",
  matchesNote: "These texts have a name, a code, or an id that this insurer must not see. Decide on each item. A question about an insurer shows with its rules and its triggers, because they can be for one insurer only. A new or changed text asks again. When you leave an item out, the items that need it also stay out.",
  noMatches: "Assist found no name, code, or id of another insurer in the text of the document.",
  limits: "Assist looks only for the insurers that the items of this scheme name. It does not know an insurer from the past. It does not find a hint, a short form of a name, or a wrong spelling. Look for them in the document.",
  leave: (item: string) => `Leave out ${item}`,
  keep: (item: string) => `Keep ${item}`,
  leaveAll: (count: number) => `Leave out all ${count}`,
  keepAll: (count: number) => `Keep all ${count}`,
  allFirst: "To make one decision for all of them, show all the texts first.",
  amounts: "Amounts in the texts",
  amountsNote: "You chose no rating values, and these texts have an amount. Read each one.",
  leaveAmount: (item: string) => `Leave out ${item}`,
  words: "Words to look at",
  wordsNote: "These words belong to other insurers or to items that stay out. They are also normal words, very short words, or words of this insurer. So Assist does not ask for a decision on each place. The words insurer, underwriter, carrier, and panel come from the reasons, help texts, wordings, notes, and the summary. Read the places. The places that look like a name come first. When a place shows another insurer, go back to the item in SchemeServe, or do not send the document.",
  wordPlaces: (word: string, count: number) => `“${word}”: ${plural(count, "place", "places")}`,
  times: (count: number) => `(${count} times)`,
  notThere: (words: readonly string[]) => `Not in the document: ${words.map((word) => `“${word}”`).join(", ")}.`,
  looked: "I looked for these words in the document",
  waitsValues: "Answer “Include rating values?” before the download.",
  waitsMatches: (count: number) => `Decide on ${plural(count, "item", "items")} before the download.`,
  waitsSummary: (count: number) => `Decide on ${plural(count, "item", "items")} above first. The model gets only the items that stay.`,
  waitsLooked: "Look at the words in the list, and say that you did.",
  ask: (count: number) => `This change drops the summary and your ${plural(count, "edit", "edits")}. To keep them, download the document first.`,
  askRun: "The summary runs now. This change stops it and drops the answers that came.",
  askChange: "Make the change and drop the summary",
  all: (count: number) => `Show all ${count}`,
} as const;

const REASON_TEXT: Readonly<Record<Exclude<LeftReason, "other">, string>> = {
  unknown: "Assist does not know which insurer it belongs to, or what it does.",
  withheld: "Assist held back a part of it.",
  price: "It has a figure of the price, and you did not include the rating values.",
  names: "It names an item that the document does not have.",
  "names-unknown": "It names a lookup, a file, or an email template. Assist does not know which insurer that belongs to.",
  "case-field": "It uses a field of the case record.",
  "no-words": "It uses something that this document cannot explain.",
  "names-insurer": "It tests the insurer of a risk group, or the name of another insurer.",
  "no-text": "It names a question with no text, so its words show a system id.",
  default: "A default insurer shows that the scheme can have more than one insurer.",
  off: "The rule is off in SchemeServe.",
  person: "You left it out.",
};

const waitText = (wait: Wait, open: number): string => ({ values: INSURER_TEXT.waitsValues, matches: INSURER_TEXT.waitsMatches(open), looked: INSURER_TEXT.waitsLooked })[wait];

const LINES_AT_ONCE = 20;
function Lines<T>({ items, children }: { items: readonly T[]; children: (item: T, index: number) => ReactNode }) {
  const [isAll, setIsAll] = useState(false);
  const shown = isAll ? items : items.slice(0, LINES_AT_ONCE);
  return (
    <>
      <ul className="spec__sentences">{shown.map((item, index) => <li key={index}>{children(item, index)}</li>)}</ul>
      {shown.length < items.length && (
        <button type="button" className="spec__link" onClick={() => setIsAll(true)}>
          {INSURER_TEXT.all(items.length)}
        </button>
      )}
    </>
  );
}

function Choice({ name, label, checked, onPick }: { name: string; label: string; checked: boolean; onPick: () => void }) {
  return (
    <label className="spec__choice">
      <input type="radio" name={name} checked={checked} onChange={onPick} /> {label}
    </label>
  );
}

const insurerText = ({ name, onScheme }: InsurerName): string => (onScheme === true ? name : `${name} (${onScheme === null ? INSURER_TEXT.maybeOnScheme : INSURER_TEXT.notOnScheme})`);

// guard asks the person first when the change drops a summary with edits. alters is false for a change that keeps the facts.
type Guard = (alters: boolean, change: () => void) => void;

export function InsurerChoices({ state: { choices, change, insurers, isInsurer, own }, guard }: { state: InsurerState; guard: Guard }) {
  const id = useId();
  const { reader, insurerId, ratingValues, notes } = choices;
  const list = own?.version.notes ?? [];
  return (
    <section className="export-card" aria-label={INSURER_TEXT.who}>
      <fieldset className="spec__choices">
        <legend>{INSURER_TEXT.who}</legend>
        {(["internal", "insurer"] as const).map((one) => (
          <Choice key={one} name={`${id}-reader`} label={INSURER_TEXT.readers[one]} checked={reader === one} onPick={() => guard(true, () => change({ reader: one }))} />
        ))}
      </fieldset>
      {isInsurer && insurers.length === 0 && <p role="status">{INSURER_TEXT.none}</p>}
      {isInsurer && insurers.length > 0 && (
        <p>
          <label htmlFor={`${id}-insurer`}>{INSURER_TEXT.insurer}</label>{" "}
          <select
            id={`${id}-insurer`}
            value={insurerId ?? ""}
            onChange={({ target }) => {
              const next = Number(target.value);
              // Each note, each answer, and each decision is for one insurer.
              if (next > 0) guard(true, () => change({ insurerId: next, ratingValues: undefined, notes: new Set(), decisions: new Map(), looked: undefined }));
            }}
          >
            <option value="" disabled>
              {INSURER_TEXT.pick}
            </option>
            {insurers.map((one) => (
              <option key={one.insurerId} value={one.insurerId}>
                {insurerText(one)}
              </option>
            ))}
          </select>
        </p>
      )}
      {isInsurer && insurers.length > 0 && own === undefined && <p>{INSURER_TEXT.before}</p>}
      {own !== undefined && (
        <>
          <p>{INSURER_TEXT.lead}</p>
          <p className="compare__note">{INSURER_TEXT.drops}</p>
          <fieldset className="spec__choices" aria-describedby={`${id}-values`}>
            <legend>{INSURER_TEXT.hasValues}</legend>
            {([["yes", true], ["no", false]] as const).map(([key, value]) => (
              <Choice key={key} name={`${id}-values`} label={INSURER_TEXT.values[key]} checked={ratingValues === value} onPick={() => guard(value !== (ratingValues === true), () => change({ ratingValues: value }))} />
            ))}
            <p id={`${id}-values`} className="compare__note">{INSURER_TEXT.valuesNote}</p>
          </fieldset>
          <fieldset className="spec__choices">
            <legend>{INSURER_TEXT.notes}</legend>
            <p className="compare__note">{list.length === 0 ? INSURER_TEXT.noNotes : INSURER_TEXT.notesNote}</p>
            {list.length > 0 && <p className="compare__note">{INSURER_TEXT.author}</p>}
            {list.map(({ key, source, text, canPick }) => (
              <label key={key} className="spec__choice">
                <input
                  type="checkbox"
                  disabled={!canPick}
                  checked={canPick && notes.has(key)}
                  onChange={() => {
                    const next = new Set(notes);
                    if (!next.delete(key)) next.add(key);
                    guard(true, () => change({ notes: next }));
                  }}
                />{" "}
                <strong>{upperFirst(itemWords(source))}:</strong> <span className="spec__text">{text}</span> {!canPick && <em>{INSURER_TEXT.cannotPick}</em>}
              </label>
            ))}
          </fieldset>
        </>
      )}
    </section>
  );
}

function leftWords({ kind, source, text, why, insurer }: LeftItem, insurers: readonly InsurerName[]): string {
  const name = insurers.find(({ insurerId }) => insurerId === insurer)?.name ?? `insurer ${insurer}`;
  return `${kind === "note" ? "Note on " : ""}${kind === "note" ? itemWords(source) : upperFirst(itemWords(source))}${text ? `: ${text}` : ""}. ${why === "other" ? `It belongs to ${name}.` : REASON_TEXT[why]}`;
}

// The words of a field that goes alone.
const FIELD_TEXT: Readonly<Record<string, string>> = { help: "help text", info: "information text", linkText: "link text", title: "title", name: "name", quoteTypes: "quote types", kind: "kind" };
const fieldWords = (field: string): string => FIELD_TEXT[field.slice(field.lastIndexOf(".") + 1)] ?? "text";
// What a decision is about, such as "rule 5101" or "the help text of question ShopName". The ids are those of SchemeServe, as in the list above.
function itemOf({ source, field, place }: Match): string {
  if (source === undefined) return "the sentence";
  const item = place === source.kind ? itemWords(source) : `the ${place === "rating-values" ? "rating values" : place} of ${itemWords(source)}`;
  return field === undefined ? item : `the ${fieldWords(field)} of ${item}`;
}

function MatchText({ match }: { match: Match }) {
  return (
    <>
      <strong>{match.source === undefined ? match.place : upperFirst(itemOf(match))}</strong>
      {match.texts.map((text, index) => (
        <p key={index}>
          <q className="spec__text">{text}</q>
        </p>
      ))}
    </>
  );
}

type Decide = (matches: readonly Match[], decision?: "leave" | "keep") => void;

// The matches of the same names. One decision for all of them is there only when each text is in view.
function MatchGroup({ names, matches, decisions, onDecide }: { names: string; matches: readonly Match[]; decisions: InsurerState["choices"]["decisions"]; onDecide: Decide }) {
  const id = useId();
  const [isAll, setIsAll] = useState(matches.length <= LINES_AT_ONCE);
  const isWhole = isAll || matches.length <= LINES_AT_ONCE;
  const shown = isWhole ? matches : matches.slice(0, LINES_AT_ONCE);
  return (
    <div role="group" aria-label={names}>
      <h3>
        {upperFirst(names)} ({matches.length})
      </h3>
      <ul className="spec__sentences">
        {shown.map((match) => (
          <li key={match.key}>
            <MatchText match={match} />
            <div role="group" aria-label={itemOf(match)}>
              {(["leave", "keep"] as const).map((one) => (
                <Choice key={one} name={`${id}-${match.key}`} label={INSURER_TEXT[one](itemOf(match))} checked={decisionOf(match, decisions) === one} onPick={() => onDecide([match], one)} />
              ))}
            </div>
          </li>
        ))}
      </ul>
      {!isWhole && (
        <p>
          <button type="button" className="spec__link" onClick={() => setIsAll(true)}>
            {INSURER_TEXT.all(matches.length)}
          </button>{" "}
          {INSURER_TEXT.allFirst}
        </p>
      )}
      {isWhole && matches.length > 1 && (
        <div className="export-row">
          <button type="button" className="small-button" onClick={() => onDecide(matches, "leave")}>
            {INSURER_TEXT.leaveAll(matches.length)}
          </button>
          <button type="button" className="small-button" onClick={() => onDecide(matches, "keep")}>
            {INSURER_TEXT.keepAll(matches.length)}
          </button>
        </div>
      )}
    </div>
  );
}

const byNames = (matches: readonly Match[]): [string, Match[]][] => {
  const groups = new Map<string, Match[]>();
  for (const match of matches) {
    const names = [...match.names].sort().join(", ");
    groups.set(names, [...(groups.get(names) ?? []), match]);
  }
  return [...groups];
};

function partWords({ kind, source, text, why }: LeftItem): string {
  const item = upperFirst(itemWords(source));
  if (why === "person") return `${item}: the ${fieldWords(text)}. ${REASON_TEXT.person}`;
  return `${item}, ${kind === "rating-values" ? "" : "a factor: "}${text}. ${why === "other" ? "" : REASON_TEXT[why]}`;
}

const PLACES_AT_ONCE = 5;
function WordList({ word, of, places }: WordPlaces) {
  const [isAll, setIsAll] = useState(false);
  const title = INSURER_TEXT.wordPlaces(word, places.length);
  const lines = countedPlaces(places);
  return (
    <div role="group" aria-label={title}>
      <p>
        <strong>{title}</strong> ({of.join(", ")})
      </p>
      <ul>
        {(isAll ? lines : lines.slice(0, PLACES_AT_ONCE)).map(({ text, count }, index) => (
          <li key={index} className="spec__text">
            {text}
            {count > 1 && ` ${INSURER_TEXT.times(count)}`}
          </li>
        ))}
      </ul>
      {!isAll && lines.length > PLACES_AT_ONCE && (
        <button type="button" className="spec__link" onClick={() => setIsAll(true)}>
          {INSURER_TEXT.all(lines.length)}
        </button>
      )}
    </div>
  );
}

// What the person must see before the download.
export function InsurerReview({ state: { choices, change, insurers, own, alters }, file, guard }: { state: InsurerState; file: InsurerFile; guard: Guard }) {
  const { decisions } = choices;
  const { matches, amounts, toLook, unknown, notThere, sight, hasLooked } = file;
  const decide: Decide = (some, decision) => {
    const next = new Map(decisions);
    for (const { key, approval } of some) {
      if (decision === undefined) next.delete(key);
      else next.set(key, decision === "leave" ? LEAVE : approval);
    }
    guard(alters(next), () => change({ decisions: next }));
  };
  const { left, parts } = own!.version;
  // First what an item of the document lost.
  const lines = [...parts.map(partWords), ...left.map((item) => leftWords(item, insurers))];
  return (
    <>
      <section className="export-card" aria-label={INSURER_TEXT.left}>
        <h2 className="export-card__title">
          {INSURER_TEXT.left} ({lines.length})
        </h2>
        <p>{lines.length === 0 ? INSURER_TEXT.nothingLeft : INSURER_TEXT.leftNote}</p>
        {lines.length > 0 && <Lines items={lines}>{(text) => text}</Lines>}
      </section>
      <section className="export-card" aria-label={INSURER_TEXT.matches}>
        <h2 className="export-card__title">
          {INSURER_TEXT.matches} ({matches.length})
        </h2>
        <p>{matches.length === 0 ? INSURER_TEXT.noMatches : INSURER_TEXT.matchesNote}</p>
        {byNames(matches).map(([names, some]) => (
          <MatchGroup key={names} names={names} matches={some} decisions={decisions} onDecide={decide} />
        ))}
        <p className="compare__note">{INSURER_TEXT.limits}</p>
        {notThere.length > 0 && <p className="compare__note">{INSURER_TEXT.notThere(notThere)}</p>}
        {sight !== "" && (
          <div className="spec__ask">
            {unknown.map((text) => (
              <p key={text}>{text}</p>
            ))}
            {toLook.length > 0 && (
              <>
                <h3>{INSURER_TEXT.words}</h3>
                <p>{INSURER_TEXT.wordsNote}</p>
                {toLook.map((one) => (
                  <WordList key={`${one.word}, ${one.of.join(", ")}`} {...one} />
                ))}
              </>
            )}
            <label className="spec__choice">
              <input type="checkbox" checked={hasLooked} onChange={() => change({ looked: hasLooked ? undefined : sight })} /> {INSURER_TEXT.looked}
            </label>
          </div>
        )}
      </section>
      {amounts.length > 0 && (
        <section className="export-card" aria-label={INSURER_TEXT.amounts}>
          <h2 className="export-card__title">
            {INSURER_TEXT.amounts} ({amounts.length})
          </h2>
          <p>{INSURER_TEXT.amountsNote}</p>
          <Lines items={amounts}>
            {(match) => (
              <>
                <MatchText match={match} />
                <label className="spec__choice">
                  <input type="checkbox" checked={decisionOf(match, decisions) === "leave"} onChange={() => decide([match], decisionOf(match, decisions) === "leave" ? undefined : "leave")} /> {INSURER_TEXT.leaveAmount(itemOf(match))}
                </label>
              </>
            )}
          </Lines>
        </section>
      )}
    </>
  );
}

// Why the two download buttons are off.
export const InsurerWaits = ({ id, file: { waits, open } }: { id: string; file: InsurerFile }) => (
  <p id={id} className="compare__note">
    {waits.map((wait) => waitText(wait, open)).join(" ")}
  </p>
);
