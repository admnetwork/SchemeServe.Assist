// The mark of a quote that code finds at more than one place of the submission (slice 5 Task 9m, sub-task 4). A short
// quote, such as "No" or "1", can occur at many places. The quote still passes. "Show in the submission" opens the
// first place, and the line is the line of the first place. Code does not choose a place from the label.

export const QUOTE_PLACES_TEXT = {
  found: (count: number) => `Found at ${count} places`,
  title: (count: number) => `The quote is at ${count} places in the submission. Show in the submission opens the first place.`,
} as const;

export function QuotePlaces({ places }: { places: number | undefined }) {
  if (places === undefined || places < 2) return null;
  return (
    <span className="quote-places" title={QUOTE_PLACES_TEXT.title(places)}>
      {QUOTE_PLACES_TEXT.found(places)}
    </span>
  );
}
