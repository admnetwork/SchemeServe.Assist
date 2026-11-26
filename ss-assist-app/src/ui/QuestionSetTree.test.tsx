// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import partsCss from "./parts.css?raw";
import validRaw from "../../test/fixtures/question-sets/valid.json?raw";
import { parseQuestionSet } from "../domain/question-set/parse";
import type { QuestionPage, QuestionSet } from "../domain/question-set/types";
import { DebugProvider } from "./debug";
import { QuestionSetTree } from "./QuestionSetTree";

afterEach(cleanup);

// The synthetic fixture, parsed. Each test gets its own copy.
// Its pages: Page1 (4 questions), PageCalculation (1 question), PageUnderwriting (post quote, 0 questions).
function validSet(): QuestionSet {
  const parsed = parseQuestionSet(JSON.parse(validRaw));
  if (!parsed.ok) throw new Error("The valid fixture does not parse.");
  return parsed.set;
}

// Render the tree with the Debug switch available and set as given. The default is off.
function renderTree(set: QuestionSet, debug = false) {
  const storage = { getItem: () => String(debug), setItem: () => {} };
  return render(
    <DebugProvider available storage={storage}>
      <QuestionSetTree set={set} />
    </DebugProvider>,
  );
}

function tree() {
  return within(screen.getByRole("group", { name: "Question-set pages" }));
}

function pageToggles() {
  return tree().getAllByRole("button");
}

function openPage(index: number) {
  fireEvent.click(pageToggles()[index]);
}

// The direct rows of the list that the toggle at the given index controls.
function rowsOf(toggle: HTMLElement): HTMLElement[] {
  const body = document.getElementById(toggle.getAttribute("aria-controls") ?? "");
  if (!body) throw new Error("The toggle controls no element.");
  const list = body.querySelector("ol");
  return list ? Array.from(list.children).filter((child): child is HTMLElement => child instanceof HTMLElement) : [];
}

// A page that is not a calculation or underwriting page.
function plainPage(set: QuestionSet, overrides: Partial<QuestionPage>): QuestionPage {
  return { ...set.questionPages[0], isCalculationPage: false, isUnwritingPage: false, isPostQuote: false, ...overrides };
}

describe("QuestionSetTree", () => {
  it("shows each page closed, with its title, page id in mono, and question count", () => {
    renderTree(validSet(), true);
    const toggles = pageToggles();
    expect(toggles).toHaveLength(3);
    for (const toggle of toggles) expect(toggle.getAttribute("aria-expanded")).toBe("false");
    expect(within(toggles[0]).getByText("Shop details")).toBeTruthy();
    expect(within(toggles[0]).getByText("Page1").tagName).toBe("CODE");
    expect(within(toggles[0]).getByText("4 questions")).toBeTruthy();
    expect(within(toggles[1]).getByText("1 question")).toBeTruthy();
    expect(within(toggles[2]).getByText("0 questions")).toBeTruthy();
  });

  it("shows the A02 chevron, page icon, and question icon, all hidden from screen readers", () => {
    renderTree(validSet());
    const toggle = pageToggles()[0];
    const paths = () => Array.from(toggle.querySelectorAll("svg path")).map((path) => path.getAttribute("d"));
    expect(paths()).toContain("M9 6l6 6-6 6");
    expect(paths()).not.toContain("M6 9l6 6 6-6");
    openPage(0);
    expect(paths()).toContain("M6 9l6 6 6-6");
    expect(paths()).not.toContain("M9 6l6 6-6 6");
    const line = rowsOf(toggle)[0];
    expect(line.querySelector("svg circle")?.getAttribute("r")).toBe("8.5");
    expect(Array.from(line.querySelectorAll("svg path")).map((path) => path.getAttribute("d"))).toContain(
      "M9.5 9.5a2.5 2.5 0 114 2c-.9.6-1.5 1.2-1.5 2.2M12 16.8v.1",
    );
    for (const svg of Array.from(document.querySelectorAll("svg"))) expect(svg.getAttribute("aria-hidden")).toBe("true");
  });

  it("lets a long form name and page id shrink with an ellipsis after the label, so the type and count stay", () => {
    const rule = (selector: string) => {
      const match = new RegExp(`(?:^|\\n)${selector.replace(/[.*]/g, "\\$&")}\\s*\\{([^}]*)\\}`).exec(partsCss);
      return match ? match[1] : "";
    };
    const shrink = (body: string) => Number(/flex-shrink:\s*(\d+)/.exec(body)?.[1] ?? "NaN");
    for (const selector of [".qs-tree__form-name", ".qs-tree__page-id"]) {
      const body = rule(selector);
      expect(body).toMatch(/min-width:\s*0/);
      expect(body).toMatch(/text-overflow:\s*ellipsis/);
      expect(shrink(body)).toBe(1);
    }
    for (const selector of [".qs-tree__label", ".qs-tree__title"]) expect(shrink(rule(selector))).toBeGreaterThan(1);
    for (const selector of [".qs-tree__type", ".qs-tree__count"]) expect(shrink(rule(selector))).toBe(0);
  });

  it("puts the full form name in its title", () => {
    renderTree(validSet());
    openPage(0);
    expect(rowsOf(pageToggles()[0])[0].querySelector(".qs-tree__form-name")?.getAttribute("title")).toBe("ShopName");
  });

  it("cuts a long page title with an ellipsis on one line and puts the full title in the title attribute", () => {
    const set = validSet();
    const long = "Documents Only ** Do not change or delete any details on this page unless instructed to do so **";
    set.questionPages[0] = { ...set.questionPages[0], pageTitle: long };
    renderTree(set);
    const title = within(pageToggles()[0]).getByText(long);
    expect(title.classList.contains("qs-tree__title")).toBe(true);
    expect(title.classList.contains("ellipsis")).toBe(true);
    expect(title.getAttribute("title")).toBe(long);
  });

  it("leaves out the calculation and underwriting pages when Debug is off", () => {
    renderTree(validSet());
    const toggles = pageToggles();
    expect(toggles).toHaveLength(1);
    expect(within(toggles[0]).getByText("Page1")).toBeTruthy();
    expect(screen.queryByText("PageCalculation")).toBeNull();
    expect(screen.queryByText("PageUnderwriting")).toBeNull();
    // The underwriting page is the only post-quote page, so no heading shows.
    expect(tree().queryByRole("heading", { name: "Post quotation" })).toBeNull();
  });

  it("shows the calculation and underwriting pages at the end with a tag and a note when Debug is on", () => {
    const set = validSet();
    // Put the core pages first and add a post-quote page, to prove that they move to the end.
    const [page1, calculation, underwriting] = set.questionPages;
    set.questionPages = [calculation, underwriting, page1, plainPage(set, { questionPageId: "PageAfter", pageTitle: "After", isPostQuote: true })];
    renderTree(set, true);
    const ids = pageToggles().map((toggle) => toggle.querySelector("code")?.textContent);
    expect(ids).toEqual(["Page1", "PageAfter", "PageCalculation", "PageUnderwriting"]);
    const core = within(tree().getByRole("list", { name: "Pages that SchemeServe generates" }));
    const [calculationToggle, underwritingToggle] = core.getAllByRole("button");
    const note = "SchemeServe generates this page. The admin screen does not show it.";
    expect(within(calculationToggle).getByText("Calculation").getAttribute("title")).toBe(note);
    expect(within(underwritingToggle).getByText("Underwriting").getAttribute("title")).toBe(note);
    expect(within(pageToggles()[0]).queryByText("Calculation")).toBeNull();
    // The note reaches a screen reader through the description of the toggle.
    for (const toggle of [calculationToggle, underwritingToggle]) {
      const ids = (toggle.getAttribute("aria-describedby") ?? "").split(" ").filter(Boolean);
      expect(ids.map((id) => document.getElementById(id)?.textContent)).toContain(note);
    }
    expect(pageToggles()[0].hasAttribute("aria-describedby")).toBe(false);
  });

  it("lists the post-quote pages under a Post quotation heading, each group in Core's order", () => {
    const set = validSet();
    set.questionPages = [
      plainPage(set, { questionPageId: "PageA", pageTitle: "Page A" }),
      plainPage(set, { questionPageId: "PageB", pageTitle: "Page B", isPostQuote: true }),
      plainPage(set, { questionPageId: "PageC", pageTitle: "Page C" }),
      plainPage(set, { questionPageId: "PageD", pageTitle: "Page D", isPostQuote: true }),
    ];
    renderTree(set);
    const heading = tree().getByRole("heading", { name: "Post quotation" });
    const before = within(tree().getByRole("list", { name: "Pages before the quotation" }));
    const after = within(tree().getByRole("list", { name: "Post quotation pages" }));
    expect(before.getAllByRole("button").map((button) => button.querySelector("code")?.textContent)).toEqual(["PageA", "PageC"]);
    expect(after.getAllByRole("button").map((button) => button.querySelector("code")?.textContent)).toEqual(["PageB", "PageD"]);
    expect(heading.compareDocumentPosition(after.getAllByRole("button")[0]) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("shows no Post quotation heading when no page is post quote", () => {
    const set = validSet();
    set.questionPages = [plainPage(set, {})];
    renderTree(set);
    expect(tree().queryByRole("heading", { name: "Post quotation" })).toBeNull();
  });

  it("keeps the questions of a closed page out of the DOM", () => {
    renderTree(validSet());
    expect(screen.queryByText("ShopName")).toBeNull();
    openPage(0);
    expect(screen.getByText("ShopName")).toBeTruthy();
    openPage(0);
    expect(screen.queryByText("ShopName")).toBeNull();
  });

  it("makes each page toggle a button with aria-expanded and aria-controls", () => {
    renderTree(validSet());
    const toggle = pageToggles()[0];
    expect(toggle.tagName).toBe("BUTTON");
    const body = document.getElementById(toggle.getAttribute("aria-controls") ?? "");
    expect(body).not.toBeNull();
    expect(body?.hidden).toBe(true);
    fireEvent.click(toggle);
    expect(toggle.getAttribute("aria-expanded")).toBe("true");
    expect(body?.hidden).toBe(false);
  });

  it("lists each question as text, then form name in mono, then the type label", () => {
    renderTree(validSet());
    openPage(0);
    const rows = rowsOf(pageToggles()[0]);
    const first = rows[0];
    const parts = Array.from(first.querySelectorAll(".qs-tree__label, .qs-tree__form-name, .qs-tree__type")).map((part) => part.textContent);
    expect(parts).toEqual(["Shop name", "ShopName", "Text"]);
    expect(within(first).getByText("ShopName").tagName).toBe("CODE");
    expect(within(rows[1]).getByText("List")).toBeTruthy();
    expect(within(rows[2]).getByText("Table")).toBeTruthy();
    // A type with no label shows its Core name.
    expect(within(rows[3]).getByText("TermChoice")).toBeTruthy();
  });

  it("lists the columns of a table one level deeper, in the same form, with the full <question>_<column> name", () => {
    const set = validSet();
    renderTree(set);
    openPage(0);
    const table = rowsOf(pageToggles()[0])[2];
    const columns = within(within(table).getByRole("list", { name: "Columns of StockItems" })).getAllByRole("listitem");
    expect(columns.map((column) => column.querySelector("code")?.textContent)).toEqual(["StockItems_Description", "StockItems_Value"]);
    expect(within(columns[1]).getByText("Money")).toBeTruthy();
    expect(within(columns[1]).getByText("Value", { selector: ".qs-tree__label" })).toBeTruthy();
  });

  it("lists the columns of a multi-page question and shows No type for a column with a null type", () => {
    const set = validSet();
    const question = set.questionPages[0].questions[0];
    set.questionPages[0].questions[0] = {
      ...question,
      controlType: "MultiPage",
      formName: "Drivers",
      columns: [{ ...set.questionPages[0].questions[2].columns[0], formName: "DriverName", controlType: null, text: "Driver name" }],
    };
    renderTree(set);
    openPage(0);
    const row = rowsOf(pageToggles()[0])[0];
    expect(within(row).getByText("Repeating section")).toBeTruthy();
    expect(within(row).getByText("Drivers_DriverName").tagName).toBe("CODE");
    expect(within(row).getByText("Driver name")).toBeTruthy();
    expect(within(row).getByText("No type")).toBeTruthy();
  });

  it("shows question text that holds HTML as plain text, with no element from the text in the DOM", () => {
    const set = validSet();
    set.questionPages[0].questions[0] = {
      ...set.questionPages[0].questions[0],
      text: '<b id="planted">Can you confirm</b> &amp; <img src="x"> agree?',
    };
    const { container } = renderTree(set);
    openPage(0);
    const label = rowsOf(pageToggles()[0])[0].querySelector(".qs-tree__label");
    expect(label?.textContent).toBe("Can you confirm & agree?");
    expect(label?.getAttribute("title")).toBe("Can you confirm & agree?");
    expect(label?.children).toHaveLength(0);
    expect(container.querySelector("b, img, #planted")).toBeNull();
    expect(document.getElementById("planted")).toBeNull();
  });

  it("puts the full plain text of a long question in the title", () => {
    const set = validSet();
    const long = `Please ${"confirm the details ".repeat(20)}now`;
    set.questionPages[0].questions[0] = { ...set.questionPages[0].questions[0], text: `<p>${long}</p>` };
    renderTree(set);
    openPage(0);
    const label = rowsOf(pageToggles()[0])[0].querySelector(".qs-tree__label");
    expect(label?.getAttribute("title")).toBe(long.replace(/\s+/g, " ").trim());
  });

  it("shows the form name as the label when the text is empty", () => {
    const set = validSet();
    set.questionPages[0].questions[0] = { ...set.questionPages[0].questions[0], text: "<br> " };
    renderTree(set);
    openPage(0);
    const row = rowsOf(pageToggles()[0])[0];
    expect(row.querySelector(".qs-tree__label")?.textContent).toBe("ShopName");
  });

  it("shows a placeholder for a page with no title or id and a question with no form name or text", () => {
    const set = validSet();
    set.questionPages[0] = { ...set.questionPages[0], pageTitle: null, questionPageId: null };
    set.questionPages[0].questions[0] = { ...set.questionPages[0].questions[0], formName: null, text: null };
    renderTree(set);
    expect(within(pageToggles()[0]).getByText("No title")).toBeTruthy();
    expect(within(pageToggles()[0]).getByText("No page id")).toBeTruthy();
    openPage(0);
    const row = rowsOf(pageToggles()[0])[0];
    expect(within(row).getByText("No text")).toBeTruthy();
    expect(within(row).getByText("No form name")).toBeTruthy();
  });
});
