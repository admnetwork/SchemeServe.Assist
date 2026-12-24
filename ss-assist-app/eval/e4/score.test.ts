import { describe, expect, it } from "vitest";
import { parseSectionReply, recordSection, startBuild, type SpecBuild } from "../../src/domain/build/spec-build";
import { isMultiRow } from "../../src/domain/question-set/control-types";
import { parseQuestionSet } from "../../src/domain/question-set/parse";
import baseJson from "../../src/domain/build/new-scheme-set.json";
import expectedJson from "./expected-set.json";
import { scoreSet } from "./score";

// The E4 scorer with fake results. No test calls a model.

type Json = Record<string, unknown>;
type Item = { formName: string; controlType: string; text: string; required: boolean; options: unknown[]; columns?: Item[]; helpText?: string };
type Page = Json & { questionPageId: string; questions: Item[]; questionTriggers: unknown[] };
type Set = Json & { questionPages: Page[]; riskGroups: { name: string }[] };

// A copy of the expected set that a test can change.
function expectedSet(): Set {
  return structuredClone(expectedJson) as unknown as Set;
}

function pageOf(set: Set, id: string): Page {
  const page = set.questionPages.find((item) => item.questionPageId === id);
  if (page === undefined) throw new Error(`No page ${id}.`);
  return page;
}

describe("scoreSet", () => {
  it("gives 76, 76, 76, 76, 8, and 20 for the expected set against itself", () => {
    const { textOnAnyPage, ...score } = scoreSet(expectedSet(), expectedSet());
    expect(textOnAnyPage).toMatchObject({ of: 76, found: 76 });
    expect(score).toEqual({
      questions: { of: 76, found: 76, byFormName: 76, byText: 0, sameType: 76, exact: 76 },
      riskGroups: { of: 8, found: 8, missing: [] },
      triggers: { of: 20, built: 20 },
      missing: [],
      wrongType: [],
      extra: [],
    });
  });

  it("gives zero for an empty set, and names each question and risk group that is missing", () => {
    const score = scoreSet(expectedSet(), { questionPages: [], pageTriggers: [], riskGroups: [] });
    expect(score.questions).toEqual({ of: 76, found: 0, byFormName: 0, byText: 0, sameType: 0, exact: 0 });
    expect(score.riskGroups).toMatchObject({ of: 8, found: 0 });
    expect(score.riskGroups.missing).toHaveLength(8);
    expect(score.triggers).toEqual({ of: 20, built: 0 });
    expect(score.missing).toHaveLength(76);
    expect(score.missing).toContain("ProposerName");
    expect(score.missing).toContain("MP.PropertyAddress");
    expect(score.extra).toEqual([]);
  });

  it("scores a partial result on each measure", () => {
    const built = expectedSet();
    // Keep the first two pages and the claims page. They hold 7, 6, and 4 of the 76 questions, and 2 of the 20 triggers.
    built.questionPages = built.questionPages.filter((page) => ["Page1", "Page2", "Page5"].includes(page.questionPageId));
    built.riskGroups = built.riskGroups.filter((group) => group.name === "Main" || group.name === "Buildings");
    built.riskGroups.push({ ...built.riskGroups[0], name: "Liability" });
    const questions = pageOf(built, "Page1").questions;
    questions[0]!.controlType = "Text"; // Found by form name, another type.
    questions[1]!.helpText = "Other help."; // Found by form name, the same type, not exact.
    questions[2]!.formName = "CompanyNumber"; // Found by text only, not exact.
    questions.push({ ...questions[1]!, formName: "BrokerName", text: "Broker name" }); // Extra.
    const score = scoreSet(expectedSet(), built);
    expect(score.questions).toEqual({ of: 76, found: 17, byFormName: 16, byText: 1, sameType: 16, exact: 14 });
    expect(score.riskGroups).toEqual({ of: 8, found: 2, missing: ["Contents", "Loss of Rent", "Property Owners Liability", "Employers Liability", "Terrorism", "Legal Expenses"] });
    expect(score.triggers).toEqual({ of: 20, built: 2 });
    expect(score.missing).toHaveLength(59);
    expect(score.wrongType).toEqual([{ name: "ProposerName", expected: "Client.CompanyName", built: "Text" }]);
    expect(score.extra).toEqual(["BrokerName"]);
  });

  it("counts a risk group of the expected set once, also when the built set has the name twice", () => {
    const built = expectedSet();
    built.riskGroups = [built.riskGroups[0]!, built.riskGroups[0]!];
    expect(scoreSet(expectedSet(), built).riskGroups.found).toBe(1);
  });

  it("does not count the questions of the calculation page, which each new scheme has", () => {
    const built = expectedSet();
    built.questionPages = [pageOf(built, "PageCalculation")];
    const score = scoreSet(expectedSet(), built);
    expect(score.questions).toEqual({ of: 76, found: 0, byFormName: 0, byText: 0, sameType: 0, exact: 0 });
    expect(score.missing).not.toContain("IPT");
    expect(score.extra).toEqual([]);
  });
});

describe("scoreSet: textOnAnyPage", () => {
  // A build that puts each question on Core's calculation page, with another form name.
  function onCalculationPage(change: (item: Item, index: number) => Item): Set {
    const built = expectedSet();
    const calculation = pageOf(built, "PageCalculation");
    calculation.questions = [...calculation.questions, ...pageOf(expectedSet(), "Page3").questions.map(change)];
    built.questionPages = [calculation];
    return built;
  }

  it("finds a question by its text on another page, with no regard to case and white space, and changes no other measure", () => {
    const score = scoreSet(expectedSet(), onCalculationPage((item, index) => ({ ...item, formName: `Other${index}`, text: `  ${item.text.toUpperCase().replaceAll(" ", "  ")} ` })));
    expect(score.questions).toEqual({ of: 76, found: 0, byFormName: 0, byText: 0, sameType: 0, exact: 0 });
    expect(score.textOnAnyPage).toMatchObject({ of: 76, found: 8 });
    expect(score.textOnAnyPage.matches[0]).toEqual({ name: "PropertyOwnersLiabilityYN", built: "Other0", page: "Cover Details" });
  });

  it("matches each built question one time only", () => {
    const built = onCalculationPage((item) => item);
    const expected = expectedSet();
    for (const item of pageOf(expected, "Page3").questions) item.text = "The same text";
    const calculation = pageOf(built, "PageCalculation");
    calculation.questions = calculation.questions.slice(-2).map((item) => ({ ...item, text: "The same text" }));
    expect(scoreSet(expected, built).textOnAnyPage.found).toBe(2);
  });

  it("does not match a title or another type that takes no answer, in the expected set or in the built set", () => {
    const found = (expectedType: string, builtType: string) => {
      const expected = expectedSet();
      expected.questionPages = [{ ...pageOf(expected, "Page3"), questions: [{ ...pageOf(expected, "Page3").questions[0]!, controlType: expectedType }] }];
      const built = structuredClone(expected);
      built.questionPages[0]!.questions[0]!.controlType = builtType;
      return scoreSet(expected, built).textOnAnyPage;
    };
    expect(found("Text", "Radio")).toMatchObject({ of: 1, found: 1 });
    for (const type of ["Title", "SmallTitle", "Spacer"]) {
      expect(found("Text", type)).toMatchObject({ of: 1, found: 0 });
      expect(found(type, "Text")).toMatchObject({ of: 0, found: 0 });
    }
  });

  it("does not match a blank text, a question with a column, or a question that Core gives", () => {
    const expected = expectedSet();
    const [first, second, third] = pageOf(expected, "Page3").questions;
    first!.text = " ";
    second!.text = "+ IPT"; // The text of a question of Core's calculation page.
    const built = expectedSet();
    const calculation = pageOf(built, "PageCalculation");
    const table = pageOf(expectedSet(), "Page5").questions.find((item) => item.columns?.length)!;
    calculation.questions.push({ ...third!, formName: "Blank", text: " " }, { ...table, text: "Another table", columns: [{ ...table.columns![0]!, text: third!.text }] });
    built.questionPages = [calculation];
    expect(scoreSet(expected, built).textOnAnyPage.found).toBe(0);
  });
});

describe("the reach of the section calls", () => {
  const FLAGS = { showOnFirstPremiumQuote: true, showOnMtaQuote: true, showOnRenewalQuote: true };
  const PAGES = expectedSet().questionPages.filter((page) => page.questionPageId !== "PageCalculation");

  // The fields that the model gives for a question or a column. The section call cannot add an ApiCallback column, because
  // that type needs a setting outside the question set. So the best answer is a Text column.
  function fieldsOf({ formName, controlType, text, required, options }: Item) {
    const isSelect = controlType === "Radio" || controlType === "DropDown";
    return { formName, controlType: controlType === "ApiCallback" ? "Text" : controlType, text, required, options: isSelect ? options : [], ...FLAGS };
  }

  // The best replies for one page of the expected set, as the model gives them: one for each section of the page. Each
  // question is a section of its own, and the first one also adds the page. The second half of the columns of a table
  // comes from a later section. A table gives no key question, no link text, and no row limit, so code must suggest them.
  function bestReplies(page: Page, index: number) {
    const pageId = `PageBest${index + 1}`;
    const title = `Best ${index + 1}`;
    const addPage = { op: "add-page", page: { questionPageId: pageId, pageTitle: title, stubTitle: title, ...FLAGS } };
    const replies = page.questions.flatMap((question): object[][] => {
      const { options, ...fields } = fieldsOf(question);
      if (!isMultiRow(question.controlType)) return [[{ op: "add-question", page: pageId, question: { ...fields, options } }]];
      const columns = (question.columns ?? []).map(fieldsOf);
      const half = Math.ceil(columns.length / 2);
      const table = { ...fields, keyColumn: null, linkText: null, rowLimit: null, columns: columns.slice(0, half) };
      return [[{ op: "add-table", page: pageId, question: table }], [{ op: "add-columns", formName: question.formName, columns: columns.slice(half) }]];
    });
    return { title, replies: replies.map((operations, at) => ({ operations: at === 0 ? [addPage, ...operations] : operations, notBuilt: null })) };
  }

  // Each section goes through the reader and the apply of the product, from the base set.
  function buildAll(): SpecBuild {
    const base = parseQuestionSet(baseJson);
    if (!base.ok) throw new Error("The base set does not parse.");
    const pages = PAGES.map(bestReplies);
    const idOf = (page: number, at: number) => `section-${page + 1}${String(at).padStart(3, "0")}`;
    const start = startBuild(base.set, pages.map(({ title, replies }, page) => ({ title, sectionIds: replies.map((_, at) => idOf(page, at)) })));
    return pages.reduce(
      (build, { replies }, page) =>
        replies.reduce((current, reply, at) => {
          const parsed = parseSectionReply(JSON.parse(JSON.stringify(reply)));
          if (!parsed.ok) throw new Error(JSON.stringify(parsed.issues));
          return recordSection(current, idOf(page, at), { reply: parsed.reply });
        }, build),
      start,
    );
  }

  it("builds each of the 76 items by form name, and 75 with the same type", () => {
    const best = buildAll();
    expect(best.pages.flatMap((page) => page.sections).filter((section) => section.state !== "built")).toEqual([]);
    const score = scoreSet(expectedSet(), best.set);
    expect(score.questions).toMatchObject({ of: 76, found: 76, byFormName: 76, sameType: 75 });
    expect(score.missing).toEqual([]);
    // The questions and the columns keep the order of the sections.
    const order = (pages: readonly { questionPageId: string | null; questions: readonly { formName: string | null; columns?: readonly { formName: string | null }[] }[] }[]) =>
      pages.map((page) => page.questions.map(({ formName, columns }) => [formName, ...(columns ?? []).map((item) => item.formName)]));
    expect(order(best.set.questionPages.filter((page) => page.questionPageId?.startsWith("PageBest")))).toEqual(order(PAGES));
    expect(score.wrongType).toEqual([{ name: "MP.FakePropertyRiskScore", expected: "ApiCallback", built: "Text" }]);
    expect(score.riskGroups.found).toBe(1);
    expect(score.triggers.built).toBe(0);
  });

  it("gives each table one key question, which is the key question of the expected set", () => {
    type Keyed = { questions: readonly { formName: string | null; columns?: readonly { formName: string | null; key?: boolean }[] }[] };
    const keysOf = (pages: readonly Keyed[]) =>
      pages.flatMap((page) => page.questions).flatMap(({ formName, columns }) => (columns ?? []).filter(({ key }) => key).map((column) => `${formName}.${column.formName}`));
    expect(keysOf(PAGES)).toEqual(["MP.PropertyAddress", "Claims.ClaimsDetails"]);
    expect(keysOf(buildAll().set.questionPages)).toEqual(keysOf(PAGES));
  });
});

describe("the base set", () => {
  it("parses, and gives a build no question of the 76, the risk group Main, and no trigger", () => {
    expect(parseQuestionSet(baseJson).ok).toBe(true);
    const score = scoreSet(expectedSet(), baseJson);
    expect(score.questions.found).toBe(0);
    expect(score.riskGroups.found).toBe(1);
    expect(score.triggers.built).toBe(0);
    expect(score.extra).toEqual(["AdditionalNotes"]);
  });
});
