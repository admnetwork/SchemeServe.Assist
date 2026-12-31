import { describe, expect, it } from "vitest";
import { builtPlan } from "../../../../test/built-plan";
import { loadedFile } from "../../../../test/reference-bundle";
import { KENNEL_SPEC } from "../../../../test/rule-match";
import { adds, listSpec, refer, reviewSet, runMatch, withoutInsurer, type Replies } from "../../../../test/rules-review";
import { removedIdentifiers, REMOVED_TEXT } from "../../bundle/removed-endorsements";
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
import { buildWithRules, RULES_HAND_OVER_TEXT, rulesHandOver } from "./hand-over-rules";
import { matchedUnits, startMatch } from "./match";
import { buildReview } from "./review";
import { decide, NO_CHOICES, type ReviewAction } from "./review-choice";
import { withWarnings } from "./warning-questions";

// The rules, the endorsements, and the warnings of the review in the hand over (slice 18 Task 9). All values are synthetic.

const SET = withoutInsurer(reviewSet());
const ID = { bundleId: "b-9", builtAt: "2026-12-31T10:00:00.000Z" };
const SPEC = `${listSpec("A rule", "B rule", "C rule")}\n## 2. Endorsements\n\n| Ref | Title | Wording summary |\n| --- | --- | --- |\n| K-01 | Turf | Turf is not covered. |\n\n| Ref | Title | Full wording |\n| --- | --- | --- |\n| K-02 | Tin | Tin is not covered. |\n`;
const REPLIES: Replies = {
  "- A": [refer("A rule", "VetYN")],
  "- B": [refer("B rule", "FenceYN", { kind: "warning", authorityLevel: null })],
  "- C": [adds("C rule", "K-01")],
};

function open(text: string, replies: Replies, hasCalls = true) {
  const [sections, set] = [specSections(text), SET];
  const units = matchedUnits(hasCalls ? runMatch(sections, replies, set) : startMatch(sections), set);
  let choices = NO_CHOICES;
  const review = () => buildReview({ units, set, endorsements: specEndorsements(sections), sections, pictures: [], toPlain: (html) => html }, choices);
  return {
    review,
    act: (action: ReviewAction) => void (choices = decide(choices, review(), action)),
    rules: () => rulesHandOver(review(), withWarnings(set, review().accepted.warnings)),
  };
}

const contentOf = (rules: ReturnType<typeof rulesHandOver> | undefined) =>
  builtContent({ build: buildWithRules({ set: SET, lookups: [] }, rules), file: "kennel.txt", fileKind: "specification", schemeName: "Kennels" });
const bodies = (records: readonly BundleRecord[], kind: string) => records.filter(({ unit }) => unit.kind === kind).map(({ body }) => body as Record<string, unknown>);

describe("the rules in the hand over", () => {
  it("has the rule, the endorsements, and the question of the warning in the bundle, with the scheme of the bundle", async () => {
    const { files, manifest } = await builtBundle(contentOf(open(SPEC, REPLIES).rules()), ID);
    expect((await checkBundle(files)).problems).toEqual([]);
    expect(manifest.cut.kinds).toEqual(["question-set", "rules", "endorsements"]);
    const records = bundleRecords(files, manifest);
    expect(bodies(records, "rule")).toHaveLength(3);
    expect(bodies(records, "rule").slice(1, 2)).toMatchObject([{ schemeId: "b-9", insurerId: 0, enabled: true, priority: 2, caseRecordType: "All", caseRecordStatus: "Quotation", actions: [{ parameters: [{ name: "AuthLevel", value: "9" }, { name: "Reason", value: "A rule" }] }] }]);
    expect(bodies(records, "endorsement").map(({ identifier, schemeId }) => [identifier, schemeId])).toEqual([["K-01", "b-9"], ["K-02", "b-9"]]);
    expect(JSON.stringify(bodies(records, "page"))).toContain("B rule");
  });

  it("puts the mark in the text of an endorsement with no full wording, and not in a complete one", () => {
    const { parts } = open(SPEC, REPLIES).rules();
    expect(parts.endorsements.map(({ body }) => (body as { body: string }).body)).toEqual([`${WORDING_NEEDED}. Turf is not covered.`, "Tin is not covered."]);
    expect(parts.endorsements.map(needsWordingMark)).toEqual([true, false]);
  });

  // Slice 18 Task 11. No trigger adds K-02, so only a person adds it, and no rule removes it.
  it("removes the endorsement of the trigger first, adds it last, never names an endorsement that only a person adds, and says so", () => {
    const { parts, notes } = open(SPEC, REPLIES).rules();
    const values = parts.rules.map(({ record }) => (record.body as { actions: { parameters: { name: string; value: string }[] }[] }).actions.flatMap(({ parameters }) => parameters.filter(({ name }) => name === "EndorsementValue").map(({ value }) => value)));
    expect(values).toEqual([["K-01"], [], ["K-01"]]);
    expect(removedIdentifiers(parts.rules.map(({ record }) => record))).toEqual(["K-01"]);
    expect(parts.rules.map(({ endorsements }) => endorsements)).toEqual([[parts.endorsements[0]!.unit.sourceId], [], [parts.endorsements[0]!.unit.sourceId]]);
    expect(notes).toContain(REMOVED_TEXT(["K-01"]));
    expect(REMOVED_TEXT(["K-01"])).toMatch(/At each quote.*K-01.*did not test/);
  });

  it("names the endorsements that the rules remove on the rules step of the import", async () => {
    const { files, manifest } = await builtBundle(contentOf(open(SPEC, REPLIES).rules()), ID);
    expect(builtPlan(files, manifest).steps.find(({ kind }) => kind === "rules")?.notes).toEqual([REMOVED_TEXT(["K-01"])]);
    const none = await builtBundle(contentOf(open(SPEC, { ...REPLIES, "- C": [] }).rules()), ID);
    expect(builtPlan(none.files, none.manifest).steps.find(({ kind }) => kind === "rules")?.notes).toBeUndefined();
  });

  // SchemeServe reads "K-01/K-02" as two identifiers, so the rule could remove K-02, which only a person adds. Task 10 refuses the record.
  it("gives no rule for an identifier that SchemeServe reads as two", () => {
    const rules = open(SPEC.replace("K-01", "K-01/K-02"), { ...REPLIES, "- C": [adds("C rule", "K-01/K-02")] }).rules();
    expect(rules.parts.rules).toHaveLength(1);
    expect(rules.reasons).toEqual([RULES_HAND_OVER_TEXT.decisions(1, [{ title: "1. Rules", count: 1 }])]);
  });

  it("gives an import that writes the endorsements before the rules, and names the texts with the mark", async () => {
    const { files, manifest } = await builtBundle(contentOf(open(SPEC, REPLIES).rules()), ID);
    const { steps, blocked } = builtPlan(files, manifest);
    expect(blocked).toEqual([]);
    expect(steps.map(({ kind }) => kind)).toEqual(["scheme", "endorsements", "question-set", "publish", "rules"]);
    expect(steps.find(({ kind }) => kind === "endorsements")?.notes?.join(" ")).toMatch(/Wording needed.*K-01: Turf/);
    expect(steps.find(({ kind }) => kind === "endorsements")?.notes?.join(" ")).not.toContain("K-02");
  });

  it("gives the same import from the downloaded zip", async () => {
    const { files, manifest } = await builtBundle(contentOf(open(SPEC, REPLIES).rules()), ID);
    const loaded = [];
    for await (const { name, bytes } of bundleDownloads(files, manifest, { shape: "zip", zipName: "a.zip", summary: bundleSummary(manifest) })) loaded.push(loadedFile(name, bytes));
    const read = await readBundleFiles(loaded);
    if (!read.ok) throw new Error(JSON.stringify(read));
    const check = await checkBundle(read.files);
    expect(check.problems).toEqual([]);
    expect(builtPlan(read.files, check.manifest!)).toEqual(builtPlan(files, manifest));
  });

  it("does not say that a parameter can be deleted, because no scheme gave these rules", async () => {
    const { manifest } = await builtBundle(contentOf(open(SPEC, REPLIES).rules()), ID);
    expect(bundleSummary(manifest)).toContain("3 rules");
    expect(bundleSummary(manifest)).not.toContain(SUMMARY_TEXT.deletedParameters);
  });

  it("changes nothing with no rule and no endorsement", async () => {
    const plain = await builtBundle(builtContent({ build: { set: SET, lookups: [] }, file: "kennel.txt", fileKind: "specification", schemeName: "Kennels" }), ID);
    const none = open(listSpec("A rule"), { "- A": [] }).rules();
    for (const rules of [none, undefined]) expect(await builtBundle(contentOf(rules), ID)).toEqual(plain);
    expect(plain.manifest.cut.kinds).toEqual(["question-set"]);
  });
});

describe("the block of the hand over", () => {
  const state = (rules: ReturnType<typeof rulesHandOver>) => handOver({ result: { build: buildWithRules({ set: SET, lookups: [] }, rules), importState: { reasons: [] } }, stopped: false, schemeName: "Kennels", fileKind: "specification", rules });

  it("counts the open decisions and names their sections, and goes away after the last decision", () => {
    const review = open(KENNEL_SPEC, {});
    expect(state(review.rules())).toMatchObject({ canGo: false, reasons: [RULES_HAND_OVER_TEXT.decisions(2, [{ title: "3. Limits", count: 2 }])] });
    expect(RULES_HAND_OVER_TEXT.decisions(2, [{ title: "3. Limits", count: 2 }])).toMatch(/2 .*"3\. Limits"/);
    review.act({ do: "level", ids: review.review().items.map(({ id }) => id), level: 5 });
    expect(state(review.rules())).toMatchObject({ canGo: true, reasons: [] });
    expect(review.rules().parts.rules).toHaveLength(5);
  });

  it("blocks while a unit has no call yet, with another reason than a decision", () => {
    const { reasons } = open(KENNEL_SPEC, {}, false).rules();
    expect(reasons).toHaveLength(1);
    expect(reasons[0]).toMatch(/wait/);
  });

  it("does not say that Assist builds no rule when the build has rules", () => {
    const { notes } = state(open(SPEC, REPLIES).rules());
    expect(notes).not.toContain(HAND_OVER_TEXT.questionsOnly);
    expect(notes).toContain(RULES_HAND_OVER_TEXT.built(3, 2, 1));
  });
});

it("never puts a referral with no level in the bundle", () => {
  const { review } = open(listSpec("A rule"), { "- A": [refer("A rule", "VetYN")] });
  const now = review();
  const noLevel = now.accepted.rules.map((one) => ({ ...one, result: { ...one.result, authorityLevel: null } }));
  expect(() => rulesHandOver({ ...now, accepted: { ...now.accepted, rules: noLevel } }, withWarnings(SET, []))).toThrow(/level/);
});

it("names a warning that the hand over cannot add, and blocks", () => {
  const now = open(SPEC, REPLIES).review();
  const [warning] = now.accepted.warnings;
  const { reasons } = rulesHandOver(now, { set: SET, added: [], notAdded: [{ id: warning!.id, reason: "No place." }] });
  expect(reasons).toEqual([RULES_HAND_OVER_TEXT.warningOut("B rule", "No place.")]);
});

it("puts an endorsement before a rule that names it", async () => {
  const { parts } = open(SPEC, REPLIES).rules();
  const [rule] = parts.rules;
  const content = contentOf(undefined);
  const { manifest } = await builtBundle({ ...content, parts: { ...parts, rules: [{ ...rule!, endorsements: [parts.endorsements[0]!.unit.sourceId] }] } }, ID);
  expect(manifest.batches.find(({ file }) => file === "rules-1.json")?.dependsOn).toContain("endorsements-1.json");
});

