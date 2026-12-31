import { fixed, partOf, percentOf, roundTo, show } from "./fixed-point";
import type { RatingSpec } from "./items";
import { OTHER_TYPES } from "./quote-types";
import { totalChange, type PriceView } from "./review";

// The example prices of an adjustment and a renewal (slice 12 Part B Task 26).
//
// For an adjustment, the rating gives the price of the full term. SchemeServe itself takes the difference with the price before, and the
// part for the days that remain (CaseRecordCreationService.cs:756-780, Endorsement.GetProRataValue of the engine). The fee is whole, and IPT
// is on the difference. SchemeServe rounds each charge apart, so its price can differ by a penny.

export type OtherType = (typeof OTHER_TYPES)[number];
export type OtherView = { type: OtherType; label: string; before: PriceView; now: PriceView; change: string | null };
export type OtherPrices = { iptRate: string } & Record<OtherType, readonly PriceView[]>;

const toNumber = (amount: string) => fixed(amount) ?? 0n;

// The premium of a change with half of the term left. first and second are the prices of the full term.
function halfTerm(first: PriceView, second: PriceView, iptRate: string): PriceView {
  if (!("amounts" in first)) return first;
  if (!("amounts" in second)) return second;
  const net = roundTo(partOf(toNumber(second.amounts.net) - toNumber(first.amounts.net), 1n, 2n), 2);
  const commission = roundTo(partOf(toNumber(second.amounts.insurerCommission) - toNumber(first.amounts.insurerCommission), 1n, 2n), 2);
  const ipt = roundTo(percentOf(net, toNumber(iptRate)), 2);
  const fee = toNumber(second.amounts.fee);
  return { ...second, amounts: { net: show(net, 2), ipt: show(ipt, 2), fee: second.amounts.fee, total: show(net + ipt + fee, 2), insurerCommission: show(commission, 2) } };
}

export function otherViews({ covers }: RatingSpec, before: OtherPrices, now: OtherPrices): OtherView[] {
  const names = covers.slice(1).map(({ name }) => name);
  const view = (type: OtherType, label: string, price: (prices: OtherPrices) => PriceView | undefined): OtherView[] => {
    const [old, next] = [price(before), price(now)];
    return old === undefined || next === undefined ? [] : [{ type, label, before: old, now: next, change: totalChange(old, next) }];
  };
  // With one cover, the example of an adjustment has nothing to add.
  const adjustment = ({ adjustment: [first, second], iptRate }: OtherPrices) => (names.length === 0 || first === undefined || second === undefined ? undefined : halfTerm(first, second, iptRate));
  return [
    ...view("adjustment", `Adjustment: a policy for ${covers[0]?.name ?? ""} gets ${new Intl.ListFormat("en-GB").format(names)} too, with half of the year left`, adjustment),
    ...view("renewal", names.length === 0 ? "Renewal: one property" : "Renewal: one property, each cover", ({ renewal }) => renewal[1] ?? renewal[0]),
  ];
}
