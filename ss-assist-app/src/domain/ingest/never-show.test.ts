import { describe, expect, it } from "vitest";
import { col, hide, page, propertyOwnersSet, q, rule, setOf, show } from "../../../test/property-owners-set";
import type { PageTrigger } from "../question-set/types";
import { curatedContext, mappingContext } from "./mapping-context";
import { neverShown } from "./never-show";
import { setBehaviour } from "./set-behaviour";

// Nic's decision of 2026-11-27: code leaves out of the context each question, column, and page whose Show trigger can
// never hold. Core compares a String EQUAL rule with no regard to case (RuleEvaluationService.cs:420-426), and a
// trigger holds only when each of its rules holds (InternalValidationServiceDataProcessor.cs:345-365). Several Show
// triggers of one question join with OR (InternalValidationServiceDataProcessor.cs:215-225). All names are synthetic.

const NEVER = rule("Start_Date", "EQUAL", "String", "NEVERSHOW");

function pageTrigger(pageName: string, action: "Show" | "Hide", ...rules: ReturnType<typeof rule>[]): PageTrigger {
  return { pageName, action, rules } as PageTrigger;
}

function behaviourOf(pageTriggers: PageTrigger[] = []) {
  const set = setOf(
    [
      page(
        "Page1",
        [
          q("Start_Date", "InceptionDate"),
          q("Kind", "DropDown", { options: [{ key: "A", value: "A" }] }),
          q("Never", "Text"),
          q("NeverWithOther", "Text"),
          q("ShownByOther", "Text"),
          q("HiddenToo", "Text"),
          q("DigitTest", "Text"),
          q("TokenTest", "Text"),
          q("TextTest", "Text"),
          q("MP", "MultiPage", { columns: [col("Gone", "Text"), col("Kept", "Text")] }),
          q("Hidden", "MultiPage", { columns: [col("Child", "Text")] }),
        ],
        [
          show("Never", NEVER),
          // The never rule ANDs with another rule, so the trigger can never hold.
          show("NeverWithOther", rule("Kind", "EQUAL", "String", "A"), NEVER),
          // A second Show trigger can hold, so the question can show.
          show("ShownByOther", NEVER),
          show("ShownByOther", rule("Kind", "EQUAL", "String", "A")),
          // A Hide trigger shows its target when its rules do not hold, so code cannot prove the question hidden.
          show("HiddenToo", NEVER),
          hide("HiddenToo", rule("Kind", "EQUAL", "String", "A")),
          // A test value with a digit can be a date, and a date token is a value that Core accepts for a date.
          show("DigitTest", rule("Start_Date", "EQUAL", "String", "2026-06-01")),
          show("TokenTest", rule("Start_Date", "EQUAL", "String", "today")),
          // The test question is not a date, so any text can match.
          show("TextTest", rule("Kind", "EQUAL", "String", "NEVERSHOW")),
          show("MP_Gone", NEVER),
          show("Hidden", NEVER),
        ],
      ),
      page("Page2", [q("OnNeverPage", "Text")]),
      page("Page3", [q("OnOtherPage", "Text")]),
    ],
    pageTriggers,
  );
  return setBehaviour(set, "FirstPremium");
}

describe("neverShown", () => {
  it("names each question and column whose Show triggers can never hold, and the columns of a question that never shows", () => {
    expect(neverShown(behaviourOf())).toEqual({ pages: [], questions: ["Never", "NeverWithOther", "MP_Gone", "Hidden", "Hidden_Child"] });
  });

  it("names a page whose Show triggers can never hold, and keeps a page with a Hide trigger", () => {
    const behaviour = behaviourOf([pageTrigger("Page2", "Show", NEVER), pageTrigger("Page3", "Show", NEVER), pageTrigger("Page3", "Hide", rule("Kind", "EQUAL", "String", "A"))]);
    expect(neverShown(behaviour).pages).toEqual(["Page2"]);
  });

  it("finds the never-show column of the property owners set", () => {
    expect(neverShown(setBehaviour(propertyOwnersSet(), "FirstPremium")).questions).toEqual(["MP_TradeGroup"]);
  });
});

describe("curatedContext", () => {
  it("leaves the never-show questions and pages out of the context, and names them", () => {
    const behaviour = behaviourOf([pageTrigger("Page2", "Show", NEVER)]);
    const { context, neverShown: left } = curatedContext(behaviour, new Map());
    expect(context.pages.map((p) => p.pageId)).toEqual(["Page1", "Page3"]);
    const names = context.pages.flatMap((p) => p.questions).map((question) => question.name);
    for (const name of left.questions) expect(names).not.toContain(name);
    expect(names).toContain("MP_Kept");
    expect(names).toContain("ShownByOther");
    expect(left.pages).toEqual(["Page2"]);
    expect(mappingContext(behaviour, new Map())).toEqual(context);
  });
});
