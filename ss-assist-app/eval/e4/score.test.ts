import { describe, expect, it } from "vitest";
import { parsePageReply, recordPage, startBuild, type SpecBuild } from "../../src/domain/build/spec-build";
import { isMultiRow } from "../../src/domain/question-set/control-types";
import { parseQuestionSet } from "../../src/domain/question-set/parse";
import baseJson from "./base-set.json";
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
    expect(scoreSet(expectedSet(), expectedSet())).toEqual({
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

describe("the reach of the page call", () => {
  const FLAGS = { showOnFirstPremiumQuote: true, showOnMtaQuote: true, showOnRenewalQuote: true };
  const PAGES = expectedSet().questionPages.filter((page) => page.questionPageId !== "PageCalculation");

  // The fields that the model gives for a question or a column. The page call cannot add an ApiCallback column, because
  // that type needs a setting outside the question set. So the best answer is a Text column.
  function fieldsOf({ formName, controlType, text, required, options }: Item) {
    const isSelect = controlType === "Radio" || controlType === "DropDown";
    return { formName, controlType: controlType === "ApiCallback" ? "Text" : controlType, text, required, options: isSelect ? options : [], ...FLAGS };
  }

  // The best reply for one page of the expected set, as the model gives it: an add-page, then one change for each
  // question. A table gives no key question, no link text, and no row limit, so code must suggest them.
  function bestReply(page: Page, index: number, sectionId: string) {
    const pageId = `PageBest${index + 1}`;
    const title = `Best ${index + 1}`;
    const place = (at: number) => ({ page: pageId, after: page.questions[at - 1]?.formName ?? null });
    return {
      operations: [
        { sectionId, op: "add-page", page: { questionPageId: pageId, pageTitle: title, stubTitle: title, ...FLAGS }, after: index === 0 ? "Page2" : `PageBest${index}` },
        ...page.questions.map((question, at) => {
          const { options, ...fields } = fieldsOf(question);
          if (!isMultiRow(question.controlType)) return { sectionId, op: "add-question", ...place(at), question: { ...fields, options } };
          const columns = (question.columns ?? []).map((column) => ({ sectionId, ...fieldsOf(column) }));
          return { sectionId, op: "add-table", ...place(at), question: { ...fields, keyColumn: null, linkText: null, rowLimit: null, columns } };
        }),
      ],
      notBuilt: [],
    };
  }

  // Each page goes through the reader and the apply of the product, from the base set.
  function buildAll(): SpecBuild {
    const base = parseQuestionSet(baseJson);
    if (!base.ok) throw new Error("The base set does not parse.");
    return PAGES.reduce((build, page, index) => {
      const sectionId = `section-${index + 1}`;
      const parsed = parsePageReply(JSON.parse(JSON.stringify(bestReply(page, index, sectionId))));
      if (!parsed.ok) throw new Error(JSON.stringify(parsed.issues));
      return recordPage(build, index, [sectionId], { reply: parsed.reply });
    }, startBuild(base.set, PAGES.length));
  }

  it("builds each of the 76 items by form name, and 75 with the same type", () => {
    const best = buildAll();
    expect(best.pages.map((page) => (page?.ok === false ? page.failure : page?.ok))).toEqual(PAGES.map(() => true));
    const score = scoreSet(expectedSet(), best.set);
    expect(score.questions).toMatchObject({ of: 76, found: 76, byFormName: 76, sameType: 75 });
    expect(score.missing).toEqual([]);
    expect(score.wrongType).toEqual([{ name: "MP.FakePropertyRiskScore", expected: "ApiCallback", built: "Text" }]);
    expect(score.riskGroups.found).toBe(1);
    expect(score.triggers.built).toBe(0);
  });

  it("gives each table one key question, which is the key question of the expected set", () => {
    const keysOf = (pages: readonly { questions: readonly { formName: string | null; columns?: readonly object[] }[] }[]) =>
      pages.flatMap((page) => page.questions).flatMap(({ formName, columns }) =>
        (columns ?? []).flatMap((column) => ("key" in column && column.key === true ? [`${formName}.${(column as { formName: string }).formName}`] : [])),
      );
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
