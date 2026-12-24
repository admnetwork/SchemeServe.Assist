import { describe, expect, it } from "vitest";
import { question, setWithPages } from "../../../test/question-set-builder";
import type { OneChange } from "../change/one-change";
import { pagesNotNamed, pageTitleOf } from "./named-page";

const base = setWithPages([question("RoofType")]);
const set = { ...base, questionPages: base.questionPages.map((page) => (page.questionPageId === "Page1" ? { ...page, pageTitle: "The premises", stubTitle: "Building" } : page)) };
const add = (page: string, after: string | null = null) => ({ op: "add-question", page, after, question: { formName: "RoofAge", controlType: "Number", text: "How old?", required: false } }) as OneChange;

describe("the page of a new question", () => {
  it.each([
    ["Add a roof age question to the property page.", null, ["The premises"]],
    ["Add a roof age question.", null, ["The premises"]],
    ["Add a roof age question to the premises page.", null, []],
    ["Add it to PAGE1.", null, []],
    ["Add it on the building page.", null, []],
    ["Add it after RoofType.", "RoofType", []],
  ])("%s", (text, after, expected) => expect(pagesNotNamed(set, [add("Page1", after)], text)).toEqual(expected));

  it("can be a page of the same request, and a page that does not exist has no title", () => {
    const page = { op: "add-page", after: null, page: { questionPageId: "PageProperty", pageTitle: "Property", stubTitle: "Property" } } as unknown as OneChange;
    expect(pageTitleOf("PageProperty", set, [page])).toBe("Property");
    expect(pagesNotNamed(set, [page, add("PageProperty")], "Add it to the property page.")).toEqual([]);
    expect(pageTitleOf("PageOther", set, [])).toBeUndefined();
    expect(pagesNotNamed(set, [add("PageOther")], "Add it.")).toEqual([]);
  });
});
