import { describe, expect, it } from "vitest";
import { specQuoteFinder } from "./spec-quote";

// The place of a quote in a specification, when the quote has other signs (slice 11 Task 34). Synthetic values only.

const TEXT = [
  "| R1 | **Refer** a kennel that isn’t licensed |\n| R2 | Decline a value over £50,000 |\n",
  "Refer a run of 10–20 dogs - with no “keeper”.\nThe rate is 1.5% for each dog. Allow -5 degrees &amp; more.\n",
  "Tier 1\\* is &pound;1,250,000&nbsp;or less. Term\n: the definition\n",
].join("");
const find = specQuoteFinder(TEXT);
const shown = (quote: string) => {
  const place = find(quote);
  return place === null ? null : TEXT.slice(place.start, place.end);
};

describe("specQuoteFinder", () => {
  it.each<[string, string, string]>([
    ["the same words", "Decline a value over £50,000", "Decline a value over £50,000"],
    ["straight apostrophes", "a kennel that isn't licensed", "a kennel that isn’t licensed"],
    ["straight quotation marks", 'with no "keeper"', "with no “keeper"],
    ["another dash", "a run of 10-20 dogs — with no", "a run of 10–20 dogs - with no"],
    ["other capital letters", "decline A VALUE over £50,000", "Decline a value over £50,000"],
    ["a full stop and quotation marks at the ends", "“Decline a value over £50,000.”", "Decline a value over £50,000"],
    ["no Markdown signs", "Refer a kennel", "Refer** a kennel"],
    ["Markdown signs that the text does not have", "Decline a **value** over", "Decline a value over"],
    ["no backslash", "Tier 1* is", "Tier 1\\* is"],
    ["the sign of an entity", "degrees & more", "degrees &amp; more"],
    ["the entity of a sign", "a value over &pound;50,000", "a value over £50,000"],
    ["the signs of two entities, and no commas in the number", "is £1250000 or less", "is &pound;1,250,000&nbsp;or less"],
    ["no line between the cells", "R2 Decline a value", "R2 | Decline a value"],
    ["a line between the cells with no space", "R2|Decline a value", "R2 | Decline a value"],
    ["no thousands comma", "a value over £50000", "a value over £50,000"],
    ["other white space", "Decline  a\nvalue", "Decline a value"],
    ["the colon of a definition list", "Term: the definition", "Term\n: the definition"],
  ])("finds a quote with %s, and gives the text of the specification", (_name, quote, text) => {
    expect(shown(quote)).toBe(text);
  });

  it.each<[string, string]>([
    ["a missing word", "Decline a over £50,000"],
    ["three dots for the words between", "Decline ... £50,000"],
    ["three dots at the end", "Decline a value..."],
    ["the sign of three dots", "Decline a value…"],
    ["another order", "a value Decline over"],
    ["another number", "Decline a value over £5,000"],
    ["the start of a number", "Decline a value over £50"],
    ["the end of a number", "000"],
    ["a comma after the start of a number", "Decline a value over £50,"],
    ["the whole part of a number", "The rate is 1"],
    ["the decimals of a number", ".5% for each dog"],
    ["a number with no percent sign", "The rate is 1.5"],
    ["a number with no minus sign", "5 degrees"],
    ["a comma at another place", "a value over £500,00"],
    ["the start of a word", "Refer a kenn"],
    ["the end of a word", "cline a value"],
    ["a word with no end after its apostrophe", "a kennel that isn"],
    ["signs only", '"."'],
  ])("refuses %s", (_name, quote) => {
    expect(find(quote)).toBeNull();
  });

  it("goes to a later place when the first one is a part of another number", () => {
    const text = "Refer over 1.5 dogs. Decline over 1 dog.";
    const place = specQuoteFinder(text)("over 1")!;
    expect(text.slice(place.start)).toBe("over 1 dog.");
  });

  it("reads a specification of a million characters in a short time", () => {
    const text = "| R1 | Refer a **kennel** with over £50,000 of dogs &amp; cats |\n".repeat(16_000);
    const startedAt = performance.now();
    expect(specQuoteFinder(text)("over £5,000")).toBeNull();
    expect(performance.now() - startedAt).toBeLessThan(10_000);
  });

  it("reads a quote with many signs in a short time", () => {
    const startedAt = performance.now();
    for (const signs of ["'", " ", ".", "'.", "**", "&"]) expect(find(`a${signs.repeat(1500)}b`)).toBeNull();
    expect(performance.now() - startedAt).toBeLessThan(2_000);
  });

  it("does not fail on an entity with no character", () => {
    expect(specQuoteFinder("Refer &#99999999; dogs")("Refer &#99999999; dogs")).toEqual({ start: 0, end: 22 });
  });
});
