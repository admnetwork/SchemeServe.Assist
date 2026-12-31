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
import { buildImportPlan, importProposal, NO_EDITS, PLAN_TEXT, planUnitKey, type ImportEdits } from "../../domain/bundle/import-plan";
import { emptyImportMap, entryOf, type ImportMap } from "../../domain/bundle/import-map";
import { buildManifest } from "../../domain/bundle/manifest";
import { buildMappings, bundleRecords, mappingKey, reviewMappings, type MappingChoice } from "../../domain/bundle/mapping";
import { questionSetRecords, questionSetReferences } from "../../domain/bundle/question-set";
import { ratingRecord } from "../../domain/bundle/ratings";
import type { BundleRecord, BundleScheme, ManifestRating } from "../../domain/bundle/types";
import { garage, garageSet } from "../../../test/rating-fixed";
import { inUse } from "../../domain/build/ratings/choice";
import { kennelSet, kennelSpecOthers } from "../../../test/rating-kennel";
import { builtBundle as bundleOf, builtContent } from "../../domain/build/built-bundle";
import { withParts } from "../../domain/build/built-parts";
import { agreeAmounts } from "../../../test/rating-amounts";
import { changeResult, leaveOut } from "../../domain/build/ratings/edits";
import { exampleCases } from "../../domain/build/ratings/example-cases";
import { ratingsPart } from "../../domain/build/ratings/hand-over-ratings";
import { priceRating } from "../../domain/build/ratings/price";
import { reviewRating, withTax } from "../../domain/build/ratings/review";
import { RATING_SETTINGS } from "../../domain/build/ratings/settings";
import { NO_RATINGS_TEXT } from "../../domain/bundle/origin";
import { ratingCsv } from "../../domain/bundle/rating-csv";
import { NO_RATING_TEXT, RATING_POST_RULE_TEXT } from "../../domain/bundle/rating-plan";
import type { RatingBody } from "../../domain/change/rating-names";
import { runSteps, type ConfirmRun } from "../useConfirm";
import { importRuns } from "./import-steps";
import { publishWarning } from "./publish-warning";
import { RATING_FILES_TEXT, type RatingFiles } from "./rating-files-step";
import { readLiveRatings } from "./target-read";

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
function fromItems(spec = specItems(), set = specSet()): Source {
  const prepared = prepareSet(set, spec);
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

// writes: false when the post fails before the write of the rating.
function coreWithRatings(failFirst?: { writes: boolean }) {
  let tries = 0;
  const live = new Map<number, Row>();
  const posted: Row[] = [];
  const core = fakeCore((method, path, body) => {
    if (method === "POST" && path === "/ratings/" && body) {
      tries += 1;
      if (tries === 1 && failFirst?.writes === false) return json(500, {});
      const id = 60_001 + posted.length;
      live.clear();
      const tables = (body.tables as { rows: unknown[] }[]).map((table, runIndex) => ({ runIndex, rows: table.rows }));
      posted.push(body);
      live.set(id, { ...body, tables, ratingId: id, isMainRiskGroup: body.riskGroupId === 0 });
      if (tries === 1 && failFirst) return json(500, {});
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
  return { core, reads, posted, live };
}

const runImport = async (source: Source = handMade()) => runBundle(await builtBundle(source));

const CHOSEN: [string, MappingChoice][] = [[mappingKey("insurer", INSURER), { kind: "use", target: { id: TARGET_INSURER, name: "Other Re" } }]];

type Earlier = { map?: ImportMap; schemeRatings?: Parameters<typeof buildImportPlan>[0]["schemeRatings"]; world?: ReturnType<typeof coreWithRatings> };

function planOf({ manifest, records }: Awaited<ReturnType<typeof builtBundle>>, chosen = CHOSEN, edits: Partial<ImportEdits> = {}, { map, schemeRatings }: Earlier = {}) {
  const review = reviewMappings(buildMappings(manifest, records, TARGET), new Map(chosen), TARGET);
  return { review, plan: buildImportPlan({ manifest, records, review, environment: "dev", targetInsurers: TARGET.insurers, settingsReadable: true, edits: { ...NO_EDITS, publish: true, ...edits }, ...(map ? { map, schemeInsurers: [TARGET_INSURER] } : {}), ...(schemeRatings ? { schemeRatings } : {}) }) };
}

async function runBundle({ manifest, records }: Awaited<ReturnType<typeof builtBundle>>, chosen = CHOSEN, edits: Partial<ImportEdits> = {}, earlier: Earlier = {}) {
  const { review, plan } = planOf({ manifest, records }, chosen, edits, earlier);
  const proposal = importProposal(plan, { manifest, accountId: 4471, sources: [], notRead: [] });
  const { core, reads, posted } = earlier.world ?? coreWithRatings();
  let map: ImportMap = earlier.map ?? emptyImportMap(manifest.bundleId, "dev");
  let ratingFiles: RatingFiles | undefined;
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
    onRatingFiles: (files) => {
      ratingFiles = files;
    },
  });
  if (!runs.ok) throw new Error(runs.reason);
  const { result } = await runSteps(proposal.change.steps, runs.runs, (step) => step.included);
  return { plan, result, core, posted, map: runs.map(), ratingFiles };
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

// Slice 12 Task 24: a fixed premium is a question with a risk group. Publish finds the group by its name, and a name that it does not find
// gives group 0 with no error (QuestionSetsApi/DAL/QuestionSetsData.cs:551-577). The amount is then in no total.
describe("a fixed premium after Publish", () => {
  const source = () => fromItems(inUse(garage().spec), garageSet());
  type Read = { questionPages: { questions: { formName: string; riskGroup: string | null }[] }[] };
  function worldWith(change: (path: string, data: unknown) => unknown) {
    const world = coreWithRatings();
    const { get } = world.reads;
    const reads = { ...world.reads, get: async (path: string, ...rest: unknown[]) => {
      const result = await (get as (path: string, ...rest: unknown[]) => Promise<ApiResult<unknown>>)(path, ...rest);
      return result.ok ? { ...result, data: change(path, structuredClone(result.data)) } : result;
    } } as typeof world.reads;
    return { ...world, reads };
  }
  const run = async (world = coreWithRatings()) => runBundle(await builtBundle(source()), CHOSEN, {}, { world });

  it("posts the rating when each question has its risk group", async () => {
    const { result, posted } = await run();
    expect(result.steps.filter(({ state }) => state !== "done")).toEqual([]);
    expect(posted).toHaveLength(1);
  });

  it.each([["no risk group", null], ["another risk group", "Stock"]])("stops before the post when a question has %s in the published set", async (_, group) => {
    const world = worldWith((path, data) => {
      if (path.endsWith("/published")) for (const question of (data as Read).questionPages.flatMap(({ questions }) => questions)) if (question.formName === "BreakdownCalc") question.riskGroup = group;
      return data;
    });
    const { result, posted } = await run(world);
    expect(posted).toEqual([]);
    const stopped = result.steps.find(({ state }) => state === "failed");
    expect(stopped && "message" in stopped ? stopped.message : "").toContain("BreakdownCalc");
  });

  // A later run can load the file of the ratings only. The pages of the question set are then not in the records.
  it.each([["each file", false], ["the file of the ratings only", true]])("stops a continued import with %s, and posts when each question has its group", async (_, isRatingOnly) => {
    const bundle = await builtBundle(source());
    let isLost = false;
    const world = worldWith((path, data) => {
      if (isLost && path.endsWith("/published")) for (const question of (data as Read).questionPages.flatMap(({ questions }) => questions)) if (question.formName === "BreakdownCalc") question.riskGroup = null;
      return data;
    });
    const first = await runBundle(bundle, CHOSEN, {}, { world });
    const later = { ...bundle, records: isRatingOnly ? bundle.records.filter(({ unit }) => unit.kind === "rating") : bundle.records };
    const again = () => runBundle(later, CHOSEN, { onlyLoaded: true }, { world, map: { ...first.map, postedRatings: [] }, schemeRatings: { ok: true, list: [] } });
    world.live.clear();
    isLost = true;
    const { result } = await again();
    expect(world.posted).toHaveLength(1);
    const stopped = result.steps.find(({ state }) => state === "failed");
    expect(stopped && "message" in stopped ? stopped.message : "").toContain("BreakdownCalc");
    isLost = false;
    await again();
    expect(world.posted).toHaveLength(2);
  });
});

// Slice 12 Task 21: from the editor to SchemeServe, through each part of the hand over. The person changes the rates, gives the IPT rate
// and a rate for the open cell, and puts IPT on the fee. The price on the screen must be the price of the rating that Assist posts.
describe("the rating that the person edited, into a new scheme", () => {
  const set = kennelSet();
  const read = withTax(kennelSpecOthers());
  let edits = changeResult(read, [], "kennel-contents", 2, { state: "built", value: "4.00" });
  edits = changeResult(read, edits, "kennel-buildings", 0, { state: "built", value: "1.30" });
  edits = changeResult(read, edits, "ipt", 0, { state: "built", value: "12" });
  edits = agreeAmounts({ read, set, edits, settings: RATING_SETTINGS, cases: [] });
  const cases = exampleCases(read, set);
  // The person needs no referral rule for the cells that refer, so the import has no rules.
  const { referCells } = reviewRating({ read, set, edits, settings: RATING_SETTINGS, cases: [] });
  const settings = { ...RATING_SETTINGS, iptOnFee: true, cellsWithoutRule: referCells.map(({ key }) => key) };
  const review = reviewRating({ read, set, edits, settings, cases });
  const unitKey = planUnitKey({ kind: "rating", sourceId: RATING });

  async function edited(options: { withoutRatings?: boolean } = {}) {
    const build = withParts({ set, lookups: [] }, { ratings: ratingsPart({ review, settings, units: [] }, options) });
    const { manifest, files } = await bundleOf(builtContent({ build, file: "k.txt", fileKind: "specification", schemeName: "Synth Kennels" }), { bundleId: "b-kennels", builtAt: "2026-12-31T10:00:00.000Z" });
    return { build, bundle: { manifest, records: bundleRecords(files, manifest) } };
  }
  const CATEGORY: [string, MappingChoice][] = [[mappingKey("primary-category", 0), { kind: "use", target: { id: 4, name: "Synth Category" } }]];
  const ALL = [...CHOSEN, ...CATEGORY];

  it("posts a rating with the prices of the screen", async () => {
    const { build, bundle } = await edited();
    expect(build.added.reasons).toEqual([]);
    const { result, core, posted } = await runBundle(bundle, ALL);
    expect(result.steps.filter(({ state }) => state !== "done")).toEqual([]);
    expect(posted).toHaveLength(1);
    // The set with the ids of the records that Publish made.
    const idOf = (name: string | null) => core.riskGroupRecords.find((record) => record.name === name)?.riskGroupId as number;
    const saved = { ...build.set, riskGroups: build.set.riskGroups.map((group) => ({ ...group, id: idOf(group.name) })) };
    const totals = cases.map(({ priced }) => priceRating(posted[0] as unknown as RatingBody, saved, priced)).map((price) => (price.ok ? price.price.total : price.reason));
    // 400 x 1.30 = 520.00. IPT on 555.00 is 66.60.
    expect(totals[0]).toBe("621.60");
    expect(totals).toEqual(review.examples.map(({ now }) => ("amounts" in now ? now.amounts.total : now.text)));
  });

  it("gives the same rating as a file in place of the post, when the person chose the file", async () => {
    const { bundle } = await edited();
    const { posted } = await runBundle(bundle, ALL);
    const byHand = await runBundle(bundle, ALL, { fileRatings: [unitKey] });
    expect(byHand.posted).toEqual([]);
    expect(byHand.result.steps.filter(({ state }) => state !== "done")).toEqual([]);
    expect(byHand.ratingFiles?.files).toBe(3);
    const own = ratingCsv(posted[0] as unknown as RatingBody);
    expect(own.ok && own.csv).toBe(new TextDecoder().decode(byHand.ratingFiles!.parts[0]!.bytes));
  });

  // Task 26. Core request R21: a post of these two would delete the First Premium rating.
  it("posts the First Premium rating only, and gives the other two as files that a person uploads", async () => {
    const { bundle } = await edited();
    const { posted, result, plan, ratingFiles } = await runBundle(bundle, ALL);
    expect(posted.map(({ recordType }) => recordType)).toEqual(["First Premium"]);
    expect(plan.ratings?.map((one) => [one.recordType, one.post.post])).toEqual([["First Premium", true], ["Adjustment", false], ["Renewal", false]]);
    expect(ratingFiles?.parts.map(({ entry }) => entry.recordType)).toEqual(["Adjustment", "Renewal"]);
    const words = result.steps.map((step) => ("message" in step ? step.message : "")).join(" ");
    expect(words).toContain("Assist built 2 rating files.");
    expect(words).toContain("Upload each file in the admin site of dev");
    // No made-up id is in a file. The fee is 25 in the first one and 50 in the second one.
    const texts = ratingFiles!.parts.map(({ bytes }) => new TextDecoder().decode(bytes));
    for (const text of texts) expect(text).not.toMatch(MADE_UP);
    expect(texts.map((text) => /SetFee:PolicyFee[^\n]*\n"?([0-9]+)/.exec(text)?.[1])).toEqual(["25", "50"]);
  });

  // Review R-2. The post got a 500, and the person builds the proposal again from the import map.
  it.each([
    { name: "takes the live rating of the lost answer, and does not post it again", failFirst: { writes: true }, posts: 1 },
    { name: "posts the rating again when SchemeServe did not write it", failFirst: { writes: false }, posts: 1 },
  ])("$name", async ({ failFirst, posts }) => {
    const { bundle } = await edited();
    const world = coreWithRatings(failFirst);
    const first = await runBundle(bundle, ALL, {}, { world });
    expect(first.result.steps.at(-1)?.state).toBe("outcome unknown");
    const live = await readLiveRatings(world.reads, first.map.entries.find(({ idKind }) => idKind === "scheme")!.targetId, 4471, new Map());
    if (!live.ok) throw new Error(live.reason);
    const second = await runBundle(bundle, ALL, {}, { world, map: first.map, schemeRatings: { ok: true, list: live.list } });
    expect(second.plan.ratings?.map(({ post }) => post.post)).toEqual([true, false, false]);
    expect(second.result.steps.at(-1)?.state).toBe("done");
    expect(world.posted).toHaveLength(posts);
    expect(second.map.postedRatings).toHaveLength(1);
    expect(second.ratingFiles?.parts.map(({ entry }) => entry.recordType)).toEqual(["Adjustment", "Renewal"]);
  });

  // Somebody can change the rating by hand after the post that got no clear answer.
  describe("a run again after somebody changed the live rating", () => {
    async function changed(change: (raw: Row) => Row) {
      const { bundle } = await edited();
      const world = coreWithRatings({ writes: true });
      const first = await runBundle(bundle, ALL, {}, { world });
      world.live.set(60_001, change(structuredClone(world.live.get(60_001)!)));
      const read = await readLiveRatings(world.reads, first.map.entries.find(({ idKind }) => idKind === "scheme")!.targetId, 4471, new Map());
      if (!read.ok) throw new Error(read.reason);
      const again = (edits: Partial<ImportEdits> = {}) => runBundle(bundle, ALL, edits, { world, map: first.map, schemeRatings: { ok: true, list: read.list } });
      return { world, list: read.list, again };
    }
    const byHand = (raw: Row): Row => {
      const text = JSON.stringify(raw);
      const changed = text.replace(/("name":"SetRate","parameter":"[^"]+","value":")[0-9.]+"/, '$10.99"');
      if (changed === text) throw new Error("no rate to change");
      return JSON.parse(changed) as Row;
    };

    it("gives the file, and keeps the rating of that person", async () => {
      const { world, again } = await changed(byHand);
      const { plan, result, ratingFiles } = await again();
      expect(plan.ratings?.[0]).toMatchObject({ post: { post: false, reason: RATING_POST_RULE_TEXT.notOfImport(60_001) } });
      expect(world.posted).toHaveLength(1);
      expect(result.steps.at(-1)?.message).toContain(RATING_POST_RULE_TEXT.notOfImport(60_001));
      expect(ratingFiles?.parts.map(({ entry }) => entry.recordType)).toContain("First Premium");
      expect(plan.steps.find(({ kind }) => kind === "ratings")?.notes ?? []).not.toContain(NO_RATING_TEXT);
    });

    it("counts another main flag as other content, and a deleted rating as not live", async () => {
      const { again } = await changed((raw) => ({ ...raw, isMainRiskGroup: false }));
      expect((await again()).plan.ratings?.[0]?.post.post).toBe(false);
      expect((await changed((raw) => ({ ...raw, deletedById: 5 }))).list).toEqual([]);
    });
  });

  it("does not say that the scheme has no rating when another insurer has one", async () => {
    const { bundle } = await edited();
    const { map } = await runBundle(bundle, ALL, { fileRatings: [unitKey] });
    const other = { id: 5, insurerId: 1007, riskGroupId: 0, recordType: "First Premium" };
    const notesOf = (live: (typeof other)[]) => planOf(bundle, ALL, { fileRatings: [unitKey] }, { map, schemeRatings: { ok: true, list: live } }).plan;
    expect(notesOf([]).isUnrated).toBe(true);
    expect(notesOf([other]).isUnrated).toBeUndefined();
  });

  it("tells the person to check SchemeServe before the upload, when Assist could not read the live ratings", async () => {
    const { bundle } = await edited();
    const world = coreWithRatings({ writes: true });
    const first = await runBundle(bundle, ALL, {}, { world });
    const second = await runBundle(bundle, ALL, {}, { world, map: first.map, schemeRatings: { ok: false, reason: "The read failed." } });
    expect(world.posted).toHaveLength(1);
    expect(second.ratingFiles?.parts[0]!.entry.check).toBe(RATING_FILES_TEXT.unsure);
  });

  // Review R-3.
  it("says that a scheme with the rating as a file has no price until the upload", async () => {
    const { bundle } = await edited();
    const notesOf = (edits: Partial<ImportEdits>) => planOf(bundle, ALL, edits).plan.steps.find(({ kind }) => kind === "ratings")?.notes ?? [];
    expect(notesOf({ fileRatings: [unitKey] })).toContain(NO_RATING_TEXT);
    expect(notesOf({})).not.toContain(NO_RATING_TEXT);
    const { plan, result, map } = await runBundle(bundle, ALL, { fileRatings: [unitKey] });
    const run = { result, loadAgain: false } as unknown as ConfirmRun;
    expect(publishWarning({ plan, run, map, missing: [], hasRatingFiles: true })).toBe(NO_RATING_TEXT);
    const posted = await runBundle(bundle, ALL);
    expect(publishWarning({ plan: posted.plan, run: { result: posted.result } as unknown as ConfirmRun, map: posted.map, missing: [], hasRatingFiles: false })).toBeUndefined();
  });

  it("names the rating with no made-up id, and names an insurer of the scheme with no rating", async () => {
    const { bundle } = await edited();
    const { plan } = planOf(bundle, ALL, { addedInsurers: [TARGET.insurers.find(({ id }) => id !== TARGET_INSURER)!] });
    expect(plan.ratings?.map(({ label }) => label)).toEqual(["The First Premium rating", "The Adjustment rating", "The Renewal rating"]);
    const other = TARGET.insurers.find(({ id }) => id !== TARGET_INSURER)!.name;
    expect(plan.steps.find(({ kind }) => kind === "ratings")?.notes).toContain(PLAN_TEXT.noInsurerRating([other]));
  });

  it("blocks the proposal until the person chooses the insurer", async () => {
    const { bundle } = await edited();
    expect(planOf(bundle, CATEGORY).plan.ready).toBe(false);
    expect(planOf(bundle, ALL).plan.ready).toBe(true);
  });

  it("says in the proposal that the person chose no ratings, and posts none", async () => {
    const { bundle } = await edited({ withoutRatings: true });
    const { plan, posted } = await runBundle(bundle, CATEGORY);
    expect(plan.steps.find(({ kind }) => kind === "scheme")?.notes).toContain(NO_RATINGS_TEXT);
    expect(plan.steps.some(({ kind }) => kind === "ratings")).toBe(false);
    expect(posted).toEqual([]);
  });

  it("posts no item that the person left out", async () => {
    const without = reviewRating({ read, set, edits: leaveOut(read, edits, "policy-fee"), settings, cases });
    const build = withParts({ set, lookups: [] }, { ratings: ratingsPart({ review: without, settings, units: [] }) });
    const [make] = build.added.parts.ratings;
    // IPT on the fee still names the fee, which the scheme then gives. No action sets it.
    expect(JSON.stringify(make!({ bundleId: "b", builtAt: "" }).record.body)).not.toContain('"parameter":"PolicyFee"');
  });
});
