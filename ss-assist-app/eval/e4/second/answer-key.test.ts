import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { CONTROL_TYPES, PERMITTED_MULTI_PAGE_CHILDREN } from "../../../src/domain/question-set/control-types";
import { ANSWER_KEY, GROUPS, HIDDEN_NEEDS, KEY_APPROVAL, NO_QUESTIONS, OPEN_POINTS, TWO_RIGHT, type ShowWhen } from "./answer-key";
import { answerKeySheet } from "./answer-key-sheet";

// The draft key of the second specification against its text. No test calls a model.

const specification = readFileSync(new URL("specification.txt", import.meta.url), "utf8");
const casesOf = ({ showWhen, showWhenAll }: { showWhen?: ShowWhen[]; showWhenAll?: ShowWhen[] }) => [...(showWhen ?? []), ...(showWhenAll ?? [])];
const itemOf = (ref: string) => ANSWER_KEY.find((item) => item.ref === ref);

describe("specification.txt", () => {
  it("has 2,500 to 4,000 words, and no table, list, or numbered line", () => {
    const words = specification.split(/\s+/).filter(Boolean).length;
    expect(words).toBeGreaterThanOrEqual(2500);
    expect(words).toBeLessThanOrEqual(4000);
    expect(specification.split("\n").filter((line) => /^\s*([-*#|]|\d+[.)])/.test(line))).toEqual([]);
  });
});

describe("the quotes", () => {
  it("are in the text exactly", () => {
    const quotes = [
      ...ANSWER_KEY.flatMap(({ ref, quote, alsoQuotes }) => [quote, ...(alsoQuotes ?? [])].map((text) => ({ ref, text }))),
      ...GROUPS.map(({ name, quote }) => ({ ref: name, text: quote })),
      ...HIDDEN_NEEDS.map(({ id, quote }) => ({ ref: id, text: quote })),
      ...NO_QUESTIONS.map(({ quote }) => ({ ref: "no question", text: quote })),
    ];
    expect(quotes.filter(({ text }) => text.trim() === "" || !specification.includes(text))).toEqual([]);
  });
});

describe("ANSWER_KEY", () => {
  it("has 45 to 70 questions, each with an id of its own", () => {
    expect(ANSWER_KEY.length).toBeGreaterThanOrEqual(45);
    expect(ANSWER_KEY.length).toBeLessThanOrEqual(70);
    const ids = [...ANSWER_KEY.map(({ ref }) => ref), ...HIDDEN_NEEDS.map(({ id }) => id)];
    expect(new Set(ids).size).toBe(ids.length);
  });

  it("controls each condition with another question of the key, and with an answer that the question has", () => {
    const conditions = [...ANSWER_KEY.map((item) => ({ ref: item.ref, cases: casesOf(item) })), ...GROUPS.map((group) => ({ ref: group.name, cases: casesOf(group) }))];
    expect(conditions.filter(({ cases }) => cases.length > 0).length).toBeGreaterThanOrEqual(10);
    for (const { ref, cases } of conditions) {
      for (const control of cases) {
        const other = itemOf(control.ref);
        expect(other, `${ref} on ${control.ref}`).toBeDefined();
        expect(control.ref).not.toBe(ref);
        if ("moreThan" in control) {
          expect(["Money", "Number"], ref).toContain(other!.types[0]);
          continue;
        }
        const answers = other!.options?.map(([name]) => name) ?? (other!.types.includes("YesNo") ? ["Yes", "No"] : []);
        for (const answer of control.answers) expect(answers, `${ref} on ${control.ref}`).toContain(answer);
      }
    }
  });

  it("has a condition on a list answer from outside the list, and a condition on two answers", () => {
    const fromList = ANSWER_KEY.filter((item) => item.place === "page" && casesOf(item).some(({ ref }) => itemOf(ref)!.place !== "page"));
    expect(fromList.map(({ ref }) => ref)).toEqual(["D12"]);
    expect(ANSWER_KEY.filter(({ showWhenAll }) => showWhenAll?.length === 2).map(({ ref }) => ref)).toEqual(["P8"]);
  });

  it("takes each option and each table column from the quotes of its question", () => {
    for (const { ref, quote, alsoQuotes, options, types } of ANSWER_KEY) {
      const quoted = [quote, ...(alsoQuotes ?? [])].join("\n").toLowerCase();
      for (const [name] of options ?? []) expect(quoted, `${ref}: ${name}`).toContain(name!.toLowerCase());
      if (types.includes("DropDown") && !types.includes("YesNo")) expect(options?.length, ref).toBeGreaterThanOrEqual(2);
    }
    const table = itemOf("H2")!;
    const line = table.alsoQuotes!.join(" ");
    for (const { name } of table.columns!) for (const word of name.split(" ")) expect(line, name).toContain(word);
  });

  it("uses control types that Core has, and in a list only types that a MultiPage permits", () => {
    for (const { ref, types, place } of ANSWER_KEY) {
      for (const type of types) expect(place === "page" ? CONTROL_TYPES : PERMITTED_MULTI_PAGE_CHILDREN, ref).toContain(type);
    }
  });

  it("finds the expected wording of each question with its own words", () => {
    for (const { ref, text, words, not } of ANSWER_KEY) {
      const found = text.toLowerCase().match(/[a-z0-9]+/g)!;
      for (const group of words) expect(group.some((word) => found.includes(word)), `${ref}: ${group.join(", ")}`).toBe(true);
      expect((not ?? []).filter((word) => found.includes(word)), ref).toEqual([]);
    }
  });

  it("says why each question is basic or not", () => {
    for (const { ref, why } of ANSWER_KEY) expect(why, ref).toMatch(/^[A-Z].*\.$/);
  });
});

describe("HIDDEN_NEEDS", () => {
  it("has 4 to 6 facts, and no question of the key asks for one", () => {
    expect(HIDDEN_NEEDS.length).toBeGreaterThanOrEqual(4);
    expect(HIDDEN_NEEDS.length).toBeLessThanOrEqual(6);
    for (const { id, words } of HIDDEN_NEEDS) {
      const asked = ANSWER_KEY.filter(({ text }) => {
        const found = text.toLowerCase().split(/[^a-z]+/);
        return words.every((group) => group.some((word) => found.includes(word)));
      });
      expect(asked.map(({ ref }) => ref), id).toEqual([]);
    }
  });
});

describe("answer-key.md", () => {
  // To write the page again after a change of the key: npx vitest run eval/e4/second/answer-key.test.ts -u
  it("agrees with the key", async () => {
    await expect(answerKeySheet()).toMatchFileSnapshot("answer-key.md");
  });

  it("says that the key is a draft, and gives the open points before the questions", () => {
    const sheet = answerKeySheet();
    if (KEY_APPROVAL === null) expect(sheet).toContain("This key is a draft.");
    expect(sheet.indexOf("## Open points")).toBeLessThan(sheet.indexOf("## The questions"));
    for (const { recommendation } of OPEN_POINTS) expect(sheet).toContain(recommendation);
    for (const { accepts } of TWO_RIGHT) expect(sheet).toContain(accepts);
  });
});
