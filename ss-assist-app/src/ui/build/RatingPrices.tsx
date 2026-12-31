import { EXAMPLE_IPT_RATE, type ExampleView, type PriceView } from "../../domain/build/ratings/review";
import { ROW_CASE } from "../../jobs/build/useRatingEdits";
import { absentText, priceText, pounds, RATING_TEXT, signedPounds } from "./rating-editor-words";

// The example prices of the rating editor. They stay in view while the person edits.

type Say = (message: string) => string;

function Now({ price, say }: { price: PriceView; say: Say }) {
  const notes = "amounts" in price ? [...(price.text === null ? [] : [price.text]), ...(price.kind === "part" ? price.reasons : []), ...price.notes] : price.reasons;
  return (
    <>
      <strong>{priceText(price)}</strong>
      {"amounts" in price && (
        <span className="rating-prices__detail">
          Premium {pounds(price.amounts.net)}, IPT {pounds(price.amounts.ipt)}, fee {pounds(price.amounts.fee)}, commission {pounds(price.amounts.insurerCommission)}
        </span>
      )}
      {notes.map((note) => (
        <span key={note} className="rating-prices__detail">
          {say(note)}
        </span>
      ))}
    </>
  );
}

type PriceRow = { id: string; name: string; before: PriceView; now: PriceView; change: string | null };

export function PriceTable({ rows, say }: { rows: readonly PriceRow[]; say: Say }) {
  return (
    <div className="export-table">
      <table>
        <thead>
          <tr>
            <th scope="col">Case</th>
            <th scope="col" className="export-table__number">
              Specification
            </th>
            <th scope="col" className="export-table__number">
              Now
            </th>
            <th scope="col" className="export-table__number">
              Change
            </th>
          </tr>
        </thead>
        <tbody>
          {rows.map(({ id, name, before, now, change }) => (
            <tr key={id}>
              <th scope="row">{name}</th>
              <td className="export-table__number">{priceText(before)}</td>
              <td data-column="now" className="export-table__number">
                <Now price={now} say={say} />
              </td>
              <td className="export-table__number">{change === null ? "" : signedPounds(change)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

type Props = { examples: readonly ExampleView[]; usesDefaultIpt: boolean; hasChanges: boolean; absent: number; say: Say };

const nameOf = ({ id, label }: ExampleView) => (id === ROW_CASE ? `The row ${label}` : label);

// absent: the number of the parts that the rating does not have.
export function RatingPrices({ examples, usesDefaultIpt, hasChanges, absent, say }: Props) {
  // A screen reader hears the example of the changed row, or the first example that changed.
  const told = hasChanges ? (examples.find(({ id }) => id === ROW_CASE) ?? examples.find(({ change }) => change !== null && Number(change) !== 0)) : undefined;
  return (
    <section className="export-card rating-prices" aria-label={RATING_TEXT.prices}>
      <div className="export-card__head">
        <h3 className="export-card__title">{RATING_TEXT.prices}</h3>
        <span className="mapping-pill mapping-pill--quiet">{RATING_TEXT.calculated}</span>
        {usesDefaultIpt && <span className="compare__note">{`IPT is open. These prices assume ${EXAMPLE_IPT_RATE}%.`}</span>}
      </div>
      <PriceTable rows={examples.map((one) => ({ ...one, name: nameOf(one) }))} say={say} />
      <p role="status" className="visually-hidden">
        {told === undefined ? "" : `${nameOf(told)}: ${priceText(told.now)}${told.change === null ? "" : `, ${signedPounds(told.change)}`}`}
      </p>
      {absent > 0 && <p className="compare__note">{absentText(absent)}</p>}
      <p className="compare__note">{RATING_TEXT.pricesNote}</p>
    </section>
  );
}
