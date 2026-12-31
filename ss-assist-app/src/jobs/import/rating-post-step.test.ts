import { unzipSync } from "fflate";
import { describe, expect, it } from "vitest";
import { fakeAccessToken, fakeFetch, json } from "../../../test/fake-fetch";
import { OFFSET, TARGET } from "../../../test/import-plan";
import { TARGET_SCHEME, TARGET_SCHEME_ID } from "../../../test/target-scheme";
import { question, setWithPages, validSet } from "../../../test/question-set-builder";
import { createApiClient } from "../../client/api";
import { openCookieSession } from "../../client/cookie-session";
import { buildImportPlan, importProposal, NO_EDITS, planUnitKey, type ImportEdits } from "../../domain/bundle/import-plan";
import { addDoneBatch, addEntry, addPostedRating, emptyImportMap, postedRatingOf, type ImportMap } from "../../domain/bundle/import-map";
import { buildMappings, mappingKey, reviewMappings } from "../../domain/bundle/mapping";
import { RATING_IMPORT_TEXT } from "../../domain/bundle/rating-import";
import { RATING_PLAN_TEXT, RATING_POST_RULE_TEXT } from "../../domain/bundle/rating-plan";
import { indexStripKey, RATING_STRIP_TEXT } from "../../domain/bundle/rating-strip";
import { ratingRecord } from "../../domain/bundle/ratings";
import { riskGroupItems } from "../../domain/bundle/risk-group-map";
import type { TargetRating, TargetRatingsRead } from "../../domain/bundle/target-scheme";
import type { EnvironmentName } from "../../domain/environments";
import type { BundleRecord, Manifest, ManifestRating } from "../../domain/bundle/types";
import { runSteps } from "../useConfirm";
import { importRuns } from "./import-steps";
import { RATING_FILES_TEXT, settleRatingFiles, type RatingFiles, type RatingResults } from "./rating-files-step";
import { RATING_POST_TEXT } from "./rating-post-step";

// Slice 12 Task 10: the First Premium post of the ratings step. Plan: docs/specs/doing/slice-12-ratings-plan.md, Task 10.
// Spec: docs/specs/doing/slice-12-ratings.md, "Part A, The post". A fake Core on dev holds the existing target scheme
// 1501 of account 7, with insurer 1007 and risk group Buildings (1011). Its post deletes the newest live rating of the
// same scheme, insurer, and risk group, of any record type, as Core does (RA/BLL/RatingsService.cs:35, :55-58,
// RA/DAL/RatingsDb.cs:340-345). Every target id differs from its source id by OFFSET. Every value is synthetic.

type Json = Record<string, unknown>;

const ACCOUNT = 7;
const GROUP = 11 + OFFSET;

const item = (name: string, parameter: string | null, value: string, columnIndex: number): Json => ({ name, parameter, value, columnIndex });

function rating(ratingId: number, riskGroupId: number, recordType: string, parameter = "Town", actionName = "SetValue"): { record: BundleRecord; entry: ManifestRating } {
  const raw = {
    ratingId,
    isMainRiskGroup: riskGroupId === 0,
    schemeId: 501,
    insurerId: 7,
    riskGroupId,
    recordType,
    effectiveFromDate: "2026-01-01T00:00:00",
    tables: [{ runIndex: 0, rows: [{ conditions: [item("Answer", parameter, "A", 0)], actions: [item(actionName, "Town", String(ratingId), 1)] }] }],
  };
  const result = ratingRecord(raw, new Set([11]), "2026-12-18T10:00:00.000Z");
  if (!result.ok) throw new Error("expected a rating record");
  return result;
}

// 6101: First Premium of risk group 11. 6102: the main Renewal rating. 6103: the main First Premium rating.
// 6105: an Adjustment of risk group 11.
const R1 = rating(6101, 11, "First Premium");
const R2 = rating(6102, 0, "Renewal");
const R3 = rating(6103, 0, "First Premium");
const R5 = rating(6105, 11, "Adjustment");

function manifestOf(ratings: readonly { record: BundleRecord; entry: ManifestRating }[]): Manifest {
  return {
    format: { name: "schemeserve-assist-bundle", version: 1 },
    bundleId: "b-ratings-post",
    source: { environment: "labs", schemeId: 501, schemeName: "Synth Home", questionSetVersion: "saved", readAt: "2026-12-18T10:00:00Z" },
    scheme: {
      primaryCategory: { sourceId: 4, name: "Synth Category" },
      insurers: [{ sourceId: 7, name: "Synth Insurer", prefix: "SYN", policyRefPrefix: "SYNP", fullname: "Synth Insurer Limited", regulator: null, tradeDeclaration: null }],
    },
    cut: { kinds: ["ratings"], riskGroups: [], insurers: [] },
    units: ratings.map(({ record }) => ({ ...record.unit, batch: "ratings-1.json" })),
    batches: [{ file: "ratings-1.json", kinds: [], unitCount: ratings.length, bytes: 1, sha256: "a".repeat(64), dependsOn: [] }],
    references: [
      { kind: "insurer", sourceId: 7, name: "Synth Insurer", held: true },
      { kind: "risk-group", sourceId: 11, name: "Buildings", held: false },
    ],
    unmoved: [],
    ratings: ratings.map(({ entry }) => entry),
  };
}

const SAVED_SET = { ...setWithPages([question("Town")]), schemeId: TARGET_SCHEME_ID, riskGroups: [{ ...validSet().riskGroups[0], id: GROUP, name: "Buildings" }] };

// A live rating of the target scheme, as GET /ratings/{id} gives it.
function liveRating(ratingId: number, riskGroupId: number, recordType: string, value = "live"): Json {
  return {
    ratingId,
    isMainRiskGroup: riskGroupId === 0,
    schemeId: TARGET_SCHEME_ID,
    insurerId: 7 + OFFSET,
    riskGroupId,
    recordType,
    effectiveFromDate: "2026-01-01T00:00:00",
    tables: [{ runIndex: 0, rows: [{ conditions: [item("Answer", "Town", "A", 0)], actions: [item("SetValue", "Town", value, 1)] }] }],
  };
}

const targetOf = (raw: Json): TargetRating => ({ id: Number(raw.ratingId), insurerId: Number(raw.insurerId), riskGroupId: Number(raw.riskGroupId), recordType: String(raw.recordType) });

type CoreOptions = {
  live?: Json[];
  owner?: number;
  // The answer to post n (from 1). Undefined: Core writes the rating.
  onPost?: (n: number) => Response | undefined;
  // Runs after Core writes post n, with the live ratings.
  afterPost?: (n: number, live: Map<number, Json>) => void;
  // Changes the read of a rating.
  read?: (raw: Json) => Json;
  // The saved set of the target at run time. Undefined: SAVED_SET.
  savedSet?: Json;
  environment?: "dev" | "live";
};

function fakeCore(options: CoreOptions = {}) {
  const live = new Map<number, Json>((options.live ?? []).map((raw) => [Number(raw.ratingId), raw]));
  const log: string[] = [];
  let next = 9001;
  let posts = 0;
  const fake = fakeFetch(async (url, init) => {
    const { pathname } = new URL(url);
    const method = init.method ?? "GET";
    log.push(`${method} ${pathname}`);
    if (method === "POST" && pathname === "/ratings/") {
      posts += 1;
      const answer = options.onPost?.(posts);
      if (answer) return answer;
      const body = JSON.parse(String(init.body)) as Json & { tables: { rows: unknown[] }[] };
      const id = next;
      next += 1;
      const raw: Json = {
        ratingId: id,
        isMainRiskGroup: body.riskGroupId === 0,
        schemeId: body.schemeId,
        insurerId: body.insurerId,
        riskGroupId: body.riskGroupId,
        recordType: body.recordType,
        effectiveFromDate: body.effectiveFromDate,
        tables: body.tables.map((table, runIndex) => ({ runIndex, rows: table.rows })),
      };
      const replaced = [...live.values()]
        .filter((other) => other.schemeId === raw.schemeId && other.insurerId === raw.insurerId && other.riskGroupId === raw.riskGroupId)
        .sort((a, b) => Number(b.ratingId) - Number(a.ratingId))[0];
      live.set(id, raw);
      if (replaced) live.delete(Number(replaced.ratingId));
      options.afterPost?.(posts, live);
      return json(200, raw);
    }
    if (method !== "GET") return json(404, {});
    if (pathname === `/schemes/${TARGET_SCHEME_ID}`) return json(200, { schemeId: TARGET_SCHEME_ID, name: "Synth Home Dev", insurers: [7 + OFFSET], masterAccountId: options.owner ?? ACCOUNT });
    if (pathname === `/questionsets/scheme/${TARGET_SCHEME_ID}/saved`) return json(200, options.savedSet ?? SAVED_SET);
    if (pathname === "/ratings/") {
      const ids = [...live.keys()];
      if (ids.length === 0) return json(200, { skip: 0, size: 100, totalItemCount: 0, items: [] });
      const listed = { schemeId: TARGET_SCHEME_ID, recordTypes: { FirstPremium: { main: ids.map((ratingId) => ({ ratingId })), riskGroups: {} } } };
      return json(200, { skip: 0, size: 100, totalItemCount: 1, items: [listed] });
    }
    const id = /^\/ratings\/([0-9]+)$/.exec(pathname)?.[1];
    if (id) {
      const raw = live.get(Number(id));
      return raw ? json(200, options.read ? options.read(raw) : raw) : json(404, {});
    }
    return json(404, {});
  });
  const opened = openCookieSession({ cookie: `ss_access=${fakeAccessToken()}`, hostname: options.environment === "live" ? "acme.schemeserve.com" : "acme.dev.schemeserve.com" });
  if (!opened.ok) throw new Error("no session");
  return { api: createApiClient(opened.session, { fetch: fake.fetch }), calls: fake.calls, log, live };
}

type Setup = { ratings: readonly { record: BundleRecord; entry: ManifestRating }[]; live?: Json[]; unread?: boolean; map?: ImportMap; environment?: EnvironmentName; edits?: ImportEdits };

function setup({ ratings, live = [], unread = false, map, environment = "dev", edits = NO_EDITS }: Setup) {
  const manifest = manifestOf(ratings);
  const records = ratings.map(({ record }) => record);
  const target = { ...TARGET, riskGroups: riskGroupItems(TARGET_SCHEME) };
  const review = reviewMappings(buildMappings(manifest, records, target), new Map(), target);
  const scheme = { ...TARGET_SCHEME, ratings: unread ? { ok: false as const, reason: "The read failed." } : { ok: true as const, list: live.map(targetOf) } };
  const plan = buildImportPlan({
    manifest,
    records,
    review,
    environment,
    targetInsurers: TARGET.insurers,
    settingsReadable: true,
    edits,
    targetScheme: scheme,
    ...(map ? { map } : {}),
  });
  const proposal = importProposal(plan, { manifest, accountId: ACCOUNT, sources: [], notRead: [] });
  return { plan, proposal, review, manifest, records };
}

type Built = ReturnType<typeof setup>;

function runsOf(built: Built, core: ReturnType<typeof fakeCore>, options: { map?: ImportMap; accountId?: number | null; files?: RatingFiles[]; results?: RatingResults[] } = {}) {
  const state = { map: options.map ?? emptyImportMap(built.manifest.bundleId, built.plan.environment) };
  const runs = importRuns({
    readOnly: false,
    writes: core.api,
    reads: core.api,
    plan: built.plan,
    manifest: built.manifest,
    records: built.records,
    review: built.review,
    target: { insurers: TARGET.insurers, lookups: TARGET.lookups },
    map: state.map,
    onMap: (next) => {
      state.map = next;
      return true;
    },
    onRatingResults: (next) => options.results?.push(next),
    onRatingFiles: (next) => {
      core.log.push("files");
      options.files?.push(next);
    },
    settingsReadable: true,
    ...(options.accountId === null ? {} : { accountId: options.accountId ?? ACCOUNT }),
  });
  if (!runs.ok) throw new Error(runs.reason);
  return { runs, state };
}

async function run(built: Built, core: ReturnType<typeof fakeCore>, options: { map?: ImportMap; accountId?: number | null } = {}) {
  const files: RatingFiles[] = [];
  const results: RatingResults[] = [];
  const { runs, state } = runsOf(built, core, { ...options, files, results });
  const { result } = await runSteps(built.proposal.change.steps, runs.runs, (step) => step.included);
  const n = built.plan.steps.find(({ kind }) => kind === "ratings")?.n;
  return { step: result.steps.find((step) => step.n === n), files, results, map: state.map };
}

const posts = (core: ReturnType<typeof fakeCore>) => core.calls.filter(({ init }) => init.method === "POST").map(({ init }) => JSON.parse(String(init.body)) as Json);
const writes = (core: ReturnType<typeof fakeCore>) => core.calls.filter(({ init }) => (init.method ?? "GET") !== "GET");
const fileNames = (files: readonly RatingFiles[]) => (files.length === 0 ? [] : Object.keys(unzipSync(files[0].bytes)));

describe("the First Premium post of the ratings step", () => {
  it("posts each First Premium rating that the rule allows, in plan order, and never an Adjustment or a Renewal rating", async () => {
    const built = setup({ ratings: [R1, R2, R3, R5] });
    expect(built.plan.ratings?.map(({ post }) => post.post)).toEqual([true, false, true, false]);
    const core = fakeCore();
    const { step, files, map } = await run(built, core);
    expect(step?.state).toBe("done");
    expect(posts(core).map(({ insurerId, riskGroupId, recordType }) => [insurerId, riskGroupId, recordType])).toEqual([
      [7 + OFFSET, GROUP, "First Premium"],
      [7 + OFFSET, 0, "First Premium"],
    ]);
    expect(writes(core).every(({ url }) => new URL(url).pathname === "/ratings/")).toBe(true);
    expect(postedRatingOf(map, 6101)).toBe(9001);
    expect(postedRatingOf(map, 6103)).toBe(9002);
    expect(step?.message).toContain(RATING_POST_TEXT.posted("Rating 6101", 9001));
    expect(step?.message).toContain(RATING_POST_TEXT.posted("Rating 6103", 9002));
    expect(step?.check).toBe("matches");
    // The files hold the Renewal and the Adjustment rating, not the posted ratings.
    expect(fileNames(files)).toEqual([
      `rating-scheme${TARGET_SCHEME_ID}-insurer${7 + OFFSET}-riskgroup0-renewal-2026-01-01.csv`,
      `rating-scheme${TARGET_SCHEME_ID}-insurer${7 + OFFSET}-riskgroup${GROUP}-adjustment-2026-01-01.csv`,
      RATING_FILES_TEXT.listName,
    ]);
  });

  it("reads the live ratings again before each post, reads back each new rating, and gives the files after the last post", async () => {
    const built = setup({ ratings: [R1, R2, R3] });
    const core = fakeCore();
    await run(built, core);
    const log = core.log.filter((line) => line.includes("/ratings") || line === "files");
    expect(log).toEqual([
      "GET /ratings/",
      "POST /ratings/",
      "GET /ratings/9001",
      // Rating 9001 is known from its read-back, so Assist does not read it again.
      "GET /ratings/",
      "POST /ratings/",
      "GET /ratings/9002",
      // After the last post: the ratings list again.
      "GET /ratings/",
      "files",
    ]);
    // The owner of the scheme is read before each post.
    expect(core.log.filter((line) => line === `GET /schemes/${TARGET_SCHEME_ID}`).length).toBeGreaterThanOrEqual(3);
  });

  it("posts a rating whose newest live rating of the group is a First Premium rating, so Core deletes that rating", async () => {
    const old = liveRating(700, GROUP, "FirstPremium");
    const built = setup({ ratings: [R1], live: [old] });
    expect(built.plan.ratings?.[0].post).toEqual({ post: true });
    const core = fakeCore({ live: [old] });
    const { step } = await run(built, core);
    expect(step?.state).toBe("done");
    expect(posts(core)).toHaveLength(1);
    expect([...core.live.keys()]).toEqual([9001]);
  });

  it("reports a posted rating that is not live after the last post", async () => {
    const built = setup({ ratings: [R1, R3] });
    // After the second post, rating 9001 is gone, for example after a delete in SchemeServe.
    const core = fakeCore({ afterPost: (n, live) => (n === 2 ? live.delete(9001) : undefined) });
    const { step } = await run(built, core);
    expect(posts(core)).toHaveLength(2);
    expect(step?.state).toBe("failed");
    expect(step?.message).toContain(RATING_POST_TEXT.notLive("Rating 6101", 9001));
    expect(step?.message).not.toContain(RATING_POST_TEXT.notLive("Rating 6103", 9002));
  });

  it("stops at a failed post with no files, and a run again continues from that rating and posts no rating twice", async () => {
    const built = setup({ ratings: [R1, R2, R3] });
    // A 4xx other than 400 stops the step. Only a 400 comes from ValidateRating, before any write.
    const core = fakeCore({ onPost: (n) => (n === 2 ? json(404, {}) : undefined) });
    const first = await run(built, core);
    expect(first.step?.state).toBe("failed");
    expect(first.step?.message).toContain(RATING_POST_TEXT.refused("Rating 6103"));
    expect(first.files).toEqual([]);
    expect(postedRatingOf(first.map, 6101)).toBe(9001);
    expect(postedRatingOf(first.map, 6103)).toBeUndefined();

    const again = setup({ ratings: [R1, R2, R3], map: first.map });
    const second = await run(again, core, { map: first.map });
    expect(second.step?.state).toBe("done");
    const bodies = posts(core);
    // Post 1 and 2 are of the first run. The run again posts only rating 6103.
    expect(bodies).toHaveLength(3);
    expect(bodies[2]).toMatchObject({ riskGroupId: 0, recordType: "First Premium" });
    expect(second.step?.message).toContain(RATING_POST_TEXT.already("Rating 6101", 9001));
    expect(postedRatingOf(second.map, 6103)).toBe(9002);
    expect(second.files).toHaveLength(1);
  });

  it("posts nothing that would delete a manual upload when the person runs the import again", async () => {
    const built = setup({ ratings: [R1, R2, R3] });
    // The first run posts rating 6101 and stops at rating 6103.
    const core = fakeCore({ onPost: (n) => (n === 2 ? json(503, {}) : undefined) });
    const first = await run(built, core);
    expect(first.step?.state).toBe("outcome unknown");
    // The person uploads the files anyway: an Adjustment of risk group 11 and the main Renewal rating.
    core.live.set(9500, liveRating(9500, GROUP, "Adjustment"));
    core.live.set(9501, liveRating(9501, 0, "Renewal"));
    const again = setup({ ratings: [R1, R2, R3], map: first.map });
    const second = await run(again, core, { map: first.map });
    expect(posts(core)).toHaveLength(2);
    expect(core.live.has(9500)).toBe(true);
    expect(core.live.has(9501)).toBe(true);
    expect(second.step?.message).toContain(RATING_POST_TEXT.already("Rating 6101", 9001));
    expect(second.step?.message).toContain(RATING_POST_TEXT.groupChanged("Rating 6103", [targetOf(liveRating(9501, 0, "Renewal"))]));
  });

  it("does not post when the live ratings of the group changed after the proposal, also to a First Premium rating", async () => {
    const built = setup({ ratings: [R1] });
    const core = fakeCore({ live: [liveRating(700, GROUP, "FirstPremium")] });
    const { step, files } = await run(built, core);
    expect(posts(core)).toEqual([]);
    expect(step?.message).toContain(RATING_POST_TEXT.groupChanged("Rating 6101", [targetOf(liveRating(700, GROUP, "FirstPremium"))]));
    // The rating goes in the files.
    expect(files[0]?.files).toBe(1);
  });

  it("records a live rating with the same content as the rating, from a post with an unknown outcome, and does not post it again", async () => {
    const built = setup({ ratings: [R1] });
    // The post of an earlier run landed: rating 8800 holds the mapped content of rating 6101.
    const mapped = built.plan.ratings?.[0].mapping;
    if (mapped?.state !== "mapped") throw new Error("expected a mapped rating");
    const landed = { ...liveRating(8800, GROUP, "First Premium"), tables: mapped.body.tables.map((table, runIndex) => ({ runIndex, rows: table.rows })) };
    const core = fakeCore({ live: [landed] });
    const { step, map, files } = await run(built, core);
    expect(posts(core)).toEqual([]);
    expect(postedRatingOf(map, 6101)).toBe(8800);
    expect(step?.message).toContain(RATING_POST_TEXT.found("Rating 6101", 8800));
    expect(files).toEqual([]);
  });

  it("never posts to an unread group", async () => {
    const built = setup({ ratings: [R1, R2], unread: true });
    expect(built.plan.ratings?.[0].post).toEqual({ post: false, reason: RATING_POST_RULE_TEXT.unread });
    const core = fakeCore();
    const { step, files } = await run(built, core);
    expect(writes(core)).toEqual([]);
    expect(step?.message).toContain(RATING_POST_TEXT.notPosted("Rating 6101", RATING_POST_RULE_TEXT.unread));
    expect(files[0]?.files).toBe(2);
  });

  it.each([
    ["the session has no account", { accountId: null }, {}],
    ["another account owns the scheme", {}, { owner: 8 }],
  ])("does not post and reads no rating when %s", async (_case, runOptions: { accountId?: null }, coreOptions: CoreOptions) => {
    const built = setup({ ratings: [R1] });
    const core = fakeCore(coreOptions);
    const { step, files } = await run(built, core, runOptions);
    expect(writes(core)).toEqual([]);
    expect(core.log.filter((line) => line.startsWith("GET /ratings"))).toEqual([]);
    expect(step?.message).toMatch(/Rating 6101 goes in the rating files/);
    expect(files[0]?.files).toBe(1);
  });

  it("posts neither First Premium rating of a group that has two", async () => {
    const R4 = rating(6104, 11, "First Premium");
    const built = setup({ ratings: [R1, R4] });
    const core = fakeCore();
    const { step, files } = await run(built, core);
    expect(writes(core)).toEqual([]);
    expect(step?.message).toContain(RATING_POST_TEXT.notPosted("Rating 6101", RATING_POST_RULE_TEXT.twoInGroup(2)));
    expect(files[0]?.files).toBe(2);
  });

  it("posts a First Premium rating with a colon in a parameter, and gives no file for a Renewal rating with one", async () => {
    const R6 = rating(6106, 11, "First Premium", "Town|a:b");
    const R7 = rating(6107, 0, "Renewal", "Town|a:b");
    const built = setup({ ratings: [R6, R7] });
    const core = fakeCore();
    const { step, files } = await run(built, core);
    expect(posts(core).map(({ riskGroupId }) => riskGroupId)).toEqual([GROUP]);
    expect(files).toEqual([]);
    expect(step?.message).toContain(RATING_FILES_TEXT.refused("Rating 6107", [RATING_IMPORT_TEXT.colon("Answer", "Town|a:b")]));
  });

  it("fails with the read-back rows when a new rating does not read back with the same content, and gives no files", async () => {
    const built = setup({ ratings: [R1, R2, R3] });
    const core = fakeCore({ read: (raw) => (raw.ratingId === 9001 ? { ...raw, recordType: "Renewal" } : raw) });
    const { step, files, map } = await run(built, core);
    expect(step?.state).toBe("failed");
    expect(step?.check).toBe("differs");
    expect(step?.message).toContain(RATING_POST_TEXT.differs("Rating 6101", 9001));
    expect(posts(core)).toHaveLength(1);
    expect(postedRatingOf(map, 6101)).toBe(9001);
    expect(files).toEqual([]);
  });

  it("posts the ratings on live in a session that can write", async () => {
    const built = setup({ ratings: [R1, R2], environment: "live" });
    const core = fakeCore({ environment: "live" });
    const { step } = await run(built, core);
    expect(step?.state).toBe("done");
    expect(posts(core).length).toBeGreaterThan(0);
    expect(core.calls.every(({ url }) => url.startsWith("https://api.schemeserve.com/"))).toBe(true);
  });

  it("sends no write before the person's Confirm runs the steps", () => {
    const built = setup({ ratings: [R1, R3] });
    const core = fakeCore();
    runsOf(built, core);
    expect(core.calls).toEqual([]);
  });

  // Review O1: an earlier batch posted rating 9001 for source rating 6199 of another source group with the same target
  // group. The proposal of this batch reads rating 9001 as a live First Premium rating. A post would delete it.
  it("does not post when the newest live rating of the group is a rating that the import posted for another rating", async () => {
    const earlier = { ...liveRating(9001, GROUP, "First Premium") };
    const start = { ...emptyImportMap("b-ratings-post", "dev"), postedRatings: [{ sourceId: 6199, targetId: 9001 }] };
    const built = setup({ ratings: [R1], live: [earlier], map: start });
    expect(built.plan.ratings?.[0].post).toEqual({ post: true });
    const core = fakeCore({ live: [earlier] });
    const { step, files } = await run(built, core, { map: start });
    expect(posts(core)).toEqual([]);
    expect(core.live.has(9001)).toBe(true);
    expect(step?.message).toContain(RATING_POST_TEXT.notPosted("Rating 6101", RATING_POST_TEXT.postedOther(9001)));
    expect(files[0]?.files).toBe(1);
  });

  // Review O2: Core can fail after its commit (RA/BLL/RatingsService.cs:46-61), so a refusal does not say that Assist
  // did not post the rating.
  it("says only that SchemeServe refused a rating after a 4xx, and tells the person to run the import again", async () => {
    const built = setup({ ratings: [R1, R3] });
    const core = fakeCore({ onPost: (n) => (n === 2 ? json(404, {}) : undefined) });
    const { step } = await run(built, core);
    expect(step?.state).toBe("failed");
    expect(step?.message).toContain(RATING_POST_TEXT.refused("Rating 6103"));
    expect(RATING_POST_TEXT.refused("Rating 6103")).toBe("SchemeServe refused Rating 6103.");
    expect(step?.message).toContain(RATING_POST_TEXT.stopped);
    expect(step?.message).not.toMatch(/did not post it/);
  });

  // Nic reports (2026-12-18) that Core accepts system reserved names, such as CurrentInsurer or Claims_Table_RowCount.
  // Slice 12 Task 10d (Nic and Ben, 2026-12-21): a missing name makes its table historic, and an item name that is not in
  // Core's enums blocks the post. So Assist posts neither rating below.
  // Review item 1: no table left blocks the post only. The rating file keeps each table.
  it("does not post a First Premium rating whose only table refers to a name that the saved set does not hold, and gives it a file", async () => {
    const built = setup({ ratings: [rating(6108, 11, "First Premium", "SynthSystemCount")] });
    const [planned] = built.plan.ratings ?? [];
    expect(planned?.post).toEqual({ post: false, reason: RATING_STRIP_TEXT.noTable });
    const core = fakeCore();
    const { step, files } = await run(built, core);
    expect(posts(core)).toHaveLength(0);
    expect(files[0]?.files).toBe(1);
    expect(step?.state).toBe("done");
  });

  it("gives a file to a First Premium rating with each table historic, in a group where the rule does not post it", async () => {
    const built = setup({ ratings: [rating(6108, 11, "First Premium", "SynthSystemCount"), rating(6110, 11, "First Premium")] });
    expect(built.plan.ratings?.map(({ post }) => post)).toEqual([
      { post: false, reason: RATING_POST_RULE_TEXT.twoInGroup(2) },
      { post: false, reason: RATING_POST_RULE_TEXT.twoInGroup(2) },
    ]);
    const core = fakeCore();
    const { files } = await run(built, core);
    expect(posts(core)).toHaveLength(0);
    expect(files[0]?.files).toBe(2);
  });

  it("does not post a First Premium rating with an item name that is not in Core's enums, and gives it a file", async () => {
    const built = setup({ ratings: [rating(6109, 11, "First Premium", "Town", "SynthCustomAction")] });
    const [planned] = built.plan.ratings ?? [];
    expect(planned?.post).toEqual({ post: false, reason: RATING_STRIP_TEXT.unknownName("SynthCustomAction") });
    const core = fakeCore();
    const { step, files } = await run(built, core);
    expect(posts(core)).toHaveLength(0);
    expect(step?.state).toBe("done");
    expect(files[0]?.files).toBe(1);
  });

  // Core runs ValidateRating before it writes or deletes a rating (RA/BLL/RatingsService.cs:31-33, then :35-58), and a
  // BadRequestException gives 400 (BaseApi/Middleware/BadRequestExceptionWriter.cs). So after a 400 nothing changed on
  // the target. The step names the refusal, gives the rating a file, and goes on with the next rating.
  it("goes on with the next rating after a 400, and gives the refused rating a file", async () => {
    const built = setup({ ratings: [R1, R2, R3] });
    const core = fakeCore({ onPost: (n) => (n === 1 ? json(400, { title: "SynthSystemCount is not a valid Output Action" }) : undefined) });
    const { step, map, files } = await run(built, core);
    expect(step?.state).toBe("done");
    expect(posts(core).map(({ riskGroupId }) => riskGroupId)).toEqual([GROUP, 0]);
    expect(postedRatingOf(map, 6101)).toBeUndefined();
    expect(postedRatingOf(map, 6103)).toBe(9001);
    expect(step?.message).toContain(RATING_POST_TEXT.refusedPost("Rating 6101", "SynthSystemCount is not a valid Output Action"));
    expect(step?.message).toContain(RATING_POST_TEXT.posted("Rating 6103", 9001));
    expect(step?.message).not.toContain(RATING_POST_TEXT.stopped);
    expect(fileNames(files)).toEqual([
      `rating-scheme${TARGET_SCHEME_ID}-insurer${7 + OFFSET}-riskgroup${GROUP}-first-premium-2026-01-01.csv`,
      `rating-scheme${TARGET_SCHEME_ID}-insurer${7 + OFFSET}-riskgroup0-renewal-2026-01-01.csv`,
      RATING_FILES_TEXT.listName,
    ]);
  });

  // Slice 19 Task 24: the page drops the rating file of an accepted rating, so that an upload does not add it a second time.
  it("names each rating that SchemeServe accepted, and each one with a failed or unknown outcome, also when the step stops", async () => {
    const keyed = (rating: Built, id: number) => rating.plan.ratings!.find(({ sourceId }) => sourceId === id)!.key;
    const built = setup({ ratings: [R1, R2, R3] });
    const [first, third] = [keyed(built, 6101), keyed(built, 6103)];
    const told = async (onPost: (n: number) => Response | undefined) => {
      const { results } = await run(setup({ ratings: [R1, R2, R3] }), fakeCore({ onPost }));
      expect(results).toHaveLength(1);
      return [[...results[0].accepted], [...results[0].unsure]];
    };
    expect(await told(() => undefined)).toEqual([[first, third], []]);
    expect(await told((n) => (n === 1 ? json(400, { title: "Refused." }) : undefined))).toEqual([[third], []]);
    expect(await told((n) => (n === 2 ? json(503, {}) : undefined))).toEqual([[first], [third]]);
    expect(await told((n) => (n === 2 ? json(404, {}) : undefined))).toEqual([[first], [third]]);
  });

  it("posts a refused rating again on a run again, because a 400 wrote nothing", async () => {
    const built = setup({ ratings: [R1] });
    const core = fakeCore({ onPost: (n) => (n === 1 ? json(400, { title: "Refused." }) : undefined) });
    const first = await run(built, core);
    expect(first.step?.message).toContain(RATING_POST_TEXT.refusedPost("Rating 6101", "Refused."));
    expect(first.files[0]?.files).toBe(1);
    const again = setup({ ratings: [R1], map: first.map });
    const second = await run(again, core, { map: first.map });
    expect(posts(core)).toHaveLength(2);
    expect(postedRatingOf(second.map, 6101)).toBe(9001);
    expect(second.files).toEqual([]);
    // The page held the file of the first run. The second run gives no file, and the rating is on the target.
    expect(settleRatingFiles(first.files[0], second.results[0]!)).toBeUndefined();
  });

  it.each([
    ["a 5xx", json(503, {}), "outcome unknown"],
    ["a 4xx other than 400", json(409, {}), "failed"],
  ])("still stops the step after %s, with no files", async (_case, answer, state) => {
    const built = setup({ ratings: [R1, R2, R3] });
    const core = fakeCore({ onPost: (n) => (n === 1 ? answer : undefined) });
    const { step, files } = await run(built, core);
    expect(step?.state).toBe(state);
    expect(posts(core)).toHaveLength(1);
    expect(step?.message).toContain(RATING_POST_TEXT.stopped);
    expect(files).toEqual([]);
  });

  // Review: a 400 changes no live rating, so the live ratings of a later group still match the proposal, and the later
  // post goes ahead.
  it("posts a later rating of a group with a live First Premium rating after a 400", async () => {
    const live = [liveRating(700, GROUP, "FirstPremium"), liveRating(701, 0, "FirstPremium")];
    const built = setup({ ratings: [R1, R3], live });
    expect(built.plan.ratings?.map(({ post }) => post)).toEqual([{ post: true }, { post: true }]);
    const core = fakeCore({ live, onPost: (n) => (n === 1 ? json(400, { title: "Refused." }) : undefined) });
    const { step, map, files } = await run(built, core);
    expect(step?.state).toBe("done");
    expect(posts(core).map(({ riskGroupId }) => riskGroupId)).toEqual([GROUP, 0]);
    expect(step?.message).toContain(RATING_POST_TEXT.refusedPost("Rating 6101", "Refused."));
    expect(step?.message).toContain(RATING_POST_TEXT.posted("Rating 6103", 9001));
    expect(step?.message).not.toMatch(/changed after the proposal/);
    expect(postedRatingOf(map, 6103)).toBe(9001);
    // The 400 left rating 700 live. The post of rating 6103 replaced rating 701.
    expect([...core.live.keys()].sort()).toEqual([700, 9001]);
    expect(files[0]?.files).toBe(1);
  });
});

// Slice 12 Task 10b: the run follows the routes of the proposal (spec, "What the build found", "Review of a ratings-only
// import"). Task 10c: an empty item gives a warning only, so a First Premium rating with one keeps its post route. A
// reserved name such as Commission_<id>_IndexLevel0 gives no warning, and the rating keeps its post route too. Core
// decides at the post. A 400 writes nothing, and the rating goes in the files when a file can hold it.
describe("the routes of the ratings step at run time", () => {
  function custom(ratingId: number, riskGroupId: number, recordType: string, action: Json, condition: Json = item("Answer", "Town", "A", 0)): { record: BundleRecord; entry: ManifestRating } {
    const raw = {
      ratingId,
      isMainRiskGroup: riskGroupId === 0,
      schemeId: 501,
      insurerId: 7,
      riskGroupId,
      recordType,
      effectiveFromDate: "2026-01-01T00:00:00",
      tables: [{ runIndex: 0, rows: [{ conditions: [condition], actions: [action] }] }],
    };
    const result = ratingRecord(raw, new Set([11]), "2026-12-18T10:00:00.000Z");
    if (!result.ok) throw new Error("expected a rating record");
    return result;
  }

  const empty = item("SetValue", "Town", "", 1);
  const ranged = { ...item("Answer", "Town", "A", 0), rangeMin: 1, rangeMax: 5 };

  it("posts a First Premium rating with an empty value, and gives a file for a Renewal rating with one", async () => {
    const built = setup({ ratings: [custom(6101, 11, "First Premium", empty), custom(6102, 0, "Renewal", empty)] });
    expect(built.plan.ratings?.map(({ mapping }) => mapping.state)).toEqual(["mapped", "mapped"]);
    expect(built.plan.ratings?.[0].mapping).toMatchObject({ warnings: [RATING_IMPORT_TEXT.emptyItem(1, 1, 2, 0)] });
    expect(built.plan.ratings?.[0].post).toEqual({ post: true });
    const core = fakeCore();
    const { step, files, map } = await run(built, core);
    expect(posts(core).map(({ riskGroupId }) => riskGroupId)).toEqual([GROUP]);
    expect(step?.state).toBe("done");
    expect(postedRatingOf(map, 6101)).toBe(9001);
    expect(files[0]?.files).toBe(1);
  });

  it("names Core's refusal of a rating with an empty value after a 400, and gives the rating a file", async () => {
    const built = setup({ ratings: [custom(6101, 11, "First Premium", empty)] });
    const core = fakeCore({ onPost: () => json(400, { title: "The Value field is required." }) });
    const { step, files, map } = await run(built, core);
    expect(step?.state).toBe("done");
    expect(postedRatingOf(map, 6101)).toBeUndefined();
    expect(step?.message).toContain(RATING_POST_TEXT.refusedPost("Rating 6101", "The Value field is required."));
    expect(files[0]?.files).toBe(1);
  });

  it("names Core's refusal of a rating with an empty value and a range after a 400, and gives the rating no file", async () => {
    const built = setup({ ratings: [custom(6101, 11, "First Premium", empty, ranged)] });
    expect(built.plan.ratings?.[0].post).toEqual({ post: true });
    const core = fakeCore({ onPost: () => json(400, { title: "The Value field is required." }) });
    const { step, files } = await run(built, core);
    expect(posts(core)).toHaveLength(1);
    expect(step?.message).toContain(RATING_POST_TEXT.refusedPost("Rating 6101", "The Value field is required."));
    expect(files).toEqual([]);
  });

  // Task 10d: Core refuses a reserved name at the post (RA/BLL/RatingsService.cs:150-158), so Assist does not post it.
  it("does not post a First Premium rating with a reserved name, with no name warning, and gives it a file", async () => {
    const built = setup({ ratings: [custom(6101, 11, "First Premium", item("SetValue", "Commission_11_IndexLevel0", "1", 1))] });
    const [planned] = built.plan.ratings ?? [];
    expect(planned?.mapping.state === "mapped" && planned.mapping.warnings).toBeUndefined();
    expect(planned?.post).toEqual({ post: false, reason: RATING_STRIP_TEXT.reserved(`Commission_${GROUP}_IndexLevel0`) });
    const core = fakeCore();
    const { step, files } = await run(built, core);
    expect(posts(core)).toHaveLength(0);
    expect(step?.message).toContain(RATING_POST_TEXT.notPosted("Rating 6101", RATING_STRIP_TEXT.reserved(`Commission_${GROUP}_IndexLevel0`)));
    expect(files[0]?.files).toBe(1);
  });

  // Task 10c: the proposal posts the rating, and the run maps it again and finds an empty item. The run posts it, and
  // Core decides. The bundle record at run time differs from the record of the proposal.
  it("posts a rating that the proposal posts when the run finds an empty item", async () => {
    const built = setup({ ratings: [custom(6101, 11, "First Premium", item("SetValue", "Town", "1", 1))] });
    expect(built.plan.ratings?.[0].post).toEqual({ post: true });
    const emptied = custom(6101, 11, "First Premium", empty);
    const core = fakeCore();
    const { step } = await run({ ...built, records: [emptied.record] }, core);
    expect(posts(core)).toHaveLength(1);
    expect(step?.message).not.toContain(RATING_IMPORT_TEXT.emptyItem(1, 1, 2, 0));
  });

  it("names the saved question set of the existing target scheme in a name warning", () => {
    const built = setup({ ratings: [custom(6102, 0, "Renewal", item("SetValue", "SynthGone", "1", 1))] });
    const [planned] = built.plan.ratings ?? [];
    expect(planned?.mapping.state === "mapped" && planned.mapping.warnings).toEqual([RATING_IMPORT_TEXT.missingQuestion("SynthGone", RATING_IMPORT_TEXT.savedSet(TARGET_SCHEME_ID))]);
  });
});

// Slice 12 Task 10d: the step posts the post body of the plan: no historic table, and Cover in place of GetCover (spec,
// "Import of scheme 4047 from labs into scheme 88393 on dev"). The rating file keeps the bundle body. The read-back and
// the check for the same content compare with the post body. A step that moves no rating fails, and the result gives one
// line for each rating.
describe("the strip of the ratings step", () => {
  function tabled(ratingId: number, riskGroupId: number, recordType: string, tables: Json[][]): { record: BundleRecord; entry: ManifestRating } {
    const raw = {
      ratingId,
      isMainRiskGroup: riskGroupId === 0,
      schemeId: 501,
      insurerId: 7,
      riskGroupId,
      recordType,
      effectiveFromDate: "2026-01-01T00:00:00",
      tables: tables.map((rows, runIndex) => ({ runIndex, rows })),
    };
    const result = ratingRecord(raw, new Set([11]), "2026-12-18T10:00:00.000Z");
    if (!result.ok) throw new Error("expected a rating record");
    return result;
  }

  const kept = { conditions: [item("Answer", "Town", "A", 0), item("GetCover", "Town", "1", 1)], actions: [item("SetValue", "Town", "2", 2)] };
  const historic = { conditions: [item("Answer", "SynthOldQuestion", "A", 0)], actions: [item("SetValue", "Town", "3", 1)] };
  const MIXED = tabled(6101, 11, "First Premium", [[kept], [historic]]);
  const postedTables = [{ rows: [{ conditions: [item("Answer", "Town", "A", 0), item("Cover", "Town", "1", 1)], actions: [item("SetValue", "Town", "2", 2)] }] }];

  it("posts the rating with no historic table and with Cover, and reads it back with the same content", async () => {
    const built = setup({ ratings: [MIXED] });
    expect(built.plan.ratings?.[0].post).toEqual({ post: true });
    const core = fakeCore();
    const { step, map, files } = await run(built, core);
    expect(posts(core).map(({ tables }) => tables)).toEqual([postedTables]);
    expect(step?.state).toBe("done");
    expect(step?.check).toBe("matches");
    expect(postedRatingOf(map, 6101)).toBe(9001);
    expect(step?.message).toContain(RATING_POST_TEXT.posted("Rating 6101", 9001));
    // Review item 2d: the run line names each stripped table and the count of GetCover changes.
    expect(step?.message?.split("\n")).toContain(`${RATING_POST_TEXT.posted("Rating 6101", 9001)} ${RATING_POST_TEXT.stripped([{ table: 2, names: ["SynthOldQuestion"] }], 1)}`);
    expect(files).toEqual([]);
  });

  // Review items 2c and 5: the run strip differs from the strip of the proposal, so the person did not see this post body.
  it("does not post a rating whose strip at run time differs from the strip of the proposal, and gives it a file", async () => {
    const built = setup({ ratings: [MIXED] });
    expect(built.plan.ratings?.[0].post).toEqual({ post: true });
    // At run time the saved set has SynthOldQuestion too, so table 2 is not historic.
    const savedSet = { ...SAVED_SET, ...setWithPages([question("Town"), question("SynthOldQuestion")]), schemeId: TARGET_SCHEME_ID, riskGroups: SAVED_SET.riskGroups };
    const core = fakeCore({ savedSet });
    const { step, files } = await run(built, core);
    expect(posts(core)).toHaveLength(0);
    expect(step?.message).toContain(RATING_POST_TEXT.notPosted("Rating 6101", RATING_POST_TEXT.stripChanged));
    expect(files[0]?.files).toBe(1);
  });

  it("records a live rating with the content of the post body from an earlier post with an unknown outcome", async () => {
    const earlier = {
      ratingId: 800,
      isMainRiskGroup: false,
      schemeId: TARGET_SCHEME_ID,
      insurerId: 7 + OFFSET,
      riskGroupId: GROUP,
      recordType: "FirstPremium",
      effectiveFromDate: "2026-01-01T00:00:00",
      tables: postedTables.map((table, runIndex) => ({ runIndex, rows: table.rows })),
    };
    const built = setup({ ratings: [MIXED] });
    const core = fakeCore({ live: [{ ...earlier, recordType: "First Premium" }] });
    const { step, map } = await run(built, core);
    expect(posts(core)).toHaveLength(0);
    expect(postedRatingOf(map, 6101)).toBe(800);
    expect(step?.message).toContain(RATING_POST_TEXT.found("Rating 6101", 800));
  });

  it("puts a rating that the person keeps in the rating files with each table and GetCover, and posts nothing", async () => {
    const built = setup({ ratings: [MIXED], edits: { ...NO_EDITS, keptRatings: [planUnitKey({ kind: "rating", sourceId: 6101 })] } });
    expect(built.plan.ratings?.[0].post).toEqual({ post: false, reason: RATING_STRIP_TEXT.kept });
    const core = fakeCore();
    const { step, files } = await run(built, core);
    expect(posts(core)).toHaveLength(0);
    expect(step?.state).toBe("done");
    expect(step?.message).toContain(RATING_POST_TEXT.notPosted("Rating 6101", RATING_STRIP_TEXT.kept));
    const csv = new TextDecoder().decode(Object.values(unzipSync(files[0].bytes))[0]);
    expect(csv).toContain("GetCover:Town");
    expect(csv).toContain("SynthOldQuestion");
  });

  // Nic, 2026-12-21: the person strips a table with an IndexLevel name. See R23.
  it("posts a rating with no IndexLevel table after the person strips it", async () => {
    const index = { conditions: [item("Answer", "Town", "A", 0)], actions: [item("SetValue", "Commission_11_IndexLevel0", "1", 1)] };
    const plain = { conditions: [item("Answer", "Town", "A", 0)], actions: [item("SetValue", "Town", "2", 1)] };
    const rating = tabled(6101, 11, "First Premium", [[plain], [index]]);
    const byDefault = setup({ ratings: [rating] });
    expect(byDefault.plan.ratings?.[0].post).toEqual({ post: false, reason: RATING_STRIP_TEXT.reserved(`Commission_${GROUP}_IndexLevel0`) });
    const built = setup({ ratings: [rating], edits: { ...NO_EDITS, indexStrips: [indexStripKey(planUnitKey({ kind: "rating", sourceId: 6101 }), 2)] } });
    expect(built.plan.ratings?.[0].post).toEqual({ post: true });
    const core = fakeCore();
    const { step } = await run(built, core);
    expect(posts(core).map(({ tables }) => tables)).toEqual([[{ rows: [plain] }]]);
    expect(step?.state).toBe("done");
  });

  // Task 10f: Nic, 2026-12-21: the person strips a table with a name that Core does not know. The line of the posted
  // rating names the table.
  it("posts a rating with no unknown-name table after the person strips it, and names the table in the result", async () => {
    const flag = { conditions: [item("SynthFlag", null, "Yes", 0)], actions: [item("SetValue", "Town", "1", 1)] };
    const plain = { conditions: [item("Answer", "Town", "A", 0)], actions: [item("SetValue", "Town", "2", 1)] };
    const rating = tabled(6101, 11, "First Premium", [[plain], [flag]]);
    const byDefault = setup({ ratings: [rating] });
    expect(byDefault.plan.ratings?.[0].post).toEqual({ post: false, reason: RATING_STRIP_TEXT.unknownName("SynthFlag") });
    const built = setup({ ratings: [rating], edits: { ...NO_EDITS, indexStrips: [indexStripKey(planUnitKey({ kind: "rating", sourceId: 6101 }), 2)] } });
    expect(built.plan.ratings?.[0].post).toEqual({ post: true });
    const core = fakeCore();
    const { step } = await run(built, core);
    expect(posts(core).map(({ tables }) => tables)).toEqual([[{ rows: [plain] }]]);
    expect(step?.state).toBe("done");
    expect(step?.message?.split("\n")).toContain(`${RATING_POST_TEXT.posted("Rating 6101", 9001)} ${RATING_POST_TEXT.stripped([{ table: 2, names: ["SynthFlag"] }], 0)}`);
  });

  // Task 10f: Core accepted the action "RemoveAllEndorsements " with a space at the end (2026-12-21). The post body keeps
  // the name as it is.
  it("posts a rating with a space at the end of a known action name, and keeps the name", async () => {
    const row = { conditions: [item("Answer", "Town", "A", 0)], actions: [item("RemoveAllEndorsements ", null, "Yes", 1)] };
    const built = setup({ ratings: [tabled(6101, 11, "First Premium", [[row]])] });
    expect(built.plan.ratings?.[0].post).toEqual({ post: true });
    const core = fakeCore();
    await run(built, core);
    expect(posts(core).map(({ tables }) => tables)).toEqual([[{ rows: [row] }]]);
  });

  it("fails the step when it moves no rating, and gives one line for each rating", async () => {
    const ranged = { ...item("Answer", "Town", "A", 0), rangeMin: 1, rangeMax: 5 };
    const built = setup({ ratings: [tabled(6101, 11, "First Premium", [[{ conditions: [ranged], actions: [item("SetValue", "Town", "1", 1)] }]]), tabled(6103, 0, "First Premium", [[{ conditions: [ranged], actions: [item("SetValue", "Town", "1", 1)] }]])] });
    const core = fakeCore({ onPost: () => json(400, { title: "Refused." }) });
    const { step, files } = await run(built, core);
    expect(posts(core)).toHaveLength(2);
    expect(files).toEqual([]);
    expect(step?.state).toBe("failed");
    const lines = step?.message?.split("\n") ?? [];
    expect(lines).toContain(RATING_POST_TEXT.refusedPost("Rating 6101", "Refused."));
    expect(lines).toContain(RATING_POST_TEXT.refusedPost("Rating 6103", "Refused."));
  });

  it("gives one line for each posted rating and each rating file note", async () => {
    const built = setup({ ratings: [R1, R2, R3] });
    const core = fakeCore();
    const { step } = await run(built, core);
    expect(step?.state).toBe("done");
    const lines = step?.message?.split("\n") ?? [];
    expect(lines).toContain(RATING_POST_TEXT.posted("Rating 6101", 9001));
    expect(lines).toContain(RATING_POST_TEXT.posted("Rating 6103", 9002));
    expect(lines).toContain(RATING_FILES_TEXT.done(1, "dev"));
  });
});

// Slice 12 Task 10g: an id of the import map that is not live. A later run with another import map can post the rating
// again, and Core then deletes the older rating.
describe("an id of the import map that is not live", () => {
  const mapWith = (built: Built, targetId: number) => addPostedRating(emptyImportMap(built.manifest.bundleId, "dev"), { sourceId: 6101, targetId });
  // A live rating with the mapped content of rating 6101.
  const sameAs = (built: Built, ratingId: number): Json => {
    const mapped = built.plan.ratings?.[0].mapping;
    if (mapped?.state !== "mapped") throw new Error("expected a mapped rating");
    return { ...liveRating(ratingId, GROUP, "First Premium"), tables: mapped.body.tables.map((table, runIndex) => ({ runIndex, rows: table.rows })) };
  };

  it("records the newest live First Premium rating of the group with the same content, and does not post", async () => {
    const plain = setup({ ratings: [R1] });
    const landed = sameAs(plain, 8800);
    const map = mapWith(plain, 7001);
    const built = setup({ ratings: [R1], live: [landed], map });
    const core = fakeCore({ live: [landed] });
    const { step, map: after, files } = await run(built, core, { map });
    expect(posts(core)).toEqual([]);
    expect(postedRatingOf(after, 6101)).toBe(8800);
    expect(step?.state).toBe("done");
    expect(step?.message).toContain(RATING_POST_TEXT.relinked("Rating 6101", 7001, 8800));
    expect(step?.message).not.toContain(RATING_POST_TEXT.already("Rating 6101", 7001));
    expect(step?.message).not.toContain(RATING_POST_TEXT.notLive("Rating 6101", 7001));
    expect(files).toEqual([]);
  });

  it("posts the rating under the post rule when no live rating of the group has the content, and records the new id", async () => {
    const plain = setup({ ratings: [R1] });
    const map = mapWith(plain, 7001);
    const built = setup({ ratings: [R1], map });
    const core = fakeCore();
    const { step, map: after } = await run(built, core, { map });
    expect(posts(core)).toHaveLength(1);
    expect(postedRatingOf(after, 6101)).toBe(9001);
    expect(step?.state).toBe("done");
    expect(step?.message).toContain(RATING_POST_TEXT.mapNotLive("Rating 6101", 7001));
    expect(step?.message).toContain(RATING_POST_TEXT.posted("Rating 6101", 9001));
  });

  it("does not use an older live rating with the content when the newest live rating of the group has other content", async () => {
    const plain = setup({ ratings: [R1] });
    const older = sameAs(plain, 8800);
    const newest = liveRating(8900, GROUP, "First Premium");
    const map = mapWith(plain, 7001);
    const built = setup({ ratings: [R1], live: [older, newest], map });
    const core = fakeCore({ live: [older, newest] });
    const { step, map: after } = await run(built, core, { map });
    expect(step?.message).not.toContain(RATING_POST_TEXT.relinked("Rating 6101", 7001, 8800));
    expect(step?.message).toContain(RATING_POST_TEXT.mapNotLive("Rating 6101", 7001));
    // The post rule applies: the newest live rating is a First Premium rating of the proposal, so Assist posts.
    expect(posts(core)).toHaveLength(1);
    expect(postedRatingOf(after, 6101)).toBe(9001);
  });

  it("trusts an id of the import map that is live, as before", async () => {
    const plain = setup({ ratings: [R1] });
    const landed = sameAs(plain, 8800);
    const map = mapWith(plain, 8800);
    const built = setup({ ratings: [R1], live: [landed], map });
    const core = fakeCore({ live: [landed] });
    const { step } = await run(built, core, { map });
    expect(posts(core)).toEqual([]);
    expect(step?.message).toContain(RATING_POST_TEXT.already("Rating 6101", 8800));
  });

  it("reports a posted rating as live in the final check when a live rating of the group has its content", async () => {
    const built = setup({ ratings: [R1, R3] });
    // After the second post, another run posts the content of rating 9001 again as rating 9100, and Core deletes rating
    // 9001.
    const core = fakeCore({
      afterPost: (n, live) => {
        if (n !== 2) return;
        const copy = { ...(live.get(9001) as Json), ratingId: 9100 };
        live.delete(9001);
        live.set(9100, copy);
      },
    });
    const { step, map } = await run(built, core);
    expect(posts(core)).toHaveLength(2);
    expect(step?.message).not.toContain(RATING_POST_TEXT.notLive("Rating 6101", 9001));
    expect(step?.message).toContain(RATING_POST_TEXT.liveAs("Rating 6101", 9001, 9100));
    expect(step?.state).toBe("done");
    expect(postedRatingOf(map, 6101)).toBe(9100);
  });
});

// An import that stopped goes on in the scheme that its first run created. Assist reads the live ratings of that scheme,
// and the post rule decides. Rule 45 is the unit of the batch that the first run completed.
describe("the First Premium post of a continued import", () => {
  const RATINGS = [R1, R2];

  function mapOf(isBatchDone: boolean): ImportMap {
    const scheme = addEntry(emptyImportMap("b-ratings-post", "dev"), { key: mappingKey("scheme", 501), idKind: "scheme", sourceId: 501, name: "Synth Home", targetId: TARGET_SCHEME_ID, how: "created" });
    const map = addEntry(scheme, { key: mappingKey("risk-group", 11), idKind: "risk-group", sourceId: 11, name: "Buildings", targetId: GROUP, how: "matched" });
    return isBatchDone ? addDoneBatch(map, { file: "rules-1.json", sha256: "b".repeat(64) }) : map;
  }

  function continued(schemeRatings: TargetRatingsRead | undefined, isBatchDone = true, posted: readonly { sourceId: number; targetId: number }[] = []) {
    const base = manifestOf(RATINGS);
    const manifest: Manifest = {
      ...base,
      units: [{ kind: "rule", sourceId: 45, batch: "rules-1.json" }, ...base.units],
      batches: [{ file: "rules-1.json", kinds: [], unitCount: 1, bytes: 1, sha256: "b".repeat(64), dependsOn: [] }, ...base.batches],
    };
    const records = RATINGS.map(({ record }) => record);
    const review = reviewMappings(buildMappings(manifest, records, TARGET), new Map(), TARGET);
    const map = posted.reduce(addPostedRating, mapOf(isBatchDone));
    const plan = buildImportPlan({ manifest, records, review, environment: "dev", targetInsurers: TARGET.insurers, settingsReadable: true, edits: { ...NO_EDITS, onlyLoaded: true }, map, schemeInsurers: [7 + OFFSET], ...(schemeRatings ? { schemeRatings } : {}) });
    const proposal = importProposal(plan, { manifest, accountId: ACCOUNT, sources: [], notRead: [] });
    return { built: { plan, proposal, review, manifest, records }, map };
  }
  const readOf = (live: Json[]): TargetRatingsRead => ({ ok: true, list: live.map(targetOf) });

  it("posts the rating when the group has no live rating, and gives a file to the Renewal rating only", async () => {
    const { built, map } = continued(readOf([]));
    expect(built.plan.ready).toBe(true);
    expect(built.plan.ratings?.map(({ target, post }) => [target.state, post.post])).toEqual([["read", true], ["read", false]]);
    // The names of the set of that scheme are not known before the run.
    expect(built.plan.ratings?.[0].mapping).toMatchObject({ state: "pending", waitsFor: [RATING_PLAN_TEXT.names] });
    const core = fakeCore();
    const { step, files } = await run(built, core, { map });
    expect(step?.state).toBe("done");
    expect(posts(core).map(({ riskGroupId, recordType }) => [riskGroupId, recordType])).toEqual([[GROUP, "First Premium"]]);
    expect(fileNames(files)).toEqual([`rating-scheme${TARGET_SCHEME_ID}-insurer${7 + OFFSET}-riskgroup0-renewal-2026-01-01.csv`, RATING_FILES_TEXT.listName]);
  });

  it.each(["First Premium", "Renewal"])("does not post over a live %s rating that the import map does not name, and gives the reason with the file", async (recordType) => {
    const other = liveRating(700, GROUP, recordType);
    const { built, map } = continued(readOf([other]));
    const reason = "The environment has a live rating that this import did not post (rating 700). Assist does not replace it. If this rating has a file, you can upload that file in SchemeServe.";
    expect(built.plan.ratings?.[0].post).toEqual({ post: false, reason });
    const core = fakeCore({ live: [other] });
    const { step, files } = await run(built, core, { map });
    expect(posts(core)).toEqual([]);
    expect([...core.live.keys()]).toEqual([700]);
    expect(step?.message).toContain(RATING_POST_TEXT.notPosted("Rating 6101", reason));
    expect(files[0].files).toBe(2);
  });

  it("holds the same rule directly before the post", async () => {
    const other = liveRating(700, GROUP, "First Premium");
    const { built, map } = continued(readOf([other]));
    // A plan that posts the rating, as if its rule did not hold.
    const plan = { ...built.plan, ratings: built.plan.ratings?.map((rating, at) => (at === 0 ? { ...rating, post: { post: true as const } } : rating)) };
    const core = fakeCore({ live: [other] });
    const { step } = await run({ ...built, plan }, core, { map });
    expect(posts(core)).toEqual([]);
    expect(step?.message).toContain(RATING_POST_TEXT.notPosted("Rating 6101", RATING_POST_RULE_TEXT.notOfImport(700)));
  });

  it("does not delete a rating file that the person uploaded after the proposal", async () => {
    const { built, map } = continued(readOf([]));
    expect(built.plan.ratings?.[0].post).toEqual({ post: true });
    const core = fakeCore({ live: [liveRating(800, GROUP, "First Premium", "uploaded")] });
    const { step, files } = await run(built, core, { map });
    expect(posts(core)).toEqual([]);
    expect([...core.live.keys()]).toEqual([800]);
    expect(step?.message).toContain("goes in the rating files. The live ratings of its insurer and risk group changed after the proposal.");
    expect(files[0].files).toBe(2);
  });

  it.each([
    ["failed", { ok: false as const, reason: "The read failed." }],
    ["did not run", undefined],
  ])("posts nothing when the read of the live ratings %s", async (_name, read) => {
    const { built, map } = continued(read);
    expect(built.plan.ready).toBe(true);
    expect(built.plan.ratings?.[0]).toMatchObject({ target: { state: "unread" }, post: { post: false, reason: RATING_POST_RULE_TEXT.unread } });
    const core = fakeCore();
    const { files } = await run(built, core, { map });
    expect(posts(core)).toEqual([]);
    expect(files[0].files).toBe(2);
  });

  it("marks a rating that an earlier run posted and that is live, and the run posts nothing for it", async () => {
    const own = liveRating(900, GROUP, "First Premium");
    const { built, map } = continued(readOf([own]), true, [{ sourceId: 6101, targetId: 900 }]);
    expect(built.plan.ratings?.map(({ posted }) => posted)).toEqual([900, undefined]);
    const core = fakeCore({ live: [own] });
    const { step } = await run(built, core, { map });
    expect(posts(core)).toEqual([]);
    expect(step?.message).toContain(RATING_POST_TEXT.already("Rating 6101", 900));
    // The rating of the map is not live now, so the mark goes.
    expect(continued(readOf([]), true, [{ sourceId: 6101, targetId: 900 }]).built.plan.ratings?.[0].posted).toBeUndefined();
  });

  it("does not say that the scheme of the import map has no rating when no batch of the scheme is done", () => {
    const post = (read: TargetRatingsRead | undefined) => continued(read, false).built.plan.ratings?.[0];
    expect(post(undefined)).toMatchObject({ target: { state: "unread" }, post: { post: false } });
    expect(post({ ok: false, reason: "The read failed." })).toMatchObject({ target: { state: "unread", reason: "The read failed." }, post: { post: false } });
    expect(post(readOf([]))).toMatchObject({ target: { state: "read", live: [] }, post: { post: true } });
    expect(post(readOf([liveRating(701, GROUP, "Renewal")]))).toMatchObject({ post: { post: false } });
  });
});
