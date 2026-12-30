import { describe, expect, it } from "vitest";
import { builtBundle } from "../../../test/built-bundle";
import { deepFreeze } from "../../../test/deep-freeze";
import { hide, rule, show } from "../../../test/property-owners-set";
import { column, question, setWithPages } from "../../../test/question-set-builder";
import type { PageTrigger, Question, QuestionSet, TableColumn } from "../question-set/types";
import { compareBundles, totalsOf, type BundleCompare, type CompareSide } from "./compare";
import { questionSetRecords } from "./question-set";

// Every set is synthetic.

type Compared = Extract<BundleCompare, { ok: true }>;

function side(set: QuestionSet): CompareSide {
  return { records: deepFreeze(questionSetRecords(set).records) };
}

function compareSets(reference: QuestionSet, built: QuestionSet): Compared {
  const result = compareBundles(side(reference), side(built));
  if (!result.ok) throw new Error("expected a compare");
  return result;
}

function compare(reference: Question[][], built: Question[][]): Compared {
  return compareSets(setWithPages(...reference), setWithPages(...built));
}

function q(formName: string | null, text: string | null = null, overrides: Partial<Question> = {}): Question {
  return { ...question(formName), text, ...overrides };
}

function col(formName: string, text: string, overrides: Partial<TableColumn> = {}): TableColumn {
  return { ...column(formName), text, ...overrides };
}

function multi(formName: string, text: string, columns: TableColumn[], controlType = "MultiPage"): Question {
  return { ...question(formName, controlType, columns), text };
}

// Each reference question as "<name>@<page>", with its match, or "missing".
function rows({ questions }: Compared): [string, string][] {
  const name = ({ parent, formName, pageId }: { parent: string | null; formName: string | null; pageId: string | null }) =>
    `${parent === null ? "" : `${parent}.`}${formName}@${pageId}`;
  return questions.map((row) => [name(row.reference), row.found ? `${name(row.built)} by ${row.matchedBy}` : "missing"]);
}

function names(items: readonly { formName: string | null }[]): (string | null)[] {
  return items.map(({ formName }) => formName);
}

// The matched and the extra questions of each side add up to its total.
function expectComplete(result: Compared): void {
  const found = result.questions.filter((row) => row.found);
  const { reference, built } = result.counts;
  expect(result.questions).toHaveLength(reference.questions + reference.columns);
  expect(found.length + result.extra.reference.length).toBe(reference.questions + reference.columns);
  expect(found.length + result.extra.built.length).toBe(built.questions + built.columns);
  expect(new Set(found.map((row) => row.built)).size).toBe(found.length);
}

describe("compareBundles: found", () => {
  it("matches by form name, also on another page", () => {
    const result = compare([[q("Trade", "Trade")], []], [[], [q("Trade", "Your trade")]]);
    expect(rows(result)).toEqual([["Trade@Page1", "Trade@Page2 by form-name"]]);
    expect(result.extra).toEqual({ reference: [], built: [] });
  });

  it("matches form names with case, as Core does", () => {
    expect(rows(compare([[q("Trade", "A")]], [[q("trade", "B")]]))).toEqual([["Trade@Page1", "missing"]]);
  });

  it("matches by text inside the same page, with no case and no extra spaces", () => {
    const result = compare([[q("Trade", "Main  trade ")]], [[q("MainTrade", "main trade")]]);
    expect(rows(result)).toEqual([["Trade@Page1", "MainTrade@Page1 by text"]]);
  });

  it("never matches by text across pages", () => {
    const result = compare([[q("Trade", "Main trade")], [q("Other", "Other")]], [[q("Other", "Other")], [q("MainTrade", "Main trade")]]);
    expect(rows(result)).toEqual([
      ["Trade@Page1", "missing"],
      ["Other@Page2", "Other@Page1 by form-name"],
    ]);
    expect(names(result.extra.built)).toEqual(["MainTrade"]);
  });

  it("gives a form name match before a text match, in any order of the questions", () => {
    const result = compare([[q("A", "Same text"), q("B", "Text of B")]], [[q("B", "Same text"), q("C", "Same text")]]);
    expect(rows(result)).toEqual([
      ["A@Page1", "C@Page1 by text"],
      ["B@Page1", "B@Page1 by form-name"],
    ]);
    expectComplete(result);
  });

  it("lists the extra questions of each side", () => {
    const result = compare([[q("A", "A"), q("Old", "Old")]], [[q("New", "New"), q("A", "A")]]);
    expect(result.extra.reference).toEqual([{ kind: "question", pageId: "Page1", pageTitle: "Shop details", parent: null, formName: "Old", text: "Old", controlType: "Text" }]);
    expect(names(result.extra.built)).toEqual(["New"]);
    expectComplete(result);
  });
});

describe("compareBundles: the same page", () => {
  const titled = (pages: [id: string, title: string | null, questions: Question[]][]): QuestionSet => {
    const set = setWithPages(...pages.map(([, , questions]) => questions));
    return { ...set, questionPages: set.questionPages.map((page, index) => ({ ...page, questionPageId: pages[index][0], pageTitle: pages[index][1] })) };
  };

  it("pairs pages by title before page id, because a build gives its own page ids", () => {
    const result = compareSets(
      titled([["Page1", "Premises", [q("A", "Notes")]], ["Page2", "Claims", [q("B", "Notes")]]]),
      titled([["Page1", "Claims", [q("X", "Notes")]], ["Page2", "Premises", [q("Y", "Notes")]]]),
    );
    expect(rows(result)).toEqual([
      ["A@Page1", "Y@Page2 by text"],
      ["B@Page2", "X@Page1 by text"],
    ]);
  });

  it("pairs pages by page id when one title or both titles are blank", () => {
    const result = compareSets(
      titled([["Page1", "Premises", [q("A", "Notes")]], ["Page2", null, [q("B", "Use")]], ["Page3", " ", [q("C", "Area")]]]),
      titled([["Page1", "", [q("X", "Notes")]], ["Page2", "Use", [q("Y", "Use")]], ["Page3", null, [q("Z", "Area")]]]),
    );
    expect(rows(result)).toEqual([
      ["A@Page1", "X@Page1 by text"],
      ["B@Page2", "Y@Page2 by text"],
      ["C@Page3", "Z@Page3 by text"],
    ]);
  });

  it("never pairs two pages with the same id and two different titles", () => {
    const result = compareSets(
      titled([["Page3", "Additional Covers", [q("A", "Cover needed"), q("B", "Sum insured")]]]),
      titled([["Page3", "Property Schedule", [q("X", "Cover needed"), q("Y", "Sum insured")]]]),
    );
    expect(result.totals).toMatchObject({ questions: 2, found: 0 });
    expect(names(result.extra.built)).toEqual(["X", "Y"]);
    expectComplete(result);
  });

  it("pairs pages by id and title before title alone, when two pages have one title", () => {
    const result = compareSets(titled([["Page1", "Cover", [q("A", "Notes")]], ["Page2", "Cover", [q("B", "Notes")]]]), titled([["Page2", "Cover", [q("X", "Notes")]]]));
    expect(rows(result)).toEqual([
      ["A@Page1", "missing"],
      ["B@Page2", "X@Page2 by text"],
    ]);
  });

  it("gives missing and extra questions for a page that one side only has", () => {
    const result = compareSets(titled([["Page1", "Premises", [q("A", "Notes")]]]), titled([["Page9", "Claims", [q("B", "Notes")]]]));
    expect(rows(result)).toEqual([["A@Page1", "missing"]]);
    expect(names(result.extra.built)).toEqual(["B"]);
    expectComplete(result);
  });
});

describe("compareBundles: repeated and blank names and texts", () => {
  it("matches a repeated form name on the same page first, then in order", () => {
    const result = compare([[q("A", "1")], [q("A", "2"), q("A", "3")]], [[], [q("A", "4"), q("A", "5")]]);
    expect(rows(result)).toEqual([
      ["A@Page1", "missing"],
      ["A@Page2", "A@Page2 by form-name"],
      ["A@Page2", "A@Page2 by form-name"],
    ]);
    expectComplete(result);
  });

  it("matches a repeated text in order, each question once", () => {
    const result = compare([[q("A", "Details"), q("B", "Details"), q("C", "Details")]], [[q("X", "Details"), q("Y", "Details")]]);
    expect(rows(result)).toEqual([
      ["A@Page1", "X@Page1 by text"],
      ["B@Page1", "Y@Page1 by text"],
      ["C@Page1", "missing"],
    ]);
    expectComplete(result);
  });

  it("matches a repeated text with the same control type first", () => {
    const result = compare(
      [[q("A", "Details"), q("B", "Details", { controlType: "DropDown" }), q("C", "Details", { controlType: "Money" })]],
      [[q("X", "Details", { controlType: "dropdown" }), q("Y", "Details", { controlType: "Number" }), q("Z", "Details")]],
    );
    expect(rows(result)).toEqual([
      ["A@Page1", "Z@Page1 by text"],
      ["B@Page1", "X@Page1 by text"],
      ["C@Page1", "Y@Page1 by text"],
    ]);
    expect(result.totals).toMatchObject({ found: 3, sameType: 2 });
    expectComplete(result);
  });

  it("never matches a blank form name or a blank text", () => {
    const result = compare([[q(null, null), q("", " "), q("A", "")]], [[q(null, null), q("", " "), q("B", "")]]);
    expect(result.totals.found).toBe(0);
    expect(result.extra.reference).toHaveLength(3);
    expect(result.extra.built).toHaveLength(3);
    expectComplete(result);
  });
});

describe("compareBundles: same control type", () => {
  it("compares the control type of a match", () => {
    const result = compare([[q("A", "A"), q("B", "B")]], [[q("A", "A", { controlType: "DropDown" }), q("B", "Other text")]]);
    expect(result.questions.map((row) => row.sameType)).toEqual([false, true]);
  });

  it("reads a type name with no case, as Core does, and keeps Radio and YesNo apart", () => {
    const result = compare([[q("A", "A", { controlType: "DropDown" }), q("B", "B", { controlType: "Radio" })]], [[q("A", "A", { controlType: "dropdown" }), q("B", "B", { controlType: "YesNo" })]]);
    expect(result.questions.map((row) => row.sameType)).toEqual([true, false]);
  });

  it("compares two types outside Core's list as text", () => {
    const result = compare([[q("A", "A", { controlType: "Synth.One" }), q("B", "B", { controlType: "Synth.One" })]], [[q("A", "A", { controlType: "Synth.Two" }), q("B", "B", { controlType: "Synth.One" })]]);
    expect(result.questions.map((row) => row.sameType)).toEqual([false, true]);
  });

  it("gives false for a missing question", () => {
    expect(compare([[q("A", "A")]], [[]]).questions).toMatchObject([{ found: false, sameType: false, exact: false }]);
  });
});

describe("compareBundles: the fields that differ", () => {
  const differsOf = (reference: QuestionSet, built: QuestionSet) => compareSets(reference, built).questions.map((row) => (row.found ? row.differs : undefined));
  const one = (item: Question) => setWithPages([item]);

  it("names each field that differs, and none for an exact match", () => {
    expect(differsOf(one(q("A", "A", { required: true })), one(q("A", "B", { required: false, controlType: "Date" })))).toEqual([expect.arrayContaining(["text", "required", "controlType"])]);
    expect(differsOf(one(q("A", "A")), one(q("A", "A")))).toEqual([[]]);
    expect(differsOf(one(q("A", "A")), setWithPages([]))).toEqual([undefined]);
  });

  it("names the system id, and the question of a column", () => {
    expect(differsOf(one(multi("P", "Properties", [col("Use", "Use")])), one(multi("Q", "Properties", [col("Use", "Use")])))).toEqual([["formName"], ["parent"]]);
  });

  it("is empty for the exact rows only", () => {
    const result = compare([[q("A", "A"), q("B", "B", { required: true })]], [[q("A", "A"), q("B", "B", { required: false })]]);
    for (const row of result.questions) expect(row.found && row.differs.length === 0).toBe(row.exact);
  });
});

describe("compareBundles: exact", () => {
  const exactOf = (reference: Partial<Question>, built: Partial<Question>) => compare([[q("A", "A", reference)]], [[q("A", "A", built)]]).questions[0].exact;

  it("is true when every field is equal", () => {
    expect(exactOf({}, {})).toBe(true);
  });

  it.each<[string, Partial<Question>]>([
    ["text", { text: "a" }],
    ["control type", { controlType: "TextArea" }],
    ["required", { required: false }],
    ["help text", { helpText: "Other" }],
    ["options", { options: [{ key: "Yes", value: "Yes" }] }],
    ["risk group", { riskGroup: "Contents" }],
  ])("is false when the %s differs", (_field, built) => {
    expect(exactOf({ required: true }, { required: true, ...built })).toBe(false);
  });

  it("is false when the order of the options differs", () => {
    const [yes, no] = [{ key: "Yes", value: "Yes" }, { key: "No", value: "No" }];
    expect(exactOf({ options: [yes, no] }, { options: [no, yes] })).toBe(false);
  });

  it("reads an absent field and an empty field as the same value", () => {
    const empty = { helpText: "", infoText: null, readOnly: false, maxDays: 0, defaultTime: "00:00:00", options: [] };
    const absent = { helpText: undefined, infoText: undefined, readOnly: undefined, maxDays: undefined, defaultTime: undefined, options: undefined };
    expect(exactOf(absent, empty)).toBe(true);
  });

  it("is false for a match by text, because the form name differs", () => {
    expect(compare([[q("A", "Same")]], [[q("B", "Same")]]).questions).toMatchObject([{ found: true, sameType: true, exact: false }]);
  });

  it("is false when two form names differ only in a source id", () => {
    const withGroup = (id: number): QuestionSet => {
      const set = setWithPages([q(`Commission_${id}`, "Commission")]);
      return { ...set, riskGroups: [{ ...set.riskGroups[0], id }] };
    };
    expect(compareSets(withGroup(8501), withGroup(8502)).questions).toMatchObject([{ found: true, matchedBy: "text", exact: false }]);
  });

  it("does not compare the fields that Core sets", () => {
    const charge = { rateOrFixedAmount: "Rate", defaultValue: 1, cancellationAction: null, riskGroup: "Main", name: "C", formName: "C" };
    const from = { ...q("A", "A"), questionId: "Q1", hasHiddenTrigger: true, charges: [{ ...charge, id: "guid-1" }] };
    const to = { ...q("A", "A"), questionId: "Q2", charges: [{ ...charge, id: "guid-2" }] };
    expect(compare([[from]], [[to]]).questions[0].exact).toBe(true);
  });

  it("does not compare the value of a source id, and names the kind of the id", () => {
    const result = compare(
      [[q("A", "A", { fileLookup: "8103", controlType: "FileLookup" }), q("B", "B", { infoText: "See DOCUMENTTEMPLATE_ID_31" }), q("C", "C", { fileLookup: "8103" }), q("D", "D")]],
      [[q("A", "A", { fileLookup: "9103", controlType: "FileLookup" }), q("B", "B", { infoText: "See DOCUMENTTEMPLATE_ID_7" }), q("C", "C"), q("D", "D")]],
    );
    expect(result.questions).toMatchObject([
      { exact: true, idsNotCompared: ["lookup"] },
      { exact: true, idsNotCompared: ["template"] },
      { exact: false, idsNotCompared: ["lookup"] },
      { exact: true, idsNotCompared: [] },
    ]);
  });
});

describe("compareBundles: columns", () => {
  it.each(["MultiPage", "TableControl"])("counts each column of a %s as a question", (type) => {
    const table = multi("Claims", "Claims", [col("Date", "Date"), col("Cost", "Cost")], type);
    const result = compare([[table]], [[multi("Claims", "Claims", [col("Date", "Date"), col("Amount", "Amount")], type)]]);
    expect(rows(result)).toEqual([
      ["Claims@Page1", "Claims@Page1 by form-name"],
      ["Claims.Date@Page1", "Claims.Date@Page1 by form-name"],
      ["Claims.Cost@Page1", "missing"],
    ]);
    expect(result.extra.built).toMatchObject([{ kind: "column", parent: "Claims", formName: "Amount" }]);
    expect(result.questions.map((row) => row.exact)).toEqual([false, true, false]);
    expectComplete(result);
  });

  it("matches columns inside the matched question before another question of the page", () => {
    const result = compare(
      [[multi("A", "Table A", [col("Notes", "Notes")]), multi("B", "Table B", [col("Notes", "Notes")])]],
      [[multi("B", "Table B", [col("Remarks", "Notes")]), multi("A2", "Table A", [col("Notes", "Notes")])]],
    );
    expect(rows(result)).toEqual([
      ["A@Page1", "A2@Page1 by text"],
      ["A.Notes@Page1", "A2.Notes@Page1 by form-name"],
      ["B@Page1", "B@Page1 by form-name"],
      ["B.Notes@Page1", "B.Remarks@Page1 by text"],
    ]);
    // The full name of a column holds the name of its question, so a column of a renamed question is not exact.
    expect(result.questions[1]).toMatchObject({ sameType: true, exact: false });
  });

  it("matches a column by text on the same page when its question has no match", () => {
    const result = compare([[multi("A", "Premises", [col("Postcode", "Postcode")])]], [[multi("B", "Property", [col("Postcode", "Postcode")])]]);
    expect(rows(result)).toEqual([
      ["A@Page1", "missing"],
      ["A.Postcode@Page1", "B.Postcode@Page1 by text"],
    ]);
    expectComplete(result);
  });

  it("never matches a column with a column of another question when one of the two questions has a match", () => {
    const result = compare(
      [[multi("Claims", "Claims", [col("Date", "Date"), col("Cost", "Cost")]), multi("Convictions", "Convictions", [col("Code", "Code")])]],
      [[multi("Claims", "Claims", [col("Cost", "Cost")]), multi("Convictions", "Convictions", [col("Code", "Code"), col("ConvDate", "Date")])]],
    );
    expect(rows(result)).toContainEqual(["Claims.Date@Page1", "missing"]);
    expect(names(result.extra.built)).toEqual(["ConvDate"]);
    expectComplete(result);

    const oneMatched = compare([[multi("A", "Table A", [col("X", "Date")])]], [[multi("A", "Table A", []), multi("B", "Table B", [col("Y", "Date")])]]);
    expect(rows(oneMatched)).toContainEqual(["A.X@Page1", "missing"]);
    const otherMatched = compare([[multi("A", "Table A", []), multi("B", "Table B", [col("X", "Date")])]], [[multi("A", "Table A", [col("Y", "Date")])]]);
    expect(rows(otherMatched)).toContainEqual(["B.X@Page1", "missing"]);
  });

  it.each([
    ["in the matched question", "A"],
    ["when the questions have no match", "B"],
  ])("matches a repeated column text with the same control type first, %s", (_case, builtName) => {
    const result = compare(
      [[multi("A", "Table A", [col("P", "Details"), col("Q", "Details", { controlType: "DropDown" })])]],
      [[multi(builtName, `Table ${builtName}`, [col("R", "Details", { controlType: "DropDown" }), col("S", "Details")])]],
    );
    expect(rows(result).slice(1)).toEqual([
      ["A.P@Page1", `${builtName}.S@Page1 by text`],
      ["A.Q@Page1", `${builtName}.R@Page1 by text`],
    ]);
    expectComplete(result);
  });

  it("never matches a column by text across pages, also in a question that moved", () => {
    const result = compare([[multi("A", "A", [col("X", "Same"), col("Y", "Y")])], []], [[], [multi("A", "A", [col("Z", "Same"), col("Y", "Y")])]]);
    expect(rows(result)).toEqual([
      ["A@Page1", "A@Page2 by form-name"],
      ["A.X@Page1", "missing"],
      ["A.Y@Page1", "A.Y@Page2 by form-name"],
    ]);
    expectComplete(result);
  });

  it("never matches a column with a question", () => {
    const result = compare([[multi("A", "A", [col("Postcode", "Postcode")])]], [[q("Postcode", "Postcode"), q("A_Postcode", "A")]]);
    expect(rows(result)).toEqual([
      ["A@Page1", "A_Postcode@Page1 by text"],
      ["A.Postcode@Page1", "missing"],
    ]);
    expectComplete(result);
  });
});

describe("compareBundles: counts and totals", () => {
  it("counts the pages, the risk groups, and the triggers of each side", () => {
    const base = setWithPages([q("A", "A"), multi("M", "M", [col("X", "X")])], [q("B", "B")]);
    const when = rule("A", "EQUAL", "String", "Yes");
    const pageTrigger: PageTrigger = { rules: [when], action: "Show", pageName: "Page2" };
    const reference: QuestionSet = {
      ...base,
      pageTriggers: [pageTrigger],
      riskGroups: [base.riskGroups[0], { ...base.riskGroups[0], name: "Second" }, { ...base.riskGroups[0], name: "Third" }],
      questionPages: base.questionPages.map((page, index) => ({ ...page, questionTriggers: index === 0 ? [show("B", when), hide("M", when)] : [show("A", when)] })),
    };
    const built: QuestionSet = { ...setWithPages([q("A", "A")]), pageTriggers: [], riskGroups: [base.riskGroups[0]] };
    built.questionPages[0].questionTriggers = [];
    expect(compareSets(reference, built).counts).toEqual({
      reference: { pages: 2, questions: 3, columns: 1, riskGroups: 3, questionTriggers: 3, pageTriggers: 1 },
      built: { pages: 1, questions: 1, columns: 0, riskGroups: 1, questionTriggers: 0, pageTriggers: 0 },
    });
  });

  it("gives the totals, also for a part of the questions", () => {
    const result = compare([[q("A", "A"), q("B", "B"), q("C", "C")], [q("D", "D")]], [[q("A", "A"), q("B", "B", { controlType: "Money" }), q("C2", "C")], []]);
    expect(result.totals).toEqual({ questions: 4, found: 3, byFormName: 2, byText: 1, sameType: 2, exact: 1 });
    expect(totalsOf(result.questions.filter(({ reference }) => reference.pageId === "Page2"))).toEqual({ questions: 1, found: 0, byFormName: 0, byText: 0, sameType: 0, exact: 0 });
  });

  it("gives zero for two empty sets", () => {
    const result = compare([], []);
    expect(result.questions).toEqual([]);
    expect(result.totals).toEqual({ questions: 0, found: 0, byFormName: 0, byText: 0, sameType: 0, exact: 0 });
  });
});

describe("compareBundles: the records that it reads", () => {
  it("reads the question set of a built bundle and no other record", async () => {
    const built = await builtBundle();
    const onlySet = { records: built.records.filter(({ unit }) => unit.kind === "question-set" || unit.kind === "page") };
    expect(onlySet.records.length).toBeLessThan(built.records.length);
    const result = compareBundles(onlySet, built);
    expect(result).toEqual(compareBundles(onlySet, onlySet));
    expect(result).toMatchObject({ ok: true, counts: { built: { pages: 1, questions: 1, riskGroups: 1 } } });
  });

  it("refuses a side with no question set", () => {
    expect(compareBundles({ records: [] }, side(setWithPages([])))).toEqual({ ok: false, problems: [{ side: "reference", reason: "no-question-set" }] });
    expect(compareBundles({ records: [] }, { records: [] })).toMatchObject({ ok: false, problems: [{ side: "reference" }, { side: "built" }] });
  });

  it("refuses a record whose id slot does not fit its body", () => {
    const reference = side(setWithPages([q("A", "A")]));
    const built = { records: side(setWithPages([q("A", "A")])).records.map((record) => (record.unit.kind === "page" ? { ...record, sourceIds: [{ path: "questions.0.text", idKind: "lookup" as const, sourceId: 5, match: "5", at: 0 }] } : record)) };
    expect(compareBundles(reference, built)).toEqual({ ok: false, problems: [{ side: "built", reason: "slot-mismatch" }] });
  });

  it("keeps a question that it cannot read and a question with missing lists", () => {
    const page = (questions: unknown[]) => ({ records: [{ unit: { kind: "question-set" as const, sourceId: 1 }, sourceIds: [], body: {} }, { unit: { kind: "page" as const, sourceId: "Page1" }, sourceIds: [], body: { questionPageId: "Page1", questions } }] });
    const result = compareBundles(page([null, { formName: "A" }]), page([{ formName: "A", columns: [], terms: [] }]));
    if (!result.ok) throw new Error("expected a compare");
    expect(result.questions).toMatchObject([{ found: false }, { found: true, exact: true }]);
    expectComplete(result);
  });
});
