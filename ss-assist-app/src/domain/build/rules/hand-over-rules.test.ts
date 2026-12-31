import { describe, expect, it } from "vitest";
import { builtPlan } from "../../../../test/built-plan";
import { loadedFile } from "../../../../test/reference-bundle";
import { KENNEL_SPEC } from "../../../../test/rule-match";
import { test } from "../../../../test/rule-result";
import { adds, listSpec, refer, reviewSet, runMatch, withoutInsurer, type Replies } from "../../../../test/rules-review";
import { planUnitKey } from "../../bundle/import-plan";
import { NO_INCLUDE_TEXT, removedIdentifiers, REMOVED_TEXT, STAYS_TEXT } from "../../bundle/removed-endorsements";
import { NO_RULES_TEXT } from "../../bundle/origin";
import { needsWordingMark, WORDING_NEEDED } from "../../bundle/wording-needed";
import { checkBundle } from "../../bundle/check";
import { bundleRecords } from "../../bundle/mapping";
import { bundleSummary, SUMMARY_TEXT } from "../../bundle/summary";
import { bundleDownloads } from "../../bundle/shape";
import { readBundleFiles } from "../../bundle/read";
import type { BundleRecord } from "../../bundle/types";
import { builtBundle, builtContent } from "../built-bundle";
import { HAND_OVER_TEXT, handOver } from "../hand-over";
import { specSections } from "../spec-sections";
import { specEndorsements } from "./endorsement-record";
import { PARTS_TEXT, withParts } from "../built-parts";
import { RULES_HAND_OVER_TEXT, rulesParts } from "./hand-over-rules";
import { decisionGroups } from "./decision-groups";
import { matchedUnits, startMatch } from "./match";
import { buildReview } from "./review";
import { decide, NO_CHOICES, type ReviewAction } from "./review-choice";

// The rules, the endorsements, and the warnings of the review in the hand over (slice 18 Task 9). All values are synthetic.

const SET = withoutInsurer(reviewSet());
const ID = { bundleId: "b-9", builtAt: "2026-12-31T10:00:00.000Z" };
const SPEC = `${listSpec("A rule", "B rule", "C rule")}\n## 2. Endorsements\n\n| Ref | Title | Wording summary |\n| --- | --- | --- |\n| K-01 | Turf | Turf is not covered. |\n\n| Ref | Title | Full wording |\n| --- | --- | --- |\n| K-02 | Tin | Tin is not covered. |\n`;
const REPLIES: Replies = {
  "- A": [refer("A rule", "VetYN")],
  "- B": [refer("B rule", "FenceYN", { kind: "warning", authorityLevel: null })],
  "- C": [adds("C rule", "K-01")],
};

// The count of the choices to make, as the review shows it.
const counted = <T extends Parameters<typeof decisionGroups>[0]>(review: T) => ({ ...review, toMake: decisionGroups(review, () => []).toMake });

function open(text: string, replies: Replies, hasCalls = true) {
  const [sections, set] = [specSections(text), SET];
  const units = matchedUnits(hasCalls ? runMatch(sections, replies, set) : startMatch(sections), set);
  let choices = NO_CHOICES;
  const review = () => buildReview({ units, set, endorsements: specEndorsements(sections), sections, pictures: [], toPlain: (html) => html }, choices);
  return {
    review,
    act: (action: ReviewAction) => void (choices = decide(choices, review(), action)),
    build: (withoutRules = false) => withParts({ set, lookups: [] }, rulesParts(counted(review()), { withoutRules })),
  };
}

type Build = Parameters<typeof builtContent>[0]["build"];
const PLAIN: Build = { set: SET, lookups: [] };
const contentOf = (build: Build) =>
  builtContent({ build, file: "kennel.txt", fileKind: "specification", schemeName: "Kennels" });
const bodies = (records: readonly BundleRecord[], kind: string) => records.filter(({ unit }) => unit.kind === kind).map(({ body }) => body as Record<string, unknown>);

describe("the rules in the hand over", () => {
  it("has the rule, the endorsements, and the question of the warning in the bundle, with the scheme of the bundle", async () => {
    const { files, manifest } = await builtBundle(contentOf(open(SPEC, REPLIES).build()), ID);
    expect((await checkBundle(files)).problems).toEqual([]);
    expect(manifest.cut.kinds).toEqual(["question-set", "rules", "endorsements"]);
    const records = bundleRecords(files, manifest);
    expect(bodies(records, "rule")).toHaveLength(3);
    expect(bodies(records, "rule").slice(1, 2)).toMatchObject([{ schemeId: "b-9", insurerId: 0, enabled: true, priority: 2, caseRecordType: "All", caseRecordStatus: "Quotation", actions: [{ parameters: [{ name: "AuthLevel", value: "9" }, { name: "Reason", value: "A rule" }] }] }]);
    expect(bodies(records, "endorsement").map(({ identifier, schemeId }) => [identifier, schemeId])).toEqual([["K-01", "b-9"], ["K-02", "b-9"]]);
    expect(JSON.stringify(bodies(records, "page"))).toContain("B rule");
  });

  it("says that the check against the whole specification still runs or failed, and does not wait for it", () => {
    const review = counted(open(SPEC, REPLIES).review());
    const notesWith = (oppositeCheck?: "running" | "failed" | "done", withoutRules = false) => {
      const { notes = [], reasons } = withParts({ set: SET, lookups: [] }, rulesParts({ ...review, oppositeCheck }, { withoutRules })).added;
      expect(reasons ?? []).toEqual([]);
      return notes.filter((note) => Object.values<string>(RULES_HAND_OVER_TEXT.opposites).includes(note));
    };
    expect(notesWith("running")).toEqual([RULES_HAND_OVER_TEXT.opposites.running]);
    expect(notesWith("running")[0]).toMatch(/can still find a text that does not agree with a rule.*After the import, you must correct such a rule by hand/);
    expect(notesWith("failed")).toEqual([RULES_HAND_OVER_TEXT.opposites.failed]);
    expect([notesWith("done"), notesWith(), notesWith("running", true)]).toEqual([[], [], []]);
  });

  it("puts the mark in the text of an endorsement with no full wording, and not in a complete one", () => {
    const { parts } = open(SPEC, REPLIES).build().added;
    expect(parts.endorsements.map(({ body }) => (body as { body: string }).body)).toEqual([`${WORDING_NEEDED}. Turf is not covered.`, "Tin is not covered."]);
    expect(parts.endorsements.map(needsWordingMark)).toEqual([true, false]);
  });

  it("names the wording that has the name of a question that the person took out", () => {
    const text = SPEC.replace("Turf is not covered.", "Turf is not covered for [OtherVetYN_Value]. See [OtherVetYN_Old].").replace("Tin is not covered.", "Tin is not covered for [VetYN].");
    const notesOf = (withoutRules: boolean, ...gone: [string, string][]) => withParts({ set: SET, lookups: [] }, rulesParts(counted(open(text, REPLIES).review()), { withoutRules, gone: new Map(gone) })).added.notes;
    const line = RULES_HAND_OVER_TEXT.goneInWording(["K-01"], [["OtherVetYN", "VetYN"]]);
    expect(line).toContain("OtherVetYN to VetYN");
    expect(notesOf(false, ["OtherVetYN", "VetYN"], ["OtherFenceYN", "FenceYN"])).toContain(line);
    expect(notesOf(false, ["OtherFenceYN", "FenceYN"]).join(" ")).not.toContain("took out");
    // The bundle then has no endorsement.
    expect(notesOf(true, ["OtherVetYN", "VetYN"]).join(" ")).not.toContain("took out");
  });

  // Slice 18 Task 11. No trigger adds K-02, so only a person adds it, and no rule removes it.
  it("removes the endorsement of the trigger first, adds it last, never names an endorsement that only a person adds, and says so", () => {
    const { parts, notes } = open(SPEC, REPLIES).build().added;
    const values = parts.rules.map(({ record }) => (record.body as { actions: { parameters: { name: string; value: string }[] }[] }).actions.flatMap(({ parameters }) => parameters.filter(({ name }) => name === "EndorsementValue").map(({ value }) => value)));
    expect(values).toEqual([["K-01"], [], ["K-01"]]);
    expect(removedIdentifiers(parts.rules.map(({ record }) => record))).toEqual(["K-01"]);
    expect(parts.rules.map(({ endorsements }) => endorsements)).toEqual([[parts.endorsements[0]!.unit.sourceId], [], [parts.endorsements[0]!.unit.sourceId]]);
    expect(notes).toContain(REMOVED_TEXT(["K-01"]));
    expect(REMOVED_TEXT(["K-01"])).toMatch(/At each quote.*K-01.*did not test/);
  });

  it("names the endorsements that the rules remove on the rules step of the import", async () => {
    const { files, manifest } = await builtBundle(contentOf(open(SPEC, REPLIES).build()), ID);
    expect(builtPlan(files, manifest).steps.find(({ kind }) => kind === "rules")?.notes).toEqual([REMOVED_TEXT(["K-01"])]);
    const none = await builtBundle(contentOf(open(SPEC, { ...REPLIES, "- C": [] }).build()), ID);
    expect(builtPlan(none.files, none.manifest).steps.find(({ kind }) => kind === "rules")?.notes).toBeUndefined();
  });

  // One rule removes one endorsement, so a choice at the import about one endorsement has no effect on another one.
  describe("when the person leaves out a part of it at the import", () => {
    const kept = async () => {
      const { files, manifest } = await builtBundle(contentOf(open(SPEC.replace("- C rule", "- C rule\n- D rule"), { ...REPLIES, "- D": [adds("D rule", "K-02")] }).build()), ID);
      const named = bundleRecords(files, manifest).flatMap(({ unit, body }) => {
        const values = unit.kind === "rule" ? (body as { actions: { parameters: { name: string; value: string }[] }[] }).actions.flatMap(({ parameters }) => parameters.filter(({ name }) => name === "EndorsementValue")) : [];
        return values.map(({ value }) => ({ value, key: planUnitKey(unit) }));
      });
      const keysOf = (identifier: string) => named.filter(({ value }) => value === identifier).map(({ key }) => key);
      const endorsementKey = (identifier: string) => planUnitKey(bundleRecords(files, manifest).find(({ unit, body }) => unit.kind === "endorsement" && (body as { identifier: string }).identifier === identifier)!.unit);
      const plan = (...left: string[]) => builtPlan(files, manifest, undefined, { leftOutUnits: left });
      const notes = (made: ReturnType<typeof plan>) => made.steps.find(({ kind }) => kind === "rules")?.notes ?? [];
      return { keysOf, endorsementKey, plan, notes };
    };

    it("keeps the rule that removes another endorsement", async () => {
      const { keysOf, endorsementKey, plan, notes } = await kept();
      const made = plan(endorsementKey("K-01"));
      const out = made.leftOut.map(({ key }) => key);
      expect(keysOf("K-01").every((key) => out.includes(key))).toBe(true);
      expect(keysOf("K-02").some((key) => out.includes(key))).toBe(false);
      expect(notes(made)).toEqual([REMOVED_TEXT(["K-02"])]);
    });

    it("leaves out the rule that removes an endorsement when no rule adds it", async () => {
      const { keysOf, plan, notes } = await kept();
      const [remove, add] = keysOf("K-01");
      const made = plan(add!);
      expect(made.leftOut).toContainEqual(expect.objectContaining({ key: remove, by: "dependency", reason: NO_INCLUDE_TEXT(["K-01"]) }));
      expect(notes(made)).toEqual([REMOVED_TEXT(["K-02"])]);
    });

    it("says that an endorsement stays when only its removal is out", async () => {
      const { keysOf, plan, notes } = await kept();
      expect(notes(plan(keysOf("K-01")[0]!))).toEqual([REMOVED_TEXT(["K-02"]), STAYS_TEXT(["K-01"])]);
    });
  });

  // SchemeServe reads "K-01/K-02" as two identifiers, so the rule could remove K-02, which only a person adds. Task 10 refuses the record.
  it("says that an endorsement stays only when the place of the removal still gets it: the case, or the rows of one question", async () => {
    const replies = { ...REPLIES, "- A": [adds("A rule", "K-01", { anyOf: [[test("Kennels_Roof", "is", "Thatch")]] })] };
    const { files, manifest } = await builtBundle(contentOf(open(SPEC, replies).build()), ID);
    const rules = bundleRecords(files, manifest).filter(({ unit }) => unit.kind === "rule");
    const isRows = ({ body }: BundleRecord) => JSON.stringify((body as { conditions: unknown }).conditions).includes('"Kennels"');
    const isRemoval = (record: BundleRecord) => removedIdentifiers([record]).length > 0;
    const notes = (left: BundleRecord[]) => builtPlan(files, manifest, undefined, { leftOutUnits: left.map(({ unit }) => planUnitKey(unit)) }).steps.find(({ kind }) => kind === "rules")?.notes;
    expect(rules.map((record) => [isRemoval(record), isRows(record)])).toEqual([[true, false], [true, true], [false, true], [false, false]]);
    expect(notes(rules.filter(isRows))).toEqual([REMOVED_TEXT(["K-01"])]);
    expect(notes(rules.filter((record) => isRows(record) && isRemoval(record)))).toEqual([REMOVED_TEXT(["K-01"]), STAYS_TEXT(["K-01"])]);
  });

  it("gives no rule for an identifier that SchemeServe reads as two", () => {
    const rules = open(SPEC.replace("K-01", "K-01/K-02"), { ...REPLIES, "- C": [adds("C rule", "K-01/K-02")] }).build().added;
    expect(rules.parts.rules).toHaveLength(1);
    expect(rules.reasons).toEqual([RULES_HAND_OVER_TEXT.decisions(1, ["1. Rules"])]);
  });

  it("gives an import that writes the endorsements before the rules, and names the texts with the mark", async () => {
    const { files, manifest } = await builtBundle(contentOf(open(SPEC, REPLIES).build()), ID);
    const { steps, blocked } = builtPlan(files, manifest);
    expect(blocked).toEqual([]);
    expect(steps.map(({ kind }) => kind)).toEqual(["scheme", "endorsements", "question-set", "publish", "rules"]);
    expect(steps.find(({ kind }) => kind === "endorsements")?.notes?.join(" ")).toMatch(/Wording needed.*K-01: Turf/);
    expect(steps.find(({ kind }) => kind === "endorsements")?.notes?.join(" ")).not.toContain("K-02");
  });

  it("gives the same import from the downloaded zip", async () => {
    const { files, manifest } = await builtBundle(contentOf(open(SPEC, REPLIES).build()), ID);
    const loaded = [];
    for await (const { name, content } of bundleDownloads(files, manifest, { shape: "zip", zipName: "a.zip", summary: bundleSummary(manifest) })) loaded.push(loadedFile(name, new Uint8Array(await (content as Blob).arrayBuffer())));
    const read = await readBundleFiles(loaded);
    if (!read.ok) throw new Error(JSON.stringify(read));
    const check = await checkBundle(read.files);
    expect(check.problems).toEqual([]);
    expect(builtPlan(read.files, check.manifest!)).toEqual(builtPlan(files, manifest));
  });

  it("does not say that a parameter can be deleted, because no scheme gave these rules", async () => {
    const { manifest } = await builtBundle(contentOf(open(SPEC, REPLIES).build()), ID);
    expect(bundleSummary(manifest)).toContain("3 rules");
    expect(bundleSummary(manifest)).not.toContain(SUMMARY_TEXT.deletedParameters);
  });

  it("changes nothing with no rule and no endorsement", async () => {
    const plain = await builtBundle(contentOf(PLAIN), ID);
    expect(await builtBundle(contentOf(open(listSpec("A rule"), { "- A": [] }).build()), ID)).toEqual(plain);
    expect(plain.manifest.cut.kinds).toEqual(["question-set"]);
  });
});

describe("the block of the hand over", () => {
  const state = (build: Build) => handOver({ result: { build, importState: { reasons: [] } }, stopped: false, schemeName: "Kennels", fileKind: "specification" });

  it("counts the open decisions and names their sections, and goes away after the last decision", () => {
    const review = open(KENNEL_SPEC, {});
    expect(state(review.build())).toMatchObject({ canGo: false, reasons: [RULES_HAND_OVER_TEXT.decisions(1, ["3. Limits"])] });
    // Two referrals with no level are one choice, as in the review.
    expect(review.build().added.reasons[0]).toMatch(/^1 decision about the rules is open\..*"3\. Limits"/);
    review.act({ do: "level", ids: review.review().items.map(({ id }) => id), level: 5 });
    expect(state(review.build())).toMatchObject({ canGo: true, reasons: [] });
    expect(review.build().added.parts.rules).toHaveLength(5);
  });

  it("blocks while a unit has no call yet, with another reason than a decision", () => {
    const { reasons } = open(KENNEL_SPEC, {}, false).build().added;
    expect(reasons).toHaveLength(1);
    expect(reasons[0]).toMatch(/wait.*Press "Go on with the reading"/);
  });

  it("does not say that Assist builds no rule when the build has rules", () => {
    const { notes } = state(open(SPEC, REPLIES).build());
    expect(notes).not.toContain(HAND_OVER_TEXT.questionsOnly);
    expect(notes).toEqual(expect.arrayContaining([RULES_HAND_OVER_TEXT.warnings(1), RULES_HAND_OVER_TEXT.built(2, 1, 2)]));
    // A rule that removes an endorsement does not come from the specification.
    expect(notes.join(" ")).toContain("The bundle has 2 rules and 2 endorsements from the specification, and 1 rule that removes an endorsement before a trigger adds it again.");
  });

  it("has no note with a count of 0", () => {
    const { notes } = open(listSpec("A rule"), { "- A": [refer("A rule", "VetYN")] }).build().added;
    expect(notes).toEqual(["The bundle has 1 rule from the specification.", PARTS_TEXT.none(["rating or risk group", "document"])]);
  });
});

it("never puts a referral with no level in the bundle", () => {
  const { review } = open(listSpec("A rule"), { "- A": [refer("A rule", "VetYN")] });
  const now = review();
  const noLevel = now.accepted.rules.map((one) => ({ ...one, result: { ...one.result, authorityLevel: null } }));
  expect(() => withParts({ set: SET, lookups: [] }, rulesParts({ ...counted(now), accepted: { ...now.accepted, rules: noLevel } }))).toThrow(/level/);
});

it("names a warning that the hand over cannot add, and blocks", () => {
  const now = open(SPEC, REPLIES).review();
  const [warning] = now.accepted.warnings;
  // The condition of the warning names a question that the set does not have.
  const rules = warning!.result.rules.map((tests) => tests.map((one) => ({ ...one, question: "GoneYN" })));
  const { reasons } = withParts({ set: SET, lookups: [] }, rulesParts({ ...counted(now), accepted: { ...now.accepted, warnings: [{ ...warning!, result: { ...warning!.result, rules } }] } })).added;
  expect(reasons).toHaveLength(1);
  expect(reasons[0]).toMatch(/^Assist cannot add the question of the warning "B rule"\./);
});

it("puts an endorsement before a rule that names it", async () => {
  const { parts } = open(SPEC, REPLIES).build().added;
  const [rule] = parts.rules;
  const content = contentOf(PLAIN);
  const { manifest } = await builtBundle({ ...content, parts: { ...parts, rules: [{ ...rule!, endorsements: [parts.endorsements[0]!.unit.sourceId] }] } }, ID);
  expect(manifest.batches.find(({ file }) => file === "rules-1.json")?.dependsOn).toContain("endorsements-1.json");
});


describe("the review before the rules are read (review R1 of Task 9)", () => {
  const state = (build: Build) => handOver({ result: { build, importState: { reasons: [] } }, stopped: false, schemeName: "Kennels", fileKind: "specification" });
  const notStarted = (withoutRules = false) => {
    const review = buildReview({ units: [], set: SET, endorsements: specEndorsements(specSections(SPEC)), sections: specSections(SPEC), pictures: [], toPlain: (html) => html }, NO_CHOICES);
    return withParts({ set: SET, lookups: [] }, rulesParts(counted(review), { withoutRules }));
  };

  it("blocks, because Assist did not read the rules yet", () => {
    expect(state(notStarted())).toMatchObject({ canGo: false, reasons: [RULES_HAND_OVER_TEXT.notRead] });
  });

  it("goes on with no rules only when the person chooses it, also with open decisions, and the bundle and the import say so", async () => {
    for (const build of [notStarted(true), open(KENNEL_SPEC, {}).build(true), open(SPEC, REPLIES).build(true)]) {
      expect(state(build)).toMatchObject({ canGo: true, reasons: [] });
      expect(state(build).notes).toContain(NO_RULES_TEXT);
      expect(build.set).toEqual(SET);
      const { files, manifest } = await builtBundle(contentOf(build), ID);
      expect(manifest.cut.kinds).toEqual(["question-set"]);
      expect(manifest.origin).toMatchObject({ withoutRules: true });
      expect((await checkBundle(files)).problems).toEqual([]);
      expect(bundleSummary(manifest)).toContain(NO_RULES_TEXT);
      expect(builtPlan(files, manifest).steps.find(({ kind }) => kind === "scheme")?.notes).toContain(NO_RULES_TEXT);
    }
    const { manifest } = await builtBundle(contentOf(open(SPEC, REPLIES).build()), ID);
    expect(bundleSummary(manifest)).not.toContain(NO_RULES_TEXT);
  });
});

it("names the items that are not built, with their sections, and does not block (review R2 of Task 9)", () => {
  const spec = `${listSpec("A rule", "B rule")}\n## 2. Endorsements\n\n| Ref | Title | Wording |\n| --- | --- | --- |\n| K/01 | Turf | Text. |\n`;
  const review = open(spec, { "- A": [refer("A rule", "VetYN")], "- B": [refer("B rule", "NoSuchQuestion")] });
  const count = review.review().items.filter(({ state }) => state === "not-built").length;
  expect(count).toBeGreaterThan(0);
  const note = review.build().added.notes.find((text) => /not in the bundle/.test(text));
  expect(note).toContain(`${count} item`);
  expect(note).toContain('"2. Endorsements" (1)');
  expect(open(SPEC, REPLIES).build().added.notes.join(" ")).not.toMatch(/not in the bundle/);
});

it("gives words for a part of the specification with no section title", () => {
  expect(RULES_HAND_OVER_TEXT.decisions(1, [""])).toContain("a part with no title");
});

// Slice 18: a suggested question that a decline or a referral uses.
describe("a suggested question that a referral uses", () => {
  const optional: typeof SET = { ...SET, questionPages: SET.questionPages.map((page) => ({ ...page, questions: page.questions.map((one) => ({ ...one, required: false })) })) };
  const vet = { id: "s-vet", sectionId: "s1", quote: "A rule", text: "The VetYN", name: "VetYN", table: null, page: null };
  const made = (options: Parameters<typeof rulesParts>[1] = {}) => withParts({ set: optional, lookups: [] }, rulesParts(counted(open(SPEC, REPLIES).review()), { suggested: [vet], ...options }));
  const isRequired = ({ set }: { set: typeof SET }) => set.questionPages.flatMap(({ questions }) => questions).find(({ formName }) => formName === "VetYN")!.required;

  it("is required in the set of the bundle, before the rating reads that set", () => {
    let seen: boolean | undefined;
    withParts({ set: optional, lookups: [] }, { ...rulesParts(counted(open(SPEC, REPLIES).review()), { suggested: [vet] }), ratings: ({ set }) => ((seen = isRequired({ set })), {}) });
    expect([isRequired(made()), seen]).toEqual([true, true]);
  });

  it("is optional by the choice of the person", () => {
    expect(isRequired(made({ required: new Map([["s-vet", "optional"]]) }))).toBe(false);
  });

  it("is optional when the person imports with no rules", () => {
    expect(isRequired(made({ withoutRules: true }))).toBe(false);
  });
});
