import { describe, expect, it } from "vitest";
import { fakeCore, type Row } from "../../../test/fake-core";
import { json } from "../../../test/fake-fetch";
import { TARGET } from "../../../test/import-plan";
import { withSchemeId } from "../../domain/build/rules/record";
import { specItems, specSet } from "../../../test/rating-items";
import { buildRating } from "../../domain/build/ratings/build-rating";
import { builtRatingRecord } from "../../domain/build/ratings/bundle-rating";
import { prepareSet } from "../../domain/build/ratings/prepare-set";
import type { QuestionSet } from "../../domain/question-set/types";
import type { ApiResult } from "../../client/api";
import { newSchemeSet } from "../../domain/build/new-scheme-set";
import { planBatches, DEFAULT_BATCH_LIMITS } from "../../domain/bundle/batch";
import { buildImportPlan, importProposal, NO_EDITS } from "../../domain/bundle/import-plan";
import { emptyImportMap, entryOf, type ImportMap } from "../../domain/bundle/import-map";
import { buildManifest } from "../../domain/bundle/manifest";
import { buildMappings, bundleRecords, mappingKey, reviewMappings, type MappingChoice } from "../../domain/bundle/mapping";
import { questionSetRecords, questionSetReferences } from "../../domain/bundle/question-set";
import { ratingRecord } from "../../domain/bundle/ratings";
import type { BundleRecord, BundleScheme, ManifestRating } from "../../domain/bundle/types";
import { runSteps } from "../useConfirm";
import { importRuns } from "./import-steps";

// Slice 12 Task 16, the proof that comes before the code. A built set has no risk group id from SchemeServe. This test
// gives each risk group an id that Assist makes up, as a source id. It then runs the real import into a new scheme:
// the save, the publish, the read of the risk group records, and the rating post. Core makes the risk group records at
// Publish, by name (QuestionSetsApi/DAL/QuestionSetsData.cs:478-493), and the save gives them no id. The fake Core does
// the same. The rating must then hold the ids of the records, and no made-up id. Every value is synthetic.

const MAIN = 900_000_001;
const BUILDINGS = 900_000_002;
const INSURER = 900_000_101;
const RATING = 900_000_201;
const TARGET_INSURER = 1050;
const MADE_UP = /9000001\d\d|9000002\d\d|90000000\d/;

const item = (name: string, parameter: string | null, value: string, columnIndex: number) => ({ name, parameter, value, columnIndex });

function builtSet() {
  const set = newSchemeSet();
  const [main] = set.riskGroups;
  return { ...set, riskGroups: [{ ...main, id: MAIN, defaultInsurer: INSURER }, { ...main, id: BUILDINGS, name: "Buildings", position: 1, defaultInsurer: INSURER }] };
}

type Source = { set: QuestionSet; groupIds: number[]; rating: { record: BundleRecord; entry: ManifestRating } };

function handMade(): Source {
  const rating = ratingRecord(
    {
      ratingId: RATING,
      isMainRiskGroup: true,
      schemeId: 0,
      insurerId: INSURER,
      riskGroupId: 0,
      recordType: "First Premium",
      tables: [
        {
          runIndex: 0,
          rows: [{ conditions: [], actions: [item("SetRate", `CommissionFromInsurer_${BUILDINGS}`, "25", 0), item("SetRiskGroupMinNet", String(BUILDINGS), "50", 1), item("SetFee", "PolicyFee", `[Basic_${BUILDINGS}_Result]`, 2)] }],
        },
      ],
    },
    new Set([MAIN, BUILDINGS]),
    "2026-12-30T10:00:00.000Z",
  );
  if (!rating.ok) throw new Error("no rating record");
  // A built bundle names its scheme by its bundle id (bundle/origin.ts), as each built rule does.
  return { set: builtSet(), groupIds: [MAIN, BUILDINGS], rating: { record: withSchemeId(rating.record, "b-built-ratings"), entry: rating.entry } };
}

// The set and the rating as the build makes them from the rating items (Tasks 16 and 17).
function fromItems(): Source {
  const spec = specItems();
  const prepared = prepareSet(specSet(), spec);
  if (!prepared.ok) throw new Error(prepared.reason);
  const built = buildRating(spec, prepared.prepared, { iptRate: "12" });
  if (!built.ok) throw new Error(built.reasons.join(" "));
  const rating = builtRatingRecord(built.built.body, prepared.prepared, { bundleId: "b-built-ratings", builtAt: "2026-12-30T10:00:00.000Z" });
  if (!rating.ok) throw new Error("no rating record");
  return { set: prepared.prepared.set, groupIds: prepared.prepared.set.riskGroups.flatMap(({ id }) => id ?? []), rating };
}

async function builtBundle({ set, groupIds, rating }: Source) {
  const { records } = questionSetRecords(set);
  const scheme: BundleScheme = {
    primaryCategory: { sourceId: 4, name: "Synth Category" },
    insurers: [{ sourceId: INSURER, name: "Insurer of this build", prefix: "", policyRefPrefix: "", fullname: "", regulator: null, tradeDeclaration: null }],
    fields: [],
  };
  const batches = planBatches({ bundleId: "b-built-ratings", limits: DEFAULT_BATCH_LIMITS, lookups: [], endorsements: [], questionSet: { records, riskGroups: groupIds }, rules: [], ratings: [rating.record] });
  const result = await buildManifest({
    bundleId: "b-built-ratings",
    origin: { kind: "built", file: "spec.txt", fileKind: "specification", schemeName: "Synth Built", builtAt: "2026-12-30T10:00:00.000Z" },
    scheme,
    cut: { kinds: ["question-set", "ratings"], riskGroups: [], insurers: [] },
    batches,
    references: questionSetReferences([...records, rating.record], scheme),
    unmoved: [],
    ratings: [rating.entry],
  });
  if (!result.ok) throw new Error(JSON.stringify(result.problems));
  return { manifest: result.manifest, records: bundleRecords(new Map(result.files), result.manifest) };
}

function coreWithRatings() {
  const live = new Map<number, Row>();
  const posted: Row[] = [];
  const core = fakeCore((method, path, body) => {
    if (method === "POST" && path === "/ratings/" && body) {
      const id = 60_001 + live.size;
      const tables = (body.tables as { rows: unknown[] }[]).map((table, runIndex) => ({ runIndex, rows: table.rows }));
      posted.push(body);
      live.set(id, { ...body, tables, ratingId: id, isMainRiskGroup: body.riskGroupId === 0 });
      return json(200, live.get(id));
    }
    if (method !== "GET" || !path.startsWith("/ratings/")) return undefined;
    if (path !== "/ratings/") return live.has(Number(path.slice(9))) ? json(200, live.get(Number(path.slice(9)))) : json(404, {});
    if (live.size === 0) return json(200, { skip: 0, size: 100, totalItemCount: 0, items: [] });
    const schemeId = [...live.values()][0].schemeId;
    const main = [...live.keys()].map((ratingId) => ({ ratingId }));
    return json(200, { skip: 0, size: 100, totalItemCount: 1, items: [{ schemeId, recordTypes: { FirstPremium: { main, riskGroups: {} } } }] });
  });
  // Core gives the master account id in each read of a set and of a scheme, and the shared fake does not.
  const reads: typeof core.api = {
    ...core.api,
    get: async <T,>(path: string, ...rest: unknown[]) => {
      const result = await (core.api.get as (path: string, ...rest: unknown[]) => Promise<ApiResult<T>>)(path, ...rest);
      return result.ok && /^\/(questionsets|schemes)\/[^?]/.test(path) ? { ...result, data: { masterAccountId: 4471, ...result.data } } : result;
    },
  };
  return { core, reads, posted };
}

async function runImport(source: Source = handMade()) {
  const { manifest, records } = await builtBundle(source);
  const choices = new Map<string, MappingChoice>([[mappingKey("insurer", INSURER), { kind: "use", target: { id: TARGET_INSURER, name: "Other Re" } }]]);
  const review = reviewMappings(buildMappings(manifest, records, TARGET), choices, TARGET);
  const plan = buildImportPlan({ manifest, records, review, environment: "dev", targetInsurers: TARGET.insurers, settingsReadable: true, edits: { ...NO_EDITS, publish: true } });
  const proposal = importProposal(plan, { manifest, accountId: 4471, sources: [], notRead: [] });
  const { core, reads, posted } = coreWithRatings();
  let map: ImportMap = emptyImportMap(manifest.bundleId, "dev");
  const runs = importRuns({
    readOnly: false,
    writes: core.api,
    reads,
    plan,
    manifest,
    records,
    review,
    target: TARGET,
    map,
    onMap: (next) => {
      map = next;
      return true;
    },
    settingsReadable: true,
    accountId: 4471,
  });
  if (!runs.ok) throw new Error(runs.reason);
  const { result } = await runSteps(proposal.change.steps, runs.runs, (step) => step.included);
  return { plan, result, core, posted, map: runs.map() };
}

describe("a built bundle with ratings, into a new scheme", () => {
  it("maps the made-up risk group ids to the records that Publish makes, and posts the rating with them", async () => {
    const { plan, result, core, posted, map } = await runImport();
    expect(plan.ready).toBe(true);
    expect(result.steps.filter(({ state }) => state !== "done" && state !== "not run")).toEqual([]);
    const buildings = core.riskGroupRecords.find(({ name }) => name === "Buildings")?.riskGroupId;
    expect(buildings).toBeTypeOf("number");
    expect(entryOf(map, mappingKey("risk-group", BUILDINGS))?.targetId).toBe(buildings);
    expect(posted).toHaveLength(1);
    expect(posted[0]).toMatchObject({ insurerId: TARGET_INSURER, riskGroupId: 0, recordType: "First Premium" });
    const [first] = (posted[0].tables as { rows: { actions: { parameter: string; value: string }[] }[] }[])[0].rows;
    expect(first.actions.map(({ parameter, value }) => [parameter, value])).toEqual([
      [`CommissionFromInsurer_${String(buildings)}`, "25"],
      [String(buildings), "50"],
      ["PolicyFee", `[Basic_${String(buildings)}_Result]`],
    ]);
  });

  it("sends no made-up id in any write, and gives each risk group the chosen insurer as its default insurer", async () => {
    const { core } = await runImport();
    for (const { path, body } of core.posts) expect(JSON.stringify(body), path).not.toMatch(MADE_UP);
    const saves = core.posts.filter(({ path }) => path.startsWith("/questionsets/"));
    const last = saves.filter(({ body }) => Array.isArray(body.riskGroups)).at(-1)?.body.riskGroups as Row[];
    expect(last.map(({ name, defaultInsurer }) => [name, defaultInsurer])).toEqual([["Main", TARGET_INSURER], ["Buildings", TARGET_INSURER]]);
  });

  it("posts the rating that the build makes from the rating items, with the ids of the target only", async () => {
    const { plan, result, core, posted } = await runImport(fromItems());
    expect(plan.ready).toBe(true);
    expect(result.steps.filter(({ state }) => state !== "done")).toEqual([]);
    expect(posted).toHaveLength(1);
    const idOf = (name: string) => core.riskGroupRecords.find((record) => record.name === name)?.riskGroupId as number;
    const text = JSON.stringify(posted[0]);
    for (const name of ["Main", "Buildings", "Contents"]) expect(text).toContain(`"CommissionFromInsurer_${idOf(name)}"`);
    for (const { path, body } of core.posts) expect(JSON.stringify(body), path).not.toMatch(MADE_UP);
    // No name of the rating is missing from the saved set: the plan has no warning about a name.
    expect(plan.ratings?.[0].mapping).not.toHaveProperty("warnings");
  });
});
