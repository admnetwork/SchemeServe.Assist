import { describe, expect, it } from "vitest";
import { answerType } from "../../src/domain/build/spec-answer-types";
import { specChecklist } from "../../src/domain/build/spec-checklist";
import { optionKey } from "../../src/domain/build/spec-texts";
import { ANSWER_KEY } from "./answer-key";
import { loadE4 } from "./build";

// The checklist that Assist makes from specification.txt, against the answer key of the expert (slice 11 Task 33). Assist
// never sees the key. A list of references here is a known difference, and the comment gives its reason.

const { sections } = specChecklist(loadE4().sections);
const items = sections.flatMap((section) => section.items);
const byRef = new Map(items.map((item) => [item.ref, item]));
const refs = (test: (key: (typeof ANSWER_KEY)[number], item: (typeof items)[number]) => boolean) => ANSWER_KEY.filter((key) => test(key, byRef.get(key.ref)!)).map(({ ref }) => ref);

describe("the checklist of the E4 specification", () => {
  it("has the questions of the key, in order, and no other question", () => {
    expect(items.map(({ ref, text }) => [ref, text])).toEqual(ANSWER_KEY.map(({ ref, text }) => [ref, text]));
  });

  it("names each section with no question as not read by code", () => {
    expect(sections.filter((section) => section.items.length === 0 && section.notRead.length === 0).map(({ title }) => title)).toEqual(["7. Underwriting Rules"]);
  });

  it("has the required setting of the key, apart from the known differences", () => {
    const expected = ({ required, showWhen }: (typeof ANSWER_KEY)[number]) => (showWhen !== undefined ? "conditional" : required === true ? "required" : required === false ? "optional" : null);
    // The table of the declarations gives the answer that each one needs, but it does not say that an answer is required.
    expect(refs((key, item) => expected(key) !== item.required)).toEqual(["D1", "D2", "D3", "D4", "D5", "D6"]);
  });

  it("has the options of the key, apart from the known differences", () => {
    const list = (options: readonly string[] | null | undefined) => (options ?? []).map(optionKey);
    // "12 months as standard" is not a list.
    expect(refs((key, item) => JSON.stringify(list(key.options?.map((spellings) => spellings[0]!))) !== JSON.stringify(list(item.options)))).toEqual(["Q11"]);
  });

  it("accepts each type of the key", () => {
    const accepted = (type: string | null) => (type === null ? null : answerType(type).accepted);
    expect(items.filter(({ type }) => type !== null && accepted(type) === null)).toEqual([]);
    // P30 has other types in each place. A table in a row becomes a TextArea column, and spec-compare.ts accepts that one.
    const types = (key: (typeof ANSWER_KEY)[number]) => key.typesAt?.["property-table"] ?? key.types;
    expect(refs((key, { type }) => accepted(type) !== null && types(key).some((one) => !accepted(type)!.includes(one)))).toEqual([]);
    expect(ANSWER_KEY.flatMap(({ ref, typesAt }) => (typesAt === undefined ? [] : [[ref, typesAt.property]]))).toEqual([["P30", ["TextArea"]]]);
  });
});
