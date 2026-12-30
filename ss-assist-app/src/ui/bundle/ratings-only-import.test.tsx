// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { plan, RESOLVING, TARGET } from "../../../test/import-plan";
import { TARGET_SCHEME, TARGET_SCHEME_ID } from "../../../test/target-scheme";
import type { ImportStep } from "../../domain/bundle/import-plan";
import { encodeBatchFile } from "../../domain/bundle/manifest";
import { buildMappings, reviewMappings } from "../../domain/bundle/mapping";
import { ratingRecord } from "../../domain/bundle/ratings";
import { unitKeyText, type BundleRecord, type Manifest, type ManifestRating } from "../../domain/bundle/types";
import { IMPORT_PROPOSAL_TEXT } from "./ImportProposal";
import { ImportPanel } from "./ImportPanel";
import { RULE_REVIEW_TEXT } from "./RuleMatchReview";
import { TARGET_CHOICE_TEXT } from "./TargetChoice";
import type { TargetRead } from "../../jobs/import/useTargetScheme";

// Slice 12 Task 10b: an import of only ratings into an existing scheme (spec, "What the build found", "Review of a
// ratings-only import"). The bundle holds two ratings of insurer 7: a First Premium rating of risk group 11, and a main
// Renewal rating. The target scheme 1501 has insurer 1007 and risk group Buildings (1011). Every value is synthetic.

afterEach(cleanup);

type Json = Record<string, unknown>;

function rating(ratingId: number, riskGroupId: number, recordType: string): { record: BundleRecord; entry: ManifestRating } {
  const raw = {
    ratingId,
    isMainRiskGroup: riskGroupId === 0,
    schemeId: 501,
    insurerId: 7,
    riskGroupId,
    recordType,
    effectiveFromDate: "2026-01-01T00:00:00",
    tables: [{ runIndex: 0, rows: [{ conditions: [{ name: "Answer", parameter: "Town", value: "A", columnIndex: 0 }], actions: [{ name: "SetValue", parameter: "Zone", value: "2", columnIndex: 1 }] }] }],
  } satisfies Json;
  const result = ratingRecord(raw, new Set([11]), "2026-12-18T10:00:00.000Z");
  if (!result.ok) throw new Error("expected a rating record");
  return result;
}

const RATINGS = [rating(6101, 11, "First Premium"), rating(6102, 0, "Renewal")];
const RECORDS = RATINGS.map(({ record }) => record);
const MANIFEST: Manifest = {
  format: { name: "schemeserve-assist-bundle", version: 1 },
  bundleId: "b-ratings-only",
  source: { environment: "labs", schemeId: 501, schemeName: "Synth Home", questionSetVersion: "saved", readAt: "2026-12-18T10:00:00Z" },
  scheme: {
    primaryCategory: { sourceId: 4, name: "Synth Category" },
    insurers: [{ sourceId: 7, name: "Synth Insurer", prefix: "SYN", policyRefPrefix: "SYNP", fullname: "Synth Insurer Limited", regulator: null, tradeDeclaration: null }],
  },
  cut: { kinds: ["ratings"], riskGroups: [], insurers: [] },
  units: RECORDS.map((record) => ({ ...record.unit, batch: "ratings-1.json" })),
  batches: [{ file: "ratings-1.json", kinds: [], unitCount: RECORDS.length, bytes: 1, sha256: "a".repeat(64), dependsOn: [] }],
  references: [
    { kind: "insurer", sourceId: 7, name: "Synth Insurer", held: true },
    { kind: "risk-group", sourceId: 11, name: "Buildings", held: false },
  ],
  unmoved: [],
  ratings: RATINGS.map(({ entry }) => entry),
};
const MAPPINGS = buildMappings(MANIFEST, RECORDS, TARGET);

function files(): Map<string, Uint8Array> {
  const byUnit = new Map(MANIFEST.units.map((unit) => [unitKeyText(unit), unit.batch]));
  const map = new Map<string, Uint8Array>();
  for (const batch of MANIFEST.batches) map.set(batch.file, encodeBatchFile(MANIFEST.bundleId, batch.file, RECORDS.filter(({ unit }) => byUnit.get(unitKeyText(unit)) === batch.file)));
  return map;
}

const runner = {
  state: { status: "idle" as const },
  map: undefined,
  saved: true,
  missing: [],
  mapFile: undefined,
  later: undefined,
  show: () => {},
  readLater: async () => {},
  start: async () => undefined,
  recreate: async () => undefined,
  download: () => {},
  downloadResult: () => {},
  forget: vi.fn(),
};

function renderExisting() {
  const state = { status: "checked" as const, files: files(), check: { problems: [], manifest: MANIFEST }, format: undefined, readAt: "2026-12-18T10:00:00Z" };
  const read: TargetRead = { status: "ready", schemeId: TARGET_SCHEME_ID, target: TARGET_SCHEME };
  render(
    <ImportPanel
      environment="dev"
      readOnly={false}
      state={state as never}
      onLoad={() => {}}
      mapping={{ status: "ready", mappings: MAPPINGS, target: TARGET, sources: [], notRead: [] }}
      review={reviewMappings(MAPPINGS, new Map(), TARGET)}
      onMap={() => {}}
      onChoose={() => {}}
      choices={new Map()}
      accountId={4471}
      runner={runner as never}
      target={{ search: { status: "idle" }, read, find: vi.fn(async () => {}), readScheme: vi.fn(async () => {}) }}
    />,
  );
  fireEvent.click(screen.getByRole("radio", { name: TARGET_CHOICE_TEXT.existingScheme }));
}

describe("An import of only ratings into an existing scheme", () => {
  it("does not talk about rules in the import-into text, and shows no rule match", () => {
    renderExisting();
    expect(screen.getByText(TARGET_CHOICE_TEXT.existingNoteNoRules)).toBeTruthy();
    expect(screen.queryByText(TARGET_CHOICE_TEXT.existingNote)).toBeNull();
    expect(TARGET_CHOICE_TEXT.existingNoteNoRules).not.toMatch(/rule/);
    // Slice 10 Task 18 can add pages, and the person reads this text before the plan exists.
    for (const note of [TARGET_CHOICE_TEXT.existingNote, TARGET_CHOICE_TEXT.existingNoteNoRules]) {
      expect(note).not.toMatch(/does not change the question set/);
      expect(note).toContain("It changes no page or question that the scheme already has. It adds a page only when the proposal shows it and you confirm. It adds no insurer to the scheme.");
    }
    fireEvent.click(screen.getByRole("button", { name: "Build the proposal" }));
    expect(screen.queryByRole("region", { name: RULE_REVIEW_TEXT.title })).toBeNull();
  });

  it("shows the target scheme as matched in the mapping review, with no create row", () => {
    renderExisting();
    const scheme = within(screen.getByRole("list", { name: "Scheme" }));
    expect(scheme.getByText("Matched")).toBeTruthy();
    expect(scheme.queryByText("Create")).toBeNull();
    expect(scheme.queryByText(/creates a new scheme/)).toBeNull();
    expect(scheme.getByText(`dev ${TARGET_SCHEME_ID}`)).toBeTruthy();
    expect(screen.queryByRole("list", { name: "Set by SchemeServe on create" })).toBeNull();
  });

  it("lists only the ratings in the Confirm text, with no time for rules, and counts the routes of the ratings in the ready text", () => {
    renderExisting();
    fireEvent.click(screen.getByRole("button", { name: "Build the proposal" }));
    const confirm = screen.getByText(/^Confirm writes to dev/);
    expect(confirm.textContent).toMatch(/the ratings/);
    expect(confirm.textContent).not.toMatch(/rules|insurers|endorsements|question set|minutes/);
    const banner = screen.getByText(/^Ready\./);
    expect(banner.textContent).toContain(IMPORT_PROPOSAL_TEXT.ratingsReady({ post: 1, files: 1, notMoved: 0, blocked: 0, pending: 0 }));
  });
});

describe("The ready text of a plan with ratings", () => {
  it("counts the blocked ratings apart, as the ratings review does, and names the states that Confirm does not move", () => {
    expect(IMPORT_PROPOSAL_TEXT.ratingsReady({ post: 1, files: 2, notMoved: 3, blocked: 4, pending: 0 })).toBe(
      'Ratings: 1 to post, 2 in the rating files, 3 not moved, 4 blocked. Confirm does not move the ratings that show "not moved" or "blocked".',
    );
    expect(IMPORT_PROPOSAL_TEXT.ratingsReady({ post: 1, files: 2, notMoved: 0, blocked: 0, pending: 0 })).toBe("Ratings: 1 to post, 2 in the rating files, 0 not moved, 0 blocked.");
  });
});

describe("The Confirm text of the import proposal", () => {
  const step = (n: number, kind: ImportStep["kind"], count: number, included = true): ImportStep =>
    ({ n, key: `${kind}-${n}`, kind, batch: null, title: kind, count, needs: [], open: [], dependsOn: [], included, after: null }) as ImportStep;

  it("lists only the kinds of the included steps, in step order", () => {
    const text = IMPORT_PROPOSAL_TEXT.writes("dev", [step(1, "lookups", 2), step(2, "rules", 30, false), step(3, "ratings", 4)]);
    expect(text).toMatch(/^Confirm writes to dev: lookups and the ratings, in the order of the steps\./);
    expect(text).not.toMatch(/rules|minutes/);
  });

  it("gives the time from the rules of the included steps only", () => {
    const text = IMPORT_PROPOSAL_TEXT.writes("dev", [step(1, "rules", 600), step(2, "rules", 600), step(3, "rules", 5000, false)]);
    expect(text).toMatch(/the rules, in the order of the steps/);
    expect(text).toMatch(/1,200 rules take about 20 minutes/);
  });

  it("keeps the list of a new scheme with rules", () => {
    const built = plan(RESOLVING);
    const text = IMPORT_PROPOSAL_TEXT.writes("dev", built.steps);
    expect(text).toMatch(/the scheme/);
    expect(text).toMatch(/the rules/);
  });
});
