import { memo, useId, useMemo, useState } from "react";
import { cleanDocx, cleanFileName } from "../../domain/privacy/clean-file";
import { MODEL_KINDS, type ModelKind, type PersonalValue } from "../../domain/privacy/find";
import { findLeftovers, type Leftover } from "../../domain/privacy/leftovers";
import { cleanCopy, isReplaced, piecesOf, readSource, reviewValues, type Choice, type CleanCopy, type ReviewValue, type SourceText } from "../../domain/privacy/replace";
import { DOCX_MIME } from "../../domain/office/docx";
import { downloadFile } from "../bundle/download";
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
  word: "This is also a normal word. You decide for each place.",
  inNew: "The new text in the list holds an original value. Give it another text.",
} as const;

const ADD_TEXT: Readonly<Record<AddRefusal, string>> = {
  missing: "The document does not have this text as whole words.",
  known: "The list already has this text.",
};

const KIND_TEXT: Readonly<Record<ModelKind, string>> = { Person: "Person", Company: "Company", Address: "Address", Other: "Other text" };
const BY_TEXT = { code: "Code", model: "Model", person: "You" } as const;

// One list shows this many items. The page says how many more there are.
const MAX_ITEMS = 50;
const oneLine = (text: string) => text.replace(/\s+/g, " ").trim();
const few = (texts: readonly string[]) => texts.slice(0, 5).map(oneLine).join("; ") + (texts.length > 5 ? `; and ${texts.length - 5} more` : "");

type Open = { parts: readonly string[]; quotes: readonly string[]; images: number };
type Props = { document: PersonalDocument; found: readonly PersonalValue[]; review: CleanCopyState; open: Open };
type OpenProps = Omit<Props, "found"> & { values: readonly ReviewValue[]; copy: CleanCopy };

export function CleanCopyReview({ document, found, review, open }: Props) {
  const id = useId();
  const { seed, choices, added, allowed } = review;
  const { browserInputKind } = document.input;
  const source = useMemo(() => readSource(document.text, browserInputKind === "pdf" || browserInputKind === "docx"), [document, browserInputKind]);
  const values = useMemo(() => {
    const ofSearch = reviewValues(found);
    const known = new Set(ofSearch.map(({ places }) => JSON.stringify(places)));
    return [...ofSearch, ...added.filter(({ places }) => !known.has(JSON.stringify(places)))];
  }, [found, added]);
  const copy = useMemo(() => cleanCopy(source, values, choices, seed), [source, values, choices, seed]);
  const leftovers = useMemo(() => findLeftovers(source, copy, values, choices), [source, copy, values, choices]);
  const blocked = leftovers.filter((one) => !(one.isWord && allowed.has(one.id)));
  const keptWords = leftovers.length - blocked.length;
  const isReady = blocked.length === 0 && copy.same.length === 0;
  const isSigned = review.isSigned(copy.text);
  const save = (extension: "md" | "docx") => {
    const date = new Date();
    if (extension === "md") downloadFile(cleanFileName(date, extension), new TextEncoder().encode(copy.text), "text/markdown");
    else downloadFile(cleanFileName(date, extension), cleanDocx(copy.text, date), DOCX_MIME);
  };
  return (
    <section aria-labelledby={`${id}-title`}>
      <h3 id={`${id}-title`} className="export-card__title">
        Clean copy
      </h3>
      <p>{TEXT.lead}</p>
      <p className="compare__note">{TEXT.read}</p>
      {values.some(({ kind }) => kind === "Date of birth") && <p className="synthetic__hint">{TEXT.birth}</p>}
      {values.length > 0 ? <Values source={source} values={values} copy={copy} review={review} /> : <p>Assist found no value.</p>}
      <AddValue source={source} values={values} review={review} />
      <Lines source={source} copy={copy} />
      {copy.same.map((keys) => (
        <p key={keys.join()} role="alert" className="compare__status compare__status--failed">
          These values have the same new text: {few(keys.map((key) => values.find((value) => value.key === key)!.text)).replaceAll("; ", ", ")}. Give each one its own text.
        </p>
      ))}
      {blocked.length > 0 && <Leftovers source={source} values={values} leftovers={blocked} review={review} />}
      {keptWords > 0 && <p className="compare__note">You kept {plural(keptWords, "place", "places")} with a normal word that is also a part of a value.</p>}
      <OpenPoints document={document} values={values} copy={copy} review={review} open={open} />
      <label>
        <input type="checkbox" checked={isSigned} onChange={(event) => review.sign(event.target.checked ? copy.text : null)} /> I read the whole copy, and I saw no personal data in it. A change of the copy removes this mark.
      </label>
      <div className="export-row">
        <button type="button" className="small-button" disabled={!isReady || !isSigned} onClick={() => save("md")}>
          Download Markdown
        </button>
        <button type="button" className="small-button" disabled={!isReady || !isSigned} onClick={() => save("docx")}>
          Download DOCX
        </button>
      </div>
      <p className="synthetic__hint">{TEXT.output}</p>
    </section>
  );
}

type ValuesProps = { source: SourceText; values: readonly ReviewValue[]; copy: CleanCopy; review: CleanCopyState };

function Values({ source, values, copy, review }: ValuesProps) {
  return (
    <div className="export-table">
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
            <ValueRow key={value.key} source={source} value={value} made={copy.newText.get(value.key)} choice={review.choices.get(value.key)} review={review} />
          ))}
        </tbody>
      </table>
    </div>
  );
}

type RowProps = { source: SourceText; value: ReviewValue; made: string | undefined; choice: Choice | undefined; review: CleanCopyState };

function ValueRow({ source, value, made, choice, review }: RowProps) {
  const [isShown, setIsShown] = useState(false);
  const { key, kind, by, places } = value;
  const text = oneLine(value.text);
  const isOn = isReplaced(value, choice);
  const { choose } = review;
  return (
    <tr>
      <td>{kind}</td>
      <td>{value.text}</td>
      <td>{places.length}</td>
      <td>{BY_TEXT[by]}</td>
      <td>{isOn && made !== undefined ? <NewText key={made} label={`New text of ${text}`} text={made} onText={(typed) => choose(key, (old) => ({ ...old, typed }))} /> : "Stays as it is"}</td>
      <td>
        <div className="export-row">
          <button type="button" className="small-button" onClick={() => choose(key, (old) => ({ ...old, action: isOn ? "keep" : "replace" }))}>
            {isOn ? `Keep the original of ${text}` : `Replace ${text}`}
          </button>
          {by === "person" && (
            <button type="button" className="small-button" onClick={() => review.removeAdded(key)}>
              Remove {text} from the list
            </button>
          )}
          {isOn && (
            <button type="button" className="small-button" aria-expanded={isShown} onClick={() => setIsShown(!isShown)}>
              {isShown ? "Hide" : "Show"} the places of {text}
            </button>
          )}
        </div>
        {isOn && isShown && (
          <ul className="clean-copy__places">
            {places.map(({ start, end }) => (
              <li key={start}>
                <label>
                  <input
                    type="checkbox"
                    aria-label={`Replace ${text} in line ${lineOf(source.text, start)}`}
                    checked={!choice?.kept?.has(start)}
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
              </li>
            ))}
          </ul>
        )}
      </td>
    </tr>
  );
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
  return <input className="clean-copy__field" aria-label={label} value={typed} autoComplete="off" onChange={({ target }) => setTyped(target.value)} onBlur={end} onKeyDown={(event) => event.key === "Enter" && end()} />;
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
  for (const { id: place, text, isWord, isSmall } of leftovers) if (isWord && isSmall) small.set(oneLine(text), [...(small.get(oneLine(text)) ?? []), place]);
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
                Keep all {places.length} places of {text} in small letters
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
                &ldquo;{text}&rdquo; is in {value === undefined ? "a value" : oneLine(value.text)}. {one.inNew ? TEXT.inNew : one.isWord ? TEXT.word : ""}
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

function OpenPoints({ document, values, copy, review: { choices }, open }: OpenProps) {
  const id = useId();
  const stays = values.filter((value) => !isReplaced(value, choices.get(value.key)));
  const dates = stays.filter(({ kind }) => kind === "Date").map(({ text }) => text);
  const others = stays.filter(({ kind }) => kind !== "Date").map(({ text }) => text);
  const places = values.reduce((sum, value) => sum + (stays.includes(value) ? 0 : (choices.get(value.key)?.kept?.size ?? 0)), 0);
  const { comments, properties } = copy.removed;
  const points = [
    ...open.parts.map((part) => `The model did not check part ${part}. Only the forms that code knows are replaced there.`),
    ...(document.unread.length > 0 ? [`Assist could not read ${plural(document.unread.length, "page", "pages")}: ${document.unread.map(({ page }) => page).join(", ")}. The copy has no text from there.`] : []),
    ...(open.quotes.length > 0 ? [`${plural(open.quotes.length, "quote of the model is", "quotes of the model are")} not in the text: ${few(open.quotes)}. Look for a similar value, and add it to the list.`] : []),
    ...(open.images > 0 ? [`Assist did not read ${plural(open.images, "image", "images")}. The copy leaves ${open.images === 1 ? "it" : "them"} out.`] : []),
    ...(comments > 0 || properties ? [`The copy leaves out ${[...(comments > 0 ? [plural(comments, "comment", "comments")] : []), ...(properties ? ["the properties of the file"] : [])].join(" and ")}.`] : []),
    ...(dates.length > 0 ? [`${plural(dates.length, "date stays as it is", "dates stay as they are")}: ${few(dates)}. If one is a date of birth, replace it in the list.`] : []),
    ...(others.length > 0 ? [`${plural(others.length, "other value stays as it is", "other values stay as they are")}: ${few(others)}.`] : []),
    ...(places > 0 ? [`You kept the original at ${plural(places, "place", "places")} of a value.`] : []),
  ];
  if (points.length === 0) return null;
  return (
    <>
      <h4 id={`${id}-title`} className="synthetic__label">
        Look at this before you download
      </h4>
      <ul aria-labelledby={`${id}-title`} className="synthetic__list">
        {points.map((point) => (
          <li key={point}>{point}</li>
        ))}
      </ul>
    </>
  );
}
