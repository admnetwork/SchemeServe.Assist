import type { ExpectedPrice } from "./expected-price";
import type { ExampleCase } from "./example-cases";
import type { UnpricedCover } from "./unpriced";

// What an example price does not say by itself (slice 12 Part B Task 24). A low price can come from the smallest premium of the policy, and an
// example of "each cover" has only the covers with a price. Without a word, both look like a complete price.

const pence = (amount: string) => Math.round(Number(amount) * 100);
const pounds = (amount: number) => `£${(amount / 100).toLocaleString("en-GB", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

export function minimumNote({ covers, net }: Pick<ExpectedPrice, "covers" | "net">): string[] {
  const sum = Object.values(covers).reduce((total, amount) => total + pence(amount), 0);
  // One penny for each cover can come from the rounding.
  return sum > 0 && pence(net) - sum > Object.keys(covers).length ? [`The covers come to ${pounds(sum)}. The price has the smallest premium of the policy, ${pounds(pence(net))}.`] : [];
}

const EACH_COVER: readonly ExampleCase["id"][] = ["each-cover", "loadings", "loadings-discount"];
const list = new Intl.ListFormat("en-GB");

// hasCover: the case has the cover, and its price then says so.
export function leftOutNote({ id, priced }: ExampleCase, unpriced: readonly UnpricedCover[], hasCover: (cover: UnpricedCover, priced: ExampleCase["priced"]) => boolean): string[] {
  const names = EACH_COVER.includes(id) ? [...new Set(unpriced.filter((cover) => cover.minimum === undefined && !hasCover(cover, priced)).map(({ name }) => name))] : [];
  return names.length === 0 ? [] : [`This example leaves out ${list.format(names)}, because the rating has no price for ${names.length === 1 ? "it" : "them"}.`];
}
