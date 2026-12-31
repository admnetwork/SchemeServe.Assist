import type { OpenDecision } from "./check-items";
import type { RatingItem, RatingSpec } from "./items";
import { sentencesOf } from "./left-over";
import type { RatingSettings } from "./settings";

// A section can say that its loadings add, when the other loadings of the scheme multiply (slice 12 Part B Task 24). In SchemeServe, each loading
// of the section is an amount on the charge, and the other loadings are rates on the running total after them (prepare-set.ts). So the price is
// exact. The question has the words of the text, and it blocks. The person can also choose that all the loadings multiply (addAsText).

const NAMES = "(?:loadings?|discounts?|percentages|changes|adjustments)";
const ADDS = [
  new RegExp(String.raw`\b(?:add|sum|total)\s+(?:up\s+)?(?:all\s+)?(?:(?:of\s+)?(?:these|those|the)\s+(?:\w+\s+)?${NAMES}|these|those|them)\b.*\b(?:up|together)\b`, "i"),
  new RegExp(String.raw`\b${NAMES}\b.*\b(?:added|summed)\s+(?:up|together)\b`, "i"),
];
const NOT = /\b(?:not|never|no|unless|except)\b/i;

const canAdd = ({ basis, share, isFactor, appliesTo, factors }: RatingItem) => basis === "loading" && share === undefined && !isFactor && !(appliesTo === "renewal" && factors.length === 0);

// The sentence of a section that says it.
const sentenceOf = (texts: readonly string[]) => texts.flatMap((text) => (text.includes("|") ? [] : sentencesOf(text))).map((text) => text.trim().replace(/^[-*•]\s+|\.$/g, "")).find((text) => !NOT.test(text) && ADDS.some((form) => form.test(text)));

// Marks the loadings of each such section. sectionsOf: the sections of the texts of an item. textsOf: the texts of a section.
export function markAdded(items: readonly RatingItem[], sectionsOf: (item: RatingItem) => readonly string[], textsOf: (section: string) => readonly string[]): RatingItem[] {
  const placed = items.map((item) => { const [section, ...others] = canAdd(item) ? new Set(sectionsOf(item)) : []; return { item, section: others.length > 0 ? undefined : section }; });
  const quotes = new Map([...new Set(placed.flatMap(({ section }) => section ?? []))].map((section) => [section, sentenceOf(textsOf(section))]));
  return placed.map(({ item, section }) => {
    const quote = section === undefined ? undefined : quotes.get(section);
    const isAlone = placed.filter((other) => other.section === section).length < 2;
    return section === undefined || quote === undefined || isAlone ? item : { ...item, adds: { section, quote } };
  });
}

const LABEL = "Loadings that add";
export function addedToAsk({ items }: RatingSpec, { loadings, addAsText }: RatingSettings): OpenDecision[] {
  if (loadings === "add" || !addAsText) return [];
  const quotes = new Map(items.flatMap(({ adds }) => (adds === undefined ? [] : [[adds.section, adds.quote] as const])));
  return [...quotes].map(([section, quote]) => ({ quote, own: items.filter(({ adds }) => adds?.section === section) })).flatMap(({ quote, own }) =>
    own.length < 2 ? [] : [{ item: LABEL, label: LABEL, reason: `The specification says: "${quote}". The rating adds these percentages, and then uses the total once: ${new Intl.ListFormat("en-GB").format(own.map(({ label }) => label))}. Each other loading multiplies the premium. Say if this is correct.`, does: "Add them", blocks: true }],
  );
}
