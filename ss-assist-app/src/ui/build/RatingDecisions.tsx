import type { RatingEdits, RatingRow } from "../../jobs/build/useRatingEdits";
import { NO_RATING } from "../../domain/build/ratings/left-texts";
import { EXAMPLE_IPT_RATE, NO_RATE } from "../../domain/build/ratings/review";
import { AboveChoices } from "./NoRateRows";
import { agreeText, editPlaceText, editValue, markedParts, RATING_TEXT, usesText, whenText } from "./rating-editor-words";

// "Go to the problem" of a build finds each thing here that blocks the import.
export const BLOCKS = { "data-rating-problem": "", tabIndex: -1 };

const Marked = ({ text, words }: { text: string; words: readonly string[] }) => markedParts(text, words).map((part, index) => (part.isMarked ? <mark key={index}>{part.text}</mark> : part.text));

// What only the person can decide. It comes before the prices and the tables: a change that a new read crosses, a missing IPT rate, a cell
// with no value, and a question of the checks.

export function RatingDecisions({ job, goTo }: { job: RatingEdits; goTo: (row: RatingRow) => void }) {
  const { review } = job;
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
      <ul className="rating-decisions__list">
        {covers.map(({ item, message }) => (
          <li key={`${item} ${message}`} {...BLOCKS}>
            <span>{job.say(message)}</span>
          </li>
        ))}
        {job.refused.map(({ item, cell, label }) => (
          <li key={`refused ${item} ${cell}`} {...BLOCKS}>
            <span>
              <strong>{label}</strong>: {RATING_TEXT.refused}
            </span>
            <button type="button" className="small-button" onClick={() => goTo({ item, cell })}>
              Go to {label}
            </button>
          </li>
        ))}
        {review.notEqual.map(({ label, item, cell }) => (
          <li key={`not equal ${item} ${cell} ${label}`} {...BLOCKS}>
            <span>
              <strong>{label}</strong>: {RATING_TEXT.notEqual}
            </span>
            {item !== undefined && cell !== undefined && (
              <button type="button" className="small-button" onClick={() => goTo({ item, cell })}>
                Go to {label}
              </button>
            )}
          </li>
        ))}
        {crossed.map((place) => {
          const { key, edit } = place;
          const own = "to" in edit ? editValue(edit, edit.to) : "";
          const name = editPlaceText(edit, itemOf(edit.item));
          if (place.state !== "spec-changed") {
            return (
              <li key={key} {...(place.state === "gone" ? BLOCKS : {})}>
                <span>{`Your change of ${name} goes${own === "" ? "" : `: ${own}`}. ${RATING_TEXT.noRow}`}</span>
                <button type="button" className="small-button" onClick={() => job.undo(key)}>
                  {RATING_TEXT.removeChange}
                </button>
              </li>
            );
          }
          const now = editValue(edit, place.now);
          return (
            <li key={key}>
              <span>
                {"cell" in edit && place.whenNow !== undefined
                  ? `${name}: this row was for ${whenText(edit.cell.when)}, and the specification now has it for ${whenText(place.whenNow)}. You have ${own}, and the specification has ${now}.`
                  : `${name}: you have ${own}, and the specification now has ${now}.`}
              </span>
              <button type="button" className="small-button" onClick={() => job.keep(key)}>
                Keep {own}
              </button>
              <button type="button" className="small-button" onClick={() => job.undo(key)}>
                Use {now}
              </button>
            </li>
          );
        })}
        {review.open.map(({ kind, item, label, reason, cell, does, blocks, bands, sums, texts, idle, agreeTo = reason }) => {
          return (
            <li key={`${kind} ${item} ${label} ${reason}`} {...(kind === "cell" || blocks ? BLOCKS : {})}>
              <span>
                <strong>{nameOf(item, label)}</strong>: {item === NO_RATING ? RATING_TEXT.noRating : idle !== undefined ? RATING_TEXT.idleLead(idle.length) : texts === undefined ? job.say(reason) : RATING_TEXT.leftTexts} {kind === "ipt" && RATING_TEXT.examplesIpt}
              </span>
              {item === NO_RATE && <AboveChoices job={job} />}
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
            </li>
          );
        })}
        {review.agreed.map(({ key, item, label, reason, does }) => (
          <li key={key}>
            <span>
              <strong>{nameOf(item, label)}</strong>: {job.say(reason)} You chose: {agreeText({ does }, itemOf(item)?.basis)}.
            </span>
            <button type="button" className="small-button" aria-label={`Ask again: ${nameOf(item, label)}`} onClick={() => job.undo(key)}>
              Ask again
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}
