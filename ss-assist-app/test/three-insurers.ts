import type { FactReads } from "../src/domain/scheme-doc/types";
import { schemeFacts } from "../src/domain/scheme-doc/facts";
import type { QuestionSet } from "../src/domain/question-set/types";
import { rawRule, validSet } from "./chat-reads";
import { endorsement, noteFor, notesLookup, ok, ratingEntry, rawRating, readsWith } from "./scheme-facts";

// One scheme with three insurers (slice 13 Task 34). Every name and value is made up. The document is for MUTUAL. Each kind of item has
// data of FABRIKANT and QUILLON, and each value of theirs is in OTHERS.

export const MUTUAL = { insurerId: 7041, name: "Synthetic Mutual Limited" };
export const FABRIKANT = { insurerId: 7005, name: "Fabrikant Fire & Marine plc" };
export const QUILLON = { insurerId: 7063, name: "Quillon Assurance Ltd" };
// The same two ids with names of normal words, and one more insurer (review of Task 34). The names of normal words are the hard ones.
export const HARD_INSURERS = [{ insurerId: 7005, name: "Royal Moon Alliance Insurance plc" }, MUTUAL, { insurerId: 7063, name: "Synthetic General Insurance Ltd" }, { insurerId: 7071, name: "AQ UK Ltd" }];
export const AUTHOR = "colleague.name";

// What only another insurer has, or what no code can place.
export const OTHERS = ["Fabrikant", "Quillon", "Alpaca", "Zebrano", "FAB9", "QUI7", "UNK3", "NOPE1", "88.25", "0.0821", "0.0944", "0.0713", "Heliotrope", "Vermilion", "Cerulean"] as const;
// Internal ids and system ids. No file for an insurer has one.
export const INTERNAL_IDS = ["40001", "7005", "7041", "7063", ...Array.from({ length: 15 }, (_, index) => String(5101 + index)), "8101", "8102", "8103", "8104", "8105", "8201", "8202", "8203", "8204", "9001", "9002", "9003", "ShopType", "ShopName", "StockItems", "CoverTerm", "HiddenCode", "AdminFee", "Page1", "PageUnderwriting"] as const;

const answer = (question: string, testValue: string) => ({ type: "Get Answer", values: { QuestionName: question }, testValue });
const refer = (Reason: string) => ({ type: "Refer", values: { AuthLevel: "2", Reason } });
const decline = (Reason: string) => ({ type: "Decline", values: { AuthLevel: "2", Reason } });
const include = (EndorsementValue: string) => ({ type: "Include Endorsement", values: { EndorsementValue } });

const by = (insurerId: number, over = {}) => ({ insurerId, ...over });
export const threeRules = (): unknown[] => [
  rawRule(5101, [answer("ShopType", "Retail")], [refer("Made-up trade reason")], by(0, { priority: 1 })),
  rawRule(5102, [answer("ShopType", "Wholesale")], [decline("Made-up wholesale reason")], by(7041, { priority: 5 })),
  rawRule(5103, [answer("ShopType", "Alpaca")], [refer("Heliotrope reason")], by(7005, { priority: 2 })),
  rawRule(5104, [answer("ShopType", "Zebrano")], [decline("Vermilion reason")], by(7063, { priority: 3 })),
  // A rule for each insurer that names something of one insurer, or something that Assist does not find.
  rawRule(5105, [{ type: "Always Run" }], [include("FAB9")], by(0, { priority: 4 })),
  rawRule(5106, [{ type: "Always Run" }], [include("NOPE1")], by(0, { priority: 6 })),
  rawRule(5107, [answer("ShopType", "Retail")], [include("MUT1")], by(7041, { priority: 7 })),
  rawRule(5108, [{ type: "Always Run" }], [{ type: "Set Fee", values: { QuestionName: "ShopType", Fee: "31.75" } }], by(7041, { priority: 8 })),
  rawRule(5109, [{ type: "Always Run" }], [{ type: "Set Fee", values: { QuestionName: "ShopType", Fee: "88.25" } }], by(7005, { priority: 9 })),
  rawRule(5110, [{ type: "Always Run" }], [{ type: "Generate Document", values: { DocumentName: "Fabrikant schedule" } }], by(0, { priority: 11 })),
  rawRule(5111, [{ type: "Formula", values: { FormulaOne: '[Record].HasEndorsement("FAB9")' }, testValue: "true" }], [refer("Made-up")], by(0, { priority: 12 })),
  rawRule(5112, [answer("HiddenCode", "Yes")], [refer("Made-up")], by(0, { priority: 13 })),
  rawRule(5113, [answer("ShopType", "Retail")], [{ type: "Generate Document", values: { DocumentName: "General schedule" } }], by(0, { priority: 14 })),
  rawRule(5114, [answer("ShopType", "Retail")], [{ type: "Generate Document", values: { DocumentName: "General schedule", EmailTemplateSystemName: "Cerulean" } }], by(0, { priority: 15 })),
  // A rule for each insurer that tests the insurer of a risk group.
  rawRule(5115, [{ type: "Formula", values: { FormulaOne: '[RiskGroup_1.Insurer.Name] = "Fabrikant"' }, testValue: "true" }], [refer("Heliotrope reason")], by(0, { priority: 16 })),
];

export function threeSet(change: (set: QuestionSet) => void = () => undefined): QuestionSet {
  const set = validSet() as QuestionSet;
  const page = set.questionPages[0]!;
  const like = page.questions.find(({ formName }) => formName === "ShopName")!;
  page.pageTitle = "Your shop";
  page.questions.push({ ...like, formName: "HiddenCode", text: null }, { ...like, formName: "AdminFee", text: "Admin fee", helpText: "The fee is 31.75" });
  // The default insurer and the values of the load are those of one insurer each.
  const [main, contents] = set.riskGroups;
  main!.modifiers[0] = { ...main!.modifiers[0]!, insurerValues: [{ insurerId: 7041, value: 0.0375 }, { insurerId: 7005, value: 0.0713 }, { insurerId: 7063, value: 0.0944 }] } as QuestionSet["riskGroups"][number]["modifiers"][number];
  contents!.defaultInsurer = 7005;
  change(set);
  return set;
}

const template = (documentTemplateId: number, insurerId: number, name: string) => ({ documentTemplateId, name, insurerId });
const rate = (ratingId: number, insurerId: number, value: string) => rawRating(ratingId, [{ name: "Answer", parameter: "ShopType", value: "Retail" }], [{ name: "SetRate", parameter: "BasicPremiumTotal", value }], { insurerId });

export const threeEndorsements = () => [
  endorsement(8101, 0, { identifier: "GEN1", title: "General wording", body: "<p>Made-up general text</p>" }),
  endorsement(8102, 7041, { identifier: "MUT1", title: "Excess wording", body: "<p>The excess is 5% of the claim</p>" }),
  endorsement(8103, 7005, { identifier: "FAB9", title: "Heliotrope wording", body: "<p>Alpaca text</p>" }),
  endorsement(8104, 7063, { identifier: "QUI7", title: "Vermilion wording", body: "<p>Zebrano text</p>" }),
  endorsement(8105, null, { identifier: "UNK3", title: "Cerulean wording", body: "<p>Cerulean text</p>" }),
];
export const threeDocuments = () => [template(8201, 0, "General schedule"), template(8202, 7041, "Mutual schedule"), template(8203, 7005, "Fabrikant schedule"), template(8204, 7063, "Quillon certificate")];
export const threeNotes = () =>
  [
    noteFor("scheme", "40001", "Made-up note on the scheme"),
    noteFor("page", "Page1", "Made-up note on the page"),
    noteFor("question", "ShopType", "Made-up note on the question"),
    noteFor("rule", "5101", "Made-up note on the rule"),
    noteFor("rule", "5103", "Heliotrope note"),
    noteFor("endorsement", "8103", "Vermilion note"),
    noteFor("rule", "5999", "Cerulean note"),
  ].map((note) => ({ ...note, author: AUTHOR }));

export function threeReads(over: Partial<FactReads> = {}): FactReads {
  const items = threeEndorsements();
  const documents = threeDocuments();
  return readsWith({
    questionSet: ok(threeSet()),
    publishedSet: ok(threeSet()),
    rules: ok(threeRules()),
    insurers: ok([FABRIKANT, MUTUAL, QUILLON]),
    endorsements: ok({ items, reported: items.length }),
    documents: ok({ items: documents, reported: documents.length }),
    ratings: ok([ratingEntry(9001, 7041), ratingEntry(9002, 7005), ratingEntry(9003, 7063)]),
    ratingRecords: new Map([[9001, ok(rate(9001, 7041, "0.0375"))], [9002, ok(rate(9002, 7005, "0.0821"))], [9003, ok(rate(9003, 7063, "0.0944"))]]),
    notes: notesLookup(...threeNotes()),
    ...over,
  });
}

export const stripTags = (html: string) => html.replace(/<[^>]*>/g, "").replaceAll("&amp;", "&").trim();
export const threeFacts = (over: Partial<FactReads> = {}) => schemeFacts(threeReads(over), stripTags);
