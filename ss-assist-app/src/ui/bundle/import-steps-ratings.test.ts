import { unzipSync } from "fflate";
import { describe, expect, it } from "vitest";
import { fakeAccessToken, fakeFetch, json } from "../../../test/fake-fetch";
import { OFFSET, TARGET } from "../../../test/import-plan";
import { TARGET_SCHEME, TARGET_SCHEME_ID } from "../../../test/target-scheme";
import { createApiClient } from "../../client/api";
import { openCookieSession } from "../../client/cookie-session";
import { buildImportPlan, importProposal, NO_EDITS, planUnitKey } from "../../domain/bundle/import-plan";
import { emptyImportMap, type ImportMap } from "../../domain/bundle/import-map";
import { buildMappings, reviewMappings } from "../../domain/bundle/mapping";
import { ratingRecord } from "../../domain/bundle/ratings";
import { riskGroupItems } from "../../domain/bundle/risk-group-map";
import type { BundleRecord, Manifest, ManifestRating } from "../../domain/bundle/types";
import { question, setWithPages, validSet } from "../../../test/question-set-builder";
import { runSteps } from "../../jobs/useConfirm";
import { importRuns } from "./import-steps";
import { RATING_FILES_TEXT, type RatingFiles } from "./rating-files-step";

// Slice 12 Task 9: the ratings step of an import into an existing scheme builds the rating files and makes no write.
// A fake Core on dev holds the target scheme 1501 with insurer 1007 and risk group Buildings (1011). Every target id
// differs from its source id by OFFSET. Every value is synthetic.

type Json = Record<string, unknown>;

const item = (name: string, parameter: string | null, value: string, columnIndex: number): Json => ({ name, parameter, value, columnIndex });

function rating(ratingId: number, riskGroupId: number, recordType: string): { record: BundleRecord; entry: ManifestRating } {
  const raw = {
    ratingId,
    isMainRiskGroup: riskGroupId === 0,
    schemeId: 501,
    insurerId: 7,
    riskGroupId,
    recordType,
    effectiveFromDate: "2026-01-01T00:00:00",
    tables: [{ runIndex: 0, rows: [{ conditions: [item("Answer", "Town", "A", 0)], actions: [item("SetRate", "Basic_11", "1.5", 1)] }] }],
  };
  const result = ratingRecord(raw, new Set([11]), "2026-12-18T10:00:00.000Z");
  if (!result.ok) throw new Error("expected a rating record");
  return result;
}

const R1 = rating(6101, 11, "First Premium");
const R2 = rating(6102, 0, "Renewal");
const RECORDS = [R1.record, R2.record];

const MANIFEST: Manifest = {
  format: { name: "schemeserve-assist-bundle", version: 1 },
  bundleId: "b-ratings-1",
  source: { environment: "labs", schemeId: 501, schemeName: "Synth Home", questionSetVersion: "saved", readAt: "2026-12-18T10:00:00Z" },
  scheme: {
    primaryCategory: { sourceId: 4, name: "Synth Category" },
    insurers: [{ sourceId: 7, name: "Synth Insurer", prefix: "SYN", policyRefPrefix: "SYNP", fullname: "Synth Insurer Limited", regulator: null, tradeDeclaration: null }],
  },
  cut: { kinds: ["ratings"], riskGroups: [], insurers: [] },
  units: RECORDS.map(({ unit }) => ({ ...unit, batch: "ratings-1.json" })),
  batches: [{ file: "ratings-1.json", kinds: [], unitCount: 2, bytes: 1, sha256: "a".repeat(64), dependsOn: [] }],
  references: [
    { kind: "insurer", sourceId: 7, name: "Synth Insurer", held: true },
    { kind: "risk-group", sourceId: 11, name: "Buildings", held: false },
  ],
  unmoved: [],
  ratings: [R1.entry, R2.entry],
};

// The saved set of the target scheme, as Core reads it.
const SAVED_SET = { ...setWithPages([question("Town")]), schemeId: TARGET_SCHEME_ID, riskGroups: [{ ...validSet().riskGroups[0], id: 11 + OFFSET, name: "Buildings" }] };

function fakeCore() {
  const fake = fakeFetch(async (url, init) => {
    const { pathname } = new URL(url);
    if ((init.method ?? "GET") !== "GET") return json(404, {});
    if (pathname === `/schemes/${TARGET_SCHEME_ID}`) return json(200, { schemeId: TARGET_SCHEME_ID, name: "Synth Home Dev", insurers: [7 + OFFSET] });
    if (pathname === `/questionsets/scheme/${TARGET_SCHEME_ID}/saved`) return json(200, SAVED_SET);
    return json(404, {});
  });
  const opened = openCookieSession({ cookie: `ss_access=${fakeAccessToken()}`, hostname: "acme.dev.schemeserve.com" });
  if (!opened.ok) throw new Error("no session");
  return { api: createApiClient(opened.session, { fetch: fake.fetch }), calls: fake.calls };
}

function setup(leftOutUnits: string[] = [], map?: ImportMap) {
  const target = { ...TARGET, riskGroups: riskGroupItems(TARGET_SCHEME) };
  const review = reviewMappings(buildMappings(MANIFEST, RECORDS, target), new Map(), target);
  const plan = buildImportPlan({
    manifest: MANIFEST,
    records: RECORDS,
    review,
    environment: "dev",
    targetInsurers: TARGET.insurers,
    settingsReadable: true,
    edits: { ...NO_EDITS, leftOutUnits },
    targetScheme: TARGET_SCHEME,
    ...(map ? { map } : {}),
  });
  const proposal = importProposal(plan, { manifest: MANIFEST, accountId: 4471, sources: [], notRead: [] });
  return { plan, proposal, review };
}

async function run(built: ReturnType<typeof setup>, start?: ImportMap) {
  const core = fakeCore();
  const files: RatingFiles[] = [];
  let saved: ImportMap = start ?? emptyImportMap(MANIFEST.bundleId, "dev");
  const runs = importRuns({
    readOnly: false,
    writes: core.api,
    reads: core.api,
    plan: built.plan,
    manifest: MANIFEST,
    records: RECORDS,
    review: built.review,
    target: { insurers: TARGET.insurers, lookups: TARGET.lookups },
    map: saved,
    onMap: (next) => {
      saved = next;
      return true;
    },
    onRatingFiles: (next) => files.push(next),
    settingsReadable: true,
  });
  if (!runs.ok) throw new Error(runs.reason);
  const { result } = await runSteps(built.proposal.change.steps, runs.runs, (step) => step.included);
  return { result, files, calls: core.calls, map: runs.map() };
}

describe("importRuns: the rating files of an existing scheme", () => {
  it("builds a file for each mapped rating with the risk group ids of the target set, and sends no request to /ratings", async () => {
    const built = setup();
    expect(built.plan.ready).toBe(true);
    const { result, files, calls } = await run(built);
    const step = result.steps.find(({ n }) => n === built.plan.steps.find(({ kind }) => kind === "ratings")?.n);
    expect(step?.state).toBe("done");
    expect(step?.message).toContain(RATING_FILES_TEXT.done(2, "dev"));
    expect(files).toHaveLength(1);
    const zip = unzipSync(files[0].bytes);
    expect(Object.keys(zip)).toEqual([
      `rating-scheme${TARGET_SCHEME_ID}-insurer${7 + OFFSET}-riskgroup${11 + OFFSET}-first-premium-2026-01-01.csv`,
      `rating-scheme${TARGET_SCHEME_ID}-insurer${7 + OFFSET}-riskgroup0-renewal-2026-01-01.csv`,
      RATING_FILES_TEXT.listName,
    ]);
    expect(new TextDecoder().decode(zip[Object.keys(zip)[0]])).toContain(`"SetRate:Basic_${11 + OFFSET}"`);
    expect(calls.map(({ url }) => new URL(url).pathname).filter((path) => path.startsWith("/ratings"))).toEqual([]);
    expect(calls.filter(({ init }) => (init.method ?? "GET") !== "GET")).toEqual([]);
  });

  it("names a rating that the person left out, and builds no file for it", async () => {
    const left = planUnitKey({ kind: "rating", sourceId: 6102 });
    const built = setup([left]);
    const { result, files } = await run(built);
    const step = result.steps.find(({ n }) => n === built.plan.steps.find(({ kind }) => kind === "ratings")?.n);
    expect(step?.state).toBe("done");
    expect(step?.message).toContain(RATING_FILES_TEXT.done(1, "dev"));
    expect(step?.message).toMatch(/Rating 6102 has no file, because it is left out/);
    expect(files[0].files).toBe(1);
  });

  // Review R1: the import map does not record the ratings batch as done, so a second run gives the files again.
  it("gives the zip again on a second run with the import map of the first run", async () => {
    const built = setup();
    const first = await run(built);
    expect(first.files).toHaveLength(1);
    expect(first.map.batches ?? []).toEqual([]);
    const again = setup([], first.map);
    expect(again.plan.steps.find(({ kind }) => kind === "ratings")?.included).toBe(true);
    const second = await run(again, first.map);
    expect(second.files).toHaveLength(1);
    expect(second.files[0].files).toBe(2);
  });
});
