// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { openRow } from "../../../test/review-rows";
import { MANIFEST, OFFSET, RECORDS, TARGET } from "../../../test/import-plan";
import { existingPlan, TARGET_SCHEME } from "../../../test/target-scheme";
import { withEndorsementMatches } from "../../domain/bundle/endorsement-update";
import { importProposal, NO_EDITS, planUnitKey, type ImportEdits, type ImportPlan } from "../../domain/bundle/import-plan";
import { buildMappings, mappingKey, reviewMappings } from "../../domain/bundle/mapping";
import type { TargetScheme } from "../../domain/bundle/target-scheme";
import type { BundleRecord } from "../../domain/bundle/types";
import { validateProposal } from "../../domain/validate-proposal";
import { ImportProposal } from "./ImportProposal";
import { MappingReview } from "./MappingReview";

// Slice 10 Task 9: the proposal shows each matched endorsement, each changed field before and after, and how many
// target rules name it. Update is the person's choice. The mapping review shows the target endorsement with its title
// from the target read. Synthetic data only.

afterEach(cleanup);

const UNIT_21 = planUnitKey({ kind: "endorsement", sourceId: 21 });
const rule = (id: number) => planUnitKey({ kind: "rule", sourceId: id });

const RECORDS_TEXT: BundleRecord[] = RECORDS.map((record) =>
  record.unit.kind === "endorsement"
    ? { ...record, body: { ...(record.body as Record<string, unknown>), title: "New synth title", body: "Synth body", type: "Conditions" } }
    : record,
);

const RULE_ROW = (ruleId: number) => ({
  id: ruleId,
  rule: {
    ruleId,
    schemeId: TARGET_SCHEME.schemeId,
    insurerId: 7 + OFFSET,
    enabled: true,
    priority: 1,
    caseRecordType: null,
    caseRecordStatus: null,
    masterAccountId: 4471,
    conditions: [],
    actions: [{ actionId: 1, actionTypeId: 11, actionTypeName: "Include Endorsement", parameters: [{ parameterValueId: 2, name: "EndorsementValue", value: "END1" }] }],
  },
});

const SCHEME: TargetScheme = {
  ...TARGET_SCHEME,
  endorsements: [{ id: 9021, identifier: "END1", insurerId: 7 + OFFSET, title: "Old synth title", body: "Synth body", type: "Conditions" }],
  rules: [RULE_ROW(90001), RULE_ROW(90002)],
};

function plan(edits: Partial<ImportEdits> = {}): ImportPlan {
  return existingPlan({
    records: RECORDS_TEXT,
    scheme: SCHEME,
    choices: (key) => [
      [key("insurer", 9), { kind: "use", target: { id: 7 + OFFSET, name: "Synth Insurer" } }],
      [key("lookup", 14), { kind: "create" }],
    ],
    edits: { leftOutUnits: [rule(45)], ...edits },
  });
}

function renderProposal(built: ImportPlan, edits: ImportEdits, onEdit: (edits: ImportEdits) => void = () => {}) {
  const issues = validateProposal(importProposal(built, { manifest: MANIFEST, accountId: 4471, sources: [], notRead: [] }), { readOnly: false });
  render(<ImportProposal plan={built} issues={issues} environment="dev" targetInsurers={TARGET.insurers} edits={edits} onEdit={onEdit} />);
}

describe("The proposal: matched endorsements", () => {
  it("shows the matched endorsement, used as it is, with the changed field and the count of target rules", () => {
    const edits = { ...NO_EDITS, leftOutUnits: [rule(45)] };
    renderProposal(plan(), edits);
    const list = within(screen.getByRole("list", { name: "Endorsements on the target scheme" }));
    const row = within(list.getByRole("listitem", { name: "Endorsement END1: Old synth title" }));
    expect(row.getByText(/2 target rules name it/)).toBeTruthy();
    expect(row.getByText(/title: "Old synth title" to "New synth title"/)).toBeTruthy();
    const box = row.getByRole("checkbox", { name: "Update END1 on dev" }) as HTMLInputElement;
    expect(box.checked).toBe(false);
  });

  it("sets the update choice when the person ticks Update", () => {
    const onEdit = vi.fn();
    const edits = { ...NO_EDITS, leftOutUnits: [rule(45)] };
    renderProposal(plan(), edits, onEdit);
    fireEvent.click(screen.getByRole("checkbox", { name: "Update END1 on dev" }));
    expect(onEdit).toHaveBeenCalledWith({ ...edits, endorsementUpdates: [UNIT_21] });
  });

  it("shows the box ticked when the person chose Update", () => {
    const edits = { ...NO_EDITS, leftOutUnits: [rule(45)], endorsementUpdates: [UNIT_21] };
    renderProposal(plan(edits), edits);
    expect((screen.getByRole("checkbox", { name: "Update END1 on dev" }) as HTMLInputElement).checked).toBe(true);
  });
});

describe("The mapping review: a matched endorsement", () => {
  it("shows the target endorsement with its title from the target read", () => {
    const review = withEndorsementMatches(reviewMappings(buildMappings(MANIFEST, RECORDS_TEXT, TARGET), new Map(), TARGET), RECORDS_TEXT, SCHEME);
    render(<MappingReview schemeName="Synth Home" sourceEnvironment="labs" environment="dev" review={review} insurers={TARGET.insurers} lookups={TARGET.lookups} onChoose={() => {}} />);
    expect(review.mappings.find(({ key }) => key === mappingKey("endorsement", 21))?.state).toBe("matched");
    const row = openRow("Endorsement END1: New synth title");
    expect(row.getByText("END1: Old synth title")).toBeTruthy();
  });
});
