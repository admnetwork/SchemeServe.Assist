// @vitest-environment jsdom
import { cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import type { ReviewedMapping } from "../../domain/bundle/mapping";
import { MappingReview } from "./MappingReview";

// Slice 7 Task 7: the review names each rule and question that uses a lookup (Nic, 2026-11-29). A long list shows its
// first items in the row and the rest in a closed list. Synthetic data only.

afterEach(cleanup);

function lookupRow(useCount: number): ReviewedMapping {
  return {
    key: "lookup-14",
    idKind: "lookup",
    sourceId: 14,
    name: "Synth Flood",
    state: "create",
    byName: "unresolved",
    candidates: [],
    held: false,
    referenceOnly: { columns: [{ position: 0, name: "Postcode", dataType: "NVarChar" }], rowCount: 400000 },
    create: { kind: "empty-lookup", columns: [{ position: 0, name: "Postcode", dataType: "NVarChar" }] },
    choice: { kind: "create" },
    chosen: true,
    problems: [],
    uses: Array.from({ length: useCount }, (_value, index) => ({ unit: { kind: "rule" as const, sourceId: index + 1 }, label: `Rule ${index + 1}` })),
  };
}

describe("The uses of a mapping", () => {
  it("names every use of a lookup created empty, with more than 10 uses", () => {
    render(
      <MappingReview
        schemeName="Synth Home"
        sourceEnvironment="labs"
        environment="dev"
        review={{ mappings: [lookupRow(13)], counts: { matched: 0, choice: 0, create: 1, unresolved: 0, broken: 0 } }}
        insurers={[]}
        lookups={[]}
        onChoose={() => {}}
      />,
    );
    const row = within(screen.getByRole("listitem", { name: "Lookup Synth Flood" }));
    expect(row.getByText(/Created empty/)).toBeTruthy();
    for (let index = 1; index <= 13; index += 1) expect(row.getAllByText(new RegExp(`\\bRule ${index}\\b`)).length).toBeGreaterThan(0);
    const more = within(row.getByRole("group", { name: "3 more uses" }));
    expect(more.getAllByRole("listitem").map((item) => item.textContent)).toEqual(["Rule 11", "Rule 12", "Rule 13"]);
  });

  it("offers Create it empty for a held lookup with columns, and sends the choice with empty", () => {
    const chosen: unknown[] = [];
    const { chosen: _chosen, ...row } = lookupRow(1);
    const held: ReviewedMapping = {
      ...row,
      held: true,
      referenceOnly: undefined,
      columns: [{ position: 0, name: "Postcode", dataType: "NVarChar" }],
      create: { kind: "lookup" },
      choice: undefined,
    };
    render(
      <MappingReview
        schemeName="Synth Home"
        sourceEnvironment="labs"
        environment="dev"
        review={{ mappings: [held], counts: { matched: 0, choice: 0, create: 1, unresolved: 0, broken: 0 } }}
        insurers={[]}
        lookups={[]}
        onChoose={(key, choice) => chosen.push([key, choice])}
      />,
    );
    within(screen.getByRole("listitem", { name: "Lookup Synth Flood" })).getByRole("button", { name: "Create it empty, with its columns" }).click();
    expect(chosen).toEqual([["lookup-14", { kind: "create", empty: true }]]);
  });
});
