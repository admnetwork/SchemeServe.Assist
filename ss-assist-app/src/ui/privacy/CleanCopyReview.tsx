import { memo, useId, useMemo, useState } from "react";
import { cleanDocument, cleanDocx, cleanFileName } from "../../domain/privacy/clean-file";
import { MODEL_KINDS, type ModelKind, type PersonalValue } from "../../domain/privacy/find";
import { findKeptWords, findLeftovers, type Leftover, type Why } from "../../domain/privacy/leftovers";
import { cleanCopy, decide, isReplaced, piecesOf, readSource, reviewValues, type Choice, type CleanCopy, type Decided, type ReviewValue, type SourceText } from "../../domain/privacy/replace";
import { DOCX_MIME } from "../../domain/office/docx";
import { bytesOf, fileDocument, markdownDocument, type FileDocument } from "../../domain/office/file-document";
import { downloadFile } from "../../jobs/download";
import { CLEAN_TEXT } from "../../jobs/submission/clean-rule";
import { ViewButton } from "../parts/FileViewer";
import { plural } from "../text";
import "./clean-copy.css";
import type { AddRefusal, CleanCopyState } from "./useCleanCopy";
import type { PersonalDocument } from "./useFindPersonal";

// The review and the clean copy (slice 13 Task 43). Code replaces each value, and the person decides about each one. The page
// never says that the copy holds no personal data, because code cannot prove that.

const TEXT = {
  lead: "Assist put made-up values in place of the values in the list. Your changes show in the copy at once.",
  read: "A person must read this copy before it goes to anyone. Assist can miss a value.",
  output: "The files hold the text of the copy only. They hold no image, comment, or property of the original.",
  birth: "Assist moved each date of birth by 30 to 150 days, so the age can change by one year. Each other date stays, because the rating needs it.",
  blocked: "The copy still has original text at these places, so there is no download yet.",
  notSearched:
    "The check looks for each value, each word of a name, a last name with an initial, initials in capital letters, the last 4 to 6 digits of a number, and the day and month of a birth. " +
    "The check does not look for a nickname, a wrong spelling, a year of birth alone, a day of birth such as 3.5 or 3-5, initials in small letters, a short last name in small letters with an initial that is not in the list, a short name in one word with another word, a name that two table cells divide, a name of three letters or fewer in small letters beside a mark (such as tom*lee*), a name that is also a normal word and that is in a value you kept, a job or an event that shows who a person is, or a text in an image.",
  rare: "A new number can, in a rare case, belong to a real company or person. Do not call it, pay it, or look it up.",
  inNew: "The new text in the list holds an original value. Give it another text.",
} as const;

const WHY_TEXT: Readonly<Record<Why, string>> = {
  word: "This is also a normal word.",
  joined: "This can be a last name with an initial, or another word.",
  number: "This can also be another number.",
  initials: "These letters can also mean something else.",
  date: "This can also be another date.",
};

const ADD_TEXT: Readonly<Record<AddRefusal, string>> = {
  missing: "The document does not have this text as whole words.",
  known: "The list already has this text.",
};

const KIND_TEXT: Readonly<Record<ModelKind, string>> = { Person: "Person", Company: "Company", Address: "Address", Other: "Other text" };
const BY_TEXT = { code: "Code", model: "Model", person: "You" } as const;

// One list shows this many items. The page says how many more there are.
const MAX_ITEMS = 50;
const oneLine = (text: string) => text.replace(/\s+/g, " ").trim();

// The button of the search that sends the open parts again.
export const SEND_AGAIN = "Send the parts that were not checked again";

type Open = { parts: readonly string[]; quotes: readonly string[]; images: number };
type Props = { document: PersonalDocument; found: readonly PersonalValue[]; review: CleanCopyState; open: Open; onUse?: (copy: CleanCopy) => void };
type OpenProps = Omit<Props, "found" | "onUse"> & { source: SourceText; values: readonly ReviewValue[]; copy: CleanCopy; decided: Decided; keptWords: readonly Leftover[] };

export function CleanCopyReview({ document, found, review, open, onUse }: Props) {
  const id = useId();
  const { seed, choices, added, allowed } = review;
  const { browserInputKind } = document.input;
  const source = useMemo(() => readSource(document.text, browserInputKind === "pdf" || browserInputKind === "docx" || document.hasConverted === true, browserInputKind === "bundle"), [document, browserInputKind]);
  const values = useMemo(() => {
    const ofSearch = reviewValues(found, source.text);
    const known = new Set(ofSearch.map(({ places }) => JSON.stringify(places)));
    return [...ofSearch, ...added.filter(({ places }) => !known.has(JSON.stringify(places)))];
  }, [source, found, added]);
  const decided = useMemo(() => decide(values, choices), [values, choices]);
  const copy = useMemo(() => cleanCopy(source, values, choices, seed), [source, values, choices, seed]);
  // The search reads the same blocks that the writer of the DOCX gets.
  const file = useMemo(() => cleanDocument(copy.text), [copy]);
  const leftovers = useMemo(() => findLeftovers(source, copy, file, values, choices), [source, copy, file, values, choices]);
  const keptWords = useMemo(() => findKeptWords(source, copy, file, values, choices, leftovers), [source, copy, file, values, choices, leftovers]);
  const blocked = leftovers.filter((one) => !(one.isWord && allowed.has(one.id)));
  const kept = leftovers.filter((one) => one.isWord && allowed.has(one.id));
  const isReady = blocked.length === 0 && copy.same.length === 0;
  const isSigned = review.isSigned(copy.text);
  // The only copy that a button gives to anyone. isSigned is false while a part has no answer (useCleanCopy.ts).
  const usable = isReady && isSigned ? { copy, file } : null;
  // The search of the open parts comes first, and its button is then the main one.
  const mainClass = open.parts.length === 0 ? "primary-button primary-button--small" : "small-button";
  const markdown = (date: Date): FileDocument | undefined => (usable === null ? undefined : markdownDocument(cleanFileName(date, "md"), usable.copy.text, "clean-copy"));
  const save = (extension: "md" | "docx") => {
    const date = new Date();
    const made = markdown(date);
    if (usable === null || made === undefined) return;
    review.keepDownload(extension === "md" ? downloadFile(made.name, bytesOf(made), made.type) : downloadFile(cleanFileName(date, extension), cleanDocx(usable.file, date), DOCX_MIME));
  };
  return (
    <section className="clean-copy" aria-labelledby={`${id}-title`}>
      <h3 id={`${id}-title`} className="export-card__title">
        Clean copy
      </h3>
      <p>{TEXT.lead}</p>
      <p className="compare__note">{TEXT.read}</p>
      {values.some(({ kind }) => kind === "Date of birth") && <p className="synthetic__hint">{TEXT.birth}</p>}
      {values.length > 0 ? <Values source={source} values={values} copy={copy} decided={decided} review={review} /> : <p>Assist found no value.</p>}
      <AddValue source={source} values={values} review={review} />
      <Lines source={source} copy={copy} />
      {copy.same.map((keys) => (
        <p key={keys.join()} role="alert" className="compare__status compare__status--failed">
          These values have the same new text: {keys.map((key) => oneLine(values.find((value) => value.key === key)!.text)).join(", ")}. Give each one its own text.
        </p>
      ))}
      {blocked.length > 0 && <Leftovers source={source} values={values} leftovers={blocked} review={review} />}
      {kept.length > 0 && <KeptWords source={source} kept={kept} review={review} />}
      <p className="synthetic__hint">{TEXT.notSearched}</p>
      <OpenPoints document={document} source={source} values={values} copy={copy} decided={decided} keptWords={keptWords} review={review} open={open} />
      {open.parts.length > 0 && (
        <p className="compare__status compare__status--failed">
          Assist did not check {open.parts.length === 1 ? "part" : "parts"} {new Intl.ListFormat("en-GB").format(open.parts)}, so you cannot use this copy yet: press "{SEND_AGAIN}" above.
        </p>
      )}
      <label>
        <input type="checkbox" checked={isSigned} disabled={open.parts.length > 0} onChange={(event) => review.sign(event.target.checked ? copy.text : null)} /> I read the whole copy, and I saw no personal data in it. A change of the copy removes this mark.
      </label>
      <div className="export-row">
        {onUse !== undefined && (
          <button type="button" className={mainClass} disabled={usable === null} onClick={() => usable !== null && onUse(usable.copy)}>
            {CLEAN_TEXT.use}
          </button>
        )}
        <button type="button" className="small-button" disabled={usable === null} onClick={() => save("md")}>
          Download Markdown
        </button>
        <ViewButton label="View Markdown" file={() => markdown(new Date())} disabled={usable === null} />
        <button type="button" className={onUse === undefined ? mainClass : "small-button"} disabled={usable === null} onClick={() => save("docx")}>
          Download DOCX
        </button>
        <ViewButton
          label="View DOCX"
          file={() => {
            const date = new Date();
            return usable === null ? undefined : fileDocument({ name: cleanFileName(date, "docx"), type: DOCX_MIME, content: cleanDocx(usable.file, date), place: "clean-copy" });
          }}
          disabled={usable === null}
        />
      </div>
      <p className="synthetic__hint">
        {TEXT.output} {TEXT.rare}
      </p>
    </section>
  );
}

type ValuesProps = { source: SourceText; values: readonly ReviewValue[]; copy: CleanCopy; decided: Decided; review: CleanCopyState };

function Values({ source, values, copy, decided, review }: ValuesProps) {
  return (
    <div className="export-table clean-copy__table">
      <table aria-label="Personal data that Assist found">
        <thead>
          <tr>
            <th scope="col">Kind</th>
            <th scope="col">Text</th>
            <th scope="col">Places</th>
            <th scope="col">Found by</th>
            <th scope="col">New text</th>
            <th scope="col">Your decision</th>
          </tr>
        </thead>
        <tbody>
          {values.map((value) => (
            <ValueRow key={value.key} source={source} value={value} made={copy.newText.get(value.key)} active={decided.active.get(value.key)!} choice={review.choices.get(value.key)} review={review} />
          ))}
        </tbody>
      </table>
    </div>
  );
}

type RowProps = { source: SourceText; value: ReviewValue; made: string | undefined; active: ReviewValue["places"]; choice: Choice | undefined; review: CleanCopyState };

function ValueRow({ source, value, made, active, choice, review }: RowProps) {
  const [isShown, setIsShown] = useState(false);
  const { key, kind, by, places } = value;
  const text = oneLine(value.text);
  const isOn = isReplaced(value, choice);
  const { choose } = review;
  const { inLonger = 0 } = value;
  return (
    <>
      <tr>
        <td>{kind}</td>
        <td>{value.text}</td>
        <td>{countText(places.length - inLonger, inLonger)}</td>
        <td>{BY_TEXT[by]}</td>
        <td>{isOn && made !== undefined ? <NewText key={made} label={`New text of ${text}`} text={made} onText={(typed) => choose(key, (old) => ({ ...old, typed }))} /> : "Stays as it is"}</td>
        <td>
          <div className="clean-copy__buttons">
            <button type="button" className="small-button" aria-label={isOn ? `Keep the original of ${text}` : `Replace ${text}`} onClick={() => choose(key, (old) => ({ ...old, action: isOn ? "keep" : "replace" }))}>
              {isOn ? "Keep the original" : "Replace"}
            </button>
            {by === "person" && (
              <button type="button" className="small-button" aria-label={`Remove ${text} from the list`} onClick={() => review.removeAdded(key)}>
                Remove
              </button>
            )}
            {isOn && (
              <button type="button" className="small-button" aria-label={`${isShown ? "Hide" : "Show"} the places of ${text}`} aria-expanded={isShown} onClick={() => setIsShown(!isShown)}>
                {isShown ? "Hide" : "Show"} the places
              </button>
            )}
          </div>
        </td>
      </tr>
      {isOn && isShown && (
        <tr>
          <td colSpan={6}>
            <ul className="clean-copy__places">
              {places.map((place) => {
                const { start, end } = place;
                const isRefused = choice?.kept?.has(start) === true;
                // A longer value that the person keeps holds this place.
                const isHeld = !isRefused && !active.includes(place);
                return (
                  <li key={start}>
                    <label>
                      <input
                        type="checkbox"
                        aria-label={`Replace ${text} in line ${lineOf(source.text, start)}`}
                        checked={!isRefused && !isHeld}
                        disabled={isHeld}
                        onChange={({ target }) =>
                          choose(key, (old) => {
                            const kept = new Set(old.kept);
                            if (target.checked) kept.delete(start);
                            else kept.add(start);
                            return { ...old, kept };
                          })
                        }
                      />{" "}
                      Line {lineOf(source.text, start)}: {around(source.text, start, end)}
                    </label>
                    {isHeld && " It stays, because you kept a longer value."}
                  </li>
                );
              })}
            </ul>
          </td>
        </tr>
      )}
    </>
  );
}

// The places in no longer value, and then the others.
function countText(alone: number, inLonger: number): string {
  if (inLonger === 0) return String(alone);
  const others = `${inLonger} in ${inLonger === 1 ? "a longer value" : "longer values"}`;
  return alone === 0 ? others : `${alone}, and ${others}`;
}

function lineOf(text: string, place: number): number {
  let line = 1;
  for (let at = text.indexOf("\n"); at !== -1 && at < place; at = text.indexOf("\n", at + 1)) line += 1;
  return line;
}
const around = (text: string, start: number, end: number) => `${start > 30 ? "…" : ""}${oneLine(text.slice(Math.max(0, start - 30), end + 30))}${end + 30 < text.length ? "…" : ""}`;

// The change counts when the person leaves the field or presses Enter. An empty text brings back the text of Assist.
function NewText({ label, text, onText }: { label: string; text: string; onText: (typed: string | undefined) => void }) {
  const [typed, setTyped] = useState(text);
  const end = () => {
    if (typed.trim() !== text) onText(typed.trim() === "" ? undefined : typed.trim());
  };
  return (
    <textarea
      className="clean-copy__field"
      aria-label={label}
      rows={Math.ceil(typed.length / 18) || 1}
      value={typed}
      autoComplete="off"
      onChange={({ target }) => setTyped(target.value)}
      onBlur={end}
      onKeyDown={(event) => {
        if (event.key !== "Enter") return;
        event.preventDefault();
        end();
      }}
    />
  );
}

function AddValue({ source, values, review }: Pick<ValuesProps, "source" | "values" | "review">) {
  const id = useId();
  const [text, setText] = useState("");
  const [kind, setKind] = useState<ModelKind>("Person");
  const [refusal, setRefusal] = useState<AddRefusal | null>(null);
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        const next = review.add(source, values, kind, text);
        setRefusal(next);
        if (next === null) setText("");
      }}
    >
      <div className="export-row">
        <label htmlFor={`${id}-text`}>Text to add</label>
        <input id={`${id}-text`} value={text} autoComplete="off" onChange={({ target }) => setText(target.value)} />
        <label htmlFor={`${id}-kind`}>Kind of the text</label>
        <select id={`${id}-kind`} className="rules-filter__select" value={kind} onChange={({ target }) => setKind(target.value as ModelKind)}>
          {MODEL_KINDS.map((one) => (
            <option key={one} value={one}>
              {KIND_TEXT[one]}
            </option>
          ))}
        </select>
        <button type="submit" className="small-button" disabled={text.trim() === ""}>
          Add to the list
        </button>
      </div>
      <p role="status">{refusal === null ? "" : ADD_TEXT[refusal]}</p>
    </form>
  );
}

// Line n of the copy is line n of the original, so both are in one row.
const Lines = memo(function Lines({ source: { text }, copy: { edits } }: { source: SourceText; copy: CleanCopy }) {
  const rows = useMemo(() => {
    let start = 0;
    return text.split("\n").map((line) => {
      const pieces = piecesOf(text, edits, start, start + line.length);
      start += line.length + 1;
      return pieces;
    });
  }, [text, edits]);
  return (
    <div className="clean-copy__lines" role="group" aria-label="The original beside the copy" tabIndex={0}>
      <div className="clean-copy__line clean-copy__line--head">
        <span>Line</span>
        <span>Original</span>
        <span>Clean copy</span>
      </div>
      {rows.map((pieces, index) => (
        <div key={index} className="clean-copy__line">
          <span className="clean-copy__number">{index + 1}</span>
          <span className="clean-copy__text" data-testid="original-line">
            {pieces.map(({ original, key }, at) => (key === undefined ? original : <mark key={at}>{original}</mark>))}
          </span>
          <span className="clean-copy__text" data-testid="copy-line">
            {pieces.map(({ text: made, key }, at) => (key === undefined || made === "" ? made : <mark key={at}>{made}</mark>))}
          </span>
        </div>
      ))}
    </div>
  );
});

function Leftovers({ source, values, leftovers, review }: { source: SourceText; values: readonly ReviewValue[]; leftovers: readonly Leftover[]; review: CleanCopyState }) {
  const id = useId();
  const small = new Map<string, string[]>();
  for (const { id: place, text, canGroup } of leftovers) if (canGroup) small.set(oneLine(text), [...(small.get(oneLine(text)) ?? []), place]);
  return (
    <>
      <h4 id={`${id}-title`} className="synthetic__label">
        Original text in the copy
      </h4>
      <p role="alert" className="compare__status compare__status--failed">
        {TEXT.blocked}
      </p>
      <div className="export-row">
        {[...small].map(
          ([text, places]) =>
            places.length > 2 && (
              <button key={text} type="button" className="small-button" onClick={() => review.allow(places)}>
                Keep all {places.length} places of {text}{text === text.toLowerCase() ? " in small letters" : ""}
              </button>
            ),
        )}
      </div>
      <ul aria-labelledby={`${id}-title`} className="synthetic__list">
        {leftovers.slice(0, MAX_ITEMS).map((one) => {
          const text = oneLine(one.text);
          const value = values.find(({ key }) => key === one.value);
          return (
            <li key={one.id}>
              <span>
                Line {one.line}: {one.inNew ? text : around(source.text, one.start, one.end)}
              </span>{" "}
              <span>
                &ldquo;{text}&rdquo; is in {value === undefined ? "a value" : oneLine(value.text)}. {one.inNew ? TEXT.inNew : one.isWord ? `${WHY_TEXT[one.why]} You decide for each place.` : ""}
              </span>{" "}
              {!one.inNew && (
                <button type="button" className="small-button" onClick={() => review.replaceAt(source, one)}>
                  Replace {text} in line {one.line}
                </button>
              )}{" "}
              {one.isWord && (
                <button type="button" className="small-button" onClick={() => review.allow([one.id])}>
                  Keep {text} in line {one.line}
                </button>
              )}
            </li>
          );
        })}
      </ul>
      {leftovers.length > MAX_ITEMS && <p>{plural(leftovers.length - MAX_ITEMS, "more place shows", "more places show")} after you decide about these.</p>}
    </>
  );
}

function KeptWords({ source, kept, review }: { source: SourceText; kept: readonly Leftover[]; review: CleanCopyState }) {
  const id = useId();
  return (
    <>
      <h4 id={`${id}-title`} className="synthetic__label">
        Places that you kept
      </h4>
      <p className="compare__note">You kept the text at {plural(kept.length, "place", "places")}. Each text is also a part of a value.</p>
      <ul aria-labelledby={`${id}-title`} className="synthetic__list clean-copy__scroll">
        {kept.map((one) => (
          <li key={one.id}>
            Line {one.line}: {around(source.text, one.start, one.end)}{" "}
            <button type="button" className="small-button" onClick={() => review.askAgain([one.id])}>
              Ask again about {oneLine(one.text)} in line {one.line}
            </button>
          </li>
        ))}
      </ul>
      <button type="button" className="small-button" onClick={() => review.askAgain(kept.map((one) => one.id))}>
        Ask again about each place
      </button>
    </>
  );
}

// Such as "Tom: line 1", or "Tom: lines 1, 4 (3 places)" when a line has two places.
function linesOf(source: SourceText, text: string, places: readonly { start: number }[]): string {
  return withLines(text, places.map(({ start }) => lineOf(source.text, start)));
}
function withLines(text: string, all: readonly number[]): string {
  const lines = [...new Set(all)];
  return `${oneLine(text)}: ${lines.length === 1 ? "line" : "lines"} ${lines.join(", ")}${all.length > lines.length ? ` (${all.length} places)` : ""}`;
}

// One item for each word and the value that the person kept, with each line. A limit on this list could hide a name.
function keptWordItems(words: readonly Leftover[], values: readonly ReviewValue[]): string[] {
  const groups = new Map<string, Leftover[]>();
  for (const word of words) {
    const key = JSON.stringify([oneLine(word.text), word.value]);
    const group = groups.get(key);
    if (group) group.push(word);
    else groups.set(key, [word]);
  }
  return [...groups.values()].map((group) => `${withLines(group[0]!.text, group.map(({ line }) => line))}. You kept ${oneLine(values.find(({ key }) => key === group[0]!.value)!.text)}.`);
}

type Point = { text: string; items?: readonly string[] };

function OpenPoints({ document, source, values, copy, decided, keptWords, review: { choices }, open }: OpenProps) {
  const id = useId();
  const points = useMemo(() => {
    const listOf = (all: readonly ReviewValue[]) => all.map(({ key, text }) => linesOf(source, text, decided.stays.get(key)!));
    // A longer value can replace each place of a value that the person keeps.
    const stays = values.filter((value) => !isReplaced(value, choices.get(value.key)) && decided.stays.get(value.key)!.length > 0);
    const dates = stays.filter(({ kind }) => kind === "Date");
    const others = stays.filter(({ kind }) => kind !== "Date");
    const places = values
      .filter((value) => isReplaced(value, choices.get(value.key)))
      .map((value) => ({ value, kept: decided.stays.get(value.key)!.filter(({ start }) => choices.get(value.key)?.kept?.has(start)) }))
      .filter(({ kept }) => kept.length > 0);
    const { comments, properties } = copy.removed;
    const all: (Point | false)[] = [
      ...open.parts.map((part) => ({ text: `The model did not check part ${part}. Only the forms that code knows are replaced there.` })),
      document.unread.length > 0 && { text: `Assist could not read ${plural(document.unread.length, "page", "pages")}: ${document.unread.map(({ page }) => page).join(", ")}. The copy has no text from there.` },
      open.quotes.length > 0 && { text: `${plural(open.quotes.length, "quote of the model is", "quotes of the model are")} not in the text. Look for a similar value, and add it to the list.`, items: open.quotes.map(oneLine) },
      open.images > 0 && { text: `Assist did not read ${plural(open.images, "image", "images")}. The copy leaves ${open.images === 1 ? "it" : "them"} out.` },
      (comments > 0 || properties) && { text: `The copy leaves out ${[...(comments > 0 ? [plural(comments, "comment", "comments")] : []), ...(properties ? ["the properties of the file"] : [])].join(" and ")}.` },
      others.length > 0 && { text: `${plural(others.length, "value stays as it is", "values stay as they are")}, because you refused the replacement.`, items: listOf(others) },
      places.length > 0 && { text: "You kept the original at these places.", items: places.map(({ value, kept }) => linesOf(source, value.text, kept)) },
      keptWords.length > 0 && {
        text: `${plural(keptWords.length, "place has", "places have")} a word of a value that you kept. To replace one, put the name in "Text to add" and add it to the list.`,
        items: keptWordItems(keptWords, values),
      },
      dates.length > 0 && { text: `${plural(dates.length, "date stays as it is", "dates stay as they are")}. If one is a date of birth, replace it in the list.`, items: listOf(dates) },
    ];
    return all.filter((point): point is Point => point !== false);
  }, [document, source, values, copy, decided, keptWords, choices, open]);
  if (points.length === 0) return null;
  return (
    <>
      <h4 id={`${id}-title`} className="synthetic__label">
        Look at this before you download
      </h4>
      <ul aria-labelledby={`${id}-title`} className="synthetic__list">
        {points.map(({ text, items }) => (
          <li key={text}>
            <span>{text}</span>
            {items !== undefined && (
              <ul className="synthetic__list clean-copy__scroll">
                {items.map((item, index) => (
                  <li key={index}>{item}</li>
                ))}
              </ul>
            )}
          </li>
        ))}
      </ul>
    </>
  );
}
