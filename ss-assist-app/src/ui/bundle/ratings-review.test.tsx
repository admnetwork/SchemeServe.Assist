// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { BLOCKED_UNITS, MANIFEST, OFFSET, plan, RECORDS, RESOLVING, TARGET } from "../../../test/import-plan";
import { buildImportPlan, NO_EDITS, planUnitKey, type ImportEdits, type ImportPlan } from "../../domain/bundle/import-plan";
import { encodeBatchFile } from "../../domain/bundle/manifest";
import { buildMappings, reviewMappings, type MappingChoice } from "../../domain/bundle/mapping";
import type { RatingBody } from "../../domain/change/rating-names";
import { RATING_IMPORT_TEXT } from "../../domain/bundle/rating-import";
import { postOverKey, RATING_PLAN_TEXT, RATING_POST_RULE_TEXT, type PlannedRating, type PlannedStrip } from "../../domain/bundle/rating-plan";
import { indexStripKey, RATING_STRIP_TEXT } from "../../domain/bundle/rating-strip";
import { ratingRecord } from "../../domain/bundle/ratings";
import { unitKeyText, type BundleRecord, type Manifest, type ManifestRating, type SourceId } from "../../domain/bundle/types";
import { expectedRouteCounts } from "../../jobs/import/ratings-words";
import { ImportPanel } from "./ImportPanel";
import { ImportProposal } from "./ImportProposal";
import { RATINGS_REVIEW_TEXT } from "./RatingsReview";

// Slice 12 Task 7: the ratings step in the import proposal. Plan: docs/specs/doing/slice-12-ratings-plan.md, Task 7.
// Spec: docs/specs/doing/slice-12-ratings.md, "Part A, Import plan", steps 6 to 8. Synthetic data only. Insurer 7 (Synth
// Insurer) maps to 7 + OFFSET on dev. Risk group 11 (Buildings) is new until Publish gives its id.

afterEach(cleanup);

const key = (id: number) => planUnitKey({ kind: "rating", sourceId: id });

function makeRating(id: number, fields: Partial<PlannedRating> = {}): PlannedRating {
  return {
    key: key(id),
    label: `Rating ${id}`,
    sourceId: id,
    insurer: { id: 7 + OFFSET },
    riskGroup: { id: 0 },
    recordType: "First Premium",
    effectiveFromDate: "2026-01-01T00:00:00",
    tables: 1,
    rows: 2,
    expired: false,
    // Slice 12 Task 10b: each rating has a group of its own by default, as groupSize 1 says.
    group: JSON.stringify(["1501", String(7 + OFFSET), String(id)]),
    groupSize: 1,
    mapping: { state: "mapped", body: { schemeId: 1501, insurerId: 7 + OFFSET, riskGroupId: 0, recordType: "First Premium", tables: [] } },
    target: { state: "read", live: [] },
    post: { post: true },
    ...fields,
  };
}

function renderWith(ratings: PlannedRating[], onEdit = vi.fn(), edits: ImportEdits = { ...NO_EDITS, leftOutUnits: BLOCKED_UNITS }) {
  const built: ImportPlan = { ...plan(RESOLVING, edits), ratings };
  render(<ImportProposal plan={built} issues={[]} environment="dev" targetInsurers={TARGET.insurers} edits={edits} onEdit={onEdit} />);
  return onEdit;
}

const rowOf = (label: string) => within(within(screen.getByRole("list", { name: "Ratings" })).getByRole("listitem", { name: label }));

describe("The ratings step in the import proposal", () => {
  // Slice 12 Task 10: the step posts each First Premium rating that the rule allows, and gives the files of the others.
  it("says which ratings the step posts, that the other ratings go in the rating files, and when to upload them", () => {
    expect(RATINGS_REVIEW_TEXT.intro).toMatch(/posts each First Premium rating that the post rule allows, one at a time/);
    expect(RATINGS_REVIEW_TEXT.intro).toMatch(/R21/);
    expect(RATINGS_REVIEW_TEXT.intro).toMatch(/reads the live ratings of the group again before each post/);
    expect(RATINGS_REVIEW_TEXT.intro).toMatch(/Each other rating goes in a mapped rating file/);
    expect(RATINGS_REVIEW_TEXT.intro).toMatch(/the files and a list of the files in one download/);
    expect(RATINGS_REVIEW_TEXT.intro).toMatch(/only after the last batch of the import ends/);
    expect(RATINGS_REVIEW_TEXT.intro).toMatch(/one upload for each record type and risk group/);
    expect(RATINGS_REVIEW_TEXT.intro).not.toMatch(/makes no SchemeServe write/);
    renderWith([makeRating(6101), makeRating(6102, { recordType: "Renewal", post: { post: false, reason: RATING_POST_RULE_TEXT.recordType("Renewal") } })]);
    expect(screen.getByText(RATINGS_REVIEW_TEXT.intro)).toBeTruthy();
    expect(screen.getByText(RATINGS_REVIEW_TEXT.routes(1, 1, 0))).toBeTruthy();
  });

  it("says that a rating of an earlier run is there already, and leaves it out of the counts", () => {
    const live = [{ id: 900, insurerId: 7 + OFFSET, riskGroupId: 0, recordType: "First Premium" }];
    renderWith([makeRating(6101, { posted: 900, target: { state: "read", live, replaces: live[0] } }), makeRating(6102)]);
    const row = rowOf("Rating 6101");
    expect(row.getByText(RATINGS_REVIEW_TEXT.alreadyPosted(900))).toBeTruthy();
    expect(row.queryByText(RATINGS_REVIEW_TEXT.post)).toBeNull();
    expect(row.queryByText(/would replace/)).toBeNull();
    expect(screen.getByText(RATINGS_REVIEW_TEXT.routes(1, 0, 0))).toBeTruthy();
    expect(screen.getByText(RATINGS_REVIEW_TEXT.counts(1, 1, 0, 0, 0))).toBeTruthy();
    expect(screen.getByText(RATINGS_REVIEW_TEXT.earlierRun(1))).toBeTruthy();
    expect(expectedRouteCounts([makeRating(6101, { posted: 900 }), makeRating(6102)]).post).toBe(1);
  });

  it("shows for each rating if Assist posts it, or why it goes in the rating files", () => {
    const body: RatingBody = {
      schemeId: 1501,
      insurerId: 1007,
      riskGroupId: 0,
      recordType: "Renewal",
      tables: [{ rows: [{ conditions: [{ name: "Answer", parameter: "Town|a:b", value: "A", columnIndex: 0 }], actions: [] }] }],
    };
    const renewal = RATING_POST_RULE_TEXT.recordType("Renewal");
    renderWith([
      makeRating(6101),
      makeRating(6102, { recordType: "Renewal", post: { post: false, reason: renewal } }),
      makeRating(6103, { recordType: "Renewal", mapping: { state: "mapped", body }, post: { post: false, reason: renewal } }),
      makeRating(6104, { mapping: { state: "blocked", reasons: ["Reason one."] }, post: { post: false, reason: RATING_POST_RULE_TEXT.blocked } }),
    ]);
    expect(rowOf("Rating 6101").getByText(RATINGS_REVIEW_TEXT.post)).toBeTruthy();
    expect(rowOf("Rating 6102").getByText(RATINGS_REVIEW_TEXT.toFiles(renewal))).toBeTruthy();
    expect(rowOf("Rating 6102").queryByText(RATINGS_REVIEW_TEXT.post)).toBeNull();
    expect(rowOf("Rating 6103").getByText(RATINGS_REVIEW_TEXT.noFile([RATING_IMPORT_TEXT.colon("Answer", "Town|a:b")]))).toBeTruthy();
    expect(rowOf("Rating 6104").queryByText(RATINGS_REVIEW_TEXT.post)).toBeNull();
    expect(rowOf("Rating 6104").queryByText(/goes in the rating files/)).toBeNull();
  });

  it("shows each rating with its label, target insurer, risk group, record type, dates, and size", () => {
    renderWith([
      makeRating(6101, { riskGroup: { pending: "Risk group Buildings" }, recordType: "Renewal", effectiveToDate: "2026-12-31T00:00:00" }),
      makeRating(6103),
    ]);
    const first = rowOf("Rating 6101");
    expect(first.getByText(/Synth Insurer \(dev 1007\)/)).toBeTruthy();
    expect(first.getByText(/Risk group Buildings \(new\)/)).toBeTruthy();
    expect(first.getByText(/Renewal/)).toBeTruthy();
    expect(first.getByText(/2026-01-01 to 2026-12-31/)).toBeTruthy();
    expect(first.getByText(/1 table, 2 rows/)).toBeTruthy();
    const main = rowOf("Rating 6103");
    expect(main.getByText(/main rating/)).toBeTruthy();
    expect(main.getByText(/From 2026-01-01, with no end date/)).toBeTruthy();
  });

  it("shows the expired mark only on an expired rating", () => {
    renderWith([makeRating(6102, { expired: true, effectiveToDate: "2026-06-30T00:00:00" }), makeRating(6103)]);
    expect(rowOf("Rating 6102").getByText(RATINGS_REVIEW_TEXT.expired)).toBeTruthy();
    expect(rowOf("Rating 6103").queryByText(RATINGS_REVIEW_TEXT.expired)).toBeNull();
  });

  it("shows the group mark only when the group has more than one rating", () => {
    const group = JSON.stringify(["1501", "1007", "new"]);
    renderWith([makeRating(6101, { group, groupSize: 2 }), makeRating(6102, { group, groupSize: 2 }), makeRating(6103)]);
    expect(rowOf("Rating 6101").getByText(RATINGS_REVIEW_TEXT.group(2))).toBeTruthy();
    expect(rowOf("Rating 6102").getByText(RATINGS_REVIEW_TEXT.group(2))).toBeTruthy();
    expect(rowOf("Rating 6103").queryByText(/ratings of the import have this target/)).toBeNull();
  });

  it("shows the state of each rating: mapped, pending with what it waits for, and blocked with each reason", () => {
    renderWith([
      makeRating(6101),
      makeRating(6102, { mapping: { state: "pending", waitsFor: ["Risk group Buildings", RATING_PLAN_TEXT.names] } }),
      makeRating(6103, { mapping: { state: "blocked", reasons: ["Reason one.", "Reason two."] } }),
    ]);
    expect(rowOf("Rating 6101").getByText(RATINGS_REVIEW_TEXT.mapped)).toBeTruthy();
    expect(rowOf("Rating 6102").getByText(RATINGS_REVIEW_TEXT.waitsFor(["Risk group Buildings", RATING_PLAN_TEXT.names]))).toBeTruthy();
    const blocked = rowOf("Rating 6103");
    expect(blocked.getByText("Reason one.")).toBeTruthy();
    expect(blocked.getByText("Reason two.")).toBeTruthy();
    expect(screen.getByText(RATINGS_REVIEW_TEXT.counts(3, 1, 0, 1, 1))).toBeTruthy();
  });

  // Assist cannot confirm a name that the target set does not hold, or an item name that it does not know. Nic reports
  // that Core accepts system reserved names. The rating keeps its state and its post rule, and the row shows each warning.
  it("shows the name warnings of a rating, and keeps its state and its post", () => {
    const body: RatingBody = { schemeId: 1501, insurerId: 7 + OFFSET, riskGroupId: 0, recordType: "First Premium", tables: [] };
    renderWith([
      makeRating(6101, { mapping: { state: "mapped", body, warnings: ["Warning one.", "Warning two."] } }),
      makeRating(6102, { mapping: { state: "pending", waitsFor: ["Risk group Buildings"], warnings: ["Warning three."] } }),
      makeRating(6103),
    ]);
    const row = rowOf("Rating 6101");
    expect(row.getByText(RATINGS_REVIEW_TEXT.mapped)).toBeTruthy();
    expect(row.queryByText(RATINGS_REVIEW_TEXT.blocked)).toBeNull();
    expect(row.getByText(RATINGS_REVIEW_TEXT.post)).toBeTruthy();
    const warnings = within(row.getByRole("list", { name: RATINGS_REVIEW_TEXT.warningList("Rating 6101") }));
    expect(warnings.getByText("Warning one.")).toBeTruthy();
    expect(warnings.getByText("Warning two.")).toBeTruthy();
    expect(rowOf("Rating 6102").getByText("Warning three.")).toBeTruthy();
    expect(rowOf("Rating 6103").queryByText(RATINGS_REVIEW_TEXT.nameWarnings)).toBeNull();
    expect(rowOf("Rating 6103").queryByText(/SchemeServe decides/)).toBeNull();
    expect(screen.getByText(RATINGS_REVIEW_TEXT.counts(3, 2, 0, 1, 0))).toBeTruthy();
  });

  // Review M2: the post sentence shows only for a rating that the import posts. The files sentence shows only when a
  // rating file can hold the rating.
  it("says what a refused post does only for a rating that the import posts, and names the files only when a file can hold the rating", () => {
    const item = (fields: Partial<RatingBody["tables"][number]["rows"][number]["conditions"][number]> = {}) => ({ name: "Answer", parameter: "Town", value: "A", columnIndex: 0, ...fields });
    const body = (recordType: string, range = false): RatingBody => ({
      schemeId: 1501,
      insurerId: 7 + OFFSET,
      riskGroupId: 0,
      recordType,
      tables: [{ rows: [{ conditions: [item(range ? { rangeMin: 1, rangeMax: 9 } : {})], actions: [] }] }],
    });
    const warnings = ["Warning one."];
    const renewal = RATING_POST_RULE_TEXT.recordType("Renewal");
    renderWith([
      makeRating(6101, { mapping: { state: "mapped", body: body("First Premium"), warnings } }),
      makeRating(6102, { recordType: "Renewal", mapping: { state: "mapped", body: body("Renewal"), warnings }, post: { post: false, reason: renewal } }),
      makeRating(6103, { mapping: { state: "mapped", body: body("First Premium", true), warnings } }),
      makeRating(6104, { mapping: { state: "pending", waitsFor: ["Risk group Buildings"], warnings } }),
    ]);
    expect(rowOf("Rating 6101").getByText(RATINGS_REVIEW_TEXT.mayRefuse(true))).toBeTruthy();
    expect(rowOf("Rating 6102").getByText(RATINGS_REVIEW_TEXT.nameWarnings)).toBeTruthy();
    expect(rowOf("Rating 6102").queryByText(/SchemeServe decides/)).toBeNull();
    expect(rowOf("Rating 6103").getByText(RATINGS_REVIEW_TEXT.mayRefuse(false))).toBeTruthy();
    expect(rowOf("Rating 6104").getByText(RATINGS_REVIEW_TEXT.mayRefuse(false))).toBeTruthy();
  });

  // Slice 19 Task 9, P16 and P19. SchemeServe refuses an empty value (Core request R27, proved 2026-12-30).
  it("says before Confirm that SchemeServe refuses an empty value, so the rating goes in a file, and counts it there", () => {
    const item = (value: string, columnIndex: number) => ({ name: "Answer", parameter: "Town", value, columnIndex });
    // A rating file cannot hold a row with an empty first cell.
    const body = (...values: string[]): RatingBody => ({ schemeId: 1501, insurerId: 7 + OFFSET, riskGroupId: 0, recordType: "First Premium", tables: [{ rows: [{ conditions: values.map(item), actions: [] }] }] });
    const warnings = [RATING_IMPORT_TEXT.emptyItem(1, 1, 1, 0)];
    renderWith([
      makeRating(6101, { mapping: { state: "mapped", body: body("North", ""), warnings } }),
      makeRating(6102, { mapping: { state: "mapped", body: body("", "North"), warnings } }),
      makeRating(6103, { mapping: { state: "pending", waitsFor: ["Risk group Buildings"], warnings, isRefused: true } }),
      makeRating(6104),
    ]);
    expect(rowOf("Rating 6101").getByText(RATINGS_REVIEW_TEXT.refusedToFiles)).toBeTruthy();
    expect(rowOf("Rating 6101").queryByText(RATINGS_REVIEW_TEXT.post)).toBeNull();
    expect(rowOf("Rating 6102").getByText(RATINGS_REVIEW_TEXT.refusedNotMoved)).toBeTruthy();
    expect(rowOf("Rating 6102").getByText(RATINGS_REVIEW_TEXT.notMovedState)).toBeTruthy();
    expect(rowOf("Rating 6103").getByText(RATINGS_REVIEW_TEXT.refusedToFiles)).toBeTruthy();
    expect(screen.getByText(RATINGS_REVIEW_TEXT.routes(1, 2, 1))).toBeTruthy();
    expect(screen.getByText(/^Ready/).textContent).toMatch(/Ratings: 1 to post, 2 in the rating files, 1 not moved/);
  });

  it("does not say that Assist posts a rating with an empty name, and does not say that SchemeServe refuses an empty value of a range", () => {
    const body = (...conditions: RatingBody["tables"][number]["rows"][number]["conditions"]): RatingBody => ({ schemeId: 1501, insurerId: 7 + OFFSET, riskGroupId: 0, recordType: "First Premium", tables: [{ rows: [{ conditions, actions: [] }] }] });
    const first = { name: "Answer", parameter: "Town", value: "North", columnIndex: 0 };
    const warnings = [RATING_IMPORT_TEXT.emptyItem(1, 1, 2, 0)];
    renderWith([
      makeRating(6101, { mapping: { state: "mapped", body: body(first, { name: "", parameter: "Size", value: "2", columnIndex: 1 }), warnings } }),
      makeRating(6102, { mapping: { state: "mapped", body: body(first, { name: "Answer", parameter: "Size", value: "", columnIndex: 1, rangeMin: 1, rangeMax: 9 }), warnings } }),
      makeRating(6103, { mapping: { state: "pending", waitsFor: ["Risk group Buildings"], warnings } }),
    ]);
    expect(rowOf("Rating 6101").queryByText(RATINGS_REVIEW_TEXT.post)).toBeNull();
    expect(rowOf("Rating 6101").getByText(/It has an empty name or value/)).toBeTruthy();
    for (const label of ["Rating 6102", "Rating 6103"]) {
      expect(rowOf(label).getByText(RATINGS_REVIEW_TEXT.post)).toBeTruthy();
      expect(rowOf(label).queryByText(/SchemeServe refuses such a rating/)).toBeNull();
    }
  });

  it("offers a strip only when a table stays for the post", () => {
    const body: RatingBody = { schemeId: 1501, insurerId: 7 + OFFSET, riskGroupId: 0, recordType: "First Premium", tables: [] };
    const unknown = (table: number) => ({ table, names: ["MadeUpName"], stripped: false });
    const rating = (id: number, tables: number, unknownTables: PlannedStrip["unknownTables"]) =>
      makeRating(id, { tables, post: { post: false, reason: "Reason one." }, mapping: { state: "mapped", body, strip: { body, tables: [{ table: 1, names: ["SynthOldQuestion"] }], indexTables: [], unknownTables, covers: [], blocks: ["Reason one."], warnings: [] } } });
    renderWith([rating(6101, 2, [unknown(2)]), rating(6102, 3, [unknown(2)])]);
    expect(rowOf("Rating 6101").queryByText(RATINGS_REVIEW_TEXT.stripToPost)).toBeNull();
    expect(rowOf("Rating 6102").getByText(RATINGS_REVIEW_TEXT.stripToPost)).toBeTruthy();
  });

  it("says what happens to the rating before it says what a strip changes", () => {
    const body: RatingBody = { schemeId: 1501, insurerId: 7 + OFFSET, riskGroupId: 0, recordType: "First Premium", tables: [] };
    const strip = { body, tables: [{ table: 2, names: ["SynthOldQuestion"] }], indexTables: [], unknownTables: [], covers: [], blocks: [], warnings: [] };
    renderWith([makeRating(6101, { mapping: { state: "mapped", body, strip } })]);
    const row = rowOf("Rating 6101");
    const route = row.getByText(RATINGS_REVIEW_TEXT.postWithout([2]));
    expect(route.compareDocumentPosition(row.getByText(RATINGS_REVIEW_TEXT.stripped)) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  // Review I1: Core's source refuses these names, and Nic reports that Core accepts system reserved names. The text
  // asserts neither.
  // Task 10c: the warnings include an empty item, so the text names the items, not only the names.
  it("says that Assist cannot confirm the items, that SchemeServe decides, and that a refusal writes nothing", () => {
    expect(RATINGS_REVIEW_TEXT.nameWarnings).toBe("Assist cannot confirm that SchemeServe accepts the items below.");
    expect(RATINGS_REVIEW_TEXT.mayRefuse(true)).toBe(
      "Assist cannot confirm that SchemeServe accepts the items below. SchemeServe decides when Assist posts the rating. If SchemeServe refuses the post, it writes nothing, and the rating goes in the rating files.",
    );
    expect(RATINGS_REVIEW_TEXT.mayRefuse(false)).toBe(
      "Assist cannot confirm that SchemeServe accepts the items below. SchemeServe decides when Assist posts the rating. If SchemeServe refuses the post, it writes nothing.",
    );
    expect(RATINGS_REVIEW_TEXT.warningList("Rating 6101")).toBe("Warnings of Rating 6101");
  });

  it("shows the live ratings of the group and the one that a post would replace, or why they are unread", () => {
    const live = [
      { id: 812, insurerId: 1007, riskGroupId: 0, recordType: "Renewal" },
      { id: 800, insurerId: 1007, riskGroupId: 0, recordType: "First Premium" },
    ];
    renderWith([
      makeRating(6101, { target: { state: "read", live, replaces: live[0] } }),
      makeRating(6102, { target: { state: "read", live: [] } }),
      makeRating(6103, { target: { state: "new" } }),
      makeRating(6104, { target: { state: "unread", reason: RATING_PLAN_TEXT.ratingsNotRead } }),
    ]);
    expect(rowOf("Rating 6101").getByText(RATINGS_REVIEW_TEXT.live("dev", live))).toBeTruthy();
    expect(rowOf("Rating 6101").getByText(RATINGS_REVIEW_TEXT.replaces(812, "Renewal"))).toBeTruthy();
    expect(rowOf("Rating 6102").getByText(RATINGS_REVIEW_TEXT.noLive("dev"))).toBeTruthy();
    expect(rowOf("Rating 6103").getByText(RATINGS_REVIEW_TEXT.newGroup)).toBeTruthy();
    expect(rowOf("Rating 6104").getByText(RATINGS_REVIEW_TEXT.unread(RATING_PLAN_TEXT.ratingsNotRead))).toBeTruthy();
  });

  it("says that only the first post of a group replaces the live rating, when the group has more than one rating", () => {
    const live = [{ id: 812, insurerId: 1007, riskGroupId: 0, recordType: "Renewal" }];
    const group = JSON.stringify(["1501", "1007", "0"]);
    renderWith([makeRating(6101, { group, groupSize: 2, target: { state: "read", live, replaces: live[0] } }), makeRating(6102, { group, groupSize: 2, target: { state: "read", live, replaces: live[0] } })]);
    expect(rowOf("Rating 6101").getByText(RATINGS_REVIEW_TEXT.replacesFirst(812, "Renewal"))).toBeTruthy();
    expect(rowOf("Rating 6101").queryByText(RATINGS_REVIEW_TEXT.replaces(812, "Renewal"))).toBeNull();
  });

  // Slice 12 Task 10b: each rating has one route: the post, a rating file, or not moved.
  it("shows a mapped rating that neither the post nor a file can move as not moved, with the reasons, and counts it apart", () => {
    const ranged: RatingBody = {
      schemeId: 1501,
      insurerId: 7 + OFFSET,
      riskGroupId: 0,
      recordType: "Adjustment",
      tables: [{ rows: [{ conditions: [{ name: "Answer", parameter: "Town", value: "A", columnIndex: 0, rangeMin: 1, rangeMax: 9 }], actions: [] }] }],
    };
    const flat: RatingBody = { ...ranged, recordType: "Renewal", tables: [{ rows: [{ conditions: [{ name: "Answer", parameter: "Town", value: "A", columnIndex: 0 }], actions: [] }] }] };
    const adjustment = RATING_POST_RULE_TEXT.recordType("Adjustment");
    const renewal = RATING_POST_RULE_TEXT.recordType("Renewal");
    renderWith([
      makeRating(6101),
      makeRating(6102, { recordType: "Renewal", mapping: { state: "mapped", body: flat }, post: { post: false, reason: renewal } }),
      makeRating(6103, { recordType: "Adjustment", mapping: { state: "mapped", body: ranged }, post: { post: false, reason: adjustment } }),
      makeRating(6104, { mapping: { state: "blocked", reasons: ["Reason one."] }, post: { post: false, reason: RATING_POST_RULE_TEXT.blocked } }),
    ]);
    const row = rowOf("Rating 6103");
    expect(row.getByText(RATINGS_REVIEW_TEXT.notMovedState)).toBeTruthy();
    expect(row.queryByText("mapped")).toBeNull();
    expect(row.queryByText(RATINGS_REVIEW_TEXT.mapped)).toBeNull();
    expect(row.getByText(RATINGS_REVIEW_TEXT.notMoved)).toBeTruthy();
    expect(row.getByText(adjustment)).toBeTruthy();
    expect(row.queryByText(/goes in the rating files/)).toBeNull();
    expect(row.queryByText(/needs the post/)).toBeNull();
    expect(screen.getByText(RATINGS_REVIEW_TEXT.counts(4, 2, 1, 0, 1))).toBeTruthy();
    expect(screen.getByText(RATINGS_REVIEW_TEXT.routes(1, 1, 2))).toBeTruthy();
    expect(RATINGS_REVIEW_TEXT.routes(1, 1, 2)).toMatch(/Confirm does not move/);
    expect(RATINGS_REVIEW_TEXT.routes(1, 1, 2)).toContain('the ratings that show "not moved" or "blocked"');
  });

  it("shows a pending rating that neither the post nor a file can move as not moved, with the reasons, and counts it once", () => {
    const renewal = RATING_POST_RULE_TEXT.recordType("Renewal");
    const waitsFor = ["Risk group Buildings"];
    renderWith([
      makeRating(6101, { recordType: "Renewal", mapping: { state: "pending", waitsFor, fileReasons: ["Range reason."] }, post: { post: false, reason: renewal } }),
      makeRating(6102, { recordType: "Renewal", mapping: { state: "pending", waitsFor }, post: { post: false, reason: renewal } }),
    ]);
    const row = rowOf("Rating 6101");
    expect(row.getByText(RATINGS_REVIEW_TEXT.notMovedState)).toBeTruthy();
    expect(row.getByText(RATINGS_REVIEW_TEXT.notMoved)).toBeTruthy();
    expect(row.getByText(RATINGS_REVIEW_TEXT.noFile(["Range reason."]))).toBeTruthy();
    expect(row.queryByText(/goes in the rating files/)).toBeNull();
    expect(rowOf("Rating 6102").getByText("pending")).toBeTruthy();
    expect(screen.getByText(RATINGS_REVIEW_TEXT.counts(2, 0, 1, 1, 0))).toBeTruthy();
    // The pending Renewal rating goes in the files, as its row says.
    expect(rowOf("Rating 6102").getByText(RATINGS_REVIEW_TEXT.toFiles(renewal))).toBeTruthy();
    expect(screen.getByText(RATINGS_REVIEW_TEXT.routes(0, 1, 1))).toBeTruthy();
  });

  it("shows one note for a rating of the files, or a pending one, with answer texts that SchemeServe stores as a range", () => {
    const renewal = { post: { post: false as const, reason: RATING_POST_RULE_TEXT.recordType("Renewal") }, recordType: "Renewal" };
    const condition = (value: string, rangeMin: number) => ({ conditions: [{ name: "Answer", parameter: "Town", value, columnIndex: 0, rangeMin, rangeMax: 0 }], actions: [] });
    const body: RatingBody = { schemeId: 1501, insurerId: 7 + OFFSET, riskGroupId: 0, recordType: "Renewal", tables: [{ rows: [condition("1 - 2 metres", 1), condition("5 - 15 miles", 5)] }] };
    renderWith([
      makeRating(6101, { ...renewal, mapping: { state: "mapped", body } }),
      makeRating(6102, { ...renewal, mapping: { state: "pending", waitsFor: ["Risk group Buildings"], answerText: "5 - 15 miles" } }),
      makeRating(6103, { mapping: { state: "mapped", body } }),
      makeRating(6104, renewal),
    ]);
    const note = 'This rating has answers such as "1 - 2 metres", which SchemeServe stores as a range. Check them after the upload.';
    expect(rowOf("Rating 6101").getAllByText(note)).toHaveLength(1);
    expect(rowOf("Rating 6102").getByText(note.replace("1 - 2 metres", "5 - 15 miles"))).toBeTruthy();
    for (const label of ["Rating 6103", "Rating 6104"]) expect(rowOf(label).queryByText(/stores as a range/)).toBeNull();
  });

  it("says that a rating of the post has no rating file to fall back on, and does not say that it cannot move", () => {
    renderWith([makeRating(6101, { mapping: { state: "pending", waitsFor: ["Risk group Buildings"], fileReasons: ["Range reason."] } }), makeRating(6102)]);
    const row = rowOf("Rating 6101");
    expect(row.getByText(RATINGS_REVIEW_TEXT.post)).toBeTruthy();
    expect(row.getByText(RATINGS_REVIEW_TEXT.postOnly(["Range reason."]))).toBeTruthy();
    expect(row.queryByText(RATINGS_REVIEW_TEXT.notMoved)).toBeNull();
    expect(rowOf("Rating 6102").queryByText(/only the post can move/)).toBeNull();
  });

  // Slice 12 Task 10e: the value text of a range condition holds the range, so a rating file can hold the rating.
  it("shows a rating whose ranges equal their value text as a rating that goes in the rating files, and counts it", () => {
    const matched: RatingBody = {
      schemeId: 1501,
      insurerId: 7 + OFFSET,
      riskGroupId: 0,
      recordType: "Adjustment",
      tables: [{ rows: [{ conditions: [{ name: "Answer", parameter: "Town", value: "1-9", columnIndex: 0, rangeMin: 1, rangeMax: 9 }], actions: [] }] }],
    };
    const adjustment = RATING_POST_RULE_TEXT.recordType("Adjustment");
    renderWith([makeRating(6101), makeRating(6103, { recordType: "Adjustment", mapping: { state: "mapped", body: matched }, post: { post: false, reason: adjustment } })]);
    const row = rowOf("Rating 6103");
    expect(row.getByText(RATINGS_REVIEW_TEXT.toFiles(adjustment))).toBeTruthy();
    expect(row.queryByText(RATINGS_REVIEW_TEXT.notMoved)).toBeNull();
    expect(screen.getByText(RATINGS_REVIEW_TEXT.routes(1, 1, 0))).toBeTruthy();
  });

  it("counts only the ratings of a group that the import posts, and shows no replace text for a rating that it does not post", () => {
    const live = [{ id: 812, insurerId: 1007, riskGroupId: 0, recordType: "First Premium" }];
    const group = JSON.stringify(["1501", "1007", "0"]);
    const target = { state: "read" as const, live, replaces: live[0] };
    const renewal = RATING_POST_RULE_TEXT.recordType("Renewal");
    renderWith([
      makeRating(6101, { group, groupSize: 3, target }),
      makeRating(6102, { group, groupSize: 3, target, recordType: "Renewal", post: { post: false, reason: renewal } }),
      makeRating(6103, { group, groupSize: 3, target, recordType: "Adjustment", post: { post: false, reason: RATING_POST_RULE_TEXT.recordType("Adjustment") } }),
    ]);
    expect(screen.queryByText(/ratings of the import have this target/)).toBeNull();
    expect(rowOf("Rating 6101").getByText(RATINGS_REVIEW_TEXT.replaces(812, "First Premium"))).toBeTruthy();
    expect(rowOf("Rating 6101").queryByText(/Each later post/)).toBeNull();
    for (const label of ["Rating 6102", "Rating 6103"]) {
      expect(rowOf(label).queryByText(/replace rating/)).toBeNull();
      expect(rowOf(label).getByText(RATINGS_REVIEW_TEXT.live("dev", live))).toBeTruthy();
    }
  });

  it("gives a rating that the import does not post no sentence about the post above its name warnings", () => {
    const body: RatingBody = { schemeId: 1501, insurerId: 7 + OFFSET, riskGroupId: 0, recordType: "Renewal", tables: [] };
    renderWith([makeRating(6102, { recordType: "Renewal", mapping: { state: "mapped", body, warnings: [RATING_IMPORT_TEXT.missingQuestion("Gone")] }, post: { post: false, reason: RATING_POST_RULE_TEXT.recordType("Renewal") } })]);
    expect(rowOf("Rating 6102").queryByText(/refuse|SchemeServe decides/)).toBeNull();
    expect(rowOf("Rating 6102").getByText(RATINGS_REVIEW_TEXT.nameWarnings)).toBeTruthy();
  });

  it("says that Assist has no target id to read the live ratings with, for a group with no target", () => {
    renderWith([makeRating(6101, { insurer: { missing: true }, target: { state: "unread", reason: RATING_PLAN_TEXT.noGroup } })]);
    expect(rowOf("Rating 6101").getByText(RATINGS_REVIEW_TEXT.noTarget)).toBeTruthy();
  });

  it("leaves out one rating with its own button", () => {
    const onEdit = renderWith([makeRating(6101), makeRating(6102)]);
    fireEvent.click(rowOf("Rating 6102").getByRole("button", { name: "Leave out Rating 6102" }));
    expect(onEdit).toHaveBeenCalledWith(expect.objectContaining({ leftOutUnits: [...BLOCKED_UNITS, key(6102)] }));
  });

  it("leaves out every expired rating in one action", () => {
    const onEdit = renderWith([makeRating(6101, { expired: true }), makeRating(6102), makeRating(6103, { expired: true })]);
    fireEvent.click(screen.getByRole("button", { name: "Leave out the 2 expired ratings" }));
    expect(onEdit).toHaveBeenCalledWith(expect.objectContaining({ leftOutUnits: [...BLOCKED_UNITS, key(6101), key(6103)] }));
  });

  it("offers no expired action when no kept rating has expired", () => {
    renderWith([makeRating(6101)]);
    expect(screen.queryByRole("button", { name: /expired/ })).toBeNull();
  });

  // Slice 12 Task 10d: the strip before the post. It is on by default. Keep sends the rating to the rating files, and the
  // person can put the strip back.
  const BODY: RatingBody = { schemeId: 1501, insurerId: 7 + OFFSET, riskGroupId: 0, recordType: "First Premium", tables: [] };
  const STRIP: PlannedStrip & { body: RatingBody } = {
    body: BODY,
    tables: [
      { table: 2, names: ["SynthOldQuestion", "SynthOldTotal"] },
      { table: 4, names: ["SynthOldRate"] },
    ],
    covers: [
      { table: 1, row: 1, column: 2 },
      { table: 1, row: 3, column: 2 },
      { table: 3, row: 1, column: 1 },
    ],
    indexTables: [],
    unknownTables: [],
    blocks: [],
    warnings: [],
  };

  it("shows each stripped table with its index and missing names, and each GetCover change, with a Keep action", () => {
    const onEdit = renderWith([makeRating(6101, { mapping: { state: "mapped", body: BODY, strip: STRIP } })]);
    const row = rowOf("Rating 6101");
    expect(row.getByText(RATINGS_REVIEW_TEXT.stripped)).toBeTruthy();
    const tables = within(row.getByRole("list", { name: RATINGS_REVIEW_TEXT.strippedList("Rating 6101") }));
    expect(tables.getByText(RATINGS_REVIEW_TEXT.strippedTable(2, ["SynthOldQuestion", "SynthOldTotal"]))).toBeTruthy();
    expect(tables.getByText(RATINGS_REVIEW_TEXT.strippedTable(4, ["SynthOldRate"]))).toBeTruthy();
    expect(row.getByText(RATINGS_REVIEW_TEXT.covers)).toBeTruthy();
    const covers = within(row.getByRole("list", { name: RATINGS_REVIEW_TEXT.coverList("Rating 6101") }));
    expect(covers.getByText(RATINGS_REVIEW_TEXT.coverTable(1, 2))).toBeTruthy();
    expect(covers.getByText(RATINGS_REVIEW_TEXT.coverTable(3, 1))).toBeTruthy();
    fireEvent.click(row.getByRole("button", { name: RATINGS_REVIEW_TEXT.keep("Rating 6101") }));
    expect(onEdit).toHaveBeenCalledWith(expect.objectContaining({ keptRatings: [key(6101)] }));
  });

  // Slice 12 Part B Task 21: "download it and immediately upload it, or have Assist upload it".
  it("gives a rating that Assist can post as a file in place of the post, and gives the post back", () => {
    const onEdit = renderWith([makeRating(6101), makeRating(6102, { post: { post: false, reason: RATING_POST_RULE_TEXT.unread } })]);
    expect(rowOf("Rating 6102").queryByRole("button", { name: RATINGS_REVIEW_TEXT.asFile("Rating 6102") })).toBeNull();
    fireEvent.click(rowOf("Rating 6101").getByRole("button", { name: RATINGS_REVIEW_TEXT.asFile("Rating 6101") }));
    expect(onEdit).toHaveBeenCalledWith(expect.objectContaining({ fileRatings: [key(6101)] }));
    cleanup();
    const edits = { ...NO_EDITS, leftOutUnits: BLOCKED_UNITS, fileRatings: [key(6101)] };
    const back = renderWith([makeRating(6101, { asFile: true, post: { post: false, reason: RATING_POST_RULE_TEXT.asFile } })], vi.fn(), edits);
    expect(rowOf("Rating 6101").getByText(RATINGS_REVIEW_TEXT.toFiles(RATING_POST_RULE_TEXT.asFile))).toBeTruthy();
    fireEvent.click(rowOf("Rating 6101").getByRole("button", { name: RATINGS_REVIEW_TEXT.asPost("Rating 6101") }));
    expect(back).toHaveBeenCalledWith(expect.objectContaining({ fileRatings: [] }));
  });

  const OVER = postOverKey(key(6101), 77, "content");

  it("offers the post over a rating that somebody can have changed, and takes the choice back", () => {
    const target = { state: "read" as const, live: [{ id: 77, insurerId: 1, riskGroupId: 0, recordType: "First Premium" }], replaces: { id: 77, insurerId: 1, riskGroupId: 0, recordType: "First Premium" } };
    const onEdit = renderWith([makeRating(6101, { otherContent: true, postOver: OVER, target, post: { post: false, reason: RATING_POST_RULE_TEXT.otherContent } })]);
    fireEvent.click(rowOf("Rating 6101").getByRole("button", { name: RATINGS_REVIEW_TEXT.asPost("Rating 6101") }));
    expect(onEdit).toHaveBeenCalledWith(expect.objectContaining({ postRatings: [OVER] }));
    cleanup();
    const edits = { ...NO_EDITS, leftOutUnits: BLOCKED_UNITS, postRatings: [OVER] };
    const back = renderWith([makeRating(6101, { otherContent: true, postOver: OVER, target, post: { post: true } })], vi.fn(), edits);
    fireEvent.click(rowOf("Rating 6101").getByRole("button", { name: RATINGS_REVIEW_TEXT.asFile("Rating 6101") }));
    expect(back).toHaveBeenCalledWith(expect.objectContaining({ postRatings: [] }));
  });

  // Review item 1: no table left blocks the post only, so the rating goes in the rating files.
  it("shows the strip and Keep of a rating with no table left to post, which goes in the rating files", () => {
    const strip = { ...STRIP, covers: [], blocks: [RATING_STRIP_TEXT.noTable] };
    renderWith([makeRating(6101, { mapping: { state: "mapped", body: BODY, strip }, post: { post: false, reason: RATING_STRIP_TEXT.noTable } })]);
    const row = rowOf("Rating 6101");
    expect(row.getByText(RATINGS_REVIEW_TEXT.toFiles(RATING_STRIP_TEXT.noTable))).toBeTruthy();
    expect(row.getByRole("button", { name: RATINGS_REVIEW_TEXT.keep("Rating 6101") })).toBeTruthy();
    expect(row.queryByText(RATINGS_REVIEW_TEXT.covers)).toBeNull();
  });

  // Review item 3: the group rule comes first. A rating that it does not post shows the group reason and no strip.
  it("shows no strip for a rating that the group rule does not post", () => {
    renderWith([makeRating(6101, { mapping: { state: "mapped", body: BODY, strip: STRIP }, post: { post: false, reason: RATING_POST_RULE_TEXT.twoInGroup(2) } })]);
    const row = rowOf("Rating 6101");
    expect(row.getByText(RATINGS_REVIEW_TEXT.toFiles(RATING_POST_RULE_TEXT.twoInGroup(2)))).toBeTruthy();
    expect(row.queryByText(RATINGS_REVIEW_TEXT.stripped)).toBeNull();
    expect(row.queryByRole("button", { name: RATINGS_REVIEW_TEXT.keep("Rating 6101") })).toBeNull();
  });

  // Review item 2b: a pending rating shows its strip and the Keep action, as a mapped rating does.
  it("shows the strip and Keep of a pending rating", () => {
    const { body: _body, ...view } = STRIP;
    const onEdit = renderWith([makeRating(6101, { mapping: { state: "pending", waitsFor: ["Risk group Buildings"], strip: view } })]);
    const row = rowOf("Rating 6101");
    expect(row.getByText(RATINGS_REVIEW_TEXT.stripped)).toBeTruthy();
    expect(row.getByText(RATINGS_REVIEW_TEXT.covers)).toBeTruthy();
    fireEvent.click(row.getByRole("button", { name: RATINGS_REVIEW_TEXT.keep("Rating 6101") }));
    expect(onEdit).toHaveBeenCalledWith(expect.objectContaining({ keptRatings: [key(6101)] }));
  });

  it("shows a kept rating with the tables that it keeps, sends it to the files, and puts the strip back", () => {
    const edits = { ...NO_EDITS, leftOutUnits: BLOCKED_UNITS, keptRatings: [key(6101)] };
    const onEdit = renderWith([makeRating(6101, { kept: true, mapping: { state: "mapped", body: BODY, strip: STRIP }, post: { post: false, reason: RATING_STRIP_TEXT.kept } })], vi.fn(), edits);
    const row = rowOf("Rating 6101");
    expect(row.getByText(RATINGS_REVIEW_TEXT.keptTables)).toBeTruthy();
    expect(row.getByText(RATINGS_REVIEW_TEXT.toFiles(RATING_STRIP_TEXT.kept))).toBeTruthy();
    expect(row.queryByText(RATINGS_REVIEW_TEXT.covers)).toBeNull();
    expect(row.queryByRole("button", { name: RATINGS_REVIEW_TEXT.keep("Rating 6101") })).toBeNull();
    fireEvent.click(row.getByRole("button", { name: RATINGS_REVIEW_TEXT.strip("Rating 6101") }));
    expect(onEdit).toHaveBeenCalledWith(expect.objectContaining({ keptRatings: [] }));
    expect(screen.getByText(RATINGS_REVIEW_TEXT.routes(0, 1, 0))).toBeTruthy();
  });

  // Nic, 2026-12-21: a table with an IndexLevel name stays by default, apart from the historic tables. Its Strip action
  // removes it from the post, and the person can undo it. See R23.
  it("shows each IndexLevel table apart, with a Strip action and its undo", () => {
    const reason = RATING_STRIP_TEXT.reserved("Commission_19501_IndexLevel0");
    const strip: PlannedStrip & { body: RatingBody } = { ...STRIP, tables: [], covers: [], indexTables: [{ table: 3, names: ["Commission_19501_IndexLevel0"], stripped: false }, { table: 5, names: ["Net_19501_IndexLevel1"], stripped: true }], blocks: [reason] };
    const edits = { ...NO_EDITS, leftOutUnits: BLOCKED_UNITS, indexStrips: [indexStripKey(key(6101), 5)] };
    const onEdit = renderWith([makeRating(6101, { mapping: { state: "mapped", body: BODY, strip }, post: { post: false, reason } })], vi.fn(), edits);
    const row = rowOf("Rating 6101");
    expect(row.getByText(RATINGS_REVIEW_TEXT.indexTables)).toBeTruthy();
    const list = within(row.getByRole("list", { name: RATINGS_REVIEW_TEXT.indexList("Rating 6101") }));
    expect(list.getByText(RATINGS_REVIEW_TEXT.indexTable(3, ["Commission_19501_IndexLevel0"], false))).toBeTruthy();
    expect(list.getByText(RATINGS_REVIEW_TEXT.indexTable(5, ["Net_19501_IndexLevel1"], true))).toBeTruthy();
    expect(row.queryByRole("list", { name: RATINGS_REVIEW_TEXT.strippedList("Rating 6101") })).toBeNull();
    fireEvent.click(list.getByRole("button", { name: RATINGS_REVIEW_TEXT.stripIndex("Rating 6101", 3) }));
    expect(onEdit).toHaveBeenLastCalledWith(expect.objectContaining({ indexStrips: [indexStripKey(key(6101), 5), indexStripKey(key(6101), 3)] }));
    fireEvent.click(list.getByRole("button", { name: RATINGS_REVIEW_TEXT.keepIndex("Rating 6101", 5) }));
    expect(onEdit).toHaveBeenLastCalledWith(expect.objectContaining({ indexStrips: [] }));
  });

  // Task 10f: Nic, 2026-12-21: a table with a name that Core does not know stays by default. It shows with its own label,
  // a Strip action, and its undo. The choice uses the same edit as an IndexLevel table.
  it("shows each table with an unknown name apart, with a Strip action and its undo", () => {
    const reason = RATING_STRIP_TEXT.unknownName("SynthFlag");
    const strip: PlannedStrip & { body: RatingBody } = { ...STRIP, tables: [], covers: [], unknownTables: [{ table: 2, names: ["SynthFlag"], stripped: false }, { table: 4, names: ["SynthAction"], stripped: true }], blocks: [reason] };
    const edits = { ...NO_EDITS, leftOutUnits: BLOCKED_UNITS, indexStrips: [indexStripKey(key(6101), 4)] };
    const onEdit = renderWith([makeRating(6101, { mapping: { state: "mapped", body: BODY, strip }, post: { post: false, reason } })], vi.fn(), edits);
    const row = rowOf("Rating 6101");
    expect(row.getByText(RATINGS_REVIEW_TEXT.unknownTables)).toBeTruthy();
    expect(row.queryByText(RATINGS_REVIEW_TEXT.indexTables)).toBeNull();
    const list = within(row.getByRole("list", { name: RATINGS_REVIEW_TEXT.unknownList("Rating 6101") }));
    expect(list.getByText(RATINGS_REVIEW_TEXT.unknownTable(2, ["SynthFlag"], false))).toBeTruthy();
    expect(list.getByText(RATINGS_REVIEW_TEXT.unknownTable(4, ["SynthAction"], true))).toBeTruthy();
    fireEvent.click(list.getByRole("button", { name: RATINGS_REVIEW_TEXT.stripIndex("Rating 6101", 2) }));
    expect(onEdit).toHaveBeenLastCalledWith(expect.objectContaining({ indexStrips: [indexStripKey(key(6101), 4), indexStripKey(key(6101), 2)] }));
    fireEvent.click(list.getByRole("button", { name: RATINGS_REVIEW_TEXT.keepIndex("Rating 6101", 4) }));
    expect(onEdit).toHaveBeenLastCalledWith(expect.objectContaining({ indexStrips: [] }));
  });

  it("says in the intro that the post strips the historic tables and changes GetCover", () => {
    expect(RATINGS_REVIEW_TEXT.intro).toMatch(/historic/);
    expect(RATINGS_REVIEW_TEXT.intro).toMatch(/GetCover/);
  });

  it("shows no ratings part for a bundle with no ratings", () => {
    renderWith(undefined as never);
    expect(screen.queryByRole("list", { name: "Ratings" })).toBeNull();
    expect(screen.queryByText(RATINGS_REVIEW_TEXT.intro)).toBeNull();
  });
});

// A bundle with ratings in the import panel, so that a left-out rating comes back from the kept edits after a reload.
type Json = Record<string, unknown>;
const BATCH = "ratings-1.json";

function rawRating(ratingId: number, riskGroupId: number, fields: Json = {}): Json {
  return {
    ratingId,
    isMainRiskGroup: riskGroupId === 0,
    schemeId: 501,
    insurerId: 7,
    riskGroupId,
    recordType: "First Premium",
    effectiveFromDate: "2026-01-01T00:00:00",
    tables: [{ runIndex: 0, rows: [{ conditions: [{ name: "Answer", parameter: "Town", value: "A", columnIndex: 0 }], actions: [{ name: "SetValue", parameter: "Zone", value: "2", columnIndex: 1 }] }] }],
    ...fields,
  };
}

function recordOf(raw: Json): { record: BundleRecord; entry: ManifestRating } {
  const result = ratingRecord(raw, new Set([11]), "2026-12-18T10:00:00.000Z");
  if (!result.ok) throw new Error("expected a rating record");
  return result;
}

const RATINGS = [recordOf(rawRating(6201, 0)), recordOf(rawRating(6202, 0, { effectiveToDate: "2026-06-30T00:00:00" }))];
const WITH_RATINGS: Manifest = {
  ...MANIFEST,
  cut: { ...MANIFEST.cut, kinds: [...MANIFEST.cut.kinds, "ratings"] },
  units: [...MANIFEST.units, ...RATINGS.map(({ record }) => ({ ...record.unit, batch: BATCH }))],
  batches: [...MANIFEST.batches, { file: BATCH, kinds: [], unitCount: RATINGS.length, bytes: 1, sha256: "0", dependsOn: [] }],
  ratings: RATINGS.map(({ entry }) => entry),
};
const ALL_RECORDS = [...RECORDS, ...RATINGS.map(({ record }) => record)];
const ALL_MAPPINGS = buildMappings(WITH_RATINGS, ALL_RECORDS, TARGET);

function choicesOf(): [string, MappingChoice][] {
  const keyOf = (idKind: string, sourceId: SourceId) => ALL_MAPPINGS.find((item) => item.idKind === idKind && item.sourceId === sourceId)?.key ?? "";
  return [
    [keyOf("insurer", 9), { kind: "create" }],
    [keyOf("lookup", 14), { kind: "create" }],
  ];
}

function files(): Map<string, Uint8Array> {
  const byUnit = new Map(WITH_RATINGS.units.map((unit) => [unitKeyText(unit), unit.batch]));
  const map = new Map<string, Uint8Array>();
  for (const batch of WITH_RATINGS.batches) {
    map.set(batch.file, encodeBatchFile(WITH_RATINGS.bundleId, batch.file, ALL_RECORDS.filter(({ unit }) => byUnit.get(unitKeyText(unit)) === batch.file)));
  }
  return map;
}

function renderPanel(keptEdits: ImportEdits, onEdits: (edits: ImportEdits) => void) {
  const state = { status: "checked" as const, files: files(), check: { problems: [], manifest: WITH_RATINGS }, format: undefined, readAt: "2026-12-18T10:00:00Z" };
  const choices = choicesOf();
  render(
    <ImportPanel
      environment="dev"
      readOnly={false}
      state={state as never}
      onLoad={() => {}}
      mapping={{ status: "ready", mappings: ALL_MAPPINGS, target: TARGET, sources: [], notRead: [] }}
      review={reviewMappings(ALL_MAPPINGS, new Map(choices), TARGET)}
      onMap={() => {}}
      onChoose={() => {}}
      choices={new Map(choices)}
      accountId={4471}
      settingsReadable
      keptEdits={keptEdits}
      onEdits={onEdits}
    />,
  );
  fireEvent.click(screen.getByRole("button", { name: "Build the proposal" }));
}

describe("A left-out rating in the kept edits of an import", () => {
  it("builds the proposal without a rating that the kept edits leave out, and lists it as left out", () => {
    renderPanel({ ...NO_EDITS, leftOutUnits: [...BLOCKED_UNITS, key(6202)] }, vi.fn());
    const ratings = within(screen.getByRole("list", { name: "Ratings" }));
    expect(ratings.getByRole("listitem", { name: "Rating 6201" })).toBeTruthy();
    expect(ratings.queryByRole("listitem", { name: "Rating 6202" })).toBeNull();
    const left = within(screen.getByRole("list", { name: "Units left out" }));
    expect(left.getByRole("button", { name: "Put back Rating 6202" })).toBeTruthy();
  });

  it("puts back a left-out rating", () => {
    const onEdits = vi.fn();
    renderPanel({ ...NO_EDITS, leftOutUnits: [...BLOCKED_UNITS, key(6202)] }, onEdits);
    fireEvent.click(within(screen.getByRole("list", { name: "Units left out" })).getByRole("button", { name: "Put back Rating 6202" }));
    const last = onEdits.mock.lastCall?.[0] as ImportEdits;
    expect(last.leftOutUnits).toEqual(BLOCKED_UNITS);
    expect(last.leftOutUnits).not.toContain(key(6202));
  });

  it("sends a new leave-out of a rating to be kept", () => {
    const onEdits = vi.fn();
    renderPanel({ ...NO_EDITS, leftOutUnits: BLOCKED_UNITS }, onEdits);
    fireEvent.click(screen.getByRole("button", { name: "Leave out the expired rating" }));
    expect(onEdits).toHaveBeenLastCalledWith(expect.objectContaining({ leftOutUnits: [...BLOCKED_UNITS, key(6202)] }));
  });

  it("changes no step and no other unit when the person leaves out a rating", () => {
    const review = reviewMappings(ALL_MAPPINGS, new Map(choicesOf()), TARGET);
    const build = (leftOutUnits: readonly string[]) =>
      buildImportPlan({ manifest: WITH_RATINGS, records: ALL_RECORDS, review, environment: "dev", targetInsurers: TARGET.insurers, settingsReadable: true, edits: { ...NO_EDITS, leftOutUnits } });
    const before = build(BLOCKED_UNITS);
    const after = build([...BLOCKED_UNITS, key(6202)]);
    const shape = (built: ImportPlan) => built.steps.map(({ n, key: stepKey, kind, included, dependsOn }) => ({ n, stepKey, kind, included, dependsOn }));
    expect(shape(after)).toEqual(shape(before));
    expect(after.steps.filter(({ kind }) => kind !== "ratings")).toEqual(before.steps.filter(({ kind }) => kind !== "ratings"));
    const others = (built: ImportPlan) => built.leftOut.filter(({ key: unitKey }) => unitKey !== key(6202));
    expect(others(after)).toEqual(others(before));
    const { [key(6202)]: _left, ...afterUnits } = after.unitSteps;
    const { [key(6202)]: _kept, ...beforeUnits } = before.unitSteps;
    expect(afterUnits).toEqual(beforeUnits);
    // The kept rating changes only its group size and its post rule: its group lost one rating. Slice 12 Task 10: with
    // the other First Premium rating of its group left out, the rule posts it.
    const kept = (built: ImportPlan) => ({ ...built.ratings?.find(({ key: ratingKey }) => ratingKey === key(6201)), groupSize: 0, post: undefined });
    expect(kept(after)).toEqual(kept(before));
    expect(before.ratings?.find(({ key: ratingKey }) => ratingKey === key(6201))?.post).toEqual({ post: false, reason: RATING_POST_RULE_TEXT.twoInGroup(2) });
    expect(after.ratings?.find(({ key: ratingKey }) => ratingKey === key(6201))?.post).toEqual({ post: true });
  });

  it("keeps the plan of the domain test in step with the panel: the expired rating is left out by you", () => {
    const review = reviewMappings(ALL_MAPPINGS, new Map(choicesOf()), TARGET);
    const built = buildImportPlan({
      manifest: WITH_RATINGS,
      records: ALL_RECORDS,
      review,
      environment: "dev",
      targetInsurers: TARGET.insurers,
      settingsReadable: true,
      edits: { ...NO_EDITS, leftOutUnits: [...BLOCKED_UNITS, key(6202)] },
    });
    expect(built.ratings?.map(({ key: ratingKey }) => ratingKey)).toEqual([key(6201)]);
    expect(built.leftOut.find(({ key: unitKey }) => unitKey === key(6202))?.by).toBe("you");
  });
});
