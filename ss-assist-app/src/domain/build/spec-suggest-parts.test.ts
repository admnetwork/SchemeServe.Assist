import { describe, expect, it } from "vitest";
import { loadE4 } from "../../../eval/e4/build";
import { specSections } from "./spec-sections";
import { CALLS_IN_FLIGHT } from "./spec-schedule";
import { LONG_SECTION_CHARS, MAX_PART_CHARS, runParts, specParts, type SuggestPart } from "./spec-suggest-parts";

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
      expect(piece.lead).toBe("Do not cover:\n| Ref | Trigger | Action |\n| --- | --- | --- |\n[…]\n");
      expect(piece.text).toMatch(/^\| R\d+ \|/);
      expect(piece.title).toBe("1. Rules");
    }
  });

  it("splits a long list at an item, and repeats the line that introduces it and the parent item", () => {
    const text = `1. Rules\nDecline if:\n\n- The kennel has:\n${"  - a dog of a very old kind that nobody can keep\n".repeat(250)}`;
    const pieces = specParts(specSections(text)).flatMap((part) => part.pieces);
    expect(pieces.map((piece) => piece.text).join("")).toBe(text);
    expect(pieces.slice(1).every(({ lead, text: words }) => lead === "Decline if:\n- The kennel has:\n[…]\n" && words.startsWith("  - a dog"))).toBe(true);
  });

  it("splits a block with no empty line at the end of a line, and leaves one line whole", () => {
    const block = `1. Rules\n${"Ask each dog in the kennel\n".repeat(600)}`;
    const parts = specParts(specSections(block));
    expect(textOf(parts)).toBe(block);
    for (const part of parts) expect(sizeOf(part)).toBeLessThanOrEqual(MAX_PART_CHARS);
    const line = `1. Rules\n${"dog ".repeat(5000)}`;
    expect(textOf(specParts(specSections(line)))).toBe(line);
  });

  it("gives each section the titles and the lines above it, also when they are in another part", () => {
    const parts = specParts(specSections(`1. Exceptions\n${"Ask the name.\n\n".repeat(400)}Do not refer any of these:\n1.1 Boats\nRaced boats.\n`));
    expect(parts).toHaveLength(2);
    expect(parts[1]!.pieces).toMatchObject([{ title: "1.1 Boats", above: ["1. Exceptions", "Ask the name.", "[…]", "Do not refer any of these:"] }]);
    expect(parts[0]!.pieces).toMatchObject([{ above: [] }]);
  });

  it("repeats the cell that an empty first cell repeats, at the start of a piece", () => {
    const text = `1. Rules\n| Action | Trigger |\n| --- | --- |\n| Do not refer | Cats |\n${"|  | A dog of a very old kind |\n".repeat(400)}`;
    const pieces = specParts(specSections(text)).flatMap((part) => part.pieces);
    expect(pieces[1]!.lead).toBe("| Action | Trigger |\n| --- | --- |\n| Do not refer |\n[…]\n");
  });

  it("gives no part for no section", () => {
    expect(specParts([])).toEqual([]);
  });
});

describe("runParts", () => {
  const many = specParts(specSections(Array.from({ length: 8 }, (_, index) => `${index + 1}. Part\n${"Ask each dog.\n".repeat(400)}`).join("")));

  it("keeps the limit of the calls in flight, and starts the parts in order", async () => {
    let now = 0;
    let most = 0;
    const started: string[] = [];
    await runParts(many, async ({ id }) => {
      started.push(id);
      most = Math.max(most, (now += 1));
      await Promise.resolve();
      now -= 1;
      return "next";
    });
    expect(CALLS_IN_FLIGHT).toBe(3);
    expect(most).toBe(CALLS_IN_FLIGHT);
    expect(started).toEqual(many.map(({ id }) => id));
  });

  it("starts no other call after 3 failed calls in a row", async () => {
    const count = async (ends: ("next" | "failed")[]) => {
      let calls = 0;
      await runParts(many, async () => ends[calls++] ?? "next");
      return calls;
    };
    expect(await count(Array(8).fill("failed"))).toBeLessThan(many.length);
    expect(await count(["failed", "failed", "next", "failed", "failed", "next"])).toBe(many.length);
  });

  it("makes one call for each part, and no other call after a stop", async () => {
    let calls = 0;
    await runParts(many, async () => ((calls += 1), "stop"));
    expect(calls).toBe(CALLS_IN_FLIGHT);
  });
});
