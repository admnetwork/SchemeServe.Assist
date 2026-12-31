import type { Match, RatingItem } from "./items";
import type { RatedQuestion } from "./questions";

// The amounts between two bands of money (slice 12 Part B Task 24). "Up to £40,000" and "£40,001 to £90,000" have a gap for a client who gives
// £40,000.50, and that case then has no rate. When the specification gives the two numbers in whole pounds, and the gap is £1 or less, the next
// band takes the amounts in the gap. The person sees it. Each other gap blocks (check-items.ts).

const cents = (value: number) => Math.round(value * 100);
const isWhole = (text: string | undefined): text is string => text !== undefined && Number.isInteger(Number(text));
const pounds = (value: string) => `£${Number(value).toLocaleString("en-GB")}`;

export function closeSmallGaps(item: RatingItem, questions: ReadonlyMap<string, RatedQuestion>): RatingItem {
  // Slices follow each other from their own ends (slices.ts).
  if (item.bands?.used === "slices") return item;
  return item.factors.reduce((all, { question, kind }, at): RatingItem => {
    if (kind !== "range" || questions.get(question)?.controlType !== "Money") return all;
    const rangeOf = (when: readonly Match[]) => { const match = when[at]; return match?.kind === "range" ? match : undefined; };
    const ends = all.cells.flatMap(({ when }) => rangeOf(when)?.to ?? []).filter(isWhole);
    const closed: NonNullable<RatingItem["closedGaps"]> = [];
    const cells = all.cells.map((cell) => {
      const match = rangeOf(cell.when);
      const end = isWhole(match?.from) ? ends.find((to) => Number(match.from) - Number(to) === 1) : undefined;
      if (match?.from === undefined || end === undefined) return cell;
      const from = String((cents(Number(end)) + 1) / 100);
      if (!closed.some((gap) => gap.to === match.from)) closed.push({ after: end, to: match.from, from });
      return { ...cell, when: cell.when.map((one, index) => (index === at ? { ...match, from } : one)) };
    });
    return closed.length === 0 ? all : { ...all, cells, closedGaps: [...(all.closedGaps ?? []), ...closed] };
  }, item);
}

export function closedText({ closedGaps = [] }: RatingItem): string | undefined {
  if (closedGaps.length === 0) return undefined;
  const parts = closedGaps.map(({ after, to }) => `an amount between ${pounds(after)} and ${pounds(to)} in the band that starts at ${pounds(to)}`);
  return `The specification gives the bands in whole pounds. The rating puts ${new Intl.ListFormat("en-GB").format(parts)}.`;
}
