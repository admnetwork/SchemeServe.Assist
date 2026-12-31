// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";
import { givenCell } from "../../../test/rating-read";
import { rate, school, set } from "../../../test/rating-school";
import { withTax } from "../../domain/build/ratings/review";
import { useRatingEdits } from "../../jobs/build/useRatingEdits";
import { RATING_TEXT } from "./rating-editor-words";
import { RatingEditor } from "./RatingEditor";

afterEach(cleanup);

// The rate of a band can be on the full sum, or only on the part in the band. The person answers when the specification does not say it.
const read = withTax(
  school(
    (items, id) =>
      items.map((one) =>
        one.label !== "Tickets"
          ? one
          : rate("Tickets", "rate-per-1000", id("- Ticket"), "3.00", {
              factors: [{ question: "TicketSales", fact: "The sales" }],
              cells: [givenCell(id("- Ticket"), "Low", "3.00", [{ answers: null, from: null, to: "20000" }]), givenCell(id("- Ticket"), "High", "1.00", [{ answers: null, from: "20000.01", to: null }])],
            }),
      ),
    "- Ticket income: £3.00 for each £1,000 up to £20,000 plus £1.00 for each additional £1,000 over £20,000",
  ).spec,
);
const Page = () => <RatingEditor job={useRatingEdits({ read, set })} />;
const decisions = () => within(screen.getByRole("region", { name: RATING_TEXT.decisions }));
const radio = (name: string) => within(screen.getByRole("group", { name: "What the rates of Tickets are on" })).getByRole<HTMLInputElement>("radio", { name });

it("asks what the rate of a band is on, and takes each answer", () => {
  render(<Page />);
  expect(decisions().getByText(/only for the part in the band\?/)).toBeTruthy();
  expect([radio("The full sum").checked, radio("The part of the sum in the band").checked]).toEqual([false, false]);
  fireEvent.click(decisions().getByRole("button", { name: "Use the part in each band" }));
  expect(decisions().queryByText(/only for the part in the band\?/)).toBeNull();
  expect(radio("The part of the sum in the band").checked).toBe(true);
  fireEvent.click(radio("The full sum"));
  expect(radio("The full sum").checked).toBe(true);
  fireEvent.click(screen.getByRole("button", { name: "Ask again what the rates of Tickets are on" }));
  expect(decisions().getByRole("button", { name: "Use the full sum" })).toBeTruthy();
});
