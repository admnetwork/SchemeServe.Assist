// @vitest-environment jsdom
import { cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import type { CheckResult } from "../domain/checks/types";
import { CheckList, checkSummary } from "./CheckList";
import { DebugProvider } from "./debug";

const SOURCE = "SchemeServe.QuestionSetsApi/BLL/Synthetic.cs:1";
const META = { level: "fail", source: SOURCE } as const;
const finding = { target: "Premises", message: "The question Premises has a synthetic fault." };

function result(id: string, overrides: Partial<CheckResult> = {}): CheckResult {
  return { ...META, id, title: `Check ${id}`, state: "passed", findings: [], ...overrides } as CheckResult;
}

const PROBLEM = result("problem", { state: "failed", findings: [finding] });
const NOTE = result("note", { level: "warn", state: "failed", findings: [finding, { ...finding, target: "Other" }] });
const REASON = "The risk groups are visible only to a user of the account that owns the scheme.";
const NOT_RUN = result("not-run", { state: "not evaluated", reason: REASON });
const PASSED = result("passed");

function row(title: string): HTMLElement {
  const item = screen.getByText(title).closest("li");
  if (!item) throw new Error("no check row");
  return item;
}

function renderWithDebug(results: CheckResult[], debug: boolean) {
  const storage = { getItem: () => String(debug), setItem: () => {} };
  render(
    <DebugProvider available storage={storage}>
      <CheckList results={results} />
    </DebugProvider>,
  );
}

afterEach(cleanup);

describe("CheckList and page ids", () => {
  const plain = { target: "X", message: 'Validator 1 on the page "Shop details" tests "X".', debug: 'Validator 1 on the page "Shop details" (Page1) tests "X".' };
  const withPageId = result("page-id", { level: "warn", state: "failed", findings: [plain] });

  it("shows the message without the page id with Debug off", () => {
    renderWithDebug([withPageId], false);
    expect(screen.getByText(plain.message)).toBeTruthy();
    expect(screen.queryByText(plain.debug)).toBeNull();
  });

  it("shows the message with the page id with Debug on", () => {
    renderWithDebug([withPageId], true);
    expect(screen.getByText(plain.debug)).toBeTruthy();
    expect(screen.queryByText(plain.message)).toBeNull();
  });
});

describe("checkSummary", () => {
  it("counts the checks that passed, the problems, the notes, and the checks that did not run", () => {
    expect(checkSummary([PASSED, PASSED, PROBLEM, NOTE, { ...NOTE, id: "note-2" }, NOT_RUN])).toBe(
      "6 checks: 2 passed, 1 problem, 2 notes, 1 not run.",
    );
  });

  it("leaves out a count of zero, except the count of the checks that passed", () => {
    expect(checkSummary(Array.from({ length: 11 }, (_, index) => result(`c${index}`)))).toBe("11 checks: 11 passed.");
    expect(checkSummary([...Array.from({ length: 10 }, (_, index) => result(`c${index}`)), NOTE])).toBe("11 checks: 10 passed, 1 note.");
    expect(checkSummary([PROBLEM])).toBe("1 check: 0 passed, 1 problem.");
  });
});

describe("CheckList", () => {
  it("lists only the checks with a problem, a note, or no run, each with its state in plain words", () => {
    render(<CheckList results={[PASSED, PROBLEM, NOTE, NOT_RUN]} />);
    const list = screen.getByRole("list", { name: "Checks to read" });
    expect(list.querySelectorAll(":scope > li")).toHaveLength(3);
    expect(within(row("Check problem")).getByText("Problem")).toBeTruthy();
    expect(within(row("Check note")).getByText("Note")).toBeTruthy();
    expect(within(row("Check not-run")).getByText("Not run")).toBeTruthy();
    expect(within(list).queryByText("Check passed")).toBeNull();
  });

  it("shows the findings of a row, open, with the message", () => {
    render(<CheckList results={[NOTE]} />);
    expect(within(row("Check note")).getAllByText(finding.message)).toHaveLength(2);
    expect(within(row("Check note")).queryByRole("button")).toBeNull();
  });

  it("shows the note of a check that found something and could not decide the rest", () => {
    render(<CheckList results={[result("part", { state: "failed", findings: [finding], note: "Made-up note of the rest." })]} />);
    expect(screen.getByText("Made-up note of the rest.")).toBeTruthy();
  });

  it("shows the first 5 findings of a row, and the rest in a closed list", () => {
    const findings = Array.from({ length: 7 }, (_, index) => ({ target: `Q${index}`, message: `Finding ${index + 1}.` }));
    render(<CheckList results={[result("many", { state: "failed", findings })]} />);
    const more = screen.getByText("Show 2 more").closest("details");
    if (!more) throw new Error("no closed list");
    expect(more.open).toBe(false);
    expect(within(more).getByText("Finding 6.")).toBeTruthy();
    expect(within(more).getByText("Finding 7.")).toBeTruthy();
    expect(within(more).queryByText("Finding 5.")).toBeNull();
    expect(screen.getByText("Finding 5.").closest("details")).toBeNull();
  });

  it("shows no closed list of findings for a row with 5 findings", () => {
    const findings = Array.from({ length: 5 }, (_, index) => ({ target: `Q${index}`, message: `Finding ${index + 1}.` }));
    render(<CheckList results={[result("five", { state: "failed", findings })]} />);
    expect(screen.queryByText(/more$/)).toBeNull();
  });

  it("shows the reason of a check that did not run", () => {
    render(<CheckList results={[NOT_RUN]} />);
    expect(within(row("Check not-run")).getByText(REASON)).toBeTruthy();
  });

  it("marks only a problem as a block on sign-off", () => {
    render(<CheckList results={[PROBLEM, NOTE, NOT_RUN]} />);
    expect(within(row("Check problem")).getByText("Blocks sign-off")).toBeTruthy();
    expect(screen.getAllByText("Blocks sign-off")).toHaveLength(1);
  });

  it("puts the checks that passed in a closed list, Show all checks", () => {
    render(<CheckList results={[PASSED, PROBLEM]} />);
    const details = screen.getByText("Show the 1 check that passed").closest("details");
    if (!details) throw new Error("no closed list");
    expect(details.open).toBe(false);
    const passed = within(details).getByRole("list", { name: "Checks that passed" });
    expect(within(passed).getByText("Check passed")).toBeTruthy();
    expect(within(passed).getByText("Passed")).toBeTruthy();
    expect(within(details).queryByText("Check problem")).toBeNull();
  });

  it("shows no list of checks to read when every check passed", () => {
    render(<CheckList results={[PASSED]} />);
    expect(screen.queryByRole("list", { name: "Checks to read" })).toBeNull();
    expect(screen.getByText("Show the 1 check that passed")).toBeTruthy();
  });

  it("shows each note of the check list", () => {
    render(<CheckList results={[PASSED]} notes={["Two checks apply to the saved version only."]} />);
    expect(screen.getByText("Two checks apply to the saved version only.")).toBeTruthy();
  });

  it("with Debug off, shows no source, no check id, and no finding target", () => {
    renderWithDebug([PASSED, PROBLEM], false);
    expect(screen.queryByText(SOURCE)).toBeNull();
    expect(screen.queryByText("problem")).toBeNull();
    expect(screen.queryByText("Premises")).toBeNull();
    expect(document.body.textContent).not.toContain(".cs:");
  });

  it("with Debug on, shows the check id and the source on each row, and the finding target", () => {
    renderWithDebug([PASSED, PROBLEM], true);
    expect(within(row("Check problem")).getByText(SOURCE).className).toMatch(/\bmono\b/);
    expect(within(row("Check problem")).getByText("problem").className).toMatch(/\bmono\b/);
    expect(within(row("Check problem")).getByText("Premises").className).toMatch(/\bmono\b/);
    expect(within(row("Check passed")).getByText(SOURCE)).toBeTruthy();
    expect(within(row("Check passed")).getByText("passed")).toBeTruthy();
  });
});
