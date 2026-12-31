import type { ExpectedPrice } from "./expected-price";
import type { RatingPrice } from "./price";

// The difference between the price of the built rating and the price from the rating items (slice 12 Part B Task 18).
//
// The engine rounds each loading, and the direct price rounds only the net of each cover. So the net of a cover can differ
// by one penny. The total then differs by one penny for each cover, and one for IPT. A larger difference is a fault.

const pennies = (text: string) => Math.round(Number(text) * 100);

// A premium of less than one penny can be on each side of 0.00, so one of the two prices of the items must agree.
export function priceDifferences(calculated: RatingPrice, expected: ExpectedPrice): string[] {
  const found = differencesOf(calculated, expected);
  return found.length > 0 && expected.otherSide !== undefined && differencesOf(calculated, { ...expected, ...expected.otherSide }).length === 0 ? [] : found;
}

function differencesOf(calculated: RatingPrice, expected: ExpectedPrice): string[] {
  const covers = Object.entries(expected.covers);
  const each = covers.length;
  // SchemeServe finds a risk group by its name with no case (prepare-set.ts).
  const groups = new Map(Object.entries(calculated.groups).map(([name, amount]) => [name.toLowerCase(), amount]));
  const lines: [string, string | undefined, string, number][] = [
    ...covers.map(([name, amount]): [string, string | undefined, string, number] => [name, groups.get(name.toLowerCase()), amount, 1]),
    ["Net premium", calculated.net, expected.net, each],
    ["IPT", calculated.ipt, expected.ipt, each],
    ["Policy fee", calculated.fee, expected.fee, 0],
    ["Total", calculated.total, expected.total, each + 1],
    ["Insurer commission", calculated.insurerCommission, expected.insurerCommission, each],
  ];
  return lines.flatMap(([label, got, want, allowed]) =>
    got !== undefined && Math.abs(pennies(got) - pennies(want)) <= allowed ? [] : [`${label}: the rating gives ${got ?? "nothing"}, and the specification gives ${want}.`],
  );
}
