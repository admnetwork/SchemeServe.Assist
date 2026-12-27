import { describe, expect, it } from "vitest";
import { referenceSet } from "../../../test/acturis-reference";
import { rawRule, validSet } from "../../../test/chat-reads";
import schemeRules from "../../../test/fixtures/rules/scheme-rules.json";
import { endorsement, http, noteFor, notesLookup, ofKind, ok, ratingEntry, rawRating, readsWith, refer, template } from "../../../test/scheme-facts";
import type { ReadResult } from "../chat/tool";
import { ACTURIS_FIXTURES, baseSet, loadActurisFixture } from "../../../test/acturis-units";
import { buildFromUnits } from "../build/acturis-build";
import { NO_CHOICES } from "../build/choices";
import { DEV_TYPE_TABLE } from "../bundle/type-table";
import { parseQuestionSet } from "../question-set/parse";
import { summarizeQuestionSet } from "../question-set/summary";
import { HIDDEN_TRIGGER_VALUE } from "../question-set/row-facts";
import type { QuestionSet } from "../question-set/types";
import { parseRules } from "../rules/parse";
import { rulesInViewOrder } from "../rules/view-groups";
import { insurersToRead, schemeFacts } from "./facts";
import { sourceKey, type FactReads, type InternalReason, type PartName, type SchemeFacts } from "./types";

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
    expect(gapsOf(result, parts[0])[0].text).toMatch(/^Assist could not read .*\. SchemeServe (gave the error \d+|did not permit the read)\./);
  });

  it.each([
    ["rules", { rules: ok([]) }],
    ["endorsements", { endorsements: ok({ items: [], reported: 0 }) }],
    ["ratings", { ratings: ok([]), ratingRecords: new Map() }],
    ["insurers", { insurers: ok([]), rules: ok([refer(1)]), endorsements: ok({ items: [], reported: 0 }), documents: ok({ items: [], reported: 0 }) }],
  ] as [PartName, Partial<FactReads>][])("is not the same as an empty list of %s", (part, over) => {
    const result = factsOf(over);
    expect(result.counts[part]).toBe(0);
    expect(gapsOf(result, part)).toEqual([]);
    expect(result.cautions.filter((caution) => caution.part === part).map(({ text }) => text).join(" ")).toContain(`no ${part.slice(0, -1)}`);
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
    expect(result.counts.rules).toBeNull();
    expect(ofKind(result, "rule")).toHaveLength(schemeRules.length);
    expect(gapsOf(result, "rules")).toEqual([expect.objectContaining({ source: { kind: "rule", id: "5099" } })]);
  });

  it.each(["endorsements", "documents"] as const)("keeps the %s that it read, with a gap for the rest", (part) => {
    const over = part === "endorsements" ? { endorsements: ok({ items: [endorsement(1)], reported: 3 }) } : { documents: ok({ items: [template(1)], reported: 3 }) };
    const result = factsOf(over);
    expect(result.counts[part]).toBeNull();
    expect(ofKind(result, part === "endorsements" ? "endorsement" : "document")).toHaveLength(1);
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
    const held = result.leftOut.filter(({ what }) => what.includes("held back"));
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
    expect(gapsOf(factsOf({ questionSet, lookups: http(500) }), "lookups")[0].text).toContain("SchemeServe gave the error 500.");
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
    expect(factsOf({ notes }).cautions).toContainEqual({ part: "notes", text: "Two lookups have the name." });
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

  it("do not call a rule gone when Assist did not read the question set, and call it gone after a full read", () => {
    const notes = notesLookup(noteFor("rule", "5099"), noteFor("endorsement", "99"));
    const states = (over: Partial<FactReads>) => ofKind(factsOf({ notes, rules: ok([refer(5001)]), ...over }), "note").map(({ data }) => data.state);
    expect(states({ questionSet: http(500) })).toEqual(["not-checked", "not-checked"]);
    expect(states({})).toEqual(["gone", "gone"]);
  });

  it.each([
    [http(403), "Assist could not read the rules. SchemeServe did not permit the read."],
    [http(404), "Assist could not read the rules. SchemeServe gave the error 404."],
    [{ ok: false, kind: "network" }, "Assist could not read the rules. Assist could not connect to SchemeServe."],
    [{ ok: false, kind: "timeout" }, "Assist could not read the rules. SchemeServe did not answer in time."],
    [{ ok: false, kind: "made-up" }, "Assist could not read the rules. The read failed."],
  ] satisfies [FactReads["rules"], string][])("say in words why a read failed: %j", (rules, text) => {
    expect(gapsOf(factsOf({ rules }), "rules")[0].text).toBe(text);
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

// The marks that keep a figure of one insurer out of the version of another insurer (review R1 and R2 of Task 30).

type Part = Parameters<typeof rawRule>[1][number];
type Action = Parameters<typeof rawRule>[2][number];
const ALWAYS: Part = { type: "Always Run", testValue: "" };
const NORMAL: Part = { type: "Get Answer", values: { QuestionName: "ShopType" }, testValue: "Retail" };
const reasonOf = (conditions: Part[], actions: Action[], over: Partial<FactReads> = {}) => ofKind(factsOf({ rules: ok([rawRule(1, conditions, actions)]), ...over }), "rule")[0].mark.internal ?? "none";
const setAnswer = (QuestionName: string, AnswerValue: string): Action => ({ type: "Set Answer", values: { QuestionName, AnswerValue } });
const REFER: Action = { type: "Refer", values: { AuthLevel: "2" } };

// A set with one more question of each kind that matters.
const withFigures = set((made) => {
  const [page] = made.questionPages;
  const like = (formName: string, over: object = {}) => page.questions.push({ ...page.questions[0], formName, ...over });
  like("SiteTotal", { controlType: "Total" });
  like("MinimumPremium");
  like("LoadingPercent");
  like("VoluntaryExcess", { controlType: "Money" });
  like("Hazard", { group: "Calculation" });
  like("Plain", {});
  like("Venue", { controlType: "MultiPage", columns: [{ ...page.questions[2].columns[1], formName: "SiteRate", controlType: "Text" }, { ...page.questions[2].columns[0], formName: "Town" }] });
});
const FIGURES = { questionSet: ok(withFigures), publishedSet: ok(withFigures) };

describe("the mark of an action", () => {
  // Each type of action that Assist knows, with parameters that it can have. A type with no line here fails the test, so a
  // person decides about it.
  const DECISIONS: Record<string, { values?: Record<string, string>; reason: "none" | InternalReason }> = {
    "Include Endorsement": { values: { EndorsementValue: "SYN1" }, reason: "none" },
    Refer: { values: { AuthLevel: "2", Reason: "Made-up" }, reason: "none" },
    "Set Rate": { values: { Rate: "1" }, reason: "commercial" },
    "Set Fee": { values: { QuestionName: "Plain", Fee: "35" }, reason: "commercial" },
    "Set Risk Group Commission": { values: { RiskGroup: "Main", Commission: "17.5" }, reason: "commercial" },
    "Send Email": { reason: "unknown" },
    "Set Excess": { values: { Excess: "100" }, reason: "unknown" },
    "Set Minimum Net Premium": { values: { Premium: "100" }, reason: "commercial" },
    "Set Risk Group Minimum Net Premium": { values: { Premium: "100" }, reason: "commercial" },
    "Add To Excess": { reason: "unknown" },
    "Generate Document": { values: { DocumentName: "Synthetic schedule" }, reason: "none" },
    "Set Non Std Cover": { reason: "unknown" },
    Decline: { values: { Reason: "Made-up" }, reason: "none" },
    "Set Cover": { values: { QuestionName: "BasicPremiumTotal", Cover: "512.50" }, reason: "commercial" },
    "Set Answer": { values: { QuestionName: "BasicPremiumTotal", AnswerValue: "512.50" }, reason: "commercial" },
    "Generate document and send to client": { reason: "unknown" },
    "Generate document and send to client and agent": { reason: "unknown" },
    "Send SMS": { reason: "unknown" },
    "Send Welcome Email (username and password)": { values: { To: "x" }, reason: "withheld" },
    "Set Answer from Lookup Next and Delete": { reason: "unknown" },
    "Set Case Reference from Lookup Next and Delete": { reason: "unknown" },
    "Set Free Trial": { reason: "unknown" },
    "Send Email (Even if Referred)": { reason: "unknown" },
    "Send Http Post": { values: { Url: "x" }, reason: "withheld" },
    "Send Email Template (Even if Referred)": { reason: "unknown" },
    "Send Email Template": { reason: "unknown" },
    "Generate document and send to agent": { reason: "unknown" },
    "Set Import Ref": { reason: "unknown" },
    "Add Client Tag": { reason: "unknown" },
    "Add Policy Tag": { reason: "unknown" },
    "Add Agent Tag": { reason: "unknown" },
    "Remove Endorsement": { values: { EndorsementValue: "SYN1" }, reason: "none" },
    "API Request": { values: { Body: "{}" }, reason: "withheld" },
    "Set Risk Group Insurer Commission": { values: { RiskGroup: "Main", Commission: "17.5" }, reason: "commercial" },
  };
  const known = DEV_TYPE_TABLE.filter(({ kind }) => kind === "action-type").map(({ name }) => name);

  it("has a decision for each type that Assist knows", () => {
    expect(Object.keys(DECISIONS).sort()).toEqual([...known].sort());
  });

  it.each(Object.entries(DECISIONS))("is decided for %s", (type, { values, reason }) => {
    expect(reasonOf([ALWAYS], [{ type, values }], FIGURES)).toBe(reason);
  });

  it.each([["Another Type"], [null]])("is internal for the type %s, which Assist does not know", (type) => {
    expect(reasonOf([ALWAYS], [{ type, values: { Value: "1" } }])).toBe("withheld");
    expect(reasonOf([ALWAYS], [{ type }])).toBe("unknown");
  });
});

describe("the mark of an action that sets an answer or a cover", () => {
  const cases: [string, string, "none" | InternalReason][] = [
    ["BasicPremiumTotal", "[StockValue] * 0.0375", "commercial"],
    ["BasicPremiumTotal", "512.50", "commercial"],
    ["basicpremiumtotal", "512.50", "commercial"],
    ["Plain", "[ShopName_Value]", "commercial"],
    ["Plain", "100*1.75", "commercial"],
    ["Plain", "MAX(10, 20)", "commercial"],
    // A charge of the question, a rating figure, the Calculation group, and the names of figures.
    ["StockItems", "Yes", "commercial"],
    ["StockItems_Value", "10", "commercial"],
    ["StockCharge", "10", "commercial"],
    ["ClaimsFreeDiscount", "10", "commercial"],
    ["SiteTotal", "10", "commercial"],
    ["Hazard", "3", "commercial"],
    ["MinimumPremium", "150", "commercial"],
    ["LoadingPercent", "15", "commercial"],
    ["Venue_SiteRate", "2", "commercial"],
    ["Venue_Row#1_SiteRate", "2", "commercial"],
    // An amount that code cannot place.
    ["VoluntaryExcess", "250", "unknown"],
    ["Plain", "£250", "unknown"],
    ["NotInTheSet", "Yes", "unknown"],
    // No money.
    ["VoluntaryExcess", "0", "none"],
    ["Plain", "Yes", "none"],
    ["Plain", "3", "none"],
    ["Plain", "2026-12-24", "none"],
    ["Venue_Town", "Synthville", "none"],
  ];

  it.each(cases)("is decided for %s set to %s", (question, value, reason) => {
    expect(reasonOf([ALWAYS], [setAnswer(question, value)], FIGURES)).toBe(reason);
    expect(reasonOf([ALWAYS], [{ type: "Set Cover", values: { QuestionName: question, Cover: value } }], FIGURES)).toBe(reason);
  });

  it.each(["questionSet", "publishedSet"] as const)("is unknown when Assist did not read the %s", (part) => {
    expect(reasonOf([ALWAYS], [setAnswer("Plain", "Yes")], { ...FIGURES, [part]: http(500) })).toBe("unknown");
    // The other set shows the figure, so the decision does not need this one.
    expect(reasonOf([ALWAYS], [setAnswer("SiteTotal", "10")], { ...FIGURES, [part]: http(500) })).toBe("commercial");
  });

  it("is commercial when one of the two sets shows a figure", () => {
    const changed = set((made) => void (made.questionPages[0].questions[0].controlType = "Total"));
    expect(reasonOf([ALWAYS], [setAnswer("ShopName", "Yes")], { questionSet: ok(changed) })).toBe("commercial");
    expect(reasonOf([ALWAYS], [setAnswer("ShopName", "Yes")], { publishedSet: ok(changed) })).toBe("commercial");
  });
});

describe("the mark of a condition", () => {
  const formula = (FormulaOne: string): Part => ({ type: "Formula", values: { FormulaOne }, testValue: "True" });
  const cases: [string, Part, "none" | InternalReason][] = [
    ["a normal question", NORMAL, "none"],
    ["an amount that a person gives", { type: "Get Answer", values: { QuestionName: "VoluntaryExcess" }, testValue: "5000" }, "none"],
    ["a premium", { type: "Get Answer", values: { QuestionName: "BasicPremiumTotal" }, testValue: "5000" }, "commercial"],
    ["a question with a charge", { type: "Table Row Count", values: { QuestionName: "StockItems" }, testValue: "3" }, "none"],
    ["a column of a question with a charge", { type: "Get Table Column (by name)", values: { QuestionName: "StockItems", ColumnName: "Value" }, testValue: "5000" }, "none"],
    ["a column index of a question with a charge", { type: "Get Table Column", values: { QuestionName: "StockItems", ColumnIndex: "2" }, testValue: "5000" }, "none"],
    ["a formula of a question with a charge", formula("[StockItems_Row#1_Value] > 5000"), "none"],
    ["a pattern, whose brackets are no reference", { ...NORMAL, operator: "Regular_Expression", testValue: "^[A-Z]+$" }, "none"],
    ["the amount of a charge", { type: "Get Answer", values: { QuestionName: "StockCharge" }, testValue: "3" }, "commercial"],
    ["a question of the Calculation group", { type: "Get Answer", values: { QuestionName: "Hazard" }, testValue: "3" }, "commercial"],
    ["a rating figure", { type: "Get Answer", values: { QuestionName: "SiteTotal" }, testValue: "3" }, "commercial"],
    ["a name with a money word", { type: "Get Answer", values: { QuestionName: "MinimumPremium" }, testValue: "3" }, "commercial"],
    ["a column with a rate", { type: "Get Multipage Child (by name)", values: { QuestionName: "Venue", ColumnName: "SiteRate" }, testValue: "3" }, "commercial"],
    ["a normal column", { type: "Get Multipage Child (by name)", values: { QuestionName: "Venue", ColumnName: "Town" }, testValue: "x" }, "none"],
    ["a column index of a table with a rate", { type: "Get Multipage", values: { QuestionName: "Venue", ColumnIndex: "2" }, testValue: "5" }, "commercial"],
    ["a question that is not in the set", { type: "Get Answer", values: { QuestionName: "NotInTheSet" }, testValue: "x" }, "unknown"],
    ["a formula of normal answers", formula("[VoluntaryExcess_Value] > 5000"), "none"],
    ["a formula of a premium", formula("[BasicPremiumTotal_Value] > 5000"), "commercial"],
    ["a formula of a rate", formula("[Plain_Rate] > 2"), "commercial"],
    ["a formula of a figure of the record", formula("[Record.TotalPremium] > 5000"), "commercial"],
    ["a formula of the status", formula('[Record.Status] = "Quotation"'), "none"],
    ["a formula of an endorsement", formula('[Record].HasEndorsement("SYN1")'), "none"],
    ["a formula of an unknown name", formula("[NotInTheSet_Value] > 5"), "unknown"],
    ["a test value with a premium", { ...NORMAL, testValue: "[BasicPremiumTotal_Value]" }, "commercial"],
    ["a result of the rating", { type: "Get Result", values: { QuestionName: "Plain" }, testValue: "5" }, "unknown"],
  ];

  it.each(cases)("is decided for %s", (_name, condition, reason) => {
    expect(reasonOf([condition], [REFER], FIGURES)).toBe(reason);
  });

  // The words of the name count, and not a part of a word. A load and a discount are also normal words of a risk.
  it.each([
    ["MaximumFloorLoad", "none"], ["LoadingBay", "none"], ["LoadBearingWalls", "none"], ["DiscountStore", "none"], ["CorporateClient", "none"], ["RateableValue", "none"],
    ["Description", "none"], ["Taxi", "none"], ["Coffee", "none"], ["Decommissioning", "none"],
    ["TargetPremium", "commercial"], ["target_rate", "commercial"], ["PolicyFee2", "commercial"], ["BrokerCommission", "commercial"], ["IPTTotal", "commercial"], ["LocalTax", "commercial"],
  ])("reads the words of the name %s", (name, reason) => {
    const named = ok(set((made) => void made.questionPages[0].questions.push({ ...made.questionPages[0].questions[0], formName: name })));
    expect(reasonOf([{ type: "Get Answer", values: { QuestionName: name }, testValue: "3" }], [REFER], { questionSet: named, publishedSet: named })).toBe(reason);
  });

  it("is unknown for a question with a charge when Assist did not read a set", () => {
    const rows: Part = { type: "Table Row Count", values: { QuestionName: "StockItems" }, testValue: "3" };
    expect(reasonOf([rows], [REFER], { publishedSet: http(500) })).toBe("unknown");
    expect(reasonOf([ALWAYS], [setAnswer("StockItems", "Yes")], { publishedSet: http(500) })).toBe("commercial");
  });

  it("is internal for each type that has no words", () => {
    const worded = ["Get Answer", "Get Multipage Child (by name)", "Get Table Column (by name)", "Get Table Column", "Get Multipage", "Table Row Count", "Always Run", "Formula"];
    for (const { name } of DEV_TYPE_TABLE.filter(({ kind, name }) => kind === "condition-type" && !worded.includes(name))) {
      expect([name, reasonOf([{ type: name, testValue: "" }], [REFER])]).toEqual([name, "unknown"]);
    }
  });
});

describe("the mark of a trigger", () => {
  const triggerOf = (over: object) =>
    ofKind(factsOf({ questionSet: ok(set((made) => {
      made.questionPages[0].questions = withFigures.questionPages[0].questions;
      const [trigger] = made.questionPages[0].questionTriggers;
      trigger.rules = [{ ...trigger.rules[0], testParameterColumnIndex: 0, ...over }];
    })) }), "trigger")[0].mark;

  it.each([
    ["a normal answer", {}, "none"],
    ["a premium", { testQuestionName: "BasicPremiumTotal", testValue: "5000" }, "commercial"],
    ["a question with a charge", { testQuestionName: "StockItems", testParameterColumnIndex: 2, testValue: "5000" }, "none"],
    ["a column alone of a question with a charge", { testQuestionName: "Value", testValue: "5000" }, "none"],
    ["the amount of a charge", { testQuestionName: "StockCharge", testValue: "3" }, "commercial"],
    ["a table with a rate", { testQuestionName: "Venue", testParameterColumnIndex: 2, testValue: "5" }, "commercial"],
    ["a bare column with a rate", { testQuestionName: "SiteRate", testValue: "5" }, "commercial"],
    ["another field that is a premium", { testValueType: "Field", testValue: "MinimumPremium" }, "commercial"],
    ["a question that is not in the set", { testQuestionName: "NotInTheSet" }, "unknown"],
    ["no question", { testQuestionName: null }, "unknown"],
    ["a value that code held back", { testQuestionName: "Plain", testValue: "Bearer synthetic" }, "withheld"],
    ["a hidden target", { testQuestionName: "BasicPremiumTotal", testValue: HIDDEN_TRIGGER_VALUE }, "none"],
  ])("is decided for %s", (_name, over, reason) => {
    const { insurer, internal } = triggerOf(over);
    expect([insurer, internal ?? "none"]).toEqual(["any", reason]);
  });
});

// A money word in the name of a question makes a test commercial only when the test can show a figure.
describe("the mark of a test of a question with a money word in its name", () => {
  const { units } = loadActurisFixture(ACTURIS_FIXTURES.commercialCombined);
  const { set: combined } = buildFromUnits({ units, base: baseSet(), choices: NO_CHOICES });
  const BOTH = { questionSet: ok(combined), publishedSet: ok(combined) };
  const FEE = "EntertainmentActivityIsAFeeChargedForThisActivity1";
  const ofFee = (testValue: string, operator = "Equal_To"): Part => ({ type: "Get Multipage Child (by name)", values: { QuestionName: "Trade", ColumnName: FEE }, testValue, operator });

  it("has the fee questions in the Commercial Combined workbook", () => {
    const trade = combined.questionPages.flatMap(({ questions }) => questions).find(({ formName }) => formName === "Trade");
    expect(trade?.columns.filter(({ formName }) => formName?.includes("IsAFeeCharged"))).toHaveLength(20);
  });

  it.each([
    ["Yes", "Equal_To", "none"],
    ["No", "Not_Equal_To", "none"],
    ["", "Equal_To", "none"],
    ["", "Not_Equal_To", "none"],
    ["Yes, No", "Contained_In_List", "none"],
    ["50", "Greater_Than", "commercial"],
    ["Yes 5", "Contains", "commercial"],
    ["\u00bd", "Equal_To", "commercial"],
    ["\u00a3", "Contains", "commercial"],
    ["^[A-Z]+$", "Regular_Expression", "commercial"],
    ["Synthetic fees", "In_File", "commercial"],
    ["[Trade_Row#1_TradeBusinessDescription]", "Equal_To", "commercial"],
    [`Trade_${FEE}`, "Equal_To", "commercial"],
  ])("is decided for the value %j with %s", (value, operator, reason) => {
    expect(reasonOf([ofFee(value, operator)], [REFER], BOTH)).toBe(reason);
  });

  it("is not commercial for the digit of a row count or of a column index", () => {
    const rows = (testValue: string): Part => ({ type: "Table Row Count", values: { QuestionName: "Trade" }, operator: "Greater_Than", testValue });
    const cell = (testValue: string): Part => ({ type: "Get Multipage", values: { QuestionName: "Trade", ColumnIndex: "12" }, testValue });
    expect(reasonOf([rows("3")], [REFER], BOTH)).toBe("none");
    expect(reasonOf([cell("Yes")], [REFER], BOTH)).toBe("none");
    // The base of the index is not known, so the value 50 can be a fee.
    expect(reasonOf([cell("50")], [REFER], BOTH)).toBe("commercial");
    const named = ok(set((made) => void (made.questionPages[0].questions[2].formName = "AgreedFees")));
    expect(reasonOf([{ type: "Table Row Count", values: { QuestionName: "AgreedFees" }, testValue: "3" }], [REFER], { questionSet: named, publishedSet: named })).toBe("none");
  });

  it("is commercial for a formula, and for an answer that a rule sets", () => {
    expect(reasonOf([{ type: "Formula", values: { FormulaOne: `[Trade_Row#1_${FEE}] = "Yes"` }, testValue: "True" }], [REFER], BOTH)).toBe("commercial");
    expect(reasonOf([ALWAYS], [setAnswer(`Trade_${FEE}`, "Yes")], BOTH)).toBe("commercial");
  });

  it.each(["BasicPremiumTotal", "Hazard", "SiteTotal", "StockCharge"])("does not open %s, which is a figure for another reason", (QuestionName) => {
    expect(reasonOf([{ type: "Get Answer", values: { QuestionName }, testValue: "Yes" }], [REFER], FIGURES)).toBe("commercial");
    expect(reasonOf([{ type: "Get Answer", values: { QuestionName }, testValue: "" }], [REFER], FIGURES)).toBe("commercial");
  });

  it("stays unknown when Assist did not read a set", () => {
    expect(reasonOf([ofFee("Yes")], [REFER], { ...BOTH, publishedSet: http(500) })).toBe("unknown");
  });

  it.each([
    [{ testValue: "Yes" }, undefined],
    [{ testValue: "" }, undefined],
    [{ testValue: null }, undefined],
    [{ testValue: "Yes", testParameterColumnIndex: 3, testQuestionName: "Trade" }, undefined],
    [{ testValue: "50" }, "commercial"],
    [{ testValue: "50", testParameterColumnIndex: 3, testQuestionName: "Trade" }, "commercial"],
    [{ testValue: "TradeBusinessDescription", testValueType: "Field" }, "commercial"],
    [{ testValue: "Yes", testType: "IN_LOOKUP" }, "commercial"],
    [{ testValue: "Yes", testValueType: "Lookup" }, "commercial"],
    [{ testValue: "Yes", testParameter: "Synthetic fees 2" }, "commercial"],
  ])("is decided for a trigger with %j", (over, reason) => {
    const base = set().questionPages[0].questionTriggers[0];
    const questionSet = ok({ ...combined, pageTriggers: [], questionPages: combined.questionPages.map((page, index) => ({ ...page, questionTriggers: index === 0 ? [{ ...base, rules: [{ ...base.rules[0], testQuestionName: FEE, testParameterColumnIndex: 0, ...over }] }] : [] })) } as QuestionSet);
    const [trigger] = ofKind(factsOf({ questionSet }), "trigger");
    expect(trigger.mark.internal).toBe(reason);
  });
});

// The points R3, R4, O7, O8, and O10 of the review.
describe("a figure in a question that code does not know as a figure", () => {
  const more = set((made) => {
    const [page] = made.questionPages;
    const like = (formName: string, over: object = {}) => page.questions.push({ ...page.questions[0], formName, helpText: null, text: "Synthetic question", ...over });
    like("TerrorismFactor");
    like("DiscountForAlarm", { controlType: "Percentage" });
    like("Q18", { controlType: "Percentage", text: "Commercial loading" });
    like("LoadingBay");
    like("DiscountStore");
    like("BrokerageAgreed");
    like("Q17", { text: "Target <b>premium</b>" });
  });
  const MORE = { questionSet: ok(more), publishedSet: ok(more) };

  it.each([
    ["0.0375", "unknown"], ["1.25", "unknown"], [".5", "unknown"], ["0,0375", "unknown"], ["15%", "unknown"], ["0.35 per mille", "unknown"], ["3 per mille", "unknown"], ["3 \u2030", "unknown"], ["15 per cent", "unknown"],
    ["3", "none"], ["1,000", "none"], ["24.12.2026", "none"], ["Yes", "none"], ["Band 3.", "none"],
  ])("is decided for a rule that sets it to %s", (value, reason) => {
    expect(reasonOf([ALWAYS], [setAnswer("TerrorismFactor", value)], MORE)).toBe(reason);
    expect(reasonOf([ALWAYS], [{ type: "Set Cover", values: { QuestionName: "TerrorismFactor", Cover: value } }], MORE)).toBe(reason);
  });

  it.each([
    ["DiscountForAlarm", "15", "commercial"], ["DiscountForAlarm", "", "none"], ["Q18", "15", "commercial"], ["LoadingBay", "3", "none"], ["DiscountStore", "3", "none"],
    ["BrokerageAgreed", "15", "commercial"], ["BrokerageAgreed", "Yes", "none"], ["Q17", "5000", "commercial"], ["Q17", "Yes", "none"], ["Q17", "", "none"],
  ])("is decided for a test of %s with %j", (QuestionName, testValue, reason) => {
    expect(reasonOf([{ type: "Get Answer", values: { QuestionName }, testValue }], [REFER], MORE)).toBe(reason);
  });

  it("reads the money words of the question text in a rule that sets the question to a figure", () => {
    expect(reasonOf([ALWAYS], [setAnswer("Q17", "500")], MORE)).toBe("commercial");
    expect(reasonOf([ALWAYS], [setAnswer("Q17", "Yes")], MORE)).toBe("none");
  });

  it.each([
    ["[StockItems_Row#1_Value] * 0.0375 > 500", "commercial"], ["[StockItems_Row#1_Value] > 500", "none"], ['[ShopType_Value] = "Retail"', "none"],
  ])("is decided for the condition formula %s", (FormulaOne, reason) => {
    expect(reasonOf([{ type: "Formula", values: { FormulaOne }, testValue: "True" }], [REFER], MORE)).toBe(reason);
  });

  const option = (value: string) => ({ key: value, value });
  const markOf = (over: object, column = false) => {
    const questionSet = ok(set((made) => {
      const [page] = made.questionPages;
      const base = { ...page.questions[0], helpText: null, text: "Synthetic question", ...(column ? {} : over) };
      page.questions = [{ ...base, columns: column ? [{ ...page.questions[2].columns[0], text: "Synthetic column", ...over }] : [] }];
    }));
    return ofKind(factsOf({ questionSet }), "question")[0].mark;
  };

  it.each([
    ["options with a rate", { formName: "BrokerCommission", options: [option("17.5%"), option("20%")] }, "commercial"],
    ["options with a key that is a rate", { formName: "BrokerCommission", options: [{ key: "20", value: "Twenty" }] }, "commercial"],
    ["options with no figure", { formName: "BrokerCommission", options: [option("Yes"), option("No")] }, undefined],
    ["a help text with a rate", { formName: "BrokerCommission", helpText: "Usually 17.5%" }, "commercial"],
    ["an info text with a rate", { formName: "BrokerCommission", infoText: "Usually 17.5%" }, "commercial"],
    ["a link text with a rate", { formName: "BrokerCommission", linkText: "See 17.5%" }, "commercial"],
    ["a text with a rate", { formName: "Q1", text: "Is the rate 5%?" }, "commercial"],
    ["a text with a money word and no figure", { formName: "Q1", text: "Target premium" }, undefined],
    ["a text with the number of its row", { formName: "Q1", text: "Activity 1: Is a fee charged" }, undefined],
    ["the character code of a mark", { formName: "BrokerCommission", options: [option("Broker&#39;s")] }, undefined],
    ["options of a normal question", { formName: "Storeys", options: [option("1"), option("2")] }, undefined],
    ["options of a discount in per cent", { formName: "AlarmDiscount", controlType: "Percentage", options: [option("5")] }, "commercial"],
  ])("is decided for %s", (_name, over, internal) => {
    const mark = internal === undefined ? { insurer: "any" } : { insurer: "any", internal };
    expect(markOf(over)).toEqual(mark);
    expect(markOf(over, true)).toEqual(mark);
  });

  it("makes a question on the calculation page commercial only when it shows a figure", () => {
    const calculation = (helpText: string | null) =>
      ofKind(factsOf({ questionSet: ok(set((made) => void (made.questionPages[1].questions[0].helpText = helpText))) }), "question").find(({ data }) => data.name === "BasicPremiumTotal")?.mark;
    expect(calculation(null)).toEqual({ insurer: "any" });
    expect(calculation("At least 150")).toEqual({ insurer: "any", internal: "commercial" });
  });

  it.each(Object.values(ACTURIS_FIXTURES))("hides no test with Yes, and no question, of the workbook %s", (file) => {
    const { units } = loadActurisFixture(file);
    const { set: built } = buildFromUnits({ units, base: baseSet(), choices: NO_CHOICES });
    const names = built.questionPages.flatMap(({ questions }) => questions.flatMap(({ formName, columns }) => [formName ?? "", ...columns.map((column) => `${formName}_${column.formName}`)]));
    const tests = names.flatMap((QuestionName, index) => [
      rawRule(index * 3 + 1, [{ type: "Get Answer", values: { QuestionName }, testValue: "Yes" }], [REFER]),
      rawRule(index * 3 + 2, [{ type: "Get Answer", values: { QuestionName }, testValue: "", operator: "Not_Equal_To" }], [REFER]),
      rawRule(index * 3 + 3, [ALWAYS], [setAnswer(QuestionName, "Yes")]),
    ]);
    const result = factsOf({ questionSet: ok(built), publishedSet: ok(built), rules: ok(tests) });
    const hidden = ofKind(result, "rule").filter(({ mark }) => mark.internal !== undefined).map(({ data }) => ({ name: names[Math.floor((data.ruleId - 1) / 3)], sets: data.ruleId % 3 === 0 }));
    expect(hidden.filter(({ sets }) => !sets)).toEqual([]);
    // A rule that sets one of these is commercial by the word of its name, as before.
    expect(hidden.every(({ name }) => /IsAFeeCharged|LoadBearing/.test(name))).toBe(true);
    expect(hidden).toHaveLength(file === ACTURIS_FIXTURES.commercialCombined ? 21 : 0);
    expect(ofKind(result, "question").filter(({ mark }) => mark.internal !== undefined).map(({ source }) => source.id)).toEqual([]);
  });
});

describe("the mark of a default insurer and of a rating", () => {
  it("makes a default insurer internal when Assist cannot see that it is on the scheme", () => {
    const marks = (over: Partial<FactReads>) => ofKind(factsOf(over), "default-insurer").map(({ mark }) => mark);
    expect(marks({})).toEqual([{ insurer: 5 }]);
    expect(marks({ insurers: http(500) })).toEqual([{ insurer: 5, internal: "unknown" }]);
    expect(marks({ insurers: ok([{ insurerId: 41, name: "Synthetic Mutual" }]), otherInsurers: new Map([[5, ok("Synthetic Fire")]]) })).toEqual([{ insurer: 5, internal: "unknown" }]);
  });

  it("makes a rating internal when code held back a part, does not know a part, or did not read it", () => {
    const marks = (record: ReadResult<unknown>) => {
      const result = factsOf({ ratingRecords: new Map([[901, record]]) });
      return [...ofKind(result, "rating"), ...ofKind(result, "rating-values")].map(({ mark }) => mark);
    };
    const withheld = { insurer: 41, internal: "withheld" };
    expect(marks(ok(rawRating(901, [{ name: "GetApiResponse", parameter: "ShopType|x", value: "1" }], [])))).toEqual([withheld, withheld]);
    expect(marks(ok(rawRating(901, [{ name: "NewKindOfItem", value: "1" }], [])))).toEqual([withheld, withheld]);
    expect(marks(ok(rawRating(901, [{ name: "Answer", parameter: "ApiPassword", value: "x" }], [])))).toEqual([withheld, withheld]);
    expect(marks(http(500))).toEqual([{ insurer: 41, internal: "unknown" }]);
  });
});

describe("the parts of the review", () => {
  it.each([null, " "])("gives a gap for a risk group with the name %j", (name) => {
    const result = factsOf({ questionSet: ok(set((made) => void (made.riskGroups[0].name = name))) });
    expect(gapsOf(result, "riskGroups")).toEqual([expect.objectContaining({ source: { kind: "risk-group", id: "#1" } })]);
    expect(ofKind(result, "risk-group")[0].source.id).toBe("#1");
  });

  it.each([[ok([])], [ok([{ riskGroupId: 12, schemeId: 40001, name: " ", defaultInsurer: 5 }])]])("gives a gap for a rating whose risk group has no name in the list", (riskGroups) => {
    const result = factsOf({ ratings: ok([ratingEntry(901, 41, { riskGroupId: 12 })]), riskGroups });
    expect(ofKind(result, "rating")[0].data.riskGroup).toBe("Risk group 12");
    expect(gapsOf(result, "ratings")).toEqual([{ part: "ratings", source: { kind: "rating", id: "901" }, text: "SchemeServe gave no name for risk group 12. Rating 901 shows the id." }]);
  });

  it("gives no count for a list with no item when SchemeServe reported some", () => {
    expect(factsOf({ endorsements: ok({ items: [], reported: 4 }) }).counts.endorsements).toBeNull();
    expect(factsOf({ documents: ok({ items: [], reported: 4 }) }).counts.documents).toBeNull();
  });

  it("gives the column that a charge applies to", () => {
    expect(ofKind(factsOf(), "charge").find(({ data }) => data.systemId === "StockCharge")?.data.coverColumn).toBe("Value");
  });

  it("names the warning texts of the triggers, the display of the risk groups, and the new fields of a rule, with their items", () => {
    const questionSet = ok({ ...set((made) => void (made.questionPages[0].questionTriggers[0].rules[0].warningText = "Made-up")) });
    const rule = refer(7) as Record<string, unknown> & { actions: object[] };
    const rules = ok([refer(6), { ...rule, newField: 1, actions: [{ ...rule.actions[0], newPart: 1 }] }]);
    const { leftOut } = factsOf({ questionSet, rules });
    const lineOf = (part: string, text: string) => leftOut.find((line) => line.part === part && line.what.includes(text));
    expect(lineOf("triggers", "warning")).toMatchObject({ count: 1, items: [{ kind: "trigger", id: "Page1/1" }] });
    expect(lineOf("riskGroups", "colour")).toMatchObject({ count: 2, items: [{ kind: "risk-group", id: "Main" }, { kind: "risk-group", id: "Contents" }] });
    expect(lineOf("rules", "does not know")).toMatchObject({ what: "fields that Assist does not know: newField, newPart", count: 2, items: [{ kind: "rule", id: "7" }] });
  });

  it("gives the source of each counted line of the question set", () => {
    const questionSet = set() as QuestionSet & { questionPages: { questions: { newField?: number }[] }[] };
    questionSet.questionPages[0].questions[1].newField = 1;
    const { leftOut } = factsOf({ questionSet: ok(questionSet) });
    const itemsOf = (what: string) => leftOut.find((line) => line.part === "questions" && line.what.startsWith(what))?.items?.map(sourceKey);
    expect(itemsOf("fields that")).toEqual(["question:ShopType"]);
    expect(itemsOf("validators")).toEqual(["page:Page1"]);
    expect(itemsOf("default values")).toEqual(["question:ShopType", "question:StockItems", "question:BasicPremiumTotal"]);
  });

  it("gives a part to each caution", () => {
    for (const caution of factsOf().cautions) expect(caution).toEqual({ part: expect.any(String), text: expect.any(String) });
  });
});
