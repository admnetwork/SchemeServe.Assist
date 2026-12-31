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
import { rulesParts } from "../rules/hand-over-rules";
import { noPriceReferrals } from "../rules/no-price-rules";
import type { SpecUnit } from "../rules/units";
import { agree, changeBand, changeResult, leaveOut, type RatingEdit } from "./edits";
import { RATINGS_HAND_OVER_TEXT as TEXT, ratingsPart } from "./hand-over-ratings";
import { FIRST_GROUP_ID, SOURCE_INSURER_ID } from "./prepare-set";
import type { RateUnitState } from "./read";
import { exampleCases } from "./example-cases";
import { reviewRating, withTax, type ReviewInput } from "./review";
import { RATING_SETTINGS, type RatingSettings } from "./settings";

// The rating as a part of a built bundle (slice 12 Part B Task 21), with the made-up kennel specification.

const SET = kennelSet();
const READ = withTax(kennelSpec());
const BUILD = { set: SET, lookups: [] };
const RESCUE = (edits: RatingEdit[] = []) => changeResult(READ, edits, "kennel-contents", 2, { state: "built", value: "4.00" });
const unit = (state: RateUnitState["state"], sectionTitle = "4.1 Buildings") => ({ state, unit: { sectionTitle } as SpecUnit });

type Own = { rules?: ReviewInput["rules"];  edits?: RatingEdit[]; settings?: Partial<RatingSettings>; units?: ReturnType<typeof unit>[]; read?: typeof READ; withoutRatings?: boolean };
function partOf({ edits = RESCUE(), settings, units = [unit("item")], read = READ, withoutRatings, rules }: Own = {}): AddPart {
  const all = { ...RATING_SETTINGS, ...settings };
  return ratingsPart({ review: reviewRating({ read, set: SET, edits, settings: all, cases: [], rules }), settings: all, units }, { withoutRatings });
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

  it("does not go on when the two calculations do not agree", () => {
    const settings = RATING_SETTINGS;
    const review = reviewRating({ read: READ, set: SET, edits: RESCUE(), settings, cases: exampleCases(READ, SET) });
    const partWith = (notEqual: typeof review.notEqual) => withParts(BUILD, { ratings: ratingsPart({ review: { ...review, notEqual }, settings, units: [] }) }).added.reasons;
    expect(partWith(review.notEqual)).toEqual([]);
    const cell = (label: string) => ({ item: "kennel-buildings", cell: 0, label });
    expect(partWith([cell("Kennel buildings, Brick"), cell("Renewal: Kennel buildings, Brick")])).toEqual([TEXT.notEqual(["Kennel buildings, Brick", "Renewal: Kennel buildings, Brick"])]);
    expect(partWith(["A", "B", "C", "D", "E", "F", "G"].map(cell))).toEqual([TEXT.notEqual(["A", "B", "C", "D", "E", "2 more"])]);
  });
});

describe("The covers with no price", () => {
  // The alarm of the kennel chooses the made-up cover.
  const LIABILITY = { name: "Liability", chosenBy: [{ question: "MP_Alarm", answer: "Monitored" }] };
  const read = { ...READ, noPrice: [LIABILITY] };
  const NO_REVIEW = { toMake: 0, items: [], open: [], units: [{ unit: { id: "u", sectionTitle: "" } }] as never, accepted: { rules: [], endorsements: [], warnings: [] } };
  const joined = ({ rules = { levels: [7] }, settings, edits = RESCUE(), read: from = read }: Own = {}) => {
    const all = { ...RATING_SETTINGS, ...settings };
    const review = reviewRating({ read: from, set: SET, edits, settings: all, cases: [], rules });
    const parts = rulesParts(NO_REVIEW, { withoutRules: rules.withoutRules, referrals: noPriceReferrals(review.noPrice) });
    return withParts(BUILD, { ...parts, ratings: ratingsPart({ review, settings: all, units: [unit("item")] }) }).added;
  };

  it("puts the referral in the bundle as a normal rule, and says so", () => {
    const { reasons, notes, parts } = joined();
    expect(reasons).toEqual([]);
    expect(JSON.stringify(parts.rules.map(({ record }) => record.body))).toContain("Liability has no price in the rating. An underwriter must set it.");
    expect(notes).toContain(TEXT.refers("Liability", 7));
  });

  it("asks for the level, and does not make one up", () => {
    const { reasons, parts } = joined({ rules: {} });
    expect(reasons).toEqual([TEXT.level(["Liability"])]);
    expect(parts.rules).toEqual([]);
    expect(joined({ rules: {}, settings: { noPriceLevel: 4 } }).reasons).toEqual([]);
  });

  it("gives a price without the cover after the switch, and says so", () => {
    const { reasons, notes, parts } = joined({ settings: { pricedWithout: ["Liability"] } });
    expect(reasons).toEqual([]);
    expect(parts.rules).toEqual([]);
    expect(notes).toContain(TEXT.without("Liability"));
  });

  it.each([
    ["a cover with no question", { read: { ...READ, noPrice: [{ name: "Liability", chosenBy: [] }] } }],
    ["an import with no rules", { rules: { withoutRules: true, levels: [7] } }],
  ])("blocks for %s, until the person imports without the price", (_, own) => {
    const { reasons, parts } = joined(own);
    expect(parts.rules).toEqual([]);
    expect(reasons).toEqual([expect.stringMatching(/needs your answer for Liability.*price that leaves it out/)]);
    const { open } = reviewRating({ read, set: SET, edits: RESCUE(), settings: RATING_SETTINGS, cases: [], rules: {}, ...own });
    const asked = open.find(({ item }) => item === "Liability")!;
    expect(asked.does).toBe("Import without the price of this cover");
    expect(joined({ ...own, edits: agree(RESCUE(), asked.item, asked.reason, asked.label) }).reasons).toEqual([]);
  });

  it("blocks when the bundle does not have the referral that the review promised", () => {
    expect(added({ read, rules: { levels: [7] } }).added.reasons).toEqual([TEXT.noReferral(["Liability"])]);
  });

  it("makes the rule for a cover that the person can choose and that only refers, and a new price takes it away", () => {
    const refers = (edits: RatingEdit[]) => READ.items.find(({ id }) => id === "kennel-buildings")!.cells.reduce((all, _, cell) => changeResult(READ, all, "kennel-buildings", cell, { state: "refer" }), edits);
    const ruleOf = (edits: RatingEdit[]) => reviewRating({ read: READ, set: SET, edits, settings: RATING_SETTINGS, cases: [], rules: { levels: [7] } }).noPrice;
    const all = refers(RESCUE());
    expect(ruleOf(all)).toMatchObject([{ cover: "Buildings", state: "refers" }]);
    expect(ruleOf(changeResult(READ, all, "kennel-buildings", 0, { state: "built", value: "1.30" }))).toEqual([]);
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
