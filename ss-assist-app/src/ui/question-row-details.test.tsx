// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import validRaw from "../../test/fixtures/question-sets/valid.json?raw";
import { parseQuestionSet } from "../domain/question-set/parse";
import type { QuestionSet } from "../domain/question-set/types";
import { DebugProvider } from "./debug";
import { QuestionSetTree, type ClipboardWriter } from "./QuestionSetTree";

// Counts each build of the row facts. The real builder runs inside the counter.
const builds = vi.hoisted(() => ({ count: 0 }));
vi.mock("../domain/question-set/row-facts", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../domain/question-set/row-facts")>();
  return {
    ...actual,
    buildRowFacts: (...args: Parameters<typeof actual.buildRowFacts>) => {
      builds.count += 1;
      return actual.buildRowFacts(...args);
    },
  };
});

beforeEach(() => {
  builds.count = 0;
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

// The synthetic fixture, parsed. Each test gets its own copy.
// Page1 "Shop details": ShopName (required, validator), ShopType (required, a trigger and a page trigger test it),
// StockItems (a trigger shows it, columns Description and Value are required), CoverTerm (required).
function validSet(): QuestionSet {
  const parsed = parseQuestionSet(JSON.parse(validRaw));
  if (!parsed.ok) throw new Error("The valid fixture does not parse.");
  return parsed.set;
}

function tree(set: QuestionSet, clipboard?: ClipboardWriter | null) {
  const storage = { getItem: () => "false", setItem: () => {} };
  return (
    <DebugProvider available storage={storage}>
      <QuestionSetTree set={set} clipboard={clipboard} />
    </DebugProvider>
  );
}

function pageToggle() {
  return screen.getByRole("button", { name: /Shop details/ });
}

function openShopDetails() {
  fireEvent.click(pageToggle());
}

// The line of the question or column with the given form name in mono.
function line(formName: string): HTMLElement {
  const code = screen.getAllByText(formName, { selector: "code" })[0];
  const found = code.closest(".qs-tree__line");
  if (!(found instanceof HTMLElement)) throw new Error(`No line shows ${formName}.`);
  return found;
}

// The fact labels of a line, in order.
function factLabels(formName: string): string[] {
  return Array.from(line(formName).querySelectorAll(".qs-tree__fact")).map((fact) => fact.textContent ?? "");
}

function copyStatus() {
  const status = document.querySelector(".qs-tree__copy-status");
  if (!status) throw new Error("No copy status shows.");
  return status;
}

function okClipboard() {
  return { writeText: vi.fn((_text: string) => Promise.resolve()) };
}

describe("question row details", () => {
  it("shows a labelled icon for each fact of a question and a column", () => {
    render(tree(validSet()));
    openShopDetails();
    expect(factLabels("ShopName")).toEqual(["Required", "Has validators"]);
    expect(factLabels("ShopType")).toEqual(["Required", "Used in another rule"]);
    expect(factLabels("StockItems")).toEqual(["Has triggers"]);
    expect(factLabels("StockItems_Description")).toEqual(["Required"]);
    expect(factLabels("CoverTerm")).toEqual(["Required"]);
  });

  it("gives each fact a visible tool tip and one spoken text label", () => {
    render(tree(validSet()));
    openShopDetails();
    const facts = Array.from(line("ShopName").querySelectorAll(".qs-tree__fact"));
    expect(facts).toHaveLength(2);
    for (const fact of facts) {
      // The tool tip is on the icon, which screen readers do not read. Only the hidden text label is spoken.
      expect(fact.hasAttribute("title")).toBe(false);
      const mark = fact.querySelector("[title]");
      expect(mark?.getAttribute("title")).toBe(fact.textContent);
      expect(mark?.getAttribute("aria-hidden")).toBe("true");
      expect(mark?.querySelector("svg")).not.toBeNull();
      expect(fact.querySelector(".visually-hidden")?.textContent).toBe(fact.textContent);
    }
  });

  it("shows the full <question>_<column> name in a column row", () => {
    render(tree(validSet()));
    openShopDetails();
    const columns = screen.getByRole("list", { name: "Columns of StockItems" });
    expect(Array.from(columns.querySelectorAll("code")).map((code) => code.textContent)).toEqual([
      "StockItems_Description",
      "StockItems_Value",
    ]);
  });

  it("builds the row facts once for each set, not on each render or search", () => {
    const set = validSet();
    const { rerender } = render(tree(set));
    openShopDetails();
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "shop" } });
    rerender(tree(set));
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "" } });
    expect(builds.count).toBe(1);
    rerender(tree(validSet()));
    expect(builds.count).toBe(2);
  });

  it("copies the exact form name of a question and says so", async () => {
    const clipboard = okClipboard();
    render(tree(validSet(), clipboard));
    openShopDetails();
    const button = within(line("ShopName")).getByRole("button", { name: "Copy the form name ShopName" });
    await act(async () => fireEvent.click(button));
    expect(clipboard.writeText).toHaveBeenCalledWith("ShopName");
    expect(copyStatus().textContent).toBe("Copied ShopName");
    expect(copyStatus().getAttribute("aria-live")).toBe("polite");
    // The tick on the button shows the result, so the note of a copy is for screen readers only.
    expect(copyStatus().classList.contains("visually-hidden")).toBe(true);
  });

  it("announces a second copy of the same name again", async () => {
    vi.useFakeTimers();
    render(tree(validSet(), okClipboard()));
    openShopDetails();
    const button = within(line("ShopName")).getByRole("button", { name: /Copy/ });
    await act(async () => fireEvent.click(button));
    expect(copyStatus().textContent).toBe("Copied ShopName");
    await act(async () => fireEvent.click(button));
    expect(copyStatus().textContent).toBe("");
    act(() => vi.advanceTimersByTime(200));
    expect(copyStatus().textContent).toBe("Copied ShopName");
  });

  it("copies the full <question>_<column> name of a column", async () => {
    const clipboard = okClipboard();
    render(tree(validSet(), clipboard));
    openShopDetails();
    const button = within(line("StockItems_Description")).getByRole("button", { name: "Copy the form name StockItems_Description" });
    await act(async () => fireEvent.click(button));
    expect(clipboard.writeText).toHaveBeenCalledWith("StockItems_Description");
    expect(copyStatus().textContent).toBe("Copied StockItems_Description");
  });

  it("clears the message of a copy after a short time", async () => {
    vi.useFakeTimers();
    render(tree(validSet(), okClipboard()));
    openShopDetails();
    await act(async () => fireEvent.click(within(line("ShopName")).getByRole("button", { name: /Copy/ })));
    expect(copyStatus().textContent).toBe("Copied ShopName");
    act(() => vi.advanceTimersByTime(5000));
    expect(copyStatus().textContent).toBe("");
  });

  it("says so when the browser refuses the copy", async () => {
    const clipboard = { writeText: vi.fn(() => Promise.reject(new Error("NotAllowedError"))) };
    render(tree(validSet(), clipboard));
    openShopDetails();
    await act(async () => fireEvent.click(within(line("ShopName")).getByRole("button", { name: /Copy/ })));
    expect(copyStatus().textContent).toBe("Assist cannot copy ShopName. Select the form name and copy it.");
    expect(copyStatus().classList.contains("visually-hidden")).toBe(false);
  });

  it("clears the note of a failed copy when the set changes", async () => {
    const { rerender } = render(tree(validSet(), null));
    openShopDetails();
    await act(async () => fireEvent.click(within(line("ShopName")).getByRole("button", { name: /Copy/ })));
    expect(copyStatus().textContent).not.toBe("");
    rerender(tree(validSet(), null));
    expect(copyStatus().textContent).toBe("");
  });

  it("says so when the page has no clipboard, for example on an insecure connection", async () => {
    render(tree(validSet(), null));
    openShopDetails();
    await act(async () => fireEvent.click(within(line("ShopName")).getByRole("button", { name: /Copy/ })));
    expect(copyStatus().textContent).toBe("Assist cannot copy ShopName. Select the form name and copy it.");
  });

  it("keeps the page open and the search text when the person clicks a copy button or an icon", async () => {
    render(tree(validSet(), okClipboard()));
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "shop" } });
    expect(pageToggle().getAttribute("aria-expanded")).toBe("true");
    await act(async () => fireEvent.click(within(line("ShopName")).getByRole("button", { name: /Copy/ })));
    const fact = line("ShopName").querySelector(".qs-tree__fact");
    if (!fact) throw new Error("No fact shows.");
    fireEvent.click(fact);
    expect(pageToggle().getAttribute("aria-expanded")).toBe("true");
    expect(screen.getByRole("searchbox")).toHaveProperty("value", "shop");
  });

  it("shows no copy button for a question with no form name", () => {
    const set = validSet();
    set.questionPages[0].questions[3] = { ...set.questionPages[0].questions[3], formName: null };
    render(tree(set, okClipboard()));
    openShopDetails();
    const rows = document.querySelectorAll(".qs-tree__questions > .qs-tree__question");
    expect(within(rows[3] as HTMLElement).queryByRole("button")).toBeNull();
  });
});
