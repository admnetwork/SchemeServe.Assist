import type { ExpectedPrice } from "./expected-price";

// What the review says about a price (slice 12 Part B). A case that only refers has no price. SchemeServe can still show the
// policy fee and its IPT for it, so the review shows no amount when kind is "none".
//
// - part: a cover of a property has no rate, so the amounts leave it out.
// - text: null when there is nothing to say. reasons: the cells that text is about.
// - notes: what the price does not say by itself, such as a number above the last band.
// - notBuilt: what the rating does not have. The review shows it beside each price, because the price can be too low.
export type PriceState = { kind: "price" | "part" | "none"; text: string | null; reasons: string[]; notes: string[]; notBuilt: string[] };

export function priceState({ net, refers, noPrice, open, notes, notBuilt }: Pick<ExpectedPrice, "net" | "refers" | "noPrice" | "open" | "notes" | "notBuilt">): PriceState {
  const reasons = [...noPrice, ...open];
  if (Number(net) === 0) {
    const text = noPrice.length > 0 ? "Refers, no price." : open.length > 0 ? "No price. A rate or a sum insured is missing." : "No price. The premium is 0.00.";
    return { kind: "none", text, reasons, notes, notBuilt };
  }
  if (noPrice.length > 0) return { kind: "part", text: "Refers. The price leaves out a part of the case.", reasons, notes, notBuilt };
  if (open.length > 0) return { kind: "part", text: "The price leaves out a part of the case, because a rate or a sum insured is missing.", reasons, notes, notBuilt };
  return refers.length > 0 ? { kind: "price", text: "Refers.", reasons: refers, notes, notBuilt } : { kind: "price", text: null, reasons: [], notes, notBuilt };
}
