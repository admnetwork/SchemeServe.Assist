// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import validRaw from "../../test/fixtures/question-sets/valid.json?raw";
import { parseQuestionSet } from "../domain/question-set/parse";
import type { QuestionSet } from "../domain/question-set/types";
import { QuestionSetTree } from "./QuestionSetTree";

afterEach(cleanup);

// The synthetic fixture, parsed. Each test gets its own copy.
function validSet(): QuestionSet {
  const parsed = parseQuestionSet(JSON.parse(validRaw));
  if (!parsed.ok) throw new Error("The valid fixture does not parse.");
  return parsed.set;
}

function tree() {
  return within(screen.getByRole("list", { name: "Question-set pages" }));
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

describe("QuestionSetTree", () => {
  it("shows each page closed, with its title, page id in mono, and question count", () => {
    render(<QuestionSetTree set={validSet()} />);
    const toggles = pageToggles();
    expect(toggles).toHaveLength(3);
    for (const toggle of toggles) expect(toggle.getAttribute("aria-expanded")).toBe("false");
    expect(within(toggles[0]).getByText("Shop details")).toBeTruthy();
    expect(within(toggles[0]).getByText("Page1").tagName).toBe("CODE");
    expect(within(toggles[0]).getByText("4 questions")).toBeTruthy();
    expect(within(toggles[1]).getByText("1 question")).toBeTruthy();
    expect(within(toggles[2]).getByText("0 questions")).toBeTruthy();
  });

  it("keeps the questions of a closed page out of the DOM", () => {
    render(<QuestionSetTree set={validSet()} />);
    expect(screen.queryByText("ShopName")).toBeNull();
    expect(screen.queryByText("BasicPremiumTotal")).toBeNull();
    openPage(0);
    expect(screen.getByText("ShopName")).toBeTruthy();
    expect(screen.queryByText("BasicPremiumTotal")).toBeNull();
    openPage(0);
    expect(screen.queryByText("ShopName")).toBeNull();
  });

  it("makes each page toggle a button with aria-expanded and aria-controls", () => {
    render(<QuestionSetTree set={validSet()} />);
    const toggle = pageToggles()[0];
    expect(toggle.tagName).toBe("BUTTON");
    const body = document.getElementById(toggle.getAttribute("aria-controls") ?? "");
    expect(body).not.toBeNull();
    expect(body?.hidden).toBe(true);
    fireEvent.click(toggle);
    expect(toggle.getAttribute("aria-expanded")).toBe("true");
    expect(body?.hidden).toBe(false);
  });

  it("lists the questions of an open page with form name in mono, control type, and text", () => {
    render(<QuestionSetTree set={validSet()} />);
    openPage(0);
    const first = rowsOf(pageToggles()[0])[0];
    expect(within(first).getByText("ShopName").tagName).toBe("CODE");
    expect(within(first).getByText("Text")).toBeTruthy();
    expect(within(first).getByText("Shop name")).toBeTruthy();
  });

  it("keeps the order of pages, questions, and columns from the parsed set", () => {
    const set = validSet();
    render(<QuestionSetTree set={set} />);
    const toggles = pageToggles();
    set.questionPages.forEach((page, index) => {
      expect(toggles[index].querySelector(".qs-tree__title")?.textContent).toBe(page.pageTitle);
      expect(toggles[index].querySelector("code")?.textContent).toBe(page.questionPageId);
    });

    openPage(0);
    const rows = rowsOf(toggles[0]);
    const questions = set.questionPages[0].questions;
    expect(rows).toHaveLength(questions.length);
    questions.forEach((question, index) => {
      expect(rows[index].querySelector("code")?.textContent).toBe(question.formName);
    });

    const table = rows[2];
    const columns = Array.from(table.querySelectorAll("ol > li code")).map((code) => code.textContent);
    expect(columns).toEqual(["Description", "Value"]);
    expect(within(table).getByText("Currency")).toBeTruthy();
  });

  it("lists the columns of a multi-page question and marks a column with no control type", () => {
    const set = validSet();
    const question = set.questionPages[0].questions[0];
    set.questionPages[0].questions[0] = {
      ...question,
      controlType: "MultiPage",
      formName: "Drivers",
      columns: [{ ...set.questionPages[0].questions[2].columns[0], formName: "DriverName", controlType: null, text: "Driver name" }],
    };
    render(<QuestionSetTree set={set} />);
    openPage(0);
    const row = rowsOf(pageToggles()[0])[0];
    expect(within(row).getByText("MultiPage")).toBeTruthy();
    expect(within(row).getByText("DriverName").tagName).toBe("CODE");
    expect(within(row).getByText("Driver name")).toBeTruthy();
    expect(within(row).getByText("No control type")).toBeTruthy();
  });

  it("shows question text that holds HTML as plain text", () => {
    const set = validSet();
    set.questionPages[0].questions[0] = { ...set.questionPages[0].questions[0], text: "<b>Shop</b> name" };
    const { container } = render(<QuestionSetTree set={set} />);
    openPage(0);
    expect(screen.getByText("<b>Shop</b> name")).toBeTruthy();
    expect(container.querySelector("b")).toBeNull();
  });

  it("shows a placeholder for a page with no title or id and a question with no form name or text", () => {
    const set = validSet();
    set.questionPages[0] = { ...set.questionPages[0], pageTitle: null, questionPageId: null };
    set.questionPages[0].questions[0] = { ...set.questionPages[0].questions[0], formName: null, text: null };
    render(<QuestionSetTree set={set} />);
    expect(within(pageToggles()[0]).getByText("No title")).toBeTruthy();
    expect(within(pageToggles()[0]).getByText("No page id")).toBeTruthy();
    openPage(0);
    const row = rowsOf(pageToggles()[0])[0];
    expect(within(row).getByText("No form name")).toBeTruthy();
    expect(within(row).getByText("No text")).toBeTruthy();
  });
});
