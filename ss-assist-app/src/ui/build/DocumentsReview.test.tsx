// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { perfectBuild } from "../../../test/property-owners-build";
import { rewordedBuild, rewordedSections } from "../../../test/documents-build";
import { warningName } from "../../domain/build/rules/warning-questions";
import { specSections } from "../../domain/build/spec-sections";
import type { ReportUnsent } from "../useUnsent";
import { DocumentsReview } from "./DocumentsReview";
import { useDocumentsReview } from "../../jobs/build/useDocumentsReview";

// The review of the two documents of a build (docs/specs/idea/build-documents-from-specification.md). Synthetic values only.

const set = rewordedBuild();
const sections = rewordedSections();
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
  expect(screen.getAllByRole("heading").map(({ textContent }) => textContent)).toEqual(["Documents", "3 decisions", "6 texts to write", "4 matches to check", "Statement of Fact", "Policy Schedule"]);
  expect(screen.queryByText("Net premium")).toBeNull();
  expect(screen.getByText(/63 items: 47 built, 4 built with a match to check, 3 with a decision, 7 with a text to write, 2 not built/)).toBeTruthy();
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
  expect(openCount()).toMatch(/3 decisions, 5 texts to write/);
  expect(report).toHaveBeenLastCalledWith(true, 1);
});

it("leaves out a notice, and puts it back with the same button", () => {
  const button = click(/^Leave out/, row("cancellation wording"));
  expect(row("cancellation wording").getByText("Left out")).toBeTruthy();
  expect(document.activeElement).toBe(button);
  expect(button.textContent).toBe("Put back");
  fireEvent.click(button);
  expect(row("cancellation wording").getByText("Wording needed")).toBeTruthy();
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
  expect(row("contact information").getByText(/Contact name, Contact email and Contact telephone/)).toBeTruthy();
  const button = click(/^Correct/, row("contact information"));
  expect(row("contact information").getByText("Correct")).toBeTruthy();
  expect(document.activeElement).toBe(button);
  expect(button.textContent).toBe("Undo");
  expect(screen.getByRole("heading", { name: "3 matches to check" })).toBeTruthy();
});

it("changes a match", () => {
  click(/^Change/, row("contact information"));
  const select = row("contact information").getByRole<HTMLSelectElement>("combobox");
  const option = [...select.options].find(({ textContent }) => textContent === "Proposer type")!;
  fireEvent.change(select, { target: { value: option.value } });
  click(/^Use this question/, row("contact information"));
  expect(row("contact information").getByText("Done")).toBeTruthy();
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
  fireEvent.click(card("Policy Schedule").getByRole("checkbox", { name: /^Terrorism cover/ }));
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
  expect(download).toHaveBeenCalledWith("Policy Schedule.qsd", expect.anything(), "text/html");
  expect(new TextDecoder().decode(download.mock.calls[0]![1])).toContain("<h1");
  fireEvent.click(card("Policy Schedule").getByRole("checkbox", { name: "Make this document" }));
  expect(card("Policy Schedule").queryByRole("button", { name: "Download Policy Schedule" })).toBeNull();
  expect(openCount()).toMatch(/3 decisions, 1 text to write/);
});

it("has a card as the other parts of the build", () => {
  expect(screen.getByRole("region", { name: "Documents" }).classList.contains("export-card")).toBe(true);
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

it("says what the document still shows after a match is left out, and keeps an earlier answer", () => {
  click(/^Correct/, row("terrorism"));
  click(/^Leave out/, row("terrorism"));
  expect(row("terrorism").getByText(/The document still shows: Terrorism cover to include\?/)).toBeTruthy();
  click(/^Put back/, row("terrorism"));
  expect(row("terrorism").getByText("Correct")).toBeTruthy();
});

it("shows each label of a match to check", () => {
  expect(row("Cover selections and sums insured").getByText(/Buildings sum insured, Contents sum insured/)).toBeTruthy();
  expect(row("Cover selections and sums insured").queryByText(/ more/)).toBeNull();
});

it("names the missing part of an item", () => {
  expect(row("Assumptions and declarations").getByText(/The document does not have: Assumptions\./)).toBeTruthy();
});

it("counts a typed text as work before the person leaves the field", () => {
  click(/^Write the text/, row("claims notification"));
  fireEvent.change(row("claims notification").getByRole("textbox"), { target: { value: "Tell us " } });
  expect(report).toHaveBeenLastCalledWith(true, 1);
  expect((row("claims notification").getByRole("textbox") as HTMLTextAreaElement).value).toBe("Tell us ");
  const name = card("Policy Schedule").getByRole<HTMLInputElement>("textbox", { name: "Name of the document" });
  fireEvent.change(name, { target: { value: "Your " } });
  expect(report).toHaveBeenLastCalledWith(true, 2);
  expect(name.value).toBe("Your ");
});

it("says that the note of the premium is not in the specification, and gives it a switch", () => {
  const box = card("Policy Schedule").getByRole<HTMLInputElement>("checkbox", { name: /^Show "These figures are the change in premium/ });
  expect(box.checked).toBe(true);
  expect(card("Policy Schedule").getByText(/Only on an adjustment\. The specification does not ask for this sentence/)).toBeTruthy();
  fireEvent.click(box);
  expect(box.checked).toBe(false);
});

it("switches a question on when the person adds it to a section that has it off", () => {
  click("Open the parts of Policy Schedule");
  const box = () => card("Policy Schedule").getByRole<HTMLInputElement>("checkbox", { name: /^Terrorism cover/ });
  fireEvent.click(box());
  const select = card("Policy Schedule").getByRole<HTMLSelectElement>("combobox", { name: "Add to Cover summary" });
  fireEvent.change(select, { target: { value: [...select.options].find(({ textContent }) => /^Terrorism cover/.test(textContent!))!.value } });
  const add = click("Add to Cover summary", card("Policy Schedule"));
  expect(box().checked).toBe(true);
  expect(document.activeElement).toBe(add);
});

it("keeps the focus on the section after the first question goes in it", () => {
  cleanup();
  const noClient = perfectBuild();
  for (const question of noClient.questionPages.flatMap(({ questions }) => questions)) if (question.controlType?.startsWith("Client.")) question.controlType = "Text";
  function Empty() {
    return <DocumentsReview review={useDocumentsReview({ set: noClient, sections })} />;
  }
  render(<Empty />);
  click("Open the parts of Policy Schedule");
  const select = card("Policy Schedule").getByRole<HTMLSelectElement>("combobox", { name: "Add to Insured" });
  fireEvent.change(select, { target: { value: [...select.options].find(({ textContent }) => textContent === "Proposer name")!.value } });
  click("Add to Insured", card("Policy Schedule"));
  expect(document.activeElement).toBe(card("Policy Schedule").getByRole("button", { name: "Add to Insured" }));
  expect(card("Policy Schedule").getByRole<HTMLInputElement>("checkbox", { name: "Proposer name" }).checked).toBe(true);
});

it("shows the introductions, and says that Assist makes one table for each property", () => {
  expect(card("Statement of Fact").getByText(/one row per property.*Assist makes one table for each property/)).toBeTruthy();
  click("Open the 3 introductions");
  expect(screen.getByText(/The policy schedule should include:/)).toBeTruthy();
});

it("shows when SchemeServe makes the document, with the words of the specification, and the person changes it", () => {
  const times = within(card("Statement of Fact").getByRole("group", { name: "When SchemeServe makes this document" }));
  const at = (name: string) => times.getByRole<HTMLInputElement>("checkbox", { name });
  expect([at("Quotation").checked, at("On Cover").checked, at("Pending").checked]).toEqual([true, true, false]);
  expect(times.getByText(/Quote and bind.*Broker\/client.*Records answers/)).toBeTruthy();
  fireEvent.click(at("Quotation"));
  expect(report).toHaveBeenLastCalledWith(true, 1);
  fireEvent.change(times.getByRole("combobox", { name: "Type of case" }), { target: { value: "Renewal" } });
  expect(report).toHaveBeenLastCalledWith(true, 2);
  expect(screen.getByText(/3 not built/)).toBeTruthy();
  fireEvent.click(at("On Cover"));
  expect(times.getByText(/does not make this document by itself/)).toBeTruthy();
  for (const name of ["Quotation", "On Cover"]) fireEvent.click(at(name));
  fireEvent.change(times.getByRole("combobox", { name: "Type of case" }), { target: { value: "All" } });
  expect(report).toHaveBeenLastCalledWith(false);
});

it("asks the person to check a time that is not clear, and offers no question for it", () => {
  cleanup();
  const other = specSections("# 9. Outputs\n\n- Policy Schedule on request\n");
  const Other = () => <DocumentsReview review={useDocumentsReview({ set, sections: other })} />;
  render(<Other />);
  const own = row("Policy Schedule on request");
  expect(own.getByText(/did not understand all of this text.*at: On Cover/)).toBeTruthy();
  expect(own.getByText("Decision needed")).toBeTruthy();
  expect(own.getAllByRole("button").map(({ textContent }) => textContent)).toEqual(["Keep these times"]);
  const before = Number(/\d+/.exec(openCount()!)![0]);
  click(/^Keep these times/, own);
  expect(Number(/\d+/.exec(openCount()!)![0])).toBe(before - 1);
  expect(own.queryByText(/did not understand/)).toBeNull();
  expect(card("Statement of Fact").getByText(/The specification does not say when/)).toBeTruthy();
});

it("proposes the limits with the words of the specification, and the person uses or changes them", () => {
  const limits = () => row("Policy and section limits");
  expect(limits().getByText(/Assist proposes: "Property owners liability: GBP 5,000,000"/)).toBeTruthy();
  expect(limits().getByText(/Default limit should be GBP 5,000,000 unless the MGA confirms otherwise\./)).toBeTruthy();
  expect(limits().getByText("Wording needed")).toBeTruthy();
  const use = click("Use the proposed text: Policy and section limits");
  expect(limits().getByText("Done")).toBeTruthy();
  expect(document.activeElement).toBe(use);
  expect(use.textContent).toBe("Undo");
  expect(limits().queryByText(/Assist proposes/)).toBeNull();
  // The words of the specification stay, so that the person can compare them.
  expect(limits().getByText(/unless the MGA confirms otherwise/)).toBeTruthy();
  fireEvent.click(use);
  expect(limits().getByText(/Assist proposes/)).toBeTruthy();
  expect(limits().getByText("Wording needed")).toBeTruthy();
  fireEvent.click(use);
  type(limits().getByRole("textbox"), "Property owners liability: GBP 2,000,000");
  expect(limits().getByText("Done")).toBeTruthy();
  expect(limits().queryByRole("button", { name: /^Undo/ })).toBeNull();
});

it("has one switch for the questions that ask the broker to check something, and it is off", () => {
  cleanup();
  const TEXTS = ["Please check the alarm.", "Please check the claims."];
  const withPrompts = rewordedBuild();
  withPrompts.questionPages[0]!.questions.push(...TEXTS.map((text) => ({ ...withPrompts.questionPages[0]!.questions[1]!, formName: warningName(text), text, controlType: "CheckBox" })));
  const prompts = TEXTS.map(warningName);
  const Prompts = () => <DocumentsReview review={useDocumentsReview({ set: withPrompts, sections, prompts, report })} />;
  render(<Prompts />);
  const box = card("Statement of Fact").getByRole<HTMLInputElement>("checkbox", { name: "Show the 2 questions that ask the broker to check something" });
  expect(card("Statement of Fact").getByText(/When Assist adds such a question to a table question, it is in no document of the scheme, and it has no switch here/)).toBeTruthy();
  expect(box.checked).toBe(false);
  expect(card("Statement of Fact").queryByRole("checkbox", { name: /^Show Please/ })).toBeNull();
  click("Open the preview of Statement of Fact");
  const page = () => document.querySelector(".document-preview__page")!.textContent;
  expect(page()).not.toContain("Please check");
  fireEvent.click(box);
  expect(box.checked).toBe(true);
  for (const text of TEXTS) expect(page()).toContain(text);
  fireEvent.click(box);
  expect(page()).not.toContain("Please check");
  expect(report).toHaveBeenLastCalledWith(false);
});

it("says which table prints a question that asks the broker to check something, because it prints as a whole", () => {
  cleanup();
  const PROMPT = "Please check the claims.";
  const NOTICE = /The table "Claims table" has a question that asks the broker to check something: "Please check the claims\." SchemeServe prints the whole table/;
  const withPrompt = (excludeOnDocuments?: boolean) => {
    const own = rewordedBuild();
    const table = own.questionPages.flatMap(({ questions }) => questions).find(({ text }) => text === "Claims table")!;
    table.columns.push({ ...table.columns[0]!, formName: warningName(PROMPT), text: PROMPT, controlType: "TextArea", excludeOnDocuments });
    return own;
  };
  const show = (own: ReturnType<typeof withPrompt>) => {
    const table = own.questionPages.flatMap(({ questions }) => questions).find(({ text }) => text === "Claims table")!;
    const prompts = [`${table.formName}_${warningName(PROMPT)}`];
    const Prompts = () => <DocumentsReview review={useDocumentsReview({ set: own, sections, prompts })} />;
    render(<Prompts />);
  };
  show(withPrompt());
  expect(card("Statement of Fact").getByText(NOTICE)).toBeTruthy();
  expect(card("Policy Schedule").queryByText(NOTICE)).toBeNull();
  click("Open the parts of Statement of Fact");
  fireEvent.click(card("Statement of Fact").getByRole("checkbox", { name: "Claims table" }));
  expect(card("Statement of Fact").queryByText(NOTICE)).toBeNull();
  cleanup();
  show(withPrompt(true));
  expect(card("Statement of Fact").queryByText(NOTICE)).toBeNull();
});

it("names a question that makes a match unsure and that the document does not have", () => {
  cleanup();
  const own = rewordedBuild();
  own.questionPages[0]!.questions.push({ ...own.questionPages[0]!.questions[2]!, formName: "Started", text: "Business start date" });
  const other = specSections("# 11. Policy Schedule\n\n- Start date\n");
  const Dates = () => <DocumentsReview review={useDocumentsReview({ set: own, sections: other })} />;
  render(<Dates />);
  expect(row("Start date").getByText(/The build also has: Business start date\./)).toBeTruthy();
  click(/^Correct/, row("Start date"));
  expect(row("Start date").queryByText(/The build also has/)).toBeNull();
});
