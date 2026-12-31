import type { OpenDecision } from "./check-items";
import { coverNames } from "./cover-parts";
import type { RatingSpec } from "./items";
import type { GivenItem } from "./reply";

// A charge of the specification that changes a price and that is not in the rating (slice 12 Part B Task 24): a loading, a smallest premium,
// or a second rate of a cover. Its covers have a price without it, so the import waits for the person. A cover with no price refers, and it needs no question.

const CHANGES: readonly GivenItem["basis"][] = ["loading", "minimum", "rate-per-1000", "percent-of-sum-insured", "flat-premium"];
const nameKey = (name: string) => name.trim().toLowerCase();

// The covers with a price that the item changes. With no name of a cover, it is for each one.
export function changedCovers({ basis, cover, covers }: GivenItem, priced: ReadonlySet<string>): string[] {
  if (!CHANGES.includes(basis)) return [];
  const named = [...(cover === null ? [] : [cover]), ...(covers ?? [])].map(nameKey);
  return [...priced].filter((name) => named.length === 0 || named.includes(nameKey(name)));
}

const oneLine = (text: string) => text.split("\n").map((line) => line.replace(/^\s*[-*•]\s+/, "").trim()).filter((line) => line !== "").join("; ");

export function absentCharges({ covers, notBuilt = [] }: RatingSpec): OpenDecision[] {
  return notBuilt.flatMap(({ label, reason, source = "", changes = [], isOtherType }): OpenDecision[] => {
    const own = covers.filter(({ name, partOf }) => changes.includes(name) || (partOf !== undefined && changes.includes(partOf)));
    if (own.length === 0 || isOtherType) return [];
    const quote = source.trim() === "" ? "" : ` The specification says: "${oneLine(source)}".`;
    return [{ item: `absent ${label}`, label, reason: `Assist cannot put it in the rating. ${reason}${/[.?!"]$/.test(reason) ? "" : "."}${quote} The price of ${coverNames(own)} does not have it.`, does: "Use the price without it", blocks: true }];
  });
}
