import { describe, expect, it } from "vitest";
import { loadE4 } from "../../../../eval/e4/build";
import { perfectBuild } from "../../../../eval/e4/perfect-build";
import { builtPlan } from "../../../../test/built-plan";
import { question } from "../../../../test/question-set-builder";
import { withoutInsurer } from "../../../../test/rules-review";
import { checkBundle } from "../../bundle/check";
import { planUnitKey } from "../../bundle/import-plan";
import { bundleRecords } from "../../bundle/mapping";
import { base64ToBytes, templateFileOf } from "../../bundle/templates";
import type { BundleRecord } from "../../bundle/types";
import { builtBundle, builtContent } from "../built-bundle";
import { NO_PARTS, withParts, type AddPart } from "../built-parts";
import { HAND_OVER_TEXT, handOver } from "../hand-over";
import { bundleRules } from "../rules/record";
import { specSections } from "../spec-sections";
import { DOCUMENTS_HAND_OVER_TEXT, documentsPart } from "./hand-over-documents";
import { documentDefaults, NO_CHOICES, reviewDocuments, type DocumentChoices, openWork } from "./review";
import { writeDocument } from "./write";

// The two documents in the built bundle, with the rules that make them. The specification and the set are synthetic (eval/e4).

const SET = withoutInsurer(perfectBuild());
const BUILD = { set: SET, lookups: [] };
const ID = { bundleId: "b-7", builtAt: "2026-12-31T10:00:00.000Z" };
const defaults = documentDefaults(SET, loadE4().sections);
type Own = { statement?: Partial<DocumentChoices>; schedule?: Partial<DocumentChoices> };
const reviewOf = ({ statement, schedule }: Own = {}) =>
  reviewDocuments(defaults, { ...NO_CHOICES, documents: { statement: { ...NO_CHOICES.documents.statement, ...statement }, schedule: { ...NO_CHOICES.documents.schedule, ...schedule } } });
const part = (own?: Own) => documentsPart({ review: reviewOf(own), set: SET });
const added = (own?: Own) => withParts(BUILD, { documents: part(own) }).added;

// Two rules of the specification, which come before the rules of the documents.
const RULES: AddPart = ({ set }) => ({
  parts: {
    rules: bundleRules(
      ["A", "B"].map((reference) => ({ reference, result: { unitId: reference, kind: "refer", quote: reference, reason: reference, authorityLevel: 9, endorsement: null, rules: [[{ measure: "row-count", question: "Prop", column: null, operator: "Greater_Than", testValue: "5" }]] } as unknown as Parameters<typeof bundleRules>[0][number]["result"] })),
      { set, authorityLevel: 9 },
    ).map(({ record }) => ({ record, endorsements: [] })),
  },
});

type Json = Record<string, unknown>;
type RuleBody = { ruleId?: number; priority: number; schemeId: unknown; insurerId: number; enabled: boolean; caseRecordType: string; caseRecordStatus: string; conditions: { conditionTypeName?: string; testValue: string }[]; actions: { actionTypeId: number; parameters: { name: string; value: string }[] }[] };
const ruleOf = ({ body }: BundleRecord) => body as RuleBody;
const valueOf = (rule: RuleBody, name: string) => rule.actions[0]!.parameters.find((one) => one.name === name)?.value;
const timesOf = (own?: Own) => added(own).parts.rules.map(({ record }) => ruleOf(record)).map((rule) => [valueOf(rule, "DocumentName"), rule.caseRecordStatus, rule.caseRecordType]);
const bundleOf = (parts: Parameters<typeof withParts>[1]) => builtBundle(builtContent({ build: withParts(BUILD, parts), file: "s.txt", fileKind: "specification", schemeName: "Synth" }), ID);

describe("the templates", () => {
  it("has the file of each document, as a QSD file for any insurer", () => {
    const { templates } = added().parts;
    expect(templates.map(({ body }) => (body as Json).name)).toEqual(["Statement of Fact", "Policy Schedule"]);
    for (const [index, kind] of (["statement", "schedule"] as const).entries()) {
      const body = templates[index]!.body as Json;
      expect(body).toMatchObject({ type: "QSD", insurerId: 0, enabled: true, attachToEmail: false, limitedToType: null, limitedToStatus: null, generationType: null, generationStatus: null });
      expect(templateFileOf(body, "x")).toMatchObject({ ok: true });
      expect(new TextDecoder().decode(base64ToBytes((body.file as { base64: string }).base64))).toBe(writeDocument(reviewOf().documents[kind].layout));
    }
  });

  it("has no template and no rule for a document that is out, and none for two", () => {
    const { parts } = added({ statement: { isOut: true } });
    expect(parts.templates).toHaveLength(1);
    expect(parts.rules).toHaveLength(1);
    const none = added({ statement: { isOut: true }, schedule: { isOut: true } });
    expect(none.parts).toEqual(NO_PARTS);
    expect(none.reasons).toEqual([]);
    expect(none.notes).toContain(DOCUMENTS_HAND_OVER_TEXT.none);
  });
});

describe("the rules", () => {
  it("makes each document at the times of the specification", () => {
    expect(timesOf()).toEqual([["Statement of Fact", "Quotation", "All"], ["Statement of Fact", "On Cover", "All"], ["Policy Schedule", "On Cover", "All"]]);
  });

  it("uses the times of the person", () => {
    expect(timesOf({ statement: { statuses: ["Pending"], recordType: "Renewal" }, schedule: { statuses: [] } })).toEqual([["Statement of Fact", "Pending", "Renewal"]]);
    expect(added({ schedule: { statuses: [] } }).notes).toContain(DOCUMENTS_HAND_OVER_TEXT.noRule("Policy Schedule"));
  });

  it("names the template exactly, always runs, and sends no email", () => {
    const { parts } = added({ schedule: { title: " Your cover & more " } });
    const last = ruleOf(parts.rules.at(-1)!.record);
    expect(valueOf(last, "DocumentName")).toBe((parts.templates[1]!.body as Json).name);
    expect(valueOf(last, "DocumentName")).toBe("Your cover & more");
    for (const { record, templates } of parts.rules) {
      const rule = ruleOf(record);
      expect([valueOf(rule, "SendEmail"), valueOf(rule, "Visible")]).toEqual(["False", "True"]);
      expect(rule).toMatchObject({ insurerId: 0, enabled: true, conditions: [{ testValue: "true" }], actions: [{ actionTypeId: 23 }] });
      expect(templates).toHaveLength(1);
    }
  });

  it("gives each rule its own ids and priority after the rules of the specification", () => {
    const { rules } = withParts(BUILD, { rules: RULES, documents: part() }).added.parts;
    expect(rules.map(({ record }) => ruleOf(record).priority)).toEqual([1, 2, 3, 4, 5]);
    expect(rules.map(({ record }) => record.unit.sourceId)).toEqual([1, 2, 3, 4, 5]);
    for (const kind of ["condition", "action", "parameter"]) {
      const ids = rules.flatMap(({ record }) => record.sourceIds.filter(({ idKind }) => idKind === kind).map(({ sourceId }) => sourceId));
      expect(new Set(ids).size, kind).toBe(ids.length);
    }
  });

  // The choice is that of the rules part, so no caller can give it to one part only.
  it("gives no rule when the person imports with no rules, and says that no document comes by itself", () => {
    const { parts, notes } = withParts(BUILD, { rules: () => ({ withoutRules: true }), documents: part() }).added;
    expect(parts.templates).toHaveLength(2);
    expect(parts.rules).toEqual([]);
    expect(notes).toEqual(expect.arrayContaining([DOCUMENTS_HAND_OVER_TEXT.noRule("Statement of Fact"), DOCUMENTS_HAND_OVER_TEXT.noRule("Policy Schedule")]));
  });
});

describe("the reasons and the notes", () => {
  it("permits a document with no wording, and names each place", () => {
    const { reasons, notes } = added();
    expect(reasons).toEqual([]);
    const text = notes.find((note) => note.includes("Wording needed") && note.includes('"Policy Schedule"'))!;
    for (const { subject } of reviewOf().wordings.filter(({ document, text: own, isOff }) => document === "schedule" && own === null && !isOff)) expect(text).toContain(subject);
    expect(added({ schedule: { isOut: true } }).notes.join(" ")).not.toContain('"Policy Schedule"');
  });

  it("does not name a text that the person wrote", () => {
    const { subject } = reviewOf().wordings.find(({ document, text }) => document === "schedule" && text === null)!;
    expect(added().notes.join(" ")).toContain(subject);
    const place = added({ schedule: { texts: { [subject]: "The words." } } }).notes.find((note) => note.includes("Wording needed") && note.includes('"Policy Schedule"'));
    expect(place ?? "").not.toContain(`: ${subject}`);
  });

  it("says how many items are open, when each document comes, and when none comes", () => {
    const { notes } = added();
    expect(notes).toContain(DOCUMENTS_HAND_OVER_TEXT.made("Statement of Fact", ["Quotation", "On Cover"], "All"));
    expect(notes).toContain(DOCUMENTS_HAND_OVER_TEXT.never);
    // The list of the review has the same count (openWork). A text to write is no decision, and the note of its document names it.
    const open = openWork(reviewOf()).decisions.length;
    expect(open).toBe(reviewOf().items.filter(({ state, reason }) => state === "needs-decision" && reason !== "wording").length);
    expect(DOCUMENTS_HAND_OVER_TEXT.open(2)).toMatch(/^2 decisions about the documents are open\. They do not block the import\./);
    expect(notes).toContain(DOCUMENTS_HAND_OVER_TEXT.open(open));
    expect(notes).toContain(DOCUMENTS_HAND_OVER_TEXT.uncertain(16));
  });

  it("says that another rule can send the document, and that no logo prints", () => {
    const { notes } = added();
    expect(notes.filter((note) => note.includes("Another rule that sends an email with documents at the same status can send this document too."))).toHaveLength(2);
    expect(notes).toContain(DOCUMENTS_HAND_OVER_TEXT.noLogo);
    expect(notes.join(" ")).not.toContain("..");
  });

  it("says that a referral does not stop a document at Declined or Cancelled", () => {
    expect(added().notes).not.toContain(DOCUMENTS_HAND_OVER_TEXT.also);
    expect(added({ schedule: { statuses: ["Cancelled"] } }).notes).toContain(DOCUMENTS_HAND_OVER_TEXT.also);
  });

  it("names a time of the specification that is not clear", () => {
    const own = documentDefaults(SET, specSections("# 9. Outputs\n\n- Policy Schedule never at quote\n"));
    const { notes } = withParts(BUILD, { documents: documentsPart({ review: reviewDocuments(own, NO_CHOICES), set: SET }) }).added;
    expect(notes).toContain(DOCUMENTS_HAND_OVER_TEXT.unclear("Policy Schedule", "Policy Schedule never at quote"));
    expect(notes.join(" ")).not.toContain("needs a decision");
  });

  it("blocks two documents with one name, because a rule finds a document by its name", () => {
    expect(added({ statement: { title: "policy schedule" } }).reasons).toEqual([DOCUMENTS_HAND_OVER_TEXT.sameName("Policy Schedule")]);
    expect(added({ statement: { title: "policy schedule", isOut: true } }).reasons).toEqual([]);
    expect(added({ statement: { title: "x".repeat(201) } }).reasons).toEqual([DOCUMENTS_HAND_OVER_TEXT.longName(201)]);
  });

  it("blocks a document that names a question that the final set does not have", () => {
    const other = { ...SET, questionPages: [] };
    const { reasons } = documentsPart({ review: reviewOf(), set: SET })({ set: other, parts: added().parts, withoutRules: false });
    expect(reasons).toHaveLength(2);
    expect(reasons![0]).toMatch(/Statement of Fact/);
  });

  it("names a question that came after the review", () => {
    const warnings: AddPart = ({ set }) => ({ set: { ...set, questionPages: set.questionPages.map((page, index) => (index === 0 ? { ...page, questions: [...page.questions, { ...question("Later", "YesNo"), text: "Is it later?" }] } : page)) } });
    expect(withParts(BUILD, { warnings, documents: part() }).added.notes).toContain(DOCUMENTS_HAND_OVER_TEXT.later(["Is it later?"]));
    expect(added().notes.join(" ")).not.toMatch(/after the review/);
  });
});

describe("the bundle", () => {
  it("has the templates before the rules that name them, with the scheme of the bundle, and imports with no open need", async () => {
    const { files, manifest } = await bundleOf({ rules: RULES, documents: part() });
    expect((await checkBundle(files)).problems).toEqual([]);
    expect(manifest.cut.kinds).toEqual(["question-set", "rules", "templates"]);
    const records = bundleRecords(files, manifest);
    const templates = records.filter(({ unit }) => unit.kind === "template");
    expect(templates.map(({ body }) => (body as Json).schemeId)).toEqual(["b-7", "b-7"]);
    expect(manifest.references.filter(({ kind }) => kind === "template").map(({ name, held }) => [name, held])).toEqual([["Statement of Fact", true], ["Policy Schedule", true]]);
    expect(manifest.batches.find(({ kinds }) => kinds.includes("rules"))!.dependsOn).toContain("templates-1.json");
    const plan = builtPlan(files, manifest);
    expect(plan.blocked).toEqual([]);
    expect(plan.steps.map(({ kind }) => kind)).toEqual(["scheme", "templates", "question-set", "publish", "rules"]);
  });

  it("names each place with no wording, on the step of the import that writes the templates", async () => {
    const { files, manifest } = await bundleOf({ documents: part() });
    const notes = builtPlan(files, manifest).steps.find(({ kind }) => kind === "templates")!.notes!.join(" ");
    for (const { subject } of reviewOf().wordings.filter(({ text, isOff }) => text === null && !isOff)) expect(notes).toContain(subject);
    // No token of the files needs an id that the import gives.
    expect(notes).not.toMatch(/Assist (does not change|changes)/);
  });

  it("says what a left-out rule does to its document", async () => {
    const { files, manifest } = await bundleOf({ documents: part() });
    const messages = builtPlan(files, manifest, undefined, { leftOutUnits: [planUnitKey({ kind: "rule", sourceId: 3 })] }).checks.find(({ id }) => id === "import:left-out")!.findings.map(({ message }) => message);
    expect(messages.join()).toMatch(/Rule 3.*"Policy Schedule".*On Cover/);
  });

  it("stays the same with no document", async () => {
    const before = await bundleOf({ rules: RULES });
    const after = await bundleOf({ rules: RULES, documents: part({ statement: { isOut: true }, schedule: { isOut: true } }) });
    expect([...after.files].map(([name, bytes]) => [name, new TextDecoder().decode(bytes)])).toEqual([...before.files].map(([name, bytes]) => [name, new TextDecoder().decode(bytes)]));
  });

  it("goes through the hand over", () => {
    const state = handOver({ result: { build: withParts(BUILD, { documents: part() }), importState: { reasons: [] } }, stopped: false, schemeName: "Synth", fileKind: "specification" });
    expect(state.canGo).toBe(true);
    expect(state.notes).toContain(DOCUMENTS_HAND_OVER_TEXT.never);
    expect(state.notes).not.toContain(HAND_OVER_TEXT.questionsOnly);
  });
});
