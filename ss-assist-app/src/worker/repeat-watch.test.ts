import { describe, expect, it } from "vitest";
import { repeatWatch } from "./repeat-watch";

// The rule that stops a model that repeats itself (slice 11 Task 35). It must see exact repetition only. All texts are made up.

type Kind = "thinking" | "writing";
// The number of characters after which the watch stops, or null.
function stopsAt(text: string, size = 7, kind: Kind = "writing"): number | null {
  const watch = repeatWatch();
  for (let at = 0; at < text.length; at += size) if (watch({ kind, text: text.slice(at, at + size) })) return at + size;
  return null;
}
const entry = (n: number, text = `Is hive ${n} on gravel?`) => JSON.stringify({ op: "add-question", formName: `Hive${n}YN`, text, controlType: "YesNo", required: true, options: [], showOnFirstPremiumQuote: true, showOnMtaQuote: true, showOnRenewalQuote: true });
const BLOCK = "Wait, I must check the list of the hives again. The keeper has a hive on grass and a hive on gravel, so the list has two answers. Then the question about slate is not in the list, and I must look at the start of the text. ";

describe("repeatWatch", () => {
  it.each(["thinking", "writing"] as const)("stops when the model gives the same block again and again: %s", (kind) => {
    const at = stopsAt(`The hives. ${BLOCK.repeat(40)}`, 7, kind);
    expect(at).toBeGreaterThan(BLOCK.length * 19);
    expect(at).toBeLessThan(BLOCK.length * 25);
  });

  it("stops for a short phrase, and for a long block, whatever the size of the pieces is", () => {
    for (const size of [1, 50, 3000]) expect(stopsAt("and so on, ".repeat(2000), size)).not.toBeNull();
    const long = Array.from({ length: 12 }, (_, n) => entry(n)).join(",");
    expect(long.length).toBeGreaterThan(2000);
    expect(stopsAt(`${long},`.repeat(30), 50)).not.toBeNull();
  });

  // The form of a recorded call of 2026-12-26: a correct start of the reply, and then one short word without end in its last text.
  it.each([" Level.", "a", " so then", "Level. ", "x9,", "abcdefghijk", "\\n"])("stops soon when a correct reply ends in the block %j without end", (block) => {
    const start = `{"operations":[${Array.from({ length: 12 }, (_, n) => entry(n)).join(",")}],"conditions":[],"notBuilt":"No question builds the limit of each hive.`;
    const whole = start + block.repeat(Math.ceil(20_000 / block.length));
    let seed = 11;
    const watch = repeatWatch();
    let at = 0;
    for (let isStopped = false; !isStopped && at < whole.length; ) {
      seed = (seed * 48271) % 2147483647;
      const size = 1 + (seed % 40);
      isStopped = watch({ kind: "writing", text: whole.slice(at, at + size) });
      at += size;
    }
    expect(at).toBeGreaterThan(start.length + 3900);
    expect(at).toBeLessThan(start.length + 4600);
  });

  it("stops for a sign that is no word only after a much longer run", () => {
    expect(stopsAt("-".repeat(9000))).toBeNull();
    expect(stopsAt("-".repeat(12_000))).not.toBeNull();
  });

  it("stops for a very long run of blank characters, and not for a normal one", () => {
    expect(stopsAt(`{"items":[${"\n  \t".repeat(5000)}`)).not.toBeNull();
    expect(stopsAt(`${`{"a":${" ".repeat(3000)}1}`.repeat(3)}`)).toBeNull();
  });

  it("does not stop for a long list with similar entries", () => {
    expect(stopsAt(Array.from({ length: 1500 }, (_, n) => entry(n)).join(","), 50)).toBeNull();
    // The same text in each entry, and only the number of the name is different.
    expect(stopsAt(Array.from({ length: 1500 }, (_, n) => entry(n, "Is it on gravel?")).join(","), 50)).toBeNull();
  });

  it("does not stop for a block that comes back a few times, or with other text between", () => {
    expect(stopsAt(BLOCK.repeat(10))).toBeNull();
    expect(stopsAt(Array.from({ length: 200 }, (_, n) => `${BLOCK}Hive ${n}. `).join(""), 50)).toBeNull();
  });

  it("does not stop for a long line of one sign, or for the empty rows of a table", () => {
    expect(stopsAt(`| ${"-".repeat(1000)} |\n${"| | | |\n".repeat(200)}`)).toBeNull();
  });

  it("does not stop for a long text with no repetition", () => {
    let seed = 7;
    const word = () => ((seed = (seed * 48271) % 2147483647), seed.toString(36));
    expect(stopsAt(Array.from({ length: 60_000 }, word).join(" "), 200)).toBeNull();
  });

  it("reads the reasoning and the reply apart, and has no memory between two calls", () => {
    const watch = repeatWatch();
    const seen = Array.from({ length: 24 }, (_, n) => watch({ kind: n % 2 === 0 ? "thinking" : "writing", text: BLOCK }));
    expect(seen).not.toContain(true);
    expect(repeatWatch()({ kind: "writing", text: BLOCK })).toBe(false);
  });
});
