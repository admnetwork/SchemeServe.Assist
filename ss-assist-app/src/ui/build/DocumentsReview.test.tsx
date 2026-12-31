// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { loadE4 } from "../../../eval/e4/build";
import { perfectBuild } from "../../../eval/e4/perfect-build";
import type { ReportUnsent } from "../useUnsent";
import { DocumentsReview } from "./DocumentsReview";
import { useDocumentsReview } from "./useDocumentsReview";

// The review of the two documents of a build (docs/specs/idea/build-documents-from-specification.md). Synthetic values only.

const set = perfectBuild();
for (const column of set.questionPages.flatMap(({ questions }) => questions).find(({ formName }) => formName === "Prop")!.columns) column.key = column.formName === "FP1";
const { sections } = loadE4();
const report = vi.fn<ReportUnsent>();
const download = vi.fn();

function Page() {
  return <DocumentsReview review={useDocumentsReview({ set, sections, report })} download={download} />;
}

beforeEach(() => {
  report.mockClear();
  download.mockClear();
  render(<Page />);
});
afterEach(cleanup);

const row = (name: string | RegExp) => within(screen.getByRole("listitem", { name }));
const card = (name: string) => within(screen.getByRole("region", { name }));
const click = (name: string | RegExp, where: Pick<typeof screen, "getByRole"> = screen) => {
  const button = where.getByRole("button", { name });
  button.focus();
  fireEvent.click(button);
  return button;
};
const type = (box: HTMLElement, value: string) => {
  fireEvent.change(box, { target: { value } });
  fireEvent.blur(box);
};
const openCount = () => screen.getByRole("status").textContent;

it("shows the decisions and the matches to check first, and keeps the rest closed", () => {
  expect(screen.getAllByRole("heading").map(({ textContent }) => textContent)).toEqual(["Documents", "9 decisions", "15 matches to check", "Statement of Fact", "Policy Schedule"]);
  expect(screen.queryByText("Net premium")).toBeNull();
  expect(screen.getByText(/63 items: 34 built, 15 built with a match to check, 10 with a decision, 4 not built/)).toBeTruthy();
});

it("shows no token and no id", () => {
  for (const button of screen.getAllByRole("button", { name: /^Open/ })) fireEvent.click(button);
  expect(document.body.textContent).not.toMatch(/##|\[|_Value|GroupBy|FP\d|unit-/);
});

it("gives a wording to a notice, and keeps the row and the focus", () => {
  const button = click("Write the text: claims notification", row("claims notification"));
  const box = row("claims notification").getByRole("textbox");
  expect(document.activeElement).toBe(box);
  type(box, "Tell us at once.");
  expect(row("claims notification").getByText("Done")).toBeTruthy();
  expect(button.isConnected).toBe(true);
  expect(openCount()).toMatch(/8 decisions/);
  expect(report).toHaveBeenLastCalledWith(true, 1);
});

it("leaves out a notice, and puts it back with the same button", () => {
  const button = click(/^Leave out/, row("cancellation wording"));
  expect(row("cancellation wording").getByText("Left out")).toBeTruthy();
  expect(document.activeElement).toBe(button);
  expect(button.textContent).toBe("Put back");
  fireEvent.click(button);
  expect(row("cancellation wording").getByText("Decision needed")).toBeTruthy();
});

it("keeps a typed text when the person leaves the item out and puts it back", () => {
  click(/^Write the text/, row("Unoccupancy status"));
  type(row("Unoccupancy status").getByRole("textbox"), "See the survey.");
  click(/^Leave out/, row("Unoccupancy status"));
  click(/^Put back/, row("Unoccupancy status"));
  expect((row("Unoccupancy status").getByRole("textbox") as HTMLTextAreaElement).value).toBe("See the survey.");
});

it("picks a question, with the likely ones first", () => {
  click(/^Choose a question/, row("Unoccupancy status"));
  const select = row("Unoccupancy status").getByRole<HTMLSelectElement>("combobox");
  expect(document.activeElement).toBe(select);
  const [likely] = select.querySelectorAll("optgroup");
  expect(likely!.label).toBe("Likely");
  const option = likely!.querySelector("option")!;
  fireEvent.change(select, { target: { value: option.value } });
  const use = click(/^Use this question/, row("Unoccupancy status"));
  expect(document.activeElement).toBe(use);
  expect(row("Unoccupancy status").getByText("Done")).toBeTruthy();
  click(/^Remove/, row("Unoccupancy status"));
  expect(document.activeElement).toBe(select);
  expect(row("Unoccupancy status").getByText("Decision needed")).toBeTruthy();
});

it("shows what a match that is not certain matched, and the person says that it is correct", () => {
  expect(row("contact details").getByText(/Contact name, Contact email, and Contact telephone/)).toBeTruthy();
  const button = click(/^Correct/, row("contact details"));
  expect(row("contact details").getByText("Correct")).toBeTruthy();
  expect(document.activeElement).toBe(button);
  expect(button.textContent).toBe("Undo");
  expect(screen.getByRole("heading", { name: "14 matches to check" })).toBeTruthy();
});

it("changes a match", () => {
  click(/^Change/, row("contact details"));
  const select = row("contact details").getByRole<HTMLSelectElement>("combobox");
  const option = [...select.options].find(({ textContent }) => textContent === "Proposer type")!;
  fireEvent.change(select, { target: { value: option.value } });
  click(/^Use this question/, row("contact details"));
  expect(row("contact details").getByText("Done")).toBeTruthy();
  click("Open the preview of Policy Schedule");
  expect(card("Policy Schedule").getAllByText("Proposer type").length).toBeGreaterThan(0);
});

it("switches the referral notes and the commission on, which are off", () => {
  const box = card("Policy Schedule").getByRole<HTMLInputElement>("checkbox", { name: "Show Commission" });
  expect(box.checked).toBe(false);
  fireEvent.click(box);
  expect(box.checked).toBe(true);
  click("Open the preview of Policy Schedule");
  expect(card("Policy Schedule").getByText("£100.00")).toBeTruthy();
  expect(card("Statement of Fact").getByRole<HTMLInputElement>("checkbox", { name: "Show Referral notes" }).checked).toBe(false);
});

it("changes the name, a label, and the covers of a document", () => {
  type(card("Policy Schedule").getByRole("textbox", { name: "Name of the document" }), "Your cover");
  click("Open the parts of Policy Schedule");
  type(card("Policy Schedule").getByRole("textbox", { name: "Label of Net premium" }), "Before tax");
  fireEvent.click(card("Policy Schedule").getByRole("checkbox", { name: "Terrorism cover" }));
  click("Open the preview of Policy Schedule");
  const page = document.querySelector(".document-preview__page")!;
  expect(page.textContent).toMatch(/^Your cover/);
  expect(page.textContent).toContain("Before tax");
  expect(page.textContent).not.toMatch(/Terrorism/);
});

it("adds a question to a section", () => {
  click("Open the parts of Policy Schedule");
  const select = card("Policy Schedule").getByRole<HTMLSelectElement>("combobox", { name: "Add to Cover summary" });
  const option = [...select.options].find(({ textContent }) => textContent === "Proposer type")!;
  fireEvent.change(select, { target: { value: option.value } });
  click("Add to Cover summary", card("Policy Schedule"));
  expect(card("Policy Schedule").getByRole<HTMLInputElement>("checkbox", { name: "Proposer type" }).checked).toBe(true);
});

it("gives the file as a download, and no file for a document that is out", () => {
  click("Download Policy Schedule");
  expect(download).toHaveBeenCalledWith("Policy Schedule.qsd", expect.any(Uint8Array), "text/html");
  expect(new TextDecoder().decode(download.mock.calls[0]![1])).toContain("<h1");
  fireEvent.click(card("Policy Schedule").getByRole("checkbox", { name: "Make this document" }));
  expect(card("Policy Schedule").queryByRole("button", { name: "Download Policy Schedule" })).toBeNull();
  expect(openCount()).toMatch(/3 decisions/);
});

it("asks before it drops the changes of the person", () => {
  expect(screen.queryByRole("button", { name: "Use the defaults of Assist" })).toBeNull();
  fireEvent.click(card("Policy Schedule").getByRole("checkbox", { name: "Show Commission" }));
  click("Use the defaults of Assist");
  const box = within(screen.getByRole("alertdialog"));
  expect(box.getByRole("heading").textContent).toBe("You have 1 change to the documents. Remove it?");
  fireEvent.click(box.getByRole("button", { name: "Stay here" }));
  expect(card("Policy Schedule").getByRole<HTMLInputElement>("checkbox", { name: "Show Commission" }).checked).toBe(true);
  click("Use the defaults of Assist");
  fireEvent.click(within(screen.getByRole("alertdialog")).getByRole("button", { name: "Yes, remove it" }));
  expect(card("Policy Schedule").getByRole<HTMLInputElement>("checkbox", { name: "Show Commission" }).checked).toBe(false);
  expect(document.activeElement).toBe(screen.getByRole("heading", { name: "Documents" }));
  expect(report).toHaveBeenLastCalledWith(false);
});
