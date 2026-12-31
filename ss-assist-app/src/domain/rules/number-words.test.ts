import { describe, expect, it } from "vitest";
import { withSeparators } from "./number-words";

// Slice 19, row RU8.
describe("the numbers in the sentences of a rule", () => {
  it.each([
    ["1000000", "1,000,000"],
    ["10000", "10,000"],
    ["-250000.50", "-250,000.50"],
  ])("writes %s as %s", (raw, words) => expect(withSeparators(raw)).toBe(words));

  it.each(["1998", "0012345", "084A", "12-34567", "", "1,000,000", "TRADE12345"])("keeps %s", (raw) => expect(withSeparators(raw)).toBe(raw));
});
