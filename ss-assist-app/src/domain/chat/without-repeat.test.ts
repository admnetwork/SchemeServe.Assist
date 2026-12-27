import { describe, expect, it } from "vitest";
import { withoutRepeat } from "./without-repeat";

// The text of a stopped reply that goes back to the model (slice 13). All texts are made up.

const START = "The roof is flat, and the walls are brick. ";
const LONG = Array.from({ length: 60 }, (_, n) => `Row ${n} of the list says that hive ${n * 7} is on gravel. `).join("");

describe("withoutRepeat", () => {
  it.each([["a short word", " Level."], ["one letter", "a"], ["a sentence", "I check the roof again. "], ["a long block", LONG], ["a block that ends in a line of one sign", `Now I look at the list. ${"-".repeat(300)}`]])("keeps %s one time, and all the text before it", (_, block) => {
    // The end of the text can be in the middle of the block.
    const text = START + block.repeat(Math.ceil(5000 / block.length) + 12) + block.slice(0, Math.floor(block.length / 2));
    const kept = withoutRepeat(text);
    expect(kept.startsWith(START.trim())).toBe(true);
    expect(kept.length).toBeLessThanOrEqual(START.length + block.length);
    expect(kept.length).toBeGreaterThanOrEqual(START.length + block.length - 2);
  });

  it("removes a long run of blank characters at the end", () => {
    expect(withoutRepeat(`${START}${"\n ".repeat(6000)}`)).toBe(START.trim());
  });

  it("changes no text that has no repetition at its end", () => {
    for (const text of ["", "Short", LONG.trim(), `${"I check the roof again. ".repeat(200)}Then ${LONG.trim()}`, `${START}${"Yes. ".repeat(20)}`.trim()]) expect(withoutRepeat(text)).toBe(text);
  });
});
