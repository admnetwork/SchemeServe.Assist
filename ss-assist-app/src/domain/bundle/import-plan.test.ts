import { describe, expect, it } from "vitest";
import { BLOCKED_UNITS, extraRule, keyOf, MANIFEST, OFFSET, plan, RESOLVING, TEMPLATE_31_BODY, variantPlan } from "../../../test/import-plan";
import { BUILT_SCHEME, builtBundle } from "../../../test/built-bundle";
import { TARGET_SCHEME } from "../../../test/target-scheme";
import { validateProposal } from "../validate-proposal";
import { importProposal, planUnitKey, type ImportPlan } from "./import-plan";
import { mappingKey, SAME_ID_KINDS, type MappingChoice } from "./mapping";
import type { BundleRecord } from "./types";
import { RECORDS, SCHEME_10A, TARGET } from "../../../test/import-plan";
import { buildImportPlan, NO_EDITS, type ImportEdits } from "./import-plan";
import { buildMappings, NOTES_LOOKUP_TEXT, reviewMappings } from "./mapping";
import { SETTINGS_ACCESS_TEXT, WITHOUT_SETTINGS_CODE } from "./settings-access";
import { TEMPLATE_IDS_TEXT } from "./template-ids";

// Slice 7 Task 8: the import proposal. The fixture is in test/import-plan.ts.

function proposalOf(built: ImportPlan) {
  return importProposal(built, { manifest: MANIFEST, accountId: 4471, sources: [], notRead: [] });
}

const READY = (): ImportPlan => plan(RESOLVING, { leftOutUnits: BLOCKED_UNITS });

function step(built: ImportPlan, key: string) {
  const found = built.steps.find((item) => item.key === key);
  if (!found) throw new Error(`no step ${key}`);
  return found;
}

describe("buildImportPlan: the steps", () => {
  it("has one step per kind per batch, in the order insurers, scheme, lookups, endorsements, templates, question set, Publish, rules", () => {
    const built = READY();
    expect(built.steps.map(({ key }) => key)).toEqual([
      "insurers",
      "scheme",
      "empty-lookups",
      "lookups:lookups-1.json",
      "lookups:lookups-2.json",
      "endorsements:endorsements-1.json",
      "templates:templates-1.json",
      "question-set:question-set-1.json",
      "publish",
      "rules:rules-1.json",
      "rules:rules-2.json",
    ]);
    expect(built.steps.map(({ n }) => n)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]);
  });

  it("does not make the lookups of an exported bundle wait for the scheme step", () => {
    const built = READY();
    const { n } = step(built, "scheme");
    for (const key of ["empty-lookups", "lookups:lookups-1.json", "lookups:lookups-2.json"]) expect(step(built, key).dependsOn).not.toContain(n);
  });

  it("makes each lookup of a built bundle wait for the scheme step, also one that the person creates empty", async () => {
    const { manifest, records } = await builtBundle("b-built-1");
    for (const [kind, choices] of [["lookups", []], ["empty-lookups", [[mappingKey("lookup", 8103), { kind: "create", empty: true }]]]] as [string, [string, MappingChoice][]][]) {
      const review = reviewMappings(buildMappings(manifest, records, TARGET), new Map(choices), TARGET);
      const { steps } = buildImportPlan({ manifest, records, review, environment: "dev", targetInsurers: TARGET.insurers, edits: NO_EDITS, settingsReadable: true });
      const scheme = steps.find((item) => item.kind === "scheme");
      expect(steps.find((item) => item.kind === kind)?.dependsOn).toContain(scheme?.n);
    }
  });

  it("creates a held lookup that the person empties in the empty-lookups step, and sends none of its parts", () => {
    const built = plan([...RESOLVING, [keyOf("lookup", 5), { kind: "create", empty: true }]], { leftOutUnits: BLOCKED_UNITS });
    expect(step(built, "empty-lookups").count).toBe(2);
    expect(built.steps.some(({ key }) => key === "lookups:lookups-2.json")).toBe(false);
    expect(built.steps.some(({ key }) => key === "lookups:lookups-1.json")).toBe(false);
    expect(built.ready).toBe(true);
  });

  it("makes a rule need only the templates of its name that fit its insurer, so leaving out another insurer's template keeps the rule", () => {
    const other: BundleRecord = {
      unit: { kind: "template", sourceId: 32 },
      sourceIds: [
        { path: "documentTemplateId", idKind: "template", sourceId: 32 },
        { path: "insurerId", idKind: "insurer", sourceId: 50 },
      ],
      body: { ...TEMPLATE_31_BODY, documentTemplateId: 32, insurerId: 50 },
    };
    const built = variantPlan(
      {
        records: (records) => [...records, other],
        references: [
          { kind: "template", sourceId: 32, name: "Schedule", held: true },
          { kind: "insurer", sourceId: 50, name: "", held: false },
        ],
        units: [{ kind: "template", sourceId: 32, batch: "templates-1.json" }],
      },
      () => RESOLVING,
      () => ({ leftOutUnits: [...BLOCKED_UNITS, planUnitKey({ kind: "template", sourceId: 32 })] }),
    );
    const rule46 = planUnitKey({ kind: "rule", sourceId: 46 });
    expect(built.leftOut.some(({ key }) => key === rule46)).toBe(false);
    expect(built.ready).toBe(true);
  });

  // Slice 10 Task 12: template 32 is under insurer 60, which is not on the source scheme. The bundle holds its record.
  describe("an insurer of a held template that is not on the source scheme", () => {
    const SPARE = { sourceId: 60, name: "Spare Insurer", prefix: "SPA", policyRefPrefix: "SPAP", fullname: "Spare Insurer Limited", regulator: null, tradeDeclaration: null };
    const template32: BundleRecord = {
      unit: { kind: "template", sourceId: 32 },
      sourceIds: [
        { path: "documentTemplateId", idKind: "template", sourceId: 32 },
        { path: "insurerId", idKind: "insurer", sourceId: 60 },
      ],
      body: { ...TEMPLATE_31_BODY, name: "Old schedule", documentTemplateId: 32, insurerId: 60 },
    };
    const variant = (create: boolean) =>
      variantPlan(
        {
          records: (records) => [...records, template32],
          references: [
            { kind: "template", sourceId: 32, name: "Old schedule", held: true },
            { kind: "insurer", sourceId: 60, name: "Spare Insurer", held: true },
          ],
          units: [{ kind: "template", sourceId: 32, batch: "templates-1.json" }],
          scheme: { templateInsurers: [SPARE] },
        },
        (key) => [...RESOLVING, ...(create ? [[key("insurer", 60), { kind: "create" }] as [string, MappingChoice]] : [])],
        () => ({ leftOutUnits: BLOCKED_UNITS }),
      );
    const template32Key = planUnitKey({ kind: "template", sourceId: 32 });

    it("creates the insurer in the insurers step, but the new scheme does not get it", () => {
      const built = variant(true);
      const insurerKey = mappingKey("insurer", 60);
      expect(step(built, "insurers").count).toBe(2);
      expect(built.templateInsurers).toEqual([{ key: insurerKey, name: "Spare Insurer", create: true, open: false }]);
      expect(built.insurers.map(({ key }) => key)).not.toContain(insurerKey);
      expect(step(built, "insurers").after).toEqual({ insurers: ["Calder Re", "Spare Insurer"] });
      expect(step(built, "insurers").notes).toEqual(["The new scheme does not get Spare Insurer. It is not an insurer of the source scheme. Only templates of the bundle use it."]);
      expect(step(built, "scheme").needs.some(({ key }) => key === insurerKey)).toBe(false);
      expect(built.leftOut.some(({ key }) => key === template32Key)).toBe(false);
      expect(step(built, "templates:templates-1.json").count).toBe(2);
      expect(built.ready).toBe(true);
    });

    it("creates no insurer that no kept unit needs", () => {
      const built = variantPlan(
        {
          records: (records) => [...records, template32],
          references: [
            { kind: "template", sourceId: 32, name: "Old schedule", held: true },
            { kind: "insurer", sourceId: 60, name: "Spare Insurer", held: true },
          ],
          units: [{ kind: "template", sourceId: 32, batch: "templates-1.json" }],
          scheme: { templateInsurers: [SPARE] },
        },
        (key) => [...RESOLVING, [key("insurer", 60), { kind: "create" }]],
        () => ({ leftOutUnits: [...BLOCKED_UNITS, template32Key] }),
      );
      expect(built.templateInsurers ?? []).toEqual([]);
      expect(step(built, "insurers").count).toBe(1);
      expect(step(built, "insurers").notes).toBeUndefined();
      expect(built.ready).toBe(true);
    });

    it("blocks the template until the person creates or picks the insurer", () => {
      const built = variant(false);
      expect(built.templateInsurers ?? []).toEqual([]);
      expect(step(built, "templates:templates-1.json").open.map(({ idKind, sourceId }) => `${idKind} ${String(sourceId)}`)).toContain("insurer 60");
      expect(built.ready).toBe(false);
    });
  });

  it("has no insurer step when no insurer is created", () => {
    expect(plan().steps.some(({ key }) => key === "insurers")).toBe(false);
  });

  it("names the count of each step, and counts a reused lookup apart", () => {
    const built = READY();
    expect(step(built, "insurers").count).toBe(1);
    expect(step(built, "scheme").count).toBe(1);
    expect(step(built, "empty-lookups").count).toBe(1);
    const lookups = step(built, "lookups:lookups-1.json");
    expect(lookups.count).toBe(1);
    expect(lookups.reused).toBe(1);
    expect(step(built, "endorsements:endorsements-1.json").count).toBe(2);
    expect(step(built, "templates:templates-1.json").count).toBe(1);
    expect(step(built, "rules:rules-1.json").count).toBe(3);
    expect(step(built, "rules:rules-2.json").count).toBe(1);
  });

  it("names the dependencies of each step by step number", () => {
    const built = READY();
    expect(step(built, "scheme").dependsOn).toEqual([1]);
    expect(step(built, "lookups:lookups-2.json").dependsOn).toEqual([4]);
    expect(step(built, "endorsements:endorsements-1.json").dependsOn).toEqual([1, 2]);
    expect(step(built, "templates:templates-1.json").dependsOn).toEqual([2]);
    // Page Documents names template 31, so the question set waits for the template step (Task 14).
    expect(step(built, "question-set:question-set-1.json").dependsOn).toEqual([2, 4, 5, 7]);
    expect(step(built, "publish").dependsOn).toEqual([8]);
    // Lookup 3 is reused, so rule 42 does not wait for a lookup step. Rule 44 needs the empty lookup.
    expect(step(built, "rules:rules-1.json").dependsOn).toEqual([1, 2, 3, 6, 8]);
    // Rule 46 names template 31 by its document name.
    expect(step(built, "rules:rules-2.json").dependsOn).toEqual([2, 7, 8]);
  });

  it("lists the source ids that each step needs", () => {
    const needs = step(READY(), "rules:rules-1.json").needs.map(({ idKind, sourceId }) => `${idKind} ${String(sourceId)}`);
    for (const item of ["insurer 7", "insurer 9", "insurer 0", "lookup 3", "lookup 14", "endorsement 21", "endorsement 22", "condition-type 4", "action-type 3", "scheme 501"]) {
      expect(needs, item).toContain(item);
    }
  });

  it("turns Publish off by default, and on when the person chooses it", () => {
    expect(step(READY(), "publish").included).toBe(false);
    const built = plan(RESOLVING, { leftOutUnits: BLOCKED_UNITS, publish: true });
    expect(step(built, "publish").included).toBe(true);
    expect(validateProposal(proposalOf(built), { readOnly: false })).toEqual([]);
  });
});

describe("buildImportPlan: blocked, then ready", () => {
  it("blocks each step whose source ids have no mapping, and is not ready", () => {
    const built = plan();
    expect(built.ready).toBe(false);
    const open = (key: string) => step(built, key).open.map(({ idKind, sourceId, name }) => `${idKind} ${String(sourceId ?? name)}`);
    expect(open("scheme")).toEqual(["insurer 9"]);
    expect(open("endorsements:endorsements-1.json")).toEqual(["insurer 9"]);
    expect(open("rules:rules-1.json")).toEqual(["insurer 9", "lookup 14"]);
    expect(open("rules:rules-2.json")).toEqual(["insurer 12"]);
    expect(open("question-set:question-set-1.json")).toEqual([]);
    const ids = validateProposal(proposalOf(built), { readOnly: false }).map(({ id }) => id);
    expect(ids).toContain("check:import:mappings");
    expect(ids.some((id) => id.startsWith("validate:"))).toBe(false);
  });

  it("does not block a unit that needs a template that the bundle holds: the template step creates it (Task 14)", () => {
    const built = plan(RESOLVING);
    expect(built.blocked.map(({ label }) => label)).toEqual(["Rule 45"]);
    expect(built.leftOut.some(({ label }) => label === "Template Schedule")).toBe(false);
    const need = step(built, "rules:rules-2.json").needs.find(({ idKind, sourceId }) => idKind === "template" && sourceId === 31);
    expect(need).toMatchObject({ state: "create", open: false });
  });

  it("blocks a unit that names a template that the bundle does not hold, as before Task 14", () => {
    const named = extraRule(53, 7, [{ path: "actions.0.parameters.0.value", idKind: "template", sourceId: 63, match: "DOCUMENTTEMPLATE_ID_63", at: 0 }], {
      actions: [{ actionTypeId: 23, parameters: [{ name: "Template", value: "DOCUMENTTEMPLATE_ID_63" }] }],
    });
    const built = variantPlan(
      { records: (records) => [...records, named.record], units: [named.unit], references: [{ kind: "template", sourceId: 63, name: "Old Schedule", held: false }] },
      () => RESOLVING,
      () => ({ leftOutUnits: BLOCKED_UNITS }),
    );
    expect(built.ready).toBe(false);
    const open = built.blocked.find(({ label }) => label === "Rule 53")?.open ?? [];
    expect(open.map(({ idKind, sourceId }) => `${idKind} ${String(sourceId)}`)).toEqual(["template 63"]);
    expect(open[0].reason).not.toMatch(/later task/i);
  });

  it("leaves out each unit that needs a template when the person leaves out the template step", () => {
    const built = plan(RESOLVING, { leftOutUnits: BLOCKED_UNITS, leftOutSteps: ["templates:templates-1.json"] });
    expect(step(built, "templates:templates-1.json").included).toBe(false);
    const leftOut = new Map(built.leftOut.map(({ label, by, reason }) => [label, { by, reason }]));
    expect(leftOut.get("Template Schedule")?.by).toBe("you");
    for (const label of ["Page Documents", "Rule 46"]) {
      expect(leftOut.get(label)?.by, label).toBe("dependency");
      expect(leftOut.get(label)?.reason, label).toMatch(/Template Schedule/);
    }
    expect(built.ready).toBe(true);
  });

  // Nic, 2026-12-04: SchemeServe refused an endorsement create with an empty body after Confirm. The plan blocks it.
  const emptyBody = (records: BundleRecord[]) =>
    records.map((record) => (record.unit.kind === "endorsement" && record.unit.sourceId === 21 ? { ...record, body: { ...(record.body as Record<string, unknown>), body: "" } } : record));

  it("blocks a held endorsement to create with an empty body, and is ready when the person leaves it out", () => {
    const built = variantPlan({ records: emptyBody }, () => RESOLVING, () => ({ leftOutUnits: BLOCKED_UNITS }));
    expect(built.ready).toBe(false);
    const blocked = built.blocked.find(({ label }) => label === "Endorsement END1: Synth flood exclusion");
    expect(blocked?.open[0].reason).toContain("SchemeServe refuses to create endorsement END1");
    const out = variantPlan({ records: emptyBody }, () => RESOLVING, () => ({ leftOutUnits: [...BLOCKED_UNITS, planUnitKey({ kind: "endorsement", sourceId: 21 })] }));
    expect(out.ready).toBe(true);
    expect(out.leftOut.some(({ label }) => label === "Endorsement END1: Synth flood exclusion")).toBe(true);
  });

  // Review R1 of Task 14: a template whose file the step would refuse blocks the proposal before Confirm.
  const badTemplate = (change: Record<string, unknown>) => (records: BundleRecord[]) =>
    records.map((record) => (record.unit.kind === "template" ? { ...record, body: { ...(record.body as Record<string, unknown>), ...change } } : record));

  it.each<[string, Record<string, unknown>]>([
    ["a type that does not match the file extension", { type: "DOCX" }],
    ["a type that SchemeServe does not know", { type: "XLSX" }],
    ["no file", { file: undefined }],
    ["bytes that are not base64", { file: { fileExtension: "pdf", size: 3, base64: "%%%" } }],
    ["bytes that do not match the size", { file: { fileExtension: "pdf", size: 99, base64: "QUJD" } }],
  ])("blocks a template with %s, and is ready when the person leaves it out", (_name, change) => {
    const built = variantPlan({ records: badTemplate(change) }, () => RESOLVING, () => ({ leftOutUnits: BLOCKED_UNITS }));
    expect(built.ready).toBe(false);
    const blocked = built.blocked.find(({ label }) => label === "Template Schedule");
    expect(blocked?.open[0].reason).toMatch(/Schedule/);
    const out = variantPlan({ records: badTemplate(change) }, () => RESOLVING, () => ({ leftOutUnits: [...BLOCKED_UNITS, planUnitKey({ kind: "template", sourceId: 31 })] }));
    expect(out.ready).toBe(true);
    const by = new Map(out.leftOut.map(({ label, by: reason }) => [label, reason]));
    expect(by.get("Page Documents")).toBe("dependency");
    expect(by.get("Rule 46")).toBe("dependency");
  });

  // Slice 10 Task 13: a PDF, DOC, or DOCX file under another type. The person can set the type to that of the file.
  const TEMPLATE_KEY = planUnitKey({ kind: "template", sourceId: 31 });

  it("offers to set the type of a template to that of its file, and says why the step would refuse the file", () => {
    const built = variantPlan({ records: badTemplate({ type: "DOCX" }) }, () => RESOLVING, () => ({ leftOutUnits: BLOCKED_UNITS }));
    expect(built.ready).toBe(false);
    expect(built.templateTypes).toEqual([{ key: TEMPLATE_KEY, name: "Schedule", from: "DOCX", to: "PDF", set: false }]);
    const reason = built.blocked.find(({ label }) => label === "Template Schedule")?.open[0].reason ?? "";
    expect(reason).toMatch(/type DOCX needs the file extension docx/);
    expect(reason).toMatch(/set the type to PDF/);
  });

  it("is ready when the person sets the type to that of the file, and the template step names the change", () => {
    const built = variantPlan({ records: badTemplate({ type: "DOCX" }) }, () => RESOLVING, () => ({ leftOutUnits: BLOCKED_UNITS, templateTypes: [TEMPLATE_KEY] }));
    expect(built.ready).toBe(true);
    expect(built.blocked.find(({ label }) => label === "Template Schedule")).toBeUndefined();
    expect(built.templateTypes).toEqual([{ key: TEMPLATE_KEY, name: "Schedule", from: "DOCX", to: "PDF", set: true }]);
    const templates = step(built, "templates:templates-1.json");
    expect(templates.included).toBe(true);
    // Slice 10 Task 14: the PDF file is listed as not checked for source ids.
    expect(templates.notes).toEqual(["Import sets the type of template Schedule from DOCX to PDF, the type of its file.", TEMPLATE_IDS_TEXT.notChecked("Schedule", TEMPLATE_IDS_TEXT.notRead("pdf"))]);
    expect(validateProposal(proposalOf(built), { readOnly: false })).toEqual([]);
  });

  it.each<[string, Record<string, unknown>]>([
    ["a QSD file", { file: { fileExtension: "qsd", size: 3, base64: "QUJD" } }],
    ["a file extension in capitals", { file: { fileExtension: "PDF", size: 3, base64: "QUJD" } }],
    ["a type that SchemeServe does not know", { type: "XLSX" }],
  ])("offers no type change for %s, so the person can only leave out the template", (_name, change) => {
    const built = variantPlan({ records: badTemplate(change) }, () => RESOLVING, () => ({ leftOutUnits: BLOCKED_UNITS, templateTypes: [TEMPLATE_KEY] }));
    expect(built.ready).toBe(false);
    expect(built.templateTypes).toEqual([]);
    expect(built.blocked.find(({ label }) => label === "Template Schedule")?.open[0].reason).not.toMatch(/set the type/);
  });

  it("offers no type change and has no type note for a template whose file matches its type", () => {
    const built = plan(RESOLVING, { leftOutUnits: BLOCKED_UNITS, templateTypes: [TEMPLATE_KEY] });
    expect(built.templateTypes).toEqual([]);
    // Slice 10 Task 14: the only note lists the PDF file as not checked for source ids.
    expect(step(built, "templates:templates-1.json").notes).toEqual([TEMPLATE_IDS_TEXT.notChecked("Schedule", TEMPLATE_IDS_TEXT.notRead("pdf"))]);
  });

  it("titles the template step with its count and batch, and lists the template names", () => {
    const templates = step(READY(), "templates:templates-1.json");
    expect(templates.title).toBe("Create 1 template from templates-1.json");
    expect(templates.after).toEqual({ templates: ["Schedule"] });
  });

  it("is ready when the person leaves out each unit that needs an open mapping, and lists each unit left out with the reason", () => {
    const built = READY();
    expect(built.ready).toBe(true);
    expect(built.blocked).toEqual([]);
    const proposal = proposalOf(built);
    expect(validateProposal(proposal, { readOnly: false })).toEqual([]);
    const leftOut = new Map(built.leftOut.map(({ label, by, reason }) => [label, { by, reason }]));
    expect(leftOut.get("Rule 45")?.by).toBe("you");
    for (const label of ["Rule 46", "Page Documents", "Template Schedule"]) expect(leftOut.has(label), label).toBe(false);
    for (const { reason } of built.leftOut) expect(reason).not.toBe("");
  });

  it("leaves out each unit of a removed insurer, so that the insurer does not block", () => {
    const built = plan([[keyOf("lookup", 14), { kind: "create" }]], { leftOutUnits: BLOCKED_UNITS, removedInsurers: [keyOf("insurer", 9)] });
    expect(built.ready).toBe(true);
    expect(built.steps.some(({ key }) => key === "insurers")).toBe(false);
    const leftOut = new Map(built.leftOut.map(({ label, by }) => [label, by]));
    expect(leftOut.get("Endorsement END2: Synth theft cover")).toBe("insurer");
    expect(leftOut.get("Rule 43")).toBe("insurer");
  });
});

describe("buildImportPlan: leaving out a part", () => {
  it("leaves out each step that depends on a left-out step, and says why", () => {
    const built = plan(RESOLVING, { leftOutUnits: BLOCKED_UNITS, leftOutSteps: ["question-set:question-set-1.json"], publish: true });
    expect(step(built, "question-set:question-set-1.json").leftOut?.by).toBe("you");
    for (const key of ["publish", "rules:rules-1.json"]) {
      const item = step(built, key);
      expect(item.included, key).toBe(false);
      expect(item.leftOut?.by, key).toBe("dependency");
      expect(item.leftOut?.reason, key).toMatch(/step 8/);
    }
    expect(built.ready).toBe(true);
    expect(validateProposal(proposalOf(built), { readOnly: false })).toEqual([]);
  });

  it("leaves out the whole lookup, and each unit that needs it, when a step with one part of it is left out", () => {
    const built = plan(RESOLVING, { leftOutUnits: BLOCKED_UNITS, leftOutSteps: ["lookups:lookups-1.json"] });
    const later = step(built, "lookups:lookups-2.json");
    expect(later.included).toBe(false);
    expect(later.leftOut?.reason).toMatch(/step 4/);
    const page = built.leftOut.find(({ label }) => label === "Page Property");
    expect(page?.by).toBe("dependency");
    expect(page?.reason).toMatch(/Synth Towns/);
    // The question set still goes, less that page.
    expect(step(built, "question-set:question-set-1.json").included).toBe(true);
  });

  it("puts a unit back when the person removes it from the left-out list", () => {
    const built = plan(RESOLVING, { leftOutUnits: [] });
    expect(built.leftOut.some(({ label }) => label === "Rule 45")).toBe(false);
    expect(built.blocked.some(({ label }) => label === "Rule 45")).toBe(true);
  });
});

describe("buildImportPlan: broken on the source too", () => {
  it("lists each broken reference, and does not block a unit that names one by name", () => {
    const built = READY();
    expect(built.broken.map(({ idKind, name, sourceId }) => `${idKind} ${name || String(sourceId)}`).sort()).toEqual(["endorsement END8", "lookup 16", "template Missing Doc"]);
    const kept = (label: string) => !built.leftOut.some((item) => item.label === label) && !built.blocked.some((item) => item.label === label);
    expect(kept("Rule 42")).toBe(true);
    expect(kept("Rule 44")).toBe(true);
  });

  it("leaves out a unit that names a broken lookup by id, with the reason, and never sends the source id", () => {
    const built = READY();
    const page = built.leftOut.find(({ label }) => label === "Page Flood");
    expect(page?.by).toBe("broken");
    expect(page?.reason).toMatch(/source id/i);
    expect(built.ready).toBe(true);
  });

  it("keeps the unit when the person picks a target lookup for the broken lookup", () => {
    const built = plan([...RESOLVING, [keyOf("lookup", 16), { kind: "use", target: { id: 99 + OFFSET, name: "Synth Other" } }]], { leftOutUnits: BLOCKED_UNITS });
    expect(built.leftOut.some(({ label }) => label === "Page Flood")).toBe(false);
    expect(built.broken.some(({ sourceId }) => sourceId === 16)).toBe(false);
  });
});

// Slice 13 Task 28.
describe("buildImportPlan: the notes lookup of the source scheme", () => {
  const NAME = "Assist notes - scheme 501";
  const planOf = (name: string) => {
    const manifest = { ...MANIFEST, references: MANIFEST.references.map((item) => (item.kind === "lookup" && item.sourceId === 3 ? { ...item, name } : item)) };
    const records = RECORDS.map((record) => (record.unit.kind === "lookup" && record.unit.sourceId === 3 ? { ...record, body: { ...(record.body as object), displayName: name } } : record));
    const target = { ...TARGET, lookups: TARGET.lookups.filter(({ id }) => id !== 3 + OFFSET) };
    const review = reviewMappings(buildMappings(manifest, records, target), new Map(RESOLVING), target);
    return buildImportPlan({ manifest, records, review, environment: "dev", targetInsurers: target.insurers, edits: NO_EDITS, settingsReadable: true });
  };
  const LOOKUP = planUnitKey({ kind: "lookup", sourceId: 3 });
  const sent = (built: ImportPlan) => JSON.stringify(built.steps.filter(({ included, kind }) => included && kind === "lookups").map(({ after }) => after));

  it("does not go to the target, and the reason says why", () => {
    const built = planOf(NAME);
    expect(built.leftOut.find(({ key }) => key === LOOKUP)?.reason).toBe(NOTES_LOOKUP_TEXT);
    expect(sent(built)).not.toContain(NAME);
  });

  it("another lookup goes", () => {
    const built = planOf("Synth New");
    expect(built.leftOut.some(({ key }) => key === LOOKUP)).toBe(false);
    expect(sent(built)).toContain("Synth New");
  });
});

describe("buildImportPlan: the scheme", () => {
  it("creates the scheme with target ids only: the matched insurer, the new insurer, and the category by the same id", () => {
    const scheme = step(READY(), "scheme");
    expect(scheme.after).toEqual({ name: "Synth Home", primaryCategoryId: 4, insurers: [7 + OFFSET, "new: Calder Re"] });
    expect(SAME_ID_KINDS.has("primary-category")).toBe(true);
  });

  it("adds a target insurer, and refuses an insurer that the target does not have", () => {
    const built = plan(RESOLVING, { leftOutUnits: BLOCKED_UNITS, addedInsurers: [{ id: 50 + OFFSET, name: "Other Re" }, { id: 9, name: "Calder Re" }] });
    expect(step(built, "scheme").after).toEqual({ name: "Synth Home", primaryCategoryId: 4, insurers: [7 + OFFSET, "new: Calder Re", 50 + OFFSET] });
  });

  it("takes a new name, and fails the name check for an empty name or a name over 64 characters", () => {
    const renamed = plan(RESOLVING, { leftOutUnits: BLOCKED_UNITS, schemeName: "Synth Home 2027" });
    expect(renamed.schemeName).toBe("Synth Home 2027");
    expect(step(renamed, "scheme").after?.name).toBe("Synth Home 2027");
    expect(renamed.ready).toBe(true);
    for (const name of ["", "   ", "x".repeat(65)]) {
      const built = plan(RESOLVING, { leftOutUnits: BLOCKED_UNITS, schemeName: name });
      expect(built.ready, JSON.stringify(name)).toBe(false);
      expect(built.checks.find(({ id }) => id === "import:scheme-name")?.state).toBe("failed");
    }
  });

  it("never gives a source id as the target of a mapped need, apart from the same-id kinds and insurer 0", () => {
    for (const item of READY().steps.flatMap(({ needs }) => needs)) {
      if (item.target && item.sourceId !== 0 && !SAME_ID_KINDS.has(item.idKind)) expect(item.target.id, `${item.idKind} ${String(item.sourceId)}`).not.toBe(item.sourceId);
    }
  });
});

describe("buildImportPlan: checks", () => {
  it("notes each empty lookup create with the units that use it", () => {
    const check = READY().checks.find(({ id }) => id === "import:empty-lookups");
    expect(check?.level).toBe("warn");
    expect(check?.state).toBe("failed");
    expect(check?.findings[0].message).toMatch(/Rule 44/);
  });

  it("names its source for each check", () => {
    for (const check of READY().checks) expect(check.source.trim(), check.id).not.toBe("");
  });
});

describe("importProposal", () => {
  it("gives a proposal that validateProposal accepts, with a create step for each kind and a save step for the question set", () => {
    const proposal = proposalOf(READY());
    expect(validateProposal(proposal, { readOnly: false })).toEqual([]);
    expect(proposal.environment).toBe("dev");
    expect(proposal.accountId).toBe("4471");
    expect(proposal.result).toBeNull();
    expect(proposal.change.steps.map(({ operation }) => operation)).toEqual([
      "create",
      "create",
      "create",
      "create",
      "create",
      "create",
      "create",
      "question-set.save",
      "question-set.publish",
      "create",
      "create",
    ]);
    for (const item of proposal.change.steps) expect(item.destination).toEqual({ environment: "dev", base: "https://api.dev.schemeserve.com", accountId: "4471" });
  });

  it("marks each left-out step as not included", () => {
    const proposal = proposalOf(plan(RESOLVING, { leftOutUnits: BLOCKED_UNITS, leftOutSteps: ["question-set:question-set-1.json"] }));
    const included = new Map(proposal.change.steps.map(({ n, included }) => [n, included]));
    expect(included.get(8)).toBe(false);
    expect(included.get(10)).toBe(false);
    expect(included.get(2)).toBe(true);
  });
});

// The review of Task 8 (2026-11-30).
describe("buildImportPlan: review fixes", () => {
  const withQuestionSetInsurer = (insurerId: number) => (records: BundleRecord[]) =>
    records.map((record) =>
      record.unit.kind === "question-set"
        ? {
            ...record,
            sourceIds: [...record.sourceIds, { path: "riskGroups.0.defaultInsurer", idKind: "insurer" as const, sourceId: insurerId }],
            body: { riskGroups: [{ name: "Buildings", defaultInsurer: insurerId }] },
          }
        : record,
    );

  it("blocks a unit that names a risk group that the bundle does not hold, and lets a held risk group wait for the question set", () => {
    const missing = extraRule(47, 7, [{ path: "actions.0.parameters.0.value", idKind: "risk-group", sourceId: 77, match: "77", at: 0 }], {
      actions: [{ actionTypeId: 3, parameters: [{ name: "RiskGroup", value: "77" }] }],
    });
    const held = extraRule(49, 7, [{ path: "actions.0.parameters.0.value", idKind: "risk-group", sourceId: 11, match: "11", at: 0 }], {
      actions: [{ actionTypeId: 3, parameters: [{ name: "RiskGroup", value: "11" }] }],
    });
    const built = variantPlan(
      { records: (records) => [...records, missing.record, held.record], units: [missing.unit, held.unit], references: [{ kind: "risk-group", sourceId: 77, name: "Contents", held: false }] },
      () => RESOLVING,
      () => ({ leftOutUnits: BLOCKED_UNITS }),
    );
    expect(built.ready).toBe(false);
    expect(built.blocked.map(({ label, open }) => `${label}: ${open.map(({ idKind, sourceId }) => `${idKind} ${String(sourceId)}`).join(", ")}`)).toEqual(["Rule 47: risk-group 77"]);
    expect(built.steps.find(({ key }) => key === "rules:rules-2.json")?.dependsOn).toContain(8);
  });

  it("shows the id when two open mappings share a name, such as one template of each insurer", () => {
    const first = extraRule(51, 7, [{ path: "actions.0.parameters.0.value", idKind: "template", sourceId: 61, match: "61", at: 0 }], {
      actions: [{ actionTypeId: 23, parameters: [{ name: "DocumentName", value: "61" }] }],
    });
    const second = extraRule(52, 7, [{ path: "actions.0.parameters.0.value", idKind: "template", sourceId: 62, match: "62", at: 0 }], {
      actions: [{ actionTypeId: 23, parameters: [{ name: "DocumentName", value: "62" }] }],
    });
    const built = variantPlan(
      {
        records: (records) => [...records, first.record, second.record],
        units: [first.unit, second.unit],
        references: [
          { kind: "template", sourceId: 61, name: "Policy Schedule", held: false },
          { kind: "template", sourceId: 62, name: "Policy Schedule", held: false },
        ],
      },
      () => RESOLVING,
      () => ({ leftOutUnits: BLOCKED_UNITS }),
    );
    const messages = built.checks.find(({ id }) => id === "import:mappings")?.findings.map(({ message }) => message) ?? [];
    expect(messages.filter((message) => message.startsWith("Template Policy Schedule, id 61:"))).toHaveLength(1);
    expect(messages.filter((message) => message.startsWith("Template Policy Schedule, id 62:"))).toHaveLength(1);
  });

  it("leaves out a unit that names a held risk group when the bundle has no question-set unit to create it", () => {
    const held = extraRule(49, 7, [{ path: "actions.0.parameters.0.value", idKind: "risk-group", sourceId: 11, match: "11", at: 0 }], {
      actions: [{ actionTypeId: 3, parameters: [{ name: "RiskGroup", value: "11" }] }],
    });
    const built = variantPlan(
      { dropKinds: ["question-set", "page"], records: (records) => [...records, held.record], units: [held.unit] },
      () => RESOLVING,
      () => ({ leftOutUnits: BLOCKED_UNITS }),
    );
    const out = [...built.leftOut.map(({ label }) => label), ...built.blocked.map(({ label }) => label)];
    expect(out).toContain("Rule 49");
  });

  for (const [label, insurerId, choices] of [
    ["a created insurer", 9, RESOLVING],
    ["a matched insurer", 7, RESOLVING],
  ] as const) {
    it(`blocks the question-set settings, and names the risk group, when the person removes ${label} that a risk group names as its default insurer`, () => {
      const built = variantPlan(
        { records: withQuestionSetInsurer(insurerId) },
        () => [...choices],
        (key) => ({ leftOutUnits: BLOCKED_UNITS, removedInsurers: [key("insurer", insurerId)] }),
      );
      expect(built.ready).toBe(false);
      const settings = built.blocked.find(({ label: unit }) => unit === "The question-set settings");
      expect(settings?.open[0].reason).toMatch(/Buildings/);
      const leftOut = built.leftOut.map(({ label: unit }) => unit);
      for (const unit of ["The question-set settings", "Page Property", "Page Main"]) expect(leftOut, unit).not.toContain(unit);
    });
  }

  it("never shows a raw key in a reason", () => {
    const built = variantPlan(
      { records: withQuestionSetInsurer(9) },
      () => RESOLVING,
      (key) => ({ leftOutUnits: BLOCKED_UNITS, removedInsurers: [key("insurer", 9)] }),
    );
    const texts = [...built.leftOut.map(({ reason }) => reason), ...built.blocked.flatMap(({ open }) => open.map(({ reason }) => reason ?? "")), ...built.checks.flatMap(({ findings }) => findings.map(({ message }) => message))];
    for (const text of texts) expect(text).not.toMatch(/\["/);
  });

  it("warns, and does not block, when a kept rule tests a question on a left-out page", () => {
    const tester = extraRule(48, 7, [{ path: "conditions.0.conditionTypeId", idKind: "condition-type", sourceId: 4, name: "Get Answer" }], {
      conditions: [{ conditionTypeId: 4, parameters: [{ name: "QuestionName", value: "Zone" }] }],
    });
    const built = variantPlan({ records: (records) => [...records, tester.record], units: [tester.unit] }, () => RESOLVING, () => ({ leftOutUnits: BLOCKED_UNITS }));
    expect(built.ready).toBe(true);
    const check = built.checks.find(({ id }) => id === "import:left-out-questions");
    expect(check?.level).toBe("warn");
    expect(check?.state).toBe("failed");
    expect(check?.findings.map(({ message }) => message).join(" ")).toMatch(/Rule 48.*Zone.*Flood/);
  });

  it("does not offer the target of a removed insurer as an insurer to add", () => {
    const built = plan(RESOLVING, { leftOutUnits: BLOCKED_UNITS, removedInsurers: [keyOf("insurer", 7)] });
    expect(built.removedInsurers.map(({ target }) => target?.id)).toEqual([7 + OFFSET]);
  });
});

describe("buildImportPlan: lookups in parts (Task 10)", () => {
  it("has no check that blocks or warns about a lookup in parts: import joins the parts and sends them once (Nic, 2026-11-30)", () => {
    expect(READY().checks.some(({ id }) => id === "import:split-lookups")).toBe(false);
  });
});

// Task 11: SchemeServe creates a risk group record, and so its id, only on Publish (QuestionSetsApi/DAL/
// QuestionSetsData.cs:467-500). The save writes the file only (:123-131). Nic, 2026-11-30: when the bundle names a
// held risk group by id, the import saves in two passes and Publish is required.
describe("buildImportPlan: risk-group ids in text (Task 11)", () => {
  const heldRule = () =>
    extraRule(49, 7, [{ path: "actions.0.parameters.0.value", idKind: "risk-group", sourceId: 11, match: "11", at: 0 }], {
      actions: [{ actionTypeId: 9, parameters: [{ name: "RiskGroup", value: "11" }] }],
    });
  const withCommission = (records: BundleRecord[]) =>
    records.map((record) =>
      record.unit.sourceId === "p-4"
        ? {
            ...record,
            sourceIds: [{ path: "questions.0.formula", idKind: "risk-group" as const, sourceId: 11, match: "Commission_11", at: 0 }],
            body: { name: "Main", questions: [{ name: "Total", formula: "Commission_11" }] },
          }
        : record,
    );

  it("requires Publish when a rule names a held risk group by id, says why, and keeps the rule", () => {
    const held = heldRule();
    const built = variantPlan({ records: (records) => [...records, held.record], units: [held.unit] }, () => RESOLVING, () => ({ leftOutUnits: BLOCKED_UNITS, publish: false, leftOutSteps: ["publish"] }));
    const publish = step(built, "publish");
    expect(publish.included).toBe(true);
    expect(publish.required).toMatch(/risk group/);
    expect(built.leftOut.map(({ label }) => label)).not.toContain("Rule 49");
    expect(step(built, "rules:rules-2.json").dependsOn).toContain(publish.n);
    expect(built.ready).toBe(true);
  });

  it("does not block a page that names a held risk group by id in text: the set saves in two passes and Publish is required", () => {
    const built = variantPlan({ records: withCommission }, () => RESOLVING, () => ({ leftOutUnits: BLOCKED_UNITS }));
    expect(built.blocked.map(({ label }) => label)).not.toContain("Page Main");
    expect(built.ready).toBe(true);
    expect(step(built, "publish").included).toBe(true);
    expect(step(built, "publish").required).toBeDefined();
    expect(step(built, "question-set:question-set-1.json").title).toMatch(/two passes/);
  });

  it("keeps Publish optional and off by default when the bundle names no risk group by id", () => {
    const built = plan(RESOLVING, { leftOutUnits: BLOCKED_UNITS });
    expect(step(built, "publish").included).toBe(false);
    expect(step(built, "publish").required).toBeUndefined();
    expect(step(built, "question-set:question-set-1.json").title).not.toMatch(/two passes/);
  });

  it("does not make a rule wait for Publish when it names no risk group by id", () => {
    const built = plan(RESOLVING, { leftOutUnits: BLOCKED_UNITS, publish: true });
    expect(step(built, "rules:rules-1.json").dependsOn).not.toContain(step(built, "publish").n);
  });

  it("does not add the step of a lookup to the question-set step when the page that needs it is left out (review O7)", () => {
    const keep = plan(RESOLVING, { leftOutUnits: BLOCKED_UNITS });
    expect(step(keep, "question-set:question-set-1.json").dependsOn).toEqual([2, 4, 5, 7]);
    const out = plan(RESOLVING, { leftOutUnits: [...BLOCKED_UNITS, planUnitKey({ kind: "page", sourceId: "p-1" })] });
    expect(step(out, "question-set:question-set-1.json").dependsOn).toEqual([2, 7]);
  });
});

// Slice 10 Task 3: the role check at load. "Without its settings" leaves out each scheme setting with a reason code.
// The block at import:settings-access stays as the last guard.
describe("buildImportPlan: a new scheme without its settings (slice 10 Task 3)", () => {
  const manifest = { ...MANIFEST, scheme: SCHEME_10A };
  const planOf = (settingsReadable: boolean, edits: Partial<ImportEdits> = {}) => {
    const review = reviewMappings(buildMappings(manifest, RECORDS, TARGET), new Map(RESOLVING), TARGET);
    return buildImportPlan({ manifest, records: RECORDS, review, environment: "dev", targetInsurers: TARGET.insurers, settingsReadable, edits: { ...NO_EDITS, leftOutUnits: BLOCKED_UNITS, ...edits } });
  };

  it("keeps the block at import:settings-access when the person makes no choice", () => {
    const built = planOf(false);
    expect(built.issues.map(({ id }) => id)).toContain("import:settings-access");
    expect(built.ready).toBe(false);
  });

  it("removes the block, sends no setting, and lists each setting as left out with the reason code", () => {
    const built = planOf(false, { withoutSettings: true });
    expect(built.issues.map(({ id }) => id)).not.toContain("import:settings-access");
    expect(built.ready).toBe(true);
    expect(built.scheme.settings).toEqual([]);
    expect(built.scheme.leftOutSettings).toEqual(
      ["DaysQuoteValid", "AddressLookup", "RatingVersion"].map((key) => ({ key, code: WITHOUT_SETTINGS_CODE, reason: SETTINGS_ACCESS_TEXT.leftOut })),
    );
    const scheme = step(built, "scheme");
    expect(scheme.after).toMatchObject({ settings: 0 });
    for (const key of ["DaysQuoteValid", "AddressLookup", "RatingVersion"]) {
      expect(scheme.notes?.some((note) => note.startsWith(`Setting ${key} left out (${WITHOUT_SETTINGS_CODE}):`))).toBe(true);
    }
    // The fields still go: the choice leaves out the settings only.
    expect(built.scheme.fields.length).toBeGreaterThan(0);
  });

  it("changes nothing for an AdmSuperUsers session that makes no choice", () => {
    const built = planOf(true);
    expect(built.scheme.settings).toHaveLength(3);
    expect(built.scheme.leftOutSettings).toBeUndefined();
    expect(built.issues.map(({ id }) => id)).not.toContain("import:settings-access");
  });
});

// Slice 11 Task 9: the plan of a built bundle. Its question-set unit keeps the scheme id of the reference bundle in its
// own slot, as in any export.
describe("buildImportPlan: a built bundle", () => {
  async function planBuilt(bundleId?: string, input: Partial<Parameters<typeof buildImportPlan>[0]> = {}) {
    const { manifest, records } = await builtBundle(bundleId);
    const mappings = buildMappings(manifest, records, TARGET);
    const review = reviewMappings(mappings, new Map(), TARGET);
    const built = buildImportPlan({ manifest, records, review, environment: "dev", targetInsurers: TARGET.insurers, settingsReadable: true, edits: NO_EDITS, ...input });
    return { manifest, built, scheme: mappings.find(({ idKind }) => idKind === "scheme") };
  }

  it("is ready, with the scheme, the lookup, the question set, and Publish, and no blocked unit", async () => {
    const { manifest, built } = await planBuilt();
    expect(built.blocked).toEqual([]);
    expect(built.ready).toBe(true);
    expect(built.steps.map(({ key }) => key)).toEqual(["scheme", "lookups:lookups-1.json", "question-set:question-set-1.json", "publish"]);
    expect(built.schemeName).toBe(BUILT_SCHEME);
    const proposal = importProposal(built, { manifest, accountId: 4471, sources: [], notRead: [] });
    expect(proposal.title).toBe(`Import ${BUILT_SCHEME}`);
    expect(validateProposal(proposal, { readOnly: false }).filter(({ blocking }) => blocking)).toEqual([]);
  });

  it("gives each built bundle of one workbook its own scheme key", async () => {
    const first = await planBuilt("b-built-1");
    const second = await planBuilt("b-built-2");
    expect(first.scheme?.key).toBe(mappingKey("scheme", "b-built-1"));
    expect(second.scheme?.key).toBe(mappingKey("scheme", "b-built-2"));
    expect(first.scheme?.name).toBe(BUILT_SCHEME);
  });

  it("takes an existing scheme of the target, and then leaves out the question set", async () => {
    const { built } = await planBuilt("b-built-1", { targetScheme: TARGET_SCHEME });
    expect(built.later).toMatchObject({ existing: true, schemeId: TARGET_SCHEME.schemeId });
    expect(built.leftOut.map(({ by }) => by)).toEqual(["target", "target"]);
  });
});
