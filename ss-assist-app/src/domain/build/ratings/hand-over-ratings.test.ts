import { describe, expect, it } from "vitest";
import { question } from "../../../../test/question-set-builder";
import { kennelSet, kennelSpec, kennelSpecOthers } from "../../../../test/rating-kennel";
import { checkBundle } from "../../bundle/check";
import { bundleRecords } from "../../bundle/mapping";
import { bundleSummary } from "../../bundle/summary";
import { NO_RATINGS_TEXT } from "../../bundle/origin";
import type { QuestionSet } from "../../question-set/types";
import { builtBundle, builtContent } from "../built-bundle";
import { withParts, type AddPart } from "../built-parts";
import { handOver } from "../hand-over";
import type { SpecUnit } from "../rules/units";
import { agree, changeBand, changeResult, leaveOut, type RatingEdit } from "./edits";
import { handedReview, RATINGS_HAND_OVER_TEXT as TEXT, ratingsPart } from "./hand-over-ratings";
import { FIRST_GROUP_ID, SOURCE_INSURER_ID } from "./prepare-set";
import type { RateUnitState } from "./read";
import { exampleCases } from "./example-cases";
import { NOT_EQUAL, reviewRating, withTax } from "./review";
import { RATING_SETTINGS, type RatingSettings } from "./settings";

// The rating as a part of a built bundle (slice 12 Part B Task 21), with the made-up kennel specification.

const SET = kennelSet();
const READ = withTax(kennelSpec());
const BUILD = { set: SET, lookups: [] };
const RESCUE = (edits: RatingEdit[] = []) => changeResult(READ, edits, "kennel-contents", 2, { state: "built", value: "4.00" });
const unit = (state: RateUnitState["state"], sectionTitle = "4.1 Buildings") => ({ state, unit: { sectionTitle } as SpecUnit });

type Own = { edits?: RatingEdit[]; settings?: Partial<RatingSettings>; units?: ReturnType<typeof unit>[]; read?: typeof READ; withoutRatings?: boolean };
function partOf({ edits = RESCUE(), settings, units = [unit("item")], read = READ, withoutRatings }: Own = {}): AddPart {
  const all = { ...RATING_SETTINGS, ...settings };
  return ratingsPart({ review: reviewRating({ read, set: SET, edits, settings: all, cases: [] }), settings: all, units }, { withoutRatings });
}
const added = (own?: Own) => withParts(BUILD, { ratings: partOf(own) });
const bundleOf = (build: ReturnType<typeof added>) => builtBundle(builtContent({ build, file: "k.txt", fileKind: "specification", schemeName: "Kennels" }), { bundleId: "b-k", builtAt: "2026-12-31T10:00:00.000Z" });

describe("The rating as a part of the bundle", () => {
  it("starts from the set of the parts before it, and adds the groups and the charges", () => {
    const warning: AddPart = ({ set }) => ({ set: { ...set, questionPages: set.questionPages.map((page, index) => (index === 1 ? { ...page, questions: [...page.questions, question("Warned", "YesNo")] } : page)) } });
    const { set, added: more } = withParts(BUILD, { warnings: warning, ratings: partOf() });
    const names = (one: QuestionSet) => one.questionPages.flatMap(({ questions }) => questions.map(({ formName }) => formName));
    expect(names(set)).toContain("Warned");
    expect(set.riskGroups.map(({ name }) => name)).toEqual(["Main", "Buildings", "Contents"]);
    expect(more.reasons).toEqual([]);
    expect(more.parts.ratings).toHaveLength(3);
  });

  it("gives one record of each type with the id of the bundle, and each change of the person", async () => {
    const edits = changeResult(READ, RESCUE(), "kennel-buildings", 0, { state: "built", value: "1.30" });
    const { manifest, files } = await bundleOf(added({ edits }));
    expect((await checkBundle(files)).problems).toEqual([]);
    expect(manifest.ratings).toMatchObject([{ recordType: "First Premium" }, { recordType: "Adjustment" }, { recordType: "Renewal" }]);
    expect(new Set(manifest.ratings?.map(({ sourceId }) => sourceId)).size).toBe(3);
    const rating = bundleRecords(files, manifest).find(({ unit: { kind } }) => kind === "rating");
    const text = JSON.stringify(rating!.body);
    expect(rating!.sourceIds).toContainEqual({ path: "schemeId", idKind: "scheme", sourceId: "b-k" });
    // 1.30 and 4.00 for each £1,000 are 0.13% and 0.4%.
    expect(text).toContain('"0.13"');
    expect(text).toContain('"0.4"');
    expect(text).not.toContain('"0.12"');
  });

  it("gives the scheme the insurer of the rating, so that the mapping review asks for it", async () => {
    const { manifest } = await bundleOf(added());
    expect(manifest.scheme.insurers).toEqual([expect.objectContaining({ sourceId: SOURCE_INSURER_ID, name: TEXT.insurer })]);
    expect(manifest.references).toContainEqual(expect.objectContaining({ kind: "insurer", sourceId: SOURCE_INSURER_ID, held: true }));
    expect(manifest.references).toContainEqual(expect.objectContaining({ kind: "risk-group", sourceId: FIRST_GROUP_ID, held: true }));
  });
});

describe("What blocks", () => {
  it("names each decision with no default, and an open IPT rate does not block", () => {
    expect(added({ edits: [] }).added.reasons).toEqual([TEXT.decision("Kennel contents, Rescue", "The table gives no rate for Rescue.")]);
    expect(added().added.reasons).toEqual([]);
  });

  it("names the item with a fault, and gives no rating then", () => {
    const overlap = changeBand(READ, RESCUE(), "dogs", 0, 0, "to", "60");
    const { set, added: more } = added({ edits: overlap });
    expect(more.reasons).toHaveLength(1);
    expect(more.reasons[0]).toMatch(/^The rating: Number of dogs: .*match the same answers/);
    expect(more.parts.ratings).toEqual([]);
    expect(set).toBe(SET);
  });

  it("names a change with no place, because the rating does not have it", () => {
    const gone: RatingEdit = { kind: "result", item: "kennel-buildings", cell: { label: "Straw", when: [] }, was: { state: "refer" }, to: { state: "built", value: "9" } };
    expect(added({ edits: [...RESCUE(), gone] }).added.reasons).toEqual([TEXT.gone("Kennel buildings, Straw")]);
  });

  it("asks for the read, for each part that waits, and for each call that failed", () => {
    expect(withParts(BUILD, { ratings: ratingsPart(undefined) }).added.reasons).toEqual([TEXT.notRead]);
    expect(added({ units: [unit("item"), unit("waiting"), unit("failed", "4.2 Contents")] }).added.reasons).toEqual([TEXT.waiting(['"4.1 Buildings"']), TEXT.failed(['"4.2 Contents"'])]);
  });
});

describe("What the person must answer before the import", () => {
  const brick = (value: string) => changeResult(READ, RESCUE(), "kennel-buildings", 0, { state: "built", value });

  it.each([
    ["0", "The number for Brick is 0. Say if this is correct."],
    ["120", "120 is very high for a rate for each £1,000. Say if it is correct."],
    ["99999999999999999999", "99999999999999999999 is very high for a rate for each £1,000. Say if it is correct."],
    ["0.0000000000001", "0.0000000000001 is very low for a rate for each £1,000. A sum insured of £1,000,000 gives no premium. Say if it is correct."],
  ])("asks about a rate of %s, and takes the answer", (value, reason) => {
    const { reasons, notes } = added({ edits: brick(value) }).added;
    expect(reasons).toEqual([TEXT.answer("Kennel buildings, Brick", reason)]);
    expect(notes.join(" ")).not.toContain(reason);
    expect(added({ edits: agree(brick(value), "kennel-buildings", reason, "Brick") }).added.reasons).toEqual([]);
  });

  it("asks one time about the covers with no price", () => {
    const read = { ...READ, noPrice: ["Liability", "Terrorism"] };
    const reason = "These covers have no price in the rating: Liability and Terrorism. A case with one of them gets a price that leaves them out.";
    expect(added({ read }).added.reasons).toEqual([TEXT.answer("Covers with no price", reason)]);
    expect(added({ read, edits: agree(RESCUE(), "Covers with no price", reason, "Covers with no price") }).added.reasons).toEqual([]);
  });

  it("does not go on when the two calculations do not agree", () => {
    const settings = RATING_SETTINGS;
    const review = reviewRating({ read: READ, set: SET, edits: RESCUE(), settings, cases: exampleCases(READ, SET) });
    const partWith = (examples: typeof review.examples) => withParts(BUILD, { ratings: ratingsPart({ review: { ...review, examples }, settings, units: [] }) }).added.reasons;
    expect(partWith(review.examples)).toEqual([]);
    const [first, ...rest] = review.examples;
    expect(partWith([{ ...first!, now: { kind: "unknown", text: "", reasons: [NOT_EQUAL] } }, ...rest])).toEqual([TEXT.notEqual([first!.label])]);
    // The hand over keeps such an example, and drops the prices, because they change with the row that the person is in.
    const bad = { ...review, examples: [{ ...first!, now: { kind: "unknown" as const, text: "", reasons: [NOT_EQUAL] } }, ...rest] };
    expect(handedReview(bad).examples.map(({ id }) => id)).toEqual([first!.id]);
    expect(handedReview(review)).toEqual(handedReview({ ...review, examples: rest }));
  });
});

describe("What the notes say", () => {
  it("say that a specification names fees beside IPT, and which IPT the example prices use", () => {
    const read = structuredClone(READ);
    read.items.find(({ basis }) => basis === "tax")!.source.text = "| IPT | Apply to taxable premium and taxable fees |";
    const { notes } = added({ read }).added;
    expect(notes).toContain(TEXT.iptFees("IPT | Apply to taxable premium and taxable fees"));
    expect(TEXT.noIpt).toMatch(/example prices use 12%.*sets no IPT/);
    expect(added().added.notes.join(" ")).not.toContain("taxable fees");
  });

  it("name each default in use, and each value that the person changed with the value of the specification", () => {
    const edits = changeResult(READ, RESCUE(), "kennel-buildings", 0, { state: "built", value: "1.30" });
    const { notes } = added({ edits }).added;
    expect(notes).toContain(TEXT.noIpt);
    expect(notes).toContain(TEXT.ipt(false));
    expect(notes).toContain(TEXT.loadings("multiply"));
    expect(notes).toContain(TEXT.covers("Number of dogs", ["Buildings", "Contents"]));
    expect(notes).toContain(TEXT.covers("Alarm", ["Contents"]));
    expect(notes).toContain("You changed Kennel buildings, Brick: 1.30. The specification has 1.20.");
    expect(notes).toContain("You changed Kennel contents, Rescue: 4.00. The specification has no value.");
  });

  it("name what the rating does not have, and an item that the person left out", () => {
    const { notes } = added({ edits: leaveOut(READ, RESCUE(), "alarm") }).added;
    expect(notes).toContain(TEXT.absent("Smallest premium of a site", "SchemeServe has no action for a minimum for each property."));
    expect(notes).toContain(TEXT.absent("Alarm", "You left it out."));
    expect(notes).toContain(TEXT.others);
    expect(notes).toContain(TEXT.route);
  });

  it("say what an adjustment and a renewal use, and what a person must check", () => {
    const plain = added().added.notes;
    expect(plain).toEqual(expect.arrayContaining([TEXT.sameFee("adjustment"), TEXT.sameFee("renewal"), TEXT.noIptOthers]));
    expect(plain).not.toContain(TEXT.uplift);
    const { notes } = added({ read: withTax(kennelSpecOthers()), settings: { iptOnFee: false } }).added;
    expect(notes).toEqual(expect.arrayContaining([TEXT.uplift, TEXT.afterRenewal]));
    expect(notes).not.toContain(TEXT.sameFee("renewal"));
  });

  it("say that a specification has no rate, and give no rating", () => {
    const { set, added: more } = added({ read: { covers: [], items: [] }, edits: [], units: [unit("not-sent")] });
    expect(more).toMatchObject({ reasons: [], notes: expect.arrayContaining([TEXT.noRate]), parts: { ratings: [], insurers: [] } });
    expect(set).toBe(SET);
  });
});

describe("Import with no ratings", () => {
  it("needs no read and no decision, keeps the set, and marks the bundle", async () => {
    const build = withParts(BUILD, { ratings: ratingsPart(undefined, { withoutRatings: true }) });
    expect(build.set).toBe(SET);
    expect(build.added).toMatchObject({ reasons: [], withoutRatings: true, parts: { ratings: [], insurers: [] } });
    const state = handOver({ result: { build, importState: { reasons: [] } }, stopped: false, schemeName: "Kennels", fileKind: "specification" });
    expect(state.canGo).toBe(true);
    expect(state.notes).toContain(NO_RATINGS_TEXT);
    const { manifest, files } = await bundleOf(build);
    expect(manifest.origin).toMatchObject({ withoutRatings: true });
    expect(bundleSummary(manifest)).toContain(NO_RATINGS_TEXT);
    expect((await checkBundle(files)).problems).toEqual([]);
  });

  it("also drops the changes of the person", () => {
    expect(added({ edits: [], withoutRatings: true }).added).toMatchObject({ reasons: [], parts: { ratings: [] } });
  });
});
