import { describe, expect, it } from "vitest";
import { given } from "../../../../test/rule-match";
import { parseRulesReply, rulesReplySchema } from "./match-reply";

// The form of the reply of the match call (slice 18 Task 6). All values are synthetic.

const ID = "unit-0000000a";

describe("parseRulesReply", () => {
  it("reads each unit with its results, and gives the same value for its own output", () => {
    const reply = { units: [{ unitId: ID, results: [given("a"), given("b", { kind: "decline" })] }, { unitId: "unit-0000000b", results: [] }] };
    expect(parseRulesReply(structuredClone(reply))).toEqual({ ok: true, reply });
  });

  it("keeps each result that it can read, and marks the others", () => {
    const { quote: _quote, ...noQuote } = given("a");
    const parsed = parseRulesReply({ units: [{ unitId: ID, results: [noQuote, given("b")] }, { unitId: "unit-0000000b", results: [] }, { results: [] }, { unitId: "unit-0000000c", results: [{ ...given("a"), insurerId: 5 }] }] });
    const reply = { units: [{ unitId: ID, results: [null, given("b")] }, { unitId: "unit-0000000b", results: [] }, { unitId: "", results: null }, { unitId: "unit-0000000c", results: [null] }] };
    expect(parsed).toEqual({ ok: true, reply });
    expect(parseRulesReply(structuredClone(reply))).toEqual({ ok: true, reply });
  });

  it("reads a reply from before the kinds of an untested text, and an unknown kind is as no kind", () => {
    const { untestedKinds: _kinds, ...old } = given("a", { untested: "An agreement" });
    const read = (result: object) => parseRulesReply({ units: [{ unitId: ID, results: [result] }] });
    expect(read(old)).toEqual({ ok: true, reply: { units: [{ unitId: ID, results: [{ ...old, untestedKinds: [] }] }] } });
    expect(read({ ...old, untestedKinds: ["other"] })).toEqual({ ok: true, reply: { units: [{ unitId: ID, results: [{ ...old, untestedKinds: [] }] }] } });
  });

  it("reads the kind none as no result", () => {
    expect(parseRulesReply({ units: [{ unitId: ID, results: [given("a", { kind: "none", anyOf: [] })] }] })).toEqual({ ok: true, reply: { units: [{ unitId: ID, results: [] }] } });
  });

  it.each([["no list", {}], ["another key", { units: [], more: 1 }], ["a text", "units"], ["null", null]])("refuses %s", (_name, value) => {
    expect(parseRulesReply(value).ok).toBe(false);
  });
});

describe("rulesReplySchema", () => {
  it("permits only the ids of the call, and has no kind for a unit with no rule", () => {
    const text = JSON.stringify(rulesReplySchema([ID]));
    expect(text).toContain(JSON.stringify([ID]));
    expect(text).toContain('"refer"');
    expect(text).not.toContain('"none"');
  });
});
