import { describe, expect, it } from "vitest";
import type { SectionReply } from "../../src/domain/build/spec-build";
import { specSections } from "../../src/domain/build/spec-sections";
import { buildMarkdown, buildVersion } from "../../src/domain/scheme-doc/build-layout";
import { specification } from "../../src/domain/scheme-doc/document";
import type { Question, QuestionSet, TableColumn } from "../../src/domain/question-set/types";
import { FakeAi, choicesReply, withUsage } from "../../test/fake-ai";
import { correction } from "../../test/spec-kennel";
import worker from "../worker";
import { NOT_IN_FACTS, readable, reportOf, runRoundTrip, type RoundTripIo, type RoundTripReport } from "./run";
import { roundTripFacts, roundTripSet } from "../../test/round-trip-scheme";

// The round trip offline: the runner, the eval Worker, and a fake model. No test calls a real model.

const OUT = "/out";
const FLAGS = { showOnFirstPremiumQuote: true, showOnMtaQuote: true, showOnRenewalQuote: true };
const facts = roundTripFacts();
const version = buildVersion(specification(facts, new Date(facts.readAt)));
const sections = specSections(buildMarkdown(version));
const set = roundTripSet();
const own = set.questionPages.filter(({ isCalculationPage, isUnwritingPage }) => !isCalculationPage && !isUnwritingPage);

const fieldsOf = ({ formName, controlType, text, required, options }: Question | TableColumn) => ({ formName, controlType, text, required, options, ...FLAGS });
// The model builds each question of the section, but it loses LOST and gives RETYPED another type.
const LOST = "Turnover";
const RETYPED = "YardStaff";
function replyFor(sectionId: string): object {
  const index = sections.filter(({ title }) => title !== "Start").findIndex(({ id }) => id === sectionId);
  const { rows, table } = version.sections[index]!;
  const page = own.find(({ questions }) => questions.some(({ formName, text }) => (table === undefined ? formName === rows[0]!.systemId : text === table)))!;
  const isFirst = version.sections.findIndex((section) => page.questions.some(({ formName, text }) => formName === section.rows[0]!.systemId || text === section.table)) === index;
  const questions = table === undefined ? page.questions.filter(({ formName }) => rows.some(({ systemId }) => systemId === formName)) : page.questions.filter(({ text }) => text === table);
  const operations = questions.filter(({ formName }) => formName !== LOST).map((question) => {
    if (question.columns.length === 0) return { op: "add-question", page: page.questionPageId, question: { ...fieldsOf(question), ...(question.formName === RETYPED ? { controlType: "Text" } : {}) } };
    const { options: _options, ...fields } = fieldsOf(question);
    return { op: "add-table", page: page.questionPageId, question: { ...fields, keyColumn: null, linkText: question.linkText, rowLimit: question.maxPageLimit, columns: question.columns.map(fieldsOf) } };
  });
  const names = new Set([...rows.map(({ systemId }) => (table === undefined ? systemId : `${questions[0]!.formName}_${systemId}`)), ...(table === undefined ? [] : [questions[0]!.formName!])]);
  const conditions = page.questionTriggers.filter(({ action, rules, targetQuestion }) => action === "Show" && rules.length === 1 && names.has(targetQuestion ?? "")).map(({ targetQuestion, rules: [test] }) => ({ show: [targetQuestion], question: test!.testQuestionName, test: "is", answers: [test!.testValue!.replace(/^\^|\$$/g, "")] }));
  const addPage = { op: "add-page", page: { questionPageId: page.questionPageId, pageTitle: page.pageTitle, stubTitle: page.stubTitle, ...FLAGS } };
  return { operations: isFirst ? [addPage, ...operations] : operations, conditions, notBuilt: null, needs: [] } satisfies Record<keyof Required<SectionReply>, unknown>;
}

const PLAN = {
  pages: own.map((page) => ({
    title: page.pageTitle,
    sectionIds: sections.filter(({ title }) => title !== "Start").filter((_, index) => version.sections[index]!.title.startsWith(page.pageTitle!)).map(({ id }) => id),
  })),
  notUsed: sections.filter(({ title }) => title === "Start").map(({ id }) => ({ sectionId: id, reason: "It has the title only." })),
};

// notBuilt has the words of the model for a section, by its id. A number is not a correct reply.
function harness(files = new Map<string, string>(), processes = "", notBuilt: Record<string, string | number> = {}) {
  const calls: string[] = [];
  let clock = 0;
  const bindingOf = (caseId: string) => ({
    run: (model: string, inputs: Record<string, unknown>) => {
      calls.push(caseId);
      const value = caseId === "plan" ? PLAN : caseId.startsWith("fix-") ? correction({}) : { ...replyFor(caseId.split("~")[1]!), ...(caseId.split("~")[1]! in notBuilt ? { notBuilt: notBuilt[caseId.split("~")[1]!] } : {}) };
      return new FakeAi([{ reply: withUsage(choicesReply(JSON.stringify(value)), 1000, 50) }]).run(model, inputs);
    },
  });
  const io: RoundTripIo = {
    fetch: (url, init) => worker.fetch(new Request(url, init), { AI: bindingOf((JSON.parse(String(init.body)) as { caseId: string }).caseId), AI_MODEL: "@cf/zai-org/glm-5.3" }),
    now: () => clock,
    sleep: async (ms) => void (clock += ms),
    progress: () => undefined,
    read: (path) => files.get(path),
    append: (path, text) => void files.set(path, (files.get(path) ?? "") + text),
    write: (path, text) => void files.set(path, text),
    processes: () => processes,
    ownPid: 1,
  };
  return { calls, files, run: () => runRoundTrip("http://localhost:8790", OUT, io) };
}

describe("the round trip", () => {
  it("has 42 questions and columns, and each one is in the file", () => {
    expect(version.questions).toBe(42);
    expect(version.tables).toBe(2);
    expect(version.sections).toHaveLength(5);
  });

  it("builds the scheme from its specification, and reports the lost and the changed questions", async () => {
    const { calls, files, run } = harness();
    const report = await run();
    expect(calls.filter((id) => !id.startsWith("fix-")).sort()).toEqual(["plan", ...PLAN.pages.flatMap(({ sectionIds }, index) => sectionIds.map((id) => `page-${index + 1}~${id}`))].sort());
    expect(report.questions).toEqual({ of: 44, inFile: 44, found: 43, byName: 43 });
    expect(report.lost).toEqual([{ name: LOST, text: "Turnover in the last financial year", inFile: true }]);
    expect(report.changed.find(({ name }) => name === RETYPED)).toEqual({ name: RETYPED, type: { reference: "Number", built: "Text" } });
    // The file makes the question optional, because it has no condition for it.
    expect(report.changed.find(({ name }) => name === "WageRoll")).toEqual({ name: "WageRoll", required: { reference: true, built: false } });
    // The other changes are the columns that the build makes optional.
    expect(report.changed.filter(({ name }) => name !== RETYPED).every((one) => one.type === undefined && one.options === undefined && one.text === undefined)).toBe(true);
    expect(report.extra).toEqual([]);
    expect(report.otherFields.defaultValue).toBe(1);
    expect(files.get(`${OUT}/specification.md`)).toBe(buildMarkdown(version));
    expect(JSON.parse(files.get(`${OUT}/round-trip-summary.json`)!)).toMatchObject({ calls: calls.length, note: NOT_IN_FACTS });
  }, 60_000);

  it("lists the triggers and the risk groups apart", async () => {
    const report = await harness().run();
    expect(report.triggers.notInFile).toEqual(['Hide SlipwayShare when YardUse is "Sales"', 'Show WageRoll when EmployersCover is "Yes" and HotWork is "Yes"']);
    expect(report.triggers.lostByBuild).toEqual([]);
    expect(report.triggers.added).toEqual([]);
    expect(report.riskGroups.of).toHaveLength(2);
    const text = readable(report);
    expect(text).toContain("## Triggers that the build lost or changed");
    expect(text).toContain("## Triggers that are not in the file");
    expect(text).toContain("## Risk groups, not a fault of the document");
    expect(text).toContain(NOT_IN_FACTS);
  }, 60_000);

  it("gives the words of each section about what it did not build", async () => {
    const none = await harness().run();
    // The plan of the fake model leaves out the title.
    expect(none.notBuilt).toEqual([{ section: "Start", text: "It has the title only." }]);
    const words = "The condition of the table is not built.\nNo question for that answer is in this section.";
    const report = await harness(new Map(), "", { [sections.at(-1)!.id]: words }).run();
    expect(report.notBuilt).toEqual([...none.notBuilt, { section: sections.at(-1)!.title, text: words }]);
    expect(readable(report)).toContain(`## What the build says that it did not build\nThese are the words of the model for each section.\n- Start: It has the title only.\n- ${sections.at(-1)!.title}: The condition of the table is not built. No question for that answer is in this section.\n`);
    expect(readable(reportOf(set, set, version))).toContain("## What the build says that it did not build\nThese are the words of the model for each section.\n- None\n");
  }, 60_000);

  it("says when the call of a section failed", async () => {
    const report = await harness(new Map(), "", { [sections.at(-1)!.id]: 7 }).run();
    expect(report.notBuilt.at(-1)).toEqual({ section: sections.at(-1)!.title, text: expect.stringMatching(/^The call of the section failed \([a-z-]+\)\.$/) });
  }, 60_000);

  it("goes on after the saved calls, and makes none again", async () => {
    const first = harness();
    const report: RoundTripReport = await first.run();
    const again = harness(first.files);
    expect(await again.run()).toEqual(report);
    expect(again.calls).toEqual([]);
  }, 60_000);

  it("does not start beside another test run", async () => {
    const { calls, run } = harness(new Map(), "77 node eval/run-e1.mjs --set e4");
    await expect(run()).rejects.toThrow("Another test run is active");
    expect(calls).toEqual([]);
  });

  it("gives no difference for the same set", () => {
    const { lost, changed, extra, triggers, places } = reportOf(set, set, version);
    expect({ lost, changed, extra, triggers, places }).toEqual({ lost: [], changed: [], extra: [], triggers: { of: 13, built: 13, lostByBuild: [], notInFile: [], added: [] }, places: { titles: [], moved: [], order: [] } });
  });

  it("reports a trigger of a page, with the title of the page", () => {
    const reference: QuestionSet = { ...roundTripSet(), pageTriggers: [{ action: "Show", pageName: "PageBoats", rules: structuredClone(roundTripSet().questionPages.find(({ questionPageId }) => questionPageId === "PageClient")!.questionTriggers[0]!.rules) }] };
    const own = roundTripFacts(reference);
    const words = 'Show the page “Boats” when LegalForm is "Limited company"';
    expect(reportOf(reference, set, buildVersion(specification(own, new Date(own.readAt)))).triggers).toMatchObject({ of: 14, built: 13, lostByBuild: [], notInFile: [words] });
    expect(reportOf(reference, set, version).triggers.lostByBuild).toEqual([words]);
    // The build can give the page another id and another title.
    const renamed = structuredClone(reference);
    Object.assign(renamed.questionPages.find(({ questionPageId }) => questionPageId === "PageBoats")!, { questionPageId: "Page9", pageTitle: "Fleet" });
    renamed.pageTriggers[0]!.pageName = "Page9";
    expect(reportOf(reference, renamed, version).triggers).toMatchObject({ lostByBuild: [], added: [] });
  });

  it("names both pages of the scheme when the build joins them", () => {
    const withTrigger = (own: QuestionSet): QuestionSet => ({ ...own, pageTriggers: [{ action: "Show", pageName: "PageBoats", rules: structuredClone(set.questionPages.find(({ questionPageId }) => questionPageId === "PageClient")!.questionTriggers[0]!.rules) }] });
    const joined = withTrigger(roundTripSet());
    const pageOf = (id: string) => joined.questionPages.find(({ questionPageId }) => questionPageId === id)!;
    pageOf("PageBoats").questions.push(...pageOf("PageClient").questions.splice(0));
    const { triggers } = reportOf(withTrigger(roundTripSet()), joined, version);
    expect(triggers.added).toEqual(['Show the page “The client” and “Boats” when LegalForm is "Limited company"']);
  });

  describe("a build with one fault", () => {
    const withFault = (edit: (pageOf: (id: string) => QuestionSet["questionPages"][number]) => void) => {
      const built = roundTripSet();
      edit((id) => built.questionPages.find(({ questionPageId }) => questionPageId === id)!);
      return reportOf(set, built, version);
    };

    it("names a trigger with another answer", () => {
      const { triggers } = withFault((pageOf) => (pageOf("PageClient").questionTriggers[0]!.rules[0]!.testValue = "Sole trader"));
      expect(triggers.lostByBuild).toEqual(['Show CompanyNumber when LegalForm is "Limited company"']);
      expect(triggers.added).toEqual(['Show CompanyNumber when LegalForm is "Sole trader"']);
    });
    it("names one lost trigger of two for a question", () => {
      const { triggers } = withFault((pageOf) => pageOf("PageYard").questionTriggers.splice(3, 1));
      expect(triggers.lostByBuild).toEqual(['Show PontoonLength when Pontoon is "Shared"']);
    });
    it("counts a repeated trigger", () => {
      const { triggers } = withFault((pageOf) => pageOf("PageYard").questionTriggers.push(structuredClone(pageOf("PageYard").questionTriggers[0]!)));
      expect(triggers.added).toEqual(['Show BuildHours when YardUse is "Boat building"']);
    });
    it("takes the two forms of a test for one answer as equal", () => {
      const { triggers } = withFault((pageOf) => Object.assign(pageOf("PageCovers").questionTriggers.find(({ targetQuestion }) => targetQuestion === "StockCover")!.rules[0]!, { testType: "EQUAL", testValue: "£5,000,000" }));
      expect([triggers.lostByBuild, triggers.added]).toEqual([[], []]);
    });
    it("names a question on another page, and another order", () => {
      const { places } = withFault((pageOf) => {
        pageOf("PageCovers").questions.push(pageOf("PageYard").questions.shift()!);
        pageOf("PageClient").questions.push(pageOf("PageClient").questions.shift()!);
      });
      expect(places).toEqual({ titles: [], moved: ["YardAddress: from “The yard” to “Covers and history”"], order: ["TradingName"] });
    });
    it("names another title of a page", () => {
      const { places } = withFault((pageOf) => (pageOf("PageYard").pageTitle = "Premises"));
      expect(places).toEqual({ titles: ["“The yard” became “Premises”"], moved: [], order: [] });
    });
    it("does not name an option key as another option", () => {
      const { changed, otherFields } = withFault((pageOf) => (pageOf("PageClient").questions[4]!.options = pageOf("PageClient").questions[4]!.options!.map(({ value }, index) => ({ key: String(index), value }))));
      expect(changed).toEqual([]);
      expect(otherFields["option keys"]).toBe(1);
    });
  });
});
