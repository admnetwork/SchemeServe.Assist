// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { BLOCKED_UNITS, MANIFEST, plan, RESOLVING, reviewOf, TARGET } from "../../../test/import-plan";
import { importProposal, NO_EDITS, type ImportEdits, type ImportPlan } from "../../domain/bundle/import-plan";
import type { ReadBackRow, StepResult } from "../../domain/proposal";
import { validateProposal } from "../../domain/validate-proposal";
import type { ImportRunView } from "../../jobs/import/useImportChoices";
import { TYPED_REPLY_NOTE } from "../parts/ConfirmBox";
import { ImportProposal, type ImportProposalProps } from "./ImportProposal";

// Slice 19 Task 9: the proposal, the run, and the result of artboards E12 to E16. Synthetic data only.

afterEach(cleanup);

const READY: ImportEdits = { ...NO_EDITS, leftOutUnits: BLOCKED_UNITS };
const ready = () => plan(RESOLVING, { leftOutUnits: BLOCKED_UNITS });
const idle: ImportRunView = { state: { status: "idle" }, map: undefined, saved: true, onConfirm: vi.fn(), onDownload: vi.fn(), missing: [], onRecreate: vi.fn() };
const finished = (steps: StepResult[], readBack: ReadBackRow[] = []): ImportRunView => ({ ...idle, state: { status: "finished", run: { result: { steps, readBack, sideEffects: [] }, loadAgain: false } } });

function show(built: ImportPlan, props: Partial<ImportProposalProps> = {}) {
  const issues = validateProposal(importProposal(built, { manifest: MANIFEST, accountId: 4471, sources: [], notRead: [] }), { readOnly: false });
  return render(<ImportProposal plan={built} issues={issues} environment="dev" targetInsurers={TARGET.insurers} edits={NO_EDITS} onEdit={vi.fn()} run={idle} {...props} />);
}
const part = (name: RegExp) => within(screen.getByRole("region", { name }));
const button = (name: string | RegExp) => screen.getByRole<HTMLButtonElement>("button", { name });

describe("The parts of the proposal (I10)", () => {
  it("has Action, Change, and Result, and says that nothing is written before a run", () => {
    show(ready());
    expect(part(/^Action/).getByText(/^Ready/)).toBeTruthy();
    expect(part(/^Change/).getByRole("list", { name: "Steps" })).toBeTruthy();
    expect(part(/^Result/).getByText("This proposal has written nothing.")).toBeTruthy();
  });

  it("keeps an open problem before the change", () => {
    show(plan());
    const problem = part(/^Action/).getByRole("group", { name: "Insurer Calder Re" });
    expect(problem.compareDocumentPosition(screen.getByRole("list", { name: "Steps" })) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });
});

describe("The block (I5, P2)", () => {
  it("shows Blocks sign-off one time, with a way to the mapping review", () => {
    const onOpenReview = vi.fn();
    show(plan(), { onOpenReview });
    expect(screen.getAllByText("Blocks sign-off")).toHaveLength(1);
    fireEvent.click(button("Open the mapping review"));
    expect(onOpenReview).toHaveBeenCalledOnce();
  });

  it("names in the line of a step that it needs a mapping", () => {
    show(plan());
    expect(screen.getAllByText(/^needs \d+ mappings?$/).length).toBeGreaterThan(0);
  });

  it("offers the choices of the item beside the block, with Leave out last", () => {
    const onChoose = vi.fn();
    show(plan(), { mappings: reviewOf([]).mappings, onChoose, lists: { insurers: TARGET.insurers, lookups: TARGET.lookups } });
    const group = within(screen.getByRole("group", { name: "Insurer Calder Re" }));
    const names = group.getAllByRole("button").map(({ textContent }) => textContent ?? "");
    expect(names[0]).toBe("Create from the source record");
    expect(names).toContain("Pick another insurer");
    expect(names.at(-1)).toMatch(/^Leave out the \d+ units? that needs? it$/);
    fireEvent.click(group.getByRole("button", { name: "Create from the source record" }));
    expect(onChoose).toHaveBeenLastCalledWith(expect.any(String), { kind: "create" });
    fireEvent.click(group.getByRole("button", { name: "Pick another insurer" }));
    fireEvent.change(group.getByRole("combobox"), { target: { value: String(TARGET.insurers[0].id) } });
    expect(onChoose).toHaveBeenLastCalledWith(expect.any(String), { kind: "use", target: TARGET.insurers[0] });
  });
});

describe("The steps (I8)", () => {
  it("shows each step on one line, and opens its details with a press", () => {
    show(ready());
    const row = within(screen.getByRole("listitem", { name: "Step 1" }));
    const toggle = row.getByRole("button", { name: "Show the details of step 1" });
    expect(toggle.getAttribute("aria-expanded")).toBe("false");
    fireEvent.click(toggle);
    expect(toggle.getAttribute("aria-expanded")).toBe("true");
    expect(row.getByRole("checkbox", { name: "Include step 1" })).toBeTruthy();
  });

  it("shows the reason of a step that is left out with the step closed", () => {
    show(ready());
    expect(screen.getByText(/^Left out\. Publish is off\./).closest("[hidden]")).toBeNull();
  });

  it("finds an endorsement of a long step", () => {
    const built = ready();
    const names = Array.from({ length: 265 }, (_, index) => `${index + 1}Z: Made-up wording ${index + 1}`);
    const steps = built.steps.map((step) => (step.kind === "endorsements" ? { ...step, after: { ...step.after, endorsements: names } } : step));
    show({ ...built, steps });
    const { n } = steps.find(({ kind }) => kind === "endorsements")!;
    fireEvent.click(button(`Show the details of step ${n}`));
    const list = screen.getByRole("list", { name: `Endorsements of step ${n}` });
    fireEvent.change(screen.getByRole("searchbox", { name: `Search: Endorsements of step ${n}` }), { target: { value: "wording 264" } });
    expect(within(list).getAllByRole("listitem").map(({ textContent }) => textContent)).toEqual(["264Z: Made-up wording 264"]);
    expect(screen.getByText("1 of 265 match.")).toBeTruthy();
  });
});

describe("Confirm (I6, I14)", () => {
  it("says in the box what the button does, and that only the button writes", () => {
    show(ready());
    const box = button(/^Confirm \d+ steps on dev$/).closest<HTMLElement>(".confirm-box")!;
    expect(within(box).getByText(/^Confirm writes to dev:/)).toBeTruthy();
    expect(within(box).getByText(TYPED_REPLY_NOTE)).toBeTruthy();
  });

  it("counts the characters beside the name, and has a search in a long list of insurers", () => {
    const many = Array.from({ length: 40 }, (_, index) => ({ id: 9000 + index, name: `Made-up insurer ${index + 1}` }));
    const onEdit = vi.fn();
    show(ready(), { targetInsurers: many, onEdit, edits: READY });
    expect(screen.getByText("10 of 64")).toBeTruthy();
    fireEvent.change(screen.getByRole("searchbox", { name: "Search: Add an insurer of dev" }), { target: { value: "insurer 39" } });
    const list = screen.getByRole("combobox", { name: "Add an insurer of dev" });
    expect(within(list).getAllByRole("option")).toHaveLength(2);
    fireEvent.change(list, { target: { value: "9038" } });
    expect(onEdit).toHaveBeenCalledWith(expect.objectContaining({ addedInsurers: [{ id: 9038, name: "Made-up insurer 39" }] }));
  });

  it("does not say that every check passed while a check has a note", () => {
    const built = ready();
    const note = { id: "made-up", title: "Made-up note", source: "made-up", level: "warn" as const, state: "failed" as const, findings: [{ target: "x", message: "Read this." }] };
    show({ ...built, checks: [...built.checks.filter(({ state }) => state === "passed"), note] });
    expect(screen.getByText(/^Ready/).textContent).toMatch(/1 check has a note/);
    expect(screen.getByText(/^Ready/).textContent).not.toMatch(/every check passed/);
  });
});

describe("Units left out", () => {
  it("folds a long list to one line that gives the count and the reasons, and searches in it", () => {
    const leftOut = [
      ...Array.from({ length: 30 }, (_, index) => ({ key: `u${index}`, label: `Rule ${index + 1}`, by: "you" as const, reason: "You left it out." })),
      { key: "b", label: "Rule 99", by: "broken" as const, reason: "It needs a broken lookup." },
    ];
    show({ ...ready(), leftOut });
    expect(screen.getByText("31 units: 30 by your choice, 1 for a reference broken on the source.").closest("[hidden]")).toBeNull();
    expect(screen.queryByRole("list", { name: "Units left out" })).toBeNull();
    fireEvent.click(button("Show Units left out"));
    fireEvent.change(screen.getByRole("searchbox", { name: "Search: Units left out" }), { target: { value: "rule 99" } });
    expect(within(screen.getByRole("list", { name: "Units left out" })).getAllByRole("listitem")).toHaveLength(1);
  });
});

describe("The run (P3)", () => {
  it("shows every step with its state and count, and the percentage", () => {
    const steps = [
      { n: 1, title: "Create 1 insurer", state: "done" as const, done: 1, total: 1, weight: 1 },
      { n: 2, title: "Create 3 rules", state: "running" as const, done: 1, total: 3, weight: 3 },
      { n: 3, title: "Create 4 rules", state: "waits" as const, done: 0, total: 4, weight: 4 },
    ];
    show(ready(), { run: { ...idle, state: { status: "running", steps } } });
    expect(screen.getByRole("progressbar").getAttribute("aria-valuenow")).toBe("25");
    expect(screen.getByText("25%")).toBeTruthy();
    const rows = within(screen.getByRole("list", { name: "Progress of the steps" })).getAllByRole("listitem");
    expect(rows.map(({ textContent }) => textContent)).toEqual(["1Create 1 insurer1 of 1Done", "2Create 3 rules1 of 3Running", "3Create 4 rules0 of 4Waits"]);
  });
});

describe("The result (I9, P17)", () => {
  const rows = (count: number, matches: boolean): ReadBackRow[] => Array.from({ length: count }, (_, index) => ({ field: `${matches ? "same" : "other"} ${index + 1}`, intended: index, readBack: matches ? index : "x", matches }));

  it("shows the differences first, all of them, with the matches behind a control", () => {
    show(ready(), { run: finished([{ n: 1, state: "done" }], [...rows(150, true), ...rows(25, false)]) });
    const table = within(screen.getByRole("table", { name: "Read-back" }));
    expect(table.getAllByRole("columnheader").map(({ textContent }) => textContent)).toEqual(["Item", "Intended, from the bundle", "Read back from dev", "Comparison"]);
    expect(table.getAllByRole("row")).toHaveLength(26);
    expect(table.getAllByText("Differs")).toHaveLength(25);
    fireEvent.click(button("Show 100 of the 150 values that match"));
    expect(table.getAllByText("Matches")).toHaveLength(100);
    fireEvent.click(button("Show the other 50 values that match"));
    expect(table.getAllByText("Matches")).toHaveLength(150);
  });

  it("folds only the long list of created items of a done step, and shows each other word of the result", () => {
    const list = `Created: ${Array.from({ length: 60 }, (_, index) => `Rule ${index} (id ${index + 1})`).join(", ")}.`;
    const rest = "Not moved: Rule 99 has no insurer.";
    show(ready(), { run: finished([{ n: 1, state: "done", message: `${list} ${rest}` }, { n: 2, state: "outcome unknown", message: `${list} ${rest}` }]) });
    const row = (n: number) => within(screen.getByRole("listitem", { name: `Result of step ${n}` }));
    expect(row(1).getByText("Created 60 items")).toBeTruthy();
    expect(row(1).getByText(list).closest("details")!.open).toBe(false);
    expect(row(1).getByText(rest).closest("details")).toBeNull();
    expect(row(2).getByText(`${list} ${rest}`).closest("details")).toBeNull();
  });

  it("keeps the step names of the run after the proposal changed, and says that it changed", () => {
    const built = ready();
    const state = { ...finished([{ n: 1, state: "done" }]).state, plan: built } as ImportRunView["state"];
    const later = { ...built, steps: [{ ...built.steps[0], key: "rules:later", title: "Create 9 later rules" }] };
    show(later, { run: { ...idle, state } });
    expect(within(screen.getByRole("listitem", { name: "Result of step 1" })).getByText(built.steps[0].title)).toBeTruthy();
    expect(screen.getByText("This is the result of the last run. The proposal above changed after it.")).toBeTruthy();
    expect(screen.getByText("the exact thing to sign off")).toBeTruthy();
    cleanup();
    show(built, { run: { ...idle, state } });
    expect(screen.queryByText(/changed after it/)).toBeNull();
    expect(screen.getByText("what was signed off")).toBeTruthy();
  });

  it("ends with one box that says what the person must still do", () => {
    const onDownloadRatingFiles = vi.fn();
    show(ready(), { run: { ...finished([{ n: 1, state: "done" }]), ratingFiles: { files: 3 }, onDownloadRatingFiles } });
    const box = part(/^Not finished: upload 3 rating files in the admin site$/);
    fireEvent.click(box.getByRole("button", { name: "Download the rating files" }));
    expect(onDownloadRatingFiles).toHaveBeenCalledOnce();
    expect(box.getAllByRole("listitem").length).toBeGreaterThanOrEqual(3);
    expect(box.getByText(/only after the last batch of the import/)).toBeTruthy();
  });

  it("opens the result in the viewer", () => {
    HTMLDialogElement.prototype.showModal = vi.fn();
    HTMLDialogElement.prototype.close = vi.fn();
    show(ready(), { run: { ...finished([{ n: 1, state: "done" }]), onDownloadResult: vi.fn(), resultFile: () => ({ name: "import-result-x-dev.md", text: "# Import result: made-up" }) } });
    fireEvent.click(button("View result"));
    expect(document.querySelector("dialog")!.textContent).toMatch(/Import result: made-up/);
  });
});

describe("The lookups that need a manual upload (Task 28)", () => {
  const lookup = { key: "lookup:5", sourceId: 5, name: "Synth Towns", targetId: 2005, rows: 2_500_000, bytes: 122 * 1024 * 1024, uses: ["Rule 42"], columns: [], rowsNow: 0 };
  const both = "These 2 lookups need a manual upload";

  it("are in one place with the rating files, each kind with its own download", () => {
    const onDownload = vi.fn();
    const run: ImportRunView = {
      ...finished([]),
      ratingFiles: { files: 3 },
      onDownloadRatingFiles: vi.fn(),
      lookupFiles: { lookups: [lookup, { ...lookup, key: "lookup:6", name: "Synth Roads", targetId: 2006, rowsNow: 12 }], state: "idle", onDownload },
    };
    show(ready(), { run });
    const place = within(screen.getByRole("heading", { name: both }).closest("section")!);
    expect(place.getByRole("button", { name: "Download the rating files" })).toBeTruthy();
    expect(place.getByText("Synth Towns (id 2005 on dev)")).toBeTruthy();
    expect(place.getAllByText(/Expected row count: 2,500,000\./)).toHaveLength(2);
    expect(place.getByText(/Rows on dev: 12\. Expected row count/)).toBeTruthy();
    fireEvent.click(place.getByRole("button", { name: "Download the lookup files" }));
    expect(onDownload).toHaveBeenCalledOnce();
  });

  it("have no download when no batch of them is loaded, and name the batches", () => {
    const { rows: _rows, ...rest } = lookup;
    show(ready(), { run: { ...finished([]), lookupFiles: { lookups: [{ ...rest, notLoaded: ["lookups-1.json"] }], state: "idle", onDownload: vi.fn() } } });
    expect(screen.getByText(/To get its CSV file, load lookups-1\.json too, and map the bundle again\./)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Download the lookup files" })).toBeNull();
    expect(screen.queryByText(/^Download the lookup files\./)).toBeNull();
  });

  it("stay in the result when another bundle is loaded, and say to load the bundle again", () => {
    const base = finished([]);
    const ran = { ...ready(), bundleId: "b-earlier", schemeName: "Synth Earlier" };
    show(ready(), { run: { ...base, state: { ...(base.state as Extract<ImportRunView["state"], { status: "finished" }>), plan: ran, manualLookups: [lookup] } } });
    expect(screen.getByText(/^The bundle of Synth Earlier \(b-earlier\) is no longer loaded\./)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Download the lookup files" })).toBeNull();
  });
});
