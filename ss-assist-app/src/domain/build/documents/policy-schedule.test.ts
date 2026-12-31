import { describe, expect, it } from "vitest";
import { perfectBuild } from "../../../../test/property-owners-build";
import { col, q } from "../../../../test/property-owners-set";
import { validSet } from "../../../../test/question-set-builder";
import type { Question, QuestionSet } from "../../question-set/types";
import { checkFile } from "./check";
import type { DocumentLayout, Row } from "./layout";
import { policySchedule as makeSchedule, PREMIUM_BASIS, type ScheduleNeeds } from "./policy-schedule";
import { caseToken } from "./tokens";
import { WORDING_NEEDED, writeDocument } from "./write";

// The Policy Schedule of a correct build of the test specification. All values are synthetic.

// The build of the product gives a new property table a key column. This helper set has none.
const set = perfectBuild();
for (const column of set.questionPages.flatMap(({ questions }) => questions).find(({ formName }) => formName === "Prop")!.columns) column.key = column.formName === "FP1";
const policySchedule = (own: QuestionSet, needs: ScheduleNeeds) => makeSchedule(own, needs).layout;
const NEEDS: ScheduleNeeds = {
  covers: ["Buildings", "contents", "liability", "loss of rent", "accidental damage", "legal expenses", "terrorism"],
  excesses: [{ cover: "Flood", excess: "GBP 500" }, { cover: "Employers liability", excess: "Nil" }],
  hasSpecialExcesses: true,
  notices: ["Duty of fair presentation", "claims notification"],
};
const layout = policySchedule(set, NEEDS);
const section = (heading: string, of: DocumentLayout = layout) => of.sections.find((one) => one.heading === heading)!;
const rows = (heading: string, of: DocumentLayout = layout): Row[] => section(heading, of).blocks.flatMap((block) => (block.kind === "rows" || block.kind === "each" ? block.rows : []));
const labels = (heading: string, of?: DocumentLayout) => rows(heading, of).map(({ label }) => label);

describe("policySchedule", () => {
  it("has the ten sections in the order of the specification", () => {
    expect(layout.sections.map(({ heading }) => heading)).toEqual(["Policy", "Insured", "Broker", "Property schedule", "Cover summary", "Limits", "Excesses", "Premium", "Endorsements", "Important notices"]);
    expect(checkFile(writeDocument(layout), set)).toEqual([]);
  });

  it("has the facts of the policy and the premium with their labels", () => {
    const facts = (heading: string) => rows(heading).map(({ label, value, onAdjustment }) => [label, value.kind === "case" && caseToken(value.item), onAdjustment === true]);
    expect(facts("Policy")).toEqual([["Scheme", "[SchemeName]", false], ["Policy number", "[PolicyReference]", false], ["Insurer", "[InsurerFullName]", false], ["Cover starts", '##[Policy.InceptionDate].ToString("dd MMMM yyyy")##', false], ["Cover ends", "[ExpiryDate]", false], ["Date of this change", "[InceptionDate]", true]]);
    expect(facts("Premium")).toEqual([["Net premium", '##[TotalPremiumNet_Result].ToString("C2")##', false], ["Policy fee", '##[PolicyFee_Result].ToString("C2")##', false], ["Commission", "£[TotalCommission_1]", false], ["Insurance Premium Tax", '##[IPT_Result].ToString("C2")##', false], ["Total premium", '##[TotalPremium_Result].ToString("C2")##', false]]);
  });

  it("uses the answers for the broker, and the account when the build does not ask", () => {
    const shown = (of: DocumentLayout) => rows("Broker", of).filter(({ isOff }) => !isOff).map(({ label, value }) => [label, value.kind === "answer" ? value.name : value.kind === "case" && value.item]);
    expect(shown(layout)).toEqual([["Broker name", "FQ8"], ["Broker reference", "FQ9"]]);
    const without = perfectBuild();
    for (const page of without.questionPages) page.questions = page.questions.filter(({ formName }) => formName !== "FQ9");
    expect(shown(policySchedule(without, NEEDS))).toEqual([["Broker name", "FQ8"], ["Broker account reference", "broker-reference"]]);
    expect(writeDocument(layout)).not.toContain("Agent.");
  });

  it("has the name, the address, and the contact details of the insured, and no other question", () => {
    expect(labels("Insured")).toEqual(["Proposer name", "Correspondence address", "Contact name", "Contact email", "Contact telephone"]);
  });

  it("has a block for each property with its address and its covers", () => {
    expect(section("Property schedule").blocks).toMatchObject([{ kind: "each", table: "Prop" }]);
    expect(labels("Property schedule")).toEqual(["Property address", "Buildings sum insured", "Contents sum insured", "Loss of rent sum insured", "Buildings cover required?", "Contents cover required?", "Loss of rent required?", "Accidental damage cover required?"]);
  });

  it("has the covers of the policy, and not a declaration that names a cover", () => {
    expect(labels("Cover summary")).toEqual(["Property owners liability required?", "Employers liability required?", "Terrorism cover required?", "Legal expenses cover required?"]);
  });

  it("finds the covers of a specification that lists none", () => {
    const own = policySchedule(set, { covers: [], excesses: [], hasSpecialExcesses: false, notices: [] });
    expect(labels("Cover summary", own)).toEqual(labels("Cover summary"));
    expect(labels("Property schedule", own)).toContain("Buildings cover required?");
  });

  it("copies the standard excesses, and marks what a person must write", () => {
    expect(rows("Excesses")).toEqual([{ label: "Flood", value: { kind: "text", text: "GBP 500" } }, { label: "Employers liability", value: { kind: "text", text: "Nil" } }]);
    const file = writeDocument(layout);
    for (const subject of ["Special excesses", "Policy and section limits", "Duty of fair presentation", "claims notification"]) expect(file).toContain(`${WORDING_NEEDED}: ${subject}`);
    expect(file.split(WORDING_NEEDED)).toHaveLength(5);
  });

  it("marks the standard excesses when the specification gives none", () => {
    expect(writeDocument(policySchedule(set, { ...NEEDS, excesses: [] }))).toContain(`${WORDING_NEEDED}: Standard excesses`);
  });

  it("keeps the commission off, and says on an adjustment what the premium is", () => {
    expect(rows("Premium").map(({ label, isOff }) => [label, isOff === true])).toEqual([["Net premium", false], ["Policy fee", false], ["Commission", true], ["Insurance Premium Tax", false], ["Total premium", false]]);
    expect(PREMIUM_BASIS).toBe("change");
    expect(section("Premium").blocks.at(-1)).toEqual({ kind: "text", text: "These figures are the change in premium for this adjustment.", needsWording: false, onAdjustment: true });
  });

  it("prints each premium figure of this record, and none of the whole policy", () => {
    const on = writeDocument({ ...layout, sections: layout.sections.map((one) => ({ ...one, blocks: one.blocks.map((block) => (block.kind === "rows" ? { ...block, rows: block.rows.map((row) => ({ ...row, isOff: false })) } : block)) })) });
    for (const name of ["TotalPremiumNet", "PolicyFee", "IPT", "TotalPremium"]) {
      expect(on).toContain(`##[${name}_Result].ToString("C2")##`);
      expect(on).not.toContain(`[${name}]`);
    }
    expect(on).toContain("£[TotalCommission_1]");
    expect(on).not.toContain("[Commission]");
    expect(checkFile(on, set)).toEqual([]);
  });

  it("prints the endorsements of the policy, then those of each property", () => {
    expect(section("Endorsements").blocks).toMatchObject([{ kind: "case", item: "policy-endorsements" }, { kind: "each", table: "Prop", withEndorsements: true, rows: [{ label: "Property address" }] }]);
    const file = writeDocument(layout);
    expect(file.split("[Underwriting.Memorandum.Policy]")).toHaveLength(2);
    expect(file.split("[Underwriting.Memorandum.Prop]")).toHaveLength(2);
  });

  it("prints no block of endorsements for a table with no key column", () => {
    const noKey = perfectBuild();
    const own = policySchedule(noKey, NEEDS);
    expect(section("Endorsements", own).blocks).toEqual([{ kind: "case", item: "policy-endorsements" }]);
    expect(checkFile(writeDocument(own), noKey)).toEqual([]);
  });
});

describe("the choice of the questions", () => {
  const setOf = (...questions: Question[]): QuestionSet => ({ ...validSet(), pageTriggers: [], questionPages: [{ ...validSet().questionPages[0]!, pageTitle: "P", questionPageId: "P", questionTriggers: [], isCalculationPage: false, isUnwritingPage: false, questions }] });
  const make = (covers: string[], ...questions: Question[]) => makeSchedule(setOf(...questions), { covers, excesses: [], hasSpecialExcesses: false, notices: [] });
  const covers = (list: string[], text: string, type: string) => labels("Cover summary", make(list, q("A", type, { text }), q("Z", "Money", { text: "Sum insured" })).layout).includes(text);

  it.each([
    ["Do you want terrorism?", "YesNo"],
    ["Terrorism cover", "CheckBox"],
    ["Terrorism cover required?", "YesNo"],
    ["Terrorism insured?", "YesNo"],
    ["Terrorism limit", "Money"],
    ["Limit of indemnity", "Money"],
  ])("takes %s as a cover", (text, type) => {
    expect(covers(["terrorism"], text, type)).toBe(true);
  });

  it.each([
    ["Credit limit of the client", "Money"],
    ["Is terrorism cover currently refused by another insurer?", "YesNo"],
    ["Has terrorism cover been declined before?", "YesNo"],
    ["Terrorism cover sum insured of the previous policy", "Money"],
    ["Terrorism training in the last year", "YesNo"],
    ["Terrorism premium paid last year", "Money"],
  ])("does not take %s as a cover", (text, type) => {
    expect(covers(["terrorism"], text, type)).toBe(false);
  });

  it("names each section that the build cannot fill", () => {
    const { layout: own, empty } = make([], q("A", "Text", { text: "Proposer name" }), q("B", "Address", { text: "Address" }));
    expect(own.sections.map(({ heading }) => heading)).not.toContain("Insured");
    expect(empty).toEqual(["Insured", "Property schedule", "Cover summary", "Important notices"]);
    expect(makeSchedule(set, NEEDS).empty).toEqual([]);
  });

  it("prints the columns of a property table with no address", () => {
    const { layout: own } = make(["buildings"], q("K", "MultiPage", { text: "Kennels", columns: [col("V", "Money", { text: "Buildings sum insured" })] }));
    expect(labels("Property schedule", own)).toEqual(["Buildings sum insured"]);
  });
});
