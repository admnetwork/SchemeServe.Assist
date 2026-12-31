import { describe, expect, it } from "vitest";
import { rawRule } from "../../../test/chat-reads";
import { endorsement, http, ofKind, ok, ratingEntry, rawRating, readsWith, refer } from "../../../test/scheme-facts";
import { AUTHOR, FABRIKANT, INTERNAL_IDS, MUTUAL, OTHERS, QUILLON, stripTags, threeEndorsements, threeFacts, threeReads, threeRules, threeSet } from "../../../test/three-insurers";
import { HIDDEN_TRIGGER_VALUE } from "../question-set/row-facts";
import { schemeFacts } from "./facts";
import { insurerVersion, insurersOf, type InsurerChoice, type InsurerVersion } from "./insurer";
import { buildSummary, sentItem, summaryInput, summaryUnits } from "./summary";
import type { FactReads, SchemeFacts } from "./types";

// The facts of the version for one insurer (slice 13 Task 34). Every name and value is made up. test/three-insurers.ts plants data of two
// other insurers in each kind of item.

const versionOf = (choice: Partial<InsurerChoice> = {}, over: Partial<FactReads> = {}, facts: SchemeFacts = threeFacts(over)) => insurerVersion(facts, { insurerId: MUTUAL.insurerId, notes: new Set(), ...choice });
const allNotes = new Set(["scheme:40001", "page:Page1", "question:ShopType", "rule:5101", "rule:5103", "endorsement:8103", "rule:5999"]);
const textOf = (version: InsurerVersion) => JSON.stringify(version.facts);
const leftIds = ({ left }: InsurerVersion, kind: string) => left.filter(({ source }) => source.kind === kind).map(({ source }) => source.id);
const whyOf = ({ left }: InsurerVersion, kind: string, id: string) => left.find(({ source }) => source.kind === kind && source.id === id)?.why;

describe("the facts for one insurer", () => {
  it.each([["no rating values", false], ["rating values", true]])("have nothing of another insurer, with %s and each note", (_name, ratingValues) => {
    const text = textOf(versionOf({ ratingValues, notes: allNotes }));
    expect(OTHERS.filter((other) => text.includes(other))).toEqual([]);
    expect(text).not.toMatch(/any insurer|other insurer/i);
  });

  it("have no id of SchemeServe and no name of an author", () => {
    const text = textOf(versionOf({ ratingValues: true, notes: allNotes }));
    expect([...INTERNAL_IDS, AUTHOR].filter((id) => new RegExp(`(?<![A-Za-z0-9])${id}(?![A-Za-z0-9])`).test(text))).toEqual([]);
  });

  it("have the rules of this insurer and those for each insurer, with new numbers and places", () => {
    const rules = ofKind(versionOf().facts, "rule");
    expect(rules.map(({ data, source }) => [data.ruleId, source.id, data.position, data.words])).toEqual([
      [1, "1", 1, "Refers when the answer to “Shop type” is Retail"],
      [2, "2", 2, "Generates document General schedule, sends email when the answer to “Shop type” is Retail"],
      [3, "3", 3, "Declines when the answer to “Shop type” is Wholesale"],
      [4, "4", 4, "Adds endorsement MUT1 when the answer to “Shop type” is Retail"],
    ]);
    // Each one names this insurer, so no word says that a rule is for more of them.
    expect(new Set(rules.map(({ data }) => data.insurer))).toEqual(new Set([MUTUAL.name]));
  });

  it("have the endorsements, the documents, and the ratings of this insurer and those for each insurer", () => {
    const { facts } = versionOf();
    expect(ofKind(facts, "endorsement").map(({ data }) => [data.id, data.code])).toEqual([[1, "GEN1"], [2, "MUT1"]]);
    expect(ofKind(facts, "document").map(({ data }) => data.name)).toEqual(["General schedule", "Mutual schedule"]);
    expect(ofKind(facts, "rating").map(({ data }) => data.ratingId)).toEqual([1]);
    expect(ofKind(facts, "insurer").map(({ data }) => data.name)).toEqual([MUTUAL.name]);
    expect(ofKind(facts, "default-insurer")).toEqual([]);
  });

  it("have no figure of the price when the person did not ask for the rating values", () => {
    const without = versionOf();
    expect(["31.75", "0.0375", "1.5"].filter((figure) => textOf(without).includes(figure))).toEqual([]);
    expect([...ofKind(without.facts, "charge"), ...ofKind(without.facts, "rating-values")]).toEqual([]);
    expect(whyOf(without, "rule", "5108")).toBe("price");
    // The factors have names and no figure.
    expect(ofKind(without.facts, "rating")[0]!.data.factors).toEqual([{ kind: "condition", name: "Answer", questions: ["“Shop type” (question 2)"] }, { kind: "action", name: "Set rate", questions: ["“Basic Premium Total” (question 6)"] }]);
  });

  it("have the figures of this insurer and of the whole scheme when the person asks", () => {
    const { facts } = versionOf({ ratingValues: true });
    expect(ofKind(facts, "rating-values")).toHaveLength(1);
    expect(ofKind(facts, "charge").flatMap(({ data }) => data.value ?? [])).toEqual([1.5, 25, 0.0375]);
    expect(JSON.stringify(facts)).toContain("31.75");
  });

  it("give the same facts for no answer and for the answer No", () => {
    const facts = threeFacts();
    expect(versionOf({ ratingValues: false }, {}, facts).facts).toEqual(versionOf({}, {}, facts).facts);
  });
});

describe("what stays out", () => {
  it("is in the list for the person, with the reason", () => {
    const version = versionOf();
    expect(leftIds(version, "rule").sort()).toEqual(["5103", "5104", "5105", "5106", "5108", "5109", "5110", "5111", "5112", "5114", "5115"]);
    expect(version.rulesLeft).toBe(11);
    expect(Object.fromEntries(["5103", "5105", "5106", "5110", "5111", "5112", "5114", "5115"].map((id) => [id, whyOf(version, "rule", id)]))).toEqual({
      5103: "other", 5105: "names", 5106: "names", 5110: "names-insurer", 5111: "names", 5112: "no-text", 5114: "names-unknown", 5115: "names-insurer",
    });
    expect(leftIds(version, "endorsement")).toEqual(["8103", "8104", "8105"]);
    expect(whyOf(version, "endorsement", "8105")).toBe("unknown");
    expect(leftIds(version, "document")).toEqual(["8203", "8204"]);
    expect(leftIds(version, "rating").sort()).toEqual(["9001", "9002", "9002", "9003", "9003"]);
  });

  it("has a rule and a trigger that test the name of another insurer, and asks about those on a question about an insurer", () => {
    const set = threeSet(({ questionPages: [page] }) => {
      const like = page!.questions.find(({ formName }) => formName === "ShopName")!;
      page!.questions.push({ ...like, formName: "PreferredInsurer", text: "Preferred choice" }, { ...like, formName: "Choice", text: "Which panel do you want?" });
      const [trigger] = page!.questionTriggers;
      page!.questionTriggers = [trigger!, { ...trigger!, rules: [{ ...trigger!.rules[0]!, testQuestionName: "Choice" }] }, { ...trigger!, rules: [{ ...trigger!.rules[0]!, testValue: "Quillon" }] }];
    });
    const test = (question: string, testValue: string) => [{ type: "Get Answer", values: { QuestionName: question }, testValue }];
    const rules = [[5201, "PreferredInsurer", "Panel B", 0], [5202, "Choice", "B", 0], [5203, "ShopType", "Quillon", 0], [5204, "PreferredInsurer", "Panel A", 7041], [5205, "ShopType", "Retail", 0]] as const;
    const version = versionOf({}, { questionSet: ok(set), publishedSet: ok(set), rules: ok(rules.map(([id, question, value, insurerId]) => rawRule(id, test(question, value), [{ type: "Refer", values: { Reason: "Capacity ends" } }], { insurerId }))) });
    expect(version.left.filter(({ kind }) => kind === "rule").map(({ source, why }) => [source.id, why])).toEqual([["5203", "names-insurer"]]);
    expect(version.left.filter(({ kind }) => kind === "trigger").map(({ source, why }) => [source.id, why])).toEqual([["Page1/3", "names-insurer"]]);
    // 5204 is a rule of this insurer, so it needs no decision.
    expect(version.asks.map(({ questions, texts }) => [questions, texts])).toEqual([
      [["Preferred choice"], ["Preferred choice", "The trading name."]],
      [["Which panel do you want?"], ["Which panel do you want?", "The trading name."]],
      [["Which panel do you want?"], ["Show: the question “Stock items”, when “Which panel do you want?” is “Retail”"]],
      [["Preferred choice"], ["Refers when the answer to “Preferred choice” is Panel B", "Capacity ends"]],
      [["Which panel do you want?"], ["Refers when the answer to “Which panel do you want?” is B", "Capacity ends"]],
    ]);
  });

  it("has a rule that is off, and the values of a rating that names an endorsement outside the document", () => {
    const rating = rawRating(9001, [{ name: "Answer", parameter: "ShopType", value: "Retail" }], [{ name: "IncludeEndorsement", parameter: "FAB9", value: "" }, { name: "SetRate", parameter: "BasicPremiumTotal", value: "0.0375" }], { insurerId: 7041 });
    const reads = { rules: ok([refer(5101), refer(5102, 0, { enabled: false })]), ratingRecords: new Map([[9001, ok(rating)]]) };
    const version = versionOf({ ratingValues: true }, reads);
    expect(whyOf(version, "rule", "5102")).toBe("off");
    expect(ofKind(version.facts, "rating-values")).toEqual([]);
    expect(ofKind(version.facts, "rating")[0]!.data.factors!.map(({ name }) => name)).toEqual(["Answer", "Set rate"]);
    expect(version.parts.map(({ source, text }) => [source.id, text])).toEqual([["9001", "table 1, row 1: IncludeEndorsement FAB9"]]);
  });

  // A row that loses one of its conditions gives a false rate. A raw name tells what is hidden.
  const RETAIL = { name: "Answer", parameter: "ShopType", value: "Retail" };
  const RATE = { name: "SetRate", parameter: "BasicPremiumTotal", value: "0.0375" };
  const rated = (conditions: Parameters<typeof rawRating>[1], actions: Parameters<typeof rawRating>[2] = [RATE]) => ({ ratingRecords: new Map([[9001, ok(rawRating(9001, conditions, actions, { insurerId: 7041 }))]]) });
  it.each<[string, Parameters<typeof rated>, RegExp]>([
    ["a formula on a question that Assist does not find", [[RETAIL, { name: "Formula", parameter: "[GoneQ_Value] > 5", value: "true" }]], /GoneQ/],
    ["an answer to a question that Assist does not find", [[RETAIL, { name: "Answer", parameter: "GoneQuestion", value: "Yes" }]], /GoneQuestion/],
    ["a question whose id is a normal word", [[RETAIL, { name: "Answer", parameter: "Postcode", value: "B1" }]], /Postcode/],
    ["a question after a colon", [[RETAIL, { name: "Answer:Postcode", value: "B1" }]], /Postcode/],
    ["a lookup", [[RETAIL, { name: "AnswerLookup", parameter: "ShopType|Heliotrope", value: "B1" }]], /Heliotrope/],
    ["an endorsement in an action", [[RETAIL], [RATE, { name: "IncludeEndorsement", value: "FAB9" }]], /FAB9/],
    ["a risk group that Assist does not find", [[RETAIL], [RATE, { name: "SetRiskGroupMinNet:Vermilion", value: "20" }]], /Vermilion/],
  ])("has all the values of a rating with a hidden part: %s", (_name, [conditions, actions], raw) => {
    const version = versionOf({ ratingValues: true }, rated(conditions, actions));
    expect(ofKind(version.facts, "rating-values")).toEqual([]);
    expect(textOf(version)).not.toMatch(raw);
    expect(textOf(version)).not.toContain("0.0375\"");
    expect(version.parts).toHaveLength(1);
    expect(version.parts[0]!.text).toMatch(/^table 1, row 1: /);
    expect(version.parts[0]!.text).toMatch(raw);
    expect(whyOf(version, "rating", "9001")).toMatch(/^names/);
  });

  it.each<[string, Parameters<typeof rated>[0][number], string]>([
    ["a lookup", { name: "AnswerLookup", parameter: "ShopType|Heliotrope", value: "B1" }, "names-unknown"],
    ["a tag", { name: "HasTag", value: "Old" }, "no-words"],
    ["an account", { name: "AccountRef", value: "A1" }, "no-words"],
    ["a field of the case", { name: "Formula", parameter: '[Record.RecordType] = "x"', value: "true" }, "case-field"],
    ["the insurer of a risk group", { name: "Formula", parameter: '[RiskGroup_1.Insurer.Name] = "x"', value: "true" }, "names-insurer"],
    ["a question", { name: "Formula", parameter: "[GoneQ_Value] > [Record.RecordType]", value: "true" }, "names"],
  ])("gives the right reason for a hidden part of a rating: %s", (_name, condition, why) => {
    const { parts } = versionOf({ ratingValues: true }, rated([RETAIL, condition]));
    expect(parts.map((part) => part.why)).toEqual([why]);
  });

  it("does not take a plain value or a risk group for the question with the same system id", () => {
    const set = ok(threeSet(({ questionPages: [page] }) => void page!.questions.push({ ...page!.questions[0]!, formName: "Contents", text: "Sum of the contents" })));
    const over = { ...rated([{ name: "Answer", parameter: "ShopType", value: "Contents" }, { name: "Formula", parameter: "[Contents_Value] > 5", value: "true" }], [RATE, { name: "SetRiskGroupMinNet:Contents", value: "20" }]), questionSet: set, publishedSet: set };
    const all = threeFacts(over);
    const rowOf = (version: InsurerVersion) => ofKind(version.facts, "rating-values")[0]!.data.rows[0]!;
    const { conditions, actions } = rowOf(versionOf({ ratingValues: true }, {}, all));
    expect(conditions[0]!.value).toBe("Contents");
    expect(conditions[1]!.parameter).toMatch(/^“Sum of the contents” \(question \d+\) > 5$/);
    expect(actions[1]!.name).toBe("Set risk group min net: Contents");
    // The option stays also when the document does not have the question.
    const plain = threeFacts({ ...over, ...rated([{ name: "Answer", parameter: "ShopType", value: "Contents" }]) });
    const at = plain.facts.findIndex(({ kind, source }) => kind === "question" && source.id === "Contents");
    expect(rowOf(versionOf({ ratingValues: true, leave: [String(at)] }, {}, plain)).conditions[0]!.value).toBe("Contents");
  });

  it("has the values of a rating whose question the person leaves out, and the factors that tell of it", () => {
    const all = threeFacts();
    const version = versionOf({ ratingValues: true, leave: [String(all.facts.findIndex(({ kind, source }) => kind === "question" && source.id === "ShopType"))] }, {}, all);
    expect(textOf(version)).not.toMatch(/ShopType|Retail/);
    expect(ofKind(version.facts, "rating")[0]!.data.factors!.map(({ name }) => name)).toEqual(["Set rate"]);
  });

  it("does not have a rating item that names only things of the document", () => {
    const { facts, parts } = versionOf({ ratingValues: true }, rated([{ name: "Formula", parameter: "[Now] > [Policy.InceptionDate]", value: "true" }, { name: "Answer", parameter: "StockItems[Value]", value: "5" }], [RATE, { name: "SetRiskGroupMinNet:Contents", value: "20" }]));
    expect(parts).toEqual([]);
    const [row] = ofKind(facts, "rating-values")[0]!.data.rows;
    expect(row!.conditions[1]!.parameter).toMatch(/“Stock items” \(question/);
    expect(row!.actions[1]!.name).toBe("Set risk group min net: Contents");
  });

  it("has a rule on a question of the Published version only, and a trigger with a test that Assist has no words for", () => {
    const published = threeSet(({ questionPages: [page] }) => void page!.questions.push({ ...page!.questions[0]!, formName: "OldChoice", text: "Old choice" }));
    const own = threeSet(({ questionPages: [page] }) => {
      const [trigger] = page!.questionTriggers;
      page!.questionTriggers.push({ ...trigger!, rules: [{ ...trigger!.rules[0]!, testType: "MULTI_CONTAINS" }] });
    });
    const version = versionOf({}, { questionSet: ok(own), publishedSet: ok(published), rules: ok([rawRule(5101, [{ type: "Get Answer", values: { QuestionName: "OldChoice" }, testValue: "Yes" }], [{ type: "Refer", values: { Reason: "x" } }])]) });
    expect(whyOf(version, "rule", "5101")).toBe("names");
    expect(textOf(version)).not.toMatch(/Old choice|MULTI_CONTAINS/);
    expect(whyOf(version, "trigger", "Page1/2")).toBe("unknown");
  });

  it("has a charge of a risk group that is out, and a charge names the column of its cover", () => {
    const all = threeFacts();
    const at = all.facts.findIndex(({ kind, data }) => kind === "risk-group" && (data as { name: string }).name === "Contents");
    const charges = (version: InsurerVersion) => ofKind(version.facts, "charge").map(({ data }) => [data.name, data.riskGroup, data.coverColumn]);
    expect(charges(versionOf({ ratingValues: true }, {}, all))).toContainEqual(["Stock charge", "Contents", expect.stringMatching(/^“.+” in “Stock items” \(question \d+\)$/)]);
    const version = versionOf({ ratingValues: true, leave: [String(at)] }, {}, all);
    expect(textOf(version)).not.toContain('"riskGroup":"Contents"');
    expect(charges(version).flat()).not.toContain("Stock charge");
  });

  it("does not tell that the risk group of a rating is out", () => {
    const over = { riskGroups: ok([{ riskGroupId: 3, name: "Contents" }] as never), ratings: ok([ratingEntry(9001, 7041, { riskGroupId: 3 })]) };
    const all = threeFacts(over);
    const at = all.facts.findIndex(({ kind, source }) => kind === "risk-group" && source.id === "Contents");
    expect(ofKind(versionOf({}, over).facts, "rating")[0]!.data.riskGroup).toBe("Contents");
    expect(ofKind(versionOf({ leave: [String(at)] }, {}, all).facts, "rating")[0]!.data.riskGroup).toBe("One part of the scheme");
  });

  it("has what the person left out: an item with all that needs it, or one text of a question", () => {
    const all = threeFacts();
    const at = (kind: string, id: string) => String(all.facts.findIndex((fact) => fact.kind === kind && fact.source.id === id));
    const without = versionOf({ leave: [at("endorsement", "8102")] }, {}, all);
    expect(whyOf(without, "endorsement", "8102")).toBe("person");
    expect(whyOf(without, "rule", "5107")).toBe("names");
    expect(ofKind(without.facts, "rule").map(({ data }) => data.ruleId)).toEqual([1, 2, 3]);
    const question = versionOf({ ratingValues: true, leave: [`${at("question", "AdminFee")}:help`, `${at("page", "Page1")}:title`, "0:name"] }, {}, all);
    expect(ofKind(question.facts, "question")).toHaveLength(7);
    expect(textOf(question)).not.toMatch(/The fee is|Your shop|Synthetic shops/);
    expect(question.parts.map(({ why }) => why)).toEqual(["person", "person", "person"]);
  });

  it("says that a rating of this insurer was not read, and not that one of another insurer was not", () => {
    const { ratingRecords } = threeReads();
    const unread = (id: number) => versionOf({}, { ratingRecords: new Map([...ratingRecords].filter(([one]) => one !== id)) });
    expect(unread(9001).gapParts).toEqual(["ratings"]);
    expect(unread(9002).gapParts).toEqual([]);
  });

  it("counts each fact one time: it is in the document, or in the list, or a note", () => {
    const all = threeFacts();
    for (const ratingValues of [true, false]) {
      const version = versionOf({ ratingValues }, {}, all);
      expect(version.facts.facts.length + version.left.length).toBe(all.facts.filter(({ kind }) => kind !== "note").length);
    }
  });

  it("has a rule on the insurer of a risk group, a trigger on an item that is out, and a part with a new kind of mark", () => {
    const set = threeSet(({ questionPages: [page] }) => {
      const [trigger] = page!.questionTriggers;
      page!.questionTriggers.push({ ...trigger!, targetQuestion: "AdminFee" }, { ...trigger!, rules: [{ ...trigger!.rules[0]!, testType: "IN_LOOKUP", testParameter: "Heliotrope" }] });
    });
    const version = versionOf({}, { questionSet: ok(set), publishedSet: ok(set) });
    expect(ofKind(version.facts, "trigger")).toHaveLength(2);
    expect(leftIds(version, "trigger")).toEqual(["Page1/2", "Page1/3"]);
    const odd = threeFacts();
    const marked = { ...odd, facts: odd.facts.map((fact) => (fact.kind === "page" ? { ...fact, mark: { insurer: "any", internal: "a new reason" } } : fact)) } as unknown as SchemeFacts;
    expect(ofKind(versionOf({ ratingValues: true }, {}, marked).facts, "question")).toEqual([]);
  });

  it("has a rule that includes an endorsement when Assist did not read the endorsements", () => {
    const version = versionOf({}, { endorsements: http(500) });
    expect(whyOf(version, "rule", "5107")).toBe("names");
    expect(version.gapParts).toContain("endorsements");
  });
});

describe("the notes", () => {
  it("are out at the start, and only a note on an item of the document can go in", () => {
    const version = versionOf();
    expect(ofKind(version.facts, "note")).toEqual([]);
    expect(version.notes.map(({ key, canPick }) => [key, canPick])).toEqual([
      ["scheme:40001", true], ["page:Page1", true], ["question:ShopType", true], ["rule:5101", true], ["rule:5103", false], ["endorsement:8103", false], ["rule:5999", false],
    ]);
  });

  it("go in only when the person picks them, with no author, and a note on an internal item never does", () => {
    const { facts } = versionOf({ notes: new Set(["rule:5101", "rule:5103", "endorsement:8103", "rule:5999"]) });
    expect(ofKind(facts, "note").map(({ source, data }) => [source, data.text, data.author, data.name])).toEqual([[{ kind: "rule", id: "1" }, "Made-up note on the rule", "", ""]]);
    expect(facts.counts.notes).toBe(1);
  });

  it("stay out when the item goes out with the rating values", () => {
    const own = threeFacts();
    const at = own.facts.findIndex(({ kind, source }) => kind === "rule" && source.id === "5108");
    const note = own.facts.find(({ kind }) => kind === "note")!;
    const facts = { ...own, facts: [...own.facts.slice(0, at + 1), { ...note, source: { kind: "rule", id: "5108" } }, ...own.facts.slice(at + 1)] } as SchemeFacts;
    const notes = new Set(["rule:5108"]);
    expect(ofKind(versionOf({ notes }, {}, facts).facts, "note")).toEqual([]);
    expect(ofKind(versionOf({ notes, ratingValues: true }, {}, facts).facts, "note")).toHaveLength(1);
  });
});

describe("the counts, the gaps, and what the document leaves out", () => {
  it("come from the facts that stay", () => {
    const { facts } = versionOf();
    expect(facts.counts).toMatchObject({ insurers: 1, questions: 6, rules: 4, endorsements: 2, documents: 2, ratings: 1, lookups: 0, notes: 0 });
    expect(facts.leftOut.map(({ what, count }) => [what, count])).toContainEqual(["validators", 1]);
    expect(facts.cautions.map(({ part }) => part)).toEqual(["scheme", "rules"]);
  });

  it("name no item of another insurer, and no field name of SchemeServe", () => {
    const rules = [...threeRules(), { ruleId: 5199, conditions: "Alpaca" }];
    const version = versionOf({}, {
      rules: ok(rules),
      insurers: ok([{ ...FABRIKANT, name: "" }, MUTUAL, QUILLON]),
      endorsements: ok({ items: [...threeEndorsements(), endorsement(8106, 7005, { zebranoField: 1 })], reported: 9 }),
    });
    const text = JSON.stringify([version.facts.gaps, version.facts.leftOut, version.facts.cautions]);
    expect(text).not.toMatch(/5199|7005|zebranoField|8106|insurer/i);
    expect(version.facts.counts).toMatchObject({ rules: null, endorsements: null });
    expect(version.gapParts).toEqual(["rules", "endorsements"]);
  });
});

describe("the summary of one insurer", () => {
  it("sends only the facts and the picked notes of this insurer to the model", () => {
    const { facts } = versionOf({ notes: allNotes, ratingValues: true });
    const input = summaryInput(facts.facts);
    const sent = JSON.stringify(input.items.map(sentItem));
    expect([...OTHERS, ...INTERNAL_IDS, AUTHOR].filter((text) => sent.includes(text))).toEqual([]);
    expect(input.insurers).toEqual([MUTUAL.name]);
    expect(input.items.filter(({ kind }) => kind === "note")).toHaveLength(4);
  });

  it("has the new numbers in the groups and the warnings, and no value of another insurer", () => {
    const input = summaryInput(versionOf().facts.facts);
    const [unit] = summaryUnits(input.items);
    const own = unit!.items.find(({ kind }) => kind === "scheme")!.id;
    const summary = buildSummary(input, [{ unit: unit!, answer: { sentences: [{ part: "covers", text: "The product is for Wholesale and Alpaca shops.", ids: [own] }], groups: [] } }]);
    expect(summary.deciding).toBe(2);
    expect(summary.groups.flatMap(({ rules }) => rules.map(({ source }) => source.id))).toEqual(["1", "3"]);
    expect(summary.sentences[0]!.warnings.map(({ values, rules }) => [values, rules.map(({ source }) => source.id)])).toEqual([[["Wholesale"], ["3"]]]);
  });

  it("does not send a question that a trigger always hides, also with the new numbers", () => {
    const set = threeSet(({ questionPages: [page] }) => {
      const [trigger] = page!.questionTriggers;
      page!.questionTriggers.push({ ...trigger!, targetQuestion: "ShopName", rules: [{ ...trigger!.rules[0]!, testValue: HIDDEN_TRIGGER_VALUE }] });
    });
    const input = summaryInput(versionOf({}, { questionSet: ok(set), publishedSet: ok(set) }).facts.facts);
    expect(input.hidden).toBe(1);
    expect(JSON.stringify(input.items)).not.toContain("Shop name");
  });
});

describe("a scheme with one insurer, with none, or with an unknown list", () => {
  it("offers each insurer with a name, and none when there is none", () => {
    expect(insurersOf(threeFacts()).map(({ insurerId }) => insurerId)).toEqual([7005, 7041, 7063]);
    expect(insurersOf(threeFacts({ insurers: ok([]) }))).toEqual([]);
    expect(insurersOf(threeFacts({ insurers: ok([{ ...FABRIKANT, name: " " }, MUTUAL]) })).map(({ insurerId }) => insurerId)).toEqual([7041]);
  });

  it("keeps the items of the one insurer and those for each insurer", () => {
    const reads = readsWith({ insurers: ok([MUTUAL]), rules: ok([refer(5101), refer(5102, 7041)]), endorsements: ok({ items: [], reported: 0 }), documents: ok({ items: [], reported: 0 }) });
    const version = insurerVersion(schemeFacts(reads, stripTags), { insurerId: 7041, notes: new Set() });
    expect(version.facts.counts.rules).toBe(2);
    expect(version.rulesLeft).toBe(0);
  });
});
