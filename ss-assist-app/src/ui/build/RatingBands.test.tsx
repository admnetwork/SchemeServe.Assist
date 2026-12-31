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
    "- Ticket income: £3.00 for each £1,000 up to £20,000 plus £1.00 for each £1,000 over £20,000",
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

// The limits of slices can be for each property or for the total of all properties, and the two answers give two prices.
const slices = withTax(
  school(
    (items, id) =>
      items.map((one) =>
        one.label !== "Stables"
          ? one
          : rate("Stables", "rate-per-1000", "", "3.00", {
              factors: [{ question: "Yard_StableSI", fact: "The value" }],
              cells: [givenCell(id("- The stables"), "First", "3.00", [{ answers: null, from: null, to: "20000" }]), givenCell(id("- The stables"), "Above", "1.00", [{ answers: null, from: "20000.01", to: null }])],
            }),
      ),
    undefined,
    undefined,
    undefined,
    (text) => text.replace("- The stables: £2.00 for each £1,000 of the value", "- The stables: £3.00 for each £1,000 of the first £20,000, and £1.00 for each £1,000 above that"),
  ).spec,
);
const Slices = () => <RatingEditor job={useRatingEdits({ read: slices, set })} />;

it("asks what the limits of slices are for, and takes each answer back", () => {
  render(<Slices />);
  const question = /Are these limits for each property, or for the total of all properties\?/;
  expect(decisions().getByText(question)).toBeTruthy();
  fireEvent.click(decisions().getByRole("button", { name: "Each property" }));
  expect(decisions().queryByText(question)).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Ask again what the limits of Stables are for" }));
  fireEvent.click(decisions().getByRole("button", { name: "The total of all properties" }));
  expect(screen.queryByText(question)).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Put Stables back" }));
  expect(decisions().getByText(question)).toBeTruthy();
});

it.each([["the bands", Page, "Tickets", /only for the part in the band\?/], ["the limits", Slices, "Stables", /for the total of all properties\?/]] as const)("can refer each case with the cover for %s", (_, Own, name, question) => {
  render(<Own />);
  fireEvent.click(decisions().getByRole("button", { name: "Refer each case with this cover" }));
  expect(screen.queryByText(question)).toBeNull();
  expect(screen.getByRole("heading", { name: RATING_TEXT.referrals }).parentElement!.textContent).toContain(name);
  expect(screen.queryByText(/No rate item gives the price/)).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: `Put ${name} back` }));
  expect(decisions().getByText(question)).toBeTruthy();
});

// The same slices for one type of quote only. A new policy has its own rate.
const RULES = { levels: [7] };
const ofNew = (item: (typeof slices.items)[number]) => (item.bands?.sum === undefined ? item : { ...item, id: "new", bands: { ...item.bands, sum: { ...item.bands.sum, of: "each" as const } } });
it.each([
  ["renewal", "Refer each renewal with this cover"],
  ["adjustment", "Refer each adjustment with this cover"],
  ["renewal", "The total of all properties"],
  ["adjustment", "The total of all properties"],
] as const)("refers each %s with the button: %s", (type, button) => {
  const own = { ...slices, items: slices.items.flatMap((item) => (item.label === "Stables" ? [structuredClone(ofNew(item)), { ...item, appliesTo: type }] : [item])) };
  const Own = () => <RatingEditor job={useRatingEdits({ read: own, set, rules: RULES })} />;
  render(<Own />);
  expect(decisions().queryByRole("button", { name: "Refer each case with this cover" })).toBeNull();
  fireEvent.click(decisions().getByRole("button", { name: button }));
  expect(screen.queryByText(/for the total of all properties\?/)).toBeNull();
  const boxes = within(screen.getByRole("heading", { name: RATING_TEXT.referrals }).parentElement!).getAllByRole<HTMLInputElement>("checkbox");
  expect(boxes.map((box) => [box.closest("fieldset")?.querySelector("legend")?.textContent, box.getAttribute("aria-label"), box.checked])).toEqual([["Stables", "First", true], ["Stables", "Above", true]]);
});
