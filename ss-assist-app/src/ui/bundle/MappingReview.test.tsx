// @vitest-environment jsdom
import { cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { BUILT_SCHEME, builtBundle } from "../../../test/built-bundle";
import { TARGET } from "../../../test/import-plan";
import { buildMappings, reviewMappings, type ReviewedMapping } from "../../domain/bundle/mapping";
import { reusedLookupText } from "../../jobs/import/words";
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
    within(screen.getByRole("listitem", { name: "Lookup Synth Flood" })).getByRole("button", { name: "Create it empty instead (no rows)" }).click();
    expect(chosen).toEqual([["lookup-14", { kind: "create", empty: true }]]);
  });
});

// Slice 7 Task 17: the person read the empty button as the create action. The row names the full create, and after an
// empty create it offers the full create again. Synthetic data only.
describe("The create of a held lookup", () => {
  const columns = [{ position: 0, name: "Postcode", dataType: "NVarChar" }];
  function heldRow(overrides: Partial<ReviewedMapping> = {}): ReviewedMapping {
    return {
      key: "lookup-40",
      idKind: "lookup",
      sourceId: 40,
      name: "Synth New",
      state: "create",
      byName: "create",
      candidates: [],
      held: true,
      columns,
      rowCount: 5,
      reason: "No lookup with this name on dev. The import creates it with its 5 rows.",
      create: { kind: "lookup" },
      problems: [],
      uses: [],
      ...overrides,
    };
  }
  function renderRow(mapping: ReviewedMapping, chosen: unknown[] = []) {
    render(
      <MappingReview
        schemeName="Synth Home"
        sourceEnvironment="labs"
        environment="dev"
        review={{ mappings: [mapping], counts: { matched: 0, choice: 0, create: 1, unresolved: 0, broken: 0 } }}
        insurers={[]}
        lookups={[]}
        onChoose={(key, choice) => chosen.push([key, choice])}
      />,
    );
    return within(screen.getByRole("listitem", { name: "Lookup Synth New" }));
  }

  it("says that the import creates it with its rows, and names the empty create as the other choice", () => {
    const row = renderRow(heldRow());
    expect(row.getByText("No lookup with this name on dev. The import creates it with its 5 rows.")).toBeTruthy();
    expect(row.getByRole("button", { name: "Create it empty instead (no rows)" })).toBeTruthy();
    expect(row.queryByRole("button", { name: "Create it empty, with its columns" })).toBeNull();
    expect(row.queryByRole("button", { name: "Create it from the bundle" })).toBeNull();
  });

  it("offers Create it from the bundle after an empty create, and sends the full create", () => {
    const chosen: unknown[] = [];
    const row = renderRow(heldRow({ create: { kind: "empty-lookup", columns }, choice: { kind: "create", empty: true }, chosen: true }), chosen);
    expect(row.queryByRole("button", { name: "Create it empty instead (no rows)" })).toBeNull();
    row.getByRole("button", { name: "Create it from the bundle" }).click();
    expect(chosen).toEqual([["lookup-40", { kind: "create" }]]);
  });

  it("says that the import creates it with its rows after a click on Create it from the bundle", () => {
    const row = renderRow(heldRow({ byName: "matched", choice: { kind: "create" }, chosen: true }));
    expect(row.getByText("The import creates it with its 5 rows.")).toBeTruthy();
    expect(row.getByRole("button", { name: "Create it empty instead (no rows)" })).toBeTruthy();
  });

  it("offers no empty create for a held lookup with no rows", () => {
    const row = renderRow(heldRow({ rowCount: 0, reason: "No lookup with this name on dev. The import creates it with its columns and no rows." }));
    expect(row.getByText("No lookup with this name on dev. The import creates it with its columns and no rows.")).toBeTruthy();
    expect(row.queryByRole("button", { name: "Create it empty instead (no rows)" })).toBeNull();
  });

  it("keeps the buttons of a reference-only lookup", () => {
    const { chosen: _chosen, ...reference } = lookupRow(1);
    render(
      <MappingReview
        schemeName="Synth Home"
        sourceEnvironment="labs"
        environment="dev"
        review={{ mappings: [{ ...reference, state: "unresolved", create: undefined, choice: undefined }], counts: { matched: 0, choice: 0, create: 0, unresolved: 1, broken: 0 } }}
        insurers={[]}
        lookups={[]}
        onChoose={() => {}}
      />,
    );
    const row = within(screen.getByRole("listitem", { name: "Lookup Synth Flood" }));
    expect(row.getByRole("button", { name: "Create it empty, with its columns" })).toBeTruthy();
    expect(row.queryByRole("button", { name: "Create it empty instead (no rows)" })).toBeNull();
    expect(row.queryByRole("button", { name: "Create it from the bundle" })).toBeNull();
  });
});

// Slice 11 Task 9: the ids of a built bundle come from no single environment.
describe("The source id of a mapping of a built bundle", () => {
  it("shows with no environment", () => {
    render(
      <MappingReview
        schemeName="Synth Property"
        environment="dev"
        review={{ mappings: [lookupRow(1)], counts: { matched: 0, choice: 0, create: 1, unresolved: 0, broken: 0 } }}
        insurers={[]}
        lookups={[]}
        onChoose={() => {}}
      />,
    );
    expect(within(screen.getByRole("listitem", { name: "Lookup Synth Flood" })).getByText(`source ${String(lookupRow(1).sourceId)}`)).toBeTruthy();
  });

  it("does not show on the scheme row, because the bundle id is not a source scheme id", async () => {
    const { manifest, records } = await builtBundle("b-built-1");
    const review = reviewMappings(buildMappings(manifest, records, TARGET), new Map(), TARGET);
    render(<MappingReview schemeName={BUILT_SCHEME} environment="dev" review={review} insurers={[]} lookups={[]} onChoose={() => {}} />);
    const row = within(screen.getByRole("listitem", { name: `Scheme ${BUILT_SCHEME}` }));
    expect(row.queryByText(/^source /)).toBeNull();
    expect(screen.getByText("source 8103")).toBeTruthy();
  });
});

// Slice 11 Task 15: the import uses a target lookup of the same name and columns again, and does not compare the rows.
describe("A held lookup that the target already has", () => {
  const columns = [{ position: 1, name: "Answer", dataType: "VarChar" }];
  const row = (overrides: Partial<ReviewedMapping>): ReviewedMapping => ({
    key: "lookup-40", idKind: "lookup", sourceId: 40, name: "Synth Trades", state: "matched", byName: "matched", target: { id: 1040, name: "Synth Trades" },
    candidates: [], held: true, columns, rowCount: 3, problems: [], uses: [], ...overrides,
  });
  const show = (mapping: ReviewedMapping, importMapKeys?: ReadonlySet<string>) => {
    render(<MappingReview schemeName="Synth" environment="dev" review={{ mappings: [mapping], counts: { matched: 1, choice: 0, create: 0, unresolved: 0, broken: 0 } }} insurers={[]} lookups={[]} onChoose={() => {}} {...(importMapKeys ? { importMapKeys } : {})} />);
    return within(screen.getByRole("listitem", { name: "Lookup Synth Trades" }));
  };

  it("tells the person that the rows can differ, and how to use the rows of the bundle", () => {
    const text = show(row({})).getByText(reusedLookupText("dev")).textContent;
    expect(text).toContain("did not compare the rows");
    expect(text).toContain('press "Create it from the bundle"');
  });

  it("does not say so for a lookup that the import map of the bundle holds", () => {
    expect(show(row({}), new Set(["lookup-40"])).queryByText(reusedLookupText("dev"))).toBeNull();
  });

  it("says so when the import map holds only other items", () => {
    expect(show(row({}), new Set(["lookup-41"])).getByText(reusedLookupText("dev"))).toBeTruthy();
  });

  it("does not say so for a lookup that the bundle does not hold", () => {
    expect(show(row({ held: false })).queryByText(reusedLookupText("dev"))).toBeNull();
  });
});
