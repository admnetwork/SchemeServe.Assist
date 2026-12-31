// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import validRaw from "../../test/fixtures/question-sets/valid.json?raw";
import { largeSearchSet } from "../../test/question-set-builder";
import partsCss from "./parts.css?raw";
import { parseQuestionSet } from "../domain/question-set/parse";
import type { QuestionSet } from "../domain/question-set/types";
import { DebugProvider } from "./debug";
import { QuestionSetTree } from "./QuestionSetTree";

// Counts each build of the search index. The real builder runs inside the counter.
const builds = vi.hoisted(() => ({ count: 0 }));
vi.mock("../jobs/scheme/question-search", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../jobs/scheme/question-search")>();
  return {
    ...actual,
    buildQuestionSearchIndex: (set: QuestionSet) => {
      builds.count += 1;
      return actual.buildQuestionSearchIndex(set);
    },
  };
});

beforeEach(() => {
  builds.count = 0;
});
afterEach(cleanup);

// The synthetic fixture, parsed. Each test gets its own copy.
// Page1 "Shop details": ShopName, ShopType, StockItems (columns Description, Value), CoverTerm.
// PageCalculation "Cover Details": BasicPremiumTotal. PageUnderwriting "Endorsements": no questions.
function validSet(): QuestionSet {
  const parsed = parseQuestionSet(JSON.parse(validRaw));
  if (!parsed.ok) throw new Error("The valid fixture does not parse.");
  return parsed.set;
}

function tree(set: QuestionSet, debug = false) {
  const storage = { getItem: () => String(debug), setItem: () => {} };
  return (
    <DebugProvider available storage={storage}>
      <QuestionSetTree set={set} />
    </DebugProvider>
  );
}

// The page toggles that show, in DOM order. A page or a list with no match is hidden.
// A selector reads them, because each open row also has a copy button, and a role query of a large set is slow.
function toggles(): HTMLElement[] {
  return Array.from(document.querySelectorAll<HTMLElement>(".qs-tree__toggle")).filter((toggle) => !toggle.closest("[hidden]"));
}

function box() {
  return screen.getByRole("searchbox", { name: "Search the questions" });
}

function type(value: string) {
  fireEvent.change(box(), { target: { value } });
}

// The form names that show in the open bodies of the tree, in order.
function shownNames() {
  return Array.from(document.querySelectorAll(".qs-tree__form-name")).map((code) => code.textContent);
}

// The visible count under the search box. It changes on each keystroke.
function status() {
  const count = document.querySelector(".qs-search__count");
  if (!count) throw new Error("No count shows.");
  return count;
}

// The live region that a screen reader announces. It changes after a pause in the typing.
function announced() {
  return screen.getByRole("status");
}

describe("question search in the tree", () => {
  it("has a labelled search box and no status text while it is empty", () => {
    render(tree(validSet()));
    expect(box().getAttribute("type")).toBe("search");
    expect(status().textContent).toBe("");
    expect(announced().textContent).toBe("");
    expect(announced().getAttribute("aria-live")).toBe("polite");
    // The visible count is not announced a second time.
    expect(status().getAttribute("aria-hidden")).toBe("true");
  });

  it("announces the count after a pause of 400 ms in the typing, and keeps the live region in the DOM", () => {
    vi.useFakeTimers();
    try {
      render(tree(validSet()));
      const region = announced();
      type("s");
      act(() => {
        vi.advanceTimersByTime(300);
      });
      type("shopt");
      expect(status().textContent).toBe("1 match on 1 page");
      act(() => {
        vi.advanceTimersByTime(300);
      });
      // 300 ms after the last keystroke: no announcement yet.
      expect(announced().textContent).toBe("");
      act(() => {
        vi.advanceTimersByTime(100);
      });
      expect(announced().textContent).toBe("1 match on 1 page");
      type("nothing like this");
      act(() => {
        vi.advanceTimersByTime(400);
      });
      expect(announced().textContent).toBe("No question matches");
      type("");
      act(() => {
        vi.advanceTimersByTime(400);
      });
      expect(announced().textContent).toBe("");
      // The same element stays, so a screen reader keeps the region.
      expect(announced()).toBe(region);
    } finally {
      vi.useRealTimers();
    }
  });

  it("opens each page with a match and shows only the matching questions", () => {
    render(tree(validSet()));
    type("shopt");
    expect(toggles()).toHaveLength(1);
    expect(toggles()[0].getAttribute("aria-expanded")).toBe("true");
    expect(shownNames()).toEqual(["ShopType"]);
    expect(status().textContent).toBe("1 match on 1 page");
  });

  it("shows only the matching column of a table, under its question", () => {
    render(tree(validSet()));
    type("StockItems_Value");
    expect(shownNames()).toEqual(["StockItems", "StockItems_Value"]);
    // The question shows for context only. The column is the match.
    expect(status().textContent).toBe("1 match on 1 page");
  });

  it("shows the whole page when its title matches", () => {
    render(tree(validSet()));
    type("shop details");
    expect(toggles()[0].getAttribute("aria-expanded")).toBe("true");
    expect(shownNames()).toEqual(["ShopName", "ShopType", "StockItems", "StockItems_Description", "StockItems_Value", "CoverTerm"]);
    // The count is the rows that show: 4 questions and 2 columns.
    expect(status().textContent).toBe("6 matches on 1 page");
  });

  it("hides the pages with no match and says No question matches when nothing matches", () => {
    render(tree(validSet()));
    type("nothing like this");
    expect(toggles()).toHaveLength(0);
    expect(status().textContent).toBe("No question matches");
  });

  it("searches the pages that SchemeServe generates only when Debug shows them", () => {
    render(tree(validSet()));
    type("basicpremium");
    expect(status().textContent).toBe("No question matches");
    cleanup();
    render(tree(validSet(), true));
    type("basicpremium");
    expect(shownNames()).toEqual(["BasicPremiumTotal"]);
    expect(status().textContent).toBe("1 match on 1 page");
  });

  it("shows the tree as before when the search is empty again", () => {
    render(tree(validSet(), true));
    // The person opens the second page before the search.
    fireEvent.click(toggles()[1]);
    type("shopname");
    expect(toggles()).toHaveLength(1);
    type("");
    expect(toggles()).toHaveLength(3);
    expect(toggles().map((toggle) => toggle.getAttribute("aria-expanded"))).toEqual(["false", "true", "false"]);
    expect(status().textContent).toBe("");
  });

  it("lets the person close an open page during a search, and opens it again for a new search", () => {
    render(tree(validSet()));
    type("shop");
    fireEvent.click(toggles()[0]);
    expect(toggles()[0].getAttribute("aria-expanded")).toBe("false");
    expect(shownNames()).toEqual([]);
    type("shopn");
    expect(toggles()[0].getAttribute("aria-expanded")).toBe("true");
  });

  it("clears the search when the person presses Escape in the box", () => {
    render(tree(validSet()));
    type("shopname");
    const event = new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true });
    act(() => {
      box().dispatchEvent(event);
    });
    expect((box() as HTMLInputElement).value).toBe("");
    expect(event.defaultPrevented).toBe(true);
    expect(toggles()).toHaveLength(1);
    expect(toggles()[0].getAttribute("aria-expanded")).toBe("false");
  });

  it("lets Escape go on to the parent when the box is already empty", () => {
    const onKeyDown = vi.fn();
    render(<div onKeyDown={onKeyDown}>{tree(validSet())}</div>);
    fireEvent.keyDown(box(), { key: "Escape" });
    expect(onKeyDown).toHaveBeenCalledTimes(1);
    type("shop");
    onKeyDown.mockClear();
    fireEvent.keyDown(box(), { key: "Escape" });
    expect(onKeyDown).not.toHaveBeenCalled();
  });

  it("builds the search index once for each set, not for each keystroke", () => {
    const set = validSet();
    const { rerender, unmount } = render(tree(set));
    // No search, no index.
    expect(builds.count).toBe(0);
    for (const value of ["s", "sh", "sho", "shop", "", "stock", "stockitems_value"]) type(value);
    expect(builds.count).toBe(1);
    rerender(tree(set));
    type("cover");
    expect(builds.count).toBe(1);
    // A new mount of the same set uses the same index.
    unmount();
    render(tree(set));
    type("shop");
    expect(builds.count).toBe(1);
    // A new set gets a new index.
    cleanup();
    render(tree(validSet()));
    type("shop");
    expect(builds.count).toBe(2);
  });

  it("does not change the set", () => {
    const set = validSet();
    const before = JSON.stringify(set);
    render(tree(set));
    for (const value of ["s", "Shop", "StockItems_Value", ""]) type(value);
    expect(JSON.stringify(set)).toBe(before);
  });

  it("hides a page list with no match, because the flex display of the list would override the hidden attribute", () => {
    expect(partsCss).toMatch(/\.qs-tree__pages\[hidden\]\s*\{[^}]*display:\s*none/);
    render(tree(validSet()));
    type("nothing like this");
    const list = document.querySelector<HTMLOListElement>('ol[aria-label="Pages before the quotation"]');
    expect(list?.hidden).toBe(true);
    expect(list ? getComputedStyle(list).display : "").toBe("none");
  });

  it("keeps the live region in the DOM with no rule that removes it while it is empty", () => {
    expect(partsCss).not.toMatch(/\.qs-search__live:empty/);
    render(tree(validSet()));
    expect(announced().classList.contains("visually-hidden")).toBe(true);
  });

  it("shows the first letter of a search on a large set inside a generous time budget", () => {
    render(tree(largeSearchSet()));
    const start = performance.now();
    type("7");
    const elapsed = performance.now() - start;
    expect((box() as HTMLInputElement).value).toBe("7");
    // "7" matches 6 page titles in full and 17 questions on each page, so each of the 60 pages opens.
    expect(toggles()).toHaveLength(60);
    // The budget is generous so that a slow CI machine passes. It covers the index build and the render of the set.
    // On a free machine the time is about 1 second in jsdom.
    expect(elapsed).toBeLessThan(10000);
    // The render of the large set in jsdom takes longer than the default test timeout on a busy machine.
  }, 30000);
});
