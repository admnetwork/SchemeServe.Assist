import { useId, useState, type ReactNode } from "react";
import { itemWords, upperFirst } from "../../domain/scheme-doc/document";
import type { InsurerName, LeftItem, LeftReason } from "../../domain/scheme-doc/insurer";
import type { Decision, Match } from "../../domain/scheme-doc/other-insurer-check";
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
  drops: "A new insurer or reader drops the summary. The same applies to a change of the notes or the rating values.",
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
  matchesNote: "These texts have a name, a code, or an id that this insurer must not see. Decide on each text. A new or changed text asks again.",
  noMatches: "Assist found no name, code, or id of another insurer in the text of the document. It does not find a hint, a short form of a name, or a wrong spelling.",
  leave: "Leave the text out",
  keep: "Keep the text",
  amounts: "Amounts in the texts",
  amountsNote: "You chose no rating values, and these texts have an amount. Read each one.",
  leaveAmount: "Leave this text out",
  looked: "I looked for these names in the document",
  waitsValues: "Answer “Include rating values?” before the download.",
  waitsMatches: (count: number) => `Decide on ${plural(count, "text", "texts")} before the download.`,
  waitsLooked: "Say that you looked for the names that Assist cannot find.",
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
  "names-insurer": "It tests the insurer of a risk group, so it can be for one insurer only.",
  "no-text": "It names a question with no text, so its words show a system id.",
  default: "A default insurer shows that the scheme can have more than one insurer.",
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

function leftWords({ source, text, why, insurer }: LeftItem, insurers: readonly InsurerName[]): string {
  const name = insurers.find(({ insurerId }) => insurerId === insurer)?.name ?? `insurer ${insurer}`;
  return `${upperFirst(itemWords(source))}${text ? `: ${text}` : ""}. ${why === "other" ? `It belongs to ${name}.` : REASON_TEXT[why]}`;
}

function MatchText({ match: { text, names, places } }: { match: Match }) {
  return (
    <>
      <q className="spec__text">{text}</q>
      <p className="spec__rests">
        {names.length > 0 && `Found: ${names.join(", ")}. `}Place: {places.slice(0, 10).join("; ")}
        {places.length > 10 && ` and ${places.length - 10} more`}
      </p>
    </>
  );
}

// What the person must see before the download.
export function InsurerReview({ state: { choices, change, insurers, own }, file }: { state: InsurerState; file: InsurerFile }) {
  const id = useId();
  const { decisions } = choices;
  const { matches, amounts, blind, hasLooked } = file;
  const decide = (key: string, decision?: Decision) => {
    const next = new Map(decisions);
    if (decision === undefined) next.delete(key);
    else next.set(key, decision);
    change({ decisions: next });
  };
  const left = own!.version.left;
  return (
    <>
      <section className="export-card" aria-label={INSURER_TEXT.left}>
        <h2 className="export-card__title">
          {INSURER_TEXT.left} ({left.length})
        </h2>
        <p>{left.length === 0 ? INSURER_TEXT.nothingLeft : INSURER_TEXT.leftNote}</p>
        {left.length > 0 && <Lines items={left}>{(item) => leftWords(item, insurers)}</Lines>}
      </section>
      <section className="export-card" aria-label={INSURER_TEXT.matches}>
        <h2 className="export-card__title">
          {INSURER_TEXT.matches} ({matches.length})
        </h2>
        <p>{matches.length === 0 ? INSURER_TEXT.noMatches : INSURER_TEXT.matchesNote}</p>
        {matches.length > 0 && (
          <Lines items={matches}>
            {(match, index) => (
              <>
                <MatchText match={match} />
                <div role="group" aria-label={`Text ${index + 1} of ${matches.length}`}>
                  {(["leave", "keep"] as const).map((one) => (
                    <Choice key={one} name={`${id}-${match.key}`} label={INSURER_TEXT[one]} checked={decisions.get(match.key) === one} onPick={() => decide(match.key, one)} />
                  ))}
                </div>
              </>
            )}
          </Lines>
        )}
        {blind !== "" && (
          <div className="spec__ask">
            {blind.split("\n").map((text) => (
              <p key={text}>{text}</p>
            ))}
            <label className="spec__choice">
              <input type="checkbox" checked={hasLooked} onChange={() => change({ looked: hasLooked ? undefined : blind })} /> {INSURER_TEXT.looked}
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
                  <input type="checkbox" checked={decisions.get(match.key) === "leave"} onChange={() => decide(match.key, decisions.get(match.key) === "leave" ? undefined : "leave")} /> {INSURER_TEXT.leaveAmount}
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
