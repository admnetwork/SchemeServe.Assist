// @vitest-environment jsdom
import "../../../test/dialog";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { openLines } from "../../../test/review-rows";
import { BLOCKED_UNITS, keyOf, MANIFEST, MAPPINGS, plan, RECORDS, RESOLVING, reviewOf, SCHEME_10A, TARGET, variantPlan } from "../../../test/import-plan";
import { encodeBatchFile } from "../../domain/bundle/manifest";
import { unitKeyText } from "../../domain/bundle/types";
import { buildImportPlan, importProposal, NO_EDITS, PLAN_TEXT, planUnitKey, type ImportEdits, type ImportPlan } from "../../domain/bundle/import-plan";
import { addDoneBatch, addEntry, emptyImportMap } from "../../domain/bundle/import-map";
import { buildMappings, mappingKey, reviewMappings } from "../../domain/bundle/mapping";
import { validateProposal } from "../../domain/validate-proposal";
import { mappingReply, proposalReply } from "../../jobs/import/words";
import { IMPORT_TEXT, ImportPanel } from "./ImportPanel";
import { liveNote } from "../parts/ConfirmBox";
import { IMPORT_PROPOSAL_TEXT, ImportProposal } from "./ImportProposal";
import { MappingReview } from "./MappingReview";

// Slice 7 Task 8: the import proposal in the panel (artboards E12 and E13), the group "Broken on the source too" in
// the mapping review, and a name or an id on each form field. Synthetic data only.

afterEach(cleanup);

function renderProposal(built: ImportPlan, edits: ImportEdits = NO_EDITS, onEdit = vi.fn()) {
  const issues = validateProposal(importProposal(built, { manifest: MANIFEST, accountId: 4471, sources: [], notRead: [] }), { readOnly: false });
  render(<ImportProposal plan={built} issues={issues} environment="dev" targetInsurers={TARGET.insurers} edits={edits} onEdit={onEdit} />);
  return onEdit;
}

function fieldsWithoutName(): string[] {
  return [...document.querySelectorAll("input, select, textarea")].filter((field) => !field.getAttribute("id") && !field.getAttribute("name")).map((field) => field.outerHTML);
}

// The radio buttons of one group share a name, so a group counts one time.
function namesOf(): string[] {
  const fields = [...document.querySelectorAll("input, select, textarea")];
  const groups = new Set(fields.filter((field) => field.getAttribute("type") === "radio").map((field) => field.getAttribute("name") ?? ""));
  return [...groups, ...fields.filter((field) => field.getAttribute("type") !== "radio").map((field) => field.getAttribute("name") ?? "")].filter((name) => name !== "");
}

describe("The mapping review", () => {
  it("lists the references broken on the source too in their own group, and they do not count as open", () => {
    render(<MappingReview schemeName="Synth Home" sourceEnvironment="labs" environment="dev" review={reviewOf()} insurers={TARGET.insurers} lookups={TARGET.lookups} onChoose={() => {}} />);
    const group = within(screen.getByRole("list", { name: "Broken on the source too" }));
    expect(group.getByRole("listitem", { name: "Endorsement END8" })).toBeTruthy();
    expect(group.getByRole("listitem", { name: "Template Missing Doc" })).toBeTruthy();
    expect(group.getAllByText("Broken on the source too").length).toBeGreaterThan(0);
  });

  it("gives every form field an id or a name, and no name twice", () => {
    const review = reviewOf([...RESOLVING, [keyOf("primary-category", 4), { kind: "use", target: { id: 6, name: "" } }]]);
    render(<MappingReview schemeName="Synth Home" sourceEnvironment="labs" environment="dev" review={review} insurers={TARGET.insurers} lookups={TARGET.lookups} onChoose={() => {}} />);
    openLines();
    for (const button of screen.getAllByRole("button", { name: /^Change / })) fireEvent.click(button);
    expect(document.querySelectorAll("input, select").length).toBeGreaterThan(5);
    expect(fieldsWithoutName()).toEqual([]);
    const names = namesOf();
    expect(new Set(names).size).toBe(names.length);
    // Plain characters only, so a label selector of a browser or an extension stays valid.
    expect(names.filter((name) => !/^[A-Za-z0-9_-]+$/.test(name))).toEqual([]);
  });

  it("turns Build the proposal on, and calls onBuild", () => {
    const onBuild = vi.fn();
    render(
      <MappingReview schemeName="Synth Home" sourceEnvironment="labs" environment="dev" review={reviewOf()} insurers={TARGET.insurers} lookups={TARGET.lookups} onChoose={() => {}} onBuild={onBuild} />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Build the proposal" }));
    expect(onBuild).toHaveBeenCalledOnce();
  });
});

describe("The conversation line after Map to", () => {
  it("says that the counts are of the first mapping, so that it does not go stale after a choice", () => {
    const text = mappingReply(reviewOf(), "dev");
    expect(text).toMatch(/first mapping/);
    expect(text).toMatch(/broken on the source too/);
    expect(text).toMatch(/mapping review shows the current counts/);
  });
});

describe("The import proposal", () => {
  // Slice 18 Task 9.
  it("shows each rule in words before Confirm, when the person opens the step", () => {
    const conditions = [{ conditionTypeId: 4, operator: "Equal_To", testValue: "Yes", parameters: [{ name: "QuestionName", value: "VetYN" }] }];
    const actions = [{ actionTypeId: 6, parameters: [{ name: "AuthLevel", value: "9" }, { name: "Reason", value: "Vet needed" }] }];
    const slots = [{ path: "conditions.0.conditionTypeId", idKind: "condition-type" as const, sourceId: 4, name: "Get Answer" }, { path: "actions.0.actionTypeId", idKind: "action-type" as const, sourceId: 6, name: "Refer" }];
    const records = RECORDS.map((record) => (record.unit.kind === "rule" ? { ...record, sourceIds: [...record.sourceIds, ...slots], body: { insurerId: 7, enabled: true, priority: 3, caseRecordType: "All", caseRecordStatus: "Quotation", conditions, actions } } : record));
    const built = plan(RESOLVING, { leftOutUnits: BLOCKED_UNITS });
    render(<ImportProposal plan={built} issues={[]} environment="dev" targetInsurers={TARGET.insurers} edits={NO_EDITS} onEdit={vi.fn()} records={records} />);
    expect(screen.queryByText(/Vet needed/)).toBeNull();
    const { n } = built.steps.find(({ kind, included }) => kind === "rules" && included)!;
    fireEvent.click(screen.getByRole("button", { name: `Show the details of step ${n}` }));
    const line = within(screen.getByRole("list", { name: `Rules of step ${n}` })).getAllByText(/Vet needed/)[0]!;
    expect(line.textContent).toMatch(/^Rule \d+: Refers when the answer to VetYN is Yes\./);
    expect(line.textContent).toContain("Synth Insurer");
  });

  it("shows a blocked proposal with Confirm off, and names what blocks it", () => {
    renderProposal(plan());
    expect(screen.getByText(/^Blocked/)).toBeTruthy();
    const confirm = screen.getByRole("button", { name: /^Confirm/ }) as HTMLButtonElement;
    expect(confirm.disabled).toBe(true);
    expect(screen.getAllByText(/Insurer Calder Re/).length).toBeGreaterThan(0);
  });

  it("leaves out each unit that needs an open mapping with one button", () => {
    const onEdit = renderProposal(plan(RESOLVING));
    const group = within(screen.getByRole("group", { name: "Insurer 12" }));
    fireEvent.click(group.getByRole("button", { name: /Leave out the 1 unit/ }));
    expect(onEdit).toHaveBeenCalledWith(expect.objectContaining({ leftOutUnits: [planUnitKey({ kind: "rule", sourceId: 45 })] }));
  });

  it("confirms the same id beside the block, before the button that leaves the units out", () => {
    const base = plan(RESOLVING);
    const type = { id: 17, name: "New name" };
    const need = { key: "type-17", idKind: "condition-type" as const, sourceId: 17, name: "Old name", state: "choice" as const, open: true };
    const built: ImportPlan = { ...base, blocked: [{ key: "rule-1", label: "Rule 1", open: [need] }] };
    const mapping = { ...reviewOf().mappings[0], key: "type-17", idKind: "condition-type" as const, sourceId: 17, name: "Old name", state: "choice" as const, candidates: [type] };
    const onChoose = vi.fn();
    render(<ImportProposal plan={built} issues={[]} environment="dev" targetInsurers={TARGET.insurers} edits={NO_EDITS} onEdit={vi.fn()} mappings={[mapping]} onChoose={onChoose} />);
    const row = screen.getByRole("button", { name: "Confirm the same id (dev 17)" }).closest('[role="group"]') as HTMLElement;
    expect(within(row).getAllByRole("button").map(({ textContent }) => textContent)).toEqual(["Confirm the same id (dev 17)", "Leave out the 1 unit that needs it"]);
    fireEvent.click(screen.getByRole("button", { name: "Confirm the same id (dev 17)" }));
    expect(onChoose).toHaveBeenCalledWith("type-17", { kind: "use", target: type });
  });

  // Slice 10 Task 13: a template whose file is a PDF, DOC, or DOCX file under another type.
  const docxTemplate = (records: typeof RECORDS) =>
    records.map((record) => (record.unit.kind === "template" ? { ...record, body: { ...(record.body as Record<string, unknown>), type: "DOCX" } } : record));
  const TEMPLATE_KEY = planUnitKey({ kind: "template", sourceId: 31 });

  it("offers to set the type of a template to that of its file, beside the leave-out button", () => {
    const edits = { ...NO_EDITS, leftOutUnits: BLOCKED_UNITS };
    const onEdit = renderProposal(variantPlan({ records: docxTemplate }, () => RESOLVING, () => edits), edits);
    const group = within(screen.getByRole("group", { name: "Template Schedule" }));
    expect(group.getByText(/set the type to PDF/)).toBeTruthy();
    fireEvent.click(group.getByRole("button", { name: "Set the type of Schedule to PDF" }));
    expect(onEdit).toHaveBeenCalledWith(expect.objectContaining({ templateTypes: [TEMPLATE_KEY] }));
  });

  it("lists each type change that the person set, with a button that keeps the type of the bundle", () => {
    const edits = { ...NO_EDITS, leftOutUnits: BLOCKED_UNITS, templateTypes: [TEMPLATE_KEY] };
    const onEdit = renderProposal(variantPlan({ records: docxTemplate }, () => RESOLVING, () => edits), edits);
    expect(screen.getByText(/^Ready/)).toBeTruthy();
    const list = within(screen.getByRole("list", { name: "Template types changed" }));
    expect(list.getByText(/Schedule: DOCX to PDF/)).toBeTruthy();
    expect(screen.getByText("Import sets the type of template Schedule from DOCX to PDF, the type of its file.")).toBeTruthy();
    fireEvent.click(list.getByRole("button", { name: "Keep the type DOCX for Schedule" }));
    expect(onEdit).toHaveBeenCalledWith(expect.objectContaining({ templateTypes: [] }));
  });

  it("lists no type change for a template that the person left out", () => {
    const edits = { ...NO_EDITS, leftOutUnits: [...BLOCKED_UNITS, TEMPLATE_KEY], templateTypes: [TEMPLATE_KEY] };
    renderProposal(variantPlan({ records: docxTemplate }, () => RESOLVING, () => edits), edits);
    expect(screen.queryByRole("list", { name: "Template types changed" })).toBeNull();
    expect(screen.queryByText(/Import sets the type of template Schedule/)).toBeNull();
  });

  it("lists no type change when the person left out the template step", () => {
    const edits = { ...NO_EDITS, leftOutUnits: BLOCKED_UNITS, leftOutSteps: ["templates:templates-1.json"], templateTypes: [TEMPLATE_KEY] };
    renderProposal(variantPlan({ records: docxTemplate }, () => RESOLVING, () => edits), edits);
    expect(screen.queryByRole("list", { name: "Template types changed" })).toBeNull();
  });

  it("shows a ready proposal, and says that Confirm writes nothing yet", () => {
    renderProposal(plan(RESOLVING, { leftOutUnits: BLOCKED_UNITS }), { ...NO_EDITS, leftOutUnits: BLOCKED_UNITS });
    expect(screen.getByText(/^Ready/)).toBeTruthy();
    const confirm = screen.getByRole("button", { name: /^Confirm/ }) as HTMLButtonElement;
    expect(confirm.disabled).toBe(true);
    expect(screen.getByText(/writes nothing yet/)).toBeTruthy();
  });

  it("turns Confirm on for a ready proposal with a run, and calls the run only on a press (Task 10)", () => {
    const built = plan(RESOLVING, { leftOutUnits: BLOCKED_UNITS });
    const issues = validateProposal(importProposal(built, { manifest: MANIFEST, accountId: 4471, sources: [], notRead: [] }), { readOnly: false });
    const onConfirm = vi.fn();
    const map = {
      format: { name: "schemeserve-assist-import-map", version: 1 } as const,
      bundleId: MANIFEST.bundleId,
      environment: "dev" as const,
      entries: [{ key: keyOf("insurer", 9), idKind: "insurer" as const, sourceId: 9, name: "Calder Re", targetId: 2009, how: "created" as const }],
    };
    const view = (status: "idle" | "running") => ({ state: { status }, map, saved: true, onConfirm, onDownload: vi.fn(), missing: [], onRecreate: vi.fn() });
    const { rerender } = render(<ImportProposal plan={built} issues={issues} environment="dev" targetInsurers={TARGET.insurers} edits={NO_EDITS} onEdit={vi.fn()} run={view("idle")} />);
    const confirm = screen.getByRole("button", { name: /^Confirm/ }) as HTMLButtonElement;
    expect(confirm.disabled).toBe(false);
    expect(onConfirm).not.toHaveBeenCalled();
    expect(screen.getByText(/Confirm continues from it and creates nothing again/)).toBeTruthy();
    // Task 14: Confirm writes the templates too, and no note says that templates have no step. Slice 12 Task 10b: the text
    // lists the kinds of the included steps only. Publish is off.
    expect(screen.getByText(/Confirm writes to dev: insurers, the scheme, lookups, endorsements, templates, the question set and the rules, in the order of the steps/)).toBeTruthy();
    expect(screen.queryByText(/Templates have no step/)).toBeNull();
    fireEvent.click(confirm);
    expect(onConfirm).toHaveBeenCalledTimes(1);
    rerender(<ImportProposal plan={built} issues={issues} environment="dev" targetInsurers={TARGET.insurers} edits={NO_EDITS} onEdit={vi.fn()} run={view("running")} />);
    expect((screen.getByRole("button", { name: /^Confirm/ }) as HTMLButtonElement).disabled).toBe(true);
  });

  // Slice 12 Task 9: after a run with rating files, the person downloads the files and the list in one zip.
  it("offers the download of the rating files after a run that built them, with the upload note", () => {
    const built = plan(RESOLVING, { leftOutUnits: BLOCKED_UNITS });
    const issues = validateProposal(importProposal(built, { manifest: MANIFEST, accountId: 4471, sources: [], notRead: [] }), { readOnly: false });
    const onDownloadRatingFiles = vi.fn();
    const finished = { status: "finished" as const, run: { result: { steps: [], readBack: [], sideEffects: [] }, loadAgain: false } };
    const run = { state: finished, map: undefined, saved: true, onConfirm: vi.fn(), onDownload: vi.fn(), missing: [], onRecreate: vi.fn() };
    const { rerender } = render(<ImportProposal plan={built} issues={issues} environment="dev" targetInsurers={TARGET.insurers} edits={NO_EDITS} onEdit={vi.fn()} run={run} />);
    expect(screen.queryByRole("button", { name: IMPORT_PROPOSAL_TEXT.ratingFiles })).toBeNull();
    rerender(
      <ImportProposal plan={built} issues={issues} environment="dev" targetInsurers={TARGET.insurers} edits={NO_EDITS} onEdit={vi.fn()} run={{ ...run, ratingFiles: { files: 2, parts: [{ name: "synth-1.csv", bytes: new TextEncoder().encode("A,B\n1,2") }] }, onDownloadRatingFiles }} />,
    );
    expect(screen.getByText(IMPORT_PROPOSAL_TEXT.ratingFilesNote(2, "dev"))).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: IMPORT_PROPOSAL_TEXT.ratingFiles }));
    expect(onDownloadRatingFiles).toHaveBeenCalledTimes(1);
    // Slice 19 Task 26: each rating file opens in the viewer.
    fireEvent.click(screen.getByRole("button", { name: "View" }));
    expect(within(screen.getByRole("dialog", { name: "synth-1.csv" })).getByRole("table").textContent).toContain("12");
  });

  // Slice 12 Task 10d: the ratings step gives one line for each rating, so each line of a step message shows apart.
  it("shows each line of a step message on its own", () => {
    const built = plan(RESOLVING, { leftOutUnits: BLOCKED_UNITS });
    const issues = validateProposal(importProposal(built, { manifest: MANIFEST, accountId: 4471, sources: [], notRead: [] }), { readOnly: false });
    const steps = [{ n: 1, state: "failed" as const, message: "Line one of the step.\nLine two of the step." }];
    const finished = { status: "finished" as const, run: { result: { steps, readBack: [], sideEffects: [] }, loadAgain: false } };
    const run = { state: finished, map: undefined, saved: true, onConfirm: vi.fn(), onDownload: vi.fn(), missing: [], onRecreate: vi.fn() };
    render(<ImportProposal plan={built} issues={issues} environment="dev" targetInsurers={TARGET.insurers} edits={NO_EDITS} onEdit={vi.fn()} run={run} />);
    const result = within(screen.getByRole("listitem", { name: "Result of step 1" }));
    expect(result.getByText("Line one of the step.")).toBeTruthy();
    expect(result.getByText("Line two of the step.")).toBeTruthy();
  });

  it("offers to create a missing item again, behind its own Confirm (Nic, 2026-11-30)", () => {
    const built = plan(RESOLVING, { leftOutUnits: BLOCKED_UNITS });
    const issues = validateProposal(importProposal(built, { manifest: MANIFEST, accountId: 4471, sources: [], notRead: [] }), { readOnly: false });
    const onRecreate = vi.fn();
    const missing = [{ key: keyOf("insurer", 9), label: "insurer Calder Re", targetId: 2009, n: 1 }];
    render(
      <ImportProposal
        plan={built}
        issues={issues}
        environment="dev"
        targetInsurers={TARGET.insurers}
        edits={NO_EDITS}
        onEdit={vi.fn()}
        run={{ state: { status: "idle" }, map: undefined, saved: true, onConfirm: vi.fn(), onDownload: vi.fn(), missing, onRecreate }}
      />,
    );
    const group = within(screen.getByRole("list", { name: "Missing on the target" }));
    fireEvent.click(group.getByRole("button", { name: "Create insurer Calder Re again" }));
    expect(onRecreate).not.toHaveBeenCalled();
    fireEvent.click(group.getByRole("button", { name: "Confirm: create insurer Calder Re on dev" }));
    expect(onRecreate).toHaveBeenCalledWith(keyOf("insurer", 9));
  });

  // Slice 13 Task 4: the Confirm buttons of the import do not use ConfirmBox, so each one needs the live text itself.
  it("shows the live text with each Confirm that writes on live, and with none on dev", () => {
    const built = plan(RESOLVING, { leftOutUnits: BLOCKED_UNITS });
    const missing = [{ key: keyOf("insurer", 9), label: "insurer Calder Re", targetId: 2009, n: 1 }];
    const run = { state: { status: "idle" as const }, map: undefined, saved: true, onConfirm: vi.fn(), onDownload: vi.fn(), missing, onRecreate: vi.fn() };
    const show = (environment: "dev" | "live") => {
      render(<ImportProposal plan={built} issues={[]} environment={environment} targetInsurers={TARGET.insurers} edits={NO_EDITS} onEdit={vi.fn()} run={run} />);
      fireEvent.click(screen.getByRole("button", { name: "Create insurer Calder Re again" }));
    };
    const described = (name: string | RegExp) =>
      (screen.getByRole("button", { name }).getAttribute("aria-describedby") ?? "").split(" ").map((id) => document.getElementById(id)?.textContent);
    show("live");
    expect(described(/^Confirm \d+ steps on live$/)).toContain(liveNote("live"));
    expect(described("Confirm: create insurer Calder Re on live")).toContain(liveNote("live"));
    cleanup();
    show("dev");
    expect(screen.queryByText(liveNote("live") as string)).toBeNull();
  });

  it("offers to start a new import map, behind its own Confirm (re-review 2)", () => {
    const built = plan(RESOLVING, { leftOutUnits: BLOCKED_UNITS });
    const issues = validateProposal(importProposal(built, { manifest: MANIFEST, accountId: 4471, sources: [], notRead: [] }), { readOnly: false });
    const onForget = vi.fn();
    const map = {
      format: { name: "schemeserve-assist-import-map", version: 1 } as const,
      bundleId: MANIFEST.bundleId,
      environment: "dev" as const,
      entries: [{ key: keyOf("insurer", 9), idKind: "insurer" as const, sourceId: 9, name: "Calder Re", targetId: 2009, how: "created" as const }],
    };
    render(
      <ImportProposal
        plan={built}
        issues={issues}
        environment="dev"
        targetInsurers={TARGET.insurers}
        edits={NO_EDITS}
        onEdit={vi.fn()}
        run={{ state: { status: "idle" }, map, saved: true, onConfirm: vi.fn(), onDownload: vi.fn(), missing: [], onRecreate: vi.fn(), onForget }}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Start a new import map" }));
    expect(onForget).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Confirm: forget this import map in this browser" }));
    expect(onForget).toHaveBeenCalledTimes(1);
  });

  it("keeps Confirm off for a blocked proposal with a run", () => {
    const built = plan();
    const issues = validateProposal(importProposal(built, { manifest: MANIFEST, accountId: 4471, sources: [], notRead: [] }), { readOnly: false });
    render(<ImportProposal plan={built} issues={issues} environment="dev" targetInsurers={TARGET.insurers} edits={NO_EDITS} onEdit={vi.fn()} run={{ state: { status: "idle" }, map: undefined, saved: true, onConfirm: vi.fn(), onDownload: vi.fn(), missing: [], onRecreate: vi.fn() }} />);
    expect((screen.getByRole("button", { name: /^Confirm/ }) as HTMLButtonElement).disabled).toBe(true);
  });

  it("lists each step with its count, its dependencies, and a control to leave it out", () => {
    const onEdit = renderProposal(plan(RESOLVING, { leftOutUnits: BLOCKED_UNITS }), { ...NO_EDITS, leftOutUnits: BLOCKED_UNITS });
    const steps = within(screen.getByRole("list", { name: "Steps" }));
    const rules = within(steps.getByRole("listitem", { name: "Step 10" }));
    expect(rules.getByText("Create 3 rules from rules-1.json")).toBeTruthy();
    expect(rules.getByText(/depends on steps 1, 2, 3, 6 and 8/)).toBeTruthy();
    fireEvent.click(rules.getByRole("checkbox", { name: "Include step 10" }));
    expect(onEdit).toHaveBeenCalledWith(expect.objectContaining({ leftOutSteps: ["rules:rules-1.json"] }));
  });

  it("lets the person rename the scheme, remove an insurer, add an insurer, and turn Publish on", () => {
    const onEdit = renderProposal(plan(RESOLVING, { leftOutUnits: BLOCKED_UNITS }), { ...NO_EDITS, leftOutUnits: BLOCKED_UNITS });
    fireEvent.change(screen.getByLabelText("Name of the new scheme"), { target: { value: "Synth Home 2027" } });
    expect(onEdit).toHaveBeenLastCalledWith(expect.objectContaining({ schemeName: "Synth Home 2027" }));
    fireEvent.click(screen.getByRole("button", { name: "Remove Calder Re" }));
    expect(onEdit).toHaveBeenLastCalledWith(expect.objectContaining({ removedInsurers: [keyOf("insurer", 9)] }));
    fireEvent.change(screen.getByLabelText("Add an insurer of dev"), { target: { value: String(TARGET.insurers[1].id) } });
    expect(onEdit).toHaveBeenLastCalledWith(expect.objectContaining({ addedInsurers: [TARGET.insurers[1]] }));
    fireEvent.click(screen.getByRole("checkbox", { name: /Publish/ }));
    expect(onEdit).toHaveBeenLastCalledWith(expect.objectContaining({ publish: true }));
  });

  it("lists the units left out with the reason, and the references broken on the source too", () => {
    renderProposal(plan(RESOLVING, { leftOutUnits: BLOCKED_UNITS }), { ...NO_EDITS, leftOutUnits: BLOCKED_UNITS });
    const left = within(screen.getByRole("list", { name: "Units left out" }));
    expect(left.getByText(/Page Flood/)).toBeTruthy();
    // Rule 45 only. Page Documents and rule 46 need template 31, which the template step now creates (Task 14).
    expect(left.getAllByRole("button", { name: /Put back/ }).length).toBe(1);
    const broken = within(screen.getByRole("list", { name: "References broken on the source too" }));
    expect(broken.getByText(/END8/)).toBeTruthy();
  });

  it("gives every form field an id or a name, and no name twice", () => {
    renderProposal(plan(RESOLVING));
    expect(fieldsWithoutName()).toEqual([]);
    const names = namesOf();
    expect(new Set(names).size).toBe(names.length);
    // Plain characters only, so a label selector of a browser or an extension stays valid.
    expect(names.filter((name) => !/^[A-Za-z0-9_-]+$/.test(name))).toEqual([]);
  });
});

describe("The import panel", () => {
  // The batch files of the fixture, so that the panel reads the records of the bundle.
  function files(): Map<string, Uint8Array> {
    const byUnit = new Map(MANIFEST.units.map((unit) => [unitKeyText(unit), unit.batch]));
    const map = new Map<string, Uint8Array>();
    for (const batch of MANIFEST.batches) {
      const records = RECORDS.filter(({ unit }) => byUnit.get(unitKeyText(unit)) === batch.file);
      map.set(batch.file, encodeBatchFile(MANIFEST.bundleId, batch.file, records));
    }
    return map;
  }

  // Slice 13 Task 4: the proposal follows the session, not the environment.
  it.each([
    ["a cookie session", false],
    ["a read-only session", true],
  ])("in %s on live, gives a Confirm that is blocked: %s", (_name, readOnly) => {
    const state = { status: "checked" as const, files: files(), check: { problems: [], manifest: MANIFEST }, format: undefined, readAt: "2026-11-30T10:00:00Z" };
    const nothing = vi.fn();
    const runner = { state: { status: "idle" }, map: undefined, saved: true, missing: [], show: nothing, readLater: nothing, start: nothing, recreate: nothing, download: nothing, downloadResult: nothing, forget: nothing };
    render(
      <ImportPanel
        environment="live"
        readOnly={readOnly}
        state={state as never}
        onLoad={() => {}}
        mapping={{ status: "ready", mappings: MAPPINGS, target: TARGET, sources: [], notRead: [] }}
        review={reviewOf([...RESOLVING])}
        onMap={() => {}}
        onChoose={() => {}}
        choices={new Map(RESOLVING)}
        accountId={4471}
        settingsReadable
        keptEdits={{ ...NO_EDITS, leftOutUnits: BLOCKED_UNITS }}
        runner={runner as never}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Build the proposal" }));
    expect((screen.getByRole("button", { name: /^Confirm \d+ steps on live$/ }) as HTMLButtonElement).disabled).toBe(readOnly);
    expect(screen.queryByText(/This session is read-only/) !== null).toBe(readOnly);
  });

  it("builds the proposal under the mapping review, says it once in the conversation, and names every form field", () => {
    const onBuilt = vi.fn();
    const state = { status: "checked" as const, files: files(), check: { problems: [], manifest: MANIFEST }, format: undefined, readAt: "2026-11-30T10:00:00Z" };
    render(
      <ImportPanel
        environment="dev"
        readOnly={false}
        state={state as never}
        onLoad={() => {}}
        mapping={{ status: "ready", mappings: MAPPINGS, target: TARGET, sources: [], notRead: [] }}
        review={reviewOf()}
        onMap={() => {}}
        onChoose={() => {}}
        choices={new Map()}
        accountId={4471}
        onBuilt={onBuilt}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Build the proposal" }));
    expect(onBuilt).toHaveBeenCalledOnce();
    const steps = within(screen.getByRole("list", { name: "Steps" }));
    expect(steps.getByText("Create the scheme")).toBeTruthy();
    expect(steps.getByText("Create 3 rules from rules-1.json")).toBeTruthy();
    expect((screen.getByRole("button", { name: /^Confirm/ }) as HTMLButtonElement).disabled).toBe(true);
    expect(fieldsWithoutName()).toEqual([]);
    const names = namesOf();
    expect(new Set(names).size).toBe(names.length);
    // Plain characters only, so a label selector of a browser or an extension stays valid.
    expect(names.filter((name) => !/^[A-Za-z0-9_-]+$/.test(name))).toEqual([]);
  });
});

// The review of Task 8 (2026-11-30).
describe("The import proposal: review fixes", () => {
  it("gives a broken lookup its own note: its units are left out", () => {
    renderProposal(plan(RESOLVING, { leftOutUnits: BLOCKED_UNITS }), { ...NO_EDITS, leftOutUnits: BLOCKED_UNITS });
    const broken = within(screen.getByRole("list", { name: "References broken on the source too" }));
    expect(broken.getByRole("listitem", { name: "Lookup 16" }).textContent).toMatch(/left out/);
    expect(broken.getByRole("listitem", { name: "Endorsement END8" }).textContent).toMatch(/does not block/);
  });

  it("gives the real reason in the conversation line when the proposal is not ready for another reason", () => {
    const text = proposalReply(plan(RESOLVING, { leftOutUnits: BLOCKED_UNITS, schemeName: "" }), "dev");
    expect(text).not.toMatch(/0 units/);
    expect(text).toMatch(/name/);
  });

  it("does not offer the insurer of a removed insurer to add", () => {
    const edits = { ...NO_EDITS, leftOutUnits: BLOCKED_UNITS, removedInsurers: [keyOf("insurer", 7)] };
    renderProposal(plan(RESOLVING, edits), edits);
    const options = [...(screen.getByLabelText("Add an insurer of dev") as HTMLSelectElement).options].map(({ value }) => value);
    expect(options).not.toContain(String(TARGET.insurers[0].id));
    expect(screen.getByRole("button", { name: "Put back Synth Insurer" })).toBeTruthy();
  });
});

describe("The scheme step of the import proposal (Task 10a)", () => {
  it("shows the counts of the fields and settings, and each item that the export left out", () => {
    const manifest = { ...MANIFEST, scheme: SCHEME_10A };
    const review = reviewMappings(buildMappings(manifest, RECORDS, TARGET), new Map(RESOLVING), TARGET);
    renderProposal(buildImportPlan({ manifest, records: RECORDS, review, environment: "dev", targetInsurers: TARGET.insurers, settingsReadable: true, edits: NO_EDITS }));
    const step = within(screen.getByRole("listitem", { name: "Step 2" }));
    expect(step.getByText("10 fields and 3 settings from the source.")).toBeTruthy();
    // Each field and setting with its value, so that the person sees what Confirm sends (review R3). The line of the step
    // gives the count, and one press shows the values (slice 19 Task 9).
    expect(step.getByText("sends 13 values")).toBeTruthy();
    fireEvent.click(step.getByRole("button", { name: "Show the details of step 2" }));
    const values = within(step.getByRole("list", { name: "Fields and settings of the new scheme" }));
    expect(values.getByText("description: \"Synth home cover\"")).toBeTruthy();
    expect(values.getByText("defaultCommissionPercentage: 12.5")).toBeTruthy();
    expect(values.getByText("Setting DaysQuoteValid: \"30\"")).toBeTruthy();
    expect(values.getByText("Setting RatingVersion: null")).toBeTruthy();
    // Shared on the source: the create sends false, and the step says so (Nic, 2026-11-30).
    expect(values.getByText("isSharedScheme: false")).toBeTruthy();
    expect(step.getByText(PLAN_TEXT.shared("dev"))).toBeTruthy();
    expect(PLAN_TEXT.shared("dev")).toMatch(/^Shared on the source\./);
    expect(step.getByText(/^Field schemeSetLiveById left out:/)).toBeTruthy();
    expect(step.getByText(/^Setting FinanceProvider left out:/)).toBeTruthy();
  });

  it("says that an older bundle holds no fields or settings of the source", () => {
    renderProposal(plan(RESOLVING));
    expect(within(screen.getByRole("listitem", { name: "Step 2" })).getByText(PLAN_TEXT.noSchemeSettings)).toBeTruthy();
  });
});

// Slice 7 Task 12: a later batch adds to the scheme that the import map records as created. The proposal names that
// scheme and offers no name or insurer edit, because no step creates the scheme.
describe("The proposal of a later batch", () => {
  it("names the scheme of the import map, with no name field and no insurer edit", () => {
    const built: ImportPlan = { ...plan(RESOLVING, { leftOutUnits: BLOCKED_UNITS }), later: { schemeId: 70002, schemeName: "Synth Home", insurers: [1007] } };
    renderProposal(built);
    expect(screen.getByText("This import adds to the scheme Synth Home (id 70002) on dev, which an earlier run of this bundle created. The import map gives every id of the earlier batches.")).toBeTruthy();
    expect(screen.queryByLabelText("Name of the new scheme")).toBeNull();
    expect(screen.queryByRole("list", { name: "Insurers of the new scheme" })).toBeNull();
  });

  it("says in the conversation that Confirm adds to the scheme of the import map", () => {
    const built: ImportPlan = { ...plan(RESOLVING, { leftOutUnits: BLOCKED_UNITS }), later: { schemeId: 70002, schemeName: "Synth Home", insurers: [1007] } };
    expect(built.ready).toBe(true);
    expect(proposalReply(built, "dev")).toMatch(/Your Confirm adds the loaded batches to scheme 70002, which an earlier run created\. I wrote nothing\.$/);
  });
});

// Review R1 and O2 of Task 12: Build the proposal waits for the person's choice when a batch file is not loaded, and a
// load of an import map file drops the built proposal.
describe("The proposal of a subset", () => {
  function subsetFiles(): Map<string, Uint8Array> {
    const byUnit = new Map(MANIFEST.units.map((unit) => [unitKeyText(unit), unit.batch]));
    const map = new Map<string, Uint8Array>();
    for (const batch of MANIFEST.batches) {
      if (batch.file === "rules-2.json") continue;
      const records = RECORDS.filter(({ unit }) => byUnit.get(unitKeyText(unit)) === batch.file);
      map.set(batch.file, encodeBatchFile(MANIFEST.bundleId, batch.file, records));
    }
    return map;
  }
  const state = { status: "checked" as const, files: subsetFiles(), check: { problems: [], manifest: MANIFEST }, notLoaded: ["rules-2.json"], format: undefined, readAt: "2026-11-30T10:00:00Z" };
  const runner = (mapFile?: { ok: boolean; text: string }) => ({
    state: { status: "idle" as const },
    map: undefined,
    saved: true,
    missing: [],
    mapFile,
    later: undefined,
    show: () => {},
    readLater: async () => {},
    start: async () => undefined,
    recreate: async () => undefined,
    download: () => {},
    downloadResult: () => {},
    forget: () => {},
  });
  const panel = (mapFile?: { ok: boolean; text: string }) => (
    <ImportPanel
      environment="dev"
      readOnly={false}
      state={state as never}
      onLoad={() => {}}
      mapping={{ status: "ready", mappings: MAPPINGS, target: TARGET, sources: [], notRead: [] }}
      review={reviewOf([...RESOLVING])}
      onMap={() => {}}
      onChoose={() => {}}
      choices={new Map()}
      accountId={4471}
      runner={runner(mapFile) as never}
      onLoadMap={() => {}}
    />
  );

  it("keeps Build the proposal off until the person chooses to import only the loaded batches", () => {
    render(panel());
    const build = screen.getByRole("button", { name: "Build the proposal" }) as HTMLButtonElement;
    expect(build.disabled).toBe(true);
    fireEvent.click(screen.getByRole("checkbox", { name: "Import only these batches" }));
    expect((screen.getByRole("button", { name: "Build the proposal" }) as HTMLButtonElement).disabled).toBe(false);
    fireEvent.click(screen.getByRole("button", { name: "Build the proposal" }));
    const steps = within(screen.getByRole("list", { name: "Steps" }));
    expect(steps.queryByText(/rules-2\.json/)).toBeNull();
    expect(screen.getAllByText(/rules-2\.json/).length).toBeGreaterThan(0);
  });

  it("drops the built proposal after a load of an import map file", () => {
    const { rerender } = render(panel());
    fireEvent.click(screen.getByRole("checkbox", { name: "Import only these batches" }));
    fireEvent.click(screen.getByRole("button", { name: "Build the proposal" }));
    expect(screen.getByRole("list", { name: "Steps" })).toBeTruthy();
    rerender(panel({ ok: true, text: "Assist loaded the import map." }));
    expect(screen.queryByRole("list", { name: "Steps" })).toBeNull();
  });
});

// Re-review of Task 12: a failed read of the scheme insurers offers "Read again".
describe("The read of the scheme insurers of a later batch", () => {
  it("shows the reason of a failed read and reads again on Read again", () => {
    const map = addDoneBatch(
      addEntry(emptyImportMap(MANIFEST.bundleId, "dev"), { key: mappingKey("scheme", 501), idKind: "scheme", sourceId: 501, name: "Synth Home", targetId: 70002, how: "created" }),
      { file: "rules-1.json", sha256: "0" },
    );
    const readLater = vi.fn(async () => {});
    const byUnit = new Map(MANIFEST.units.map((unit) => [unitKeyText(unit), unit.batch]));
    const files = new Map(MANIFEST.batches.map((batch) => [batch.file, encodeBatchFile(MANIFEST.bundleId, batch.file, RECORDS.filter(({ unit }) => byUnit.get(unitKeyText(unit)) === batch.file))]));
    const runner = {
      state: { status: "idle" as const },
      map,
      saved: true,
      missing: [],
      mapFile: undefined,
      later: { status: "failed" as const, schemeId: 70002, reason: "Assist could not read scheme 70002 on the target." },
      show: () => {},
      readLater,
      start: async () => undefined,
      recreate: async () => undefined,
      download: () => {},
      downloadResult: () => {},
      forget: () => {},
    };
    render(
      <ImportPanel
        environment="dev"
        readOnly={false}
        state={{ status: "checked", files, check: { problems: [], manifest: MANIFEST }, format: undefined, readAt: "2026-11-30T10:00:00Z" } as never}
        onLoad={() => {}}
        mapping={{ status: "ready", mappings: MAPPINGS, target: TARGET, sources: [], notRead: [] }}
        review={reviewOf([...RESOLVING])}
        onMap={() => {}}
        onChoose={() => {}}
        choices={new Map()}
        accountId={4471}
        runner={runner as never}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Build the proposal" }));
    expect(readLater).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("alert").textContent).toBe("Assist could not read scheme 70002 on the target.");
    fireEvent.click(screen.getByRole("button", { name: "Read again" }));
    expect(readLater).toHaveBeenCalledTimes(2);
    expect(readLater).toHaveBeenLastCalledWith(70002, false);
  });

  it("offers a new import map, not Read again, when the scheme of the map is gone from the target", () => {
    const map = addDoneBatch(
      addEntry(emptyImportMap(MANIFEST.bundleId, "dev"), { key: mappingKey("scheme", 501), idKind: "scheme", sourceId: 501, name: "Synth Home", targetId: 70002, how: "created" }),
      { file: "rules-1.json", sha256: "0" },
    );
    const forget = vi.fn();
    const byUnit = new Map(MANIFEST.units.map((unit) => [unitKeyText(unit), unit.batch]));
    const files = new Map(MANIFEST.batches.map((batch) => [batch.file, encodeBatchFile(MANIFEST.bundleId, batch.file, RECORDS.filter(({ unit }) => byUnit.get(unitKeyText(unit)) === batch.file))]));
    const runner = {
      state: { status: "idle" as const },
      map,
      saved: true,
      missing: [],
      mapFile: undefined,
      later: { status: "failed" as const, schemeId: 70002, gone: true, reason: "Assist could not read scheme 70002 on the target. SchemeServe returned status 404." },
      show: () => {},
      readLater: vi.fn(async () => {}),
      start: async () => undefined,
      recreate: async () => undefined,
      download: () => {},
      downloadResult: () => {},
      forget,
    };
    render(
      <ImportPanel
        environment="dev"
        readOnly={false}
        state={{ status: "checked", files, check: { problems: [], manifest: MANIFEST }, format: undefined, readAt: "2026-11-30T10:00:00Z" } as never}
        onLoad={() => {}}
        mapping={{ status: "ready", mappings: MAPPINGS, target: TARGET, sources: [], notRead: [] }}
        review={reviewOf([...RESOLVING])}
        onMap={() => {}}
        onChoose={() => {}}
        choices={new Map()}
        accountId={4471}
        runner={runner as never}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Build the proposal" }));
    const alert = screen.getByRole("alert");
    expect(alert.textContent).toBe(IMPORT_TEXT.schemeGone(70002, "dev"));
    const row = within(alert.parentElement as HTMLElement);
    expect(row.queryByRole("button", { name: "Read again" })).toBeNull();
    fireEvent.click(row.getByRole("button", { name: "Start a new import map" }));
    expect(forget).not.toHaveBeenCalled();
    fireEvent.click(row.getByRole("button", { name: "Confirm: forget this import map in this browser" }));
    expect(forget).toHaveBeenCalledTimes(1);
    // The built proposal goes, so that the person builds it again with the new import map.
    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.getByRole("button", { name: "Build the proposal" })).toBeTruthy();
  });
});
