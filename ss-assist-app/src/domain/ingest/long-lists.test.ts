import { describe, expect, it } from "vitest";
import { OCCUPANCY_LOOKUP, page, propertyOwnersSet, q, RESIDENTIAL_LOOKUP, setOf, TRADE_LOOKUP } from "../../../test/property-owners-set";
import { checkMapping } from "./check-mapping";
import type { Mapping } from "./facts";
import { longListsOf, matchLongLists, MAX_LISTED_OPTIONS } from "./long-lists";
import { mappingContext, readMappingContext } from "./mapping-context";
import { resolveDecisions, wantsClef } from "./resolve";
import { setBehaviour } from "./set-behaviour";

// Nic's decision of 2026-11-27 (slice 5 Task 9b): a FileLookup or a choice list with more than 255 options goes into
// the context with no option list. The model gives the value as the submission writes it. Code matches the value
// against the full list, with no regard to case or white space. No match gives a misfit with no Clef call.
// All names and values are synthetic.

// A list of count synthetic options. Option 7 is "Tea and Coffee Specialist Shops".
function longList(count: number): string[] {
  return Array.from({ length: count }, (_value, index) => (index === 6 ? "Tea and Coffee Specialist Shops" : `Synthetic trade ${index + 1}`));
}

const LONG = longList(MAX_LISTED_OPTIONS + 1);

const LOOKUPS = new Map<string, readonly string[]>([
  [RESIDENTIAL_LOOKUP, ["Commercial - Shop", "Residential - House"]],
  [OCCUPANCY_LOOKUP, ["Private Rental", "Holiday Let"]],
  [TRADE_LOOKUP, LONG],
]);

const behaviour = setBehaviour(propertyOwnersSet(), "FirstPremium");

function tradeQuestion(context: ReturnType<typeof mappingContext>) {
  return context.pages.flatMap((p) => p.questions).find((question) => question.name === "MP_Trade")!;
}

describe("MAX_LISTED_OPTIONS", () => {
  it("is 255, the most options that one Clef call takes", () => {
    expect(MAX_LISTED_OPTIONS).toBe(255);
  });
});

describe("the curated context of a long list", () => {
  it("sends a FileLookup with more than 255 options as a long list, with no option list", () => {
    const context = mappingContext(behaviour, LOOKUPS);
    expect(tradeQuestion(context).options).toEqual({ kind: "long-list" });
    expect(context.lookups[TRADE_LOOKUP]).toBeUndefined();
    const text = JSON.stringify(context);
    for (const option of LONG) expect(text).not.toContain(option);
    // The lookups of 255 options or fewer keep their options.
    expect(context.lookups[OCCUPANCY_LOOKUP]).toEqual(["Private Rental", "Holiday Let"]);
  });

  it("keeps a FileLookup of exactly 255 options as a lookup with its options", () => {
    const context = mappingContext(behaviour, new Map([[TRADE_LOOKUP, longList(MAX_LISTED_OPTIONS)]]));
    expect(tradeQuestion(context).options).toEqual({ kind: "lookup", lookupId: TRADE_LOOKUP });
    expect(context.lookups[TRADE_LOOKUP]).toHaveLength(MAX_LISTED_OPTIONS);
  });

  it("sends a choice list with more than 255 options as a long list", () => {
    const set = setOf([page("Page1", [q("Occupation", "DropDown", { options: LONG.map((value) => ({ key: value, value })) }), q("Small", "DropDown", { options: [{ key: "A", value: "A" }, { key: "B", value: "B" }] })])]);
    const context = mappingContext(setBehaviour(set, "FirstPremium"), new Map());
    const [occupation, small] = context.pages[0]!.questions;
    expect(occupation!.options).toEqual({ kind: "long-list" });
    expect(small!.options).toEqual({ kind: "list", values: ["A", "B"] });
    expect(JSON.stringify(context)).not.toContain("Synthetic trade 1");
  });

  it("reads a context with a long list in the act route", () => {
    const context = mappingContext(behaviour, LOOKUPS);
    expect(readMappingContext(JSON.parse(JSON.stringify(context)))).toEqual({ ok: true, context });
  });
});

describe("longListsOf", () => {
  it("gives the full options of each long list, by question name", () => {
    const lists = longListsOf(behaviour, LOOKUPS);
    expect([...lists.keys()]).toEqual(["MP_TRADE"]);
    expect(lists.get("MP_TRADE")).toEqual(LONG);
  });
});

const SUBMISSION = "Property: Commercial - Shop. Trade: tea  AND coffee specialist shops. Second trade: Bubble tea shop.";

// A trade fact, and a commercial property type that brings the trade question into play.
function tradeMapping(value: string, quote: string): Mapping {
  return {
    facts: [
      { id: "fact-1", topic: "risk", label: "Trade", value, source: "submission", quote },
      { id: "fact-2", topic: "risk", label: "Property type", value: "Commercial - Shop", source: "submission", quote: "Property: Commercial - Shop" },
    ],
    dispositions: [
      { factId: "fact-1", state: "mapped", destination: { kind: "cell", table: "MP", column: "Trade", row: 0 }, value },
      { factId: "fact-2", state: "mapped", destination: { kind: "cell", table: "MP", column: "PropertyType", row: 0 }, value: "Commercial - Shop" },
    ],
  };
}

describe("matchLongLists", () => {
  const lists = longListsOf(behaviour, LOOKUPS);

  it("maps a value to the option that it matches with no regard to case or white space", () => {
    const mapping = matchLongLists(tradeMapping("tea  AND coffee specialist shops", "tea  AND coffee specialist shops"), lists);
    expect(mapping.dispositions[0]).toMatchObject({ state: "mapped", value: "Tea and Coffee Specialist Shops" });
  });

  it("gives needs clarification with the destination when the value matches no option", () => {
    const mapping = matchLongLists(tradeMapping("Bubble tea shop", "Bubble tea shop"), lists);
    expect(mapping.dispositions[0]).toEqual({
      factId: "fact-1",
      state: "needs clarification",
      question: expect.any(String),
      destination: { kind: "cell", table: "MP", column: "Trade", row: 0 },
    });
  });

  it("leaves a destination that is not a long list as it is", () => {
    const mapping: Mapping = {
      facts: [{ id: "fact-1", topic: "risk", label: "Occupancy", value: "anything", source: "submission", quote: "anything" }],
      dispositions: [{ factId: "fact-1", state: "mapped", destination: { kind: "cell", table: "MP", column: "ResidentialOccupancy", row: 0 }, value: "anything" }],
    };
    expect(matchLongLists(mapping, lists)).toEqual(mapping);
  });
});

describe("checkMapping and resolveDecisions with a long list", () => {
  const set = propertyOwnersSet();

  it("maps a value to its option with no regard to case or white space", () => {
    const checked = checkMapping(tradeMapping("tea  AND coffee specialist shops", "tea  AND coffee specialist shops"), SUBMISSION, set, "FirstPremium", { lookups: LOOKUPS });
    expect(checked.answers).toContainEqual({ factId: "fact-1", name: "MP_Trade_Row#0", value: "Tea and Coffee Specialist Shops" });
    expect(checked.issues.filter((issue) => issue.kind === "misfit")).toEqual([]);
  });

  it("gives a misfit with no Clef call when the value matches no option", () => {
    const checked = checkMapping(tradeMapping("Bubble tea shop", "Bubble tea shop"), SUBMISSION, set, "FirstPremium", { lookups: LOOKUPS });
    const misfit = checked.issues.find((issue) => issue.kind === "misfit");
    expect(misfit).toMatchObject({ kind: "misfit", value: "Bubble tea shop" });
    const decisions = resolveDecisions(checked, set, "FirstPremium", { clef: new Map([["misfit:MP_TRADE_ROW#0", { option: LONG[6]!, score: 0.99 }]]) });
    const decision = decisions.find((item) => item.kind === "misfit")!;
    expect(decision).toBeDefined();
    expect(wantsClef(decision)).toBe(false);
    expect(decision.clef).toBeNull();
  });

  it("asks Clef for a misfit of a list of 255 options or fewer", () => {
    const short = new Map(LOOKUPS).set(TRADE_LOOKUP, ["Cafe", "Garage"]);
    const checked = checkMapping(tradeMapping("Bubble tea shop", "Bubble tea shop"), SUBMISSION, set, "FirstPremium", { lookups: short });
    const decision = resolveDecisions(checked, set, "FirstPremium").find((item) => item.kind === "misfit")!;
    expect(wantsClef(decision)).toBe(true);
  });
});
