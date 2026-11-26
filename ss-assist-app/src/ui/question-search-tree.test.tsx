// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import validRaw from "../../test/fixtures/question-sets/valid.json?raw";
import { parseQuestionSet } from "../domain/question-set/parse";
import type { QuestionSet } from "../domain/question-set/types";
import { DebugProvider } from "./debug";
import { QuestionSetTree } from "./QuestionSetTree";

// Counts each build of the search index. The real builder runs inside the counter.
const builds = vi.hoisted(() => ({ count: 0 }));
vi.mock("./question-search", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./question-search")>();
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

function pages() {
  return within(screen.getByRole("group", { name: "Question-set pages" }));
}

function toggles() {
  return pages().queryAllByRole("button");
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

function status() {
  return screen.getByRole("status");
}

describe("question search in the tree", () => {
  it("has a labelled search box and no status text while it is empty", () => {
    render(tree(validSet()));
    expect(box().getAttribute("type")).toBe("search");
    expect(status().textContent).toBe("");
    expect(status().getAttribute("aria-live")).toBe("polite");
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
    expect(shownNames()).toEqual(["StockItems", "Value"]);
  });

  it("shows the whole page when its title matches", () => {
    render(tree(validSet()));
    type("shop details");
    expect(toggles()[0].getAttribute("aria-expanded")).toBe("true");
    expect(shownNames()).toEqual(["ShopName", "ShopType", "StockItems", "Description", "Value", "CoverTerm"]);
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
});
