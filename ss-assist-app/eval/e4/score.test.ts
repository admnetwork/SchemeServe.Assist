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
  // One page reply with the best answer for each item. A question of a type that the page call can add keeps its type. A
  // MultiPage, a TableControl, and a column become a TextArea with the same form name.
  function bestReply(types: (question: { controlType: string }) => string) {
    const questions = expectedSet()
      .questionPages.filter((page) => page.questionPageId !== "PageCalculation")
      .flatMap((page) => page.questions)
      .flatMap((question) => [question, ...(question.columns ?? []).map((column) => ({ ...column, controlType: "TextArea" }))]);
    const flags = { showOnFirstPremiumQuote: true, showOnMtaQuote: true, showOnRenewalQuote: true };
    return {
      operations: [
        { sectionId: "section-1", op: "add-page", page: { questionPageId: "PageBest", pageTitle: "Best", stubTitle: "Best", ...flags }, after: "Page2" },
        ...questions.map((question, index) => {
          const controlType = types(question);
          const options = controlType === "Radio" || controlType === "DropDown" ? question.options : [];
          const own = { formName: question.formName, controlType, text: question.text, required: question.required, options, ...flags };
          return { sectionId: "section-1", op: "add-question", page: "PageBest", after: questions[index - 1]?.formName ?? null, question: own };
        }),
      ],
      notBuilt: [],
    };
  }

  function build(reply: unknown): SpecBuild {
    const parsed = parsePageReply(reply);
    if (!parsed.ok) throw new Error(JSON.stringify(parsed.issues));
    const base = parseQuestionSet(baseJson);
    if (!base.ok) throw new Error("The base set does not parse.");
    return recordPage(startBuild(base.set, 1), 0, ["section-1"], { reply: parsed.reply });
  }

  it("finds 37 of 76 at most by form name, and 35 with the same type", () => {
    const best = build(bestReply(({ controlType }) => (isMultiRow(controlType) ? "TextArea" : controlType)));
    expect(best.pages[0]).toMatchObject({ ok: true });
    expect(scoreSet(expectedSet(), best.set).questions).toMatchObject({ of: 76, found: 37, byFormName: 37, sameType: 35 });
  });

  it.each(["MultiPage", "TableControl"])("cannot add a %s", (type) => {
    const refused = build(bestReply(({ controlType }) => (isMultiRow(controlType) && controlType !== type ? "TextArea" : controlType)));
    expect(refused.pages[0]).toMatchObject({ ok: false, failure: { kind: "not-applied" } });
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
