import { describe, expect, it } from "vitest";
import validRaw from "../../../test/fixtures/question-sets/valid.json?raw";
import { parseQuestionSet } from "../question-set/parse";
import type { QuestionSet } from "../question-set/types";
import { questionTextIndex } from "./question-text";

function validSet(): QuestionSet {
  const parsed = parseQuestionSet(JSON.parse(validRaw));
  if (!parsed.ok) throw new Error("The fixture does not parse");
  return parsed.set;
}

// A stand-in for the UI's plain-text function: it removes tags.
const stripTags = (html: string) => html.replace(/<[^>]*>/g, "").trim();

describe("questionTextIndex", () => {
  it("maps each question form name and each <question>_<column> name to its plain text", () => {
    const index = questionTextIndex(validSet(), stripTags);
    expect(index.get("ShopType")).toBe("Shop type");
    expect(index.get("StockItems")).toBe("Stock items");
    expect(index.get("StockItems_Value")).toBe("Value");
  });

  it("passes the text through the plain-text function", () => {
    const set = validSet();
    set.questionPages[0].questions[1].text = "<b>Shop</b> type";
    expect(questionTextIndex(set, stripTags).get("ShopType")).toBe("Shop type");
  });

  it("leaves out a name with no text, and a name that two questions share with two texts", () => {
    const set = validSet();
    set.questionPages[0].questions[0].text = "  ";
    set.questionPages[0].questions[3].formName = "ShopType";
    const index = questionTextIndex(set, stripTags);
    expect(index.has("ShopName")).toBe(false);
    expect(index.has("ShopType")).toBe(false);
  });
});
