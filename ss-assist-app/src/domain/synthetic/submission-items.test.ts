import { describe, expect, it } from "vitest";
import { col, page, q, setOf, yesNo } from "../../../test/property-owners-set";
import { makeScenario } from "../../../test/synthetic";
import { schemeRule } from "../../../test/outcome-scheme";
import { generateAnswers } from "./answers";
import type { GeneratorData } from "./make-sets";
import { submissionPlan } from "./submission-items";

// The answers of a made-up set as the units of a presentation (slice 13 Task 38). All names and values are made up.

const SET = setOf([
  page("Page1", [
    q("Start_Date", "InceptionDate", { text: "<p>Cover start date</p>", defaultValue: "Today" }),
    q("Proposer", "Standard.ContactName", { required: true, text: "Proposer" }),
    q("Turnover", "Money", { required: true, text: "Annual turnover" }),
    q("Listed", "Radio", { required: true, text: "Listed?", options: yesNo() }),
    q("Agree", "CheckBox", { required: true, text: "Agreed" }),
    q("ApiPassword", "Text", { required: true, text: "Portal password" }),
    q("Source", "Hidden", { defaultValue: "MARKER-HIDDEN" }),
  ]),
  page("Page2", [q("Claims", "TableControl", { text: "Previous claims", columns: [col("Amount", "Number", { required: true, text: "Amount" }), col("Settled", "Radio", { required: true, text: "Settled", options: yesNo() })] })]),
]);
const dataOf = (set = SET, rules: GeneratorData["rules"]["rules"] = []): GeneratorData => ({ set, lookups: new Map(), notRead: [], rules: { rules, problems: [], insurerNames: new Map(), questionTexts: new Map(), choiceQuestions: new Set(["Listed"]), checkSources: {} } as unknown as GeneratorData["rules"] });
const plan = (fixed: Record<string, string> = {}, set = SET, rules: GeneratorData["rules"]["rules"] = [], maxItems?: number) => {
  const answers = generateAnswers(set, makeScenario({ fixed }));
  return { answers, plan: submissionPlan(dataOf(set, rules), { answers }, { quoteType: "FirstPremium", fixed }, maxItems) };
};

describe("submissionPlan", () => {
  it("gives each answer to one item, in the order of the set, with the words of its question", () => {
    const { plan: made, answers } = plan();
    const items = made.sections.flatMap((section) => section.items);
    expect(items.map(({ label, kind }) => [label, kind]).slice(0, 5)).toEqual([["Cover start date", "date"], ["Proposer", "text"], ["Annual turnover", "number"], ["Listed?", "yes-no"], ["Agreed", "yes-no"]]);
    expect(items.map(({ id }) => id)).toEqual(items.map((_, index) => `a${index + 1}`));
    expect(items[1]!.values.length).toBeGreaterThan(1);
    expect(items[4]!.values).toEqual(["Yes"]);
    const given = answers.answers.filter(({ questionName, value }) => value !== "" && !["ApiPassword", "Source"].includes(questionName));
    expect(items.flatMap(({ values }) => values)).toHaveLength(given.length);
  });

  it("keeps where each answer belongs, so that an ingestion can be compared with it", () => {
    const { plan: made, answers } = plan();
    const targets = made.sections.flatMap((section) => section.items).map(({ target }) => target);
    const valueOf = (name: string) => answers.answers.find(({ questionName }) => questionName === name)!.value;
    expect(targets[0]).toEqual({ destination: { kind: "question", name: "Start_Date" }, value: valueOf("Start_Date") });
    expect(targets[1]).toMatchObject({ destination: { kind: "question", name: "Proposer" }, value: { Surname: valueOf("Proposer_Surname") } });
    expect(targets[4]!.value).toBe("checked");
    expect(targets.find(({ destination }) => destination.kind === "cell")).toEqual({ destination: { kind: "cell", table: "Claims", column: "Amount", row: 0 }, value: valueOf("Claims_Amount_Row#0") });
  });

  it("keeps the rows of a table in one section, with the number of each row", () => {
    const rows = plan().plan.sections.at(-1)!.items.map(({ row }) => row);
    expect(new Set(rows.map((row) => row!.table))).toEqual(new Set(["Previous claims"]));
    expect([...new Set(rows.map((row) => row!.number))].slice(0, 2)).toEqual([1, 2]);
  });

  it("holds back the password and its confirmation, also when the person typed it", () => {
    const set = setOf([page("Page1", [q("Contact", "Client.EmailAndPassword", { required: true, text: "Contact email" })])]);
    const typed: Record<string, string>[] = [{}, { Contact_Password: "Typed-By-A-Person-1" }];
    for (const fixed of typed) {
      const { answers, plan: made } = plan(fixed, set);
      const password = answers.answers.find(({ questionName }) => questionName === "Contact_Password")!.value;
      expect(password).toMatch("Contact_Password" in fixed ? /^Typed-By-A-Person-1$/ : /^.{8,}$/);
      expect(made.sections[0]!.items).toEqual([expect.objectContaining({ label: "Contact email", values: [expect.stringMatching(/@example\.com$/)] })]);
      expect(made.withheld).toEqual(["Contact_Password", "Contact_ConfirmPassword"]);
      expect(JSON.stringify([made.sections, made.typed])).not.toContain(password);
    }
  });

  it("holds back a password, the default of a hidden question, and a held value of a rule", () => {
    const rule = schemeRule(1, [{ type: "Get Answer", values: { QuestionName: "PortalPassword" }, test: "SECRETWORD" }], [{ type: "Refer" }]);
    const set = setOf([page("Page1", [...SET.questionPages[0]!.questions, q("Notes", "TextArea", { required: true, text: "Notes" })])]);
    const { plan: made } = plan({ ApiPassword: "tiger-lily", Notes: "SECRETWORD" }, set, [rule]);
    expect(made.withheld).toEqual(expect.arrayContaining(["ApiPassword", "Source", "Notes"]));
    expect(JSON.stringify([made.sections, made.typed])).not.toMatch(/tiger-lily|MARKER-HIDDEN|SECRETWORD/);
  });

  it("does not give the words of a question that have a held value of a rule", () => {
    const rule = schemeRule(1, [{ type: "Get Answer", values: { QuestionName: "PortalPassword" }, test: "SECRETWORD" }], [{ type: "Refer" }]);
    const set = setOf([page("Page1", [q("RoofType", "Text", { required: true, text: "Not SECRETWORD" })], [], { pageTitle: "Page of SECRETWORD" })]);
    const { sections } = plan({}, set, [rule]).plan;
    expect(sections[0]!.items[0]!.label).toBe("Roof Type");
    expect(JSON.stringify(sections)).not.toContain("SECRETWORD");
  });

  it("keeps an answer that the person typed out of the sections, because the sections go to the model", () => {
    const { plan: made } = plan({ Turnover: "123456" });
    expect(JSON.stringify(made.sections)).not.toContain("123456");
    expect(made.typed.map(({ label, values }) => [label, values])).toEqual([["Annual turnover", ["123456"]]]);
  });

  it("gives two questions with the same text two labels", () => {
    const set = setOf([page("Page1", [q("BuildingValue", "Number", { required: true, text: "Value" }), q("StockValue", "Number", { required: true, text: "Value" })])]);
    expect(plan({}, set).plan.sections[0]!.items.map(({ label }) => label)).toEqual(["Value (Building Value)", "Value (Stock Value)"]);
  });

  // Nic, 2026-12-24: the limit of 20 answers came from the time limit of a call that does not stream.
  it("keeps a long page in one section, slices it at a given size, and leaves no answer out", () => {
    const names = Array.from({ length: 23 }, (_, index) => `Question${index + 1}`);
    const set = setOf([page("Page1", names.map((name) => q(name, "Number", { required: true }))), page("Page2", [q("Last", "Number", { required: true })])]);
    expect(plan({}, set).plan.sections.map(({ items }) => items.length)).toEqual([23, 1]);
    const { sections } = plan({}, set, [], 20).plan;
    expect(sections.map(({ items }) => items.length)).toEqual([20, 3, 1]);
    expect(new Set(sections.map(({ title }) => title)).size).toBe(3);
  });
});
