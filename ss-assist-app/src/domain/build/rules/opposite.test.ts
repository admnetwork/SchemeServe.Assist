import { describe, expect, it } from "vitest";
import { given } from "../../../../test/rule-match";
import { test } from "../../../../test/rule-result";
import { decline, reviewSet, runMatch, type Replies } from "../../../../test/rules-review";
import { specSections } from "../spec-sections";
import { matchedUnits } from "./match";
import { checkOpposites, comparedRules, oppositeInput, specParts } from "./opposite";
import type { OppositeKind, OppositeReply } from "./opposite-reply";

// The rules for the compare with the whole specification, and the checks of its reply (slice 18). Synthetic values only.

const SET = reviewSet();
const TEXT = [
  "# Boats",
  "",
  "## 1. Purpose",
  "",
  "- A boat with a vet on board is welcome.",
  "- The limit for dogs is 12 in all.",
  "",
  "## 2. Limits",
  "",
  "- Decline a boat with a vet",
  "- Refer over 10 dogs",
  "",
  "| Ref | Limit |",
  "| --- | --- |",
  "| K1 | Refer over 15 dogs |",
  "",
].join("\n");
const SECTIONS = specSections(TEXT);
const over = (quote: string, number: string) => given(quote, { anyOf: [[test("Dogs", "more-than", number)]], reason: "Many dogs", authorityLevel: 1 });
const REPLIES: Replies = { "- Decline a": [decline("Decline a boat with a vet", "VetYN")], "- Refer over": [over("Refer over 10 dogs", "10")] };
const rulesOf = (replies: Replies = REPLIES, sections = SECTIONS) => comparedRules(matchedUnits(runMatch(sections, replies, SET), SET), SET, sections);
const reply = (...entries: [string, ...[OppositeKind, string][]][]): OppositeReply => ({ rules: entries.map(([id, ...against]) => ({ id, against: against.map(([kind, quote]) => ({ kind, quote })) })) });
const at = (words: string) => ({ start: TEXT.indexOf(words), end: TEXT.indexOf(words) + words.length });

describe("the rules of the call", () => {
  it("are the declines and the referrals with a condition, with the action, the section, and the words of the text", () => {
    const rules = rulesOf({ ...REPLIES, "| K1": [given("Refer over 15 dogs", { anyOf: [], reason: "Dogs", untested: "The dogs", authorityLevel: 1 })], "- A boat": [given("A boat with a vet", { kind: "warning", anyOf: [[test("VetYN", "is", "Yes")]], reason: "A vet", authorityLevel: null })] });
    expect(oppositeInput(rules, SECTIONS).rules).toEqual([
      { id: "rule-1", action: "decline", sections: ["2. Limits"], quotes: ["Decline a boat with a vet"] },
      { id: "rule-2", action: "refer", sections: ["2. Limits"], quotes: ["Refer over 10 dogs"] },
    ]);
    expect(rules.map(({ places }) => places)).toEqual([[at("Decline a boat with a vet")], [at("Refer over 10 dogs")]]);
  });

  it("leave out the words of a narrower rule inside the rule", () => {
    const quote = "A boat with a vet on board";
    const rules = rulesOf({ ...REPLIES, "- A boat": [decline(quote, "VetYN", { reason: "Decline a boat with a vet", anyOf: [[test("VetYN", "is", "Yes"), test("FenceYN", "is", "Yes")]] })] });
    expect(rules.map(({ quotes }) => quotes)).toEqual([["Decline a boat with a vet"], ["Refer over 10 dogs"]]);
  });

  it("have the words of each text that gives the same rule", () => {
    const rules = rulesOf({ "- Refer over": [over("Refer over 10 dogs", "10")], "| K1": [over("Refer over 15 dogs", "10")] });
    expect(rules.map(({ quotes }) => quotes)).toEqual([["Refer over 10 dogs", "Refer over 15 dogs"]]);
  });

  it("have one entry for two results of the same words with the same action", () => {
    const quote = "Decline a boat with a vet";
    expect(rulesOf({ "- Decline a": [decline(quote, "VetYN", { reason: "One" }), decline(quote, "FenceYN", { reason: "Two" })] })).toHaveLength(1);
  });

  it("keep the same key after another reading of the same words", () => {
    expect(rulesOf({ "- Decline a": [decline("Decline a boat with a vet", "FenceYN", { reason: "Other" })] })[0]!.key).toBe(rulesOf()[0]!.key);
  });
});

describe("the parts of the specification", () => {
  it("are one part for a usual text, and whole sections for a longer one, with no section lost", () => {
    expect(specParts(SECTIONS)).toHaveLength(1);
    const parts = specParts(SECTIONS, 120);
    expect(parts.length).toBeGreaterThan(1);
    expect(parts.flat().map(({ text }) => text).join("")).toBe(SECTIONS.filter(({ text }) => text.trim() !== "").map(({ text }) => text).join(""));
  });
});

describe("the checks of the reply", () => {
  const check = (given: OppositeReply) => checkOpposites(rulesOf(), SECTIONS, given);

  it("keep a text of another place, with its section and its own words", () => {
    const { found, dropped, missing } = check(reply(["rule-1", ["opposite", "a BOAT with a vet  on board is welcome"]], ["rule-2", ["other-amount", "The limit for dogs is 12 in all."]]));
    expect(found).toMatchObject([
      { kind: "opposite", action: "decline", sectionTitle: "1. Purpose", text: "A boat with a vet on board is welcome" },
      { kind: "other-amount", action: "refer", sectionTitle: "1. Purpose", text: "The limit for dogs is 12 in all" },
    ]);
    expect([dropped, missing]).toEqual([[], []]);
  });

  it("show a row of a table with a comma between its cells", () => {
    expect(check(reply(["rule-1"], ["rule-2", ["other-amount", "| K1 | Refer over 15 dogs |"]])).found.map(({ text }) => text)).toEqual(["K1, Refer over 15 dogs"]);
  });

  it.each<[string, OppositeKind, string]>([
    ["not-found", "opposite", "A boat with no vet is welcome."],
    ["own", "opposite", "- Refer over 10 dogs"],
    ["no-amount", "other-amount", "A boat with a vet on board is welcome."],
  ])("drop a text with the reason %s", (why, kind, quote) => {
    const { found, dropped } = check(reply(["rule-1"], ["rule-2", [kind, quote]]));
    expect(found).toEqual([]);
    expect(dropped).toMatchObject([{ why, quote }]);
  });

  it("drop an other amount that is the amount of the rule in other words", () => {
    const text = "- Refer over 10 dogs\n- More than ten dogs is a lot\n";
    const sections = specSections(text);
    const { found, dropped } = checkOpposites(rulesOf({ "- Refer over": [over("Refer over 10 dogs", "10")] }, sections), sections, reply(["rule-1", ["other-amount", "More than ten dogs is a lot"]]));
    expect([found, dropped.map(({ why }) => why)]).toEqual([[], ["no-amount"]]);
  });

  it("drop a second entry for the same place, and an entry for a rule that was not in the call", () => {
    const quote = "A boat with a vet on board is welcome.";
    const { found, dropped } = check(reply(["rule-1", ["opposite", quote], ["opposite", quote]], ["rule-2"], ["rule-9", ["opposite", quote]]));
    expect(found).toHaveLength(1);
    expect(dropped.map(({ why }) => why)).toEqual(["again", "unknown"]);
  });

  it("give the rules with no entry", () => {
    expect(check(reply(["rule-1"])).missing.map(({ quotes }) => quotes)).toEqual([["Refer over 10 dogs"]]);
  });
});
