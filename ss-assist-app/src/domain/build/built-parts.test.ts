import { describe, expect, it } from "vitest";
import { reviewSet, withoutInsurer } from "../../../test/rules-review";
import { column, question } from "../../../test/question-set-builder";
import { rule, show } from "../../../test/property-owners-set";
import { ratingRecord } from "../bundle/ratings";
import { bundleRecords } from "../bundle/mapping";
import type { QuestionSet } from "../question-set/types";
import { builtBundle, builtContent, contentKey } from "./built-bundle";
import { PART_ORDER, PARTS_TEXT, withParts, type AddPart, type RatingPart } from "./built-parts";
import { HAND_OVER_TEXT, handOver } from "./hand-over";
import { withSchemeId } from "./rules/record";

// The parts of a built bundle that each add to one build (slice 18 Task 9, review O5). All values are synthetic.

const SET = withoutInsurer(reviewSet());
const BUILD = { set: SET, lookups: [] };
const eachQuestion = (set: QuestionSet, change: (one: QuestionSet["questionPages"][number]["questions"][number]) => QuestionSet["questionPages"][number]["questions"][number]) => ({ ...set, questionPages: set.questionPages.map((page) => ({ ...page, questions: page.questions.map(change) })) });
const names = ({ questionPages }: QuestionSet) => questionPages[0]!.questions.map(({ formName }) => formName);
const adds = (name: string, more: object = {}): AddPart => ({ set }) => ({
  set: { ...set, questionPages: set.questionPages.map((page, index) => (index === 0 ? { ...page, questions: [...page.questions, question(name, "YesNo")] } : page)) },
  notes: [`note ${name}`],
  reasons: [`reason ${name}`],
  ...more,
});
const endorsement = (id: number) => ({ unit: { kind: "endorsement" as const, sourceId: id }, sourceIds: [], body: { identifier: `K-${id}` } });

// A rating as Part B of slice 12 gives it: its record names the bundle and its time.
const rating: RatingPart = ({ bundleId, builtAt }) => {
  const made = ratingRecord({ ratingId: 900_000_201, isMainRiskGroup: true, schemeId: 0, insurerId: 0, riskGroupId: 0, recordType: "First Premium", tables: [] }, new Set(), builtAt);
  if (!made.ok) throw new Error(made.reason);
  return { record: withSchemeId(made.record, bundleId), entry: made.entry };
};

describe("withParts", () => {
  it("adds the parts in one order, and each part gets the set of the parts before it", () => {
    expect(PART_ORDER).toEqual(["warnings", "rules", "ratings", "documents"]);
    const seen: unknown[] = [];
    const watch = (name: string): AddPart => (now) => {
      seen.push(names(now.set).slice(names(SET).length));
      return adds(name)(now);
    };
    const { set, added } = withParts(BUILD, { documents: watch("D"), ratings: watch("C"), rules: watch("B"), warnings: watch("A") });
    expect(seen).toEqual([[], ["A"], ["A", "B"], ["A", "B", "C"]]);
    expect(names(set).slice(-4)).toEqual(["A", "B", "C", "D"]);
    expect(added.notes).toEqual(["note A", "note B", "note C", "note D"]);
    expect(added.reasons).toEqual(["reason A", "reason B", "reason C", "reason D"]);
  });

  it("gives a document the set of the same call with no document, so that its review can use that set", () => {
    const parts = { warnings: adds("A"), rules: () => ({}), ratings: adds("C") };
    let seen: QuestionSet | undefined;
    withParts(BUILD, { ...parts, documents: ({ set }) => ((seen = set), {}) });
    expect(seen).toEqual(withParts(BUILD, parts).set);
  });

  it("keeps the records of each part", () => {
    const { added } = withParts(BUILD, { rules: () => ({ parts: { endorsements: [endorsement(1)] } }), ratings: adds("R", { parts: { ratings: [rating], endorsements: [endorsement(2)] } }) });
    expect(added.parts.endorsements.map(({ unit }) => unit.sourceId)).toEqual([1, 2]);
    expect(added.parts.ratings).toEqual([rating]);
    expect(added.parts.rules).toEqual([]);
  });

  it("refuses a part that gives a set without the questions, the columns, or the groups of an earlier part", () => {
    expect(() => withParts(BUILD, { warnings: adds("A"), ratings: () => ({ set: SET }) })).toThrow(/ratings/);
    const moved = { ...SET, questionPages: SET.questionPages.map((page) => ({ ...page, questions: page.questions.map((one) => ({ ...one, columns: [column("New"), ...one.columns] })) })) };
    expect(() => withParts(BUILD, { ratings: () => ({ set: moved }) })).toThrow(/ratings/);
    expect(() => withParts(BUILD, { ratings: () => ({ set: { ...SET, riskGroups: [] } }) })).toThrow(/ratings/);
  });

  it.each<[string, (set: QuestionSet) => QuestionSet]>([
    ["the options", (set) => eachQuestion(set, (one) => ({ ...one, options: [] }))],
    ["a key column", (set) => eachQuestion(set, (one) => ({ ...one, columns: one.columns.map((own) => ({ ...own, key: false })) }))],
    ["the order of the pages", (set) => ({ ...set, questionPages: [...set.questionPages].reverse() })],
    ["a trigger", (set) => ({ ...set, questionPages: set.questionPages.map((page) => ({ ...page, questionTriggers: [] })) })],
    ["a loading", (set) => ({ ...set, riskGroups: set.riskGroups.map((group) => ({ ...group, modifiers: [] })) })],
  ])("refuses a part that changes %s", (_name, change) => {
    const [first] = SET.riskGroups;
    const modifier = { text: "Fee", formName: "Fee_1", isRate: false, isFee: true, insurerValues: null, cancellationCalculation: "None", type: "Loading" } as unknown as (typeof SET.riskGroups)[number]["modifiers"][number];
    const page = { ...SET.questionPages[0]!, questionPageId: "PageNext", questions: [], questionTriggers: [show("Dogs", rule("VetYN", "EQUAL", "String", "Yes"))] };
    const set = { ...SET, questionPages: [...SET.questionPages, page], riskGroups: [{ ...first!, modifiers: [modifier] }] };
    expect(() => withParts({ set, lookups: [] }, { ratings: () => ({ set: structuredClone(set) }) })).not.toThrow();
    expect(() => withParts({ set, lookups: [] }, { ratings: () => ({ set: change(set) }) })).toThrow(/ratings/);
  });

  it("refuses a build that has its parts, because a second call would lose the reasons of the first", () => {
    const one = withParts(BUILD, { rules: () => ({ reasons: ["blocked"] }) });
    expect(() => withParts(one, { ratings: () => ({}) })).toThrow(/one call/);
  });

  it("names each kind that no part gives", () => {
    expect(withParts(BUILD, { rules: () => ({}) }).added.notes).toEqual([PARTS_TEXT.none(["rating or risk group", "document"])]);
    expect(withParts(BUILD, { rules: () => ({}), ratings: () => ({}) }).added.notes).toEqual([PARTS_TEXT.none(["document"])]);
  });
});

describe("the hand over and the bundle of a build with parts", () => {
  const state = (build: Parameters<typeof handOver>[0]["result"]["build"]) => handOver({ result: { build, importState: { reasons: [] } }, stopped: false, schemeName: "Kennels", fileKind: "specification" });

  it("takes the reasons and the notes from the build, so that no caller can forget them", () => {
    const blocked = state(withParts(BUILD, { rules: adds("A") }));
    expect(blocked).toMatchObject({ canGo: false, reasons: ["reason A"] });
    expect(blocked.notes).toContain("note A");
    expect(blocked.notes).not.toContain(HAND_OVER_TEXT.questionsOnly);
    expect(state(BUILD)).toMatchObject({ canGo: true });
    expect(state(BUILD).notes).toContain(HAND_OVER_TEXT.questionsOnly);
  });

  it("gives a rating the id and the time of the bundle, and the key of the content does not have them", async () => {
    const contentOf = (parts: Parameters<typeof withParts>[1]) => builtContent({ build: withParts(BUILD, parts), file: "k.txt", fileKind: "specification", schemeName: "Kennels" });
    const content = contentOf({ ratings: () => ({ parts: { ratings: [rating] } }) });
    expect(await contentKey(content)).toBe(await contentKey(contentOf({ ratings: () => ({ parts: { ratings: [rating] } }) })));
    expect(await contentKey(content)).not.toBe(await contentKey(contentOf({ ratings: () => ({}) })));
    const { files, manifest } = await builtBundle(content, { bundleId: "b-4", builtAt: "2026-12-31T10:00:00.000Z" });
    expect(manifest.cut.kinds).toEqual(["question-set", "ratings"]);
    expect(manifest.ratings).toHaveLength(1);
    const [record] = bundleRecords(files, manifest).filter(({ unit }) => unit.kind === "rating");
    expect(record!.sourceIds).toContainEqual({ path: "schemeId", idKind: "scheme", sourceId: "b-4" });
  });
});
