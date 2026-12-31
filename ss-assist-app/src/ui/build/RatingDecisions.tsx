import { useEffect, useRef, type MouseEvent, type ReactNode } from "react";
import type { RatingEdits, RatingRow } from "../../jobs/build/useRatingEdits";
import { NO_RATING } from "../../domain/build/ratings/left-texts";
import { amountLine, AMOUNTS_QUESTION } from "../../domain/build/ratings/rate-base";
import { EXAMPLE_IPT_RATE, NO_RATE, type OpenQuestion } from "../../domain/build/ratings/review";
import { AboveChoices } from "./NoRateRows";
import { RatingAmounts } from "./RatingAmounts";
import { More } from "./RatingMore";
import { agreeText, editPlaceText, editValue, markedParts, RATING_TEXT, usesText, whenText } from "./rating-editor-words";

// "Go to the problem" of a build finds each thing here that blocks the import.
export const BLOCKS = { "data-rating-problem": "", tabIndex: -1 };

const Marked = ({ text, words }: { text: string; words: readonly string[] }) => markedParts(text, words).map((part, index) => (part.isMarked ? <mark key={index}>{part.text}</mark> : part.text));

type RowState = "blocks" | "open" | "answered";
const TONES: Record<RowState, string> = { blocks: "unresolved", open: "choice", answered: "matched" };

// One decision: its text with its state, what it is about, and then its buttons in one row. goesTo: "Go to the problem" stops at it.
// id: the same before and after an answer, so the focus finds the row again.
function Row({ id, state, goesTo = false, text, actions, children }: { id?: string; state: RowState; goesTo?: boolean; text: ReactNode; actions?: ReactNode; children?: ReactNode }) {
  return (
    <li className={`mapping-row mapping-row--${TONES[state]}`} data-decision={id ?? ""} {...(goesTo ? BLOCKS : { tabIndex: -1 })}>
      <div className="rating-decisions__head">
        <span>{text}</span>
        <span className={`mapping-pill mapping-pill--${TONES[state]}`}>{RATING_TEXT.rowStates[state]}</span>
      </div>
      {children}
      {actions !== undefined && <div className="rating-switch__buttons">{actions}</div>}
    </li>
  );
}

const rowsOf = (list: HTMLElement | null) => [...(list?.querySelectorAll<HTMLElement>("[data-decision]") ?? [])];

// An answer removes the button that the person pressed. The focus then goes to the new button of the same row. When the row has no button,
// or the row is gone, it goes to the row in that place.
function useFocusAfterAnswer() {
  const list = useRef<HTMLUListElement>(null);
  const pressed = useRef<{ button: Element; id: string; index: number } | null>(null);
  useEffect(() => {
    const last = pressed.current;
    if (last === null) return;
    if (last.button.isConnected) {
      if (document.activeElement !== last.button) pressed.current = null;
      return;
    }
    pressed.current = null;
    // The person or "Go to" already moved the focus.
    if (document.activeElement !== null && document.activeElement !== document.body) return;
    const rows = rowsOf(list.current);
    const same = last.id === "" ? undefined : rows.find((row) => row.dataset.decision === last.id);
    (same?.querySelector<HTMLElement>(":scope > .rating-switch__buttons button") ?? same ?? rows[Math.min(last.index, rows.length - 1)])?.focus();
  });
  const onClickCapture = ({ target }: MouseEvent) => {
    const button = (target as Element).closest("button");
    const row = button?.closest<HTMLElement>("[data-decision]");
    if (button && row) pressed.current = { button, id: row.dataset.decision ?? "", index: rowsOf(list.current).indexOf(row) };
  };
  return { ref: list, onClickCapture };
}

// The text of the amounts changes with each correction, and its row stays the same one.
const decisionId = ({ item, label, reason, amounts }: Pick<OpenQuestion, "item" | "label" | "reason" | "amounts">) => (amounts === undefined ? `${item} ${label} ${reason}` : item);

// What only the person can decide. It comes before the prices and the tables: a change that a new read crosses, a missing IPT rate, a cell
// with no value, and a question of the checks.

export function RatingDecisions({ job, goTo }: { job: RatingEdits; goTo: (row: RatingRow) => void }) {
  const { review } = job;
  const focus = useFocusAfterAnswer();
  const itemOf = (id: string) => review.shown.items.find((item) => item.id === id);
  const crossed = review.places.filter(({ state }) => state !== "applied");
  const reasons = review.rating.ok || review.faults.length > 0 ? [] : review.rating.reasons;
  // A fault of a cover has no table of its own.
  const covers = review.faults.filter(({ item }) => itemOf(item) === undefined);
  const nameOf = (item: string, label: string) => {
    const place = itemOf(item)?.label;
    return place === undefined || place === label ? label : `${place}, ${label}`;
  };
  if (crossed.length + review.open.length + review.agreed.length + reasons.length + covers.length + review.notEqual.length + job.refused.length === 0) return null;
  return (
    <section className="export-card rating-decisions" aria-label={RATING_TEXT.decisions}>
      <h3 className="export-card__title">{RATING_TEXT.decisions}</h3>
      {reasons.length > 0 && (
        <p className="error" role="alert" {...BLOCKS}>
          {RATING_TEXT.notBuilt} {reasons.map(job.say).join(" ")}
        </p>
      )}
      <ul className="rating-decisions__list" {...focus}>
        {covers.map(({ item, message }) => (
          <Row key={`${item} ${message}`} state="blocks" goesTo text={job.say(message)} />
        ))}
        {job.refused.map(({ item, cell, label }) => (
          <Row
            key={`refused ${item} ${cell}`}
            state="blocks"
            goesTo
            text={
              <>
                <strong>{label}</strong>: {RATING_TEXT.refused}
              </>
            }
            actions={
              <button type="button" className="small-button" onClick={() => goTo({ item, cell })}>
                Go to {label}
              </button>
            }
          />
        ))}
        {review.notEqual.map(({ label, item, cell }) => (
          <Row
            key={`not equal ${item} ${cell} ${label}`}
            state="blocks"
            goesTo
            text={
              <>
                <strong>{label}</strong>: {RATING_TEXT.notEqual}
              </>
            }
            actions={
              item !== undefined && cell !== undefined ? (
                <button type="button" className="small-button" onClick={() => goTo({ item, cell })}>
                  Go to {label}
                </button>
              ) : undefined
            }
          />
        ))}
        {crossed.map((place) => {
          const { key, edit } = place;
          const own = "to" in edit ? editValue(edit, edit.to, job.textOf) : "";
          const name = editPlaceText(edit, itemOf(edit.item));
          if (place.state !== "spec-changed") {
            return (
              <Row
                key={key}
                state={place.state === "gone" ? "blocks" : "open"}
                goesTo={place.state === "gone"}
                text={`Your change of ${name} goes${own === "" ? "" : `: ${own}`}. ${RATING_TEXT.noRow}`}
                actions={
                  <button type="button" className="small-button" onClick={() => job.undo(key)}>
                    {RATING_TEXT.removeChange}
                  </button>
                }
              />
            );
          }
          const now = editValue(edit, place.now, job.textOf);
          return (
            <Row
              key={key}
              // A change of the answers of the row stops the import (hand-over-ratings.ts).
              state={place.whenNow === undefined ? "open" : "blocks"}
              goesTo={place.whenNow !== undefined}
              text={
                "cell" in edit && place.whenNow !== undefined
                  ? `${name}: this row was for ${whenText(edit.cell.when)}, and the specification now has it for ${whenText(place.whenNow)}. You have ${own}, and the specification has ${now}.`
                  : `${name}: you have ${own}, and the specification now has ${now}.`
              }
              actions={
                <>
                  <button type="button" className="small-button" onClick={() => job.keep(key)}>
                    Keep {own}
                  </button>
                  <button type="button" className="small-button" onClick={() => job.undo(key)}>
                    Use {now}
                  </button>
                </>
              }
            />
          );
        })}
        {review.open.map(({ kind, item, label, reason, cell, does, blocks, bands, sums, texts, idle, amounts, agreeTo = reason }) => {
          return (
            <Row
              key={decisionId({ item, label, reason, amounts })}
              id={decisionId({ item, label, reason, amounts })}
              state={kind === "cell" || blocks ? "blocks" : "open"}
              goesTo={kind === "cell" || blocks === true}
              text={
                <>
                  <strong>{nameOf(item, label)}</strong>: {item === NO_RATING ? RATING_TEXT.noRating : idle !== undefined ? RATING_TEXT.idleLead(idle.length) : amounts !== undefined ? AMOUNTS_QUESTION : texts === undefined ? job.say(reason) : RATING_TEXT.leftTexts} {kind === "ipt" && RATING_TEXT.examplesIpt}
                </>
              }
              actions={
                <>
                  {kind === "ipt" && cell !== undefined && (
                    <button type="button" className="primary-button primary-button--small" onClick={() => void job.typeResult(item, cell, EXAMPLE_IPT_RATE)}>
                      {RATING_TEXT.useIpt}
                    </button>
                  )}
                  {cell !== undefined && (
                    <button type="button" className="small-button" onClick={() => goTo({ item, cell })}>
                      Go to {label}
                    </button>
                  )}
                  {bands && (
                    <>
                      <button type="button" className="small-button" onClick={() => job.setBands(item, "full")}>
                        {does}
                      </button>
                      <button type="button" className="small-button" onClick={() => job.setBands(item, "slices")}>
                        {RATING_TEXT.usePart}
                      </button>
                    </>
                  )}
                  {sums && (
                    <>
                      <button type="button" className="small-button" onClick={() => job.setSumOf(sums, "each")}>
                        {does}
                      </button>
                      <button type="button" className="small-button" onClick={() => job.setSumOf(sums, "total")}>
                        {RATING_TEXT.sumOfTotal}
                      </button>
                    </>
                  )}
                  {(bands || sums) && (
                    <button type="button" className="small-button" onClick={() => job.referCover(sums ?? [item])}>
                      {RATING_TEXT.referCover(itemOf(sums?.[0] ?? item)?.appliesTo)}
                    </button>
                  )}
                  {kind === "check" && !bands && !sums && (
                    <button type="button" className="small-button" onClick={() => job.agree(item, agreeTo, label)}>
                      {agreeText({ does }, itemOf(item)?.basis)}
                    </button>
                  )}
                </>
              }
            >
              {item === NO_RATE && <AboveChoices job={job} />}
              {amounts && <RatingAmounts job={job} rows={amounts} label={label} />}
              {idle && (
                <ul className="rating-decisions__texts" aria-label={label}>
                  {idle.map((one) => (
                    <li key={one.key}>
                      <span>
                        <strong>{one.label}</strong>: "{one.text}". {job.say(one.reason)}
                      </span>{" "}
                      <button type="button" className="small-button" aria-label={`${RATING_TEXT.hasPrice}: ${one.text}`} onClick={() => job.setSettings({ textsWithPrice: [...job.settings.textsWithPrice, one.key] })}>
                        {RATING_TEXT.hasPrice}
                      </button>
                    </li>
                  ))}
                </ul>
              )}
              {texts?.some(({ isPlain }) => !isPlain) && (
                <ul className="rating-decisions__texts" aria-label={label}>
                  {texts.filter(({ isPlain }) => !isPlain).map((one) => (
                    <li key={`${one.item} ${one.text}`}>
                      <span>
                        <strong>{one.label}</strong>: {one.table !== undefined ? <Marked text={one.text} words={one.words} /> : one.notes === undefined ? <>"<Marked text={one.text} words={one.words} />"</> : "the notes of the table"}{one.section === "" ? "" : ` (${one.section})`}{one.notes === undefined && one.table === undefined && `. ${itemOf(one.item) === undefined ? RATING_TEXT.noItemText : usesText(itemOf(one.item), one.cells)}`}{one.note !== undefined && ` ${one.note}`}
                      </span>{" "}
                      {itemOf(one.item) !== undefined && (
                        <button type="button" className="small-button" onClick={() => goTo({ item: one.item, cell: 0 })}>
                          Go to {one.label}
                        </button>
                      )}
                      {one.notes !== undefined && (
                        <ul className="rating-decisions__notes" aria-label={`Notes of ${one.label}`}>
                          {one.notes.map(({ row, note, cells }) => (
                            <li key={`${row} ${note}`}>
                              <span>
                                {row}: <Marked text={note} words={one.words} />. {usesText(itemOf(one.item), cells)}
                              </span>
                            </li>
                          ))}
                        </ul>
                      )}
                    </li>
                  ))}
                </ul>
              )}
              {texts?.some(({ isPlain }) => isPlain) && (
                <div className="rating-decisions__plain">
                  <span>{RATING_TEXT.plainTexts}</span>
                  <ul aria-label={RATING_TEXT.plainTexts}>
                    {texts.filter(({ isPlain }) => isPlain).map((one, index) => (
                      <li key={`${index} ${one.text}`}>
                        {one.label}: "{one.text}"
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </Row>
          );
        })}
        {review.agreed.map(({ key, item, label, reason, does, idle, amounts }) => (
          <Row
            key={key}
            id={decisionId({ item, label, reason, amounts })}
            state="answered"
            text={
              <>
                <strong>{nameOf(item, label)}</strong>
                {idle === undefined && amounts === undefined ? `: ${job.say(reason)}` : ` (${(idle ?? amounts ?? []).length}):`} You chose: {agreeText({ does }, itemOf(item)?.basis)}.
              </>
            }
            actions={
              <button type="button" className="small-button" aria-label={`Ask again: ${nameOf(item, label)}`} onClick={() => job.undo(key)}>
                Ask again
              </button>
            }
          >
            {amounts !== undefined && (
              <More label={RATING_TEXT.showAmounts}>
                <ul className="rating-decisions__notes">
                  {amounts.map((row) => (
                    <li key={row.key}>{amountLine(row)}</li>
                  ))}
                </ul>
              </More>
            )}
            {/* The person read these texts and answered, so the list is closed. */}
            {idle !== undefined && (
              <More label={RATING_TEXT.showTexts}>
                <ul className="rating-decisions__notes">
                  {idle.map((one) => (
                    <li key={one.key}>
                      <strong>{one.label}</strong>: "{one.text}". {job.say(one.reason)}
                    </li>
                  ))}
                </ul>
              </More>
            )}
          </Row>
        ))}
      </ul>
    </section>
  );
}
