import { describe, expect, it } from "vitest";
import { referenceSet } from "../../../test/acturis-reference";
import { rawRule, validSet } from "../../../test/chat-reads";
import schemeRules from "../../../test/fixtures/rules/scheme-rules.json";
import { endorsement, http, noteFor, notesLookup, ofKind, ok, ratingEntry, rawRating, readsWith, refer, template } from "../../../test/scheme-facts";
import type { ReadResult } from "../chat/tool";
import { parseQuestionSet } from "../question-set/parse";
import { summarizeQuestionSet } from "../question-set/summary";
import { HIDDEN_TRIGGER_VALUE } from "../question-set/row-facts";
import type { QuestionSet } from "../question-set/types";
import { parseRules } from "../rules/parse";
import { rulesInViewOrder } from "../rules/view-groups";
import { insurersToRead, schemeFacts } from "./facts";
import { sourceKey, type FactReads, type PartName, type SchemeFacts } from "./types";

// A tag strip that is enough for the made-up texts. The page uses plainText of src/ui.
const plain = (html: string) => html.replace(/<[^>]*>/g, "").replaceAll("&amp;", "&").trim();
const factsOf = (over: Partial<FactReads> = {}) => schemeFacts(readsWith(over), plain);

const set = (change: (set: QuestionSet) => void = () => undefined): QuestionSet => {
  const made = validSet() as QuestionSet;
  change(made);
  return made;
};
const summaryOf = (raw: unknown) => {
  const parsed = parseQuestionSet(raw);
  if (!parsed.ok) throw new Error("The set does not parse.");
  return summarizeQuestionSet(parsed.set);
};
const gapsOf = ({ gaps }: SchemeFacts, part: PartName) => gaps.filter((gap) => gap.part === part);
const keysOf = ({ facts }: SchemeFacts) => facts.map(({ kind, source }) => `${kind} ${sourceKey(source)}`);

describe("the counts", () => {
  it.each([["the valid set", set()], ["the reference set", referenceSet()]])("match the summary of the views for %s", (_name, questionSet) => {
    const result = factsOf({ questionSet: ok(questionSet) });
    const summary = summaryOf(questionSet);
    expect(result.counts).toMatchObject({ pages: summary.pages, questions: summary.questions, triggers: summary.questionTriggers + summary.pageTriggers, riskGroups: summary.riskGroups });
    expect(ofKind(result, "page")).toHaveLength(summary.pages);
    expect(ofKind(result, "question")).toHaveLength(summary.questions);
    expect(ofKind(result, "question").reduce((sum, { data }) => sum + (data.columns?.length ?? 0), 0)).toBe(summary.columns);
  });

  it("match the rules view and the library", () => {
    const result = factsOf();
    expect(result.counts).toMatchObject({ rules: schemeRules.length, endorsements: 2, documents: 2, ratings: 1, insurers: 2, notes: 0, lookups: 0 });
    expect(result.gaps).toEqual([]);
  });

  it("hold every item of a list with more than 100 items", () => {
    const rules = Array.from({ length: 240 }, (_, index) => refer(6000 + index));
    const items = Array.from({ length: 240 }, (_, index) => endorsement(index + 1));
    const result = factsOf({ rules: ok(rules), endorsements: ok({ items, reported: 240 }) });
    expect(result.counts).toMatchObject({ rules: 240, endorsements: 240 });
    expect(new Set(ofKind(result, "rule").map(({ data }) => data.ruleId)).size).toBe(240);
    expect(ofKind(result, "endorsement").map(({ data }) => data.id)).toEqual(items.map(({ endorsementLibId }) => endorsementLibId));
  });
});

describe("the order", () => {
  it("is the order of the scheme, with a note after its item", () => {
    const result = factsOf({ notes: notesLookup(noteFor("rule", "5002"), noteFor("question", "ShopType"), noteFor("scheme", "40001"), noteFor("endorsement", "2"), noteFor("page", "Page1")) });
    const kinds = [...new Set(result.facts.map(({ kind }) => kind))];
    expect(kinds).toEqual(["scheme", "note", "insurer", "page", "question", "charge", "trigger", "risk-group", "default-insurer", "rule", "endorsement", "document", "rating", "rating-values"]);
    const keys = keysOf(result);
    for (const key of ["rule:5002", "question:ShopType", "scheme:40001", "endorsement:2", "page:Page1"]) {
      const at = keys.indexOf(`note ${key}`);
      expect(keys[at - 1]).toBe(`${key.split(":")[0]} ${key}`);
    }
  });

  it("gives the rules in the order of the rules view", () => {
    const rules = [refer(3, 0, { priority: 5 }), refer(1, 41), refer(2, 0, { caseRecordStatus: "Pending" }), refer(4, 0, { enabled: false, priority: 1 }), refer(9, 0, { caseRecordStatus: null })];
    const view = rulesInViewOrder(parseRules(rules).rules);
    const facts = ofKind(factsOf({ rules: ok(rules) }), "rule");
    expect(facts.map(({ data }) => [data.ruleId, data.position])).toEqual(view.map(({ rule, position }) => [rule.ruleId, position]));
  });

  // Core reads the rules by priority only, and their parts, the notes, and the ratings with no order that Assist can use.
  it("is the same when SchemeServe sends the lists in another order", () => {
    const parts = rawRule(
      5010,
      [{ type: "Get Answer", values: { QuestionName: "ShopType", Unused: "" }, testValue: "Retail" }, { type: "Always Run" }],
      [{ type: "Refer", values: { AuthLevel: "2", Reason: "Made-up" } }, { type: "Include Endorsement", values: { EndorsementValue: "SYN1" } }],
    );
    const turned = { ...parts, conditions: parts.conditions.map((item) => ({ ...item, parameters: [...item.parameters].reverse() })).reverse(), actions: parts.actions.map((item) => ({ ...item, parameters: [...item.parameters].reverse() })).reverse() };
    const notes = [noteFor("rule", "5010"), noteFor("question", "Gone1"), noteFor("question", "Gone2")];
    const ratings = [ratingEntry(901), ratingEntry(901, 41, { recordType: "Renewal" }), ratingEntry(900)];
    const reads = (rule: unknown, reverse: boolean): Partial<FactReads> => ({
      rules: ok(reverse ? [rule, ...schemeRules].reverse() : [rule, ...schemeRules]),
      ratings: ok(reverse ? [...ratings].reverse() : ratings),
      notes: reverse ? ok({ lookup: { ...notesLookup(...notes).data.lookup, rows: [...notesLookup(...notes).data.lookup.rows].reverse() } }) : notesLookup(...notes),
    });
    expect(factsOf(reads(turned, true))).toEqual(factsOf(reads(parts, false)));
  });
});

describe("a part that was not read", () => {
  const cases: [PartName, Partial<FactReads>, PartName[]][] = [
    ["questions", { questionSet: http(500) }, ["pages", "questions", "triggers", "riskGroups", "lookups"]],
    ["rules", { rules: http(403) }, ["rules"]],
    ["insurers", { insurers: http(500) }, ["insurers"]],
    ["endorsements", { endorsements: http(500) }, ["endorsements"]],
    ["documents", { documents: http(403) }, ["documents"]],
    ["ratings", { ratings: http(500) }, ["ratings"]],
    ["notes", { notes: http(500) }, ["notes"]],
  ];

  it.each(cases)("gives a gap for %s, and no count", (_part, over, parts) => {
    const result = factsOf(over);
    for (const part of parts) {
      expect(result.counts[part]).toBeNull();
      expect(gapsOf(result, part)).not.toEqual([]);
    }
    expect(gapsOf(result, parts[0])[0].text).toContain("status");
  });

  it.each([
    ["rules", { rules: ok([]) }],
    ["endorsements", { endorsements: ok({ items: [], reported: 0 }) }],
    ["ratings", { ratings: ok([]), ratingRecords: new Map() }],
  ] as [PartName, Partial<FactReads>][])("is not the same as an empty list of %s", (part, over) => {
    const result = factsOf(over);
    expect(result.counts[part]).toBe(0);
    expect(gapsOf(result, part)).toEqual([]);
    expect(result.cautions.join(" ")).toContain(`no ${part === "rules" ? "rule" : part === "ratings" ? "rating" : "endorsement"}`);
  });

  it("gives a gap for a question set or a list of rules in another form", () => {
    expect(factsOf({ questionSet: ok({ schemeId: "x" }) }).counts.questions).toBeNull();
    expect(factsOf({ rules: ok({ items: [] }) }).counts.rules).toBeNull();
  });

  it("gives a gap when SchemeServe gives no risk groups, because a scheme always has one", () => {
    const result = factsOf({ questionSet: ok(set((made) => void (made.riskGroups = []))) });
    expect(result.counts.riskGroups).toBeNull();
    expect(gapsOf(result, "riskGroups")).toHaveLength(1);
  });

  it("names each rule that Assist cannot read", () => {
    const result = factsOf({ rules: ok([...schemeRules, { ...refer(5099), priority: "high" }]) });
    expect(result.counts.rules).toBe(schemeRules.length);
    expect(gapsOf(result, "rules")).toEqual([expect.objectContaining({ source: { kind: "rule", id: "5099" } })]);
  });

  it.each(["endorsements", "documents"] as const)("keeps the %s that it read, with a gap for the rest", (part) => {
    const over = part === "endorsements" ? { endorsements: ok({ items: [endorsement(1)], reported: 3 }) } : { documents: ok({ items: [template(1)], reported: 3 }) };
    const result = factsOf(over);
    expect(result.counts[part]).toBe(1);
    expect(gapsOf(result, part)[0].text).toMatch(/3.*1/);
  });

  it("keeps the scope of a rating that it did not read, with a gap for its factors", () => {
    const result = factsOf({ ratings: ok([ratingEntry(901), ratingEntry(902)]), ratingRecords: new Map<number, ReadResult<unknown>>([[901, http(500)], [902, ok(rawRating(902, [], [], { schemeId: 7 }))]]) });
    expect(ofKind(result, "rating").map(({ data }) => data.factors)).toEqual([null, null]);
    expect(ofKind(result, "rating-values")).toEqual([]);
    expect(gapsOf(result, "ratings").map(({ source }) => source?.id)).toEqual(["901", "902"]);
  });

  it("uses the form names in the rules when the Published set was not read, and says so", () => {
    const result = factsOf({ rules: ok([refer(1)]), publishedSet: http(404) });
    expect(ofKind(result, "rule")[0].data.words).toContain("ShopType");
    expect(gapsOf(result, "rules")[0].text).toContain("Published question set");
  });
});

describe("the names of the insurers", () => {
  it("are read for each insurer that an item names and that is not on the scheme", () => {
    const reads = readsWith({
      rules: ok([refer(1, 60), refer(2, 41)]),
      endorsements: ok({ items: [endorsement(1, 61)], reported: 1 }),
      documents: ok({ items: [template(1, 62)], reported: 1 }),
      ratings: ok([ratingEntry(901, 63)]),
      questionSet: ok(set((made) => void (made.riskGroups[0].modifiers[0].insurerValues = [{ insurerId: 64, value: 1 }]))),
    });
    expect(insurersToRead(reads)).toEqual([60, 61, 62, 63, 64]);
  });

  it("give a gap for a name that was not read, and the item keeps its id", () => {
    const result = factsOf({ rules: ok([refer(1, 60), refer(2, 61)]), otherInsurers: new Map<number, ReadResult<string>>([[60, ok("Synthetic Marine")], [61, http(404)]]) });
    expect(ofKind(result, "rule").map(({ data }) => data.insurer)).toEqual(["Synthetic Marine", "Insurer 61"]);
    expect(ofKind(result, "insurer").filter(({ data }) => !data.onScheme)).toMatchObject([{ data: { insurerId: 60, name: "Synthetic Marine" } }, { data: { insurerId: 61, name: null } }]);
    expect(gapsOf(result, "insurers")).toEqual([expect.objectContaining({ source: { kind: "insurer", id: "61" } })]);
  });
});

describe("the marks", () => {
  it("give each item its insurer", () => {
    const result = factsOf({ rules: ok([refer(1), refer(2, 41)]) });
    expect(ofKind(result, "rule").map(({ mark }) => mark)).toEqual([{ insurer: "any" }, { insurer: 41 }]);
    expect(ofKind(result, "endorsement").map(({ mark }) => mark)).toEqual([{ insurer: "any" }, { insurer: 41 }]);
    expect(ofKind(result, "document").map(({ mark }) => mark)).toEqual([{ insurer: "any" }, { insurer: 5 }]);
    expect(ofKind(result, "insurer").map(({ mark }) => mark)).toEqual([{ insurer: 5 }, { insurer: 41 }]);
    expect(ofKind(result, "default-insurer").map(({ mark }) => mark)).toEqual([{ insurer: 5 }]);
    for (const kind of ["scheme", "page", "question", "trigger", "risk-group"] as const) {
      for (const { mark } of ofKind(result, kind)) expect(mark).toEqual({ insurer: "any" });
    }
  });

  it("keep the figures of a rating and of a charge internal, apart from the names of the factors", () => {
    const result = factsOf({ questionSet: ok(set((made) => void (made.riskGroups[0].modifiers[0].insurerValues = [{ insurerId: 41, value: 12.5 }, { insurerId: 5, value: 7.5 }]))) });
    const [rating] = ofKind(result, "rating");
    expect(rating).toMatchObject({ mark: { insurer: 41 }, data: { factors: [{ kind: "condition", name: "Answer", questions: ["ShopType"] }, { kind: "action", name: "SetRate", questions: ["BasicPremiumTotal"] }] } });
    expect(JSON.stringify(rating)).not.toContain("0.0375");
    expect(ofKind(result, "rating-values")[0].mark).toEqual({ insurer: 41, internal: "commercial" });
    expect(JSON.stringify(ofKind(result, "rating-values"))).toContain("0.0375");
    const charges = ofKind(result, "charge");
    expect(charges.every(({ mark }) => mark.internal === "commercial")).toBe(true);
    expect(charges.filter(({ data }) => data.value === 12.5 || data.value === 7.5).map(({ mark, data }) => [mark.insurer, data.value])).toEqual([[41, 12.5], [5, 7.5]]);
  });

  it("give no figure of a formula in the factors", () => {
    const record = rawRating(901, [{ name: "Formula", parameter: "[StockValue] * 0.0425 > 9000", value: "True" }, { name: "AnswerLookup:ShopType|Synthetic rates[Load 15]", value: "1" }], [{ name: "SetFee:BasicPremiumTotal", value: "[StockValue] * 1.75" }]);
    const [rating] = ofKind(factsOf({ ratingRecords: new Map<number, ReadResult<unknown>>([[901, ok(record)]]) }), "rating");
    expect(rating.data.factors?.map(({ name, questions }) => [name, questions])).toEqual([["Formula", ["StockValue"]], ["AnswerLookup", []], ["SetFee", ["BasicPremiumTotal", "StockValue"]]]);
    expect(JSON.stringify(rating.data.factors)).not.toMatch(/\d/);
  });

  it.each([
    ["commercial", [{ type: "Set Risk Group Commission", values: { RiskGroup: "Main", Commission: "17.5" } }]],
    ["commercial", [{ type: "Set Rate", values: { SomeRate: "17.5" } }, { type: "Refer" }]],
    ["unknown", [{ type: "Send Email", values: { To: "someone" } }]],
    ["unknown", [{ type: "Set Rate", values: { SomeRate: "17.5" } }, { type: "Set Excess", values: { Excess: "100" } }]],
    ["withheld", [{ type: "API Request", values: { Body: "{}" } }]],
  ] as const)("make a rule internal as %s", (internal, actions) => {
    const rule = rawRule(1, [{ type: "Always Run", testValue: "" }], actions.map((action) => ({ ...action })), { insurerId: 41 });
    expect(ofKind(factsOf({ rules: ok([rule]) }), "rule")[0].mark).toEqual({ insurer: 41, internal });
  });

  it("make an item with no known insurer internal", () => {
    const result = factsOf({
      endorsements: ok({ items: [endorsement(1, "41"), endorsement(2, -3)], reported: 2 }),
      ratings: ok([ratingEntry(901, null), ratingEntry(902, 5)]),
      ratingRecords: new Map<number, ReadResult<unknown>>([[901, http(500)], [902, ok(rawRating(902, [], []))]]),
      questionSet: ok(set((made) => void (made.questionPages[0].questions[0].fileLookup = "71"))),
      lookups: ok([{ dataLookupId: 71, displayName: "Synthetic areas" }]),
    });
    const unknown = { insurer: "unknown", internal: "unknown" };
    expect(ofKind(result, "endorsement").map(({ mark }) => mark)).toEqual([unknown, unknown]);
    // The list and the record of rating 902 name two insurers.
    expect(ofKind(result, "rating").map(({ mark }) => mark)).toEqual([unknown, unknown]);
    expect(ofKind(result, "lookup")).toMatchObject([{ mark: unknown, data: { id: 71, name: "Synthetic areas" } }]);
  });

  it("make each note internal, with the insurer of its item", () => {
    const result = factsOf({ rules: ok([refer(1, 41), refer(2)]), notes: notesLookup(noteFor("rule", "1"), noteFor("rule", "2"), noteFor("rule", "3")) });
    expect(ofKind(result, "note").map(({ source, mark, data }) => [source.id, mark, data.state])).toEqual([
      ["2", { insurer: "any", internal: "note" }, "found"],
      ["1", { insurer: 41, internal: "note" }, "found"],
      ["3", { insurer: "unknown", internal: "note" }, "gone"],
    ]);
  });
});

describe("the credentials", () => {
  const SECRET = "synthetic-secret-1";

  it("never go into the facts", () => {
    const rule = rawRule(
      1,
      [{ type: "Get Answer", values: { QuestionName: "ApiPassword" }, testValue: SECRET }, { type: "Formula", values: { FormulaOne: `[AccessToken] = "${SECRET}"` }, testValue: "True" }],
      [{ type: "Send Http Post", values: { Url: "https://example.invalid", Password: SECRET } }],
    );
    const record = rawRating(901, [{ name: "Answer", parameter: "ApiPassword", value: SECRET }], [{ name: "GetApiResponse", parameter: `ShopType|https://example.invalid|user|${SECRET}`, value: "1" }]);
    const questionSet = set((made) => {
      const [page] = made.questionPages;
      page.questions[0].formName = "ApiPassword";
      page.questions[0].defaultValue = SECRET;
      page.questionTriggers[0].rules[0].testQuestionName = "ApiPassword";
      page.questionTriggers[0].rules[0].testValue = SECRET;
      made.pageTriggers[0].rules[0].testParameter = `Bearer ${SECRET}`;
    });
    const result = factsOf({ rules: ok([rule]), ratingRecords: new Map<number, ReadResult<unknown>>([[901, ok(record)]]), questionSet: ok(questionSet) });
    expect(JSON.stringify(result)).not.toContain(SECRET);
    expect(ofKind(result, "trigger")[0].data.conditions[0]).toMatchObject({ question: "ApiPassword", value: null, withheld: true });
    expect(ofKind(result, "rating")[0].data.factors).toContainEqual({ kind: "action", name: "GetApiResponse", questions: [], withheld: true });
    const held = result.leftOut.filter(({ items }) => items !== undefined);
    expect(held.map(({ part, items }) => [part, items?.map(sourceKey)])).toEqual([
      ["triggers", ["trigger:Page1/1", "trigger:pages/1"]],
      ["rules", ["rule:1"]],
      ["ratings", ["rating:901"]],
    ]);
  });
});

describe("the content of the facts", () => {
  it("has the texts as plain text, and the risk group of a question", () => {
    const result = factsOf({ questionSet: ok(set((made) => void (made.questionPages[0].questions[1].text = "<b>Shop</b> type"))) });
    expect(ofKind(result, "question")[1]).toMatchObject({ source: { kind: "question", id: "ShopType" }, data: { name: "ShopType", text: "Shop type", page: "Page1", riskGroup: "Main" } });
    expect(ofKind(result, "endorsement")[0].data).toMatchObject({ code: "SYN1", body: "Body & text 1", insurer: "Any insurer" });
  });

  it("has each condition that shows or hides an item", () => {
    const result = factsOf({ questionSet: ok(set((made) => void made.questionPages[1].questionTriggers.push({ action: "Hide", targetQuestion: "BasicPremiumTotal", rules: [{ ...made.pageTriggers[0].rules[0], testValue: HIDDEN_TRIGGER_VALUE }] }))) });
    expect(ofKind(result, "trigger").map(({ source, data }) => [source.id, data])).toEqual([
      ["Page1/1", { action: "Show", targetKind: "question", target: "StockItems", page: "Page1", conditions: [{ question: "ShopType", comparison: "EQUAL", value: "Retail", valueType: "String", column: 1 }] }],
      ["PageCalculation/1", { action: "Hide", targetKind: "question", target: "BasicPremiumTotal", page: "PageCalculation", hidden: true, conditions: [expect.objectContaining({ value: HIDDEN_TRIGGER_VALUE })] }],
      ["pages/1", expect.objectContaining({ action: "Hide", targetKind: "page", target: "PageUnderwriting" })],
    ]);
  });

  it("has the raw parts of a rule beside its words", () => {
    const [rule] = ofKind(factsOf({ rules: ok([refer(1)]) }), "rule");
    expect(rule.data.words).toMatch(/^Refers when/);
    expect(rule.data.conditions).toMatchObject([{ type: "Get Answer", operator: "Equal_To", testValue: "Retail", parameters: [{ name: "QuestionName", value: "ShopType" }] }]);
    expect(rule.data.actions[0].parameters).toContainEqual({ name: "Reason", value: "Made-up reason" });
  });

  it("has one fact for a rating with two record types", () => {
    const ratings = ok([ratingEntry(901, 41, { recordType: "Renewal", riskGroupId: 12 }), ratingEntry(901, 41, { riskGroupId: 12 })]);
    const result = factsOf({ ratings, riskGroups: ok([{ riskGroupId: 12, schemeId: 40001, name: "Contents", defaultInsurer: 5 }]) });
    expect(ofKind(result, "rating").map(({ data }) => [data.riskGroup, data.recordTypes])).toEqual([["Contents", ["FirstPremium", "Renewal"]]]);
    expect(result.counts.ratings).toBe(1);
    expect(gapsOf(factsOf({ ratings, riskGroups: http(500) }), "ratings")[0].text).toContain("risk groups");
  });

  it("gives a gap for a lookup with no name", () => {
    const questionSet = ok(set((made) => void (made.questionPages[0].questions[0].fileLookup = "71")));
    expect(ofKind(factsOf({ questionSet }), "lookup")[0].data).toEqual({ id: 71, name: null });
    expect(gapsOf(factsOf({ questionSet }), "lookups")).toHaveLength(1);
    expect(gapsOf(factsOf({ questionSet, lookups: http(500) }), "lookups")[0].text).toContain("status 500");
  });
});

describe("the notes", () => {
  it("are absent with no gap when the scheme has no notes lookup", () => {
    const result = factsOf();
    expect(result.counts.notes).toBe(0);
    expect(gapsOf(result, "notes")).toEqual([]);
  });

  it("give a gap with the refusal text when the table is broken", () => {
    const table = notesLookup(noteFor("rule", "5001"), noteFor("rule", "5002")).data.lookup;
    const result = factsOf({ notes: ok({ lookup: { ...table, rows: [table.rows[0], table.rows[0]] } }) });
    expect(result.counts.notes).toBeNull();
    expect(ofKind(result, "note")).toEqual([]);
    expect(gapsOf(result, "notes")[0].details).toEqual([expect.stringContaining("Another row has the same item.")]);
  });

  it("carry the warning of the read", () => {
    const notes = ok({ ...notesLookup(noteFor("rule", "5001")).data, warning: "Two lookups have the name." });
    expect(factsOf({ notes }).cautions).toContain("Two lookups have the name.");
  });

  it("do not call an item gone when Assist did not read its list in full", () => {
    const notes = notesLookup(noteFor("rule", "5099"), noteFor("endorsement", "9"), noteFor("endorsement", "1"), noteFor("question", "ShopType"));
    const result = factsOf({ notes, rules: ok([{ ...refer(5099), priority: "high" }]), endorsements: ok({ items: [endorsement(1)], reported: 2 }), questionSet: http(500) });
    expect(Object.fromEntries(ofKind(result, "note").map(({ source, data }) => [sourceKey(source), data.state]))).toEqual({
      "endorsement:1": "found",
      "endorsement:9": "not-checked",
      "question:ShopType": "not-checked",
      "rule:5099": "not-checked",
    });
    expect(result.counts.notes).toBe(4);
  });

  it("find an item whose id differs only in case", () => {
    const [note] = ofKind(factsOf({ notes: notesLookup(noteFor("question", "shoptype")) }), "note");
    expect(note).toMatchObject({ source: { kind: "question", id: "ShopType" }, data: { state: "found" } });
  });
});

describe("what the facts leave out", () => {
  it("has a reason and a count for each part", () => {
    const { leftOut } = factsOf();
    for (const { what, reason } of leftOut) {
      expect(what).not.toBe("");
      expect(reason).not.toBe("");
    }
    const count = (what: string) => leftOut.find((item) => item.what === what)?.count;
    expect(count("validators")).toBe(summaryOf(set()).validators);
    expect(leftOut.map(({ part }) => part)).toEqual(expect.arrayContaining(["scheme", "questions", "rules", "endorsements", "documents", "lookups", "ratings"]));
  });

  it("names a field that Assist does not know", () => {
    const { leftOut } = factsOf({ endorsements: ok({ items: [endorsement(1, 0, { newField: "x" })], reported: 1 }), questionSet: ok({ ...set(), newField: 1 }) });
    expect(leftOut.filter(({ what }) => what.includes("does not know")).map(({ part, count }) => [part, count])).toEqual([["questions", 1], ["endorsements", 1]]);
  });
});
