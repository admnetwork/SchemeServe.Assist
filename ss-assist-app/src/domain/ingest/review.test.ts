import { describe, expect, it } from "vitest";
import { sampleReviewDefaults, sampleReviewSet } from "../../../test/sample-review-set";
import { SAMPLE_CLEF, SAMPLE_MAPPING, SAMPLE_SUBMISSION_TEXT } from "./sample-review";
import { quoteAnswers, type QuoteDraft } from "../quote/quote-answers";
import { page, q, rule, setOf, show, yesNo } from "../../../test/property-owners-set";
import { checkMapping } from "./check-mapping";
import type { Mapping } from "./facts";
import { resolveDecisions, type Decision } from "./resolve";
import { buildReview, closedIn, closedValue, factLocation, findQuote, findQuoteParts, issueKeyOf, keepDecisions, lineText, openFactIds, optionLabels, withoutMarked } from "./review";

// Slice 5 Task 10: the model of the facts review. Synthetic data only.

const NOW = new Date("2026-11-27T10:00:00Z");

function defaults() {
  return Object.fromEntries(quoteAnswers(sampleReviewDefaults(), new Map(), { today: "2026-11-27" }).map((answer) => [answer.questionName, answer.value]));
}

function review(answers: Record<string, string> = {}, draft: QuoteDraft = new Map()) {
  const set = sampleReviewSet();
  const checked = checkMapping(SAMPLE_MAPPING, SAMPLE_SUBMISSION_TEXT, set, "FirstPremium", { defaults: defaults(), answers, now: NOW });
  const decisions = resolveDecisions(checked, set, "FirstPremium", { clef: SAMPLE_CLEF, draft });
  return { set, checked, decisions };
}

describe("findQuote", () => {
  it("finds a quote with white space folded, and gives its line", () => {
    const text = "Line one\nInsured:   Larchmont\n  Lettings Ltd\nend";
    const span = findQuote(text, "Insured: Larchmont Lettings Ltd");
    expect(span).not.toBeNull();
    expect(text.slice(span!.start, span!.end)).toBe("Insured:   Larchmont\n  Lettings Ltd");
    expect(span!.line).toBe(2);
  });

  it("finds a quote that joins a term and its definition of a definition list, and gives the span in the text", () => {
    const text = "Intro\n\nBroker firm\n: Synthetic Brokers Ltd\n\nHolding broker?\n: Yes\n";
    const firm = findQuote(text, "Broker firm: Synthetic Brokers Ltd");
    expect(firm).not.toBeNull();
    expect(text.slice(firm!.start, firm!.end)).toBe("Broker firm\n: Synthetic Brokers Ltd");
    expect(firm!.line).toBe(3);
    const holding = findQuote(text, "Holding broker? Yes");
    expect(holding).not.toBeNull();
    expect(text.slice(holding!.start, holding!.end)).toBe("Holding broker?\n: Yes");
    expect(holding!.line).toBe(6);
  });

  // Review R1: the old fold accepted "Term : definition" and "Term? : definition". findQuote marks the same span.
  it("finds a quote with a space before the colon of a definition list, and gives the span in the text", () => {
    const text = "Intro\n\nSum insured\n: 500000\n\nFlood?\n: No\n";
    const sum = findQuote(text, "Sum insured : 500000");
    expect(sum).not.toBeNull();
    expect(text.slice(sum!.start, sum!.end)).toBe("Sum insured\n: 500000");
    expect(sum!.line).toBe(3);
    const flood = findQuote(text, "Flood? : No");
    expect(flood).not.toBeNull();
    expect(text.slice(flood!.start, flood!.end)).toBe("Flood?\n: No");
    expect(flood!.line).toBe(6);
  });

  // E3 run 6 (2026-11-28): the model quoted "Term?: definition". findQuote marks the term, the marker, and the value.
  it("finds a quote \"Term?: definition\" of a definition list, and gives the span in the text", () => {
    const text = "Intro\n\nSum insured\n: 500000\n\nListed?\n: No\n";
    const listed = findQuote(text, "Listed?: No");
    expect(listed).not.toBeNull();
    expect(text.slice(listed!.start, listed!.end)).toBe("Listed?\n: No");
    expect(listed!.line).toBe(6);
    expect(findQuote(text, "Listed?: Yes")).toBeNull();
  });

  it("gives null for a quote that is not in the text, and for an empty quote", () => {
    expect(findQuote("abc", "abd")).toBeNull();
    expect(findQuote("abc", "   ")).toBeNull();
  });
});

// Task 9j (Nic, 2026-11-28): a fact can quote a value in pieces, when a label stands between the lines of the value.
// Code marks each piece in the submission. A synthetic address only.
describe("findQuote and findQuoteParts: a quote in pieces", () => {
  const TEXT = "Trade      Synthetic Tea Room\n           12\n           Mill Lane\nPremises address\n           Northtown\n           NT1 2AB\n";
  const PIECES = ["12 Mill Lane", "Northtown NT1 2AB"];

  it("gives the span of each piece, with its line", () => {
    const spans = findQuoteParts(TEXT, PIECES);
    expect(spans?.map((span) => [TEXT.slice(span.start, span.end), span.line])).toEqual([
      ["12\n           Mill Lane", 2],
      ["Northtown\n           NT1 2AB", 5],
    ]);
    expect(findQuoteParts(TEXT, ["Northtown", "12 Mill Lane"])).toBeNull();
  });

  it("marks nothing for pieces on one line", () => {
    expect(findQuoteParts("Any convictions? No. Any claims? Yes", ["Any convictions?", "Yes"])).toBeNull();
  });

  it("gives one span from the start of the first piece to the end of the last piece", () => {
    const span = findQuote(TEXT, PIECES);
    expect(span).not.toBeNull();
    expect(TEXT.slice(span!.start, span!.end)).toBe("12\n           Mill Lane\nPremises address\n           Northtown\n           NT1 2AB");
    expect(span!.line).toBe(2);
  });

  it("locates a fact: the marks of its pieces, the excerpt of the pieces, and the vision mark of any piece", () => {
    const fact = { quote: "12 Mill Lane … Northtown NT1 2AB", quoteParts: PIECES };
    const second = TEXT.indexOf("Northtown");
    const located = factLocation(TEXT, fact, [{ page: 2, start: second, end: TEXT.length, checked: true }]);
    expect(located.marks.map((span) => TEXT.slice(span.start, span.end))).toEqual(["12\n           Mill Lane", "Northtown\n           NT1 2AB"]);
    expect(located.excerpt).toBe("12\n           Mill Lane … Northtown\n           NT1 2AB");
    expect(located.quote?.line).toBe(2);
    expect(located.vision).toEqual({ page: 2, checked: true });
    // A vision page between the pieces, on the label only, gives no mark.
    expect(factLocation(TEXT, fact, [{ page: 3, start: TEXT.indexOf("Premises"), end: TEXT.indexOf("Premises") + 16, checked: true }])).not.toHaveProperty("vision");
    // A fact with pieces that are not in the text keeps its quote as the excerpt, and has no mark.
    const lost = factLocation(TEXT, { quote: "12 Mill Lane … Southtown", quoteParts: ["12 Mill Lane", "Southtown"] });
    expect(lost).toEqual({ quote: null, marks: [], excerpt: "12 Mill Lane … Southtown" });
  });
});

// Task 9m, sub-task 4: a short quote such as "No" can occur at many places. The review then shows the count, and
// "Show in the submission" opens the first place. The quote still passes. Code does not choose a place from the label.
describe("factLocation: a quote found at more than one place", () => {
  const TEXT = "Any claims        No\nSmoker            No\nAlarm fitted      Yes\n";

  it("counts the places of a quote of one piece, and opens the first place", () => {
    const located = factLocation(TEXT, { quote: "No" });
    expect(located.places).toBe(2);
    expect(located.quote?.line).toBe(1);
  });

  // Review of Task 9m, O2: a place counts only as a whole token, with no letter or digit right before or after it.
  it("counts whole-token places only", () => {
    expect(factLocation("None of the above\nAny claims    No\nSmoker   No\n", { quote: "No" }).places).toBe(2);
    expect(factLocation("Sum £100,000\nClaims 1\nFloors 1\n", { quote: "1" }).places).toBe(2);
    expect(factLocation("None of the above\nAny claims    No\n", { quote: "No" })).not.toHaveProperty("places");
  });

  // Review O5: a quote of one piece opens its first whole-token place when one exists.
  it("opens the first whole-token place of a quote of one piece", () => {
    const text = "None of the above\nAny claims    No\nSmoker   No\n";
    const located = factLocation(text, { quote: "No" });
    expect(located.quote?.line).toBe(2);
    expect(text.slice(located.quote!.start, located.quote!.end)).toBe("No");
    // With no whole-token place, the first place opens, as before.
    expect(factLocation("None of the above\n", { quote: "No" }).quote?.line).toBe(1);
  });

  it("gives no count for a quote at one place", () => {
    expect(factLocation(TEXT, { quote: "Yes" })).not.toHaveProperty("places");
    expect(factLocation(TEXT, { quote: "Smoker No" })).not.toHaveProperty("places");
  });

  it("counts the places of a quote in pieces only when every piece occurs at more than one place", () => {
    const twice = "Alarm fitted\n  Yes\nNotes\nAlarm fitted\n  Yes\n";
    expect(factLocation(twice, { quote: "Alarm fitted … Yes", quoteParts: ["Alarm fitted", "Yes"] }).places).toBe(2);
    expect(factLocation(TEXT, { quote: "Alarm fitted … Yes", quoteParts: ["Alarm fitted", "Yes"] })).not.toHaveProperty("places");
    // "Smoker" is at one place, so the quote opens at its own row.
    expect(factLocation(TEXT, { quote: "Smoker … No", quoteParts: ["Smoker", "No"] })).not.toHaveProperty("places");
  });

  it("gives the count to each fact of the review", () => {
    const { set, checked, decisions } = review();
    const model = buildReview({ checked, set, quoteType: "FirstPremium", submission: SAMPLE_SUBMISSION_TEXT, decisions });
    const facts = [...model.pages.flatMap((page) => page.facts), ...model.unused, ...model.withIssue];
    for (const fact of facts) {
      const located = factLocation(SAMPLE_SUBMISSION_TEXT, checked.facts.find((item) => item.id === fact.id)!);
      expect(fact.places, fact.id).toBe(located.places);
    }
  });
});

describe("keepDecisions", () => {
  it("keeps the number of each decision when a later decision comes or goes", () => {
    const first = keepDecisions(new Map(), review().decisions, new Map());
    expect(first.decisions.map((item) => [item.number, item.key])).toEqual([
      [1, "misfit:POLICYHOLDERTYPE"],
      [2, "misfit:POL_REQUIRED"],
      [3, "conflict:TARGET_PREMIUM"],
      [4, "gate:LEGAL_EXPENSES_REQUIRED"],
      [5, "required:YEARBUILT"],
    ]);
    // The Yes of the gate closes the gate. The gate is gone from the issues, and LegalNotes comes into play.
    const draft: QuoteDraft = new Map([["Legal_Expenses_Required", { value: "Yes", source: "clef" }]]);
    const next = keepDecisions(first.registry, review({ Legal_Expenses_Required: "Yes" }, draft).decisions, draft);
    expect(next.decisions.map((item) => [item.number, item.key])).toEqual([
      [1, "misfit:POLICYHOLDERTYPE"],
      [2, "misfit:POL_REQUIRED"],
      [3, "conflict:TARGET_PREMIUM"],
      [4, "gate:LEGAL_EXPENSES_REQUIRED"],
      [5, "required:YEARBUILT"],
      [6, "required:LEGALNOTES"],
    ]);
    // The answered gate stays, closed by Clef.
    expect(next.decisions[3].closed).toEqual({ source: "clef", answers: [{ name: "Legal_Expenses_Required", value: "Yes" }] });
  });

  it("drops a decision that went away with no answer, and keeps its number free", () => {
    const first = keepDecisions(new Map(), review().decisions, new Map());
    const without = review().decisions.filter((item) => item.key !== "misfit:POL_REQUIRED");
    const next = keepDecisions(first.registry, without, new Map());
    expect(next.decisions.map((item) => item.number)).toEqual([1, 3, 4, 5]);
  });

  // P24 of slice 19.
  it("keeps a decision open and in place while its answer is not a number or a date", () => {
    const first = keepDecisions(new Map(), review().decisions, new Map());
    const without = review({ Target_Premium: "x" }).decisions.filter((item) => item.name !== "Target_Premium");
    const closedFor = (value: string) => keepDecisions(first.registry, without, new Map([["Target_Premium", { value, source: "person" as const }]])).decisions.find((item) => item.number === 3)?.closed;
    expect(["about 500", "£500", "12/2"].map(closedFor)).toEqual([null, null, null]);
    expect(["500", "1,250,000.50", "-3"].map((value) => closedFor(value)?.answers[0]?.value)).toEqual(["500", "1,250,000.50", "-3"]);
  });

  it("does not keep a decision open for a bad answer that is not sent, and opens it again with its question", () => {
    const first = keepDecisions(new Map(), review().decisions, new Map());
    const draft: QuoteDraft = new Map([["YearBuilt", { value: "about 1984", source: "person" }]]);
    const open = (isSent: boolean) => keepDecisions(first.registry, [], draft, [], () => isSent).decisions.map(({ name, closed }) => [name, closed]);
    expect([open(false), open(true)]).toEqual([[], [["YearBuilt", null]]]);
  });

  // P22 and P23 of slice 19: SchemeServe refuses an answer.
  describe("with a refused answer", () => {
    const first = keepDecisions(new Map(), review().decisions, new Map());
    const draft: QuoteDraft = new Map([["YearBuilt", { value: "3000", source: "person" }]]);
    const refused = [{ name: "yearbuilt", message: "Enter a year before today" }];
    const closedNow = review({ YearBuilt: "3000" }, draft).decisions;

    it("opens the first decision again with its number and the message", () => {
      const next = keepDecisions(first.registry, closedNow, draft, refused);
      const year = next.decisions.find((item) => item.key === "required:YEARBUILT")!;
      expect([year.number, year.closed, year.refused]).toEqual([5, null, "Enter a year before today"]);
    });

    it("does not take the label of a fact for the name of a question", () => {
      const year = first.registry.get("required:YEARBUILT")!.decision;
      const byFact = { ...year, key: "answers:f1", number: 0, kind: "answers", parts: [], picks: [], closed: { source: "person", answers: [{ name: "Other", value: "5" }] } } as unknown as Decision;
      const own = { ...year, key: "invalid:YEARBUILT", number: 0, kind: "invalid", coreMessage: refused[0]!.message, closed: null } as Decision;
      const next = keepDecisions(new Map(), [byFact, own], draft, refused).decisions;
      expect(next.map((item) => [item.key, item.refused, item.closed === null])).toEqual([["answers:f1", undefined, false], ["invalid:YEARBUILT", undefined, true]]);
    });

    it("gives the question no second decision, and closes the first one when the message goes", () => {
      const again = { ...closedNow[0]!, key: "invalid:YEARBUILT", name: "YearBuilt", kind: "invalid" as const, coreMessage: refused[0]!.message, closed: null } as Decision;
      const next = keepDecisions(first.registry, [...closedNow, again], draft, refused);
      expect(next.decisions.filter((item) => item.name === "YearBuilt").map((item) => item.key)).toEqual(["required:YEARBUILT"]);
      expect(next.registry.has("invalid:YEARBUILT")).toBe(false);
      expect(keepDecisions(next.registry, closedNow, draft).decisions.find((item) => item.name === "YearBuilt")!.closed).not.toBeNull();
    });
  });
});

it("shows each part of a closed composite decision with its label", () => {
  const answers = [{ name: "Home_AddressLine1_Row#0", value: "1 Test Lane" }, { name: "Home_Postcode_Row#0", value: "ZZ1 1ZZ" }];
  expect(closedValue({ source: "person", answers }, undefined)).toBe("Address line 1: 1 Test Lane, Postcode: ZZ1 1ZZ");
});

describe("closedIn", () => {
  it("is closed only when each required part has an answer of the person or Clef", () => {
    const part = (name: string) => ({ name, part: null, label: null, required: true, control: { kind: "text" as const, multiline: false } });
    const parts = [part("A"), part("B")];
    expect(closedIn(new Map([["a", { value: "1", source: "person" }]]), parts)).toBeNull();
    expect(closedIn(new Map([["A", { value: "1", source: "fact" }], ["B", { value: "2", source: "person" }]]), parts)).toBeNull();
    expect(
      closedIn(
        new Map([
          ["A", { value: "1", source: "clef" }],
          ["b", { value: "2", source: "person" }],
        ]),
        parts,
      ),
    ).toEqual({ source: "person", answers: [{ name: "A", value: "1" }, { name: "B", value: "2" }] });
  });
});

describe("buildReview", () => {
  it("counts the facts, the mapped facts, the open decisions, and the facts not relevant or replaced", () => {
    const { set, checked, decisions } = review();
    const model = buildReview({ checked, set, quoteType: "FirstPremium", submission: SAMPLE_SUBMISSION_TEXT, decisions });
    expect(model.counts).toEqual({ facts: 14, mapped: 7, needYou: 5, notRelevant: 2, withIssue: 0, notMapped: 0, unplaced: 0 });
  });

  it("folds the mapped facts by the page of their question, with the quote from the submission", () => {
    const { set, checked, decisions } = review();
    const model = buildReview({ checked, set, quoteType: "FirstPremium", submission: SAMPLE_SUBMISSION_TEXT, decisions });
    expect(model.pages.map((page) => [page.title, page.facts.map((item) => item.id)])).toEqual([
      ["Proposer details", ["f1", "f2", "f3", "f6"]],
      ["Cover", ["f7", "f9"]],
      ["Premium and claims", ["f13"]],
    ]);
    const name = model.pages[0].facts[1];
    expect(name.formName).toBe("Contact_Name");
    expect(name.questionText).toBe("Contact name");
    expect(name.value).toBe("Title: Ms, Firstname: Rhona, Surname: Pell");
    expect(name.conversion).toBe("Code split the value into Title, Firstname, and Surname.");
    expect(name.excerpt).toBe("Contact: Ms Rhona Pell");
    expect(name.quote?.line).toBe(5);
    // A choice shows its option label.
    expect(model.pages[1].facts[0].value).toBe("£10,000,000");
  });

  it("lists the facts not relevant and replaced, each with its reason", () => {
    const { set, checked, decisions } = review();
    const model = buildReview({ checked, set, quoteType: "FirstPremium", submission: SAMPLE_SUBMISSION_TEXT, decisions });
    expect(model.unused.map((item) => [item.id, item.state, item.reason])).toEqual([
      ["f5", "replaced", "A later line gives the start date."],
      ["f14", "not relevant", "The office hours of the broker. No question asks them."],
    ]);
  });

  it("marks a mapped fact that the person changed", () => {
    const { set, checked, decisions } = review({ PersonPosition: "Owner" });
    const model = buildReview({ checked, set, quoteType: "FirstPremium", submission: SAMPLE_SUBMISSION_TEXT, decisions });
    const position = model.pages[0].facts.find((item) => item.id === "f3");
    expect(position?.changedByYou).toBe(true);
    expect(model.counts.mapped).toBe(7);
  });
});

describe("optionLabels", () => {
  it("gives the label of each option whose label differs from its value", () => {
    const labels = optionLabels(sampleReviewSet());
    expect(labels.get("POL_REQUIRED")?.get("5000000")).toBe("£5,000,000");
    expect(labels.get("TERRORISM")).toBeUndefined();
  });
});

// T9e (Nic, 2026-11-27): one fact can answer two questions. The review shows each part on its own row, with its
// question, its value, and its conversion. All values are synthetic.
describe("buildReview: a split fact", () => {
  const TEXT = "Synthetic.\nDay one uplift on buildings and contents | 30% & 15%";
  const QUOTE = "Day one uplift on buildings and contents | 30% & 15%";
  const set = () =>
    setOf([
      page("Page1", [
        q("Bld_Uplift", "DropDown", { text: "Buildings day one uplift", options: ["15", "20", "30", "35"].map((value) => ({ key: value, value })) }),
        q("Cnt_Uplift", "DropDown", { text: "Contents day one uplift", options: ["15", "20", "30", "35"].map((value) => ({ key: value, value })) }),
      ]),
    ]);
  const build = (buildings: string) => {
    const mapping: Mapping = {
      facts: [{ id: "f1", topic: "submission", label: "Uplift", value: "30% & 15%", source: "submission", quote: QUOTE }],
      dispositions: [
        { factId: "f1", state: "mapped", destination: { kind: "question", name: "Bld_Uplift" }, value: buildings, conversion: 'Part "30%" of the fact.' },
        { factId: "f1", state: "mapped", destination: { kind: "question", name: "Cnt_Uplift" }, value: "15", conversion: 'Part "15%" of the fact.' },
      ],
    };
    const checked = checkMapping(mapping, TEXT, set(), "FirstPremium", { now: NOW });
    const decisions = resolveDecisions(checked, set(), "FirstPremium", {});
    return { model: buildReview({ checked, set: set(), quoteType: "FirstPremium", submission: TEXT, decisions }), decisions };
  };

  it("shows one row for each part of the split, on the page of its question", () => {
    // The review of T9e: the value of each part must be its named part, so "30" under Part "30%".
    const { model, decisions } = build("30");
    expect(decisions).toEqual([]);
    expect(model.pages.flatMap((group) => group.facts).map((fact) => [fact.id, fact.formName, fact.value, fact.conversion])).toEqual([
      ["f1", "Bld_Uplift", "30", 'Part "30%" of the fact.'],
      ["f1", "Cnt_Uplift", "15", 'Part "15%" of the fact.'],
    ]);
    expect(model.counts.mapped).toBe(2);
    expect(model.withIssue).toEqual([]);
  });

  // Review of T9f: a choice also compares with one trailing % removed, so the part "30%" maps to the option "30".
  it("maps the part 30% to the option 30, with no decision", () => {
    const { model, decisions } = build("30%");
    expect(decisions).toEqual([]);
    expect(model.pages.flatMap((group) => group.facts).map((fact) => [fact.formName, fact.value])).toEqual([
      ["Bld_Uplift", "30"],
      ["Cnt_Uplift", "15"],
    ]);
    expect(model.withIssue).toEqual([]);
  });
});

// Review of T9e (2026-11-27): code decides "not in play" for each part of a split, by the name of its question.
// Task 9ad: a fact with a part in play shows no "not in play" row. A fact with no part in play shows one such row.
describe("buildReview: a split fact with one part not in play", () => {
  const TEXT = "Synthetic.\nUplift on buildings and contents | 20% & 15%";
  const QUOTE = "Uplift on buildings and contents | 20% & 15%";
  const options = ["15", "20", "35"].map((value) => ({ key: value, value }));
  const set = setOf([
    page("P1", [q("Cnt_YN", "Radio", { options: yesNo() }), q("Bld_YN", "Radio", { options: yesNo() }), q("Bld_Uplift", "DropDown", { options }), q("Cnt_Uplift", "DropDown", { options })], [
      show("Cnt_Uplift", rule("Cnt_YN", "EQUAL", "String", "Yes")),
      show("Bld_Uplift", rule("Bld_YN", "EQUAL", "String", "Yes")),
    ]),
  ]);
  const mapping: Mapping = {
    facts: [{ id: "f1", topic: "submission", label: "Uplift", value: "20% & 15%", source: "submission", quote: QUOTE }],
    dispositions: [
      { factId: "f1", state: "mapped", destination: { kind: "question", name: "Bld_Uplift" }, value: "20", conversion: 'Part "20%" of the fact.' },
      { factId: "f1", state: "mapped", destination: { kind: "question", name: "Cnt_Uplift" }, value: "15", conversion: 'Part "15%" of the fact.' },
    ],
  };
  const build = (answers: Record<string, string>) => {
    const checked = checkMapping(mapping, TEXT, set, "FirstPremium", { now: NOW, answers });
    const decisions = resolveDecisions(checked, set, "FirstPremium", {});
    return { checked, model: buildReview({ checked, set, quoteType: "FirstPremium", submission: TEXT, decisions }) };
  };

  it("shows the part in play as a row, and no not-in-play row for the fact", () => {
    const { checked, model } = build({ Cnt_YN: "No", Bld_YN: "Yes" });
    expect(checked.answers).toEqual([{ factId: "f1", name: "Bld_Uplift", value: "20" }]);
    expect(model.pages.flatMap((group) => group.facts).map((fact) => [fact.formName, fact.value])).toEqual([["Bld_Uplift", "20"]]);
    expect(model.unused).toEqual([]);
  });

  it("shows one not-in-play row when no part is in play", () => {
    const { model } = build({ Cnt_YN: "No", Bld_YN: "No" });
    expect(model.pages.flatMap((group) => group.facts)).toEqual([]);
    expect(model.unused.map((item) => [item.id, item.state])).toEqual([["f1", "not in play"]]);
  });
});

// Task 9ad: a fact mapped to a cover date shows the name of the cover field as its question, not an empty text.
describe("buildReview: a fact mapped to a cover date", () => {
  it("names the cover field as the question", () => {
    const TEXT = "Synthetic.\nEffective Date   1 February 2027\nExpiry Date   31 January 2028";
    const set = setOf([page("P1", [q("Trade", "Text", { text: "Trade" })])]);
    const mapping: Mapping = {
      facts: [
        { id: "f1", topic: "submission", label: "Effective date", value: "1 February 2027", source: "submission", quote: "Effective Date   1 February 2027" },
        { id: "f2", topic: "submission", label: "Expiry date", value: "31 January 2028", source: "submission", quote: "Expiry Date   31 January 2028" },
      ],
      dispositions: [
        { factId: "f1", state: "mapped", destination: { kind: "cover", field: "inceptionDate" }, value: "2027-02-01", conversion: "The date in yyyy-MM-dd form." },
        { factId: "f2", state: "mapped", destination: { kind: "cover", field: "expiryDate" }, value: "2028-01-31", conversion: "The date in yyyy-MM-dd form." },
      ],
    };
    const checked = checkMapping(mapping, TEXT, set, "FirstPremium", { now: NOW });
    const decisions = resolveDecisions(checked, set, "FirstPremium", {});
    const model = buildReview({ checked, set, quoteType: "FirstPremium", submission: TEXT, decisions });
    expect(model.pages.flatMap((group) => group.facts).map((fact) => [fact.id, fact.questionText, fact.formName])).toEqual([
      ["f1", "Inception date", null],
      ["f2", "Expiry date", null],
    ]);
  });
});

// T9f (Nic, 2026-11-27): a derived value is a decision of the review, with the source "derived" once accepted. All
// values are synthetic.
describe("the review: a derived value", () => {
  // A full date: a year alone with no inception date gives no count (review of Task 9p).
  const TEXT = "Synthetic.\nDate purchased | 01/03/2019";
  const set = () => setOf([page("Page1", [q("YearsOwned", "Number", { text: "How many years have you owned the property?" })])]);
  const mapping: Mapping = {
    facts: [{ id: "f1", topic: "submission", label: "Date purchased", value: "01/03/2019", source: "submission", quote: "Date purchased | 01/03/2019" }],
    dispositions: [{ factId: "f1", state: "needs clarification", question: "How many years?", destination: { kind: "question", name: "YearsOwned" }, conversion: "years since" }],
  };
  const build = (draft: QuoteDraft = new Map()) => {
    const checked = checkMapping(mapping, TEXT, set(), "FirstPremium", { now: NOW });
    const decisions = resolveDecisions(checked, set(), "FirstPremium", { draft, today: "2026-11-27" });
    return { model: buildReview({ checked, set: set(), quoteType: "FirstPremium", submission: TEXT, decisions }), decisions };
  };

  it("shows the fact as an open decision, not as a fact with an issue", () => {
    const { model, decisions } = build();
    expect(decisions.map((decision) => [decision.kind, decision.derived?.value])).toEqual([["derive", "7"]]);
    expect(model.withIssue).toEqual([]);
    expect(model.counts.needYou).toBe(1);
  });

  it("closes the decision with the source derived after the accept, and keeps it closed", () => {
    const draft: QuoteDraft = new Map([["YearsOwned", { value: "7", source: "derived" }]]);
    const { model, decisions } = build(draft);
    expect(decisions[0]!.closed).toEqual({ source: "derived", answers: [{ name: "YearsOwned", value: "7" }] });
    expect(model.counts.needYou).toBe(0);
    expect(closedIn(draft, decisions[0]!.parts)?.source).toBe("derived");
    const kept = keepDecisions(new Map([[decisions[0]!.key, { number: 1, decision: decisions[0]! }]]), [], draft);
    expect(kept.decisions.map((decision) => decision.closed?.source)).toEqual(["derived"]);
  });

  it("sends a derived answer in the body, as any other answer of the draft", () => {
    const draft: QuoteDraft = new Map([["YearsOwned", { value: "7", source: "derived" }]]);
    expect(quoteAnswers([], draft, { today: "2026-11-27" })).toEqual([{ questionName: "YearsOwned", value: "7" }]);
  });
});

// Slice 5 Task 18c (Nic's decision 3 of 2026-11-28): a fact whose quote is on a page that the vision model read shows
// a mark in the review, with "not checked" for a page with no text layer. The span of each page comes from the merge.
describe("buildReview: facts on a page that the vision model read", () => {
  function spanOf(quote: string) {
    const span = findQuote(SAMPLE_SUBMISSION_TEXT, quote);
    if (span === null) throw new Error("The sample has no such quote.");
    return span;
  }

  it("marks a mapped fact and an unused fact on a vision page, and no fact on a page that code read", () => {
    const { set, checked, decisions } = review();
    const contact = spanOf("Contact: Ms Rhona Pell");
    const start = spanOf("Start date: to be confirmed");
    const visionPages = [
      { page: 2, start: contact.start - 1, end: contact.end, checked: false },
      { page: 3, start: start.start, end: start.end + 1, checked: true },
    ];
    const model = buildReview({ checked, set, quoteType: "FirstPremium", submission: SAMPLE_SUBMISSION_TEXT, decisions, visionPages });
    const facts = model.pages.flatMap((page) => page.facts);
    expect(facts.find((item) => item.id === "f2")?.vision).toEqual({ page: 2, checked: false });
    expect(facts.find((item) => item.id === "f1")).not.toHaveProperty("vision");
    expect(model.unused.find((item) => item.id === "f5")?.vision).toEqual({ page: 3, checked: true });
    expect(model.unused.find((item) => item.id === "f14")).not.toHaveProperty("vision");
  });

  it("marks no fact when no page was read by the vision model", () => {
    const { set, checked, decisions } = review();
    const model = buildReview({ checked, set, quoteType: "FirstPremium", submission: SAMPLE_SUBMISSION_TEXT, decisions });
    for (const item of model.pages.flatMap((page) => page.facts)) expect(item).not.toHaveProperty("vision");
  });
});

// Task 9n, sub-tasks 4 and 5 (Nic, 2026-11-29): every fact is resolved before Confirm. The facts that no question takes
// show in their own group. Each fact with an issue says why it is open. A clarification shows the model's question in
// its own field. The person marks a fact as not needed, and the open facts are the facts that the person did not mark.
describe("buildReview: the facts that no question takes, and why each fact is open", () => {
  function checked() {
    const set = sampleReviewSet();
    const mapping: Mapping = {
      facts: SAMPLE_MAPPING.facts,
      dispositions: SAMPLE_MAPPING.dispositions.flatMap((disposition) => {
        if (disposition.factId === "f14") return [{ factId: "f14", state: "not mapped", reason: "No question takes it." } as const];
        if (disposition.factId === "f13") return [{ factId: "f13", state: "needs clarification", question: "Does none mean no claims at all?" } as const];
        // f3 gets two dispositions that code cannot check, one of them not mapped: many-dispositions. Its answer still goes
        // to the body. Two mapped dispositions would give an "answers" decision instead (Task 9aa).
        if (disposition.factId === "f3") return [disposition, { factId: "f3", state: "not relevant", reason: "r" } as const];
        return [disposition];
      }),
    };
    return { set, checked: checkMapping(mapping, SAMPLE_SUBMISSION_TEXT, set, "FirstPremium", { defaults: defaults(), now: NOW }) };
  }
  function build(unitFailed = false) {
    const { set, checked: result } = checked();
    const decisions = resolveDecisions(result, set, "FirstPremium", { clef: SAMPLE_CLEF });
    return buildReview({ checked: result, set, quoteType: "FirstPremium", submission: SAMPLE_SUBMISSION_TEXT, decisions, unitFailed });
  }

  it("puts a fact that no question takes in its own group, not in the facts with an issue", () => {
    const model = build();
    expect(model.notMapped.map((item) => [item.id, item.message])).toEqual([["f14", "No question takes this fact."]]);
    expect(model.withIssue.map((item) => item.id)).toEqual(["f3", "f13"]);
    expect(model.counts.notMapped).toBe(1);
    expect(model.counts.withIssue).toBe(2);
    expect(model.unplaced).toEqual([]);
  });

  // Review R4: when a unit failed, code cannot tell that no question takes a fact. Such a fact shows apart.
  it("puts a fact that is not mapped in the group of a failed unit when a unit failed", () => {
    const model = build(true);
    expect(model.notMapped).toEqual([]);
    expect(model.unplaced.map((item) => [item.id, item.message])).toEqual([["f14", "No question took this fact, but a unit failed. A question of its pages may take it."]]);
    expect(model.counts.unplaced).toBe(1);
  });

  it("says that the model asked a question, and shows the question in its own field", () => {
    const item = build().withIssue.find((entry) => entry.id === "f13")!;
    expect(item.message).toBe("The model asked a question about this fact.");
    expect(item.question).toBe("Does none mean no claims at all?");
    expect(build().notMapped[0]).not.toHaveProperty("question");
  });

  // Review of Task 9p: a replacement by a fact that no question takes blocks. The fact shows with its issue and the
  // model's reason, and counts as open until the person marks it.
  it("shows a fact with a bad replacement as a fact with an issue, with the model's reason, and counts it as open", () => {
    const set = sampleReviewSet();
    const mapping: Mapping = {
      facts: SAMPLE_MAPPING.facts,
      dispositions: SAMPLE_MAPPING.dispositions.map((disposition) => (disposition.factId === "f6" ? ({ factId: "f6", state: "not relevant", reason: "r" } as const) : disposition)),
    };
    const result = checkMapping(mapping, SAMPLE_SUBMISSION_TEXT, set, "FirstPremium", { defaults: defaults(), now: NOW });
    const decisions = resolveDecisions(result, set, "FirstPremium", { clef: SAMPLE_CLEF });
    const model = buildReview({ checked: result, set, quoteType: "FirstPremium", submission: SAMPLE_SUBMISSION_TEXT, decisions });
    expect(model.withIssue.find((item) => item.id === "f5")).toMatchObject({
      message: "Only a later fact that a question takes can replace this fact.",
      reason: "A later line gives the start date.",
    });
    expect(model.unused.map((item) => item.id)).not.toContain("f5");
    expect(openFactIds(model, new Map())).toContain("f5");
    expect(openFactIds(model, new Map([["f5", issueKeyOf(result, "f5")]]))).not.toContain("f5");
  });

  it("gives no group of facts that no question takes for the sample, where each fact has a question", () => {
    const { set, checked: result, decisions } = review();
    const model = buildReview({ checked: result, set, quoteType: "FirstPremium", submission: SAMPLE_SUBMISSION_TEXT, decisions });
    expect(model.notMapped).toEqual([]);
    expect(model.counts.notMapped).toBe(0);
  });

  // Review R4: a mark holds the issue that it resolved. A mark of another issue does not count.
  it("counts each open fact until the person marks it for its current issue", () => {
    const model = build();
    const { checked: result } = checked();
    const keys = new Map(["f3", "f13", "f14"].map((id) => [id, issueKeyOf(result, id)]));
    expect([...keys.values()].every((key) => key !== "")).toBe(true);
    expect(model.withIssue.concat(model.notMapped).map((item) => item.issueKey)).toEqual([keys.get("f3"), keys.get("f13"), keys.get("f14")]);
    expect(openFactIds(model, new Map())).toEqual(["f3", "f13", "f14"]);
    expect(openFactIds(model, new Map([["f14", keys.get("f14")!]]))).toEqual(["f3", "f13"]);
    expect(openFactIds(model, new Map([["f14", "unresolved:needs clarification"]]))).toEqual(["f3", "f13", "f14"]);
    expect(openFactIds(model, new Map([...keys]))).toEqual([]);
    expect(openFactIds(model, new Map([["f1", "x"]]))).toEqual(["f3", "f13", "f14"]);
  });

  // Review R3: a fact marked as not needed gives no answer to the body.
  it("drops every answer of a fact that the person marked for its current issue", () => {
    const { checked: result } = checked();
    expect(result.answers.some((answer) => answer.factId === "f3")).toBe(true);
    const kept = withoutMarked(result, new Map([["f3", issueKeyOf(result, "f3")]]));
    expect(kept.answers.some((answer) => answer.factId === "f3")).toBe(false);
    expect(kept.answers).toHaveLength(result.answers.filter((answer) => answer.factId !== "f3").length);
    // A mark of an old issue drops nothing.
    expect(withoutMarked(result, new Map([["f3", "old"]])).answers).toEqual(result.answers);
  });

  it("drops a cover date of a marked fact", () => {
    const { checked: result } = checked();
    const cover = { inceptionDate: { factId: "f3", value: "2027-02-01" } };
    expect(withoutMarked({ ...result, cover }, new Map([["f3", issueKeyOf(result, "f3")]])).cover).toEqual({});
  });
});

// Task 9q, sub-task 2 (2026-11-30): two facts that give one question the same answer. Each fact keeps its own row, the
// rows stand together under the question, and each row names the other fact. Different values stay a conflict. A fact
// that the person marks as not needed gives no answer, and the other fact still gives its own. Synthetic values only.
describe("buildReview: two facts with the same answer", () => {
  const TEXT = "Synthetic.\nWalls | 100% brick\nOccupied by | one tenant\nWall material | Brick\nWall material again | Stone";
  const set = () =>
    setOf([
      page("Page1", [
        q("Walls", "DropDown", { text: "Construction of the walls", options: ["Brick", "Stone"].map((value) => ({ key: value, value })) }),
        q("Tenants", "Radio", { text: "More than one tenant?", options: yesNo() }),
      ]),
    ]);
  const facts = [
    { id: "f1", topic: "risk", label: "Walls", value: "100% brick", source: "submission", quote: "Walls | 100% brick" },
    { id: "f2", topic: "risk", label: "Tenancy", value: "one tenant", source: "submission", quote: "Occupied by | one tenant" },
    { id: "f3", topic: "risk", label: "Wall material", value: "Brick", source: "submission", quote: "Wall material | Brick" },
    { id: "f4", topic: "risk", label: "Wall material again", value: "Stone", source: "submission", quote: "Wall material again | Stone" },
  ] as const;
  const walls = { kind: "question", name: "Walls" } as const;
  const build = (third: "f3" | "f4", marks: ReadonlyMap<string, string> = new Map()) => {
    const mapping: Mapping = {
      facts: facts.filter((fact) => fact.id !== (third === "f3" ? "f4" : "f3")).map((fact) => ({ ...fact })),
      dispositions: [
        { factId: "f1", state: "mapped", destination: walls, value: "Brick", conversion: "100% brick, so the walls are built of brick." },
        { factId: "f2", state: "mapped", destination: { kind: "question", name: "Tenants" }, value: "No", conversion: "One tenant, so not more than one." },
        { factId: third, state: "mapped", destination: walls, value: third === "f3" ? "Brick" : "Stone" },
      ],
    };
    const checked = checkMapping(mapping, TEXT, set(), "FirstPremium", { now: NOW });
    const decisions = resolveDecisions(checked, set(), "FirstPremium", {});
    return { checked, decisions, model: buildReview({ checked, set: set(), quoteType: "FirstPremium", submission: TEXT, decisions }), marked: withoutMarked(checked, marks) };
  };

  it("shows both facts under the question, next to each other, and names the other fact on each row", () => {
    const { checked, decisions, model } = build("f3");
    expect(decisions).toEqual([]);
    expect(checked.issues.filter((issue) => issue.blocking)).toEqual([]);
    expect(checked.answers).toEqual([
      { factId: "f1", name: "Walls", value: "Brick" },
      { factId: "f2", name: "Tenants", value: "No" },
      { factId: "f3", name: "Walls", value: "Brick" },
    ]);
    expect(model.pages.flatMap((group) => group.facts).map((fact) => [fact.id, fact.formName, fact.value, fact.sameAnswer ?? []])).toEqual([
      ["f1", "Walls", "Brick", ["Wall material"]],
      ["f3", "Walls", "Brick", ["Walls"]],
      ["f2", "Tenants", "No", []],
    ]);
    expect(model.counts.mapped).toBe(3);
  });

  it("keeps different values a conflict, with no same-answer note", () => {
    const { checked, decisions } = build("f4");
    expect(checked.issues).toEqual([expect.objectContaining({ kind: "conflict", factId: "f4", with: "f1", blocking: true, name: "Walls" })]);
    expect(decisions.map((decision) => decision.kind)).toEqual(["conflict"]);
  });

  it("takes only the answer of a marked fact out of the body", () => {
    // A fact with no blocking issue cannot be marked (its issue key is ""), so the other fact's mark is the case to test:
    // both facts are clean, and no mark applies.
    const { marked } = build("f3", new Map([["f3", ""]]));
    expect(marked.answers.map((answer) => answer.factId)).toEqual(["f1", "f2", "f3"]);
  });
});

// Task 9r, sub-task 4 (Nic, 2026-11-30): a sum insured gave only the gate Yes, and the amount went to no question. The
// fact row then shows a note that does not block. Synthetic data only.
describe("buildReview: a gate Yes from a sum insured with no amount question", () => {
  const GATE_YES = "A sum insured for the cover means that the cover is required.";
  const TEXT = "Synthetic.\nLoss of licence sum insured | £100,000\n";
  const set = () => setOf([page("Page1", [q("Cover_YN", "Radio", { text: "Is the cover required?", options: yesNo() }), q("Cover_SI", "Money", { text: "Sum insured" })])]);
  const sum = { id: "f1", topic: "cover", label: "Loss of licence", value: "£100,000", source: "submission", quote: "Loss of licence sum insured | £100,000" } as const;
  const build = (dispositions: Mapping["dispositions"]) => {
    const checked = checkMapping({ facts: [{ ...sum }], dispositions }, TEXT, set(), "FirstPremium", { now: NOW });
    const decisions = resolveDecisions(checked, set(), "FirstPremium", {});
    return { checked, model: buildReview({ checked, set: set(), quoteType: "FirstPremium", submission: TEXT, decisions }) };
  };

  it("notes that the amount goes to no question, with no blocking issue", () => {
    const { checked, model } = build([{ factId: "f1", state: "mapped", destination: { kind: "question", name: "Cover_YN" }, value: "Yes", conversion: GATE_YES }]);
    expect(checked.issues.filter((issue) => issue.blocking)).toEqual([]);
    const rows = model.pages.flatMap((group) => group.facts);
    expect(rows.map((row) => [row.formName, row.noAmountQuestion])).toEqual([["Cover_YN", true]]);
    expect(model.withIssue).toEqual([]);
  });

  it("gives no note when the amount also goes to a number question", () => {
    const { model } = build([
      { factId: "f1", state: "mapped", destination: { kind: "question", name: "Cover_YN" }, value: "Yes", conversion: GATE_YES },
      { factId: "f1", state: "mapped", destination: { kind: "question", name: "Cover_SI" }, value: "100000", conversion: "The sum with no sign or comma." },
    ]);
    const rows = model.pages.flatMap((group) => group.facts);
    expect(rows.map((row) => row.formName)).toEqual(["Cover_YN", "Cover_SI"]);
    expect(rows.every((row) => row.noAmountQuestion === undefined)).toBe(true);
  });

  it("gives no note for a Yes with another conversion", () => {
    const { model } = build([{ factId: "f1", state: "mapped", destination: { kind: "question", name: "Cover_YN" }, value: "Yes", conversion: "The broker asks for the cover." }]);
    expect(model.pages.flatMap((group) => group.facts).map((row) => row.noAmountQuestion)).toEqual([undefined]);
  });
});

// Task 9z (Nic, 2026-11-30): a fact whose value came from a closed decision shows once under its question, as a short
// line that names the decision. A fact in an open decision shows only in the decision. Synthetic data only.
describe("buildReview: a fact settled by a closed decision", () => {
  function closedReview(answers: Record<string, string>, source: "person" | "clef" = "person") {
    const first = keepDecisions(new Map(), review().decisions, new Map());
    const draft: QuoteDraft = new Map(Object.entries(answers).map(([name, value]) => [name, { value, source }]));
    const { set, checked, decisions } = review(answers, draft);
    const kept = keepDecisions(first.registry, decisions, draft);
    return buildReview({ checked, set, quoteType: "FirstPremium", submission: SAMPLE_SUBMISSION_TEXT, decisions: kept.decisions });
  }

  it("shows the fact of an answered misfit as a short line from its decision, not as a full row", () => {
    const model = closedReview({ PolicyholderType: "Commercial SME customer" });
    const proposer = model.pages.find((page) => page.title === "Proposer details")!;
    expect(proposer.facts.map((fact) => fact.id)).toEqual(["f1", "f2", "f3", "f6"]);
    expect(proposer.decided).toEqual([{ id: "f4", label: "Policyholder type", value: "Commercial SME customer", decision: 1 }]);
    expect(model.counts.needYou).toBe(4);
    expect(model.counts.mapped).toBe(8);
  });

  it("shows each fact of an answered conflict as a short line with the value of the decision", () => {
    const model = closedReview({ Target_Premium: "4500" });
    const premium = model.pages.find((page) => page.title === "Premium and claims")!;
    expect(premium.decided).toEqual([
      { id: "f11", label: "Target premium", value: "4500", decision: 3 },
      { id: "f12", label: "Target premium", value: "4500", decision: 3 },
    ]);
  });

  it("gives no short line for a fact of an open decision", () => {
    const model = closedReview({});
    expect(model.pages.flatMap((page) => page.decided ?? [])).toEqual([]);
  });
});

describe("lineText (Task 18f)", () => {
  it("gives the line, and the file name in a bundle", () => {
    expect(lineText({ line: 12 })).toBe("line 12");
    expect(lineText({ line: 12, file: "broker-email.eml" })).toBe("line 12 of broker-email.eml");
  });

  it("gives the file of a fact in a bundle from factLocation", () => {
    const text = ["File 1: a.eml", "From: a@example.test", "", "Limit: 1", "", "File 2: b.txt", "Limit: 2"].join("\n");
    expect(factLocation(text, { quote: "Limit: 2" }).quote).toMatchObject({ line: 7, file: "b.txt" });
  });
});
