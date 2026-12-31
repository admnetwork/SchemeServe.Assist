// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { openLines } from "../../../test/review-rows";
import { keyOf, MANIFEST, OFFSET, RECORDS, TARGET, variantPlan } from "../../../test/import-plan";
import { importProposal, NO_EDITS, type ImportPlan } from "../../domain/bundle/import-plan";
import { buildMappings, reviewMappings, type ReviewedMapping } from "../../domain/bundle/mapping";
import type { BundleRecord } from "../../domain/bundle/types";
import { validateProposal } from "../../domain/validate-proposal";
import { ImportProposal } from "./ImportProposal";
import { MappingReview } from "./MappingReview";

// Slice 10 Task 2: the mapping review and the proposal show each endorsement as "<identifier>: <title>" (James's
// feedback, 2026-12-03). The title comes from the record. Synthetic data only.

afterEach(cleanup);

const TITLE = "Synth flood cover";

function withTitles(records: BundleRecord[], titles: Record<number, string>): BundleRecord[] {
  return records.map((record) =>
    record.unit.kind === "endorsement" && Object.hasOwn(titles, record.unit.sourceId as number)
      ? { ...record, body: { ...(record.body as Record<string, unknown>), title: titles[record.unit.sourceId as number] } }
      : record,
  );
}

function renderReview(mappings: ReviewedMapping[]) {
  const counts = { matched: 0, choice: 0, create: 0, unresolved: 0, broken: 0 };
  for (const { state } of mappings) counts[state] += 1;
  render(
    <MappingReview schemeName="Synth Home" sourceEnvironment="labs" environment="dev" review={{ mappings, counts }} insurers={TARGET.insurers} lookups={TARGET.lookups} onChoose={() => {}} />,
  );
}

function renderProposal(built: ImportPlan) {
  const issues = validateProposal(importProposal(built, { manifest: MANIFEST, accountId: 4471, sources: [], notRead: [] }), { readOnly: false });
  render(<ImportProposal plan={built} issues={issues} environment="dev" targetInsurers={TARGET.insurers} edits={NO_EDITS} onEdit={() => {}} />);
}

describe("The mapping review: the endorsement title", () => {
  it("shows each endorsement to create with its identifier and title, and the identifier only with no title", () => {
    const review = reviewMappings(buildMappings(MANIFEST, withTitles(RECORDS, { 21: TITLE, 22: "" }), TARGET), new Map(), TARGET);
    renderReview(review.mappings.filter(({ idKind }) => idKind === "endorsement"));
    const row = within(screen.getByRole("listitem", { name: "Endorsements to create" }));
    openLines();
    const names = row.getAllByRole("listitem").map((item) => item.textContent);
    expect(names).toEqual([`END1: ${TITLE}`, "END2"]);
  });

  it("shows the source title and the target title of a matched endorsement", () => {
    const matched: ReviewedMapping = {
      key: "endorsement-23",
      idKind: "endorsement",
      sourceId: 23,
      name: "LEI001A",
      title: "Synth source title",
      state: "matched",
      byName: "matched",
      target: { id: 23 + OFFSET, name: "LEI001A", title: "Synth target title" },
      candidates: [],
      held: true,
      problems: [],
      uses: [],
    };
    renderReview([matched]);
    const row = within(screen.getByRole("listitem", { name: "Endorsement LEI001A: Synth source title" }));
    expect(row.getByText("LEI001A: Synth source title")).toBeTruthy();
    expect(row.getByText("LEI001A: Synth target title")).toBeTruthy();
    expect(row.getByText(String(23 + OFFSET))).toBeTruthy();
  });

  it("shows the identifier only for an endorsement with no title", () => {
    const open: ReviewedMapping = {
      key: "endorsement-24",
      idKind: "endorsement",
      sourceId: 24,
      name: "LEI002",
      state: "unresolved",
      byName: "unresolved",
      candidates: [],
      held: false,
      problems: [],
      uses: [],
    };
    renderReview([open]);
    expect(screen.getByRole("listitem", { name: "Endorsement LEI002" })).toBeTruthy();
  });
});

describe("The proposal: the endorsement title", () => {
  it("lists each endorsement of the endorsement step with its identifier and title", () => {
    const built = variantPlan({ records: (records) => withTitles(records, { 21: TITLE }) }, (key) => [[key("insurer", 9), { kind: "create" }]]);
    renderProposal(built);
    const n = built.steps.find(({ kind }) => kind === "endorsements")?.n;
    const row = within(screen.getByRole("listitem", { name: `Step ${n}` }));
    fireEvent.click(row.getByRole("button", { name: `Show the details of step ${n}` }));
    const list = within(row.getByRole("list", { name: `Endorsements of step ${n}` }));
    expect(list.getAllByRole("listitem").map((item) => item.textContent)).toEqual([`END1: ${TITLE}`, "END2: Synth theft cover"]);
  });

  it("names a left-out endorsement with its identifier and title", () => {
    const built = variantPlan(
      { records: (records) => withTitles(records, { 22: "Synth theft cover" }) },
      () => [],
      () => ({ removedInsurers: [keyOf("insurer", 9)] }),
    );
    renderProposal(built);
    const list = within(screen.getByRole("list", { name: "Units left out" }));
    expect(list.getByText("Endorsement END2: Synth theft cover")).toBeTruthy();
  });
});
