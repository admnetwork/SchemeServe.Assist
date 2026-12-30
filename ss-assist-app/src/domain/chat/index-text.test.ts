import { describe, expect, it } from "vitest";
import { cutPage, PAGE_CHARS, pageFrom } from "./index-text";

const items = (count: number, chars: number) => Array.from({ length: count }, (_, id) => ({ id: id + 1, text: "x".repeat(chars) }));

describe("pageFrom", () => {
  it("gives a list that fits as a whole, and says so", () => {
    expect(pageFrom(items(3, 5), 1, "rule")).toMatchObject({ from: 1, to: 3, total: 3, complete: true, note: "This is the whole list: 3 rules." });
    expect(pageFrom(items(1, 5), 1, "rule")?.note).toBe("This is the whole list: 1 rule.");
    expect(pageFrom([], 1, "rule")).toMatchObject({ items: [], complete: true, note: "The list is empty: 0 rules." });
  });

  it("cuts a large list between items by its size in characters, and names the next call", () => {
    const all = items(100, 1000);
    const first = pageFrom(all, 1, "rule");
    if (!first) throw new Error("no page");
    expect(JSON.stringify(first.items).length).toBeLessThanOrEqual(PAGE_CHARS);
    expect(first.complete).toBe(false);
    expect(first.note).toBe(`This list is not complete. It has rules 1 to ${first.to} of 100. For more, call the tool again with from ${first.to + 1}. If you jump over rules, say how many you did not read.`);
    // The pages join to the whole list, with no item lost or cut.
    const seen = [...first.items];
    for (let from = first.to + 1; from <= 100; ) {
      const next = pageFrom(all, from, "rule");
      if (!next) throw new Error("no page");
      expect(next.complete).toBe(false);
      seen.push(...next.items);
      from = next.to + 1;
    }
    expect(seen).toEqual(all);
  });

  it("says on the last page that the earlier items are not in it", () => {
    expect(pageFrom(items(4, 5), 3, "rule")?.note).toBe("This list is not complete. It has rules 3 to 4 of 4, which is the end of the list. This page does not have rules 1 to 2. Say that you read all 4 only if your other pages have each of them, with no gap.");
  });

  it("gives one item that is larger than the page as a whole", () => {
    const page = pageFrom(items(2, PAGE_CHARS + 1), 1, "rule");
    expect(page).toMatchObject({ from: 1, to: 1, complete: false });
  });

  it("gives no page after the end", () => {
    expect(pageFrom(items(3, 5), 4, "rule")).toBeUndefined();
    expect(pageFrom([], 2, "rule")).toBeUndefined();
  });
});

describe("cutPage", () => {
  it("counts from the place of the first item in a longer list", () => {
    expect(cutPage(items(2, 5), 11, 500, "row")).toMatchObject({ from: 11, to: 12, total: 500, complete: false });
  });
});
