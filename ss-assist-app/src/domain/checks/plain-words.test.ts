import { describe, expect, it } from "vitest";
import { pageLabel, plainMessage, plainPageLabel } from "./plain-words";

const SHOP = { pageTitle: "Shop details", questionPageId: "Page1" };
const COVER = { pageTitle: "Cover", questionPageId: "Page2" };
const CALCULATION = { pageTitle: "Cover Details", questionPageId: "PageCalculation" };

describe("plainPageLabel", () => {
  it("names a page by its title alone when no other page has that title", () => {
    expect(plainPageLabel(SHOP, 0, [SHOP, COVER])).toBe('the page "Shop details"');
  });

  it("keeps the page id when another page has the same title", () => {
    const twin = { pageTitle: " shop details ", questionPageId: "Page9" };
    expect(plainPageLabel(SHOP, 0, [SHOP, twin])).toBe('the page "Shop details" (Page1)');
  });

  it("keeps the page id when the title is empty", () => {
    const blank = { pageTitle: "", questionPageId: "Page3" };
    expect(plainPageLabel(blank, 2, [SHOP, COVER, blank])).toBe("the page Page3");
  });

  it("says that SchemeServe generates a page, with no page id", () => {
    expect(plainPageLabel(CALCULATION, 1, [SHOP, CALCULATION])).toBe('the page "Cover Details" (a page that SchemeServe generates)');
  });
});

describe("plainMessage", () => {
  it("drops the page id of each page whose title names one page", () => {
    const message = `Question trigger 1 on ${pageLabel(SHOP, 0)} points to "X". Rule 1 on ${pageLabel(COVER, 1)} tests "Y".`;
    expect(plainMessage(message, [SHOP, COVER])).toBe('Question trigger 1 on the page "Shop details" points to "X". Rule 1 on the page "Cover" tests "Y".');
  });

  it("keeps the page id of two pages that share a title", () => {
    const twin = { pageTitle: "Shop details", questionPageId: "Page2" };
    const message = `Validator 1 on ${pageLabel(twin, 1)} tests "X".`;
    expect(plainMessage(message, [SHOP, twin])).toBe(message);
  });

  it("drops the page id of the calculation page that SchemeServe adds", () => {
    expect(plainMessage("the question X on the calculation page (PageCalculation)", [SHOP])).toBe("the question X on the calculation page");
  });
});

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
