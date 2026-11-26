import { describe, expect, it } from "vitest";
import { pageLabel } from "./plain-words";

describe("pageLabel", () => {
  it("names a page by its title and page id", () => {
    expect(pageLabel({ pageTitle: "Shop details", questionPageId: "Page1" }, 0)).toBe('the page "Shop details" (Page1)');
  });

  it("says that SchemeServe generates the calculation page and the underwriting page", () => {
    expect(pageLabel({ pageTitle: "Cover Details", questionPageId: "PageCalculation" }, 1)).toBe(
      'the page "Cover Details" (PageCalculation, a page that SchemeServe generates)',
    );
    expect(pageLabel({ pageTitle: null, questionPageId: "PageUnderwriting" }, 2)).toBe("the page PageUnderwriting (a page that SchemeServe generates)");
  });

  it("names a page with no page id by its title, and a page with no title by its page id", () => {
    expect(pageLabel({ pageTitle: "Shop details", questionPageId: " " }, 0)).toBe('the page "Shop details"');
    expect(pageLabel({ pageTitle: "", questionPageId: "Page1" }, 0)).toBe("the page Page1");
  });

  it("names a page with no title and no page id by its number in the scheme", () => {
    expect(pageLabel({ pageTitle: null, questionPageId: null }, 2)).toBe("a page with no title and no page id, number 3 in the scheme");
  });
});
