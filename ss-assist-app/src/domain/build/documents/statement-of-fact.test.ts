import { describe, expect, it } from "vitest";
import { perfectBuild } from "../../../../eval/e4/perfect-build";
import { col, q, show, rule } from "../../../../test/property-owners-set";
import { validSet } from "../../../../test/question-set-builder";
import { HIDDEN_TRIGGER_VALUE } from "../../question-set/row-facts";
import type { Question, QuestionPage, QuestionSet } from "../../question-set/types";
import { checkFile } from "./check";
import type { Row } from "./layout";
import { statementOfFact } from "./statement-of-fact";
import { caseToken } from "./tokens";
import { WORDING_NEEDED, writeDocument } from "./write";

// The Statement of Fact of a question set. All values are synthetic. The last tests use a correct build of the test specification.

const base = validSet().questionPages[0]!;
const page = (pageTitle: string, questions: Question[], fields: Partial<QuestionPage> = {}): QuestionPage => ({
  ...base, pageTitle, questionPageId: pageTitle.replace(/ /g, ""), questions, questionTriggers: [], validators: [], showOnFirstPremiumQuote: true, showOnMtaQuote: true, showOnRenewalQuote: true, isPostQuote: false, isCalculationPage: false, isUnwritingPage: false, ...fields,
});
const setOf = (...questionPages: QuestionPage[]): QuestionSet => ({ ...validSet(), questionPages, pageTriggers: [] });
const rowsOf = (set: QuestionSet) => statementOfFact(set).layout.sections.flatMap(({ blocks }) => blocks.flatMap((block): Row[] => (block.kind === "rows" || block.kind === "each" ? block.rows : [])));
const names = (set: QuestionSet) => rowsOf(set).flatMap(({ value }) => (value.kind === "answer" ? [value.name] : []));
const reasons = (set: QuestionSet) => Object.fromEntries(statementOfFact(set).leftOut.map(({ name, reason }) => [name, reason]));
const off = { showOnFirstPremiumQuote: false, showOnMtaQuote: false, showOnRenewalQuote: false };

describe("statementOfFact", () => {
  it("has a section for each page, with the text of each question as its label", () => {
    const set = setOf(page("Kennel details", [q("Roof", "DropDown", { text: "Type of <b>roof</b> &amp; walls" })]), page("Animals", [q("Dogs", "Number", { text: "Number of dogs" })]));
    const { sections } = statementOfFact(set).layout;
    expect(sections.map(({ heading }) => heading)).toEqual(["Policy and broker", "Kennel details", "Animals", "Referral notes", "Important"]);
    expect(rowsOf(set).filter(({ value }) => value.kind === "answer").map(({ label }) => label)).toEqual(["Type of roof & walls", "Number of dogs"]);
  });

  it("uses the system id as the label of a question with no text", () => {
    expect(rowsOf(setOf(page("Kennel", [q("Roof", "DropDown", { text: "" })]))).at(-1)!.label).toBe("Roof");
  });

  it("has a block for each row of a multi-page, and prints a table with its own token", () => {
    const set = setOf(page("Kennels", [q("Kennels", "MultiPage", { text: "Kennel", columns: [col("Site", "Address", { text: "Address" })] }), q("Claims", "TableControl", { text: "Claims in 5 years", columns: [col("Amount", "Money")] })]));
    expect(statementOfFact(set).layout.sections[1]!.blocks).toEqual([
      { kind: "each", table: "Kennels", heading: "Kennel", rows: [{ label: "Address", value: { kind: "answer", table: "Kennels", name: "Site", controlType: "Address" } }] },
      { kind: "table", name: "Claims", heading: "Claims in 5 years" },
    ]);
  });

  it("has the facts of the case with their labels", () => {
    const facts = statementOfFact(setOf()).layout.sections[0]!.blocks.flatMap((block) => (block.kind === "rows" ? block.rows : [])).map(({ label, value }) => [label, value.kind === "case" && caseToken(value.item)]);
    expect(facts).toEqual([["Scheme", "[SchemeName]"], ["Reference", "[PolicyReference]"], ["Broker", "##[Agent.Name]##"], ["Broker account reference", "##[Agent.AccountRef]##"], ["Cover starts", '##[Policy.InceptionDate].ToString("dd MMMM yyyy")##'], ["Cover ends", "[ExpiryDate]"], ["Date of this document", "[CurrentDate]"]]);
  });

  it("prints the broker one time, and keeps the account of the broker as a switch", () => {
    const own = statementOfFact(setOf(page("Client", [q("Firm", "Text", { text: "Broker name" }), q("Ref", "Text", { text: "Broker reference" })]))).layout;
    const rows = own.sections[0]!.blocks.flatMap((block) => (block.kind === "rows" ? block.rows : []));
    expect(rows.filter(({ isOff }) => isOff).map(({ label }) => label)).toEqual(["Broker account name", "Broker account reference"]);
    const file = writeDocument(own);
    expect(file.split("Broker name")).toHaveLength(2);
    expect(file.split("Broker reference")).toHaveLength(2);
    expect(file).not.toContain("Agent.");
  });

  it("puts the name of one item above each block, when code knows it", () => {
    const heading = (text: string) => statementOfFact(setOf(page("P", [q("T", "MultiPage", { text, columns: [col("A", "Text")] })]))).layout.sections[1]!.blocks[0];
    for (const [many, one] of [["Properties", "Property"], ["Insured vehicles", "Insured vehicle"], ["Addresses", "Address"], ["Premises", "Premises"], ["Contents", "Contents"], ["Property schedule", "Property schedule"], ["Gas", "Gas"], ["Series", "Series"]]) expect(heading(many!)).toMatchObject({ heading: one });
  });

  it("leaves out a table with no columns, with a reason", () => {
    expect(reasons(setOf(page("P", [q("T", "TableControl"), q("M", "MultiPage"), q("Z", "TableControl", off)])))).toEqual({ T: "no-columns", M: "no-columns", Z: "never-shows" });
  });

  it("names the columns of a table that never show, and leaves out a table with no other column", () => {
    const set = setOf(page("P", [q("T", "TableControl", { columns: [col("A", "Text", off), col("B", "Text")] }), q("U", "TableControl", { columns: [col("C", "Text", off)] })]));
    expect(reasons(set)).toEqual({ T_A: "never-shows", U_C: "never-shows" });
    expect(statementOfFact(set).layout.sections[1]!.blocks).toMatchObject([{ kind: "table", name: "T" }]);
  });

  it.each(['X"><b>hi</b>', "A[InsurerFullName]", "A]", "A B", "Policy_Claims", "Excess_1_Fire"])("leaves out a table with the id %s, because SchemeServe reads it as another thing", (name) => {
    const set = setOf(page("P", [q(name, "TableControl", { columns: [col("A", "Text")] })]));
    expect(statementOfFact(set).leftOut).toEqual([{ name: `${name}_A`, table: name, page: "P", reason: "name" }]);
    expect(writeDocument(statementOfFact(set).layout)).not.toContain(name);
  });

  it("leaves out a question when one of its rules never holds", () => {
    const both = { ...show("Dogs", rule("Dogs", "EQUAL", "String", "Yes")), rules: [rule("Dogs", "EQUAL", "String", "Yes"), rule("Dogs", "EQUAL", "String", HIDDEN_TRIGGER_VALUE)] };
    expect(reasons(setOf(page("P", [q("Dogs", "Text")], { questionTriggers: [both] })))).toEqual({ Dogs: "never-shows" });
  });

  it("has no block for a multi-page whose columns are all out", () => {
    expect(statementOfFact(setOf(page("P", [q("M", "MultiPage", { columns: [col("A", "Title")] })]))).layout.sections.map(({ heading }) => heading)).toEqual(["Policy and broker", "Referral notes", "Important"]);
  });

  it("keeps the order of the questions around a table", () => {
    const set = setOf(page("Mixed", [q("First", "Text"), q("Claims", "TableControl", { columns: [col("Amount", "Money")] }), q("Last", "Text")]));
    expect(statementOfFact(set).layout.sections[1]!.blocks.map(({ kind }) => kind)).toEqual(["rows", "table", "rows"]);
  });

  it("leaves out what the client must not see, with a reason", () => {
    const set = setOf(
      page("Kennel", [
        q("Shown", "Text"), q("Secret", "Text", { excludeOnDocuments: true } as Partial<Question>), q("Off", "Text", off), q("Never", "Text"), q("Title1", "Title"), q("Car", "DvlaLookup"), q("Policy_Term", "DropDown"),
        q("Kennels", "MultiPage", { columns: [col("Site", "Text"), col("Helper", "Text", { excludeOnDocuments: true }), col("Gone", "Text")] }),
        q("Claims", "TableControl", { columns: [col("Amount", "Money"), col("Note", "Text", { excludeOnDocuments: true })] }),
      ], { questionTriggers: [show("Never", rule("Never", "EQUAL", "String", HIDDEN_TRIGGER_VALUE)), show("Kennels_Gone", rule("Kennels_Gone", "EQUAL", "String", HIDDEN_TRIGGER_VALUE))] }),
      page("Calculations", [q("Total", "Total")], { isCalculationPage: true }),
      page("Off page", [q("Lost", "Text")], off),
    );
    expect(names(set)).toEqual(["Shown", "Site"]);
    expect(reasons(set)).toEqual({ Off: "never-shows", Never: "never-shows", Title1: "no-answer", Car: "type", Policy_Term: "name", Kennels_Helper: "excluded", Kennels_Gone: "never-shows", Claims_Note: "excluded", Total: "schemeserve-page", Lost: "never-shows", Secret: "excluded" });
  });

  it("leaves out a page that a trigger never shows", () => {
    const set = { ...setOf(page("Hidden sums", [q("Sum", "Text")])), pageTriggers: [{ rules: [rule("Sum", "EQUAL", "String", "NEVER SHOW")], action: "Show" as const, pageName: "Hiddensums" }] };
    expect(reasons(set)).toEqual({ Sum: "never-shows" });
    expect(statementOfFact(set).layout.sections.map(({ heading }) => heading)).toEqual(["Policy and broker", "Referral notes", "Important"]);
  });

  it("keeps the referral notes out until a person switches them on", () => {
    const { layout } = statementOfFact(setOf(page("Kennel", [q("Roof", "DropDown")])));
    const notes = layout.sections.find(({ heading }) => heading === "Referral notes")!;
    expect(notes.isOff).toBe(true);
    expect(writeDocument(layout)).not.toContain("Referral notes");
    const on = writeDocument({ ...layout, sections: layout.sections.map((section) => (section === notes ? { ...section, isOff: false } : section)) });
    expect(on).toContain("[RecordReferralsHtml]");
    expect(checkFile(on, setOf(page("Kennel", [q("Roof", "DropDown")])))).toEqual([]);
  });

  it("marks the statement of reliance until a person gives its wording", () => {
    const set = setOf(page("Kennel", [q("Roof", "DropDown")]));
    expect(writeDocument(statementOfFact(set).layout)).toContain(WORDING_NEEDED);
    const given = writeDocument(statementOfFact(set, { reliance: "The insurer relies on these [facts]." }).layout);
    expect(given).not.toContain(WORDING_NEEDED);
    expect(given).toContain("The insurer relies on these &#91;facts&#93;.");
  });
});

describe("the Statement of Fact of the test specification", () => {
  const set = perfectBuild();
  const { layout, leftOut } = statementOfFact(set);

  it("passes the check of the file", () => {
    expect(checkFile(writeDocument(layout), set)).toEqual([]);
  });

  it("shows or leaves out each question and each column one time", () => {
    const all = set.questionPages.flatMap(({ questions }) => questions.flatMap((question) => (question.columns.length === 0 ? [question.formName] : question.columns.map(({ formName }) => `${question.formName}_${formName}`))));
    const shown = layout.sections.flatMap(({ blocks }) => blocks.flatMap((block): (string | null)[] => {
      if (block.kind === "table") return set.questionPages.flatMap(({ questions }) => questions).find(({ formName }) => formName === block.name)!.columns.filter((column) => !column.excludeOnDocuments).map(({ formName }) => `${block.name}_${formName}`);
      if (block.kind === "text" || block.kind === "case") return [];
      return block.rows.flatMap(({ value }) => (value.kind === "answer" ? [value.table === null ? value.name : `${value.table}_${value.name}`] : []));
    }));
    expect(all.length).toBeGreaterThan(60);
    expect([...shown, ...leftOut.map(({ name }) => name)].sort()).toEqual([...all].sort());
  });

  it("leaves out only the page that SchemeServe makes", () => {
    expect(leftOut.length).toBeGreaterThan(0);
    expect(leftOut.filter(({ reason }) => reason !== "schemeserve-page")).toEqual([]);
  });
});
