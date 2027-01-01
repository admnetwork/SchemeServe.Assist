import { describe, expect, it } from "vitest";
import { growBlocks, readBlocks, readInline, type Blocks } from "./markdown-blocks";
import { cpuTimer } from "../../../test/cpu-time";

// The reader of the Markdown of a chat reply (slice 13 Task 10). It gives data only. Markdown.tsx makes the elements.
// All texts are made up.

const DOCUMENT = `Here is **what** it asks.
A second line.

## The roof

1. First, \`RoofType\`:
   - Tiles
   - Thatch
2. Then the age

   of the roof
- Another list

| Name | Type |
|:-----|-----:|
| RoofAge | Number |
| A \\| B | \`x\` |

\`\`\`json
{ "roof": true }

| not | a table |
\`\`\`
---
After the code.
| a line with a pipe
~~~
1. open to the end
`;

const kinds = (text: string, open = false) => readBlocks(text, open).map((block) => block.kind);

describe("readBlocks", () => {
  it("reads paragraphs, a heading, lists, a table, and code", () => {
    expect(kinds(DOCUMENT)).toEqual(["paragraph", "heading", "list", "list", "table", "code", "rule", "paragraph", "code"]);
  });

  it("nests a list by its indent, and keeps a continued line in its item", () => {
    const [list] = readBlocks("3. One\n   - In one\n\n   more\n4. Two", false);
    expect(list).toMatchObject({
      kind: "list",
      ordered: true,
      from: 3,
      items: [
        { parts: ["One", { ordered: false, items: [{ parts: ["In one"] }] }, "more"] },
        { parts: ["Two"] },
      ],
    });
  });

  it("keeps each cell of a table, also in a row that is longer or shorter than the head", () => {
    const [table] = readBlocks("| a | b |\n|---|---|\n| 1 |\n| 1 | 2 | 3 |\n| x \\| y | `z` |", false);
    expect(table).toMatchObject({ kind: "table", head: ["a", "b"], rows: ["| 1 |", "| 1 | 2 | 3 |", "| x \\| y | `z` |"] });
  });

  it("keeps the text of code as it is", () => {
    expect(readBlocks("```ts\n**a**\n\n<b>\n```\nb", false)).toMatchObject([{ kind: "code", text: "**a**\n\n<b>" }, { kind: "paragraph", text: "b" }]);
  });

  it("shows a code block with no end as code", () => {
    expect(readBlocks("```\nlet a", true)).toMatchObject([{ kind: "code", text: "let a" }]);
  });

  it("shows a table from its first line while the reply is open, and as text when no table comes", () => {
    for (const part of ["| a | b", "| a | b |", "| a | b |\n", "| a | b |\n|", "| a | b |\n|--", "| a | b |\n|---|--"]) {
      expect(kinds(part, true)).toEqual(["table"]);
    }
    expect(kinds("| a | b |\n|--", false)).toEqual(["paragraph"]);
    expect(kinds("| a | b |\nand so on", true)).toEqual(["paragraph"]);
  });

  it("does not nest a list without a limit", () => {
    const deep = Array.from({ length: 5_000 }, (_, n) => `${" ".repeat(n * 2)}- item`).join("\n");
    const depthOf = (value: unknown): number =>
      typeof value !== "object" || value === null ? 0 : Math.max(0, ...Object.values(value).map(depthOf)) + ("items" in value ? 1 : 0);
    const depth = depthOf(readBlocks(deep, false));
    expect(depth).toBeGreaterThan(1);
    expect(depth).toBeLessThanOrEqual(8);
  });

  it("reads a line of dashes, stars, or underscores as a rule, and not as a list, a table, or code", () => {
    for (const mark of ["---", "***", "___", "- - -", " -----  "]) {
      expect(readBlocks(`One\n${mark}\nTwo`, false)).toEqual([{ kind: "paragraph", text: "One" }, { kind: "rule" }, { kind: "paragraph", text: "Two" }]);
      expect(readBlocks(`- Item\n\n${mark}\n- Next`, false).map(({ kind }) => kind)).toEqual(["list", "rule", "list"]);
    }
    for (const mark of ["--", "-*-", "--- text", "    ---"]) expect(readBlocks(mark, false).some(({ kind }) => kind === "rule")).toBe(false);
    expect(readBlocks("| A |\n| --- |\n| 1 |", false).map(({ kind }) => kind)).toEqual(["table"]);
    expect(readBlocks("```\n---\n```", false)).toEqual([{ kind: "code", text: "---" }]);
    expect(readBlocks(`${"- ".repeat(50_000)}x`, false).some(({ kind }) => kind === "rule")).toBe(false);
  });
});

describe("growBlocks", () => {
  const QUOTES = "Lead\n> A **quote** of it.\n> | a | b |\n> |---|---|\n> | 1 | 2 |\n\nAnd more:\n> | a |\n\nOne\ntwo\nthree\n\n> > Inner\n> - x\nEnd\n> 3 claims\n>= 4 more\n\nLast\none\ntwo";

  it.each([["all kinds", DOCUMENT], ["quotes", QUOTES]])("gives the blocks of a full read after each part of the stream: %s", (_name, DOCUMENT) => {
    for (const size of [1, 3, 7]) {
      let grown: Blocks | undefined;
      for (let end = size; end < DOCUMENT.length + size; end += size) {
        const text = DOCUMENT.slice(0, end);
        grown = growBlocks(grown, text, true);
        expect(grown.blocks).toEqual(readBlocks(text, true));
      }
      expect(growBlocks(grown, DOCUMENT, false).blocks).toEqual(readBlocks(DOCUMENT, false));
    }
  });

  it("keeps the object of each block that is complete", () => {
    const first = growBlocks(undefined, "One\n\nTwo\n\nThree\n\nFour", true);
    const next = growBlocks(first, "One\n\nTwo\n\nThree\n\nFour and more", true);
    expect(next.blocks[0]).toBe(first.blocks[0]);
    expect(next.blocks[1]).toBe(first.blocks[1]);
    expect(next.blocks.at(-1)).toMatchObject({ text: "Four and more" });
  });

  it("starts again for a text that does not go on from the last one", () => {
    const first = growBlocks(undefined, "One\n\nTwo\n\nThree\n\nFour", true);
    expect(growBlocks(first, "Other", true).blocks).toEqual(readBlocks("Other", true));
  });

  // A time limit would fail on a busy machine, so the test looks at the text that the next part reads again.
  it("reads only the end of a long reply again", () => {
    const part = "A line about the roof with **bold** and `code`.\n\n- One\n- Two\n\n".repeat(100);
    let text = "";
    let grown: Blocks | undefined;
    for (let n = 0; n < 80; n += 1) {
      text += part;
      grown = growBlocks(grown, text, true);
      expect(text.length - grown.restAt).toBeLessThan(200);
    }
    expect(grown?.blocks).toHaveLength(16_000);
  });
});

describe("readInline", () => {
  it.each<[string, unknown]>([
    ["plain", ["plain"]],
    ["a **bold** word", ["a ", { bold: ["bold"] }, " word"]],
    ["`code` and ``a`b``", [{ code: "code" }, " and ", { code: "a`b" }]],
    ["**bold `code` text**", [{ bold: ["bold ", { code: "code" }, " text"] }]],
    ["`**not bold**`", [{ code: "**not bold**" }]],
    ["an open **bold", ["an open **bold"]],
    ["an open `code", ["an open `code"]],
    ["2 ** 3 ** 4", ["2 ** 3 ** 4"]],
    ["****", ["****"]],
    ["![x](https://example.invalid/x.png)", ["![x](https://example.invalid/x.png)"]],
  ])("reads %s", (text, parts) => {
    expect(readInline(text)).toEqual(parts);
  });

  it("stays fast with many marks that have no end", () => {
    const start = cpuTimer();
    readInline("** ` ``".repeat(100_000));
    readInline("a **b ".repeat(100_000));
    readInline(Array.from({ length: 1_000 }, (_, n) => "`".repeat(n + 1)).join(" "));
    expect(start()).toBeLessThan(5_000);
  });
});

describe("the blocks of a file", () => {
  it("gives a heading its level, in a file and in a reply", () => {
    expect(readBlocks("# a\n\n###### b", false)).toEqual([{ kind: "heading", level: 1, text: "a" }, { kind: "heading", level: 6, text: "b" }]);
  });

  it("reads a quote", () => {
    const text = "Lead\n> **a**\n>\n> b\\\n> c\nlast";
    expect(readBlocks(text, false)).toEqual([
      { kind: "paragraph", text: "Lead" },
      { kind: "quote", blocks: [{ kind: "paragraph", text: "**a**" }, { kind: "paragraph", text: "b\\\nc" }] },
      { kind: "paragraph", text: "last" },
    ]);
  });

  it.each(["> 3 in 5 years.", ">5 employees: refer", "> £50,000 of stock", ">= 10 trades", "> -5 degrees", "> .5 of the sum"])("keeps the sign of a limit: %s", (limit) => {
    expect(readBlocks(limit, false)).toEqual([{ kind: "paragraph", text: limit }]);
    expect(readBlocks(`Refer when claims are\n${limit}`, false)).toEqual([{ kind: "paragraph", text: `Refer when claims are\n${limit}` }]);
  });

  it("still reads a numbered list in a quote, and a number after the first line of a quote", () => {
    expect(readBlocks("> 1. One\n> 2. Two", false)).toMatchObject([{ kind: "quote", blocks: [{ kind: "list", ordered: true }] }]);
    expect(readBlocks("> 12) Twelve", false)).toMatchObject([{ kind: "quote", blocks: [{ kind: "list", from: 12 }] }]);
    expect(readBlocks("> The limit is\n> 3 claims.", false)).toEqual([{ kind: "quote", blocks: [{ kind: "paragraph", text: "The limit is\n3 claims." }] }]);
  });

  // More text can come in the last quote only.
  it("does not take a line of a quote that ended for the start of a table", () => {
    expect(readBlocks("> | a |\n\nlast", true)).toEqual(readBlocks("> | a |\n\nlast", false));
    expect(readBlocks("> | a |", true)).toMatchObject([{ kind: "quote", blocks: [{ kind: "table" }] }]);
  });
});
