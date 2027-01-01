import { useId, useState, type ReactNode, type RefObject } from "react";
import { itemWords, upperFirst } from "../../domain/scheme-doc/document";
import type { InsurerName, LeftItem, LeftReason } from "../../domain/scheme-doc/insurer";
import { decisionOf, LEAVE, type Match } from "../../domain/scheme-doc/other-insurer-check";
import { Chevron } from "../icons";
import { plural } from "../text";
import { AskSlot, type Guard } from "./ask-first";
import { ShowAll, useShowAll } from "./show-all";
import { SUMMARY_TEXT } from "./SummaryPart";
import type { InsurerFile, InsurerState, Out, Reader, Wait, WordLine, WordToSee } from "./useInsurerVersion";

// The choices for the version of one insurer, and what the person must look at before the download (slice 13 Task 34). The names of the
// other insurers show here on purpose: this is the page of the person, and no text of it goes into the file.

export const INSURER_TEXT = {
  who: "Who reads the document?",
  readers: { internal: "People of the account", insurer: "One insurer", build: "The build of a new scheme in Assist" } satisfies Record<Reader, string>,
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
  wordsNote: "These words belong to other insurers or to items that stay out. They are also normal words, very short words, or words of this insurer. So Assist does not ask for a decision on each place. The places that look like a name come first, because of their capital letters. Read them. Read each place of the words insurer, underwriter, carrier, and panel. When a place shows another insurer, go back to the item in SchemeServe, or do not send the document.",
  wordPlaces: (word: string, count: number) => `“${word}”: ${plural(count, "place", "places")}`,
  times: (count: number) => `(${count} times)`,
  notThere: (words: readonly string[]) => `Not in the document: ${words.map((word) => `“${word}”`).join(", ")}.`,
  normalUse: (count: number) => plural(count, "place in normal use", "places in normal use"),
  noTick: "Assist found no place that looks like a name. A name in small letters, or at the start of a question or a wording, can be in the closed list.",
  nothingToSee: "No word needs a look.",
  changed: (count: number) => `The document changed after your tick. New places: ${count}. They stand first.`,
  isNew: "New:",
  looked: "I looked for these words in the document",
  isOpen: "Open",
  open: (count: number) => `${count} open`,
  leftIn: (place: string) => `You left this item out in “${place}”.`,
  gone: "This item stays out, because it needs an item that stays out.",
  keepSentence: "Keep the sentence",
  leaveSentence: "Leave the sentence out",
  warned: "The file does not show this warning. Read the rules, and decide on the sentence.",
  noValues: (count: number, all: number) => `${count} of ${plural(all, "rating", "ratings")} ${count === 1 ? "has" : "have"} no values in the document.`,
  noRating: "Assist found no rating of this insurer. A charge or a rule can still have a figure.",
  notRead: "Assist did not read this rating.",
  why: "Before the download:",
  waitsValues: "Answer “Include rating values?”.",
  waitsMatches: (count: number) => `Decide on ${plural(count, "item", "items")} with data of another insurer or an id.`,
  waitsSummary: (count: number) => `Decide on ${plural(count, "item", "items")} above first. The model gets only the items that stay.`,
  waitsWarnings: (count: number) => `Decide on ${plural(count, "sentence", "sentences")} with a warning.`,
  waitsLooked: "Look at the words in the list, and say that you did.",
  ask: (count: number) => `This change drops the summary and your ${plural(count, "edit", "edits")}. To keep them, download the document first.`,
  // The summary is finished and has no edits, or the run gave no answer.
  askDone: "This change drops the summary. To keep it, download the document first.",
  askNone: "The run of the summary gave no answer, so this change drops nothing.",
  dropped: "The document has no summary now. The change dropped it.",
  leftSentence: SUMMARY_TEXT.left,
  askRun: "The summary runs now. This change stops it and drops the answers that came.",
  askChange: "Make the change and drop the summary",
  askDecisions: "Another insurer drops your answers and decisions for this insurer, and the notes that you picked.",
  askInsurer: "Change the insurer and drop the decisions",
  askInsurerKeep: "Keep this insurer",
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

const waitText = (wait: Wait, { open, openWarnings }: InsurerFile): string => ({ values: INSURER_TEXT.waitsValues, matches: INSURER_TEXT.waitsMatches(open), warnings: INSURER_TEXT.waitsWarnings(openWarnings), looked: INSURER_TEXT.waitsLooked })[wait];
// The title of the block where the person left an item out.
const outText = (out: Out): string => (out === "gone" ? INSURER_TEXT.gone : INSURER_TEXT.leftIn({ matches: INSURER_TEXT.matches, amounts: INSURER_TEXT.amounts, summary: "Summary" }[out]));

// The mark of an open item, in words. The page also finds the first open item by data-open (goToOpen).
const OpenMark = () => <span className="spec__open">{INSURER_TEXT.isOpen}</span>;
export const OpenCount = ({ count }: { count: number }) => (count === 0 ? null : <span className="spec__open">{INSURER_TEXT.open(count)}</span>);

// Moves the focus to the first item that waits: its first input, or the item itself when it has none.
export function goToOpen(root: RefObject<HTMLElement | null>, wait: Wait) {
  const item = root.current?.querySelector<HTMLElement>(`[data-open="${wait}"]`);
  const place = item?.matches("button, [tabindex]") ? item : item?.querySelector<HTMLElement>("input");
  // jsdom has no scrollIntoView.
  place?.scrollIntoView?.({ block: "center" });
  place?.focus({ preventScroll: true });
}

const LINES_AT_ONCE = 20;
function Lines<T>({ items, children }: { items: readonly T[]; children: (item: T, index: number) => ReactNode }) {
  const { isAll, showAll, newAt } = useShowAll(LINES_AT_ONCE);
  const shown = isAll ? items : items.slice(0, LINES_AT_ONCE);
  return (
    <>
      <ul className="spec__sentences">{shown.map((item, index) => <li key={index} {...newAt(index)}>{children(item, index)}</li>)}</ul>
      {shown.length < items.length && <ShowAll count={items.length} onPress={showAll} />}
    </>
  );
}

// control is the name for the focus after a question (ask-first.tsx).
function Choice({ name, label, checked, control, onPick }: { name: string; label: string; checked: boolean; control?: string; onPick: () => void }) {
  return (
    <label className="spec__choice">
      <input type="radio" name={name} checked={checked} data-control={control} onChange={onPick} /> {label}
    </label>
  );
}

const insurerText = ({ name, onScheme }: InsurerName): string => (onScheme === true ? name : `${name} (${onScheme === null ? INSURER_TEXT.maybeOnScheme : INSURER_TEXT.notOnScheme})`);

// Which ratings have no values after the answer Yes. Without this, the file can have no figure and the person does not know it.
function RatingLines({ ratings: { all, without }, insurers }: { ratings: NonNullable<NonNullable<InsurerState["own"]>["ratings"]>; insurers: readonly InsurerName[] }) {
  if (all === 0) return <p className="spec__warning">{INSURER_TEXT.noRating}</p>;
  if (without.length === 0) return null;
  const lines = without.flatMap(({ source, items }) => (items.length === 0 ? [`${upperFirst(itemWords(source))}. ${INSURER_TEXT.notRead}`] : items.map((item) => (/^table \d/.test(item.text) ? partWords(item) : leftWords(item, insurers)))));
  return (
    <>
      <p className="spec__warning">{INSURER_TEXT.noValues(without.length, all)}</p>
      <Lines items={lines}>{(text) => text}</Lines>
    </>
  );
}

// The words that are not the same for the document and for the Excel file (TablesPanel.tsx).
export type ChoiceTexts<R extends Reader = Reader> = Readonly<{ who: string; readers: Record<R, string>; before: string; lead: string; drops: string; valuesNote: string }>;

// True after an answer, a picked note, or a decision for one insurer. Another insurer and a new read drop them.
export const hasInsurerDecisions = ({ ratingValues, notes, decisions, looked }: InsurerState["choices"]): boolean => ratingValues !== undefined || notes.size > 0 || decisions.size > 0 || looked !== undefined;

// readers has the choices of this panel, because a reader of one panel can have no meaning in the other.
// guard asks the person first when the change drops a summary with edits. alters is false for a change that keeps the facts.
export function InsurerChoices<R extends Reader>({ state: { choices, change, insurers, isInsurer, own }, guard, readers, texts }: { state: InsurerState; guard: Guard; readers: readonly R[]; texts: ChoiceTexts<R> }) {
  const id = useId();
  const { reader, insurerId, ratingValues, notes } = choices;
  const hasDecisions = hasInsurerDecisions(choices);
  const list = own?.version.notes ?? [];
  return (
    <section className="export-card" aria-label={texts.who}>
      <fieldset className="spec__choices">
        <legend>{texts.who}</legend>
        {readers.map((one) => (
          <Choice key={one} name={`${id}-reader`} label={texts.readers[one]} checked={reader === one} control={`reader ${one}`} onPick={() => guard(true, () => change({ reader: one }), { slot: "reader", control: `reader ${one}` })} />
        ))}
        <AskSlot slot="reader" />
      </fieldset>
      {isInsurer && insurers.length === 0 && <p role="status">{INSURER_TEXT.none}</p>}
      {isInsurer && insurers.length > 0 && (
        <div className="spec__control">
          <label htmlFor={`${id}-insurer`}>{INSURER_TEXT.insurer}</label>{" "}
          <select
            id={`${id}-insurer`}
            data-control="insurer"
            value={insurerId ?? ""}
            onChange={({ target }) => {
              const next = Number(target.value);
              // Each note, each answer, and each decision is for one insurer.
              if (next > 0) guard(true, () => change({ insurerId: next, ratingValues: undefined, notes: new Set(), decisions: new Map(), looked: undefined }), { slot: "insurer", control: "insurer" }, hasDecisions);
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
          <AskSlot slot="insurer" />
        </div>
      )}
      {isInsurer && insurers.length > 0 && own === undefined && <p>{texts.before}</p>}
      {own !== undefined && (
        <>
          <p>{texts.lead}</p>
          <p className="compare__note">{texts.drops}</p>
          <fieldset className="spec__choices" aria-describedby={`${id}-values`} data-open={ratingValues === undefined ? "values" : undefined}>
            <legend>
              {INSURER_TEXT.hasValues} {ratingValues === undefined && <OpenMark />}
            </legend>
            {([["yes", true], ["no", false]] as const).map(([key, value]) => (
              <Choice key={key} name={`${id}-values`} label={INSURER_TEXT.values[key]} checked={ratingValues === value} control={`values ${key}`} onPick={() => guard(value !== (ratingValues === true), () => change({ ratingValues: value }), { slot: "values", control: `values ${key}` })} />
            ))}
            <AskSlot slot="values" />
            {own.ratings !== undefined && <RatingLines ratings={own.ratings} insurers={insurers} />}
            <p id={`${id}-values`} className="compare__note">{texts.valuesNote}</p>
          </fieldset>
          <fieldset className="spec__choices">
            <legend>{INSURER_TEXT.notes}</legend>
            <p className="compare__note">{list.length === 0 ? INSURER_TEXT.noNotes : INSURER_TEXT.notesNote}</p>
            {list.length > 0 && <p className="compare__note">{INSURER_TEXT.author}</p>}
            {list.map(({ key, source, text, canPick }) => (
              <div key={key}>
                <label className="spec__choice">
                <input
                  type="checkbox"
                  data-control={`note ${key}`}
                  disabled={!canPick}
                  checked={canPick && notes.has(key)}
                  onChange={() => {
                    const toggle = (old: ReadonlySet<string>) => new Set(old.has(key) ? [...old].filter((one) => one !== key) : [...old, key]);
                    guard(true, () => change((now) => ({ notes: toggle(now.notes) })), { slot: `note ${key}`, control: `note ${key}` });
                  }}
                />{" "}
                <strong>{upperFirst(itemWords(source))}:</strong> <span className="spec__text">{text}</span> {!canPick && <em>{INSURER_TEXT.cannotPick}</em>}
              </label>
              <AskSlot slot={`note ${key}`} />
              </div>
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

type Decide = (matches: readonly Match[], decision: "leave" | "keep" | undefined, asker: { slot: string; control: string }) => void;
type Outs = InsurerFile["outs"];

// The matches of the same names. One decision for all of them is there only when each text is in view.
function MatchGroup({ names, matches, decisions, outs, onDecide }: { names: string; matches: readonly Match[]; decisions: InsurerState["choices"]["decisions"]; outs: Outs; onDecide: Decide }) {
  const id = useId();
  const { isAll, showAll, newAt } = useShowAll(LINES_AT_ONCE);
  // A group that showed whole at the start stays whole.
  const [wasShort] = useState(matches.length <= LINES_AT_ONCE);
  const isWhole = isAll || wasShort || matches.length <= LINES_AT_ONCE;
  const shown = isWhole ? matches : matches.slice(0, LINES_AT_ONCE);
  const isOpen = (match: Match) => decisionOf(match, decisions) === undefined && !outs.has(match.key);
  const here = matches.filter((match) => !outs.has(match.key));
  const all = `all ${names}`;
  return (
    <div role="group" aria-label={names}>
      <h3>
        {upperFirst(names)} ({matches.length})
      </h3>
      <ul className="spec__sentences">
        {shown.map((match, index) => (
          <li key={match.key} {...newAt(index)}>
            {isOpen(match) && <OpenMark />} <MatchText match={match} />
            {outs.has(match.key) ? (
              <p className="compare__note">{outText(outs.get(match.key)!)}</p>
            ) : (
              <div role="group" aria-label={itemOf(match)} data-open={isOpen(match) ? "matches" : undefined}>
                {(["leave", "keep"] as const).map((one) => (
                  <Choice key={one} name={`${id}-${match.key}`} label={INSURER_TEXT[one](itemOf(match))} checked={decisionOf(match, decisions) === one} control={`${match.key} ${one}`} onPick={() => onDecide([match], one, { slot: match.key, control: `${match.key} ${one}` })} />
                ))}
              </div>
            )}
            <AskSlot slot={match.key} />
          </li>
        ))}
      </ul>
      {!isWhole && (
        <p>
          <ShowAll count={matches.length} onPress={showAll} open={matches.slice(LINES_AT_ONCE).some(isOpen) ? "matches" : undefined} /> {INSURER_TEXT.allFirst}
        </p>
      )}
      {isWhole && here.length > 1 && (
        <div className="spec__control">
          <div className="export-row">
            {(["leave", "keep"] as const).map((one) => (
              <button key={one} type="button" className="small-button" data-control={`${all} ${one}`} onClick={() => onDecide(here, one, { slot: all, control: `${all} ${one}` })}>
                {one === "leave" ? INSURER_TEXT.leaveAll(here.length) : INSURER_TEXT.keepAll(here.length)}
              </button>
            ))}
          </div>
          <AskSlot slot={all} />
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
function PlaceList({ lines }: { lines: readonly WordLine[] }) {
  const { isAll, showAll, newAt } = useShowAll(PLACES_AT_ONCE);
  return (
    <>
      <ul>
        {(isAll ? lines : lines.slice(0, PLACES_AT_ONCE)).map(({ text, count, isNew }, index) => (
          <li key={index} className="spec__text" {...newAt(index)}>
            {isNew && <strong>{INSURER_TEXT.isNew} </strong>}
            {text}
            {count > 1 && ` ${INSURER_TEXT.times(count)}`}
          </li>
        ))}
      </ul>
      {!isAll && lines.length > PLACES_AT_ONCE && <ShowAll count={lines.length} onPress={showAll} />}
    </>
  );
}

const countOf = (lines: readonly WordLine[]): number => lines.reduce((sum, { count }) => sum + count, 0);
// First the places that look like a name. The normal uses are closed, because a word such as "Shop" can have more than 1,000.
function WordList({ word, of, see, normal, isOpen }: WordToSee) {
  const bodyId = useId();
  const [isNormalOpen, setIsNormalOpen] = useState(false);
  const title = INSURER_TEXT.wordPlaces(word, countOf(see) + countOf(normal));
  return (
    <div role="group" aria-label={title} data-open={isOpen ? "looked" : undefined} tabIndex={isOpen ? -1 : undefined}>
      <p className={isOpen ? "spec__warning" : undefined}>
        {isOpen && <OpenMark />} <strong>{title}</strong> ({of.join(", ")})
      </p>
      {see.length > 0 ? <PlaceList lines={see} /> : <p>{INSURER_TEXT.noTick}</p>}
      {normal.length > 0 && (
        <>
          <button type="button" className="spec__toggle" aria-expanded={isNormalOpen} aria-controls={isNormalOpen ? bodyId : undefined} onClick={() => setIsNormalOpen(!isNormalOpen)}>
            <Chevron open={isNormalOpen} />
            {INSURER_TEXT.normalUse(countOf(normal))}
          </button>
          {isNormalOpen && (
            <div id={bodyId}>
              <PlaceList lines={normal} />
            </div>
          )}
        </>
      )}
    </div>
  );
}

// The last step before the download, because each other choice can give a new place.
export function InsurerWords({ state: { change }, file: { toLook, unknown, notThere, sight, openWords, newPlaces, look, hasLooked } }: { state: InsurerState; file: InsurerFile }) {
  return (
    <section className="export-card" aria-label={INSURER_TEXT.words}>
      <h2 className="export-card__title" tabIndex={-1}>
        {INSURER_TEXT.words} <OpenCount count={openWords} />
      </h2>
      {!hasLooked && newPlaces > 0 && (
        <p role="status" className="spec__warning">
          {INSURER_TEXT.changed(newPlaces)}
        </p>
      )}
      {unknown.map((text) => (
        <p key={text} className={hasLooked ? undefined : "spec__warning"} data-open={hasLooked ? undefined : "looked"} tabIndex={hasLooked ? undefined : -1}>
          {text}
        </p>
      ))}
      <p>{toLook.length > 0 ? INSURER_TEXT.wordsNote : sight.length === 0 && INSURER_TEXT.nothingToSee}</p>
      {toLook.map((one) => (
        <WordList key={`${one.word}, ${one.of.join(", ")}`} {...one} />
      ))}
      {notThere.length > 0 && <p className="compare__note">{INSURER_TEXT.notThere(notThere)}</p>}
      {sight.length > 0 && (
        <label className="spec__choice">
          <input type="checkbox" checked={hasLooked} onChange={() => change({ looked: hasLooked ? undefined : look() })} /> {INSURER_TEXT.looked}
        </label>
      )}
    </section>
  );
}

// What the person must see before the download.
export function InsurerReview({ state: { choices, change, insurers, own, alters }, file, guard }: { state: InsurerState; file: InsurerFile; guard: Guard }) {
  const { decisions } = choices;
  const { matches, amounts, open, outs } = file;
  const decide: Decide = (some, decision, asker) => {
    const after = (old: typeof decisions) => {
      const next = new Map(old);
      for (const { key, approval } of some) {
        if (decision === undefined) next.delete(key);
        else next.set(key, decision === "leave" ? LEAVE : approval);
      }
      return next;
    };
    guard(alters(after(decisions)), () => change((now) => ({ decisions: after(now.decisions) })), asker);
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
        <h2 className="export-card__title" tabIndex={-1}>
          {INSURER_TEXT.matches} ({matches.length}) <OpenCount count={open} />
        </h2>
        <p>{matches.length === 0 ? INSURER_TEXT.noMatches : INSURER_TEXT.matchesNote}</p>
        {byNames(matches).map(([names, some]) => (
          <MatchGroup key={names} names={names} matches={some} decisions={decisions} outs={outs} onDecide={decide} />
        ))}
        <p className="compare__note">{INSURER_TEXT.limits}</p>
      </section>
      {amounts.length > 0 && (
        <section className="export-card" aria-label={INSURER_TEXT.amounts}>
          <h2 className="export-card__title" tabIndex={-1}>
            {INSURER_TEXT.amounts} ({amounts.length})
          </h2>
          <p>{INSURER_TEXT.amountsNote}</p>
          <Lines items={amounts}>
            {(match) => (
              <>
                <MatchText match={match} />
                {outs.has(match.key) ? (
                  <p className="compare__note">{outText(outs.get(match.key)!)}</p>
                ) : (
                  <label className="spec__choice">
                    <input type="checkbox" data-control={match.key} checked={decisionOf(match, decisions) === "leave"} onChange={() => decide([match], decisionOf(match, decisions) === "leave" ? undefined : "leave", { slot: match.key, control: match.key })} /> {INSURER_TEXT.leaveAmount(itemOf(match))}
                  </label>
                )}
                <AskSlot slot={match.key} />
              </>
            )}
          </Lines>
        </section>
      )}
    </>
  );
}

// The decision on a sentence with a warning. It stands at the sentence, in the summary.
export function WarningChoice({ match, out, state: { choices: { decisions }, change } }: { match: Match; out?: Out; state: InsurerState }) {
  const id = useId();
  if (out !== undefined) return <p className="compare__note">{outText(out)}</p>;
  const decision = decisionOf(match, decisions);
  const pick = (value: string) => change((now) => ({ decisions: new Map(now.decisions).set(match.key, value) }));
  return (
    <div role="group" aria-label={INSURER_TEXT.warned} data-open={decision === undefined ? "warnings" : undefined}>
      <p>
        {decision === undefined && <OpenMark />} {INSURER_TEXT.warned}
      </p>
      <Choice name={id} label={INSURER_TEXT.keepSentence} checked={decision === "keep"} onPick={() => pick(match.approval)} />
      <Choice name={id} label={INSURER_TEXT.leaveSentence} checked={decision === "leave"} onPick={() => pick(LEAVE)} />
    </div>
  );
}

// Why the two download buttons are off. Each reason goes to its first open item.
// more is a line below the reasons.
export const InsurerWaits = ({ id, file, onGo, more }: { id: string; file: InsurerFile; onGo: (wait: Wait) => void; more?: string }) => (
  <div id={id} className="spec__waits">
    <strong>{INSURER_TEXT.why}</strong>
    <ul>
      {file.waits.map((wait) => (
        <li key={wait}>
          <button type="button" className="spec__link" onClick={() => onGo(wait)}>
            {waitText(wait, file)}
          </button>
        </li>
      ))}
    </ul>
    {more !== undefined && <p>{more}</p>}
  </div>
);
