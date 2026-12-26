import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { ANSWER_KEY } from "./answer-key";
import { BASIC_QUESTIONS, isBasic, RULES_WITH_NO_QUESTION } from "./basic";
import { basicSheet } from "./basic-sheet";
import specification from "./specification.txt?raw";

// The list of the basic questions (slice 11 Task 35), against the first specification. No test calls a model.

const REFS = ANSWER_KEY.map(({ ref }) => ref);
const all = REFS.map((ref) => ({ ref, ...BASIC_QUESTIONS[ref]! }));

// The text of a numbered section, from its heading to the next heading.
function sectionOf(number: string): string {
  const lines = specification.split("\n");
  const start = lines.findIndex((line) => new RegExp(`^#+ ${number.replace(".", "\\.")}\\.? `).test(line));
  if (start === -1) return "";
  const end = lines.findIndex((line, index) => index > start && line.startsWith("#"));
  return lines.slice(start, end === -1 ? undefined : end).join("\n");
}

describe("BASIC_QUESTIONS", () => {
  it("has each of the 63 questions, with a reason", () => {
    expect(Object.keys(BASIC_QUESTIONS)).toEqual(REFS);
    expect(all.filter(({ why }) => why.trim() === "")).toEqual([]);
    expect(all.filter(({ basic }) => basic)).toHaveLength(50);
  });

  it("gives for each basic question the words of the specification that need it, in their section", () => {
    expect(all.filter(({ basic, from }) => basic && from.length === 0).map(({ ref }) => ref)).toEqual([]);
    expect(all.flatMap(({ ref, from }) => from.filter(({ section, quote }) => !sectionOf(section).includes(quote)).map(({ quote }) => `${ref}: ${quote}`))).toEqual([]);
  });

  it("covers each referral and decline rule: a basic question has its answer, or no question of the 63 does", () => {
    const rules = [...specification.matchAll(/^\| (R\d+|DCL\d+) \|/gm)].map(([, rule]) => rule!);
    expect(rules).toHaveLength(34);
    const quoted = all.filter(({ basic }) => basic).flatMap(({ from }) => from.map(({ quote }) => /^\| (R\d+|DCL\d+) \|/.exec(quote)?.[1]));
    expect(rules.filter((rule) => !quoted.includes(rule)).sort()).toEqual(Object.keys(RULES_WITH_NO_QUESTION).sort());
  });

  it("follows the examples of the proposal", () => {
    expect(["Q1", "P1", "Q10", "P20", "Q14"].filter((ref) => !isBasic(ref))).toEqual([]);
    expect(["Q5", "Q6", "Q7", "Q8", "Q9", "P5", "P14"].filter(isBasic)).toEqual([]);
  });
});

describe("basic-questions.md", () => {
  // To write the page again after a change of the list: npx vitest run eval/e4/basic.test.ts -u
  it("agrees with the list", async () => {
    await expect(basicSheet()).toMatchFileSnapshot("basic-questions.md");
  });

  it("has one table with one row for each question in the words of the specification, and says that the list is a proposal", () => {
    const sheet = basicSheet();
    const rows = sheet.split("\n").filter((line) => line.startsWith("| ")).slice(1);
    expect(rows).toHaveLength(63);
    expect(rows.filter((row, index) => !row.startsWith(`| ${REFS[index]} | ${ANSWER_KEY[index]!.text} |`))).toEqual([]);
    expect(rows.map((row) => row.replace(/\\\|/g, "").split("|").length).filter((count) => count !== 7)).toEqual([]);
    expect(sheet).toContain("Nobody approved this list yet.");
    expect(sheet).toContain("50 of the 63 questions are basic.");
    expect(readFileSync(new URL("basic-questions.md", import.meta.url), "utf8")).toBe(sheet);
  });
});
