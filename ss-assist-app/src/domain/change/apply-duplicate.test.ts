import { describe, expect, it } from "vitest";
import { question, setWithPages } from "../../../test/question-set-builder";
import { parseQuestionSet } from "../question-set/parse";
import { applyChange } from "./apply";
import { diffSets } from "./diff";

describe("applyChange: duplicate", () => {
  it("applies no change and returns the same set content", () => {
    const set = setWithPages([question("Alpha"), question("Beta")]);
    const result = applyChange(set, { op: "duplicate", formName: "Beta", reason: "Beta asks for the same thing." });
    if (!result.ok) throw new Error("The change does not apply.");
    expect(result.set).toEqual(set);
    expect(diffSets(set, result.set)).toEqual([]);
  });

  it("gives a set that parses after a JSON round trip", () => {
    const set = setWithPages([question("Alpha")]);
    const result = applyChange(set, { op: "duplicate", formName: "Alpha", reason: "It exists." });
    if (!result.ok) throw new Error("The change does not apply.");
    expect(parseQuestionSet(JSON.parse(JSON.stringify(result.set)))).toEqual({ ok: true, set: result.set });
  });
});

// Task T3b. The reply kind of a request that is not a scheme edit changes nothing. E1 applies each expected change, so
// the apply gives the same set.
describe("applyChange: not-scheme-edit", () => {
  it("applies no change and returns the same set content", () => {
    const set = setWithPages([question("Alpha")]);
    const result = applyChange(set, { op: "not-scheme-edit", reason: "submission" });
    if (!result.ok) throw new Error("The change does not apply.");
    expect(result.set).toEqual(set);
    expect(diffSets(set, result.set)).toEqual([]);
  });
});
