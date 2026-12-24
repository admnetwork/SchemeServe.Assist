import { describe, expect, it } from "vitest";
import { loadE4 } from "../../../eval/e4/build";
import { specSections } from "./spec-sections";
import { LONG_SECTION_CHARS, MAX_PART_CHARS, PARTS_IN_FLIGHT, halvesOf, runParts, specParts, type PartEnd, type SuggestPart } from "./spec-suggest-parts";

// The parts of a specification for the calls that suggest questions (slice 11 Task 34). Synthetic values only.

const textOf = (parts: readonly SuggestPart[]) => parts.flatMap(({ pieces }) => pieces).map(({ text }) => text).join("");
const sizeOf = ({ pieces }: SuggestPart) => pieces.reduce((sum, { text }) => sum + text.length, 0);
const rowsOf = (count: number) => Array.from({ length: count }, (_, index) => `| R${index} | Refer a kennel with dogs of the kind ${index} | Never decline |\n`).join("");

describe("specParts", () => {
  it("puts whole sections in order in parts up to the limit, and has each character one time", () => {
    const { sections } = loadE4();
    const all = sections.map(({ text }) => text).join("");
    const parts = specParts(sections);
    expect(textOf(parts)).toBe(all);
    expect(parts.length).toBeGreaterThan(4);
    for (const part of parts) {
      expect(sizeOf(part)).toBeLessThanOrEqual(MAX_PART_CHARS);
      expect(all.slice(part.start, part.end)).toBe(textOf([part]));
      expect(part.pieces.every(({ lead }) => lead === "")).toBe(true);
    }
    expect(new Set(parts.map(({ id }) => id)).size).toBe(parts.length);
  });

  it("leaves a section that is a little over the limit whole, in a part of its own", () => {
    const text = `1. Small\nAsk the name.\n2. Large\n${"Ask each dog.\n".repeat(500)}3. Last\nAsk the age.\n`;
    const parts = specParts(specSections(text));
    expect(parts.map(({ pieces }) => pieces.map(({ title }) => title))).toEqual([["1. Small"], ["2. Large"], ["3. Last"]]);
    expect(sizeOf(parts[1]!)).toBeGreaterThan(MAX_PART_CHARS);
    expect(textOf(parts)).toBe(text);
  });

  it("splits a long table at a row, and repeats the line before it and its header", () => {
    const text = `1. Rules\nDo not cover:\n\n| Ref | Trigger | Action |\n| --- | --- | --- |\n${rowsOf(300)}`;
    expect(text.length).toBeGreaterThan(LONG_SECTION_CHARS);
    const parts = specParts(specSections(text));
    expect(textOf(parts)).toBe(text);
    expect(parts.length).toBeGreaterThan(2);
    for (const part of parts) expect(sizeOf(part)).toBeLessThanOrEqual(MAX_PART_CHARS);
    const [first, ...rest] = parts.flatMap(({ pieces }) => pieces);
    expect(first!.lead).toBe("");
    for (const piece of rest) {
      expect(piece.lead).toBe("Do not cover:\n| Ref | Trigger | Action |\n| --- | --- | --- |\n");
      expect(piece.text).toMatch(/^\| R\d+ \|/);
      expect(piece.title).toBe("1. Rules");
    }
  });

  it("splits a long list at an item, and repeats the line that introduces it and the parent item", () => {
    const text = `1. Rules\nDecline if:\n\n- The kennel has:\n${"  - a dog of a very old kind that nobody can keep\n".repeat(250)}`;
    const pieces = specParts(specSections(text)).flatMap((part) => part.pieces);
    expect(pieces.map((piece) => piece.text).join("")).toBe(text);
    expect(pieces.slice(1).every(({ lead, text: words }) => lead === "Decline if:\n- The kennel has:\n" && words.startsWith("  - a dog"))).toBe(true);
  });

  it("splits a block with no empty line at the end of a line, and leaves one line whole", () => {
    const block = `1. Rules\n${"Ask each dog in the kennel\n".repeat(600)}`;
    const parts = specParts(specSections(block));
    expect(textOf(parts)).toBe(block);
    for (const part of parts) expect(sizeOf(part)).toBeLessThanOrEqual(MAX_PART_CHARS);
    const line = `1. Rules\n${"dog ".repeat(5000)}`;
    expect(textOf(specParts(specSections(line)))).toBe(line);
  });

  it("gives no part for no section", () => {
    expect(specParts([])).toEqual([]);
  });
});

describe("halvesOf", () => {
  it("splits a part between two sections, and leaves a part of one section", () => {
    const [part] = specParts(specSections("1. One\nAsk a.\n2. Two\nAsk b.\n3. Three\nAsk c.\n"));
    const halves = halvesOf(part!);
    expect(halves).toHaveLength(2);
    expect(textOf(halves)).toBe(textOf([part!]));
    expect([halves[0]!.start, halves[0]!.end, halves[1]!.end]).toEqual([part!.start, halves[1]!.start, part!.end]);
    const [one] = specParts(specSections("1. One\nAsk a.\n"));
    expect(halvesOf(one!)).toEqual([one]);
  });
});

describe("runParts", () => {
  const many = specParts(specSections(Array.from({ length: 8 }, (_, index) => `${index + 1}. Part\n${"Ask each dog.\n".repeat(400)}`).join("")));
  const twoOf = specParts(specSections("1. One\nAsk a.\n2. Two\nAsk b.\n"));
  const oneOf = specParts(specSections("1. One\nAsk a.\n"));

  it("keeps the limit of the calls in flight, and starts the parts in order", async () => {
    let now = 0;
    let most = 0;
    const started: string[] = [];
    await runParts(many, async ({ id }) => {
      started.push(id);
      most = Math.max(most, (now += 1));
      await Promise.resolve();
      now -= 1;
      return "done";
    });
    expect(PARTS_IN_FLIGHT).toBe(3);
    expect(most).toBe(PARTS_IN_FLIGHT);
    expect(started).toEqual(many.map(({ id }) => id));
  });

  it("makes one new try after a time failure, in two halves, and never a third", async () => {
    const started: string[] = [];
    const split: [string, string[]][] = [];
    await runParts(twoOf, async ({ id }) => (started.push(id), "time"), ({ id }, halves) => split.push([id, halves.map((half) => half.id)]));
    const halves = halvesOf(twoOf[0]!).map(({ id }) => id);
    expect(started).toEqual([twoOf[0]!.id, ...halves]);
    expect(split).toEqual([[twoOf[0]!.id, halves]]);
  });

  it("tries a part of one section one more time as it is", async () => {
    let calls = 0;
    await runParts(oneOf, async () => ((calls += 1), "time"));
    expect(calls).toBe(2);
  });

  it.each<[PartEnd, number]>([["failed", many.length], ["stop", PARTS_IN_FLIGHT]])("makes no new try after %s", async (end, count) => {
    let calls = 0;
    await runParts(many, async () => ((calls += 1), end));
    expect(calls).toBe(count);
  });
});
