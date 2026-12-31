import { describe, expect, it } from "vitest";
import { validSet } from "../../../test/question-set-builder";
import { curatedContext } from "../../domain/change/context";
import type { DataLookup } from "../../domain/change/lookups";
import type { OneChange } from "../../domain/change/one-change";
import type { Proposal, Source, Step } from "../../domain/proposal";
import type { QuestionSet } from "../../domain/question-set/types";
import { DUPLICATE_ISSUE_ID, validateProposal } from "../../domain/validate-proposal";
import type { DiffEntry } from "../../domain/change/diff";
import { COVERAGE_REASON, type CoverageStatement } from "../../domain/change/coverage";
import { problemText } from "./change-problems";
import type { OutsideReads, PlaceRead, RatingRecord } from "../../domain/change/system-id-references";
import type { Rule } from "../../domain/rules/types";
import { parseRatingRead, RATING_LIMIT_TEXT } from "../../domain/change/rating-names";
import { buildSchemeEditProposal, diffValues, PUBLISH_COMMENT, requestCoverage, type ChangeReply, type EditBase } from "./scheme-edit-proposal";

// The proposal of a scheme edit, built in the browser from the base set and the change in the act reply.
// Spec: docs/specs/done/slice-2-scheme-edit.md, "The loop" and "Contracts". All names and values are synthetic.

const MODEL = "@cf/zai-org/glm-5.3";
const SCHEME_ID = 55;
const DEV_BASE = "https://api.dev.schemeserve.com";
const LOOKUPS: DataLookup[] = [
  { dataLookupId: 41, displayName: "Vehicle Makes" },
  { dataLookupId: 42, displayName: "Occupations" },
  { dataLookupId: 43, displayName: "Vehicle Colours" },
];

function sources(): Source[] {
  const readAt = "2026-11-26T10:00:00.000Z";
  return [
    { id: "scheme", name: "Scheme", environment: "dev", path: `/schemes/${SCHEME_ID}`, readAt, size: { fields: 6 } },
    { id: "question-set", name: "Question set, saved", environment: "dev", path: `/questionsets/scheme/${SCHEME_ID}/saved`, readAt, size: { pages: 3 } },
    { id: "data-lookups", name: "Data lookups", environment: "dev", path: "/datalookups", readAt, size: { lookups: 3 } },
  ];
}

function base(overrides: Partial<EditBase> = {}): EditBase {
  return {
    schemeId: SCHEME_ID,
    name: "Synthetic cargo",
    set: validSet(),
    sources: sources(),
    notRead: [],
    riskGroupsRead: true,
    raw: undefined,
    unknownFields: [],
    lookups: LOOKUPS,
    // A visible scheme. Core leaves out Disabled false (slice 15 Task 13).
    schemeHidden: false,
    ...overrides,
  };
}

function reply(change: OneChange | null, overrides: Partial<ChangeReply> = {}): ChangeReply {
  return {
    change,
    model: MODEL,
    durationMs: 1500,
    issues: change === null ? [{ id: "act:unreadable-change", title: "x", reason: "y", blocking: true }] : [],
    ...overrides,
  };
}

type BuildOptions = { environment?: "dev" | "live"; readOnly?: boolean; request?: string; editBase?: EditBase };

function build(change: OneChange | null, options: BuildOptions = {}) {
  const editBase = options.editBase ?? base();
  const request = options.request ?? "Change the shop questions.";
  return buildSchemeEditProposal({
    id: "scheme-edit-1",
    identity: { environment: options.environment ?? "dev", accountId: 7, readOnly: options.readOnly ?? false },
    request,
    base: editBase,
    context: curatedContext(editBase.set, editBase.lookups ?? [], request),
    reply: reply(change),
  });
}

function step(proposal: Proposal, n: number): Step {
  const found = proposal.change.steps.find((item) => item.n === n);
  if (!found) throw new Error(`No step ${n}.`);
  return found;
}

function issueIds(proposal: Proposal): string[] {
  return proposal.action.issues.map((issue) => issue.id);
}

const UPDATE_REQUIRED: OneChange = { op: "update-question", formName: "ShopName", field: "required", value: false };

describe("buildSchemeEditProposal", () => {
  it("builds part 1 from the sources of the open and the shortlist count", () => {
    const { proposal, contextNotes } = build(UPDATE_REQUIRED, { request: "Add a question for vehicle makes" });
    expect(proposal.context.sources.map((source) => source.id)).toEqual(["scheme", "question-set", "data-lookups"]);
    expect(proposal.context.notRead).toEqual([]);
    expect(contextNotes).toEqual(["2 of 3 data lookups sent to the model, matched by words in the request"]);
  });

  it("writes the lookup counts with a thousands separator", () => {
    const many: DataLookup[] = Array.from({ length: 2340 }, (_, index) => ({ dataLookupId: index + 1, displayName: `Synthetic list ${index + 1}` }));
    const { contextNotes } = build(UPDATE_REQUIRED, { editBase: base({ lookups: many }), request: "Use the synthetic list" });
    expect(contextNotes).toEqual(["2,340 of 2,340 data lookups sent to the model, matched by words in the request"]);
  });

  it("gives no lookup count and keeps the not read line when the lookups were not read", () => {
    const notRead = ["Data lookups: Assist could not read the list, so no change can set a lookup"];
    const { proposal, contextNotes } = build(UPDATE_REQUIRED, { editBase: base({ lookups: undefined, notRead }) });
    expect(contextNotes).toEqual([]);
    expect(proposal.context.notRead).toEqual(notRead);
  });

  it("builds part 2 with the model method, the change as evidence, and every check on the new set", () => {
    const { proposal } = build(UPDATE_REQUIRED);
    expect(proposal.action.method).toEqual({ kind: "model", model: MODEL, task: "scheme-edit", durationMs: 1500 });
    expect(proposal.action.evidence).toEqual([{ kind: "model-reply", quote: JSON.stringify(UPDATE_REQUIRED, null, 2) }]);
    expect(proposal.action.checks?.length).toBe(14);
    expect(proposal.action.checks?.every((check) => check.state === "passed")).toBe(true);
  });

  it("builds step 1, save, with the diff rows, and step 2, publish, that depends on it", () => {
    const { proposal } = build(UPDATE_REQUIRED);
    expect(proposal.change.steps).toHaveLength(2);
    const save = step(proposal, 1);
    expect(save).toMatchObject({
      operation: "question-set.save",
      target: `scheme ${SCHEME_ID}, saved question set`,
      destination: { environment: "dev", base: DEV_BASE, accountId: "7" },
      before: { "Page1 / ShopName / required": true },
      after: { "Page1 / ShopName / required": false },
      included: true,
    });
    expect(save.checks).toHaveLength(14);
    expect(save.checks.every((check) => check.passed)).toBe(true);
    expect(step(proposal, 2)).toEqual({
      n: 2,
      operation: "question-set.publish",
      target: `scheme ${SCHEME_ID}, published question set`,
      destination: { environment: "dev", base: DEV_BASE, accountId: "7" },
      before: null,
      after: { riskGroups: ["Main", "Contents"] },
      checks: [],
      included: true,
      dependsOn: [1],
      comment: PUBLISH_COMMENT,
    });
    expect(PUBLISH_COMMENT).toBe(
      "Publish creates a template row, writes the pages, and deletes each risk group, except Main, that the set does not hold. " +
        "Assist did not read the published set, so it shows no risk groups before.",
    );
    expect(validateProposal(proposal, { readOnly: false })).toEqual([]);
  });

  it("gives the diff rows of add-question", () => {
    const change: OneChange = {
      op: "add-question",
      page: "Page1",
      after: "ShopName",
      question: { formName: "WebsiteAddress", controlType: "Text", text: "Website address", required: false },
    };
    const save = step(build(change).proposal, 1);
    expect(save.before).toEqual({});
    expect(Object.keys(save.after ?? {})).toEqual(["Page1 / WebsiteAddress"]);
    expect(save.after?.["Page1 / WebsiteAddress"]).toMatchObject({
      formName: "WebsiteAddress",
      controlType: "Text",
      text: "Website address",
      required: false,
      showOnFirstPremiumQuote: true,
      showOnMtaQuote: true,
      showOnRenewalQuote: true,
    });
  });

  it("gives the diff rows of remove-question, with the whole question before", () => {
    const change: OneChange = { op: "remove-question", formName: "ShopName" };
    const save = step(build(change).proposal, 1);
    expect(Object.keys(save.before ?? {})).toEqual(["Page1 / ShopName"]);
    expect(save.before?.["Page1 / ShopName"]).toEqual(validSet().questionPages[0].questions[0]);
    expect(save.after).toEqual({});
  });

  it("gives the diff rows of add-option", () => {
    const change: OneChange = { op: "add-option", formName: "ShopType", option: { key: "Online", value: "Online" } };
    const save = step(build(change).proposal, 1);
    expect(save.before).toEqual({});
    expect(save.after).toEqual({ "Page1 / ShopType / options[Online]": { key: "Online", value: "Online" } });
  });

  it("gives the diff rows of update-option", () => {
    const change: OneChange = { op: "update-option", formName: "ShopType", key: "Retail", value: "Retail shop" };
    const save = step(build(change).proposal, 1);
    expect(save.before).toEqual({ "Page1 / ShopType / options[Retail] / value": "Retail" });
    expect(save.after).toEqual({ "Page1 / ShopType / options[Retail] / value": "Retail shop" });
  });

  it("lists the question trigger that SchemeServe removes for remove-question, and the warn check reports it", () => {
    const { proposal } = build({ op: "remove-question", formName: "StockItems" });
    expect(step(proposal, 1).comment).toBe(
      'Question trigger 1 on the page "Shop details" (Page1) shows or hides StockItems. SchemeServe removes the trigger when it next loads the scheme.',
    );
    const check = proposal.action.checks?.find((item) => item.id === "trigger-target-exists");
    expect(check?.state).toBe("failed");
    expect(validateProposal(proposal, { readOnly: false })).toEqual([]);
  });

  it("lists the validator that SchemeServe removes for remove-question, and the warn check reports it", () => {
    const { proposal } = build({ op: "remove-question", formName: "ShopName" });
    expect(step(proposal, 1).comment).toBe(
      'Validator 1 on the page "Shop details" (Page1) tests ShopName. SchemeServe removes the validator when it next loads the scheme.',
    );
    expect(proposal.action.checks?.find((item) => item.id === "validator-target-exists")?.state).toBe("failed");
  });

  it("lists each trigger that stays and tests the removed question, and the warn check reports them", () => {
    const { proposal } = build({ op: "remove-question", formName: "ShopType" });
    expect(step(proposal, 1).comment).toBe(
      [
        'Question trigger 1 on the page "Shop details" (Page1) tests ShopType in a rule. The trigger stays, and its rule tests a question that does not exist.',
        "Page trigger 1 tests ShopType in a rule. The trigger stays, and its rule tests a question that does not exist.",
      ].join("\n"),
    );
    expect(proposal.action.checks?.find((item) => item.id === "test-question-exists")?.state).toBe("failed");
  });

  it("gives a proposal with no steps for a duplicate change, and names the question in part 2", () => {
    const change: OneChange = { op: "duplicate", formName: "ShopName", reason: "The set asks for the shop name." };
    const { proposal } = build(change);
    expect(proposal.change.steps).toEqual([]);
    const issue = proposal.action.issues.find((item) => item.id === DUPLICATE_ISSUE_ID);
    expect(issue).toEqual({
      id: DUPLICATE_ISSUE_ID,
      title: "The question ShopName exists",
      reason: "The request asks for a question that the set has. Assist makes no change. The model gives its reason in its reply above.",
      blocking: false,
    });
    expect(proposal.action.evidence[0]).toEqual({ kind: "model-reply", quote: JSON.stringify(change, null, 2) });
    expect(validateProposal(proposal, { readOnly: false })).toEqual([]);
  });

  it("gives a blocking issue in plain words for a duplicate change that names no question of the set", () => {
    const { proposal } = build({ op: "duplicate", formName: "NoSuchQuestion", reason: "x" });
    expect(proposal.change.steps).toEqual([]);
    expect(proposal.action.issues).toEqual([
      {
        id: "apply:1:question-not-found",
        title: "Assist cannot apply the change",
        reason: "The question set has no question with the form name NoSuchQuestion.",
        blocking: true,
      },
    ]);
  });

  it("gives a blocking issue in plain words and no steps for a change that applyChange refuses", () => {
    const { proposal } = build({ op: "remove-question", formName: "BasicPremiumTotal" });
    expect(proposal.change.steps).toEqual([]);
    expect(proposal.action.issues).toEqual([
      {
        id: "apply:1:calculation-page-question",
        title: "Assist cannot apply the change",
        reason: "The question BasicPremiumTotal is on the calculation page. Assist does not remove it.",
        blocking: true,
      },
    ]);
    expect(proposal.action.checks).toBeUndefined();
  });

  it("asks for the lookup when a lookup question has none", () => {
    const change: OneChange = {
      op: "add-question",
      page: "Page1",
      after: null,
      question: { formName: "VehicleMake", controlType: "FileLookup", text: "Vehicle make", required: true },
    };
    const { proposal } = build(change);
    expect(proposal.action.issues).toEqual([
      {
        id: "apply:1:lookup-required",
        title: "Assist cannot apply the change",
        reason: "The question VehicleMake needs a data lookup. Name the lookup to use.",
        blocking: true,
      },
    ]);
  });

  it("refuses a lookup when the lookups were not read", () => {
    const change: OneChange = {
      op: "add-question",
      page: "Page1",
      after: null,
      question: { formName: "VehicleMake", controlType: "FileLookup", text: "Vehicle make", required: true, fileLookup: "41" },
    };
    const { proposal } = build(change, { editBase: base({ lookups: undefined }) });
    expect(issueIds(proposal)).toEqual(["apply:1:lookups-not-read"]);
    expect(proposal.action.issues[0].reason).toBe("Assist could not read the data lookups, so it cannot set a lookup on the question VehicleMake.");
  });

  it("blocks step 1 when the base holds a field that Assist does not know, and names the field in debug only", () => {
    const { proposal } = build(UPDATE_REQUIRED, { editBase: base({ unknownFields: ["$.questionPages[0].questions[0].futureField"] }) });
    expect(proposal.change.steps).toHaveLength(2);
    const issue = proposal.action.issues.find((item) => item.id === "scheme-edit:unknown-field");
    expect(issue).toEqual({
      id: "scheme-edit:unknown-field",
      title: "Step 1 cannot save: SchemeServe sent a field that Assist does not know",
      reason: "SchemeServe sent a field that Assist does not know, so Assist does not save, to keep that field.",
      blocking: true,
      debug: "Unknown fields: $.questionPages[0].questions[0].futureField",
    });
  });

  it("blocks step 1 when the risk groups were not read", () => {
    const set: QuestionSet = { ...validSet(), riskGroups: [] };
    const { proposal } = build(UPDATE_REQUIRED, { editBase: base({ set, riskGroupsRead: false }) });
    expect(proposal.change.steps).toHaveLength(2);
    const issue = proposal.action.issues.find((item) => item.id === "scheme-edit:risk-groups-not-read");
    expect(issue).toEqual({
      id: "scheme-edit:risk-groups-not-read",
      title: "Step 1 cannot save: Assist did not read the risk groups",
      reason:
        "SchemeServe sent no risk groups for this scheme. A save needs the risk group Main, and Publish deletes each risk group that the set does not hold.",
      blocking: true,
    });
    expect(validateProposal(proposal, { readOnly: false }).map((item) => item.id)).toContain("scheme-edit:risk-groups-not-read");
  });

  it("blocks Confirm with the check named when a fail check fails on the new set", () => {
    // checkOneChange refuses each change that a fail check would find, so the base set already has the fault.
    // Core refuses a save of a modifier with insurer values (modifier-insurer-values).
    const set = validSet();
    set.riskGroups[0].modifiers[0].insurerValues = [{ insurerId: 5, value: 1 }];
    const { proposal } = build(UPDATE_REQUIRED, { editBase: base({ set }) });
    expect(proposal.change.steps).toHaveLength(2);
    const issue = proposal.action.issues.find((item) => item.id === "check:modifier-insurer-values");
    expect(issue?.blocking).toBe(true);
    expect(issue?.title).toBe(`A check found a problem: ${proposal.action.checks?.find((check) => check.id === "modifier-insurer-values")?.title}`);
    expect(validateProposal(proposal, { readOnly: false }).map((item) => item.id)).toEqual(["check:modifier-insurer-values"]);
  });

  it("gives the plain words of step 1, built from the diff and the sets", () => {
    const { plain } = build(UPDATE_REQUIRED);
    expect(plain).toEqual({
      change: {
        groups: [
          {
            page: "Shop details",
            items: [
              {
                kind: "change",
                action: "Change question",
                subject: "Shop name (ShopName)",
                text: "Change question Shop name (ShopName) on Shop details.",
                rows: [{ label: "Required", before: "yes", after: "no" }],
                details: [],
              },
            ],
          },
        ],
        pages: 1,
        questions: 1,
      },
      pageIds: ["Page1"],
    });
  });

  it("gives the reason of a duplicate as the words of the model, and no plain change", () => {
    const { plain } = build({ op: "duplicate", formName: "ShopName", reason: "The set asks for the shop name." });
    expect(plain).toEqual({ change: { groups: [], pages: 0, questions: 0 }, modelReason: "The set asks for the shop name." });
  });

  it("gives the save and Publish on live when the session can write", () => {
    const { proposal, newSet } = build(UPDATE_REQUIRED, { environment: "live" });
    expect(proposal.change.steps.map((item) => [item.operation, item.destination.environment])).toEqual([
      ["question-set.save", "live"],
      ["question-set.publish", "live"],
    ]);
    expect(newSet).toBeDefined();
    expect(validateProposal(proposal, { readOnly: false })).toEqual([]);
  });

  it("gives no steps in a read-only session on live", () => {
    const { proposal } = build(UPDATE_REQUIRED, { environment: "live", readOnly: true });
    expect(proposal.environment).toBe("live");
    expect(proposal.change.steps).toEqual([]);
    expect(proposal.action.checks?.length).toBe(14);
    expect(validateProposal(proposal, { readOnly: true })).toEqual([]);
  });

  it("gives the unreadable-change issue in plain words and no steps when the reply has no change", () => {
    const { proposal } = build(null);
    expect(proposal.change.steps).toEqual([]);
    expect(proposal.action.evidence).toEqual([]);
    expect(proposal.action.issues).toEqual([
      {
        id: "act:unreadable-change",
        title: "The model did not give a change that Assist can read",
        reason: "Nothing changes. Send the request again, or say it in other words.",
        blocking: true,
      },
    ]);
  });

  // Plan: docs/specs/done/slice-2-scheme-edit-plan.md, Task 23.
  it("adds a note that is not blocking with the place of the change in the order, when the request gave more than one", () => {
    const editBase = base();
    const request = "Change the shop questions.";
    const input = {
      id: "scheme-edit-1",
      identity: { environment: "dev" as const, accountId: 7, readOnly: false },
      request,
      base: editBase,
      context: curatedContext(editBase.set, editBase.lookups ?? [], request),
      reply: reply(UPDATE_REQUIRED),
    };
    const first = buildSchemeEditProposal({ ...input, order: { n: 1, of: 2 } }).proposal;
    expect(first.action.issues).toContainEqual({
      id: "scheme-edit:order",
      title: "Change 1 of 2",
      reason: "Assist shows the next change after you confirm this one and the save passes.",
      blocking: false,
    });
    expect(validateProposal(first, { readOnly: false })).toEqual([]);
    expect(first.change.steps).toHaveLength(2);
    expect(issueIds(buildSchemeEditProposal(input).proposal)).not.toContain("scheme-edit:order");
    expect(issueIds(buildSchemeEditProposal({ ...input, order: { n: 1, of: 1 } }).proposal)).not.toContain("scheme-edit:order");
  });

  it("keeps the order note on a later change that does not apply, beside the reason", () => {
    const editBase = base();
    const request = "Change the shop questions.";
    const missing: OneChange = { op: "remove-question", formName: "NoSuchQuestion" };
    const { proposal } = buildSchemeEditProposal({
      id: "scheme-edit-2",
      identity: { environment: "dev", accountId: 7, readOnly: false },
      request,
      base: editBase,
      context: curatedContext(editBase.set, editBase.lookups ?? [], request),
      reply: reply(missing),
      order: { n: 2, of: 2 },
    });
    expect(proposal.change.steps).toEqual([]);
    expect(issueIds(proposal)).toEqual(["apply:1:question-not-found", "scheme-edit:order"]);
  });

  // Review finding 5: a later proposal names its place in the order.
  it("adds the place in the order to the title of a later proposal, and keeps the title within 80 characters", () => {
    const editBase = base();
    const input = (request: string) => ({
      id: "scheme-edit-3",
      identity: { environment: "dev" as const, accountId: 7, readOnly: false },
      request,
      base: editBase,
      context: curatedContext(editBase.set, editBase.lookups ?? [], request),
      reply: reply(UPDATE_REQUIRED),
    });
    expect(buildSchemeEditProposal({ ...input("Change the shop questions."), order: { n: 1, of: 2 } }).proposal.title).toBe("Change question Shop name");
    expect(buildSchemeEditProposal({ ...input("Change the shop questions."), order: { n: 2, of: 2 } }).proposal.title).toBe("Change question Shop name (change 2 of 2)");
    const long = buildSchemeEditProposal({ ...input("x".repeat(100)), reply: reply({ op: "duplicate", formName: "ShopName", reason: "Synthetic." }), order: { n: 2, of: 3 } }).proposal.title;
    expect(long.length).toBe(80);
    expect(long.endsWith("… (change 2 of 3)")).toBe(true);
  });

  it("names the proposal after its change, without the system id, and after the first line of the request when there is no change", () => {
    const fee: OneChange = { op: "add-question", page: "Page1", after: "ShopType", question: { formName: "Fee", controlType: "Money", text: "What is the fee (net)?", required: false } };
    expect(build(fee, { request: "Ask for the fee\nThanks" }).proposal.title).toBe("Add question What is the fee (net)?");
    expect(build(UPDATE_REQUIRED, { request: "Make the shop name optional\nThanks" }).proposal.title).toBe("Change question Shop name");
    expect(build({ op: "duplicate", formName: "ShopName", reason: "Synthetic." }, { request: "Make the shop name optional\nThanks" }).proposal.title).toBe("Make the shop name optional");
  });
});

// SE6 of slice 19: the title of each kind of change.
describe("the title of a proposal", () => {
  const insurers = [{ insurerId: 5, name: "Northgate Insurance" }, { insurerId: 7, name: "Harbour Mutual" }];
  const loaded = (list: typeof insurers) => ({ status: "loaded" as const, readAt: "2026-11-26T10:00:00.000Z", list });
  const editBase = base({ insurers: loaded(insurers), accountInsurers: loaded([...insurers, { insurerId: 12, name: "Fernhill Casualty" }]) });
  const TITLES: Record<string, [OneChange, string]> = {
    "add a question": [{ op: "add-question", page: "Page1", after: "ShopType", question: { formName: "Fee", controlType: "Money", text: "What is the fee?", required: false } }, "Add question What is the fee?"],
    "change a question": [UPDATE_REQUIRED, "Change question Shop name"],
    "remove a question": [{ op: "remove-question", formName: "ShopName" }, "Remove question Shop name"],
    "add an option": [{ op: "add-option", formName: "ShopType", option: { key: "Kiosk", value: "Kiosk" } }, "Change question Shop type"],
    "change an option": [{ op: "update-option", formName: "ShopType", key: "Retail", value: "Shop" }, "Change question Shop type"],
    "change a column": [{ op: "update-column", formName: "StockItems", column: "Description", field: "text", value: "Kind" }, "Change question Stock items"],
    "add a page": [{ op: "add-page", page: { questionPageId: "PageNew", pageTitle: "Claims history", stubTitle: "Claims" }, after: "Page1" }, "Add page Claims history"],
    "change a system id": [{ op: "change-system-id", formName: "ShopName", newName: "TradingName" }, "Change system id ShopName"],
    "change system ids": [{ op: "change-system-ids", items: [{ item: 1, change: { op: "change-system-id", formName: "ShopName", newName: "TradingName" } }, { item: 2, change: { op: "change-system-id", formName: "ShopType", newName: "TradeType" } }] }, "Change 2 system ids"],
    "set an insurer": [{ op: "risk-group.set-insurer", riskGroup: "Main", insurerName: "Harbour Mutual" }, "Change risk group Main"],
    "add an insurer": [{ op: "scheme.add-insurer", insurerName: "Fernhill Casualty" }, "Add insurer Fernhill Casualty"],
  };
  it.each(Object.entries(TITLES))("%s", (_name, [change, title]) => {
    expect(build(change, { editBase }).proposal.title).toBe(title);
  });
});

describe("diffValues", () => {
  function entry(kind: DiffEntry["kind"], display: string, before: unknown, after: unknown): DiffEntry {
    return { kind, path: { level: "question", page: "Page1", formName: "A", optionKey: null, field: null, display }, before, after };
  }

  it("keys each entry by its display path", () => {
    expect(diffValues([entry("changed", "Page1 / A / text", "x", "y"), entry("added", "Page1 / B", undefined, { formName: "B" })])).toEqual({
      before: { "Page1 / A / text": "x" },
      after: { "Page1 / A / text": "y", "Page1 / B": { formName: "B" } },
      repeated: [],
    });
  });

  it("reports a display path that two entries share, so that no value overwrites another", () => {
    const result = diffValues([entry("removed", "Page1 / A", { n: 1 }, undefined), entry("removed", "Page1 / A", { n: 2 }, undefined)]);
    expect(result.repeated).toEqual(["Page1 / A"]);
  });
});

describe("problemText", () => {
  it("shows at most 80 characters of an identifier, with a mark when it is cut", () => {
    const long = "A".repeat(100);
    expect(problemText({ kind: "question-not-found", formName: long })).toBe(`The question set has no question with the form name ${"A".repeat(80)}….`);
    expect(problemText({ kind: "question-not-found", formName: "A".repeat(80) })).toBe(`The question set has no question with the form name ${"A".repeat(80)}.`);
  });

  it("gives a reason for each problem of add-page, with the page ids only", () => {
    expect(problemText({ kind: "page-id-exists", page: "Page1" })).toBe("The question set has a page with the id Page1.");
    expect(problemText({ kind: "page-id-has-whitespace", page: "Page 2" })).toBe("The page id Page 2 has white space. Assist does not add a page id with white space.");
    expect(problemText({ kind: "page-id-reserved", page: "PageCalculation" })).toBe("SchemeServe keeps the page id PageCalculation for its own page. Assist does not add it.");
    expect(problemText({ kind: "after-page-not-found", after: "PageMissing" })).toBe("The question set has no page with the id PageMissing.");
    expect(problemText({ kind: "page-after-post-quote", page: "PageClaims", after: "PageUnderwriting" })).toBe(
      "Assist cannot add the page PageClaims after PageUnderwriting, because a page that shows after the quote comes before that place. A new page goes before the pages that show after the quote.",
    );
  });
});

// Plan: docs/specs/doing/slice-2a-feedback-from-user-plan.md, Task 1.
describe("buildSchemeEditProposal: coverage", () => {
  const STATEMENT: CoverageStatement = {
    kinds: [{ kind: "yes-no" }],
    entries: [
      { level: "question", name: "ShopName", question: "ShopName", column: null, pageId: "Page1", pageIndex: 0, questionIndex: 0, columnIndex: null, covered: true },
      {
        level: "column",
        name: "StockItems_Description",
        question: "StockItems",
        column: "Description",
        pageId: "Page1",
        pageIndex: 0,
        questionIndex: 2,
        columnIndex: 0,
        covered: false,
        reason: COVERAGE_REASON.column,
      },
    ],
  };

  function withCoverage(coverage: CoverageStatement | undefined, editBase = base()) {
    return buildSchemeEditProposal({
      id: "scheme-edit-1",
      identity: { environment: "dev", accountId: 7, readOnly: false },
      request: "Change all Yes/No to Text",
      base: editBase,
      context: curatedContext(editBase.set, editBase.lookups ?? [], "Change all Yes/No to Text"),
      reply: reply(UPDATE_REQUIRED),
      // The view comes from the set that the request read: here the fixture.
      ...(coverage ? { coverage: requestCoverage(coverage, validSet()) } : {}),
    });
  }

  it("puts each match in the coverage of the proposal, with the page, and the reason of each match not covered", () => {
    const { proposal } = withCoverage(STATEMENT);
    expect(proposal.action.coverage).toEqual([
      { unit: "Shop details: ShopName", covered: true },
      { unit: "Shop details: StockItems_Description", covered: false, reason: COVERAGE_REASON.column },
    ]);
  });

  it("gives the plain coverage by page, with the summary", () => {
    const { coverage } = withCoverage(STATEMENT);
    expect(coverage).toEqual({
      summary: "Yes/No: 1 question and 1 column match. The planned changes cover 1 of 2.",
      covered: [{ page: "Shop details", items: [{ text: "Question Shop name (ShopName)" }] }],
      notCovered: [{ page: "Shop details", items: [{ text: "Column Description of StockItems (StockItems_Description)", reason: COVERAGE_REASON.column }] }],
    });
  });

  it("keeps the page names of the set that the request read when a later base has a new first page", () => {
    const read = validSet();
    const later = { ...read, questionPages: [{ ...read.questionPages[0], questionPageId: "PageNew", pageTitle: "New first page", questions: [] }, ...read.questionPages] };
    const { coverage, proposal } = withCoverage(STATEMENT, base({ set: later }));
    expect(coverage?.covered[0]?.page).toBe("Shop details");
    expect(proposal.action.coverage.map((unit) => unit.unit)).toEqual(["Shop details: ShopName", "Shop details: StockItems_Description"]);
  });

  it.each<[number, number, string]>([
    [2, 0, "Yes/No: 2 questions match. The planned changes cover 0 of 2."],
    [0, 1, "Yes/No: 1 column matches. The planned changes cover 0 of 1."],
    [1, 2, "Yes/No: 1 question and 2 columns match. The planned changes cover 0 of 3."],
  ])("leaves out a zero count in the summary: %i questions and %i columns", (questions, columns, summary) => {
    const entries = [
      ...Array.from({ length: questions }, () => ({ ...STATEMENT.entries[0], covered: false })),
      ...Array.from({ length: columns }, () => STATEMENT.entries[1]),
    ];
    expect(requestCoverage({ kinds: STATEMENT.kinds, entries }, validSet()).plain.summary).toBe(summary);
  });

  it("names a question and a column with no form name by their text", () => {
    const set = validSet();
    const entries: CoverageStatement["entries"] = [
      { ...STATEMENT.entries[0], name: null, question: null, covered: false, reason: COVERAGE_REASON.questionNoFormName },
      { ...STATEMENT.entries[1], name: null, column: null, covered: false, reason: COVERAGE_REASON.columnNoFormName },
    ];
    const { plain, units } = requestCoverage({ kinds: STATEMENT.kinds, entries }, set);
    expect(plain.notCovered[0]?.items).toEqual([
      { text: "Question Shop name", reason: COVERAGE_REASON.questionNoFormName },
      { text: "Column Description of StockItems", reason: COVERAGE_REASON.columnNoFormName },
    ]);
    expect(units.map((unit) => unit.unit)).toEqual(["Shop details: Question Shop name", "Shop details: Column Description of StockItems"]);
  });

  it("says that nothing matches when the statement has no entries", () => {
    const { coverage, proposal } = withCoverage({ kinds: [{ kind: "control-type", controlType: "Money" }], entries: [] });
    expect(coverage).toEqual({ summary: "Money: no question or column in the set matches.", covered: [], notCovered: [] });
    expect(proposal.action.coverage).toEqual([]);
  });

  it("gives no coverage without a statement", () => {
    const { coverage, proposal } = withCoverage(undefined);
    expect(coverage).toBeUndefined();
    expect(proposal.action.coverage).toEqual([]);
  });
});

// Slice 15 Tasks 2 and 3. Task 3 finds the references outside the set. In this phase, each one blocks the save.
// All names are synthetic.
const READ = <T,>(records: readonly T[]): PlaceRead<T> => ({ status: "read", records });
const noOutside = (): OutsideReads => ({
  rules: READ([]),
  ratings: READ([]),
  endorsements: READ([]),
  emailTemplates: READ([]),
  documentTemplates: READ([]),
});

type Identity = Parameters<typeof buildSchemeEditProposal>[0]["identity"];

function buildWithOutside(change: OneChange, outside: OutsideReads | undefined, identity: Identity = { environment: "dev", accountId: 7, readOnly: false }) {
  const editBase = base();
  const request = "ShopName - Shop => Trading";
  return buildSchemeEditProposal({
    id: "scheme-edit-1",
    identity,
    request,
    base: editBase,
    context: curatedContext(editBase.set, editBase.lookups ?? [], request),
    reply: reply(change),
    ...(outside ? { outside } : {}),
  });
}

describe("buildSchemeEditProposal: change-system-id", () => {
  const RENAME: OneChange = { op: "change-system-id", formName: "ShopName", newName: "TradingName" };

  // The page does not read the notes in a session that cannot write (slice 13 Task 29).
  it("asks for no decision about the notes in a read-only session, and asks for one when a read failed", () => {
    expect(build(RENAME, { readOnly: true }).noteMoves).toBeUndefined();
    expect(build(RENAME).noteMoves).toMatchObject({ failed: expect.any(String) });
  });
  const withOutside = (outside: OutsideReads | undefined) => buildWithOutside(RENAME, outside);

  it("shows the change of the system id and each reference in the diff", () => {
    const { proposal } = build(RENAME);
    const save = step(proposal, 1);
    expect(save.before).toMatchObject({ "Page1 / TradingName / formName": "ShopName" });
    expect(save.after).toMatchObject({ "Page1 / TradingName / formName": "TradingName" });
    expect(Object.keys(save.after ?? {})).toContain("Page1 / validators");
  });

  it("runs every check on the new set", () => {
    const { proposal } = build(RENAME);
    expect(proposal.action.checks?.length).toBe(14);
    expect(proposal.action.checks?.filter((check) => check.state !== "passed")).toEqual([]);
  });

  it("can be signed off when no place outside the set names the old system id", () => {
    const { proposal } = withOutside(noOutside());
    expect(proposal.action.issues.filter((issue) => issue.blocking)).toEqual([]);
    expect(validateProposal(proposal, { readOnly: false })).toEqual([]);
    expect(proposal.action.issues).toContainEqual({
      id: "scheme-edit:system-id-outside",
      title: "References outside the question set: 0",
      reason:
        "Rules: 0 read, 0 references. Ratings: 0 read, 0 references. Endorsements: 0 read, 0 references. Email templates: 0 read, 0 references. Document templates: 0 read, 0 references.",
      blocking: false,
    });
  });

  // Slice 15 Task 9: the endorsement step changes each token, so a token in an endorsement does not block.
  it("lists each endorsement token that the endorsement step changes, and does not block", () => {
    const outside = noOutside();
    outside.endorsements = READ([
      { endorsementLibId: 41, title: "Clause", body: "<p>[ShopName] [Amount] [ShopName_Value]</p>" },
      { endorsementLibId: 42, title: "Clause [ShopName]", body: "<p>x</p>" },
    ]);
    const { proposal } = withOutside(outside);
    expect(proposal.action.issues).toContainEqual({
      id: "scheme-edit:system-id-outside:endorsements",
      title: "Endorsements: 3 tokens to change",
      reason:
        "Step 3 changes each token below. Then Assist reads each endorsement back. " +
        "Assist changes the token text only. The text around each token stays the same. " +
        "Each line shows a short part of the record around the token, before and after the change.\n" +
        "Endorsement 41, body, token 1: <p>[ShopName] [Amount] [ShopName_Value]</p> to <p>[TradingName] [Amount] [TradingName_Value]</p>\n" +
        "Endorsement 41, body, token 2: <p>[ShopName] [Amount] [ShopName_Value]</p> to <p>[TradingName] [Amount] [TradingName_Value]</p>\n" +
        "Endorsement 42, title, token 1: Clause [ShopName] to Clause [TradingName]",
      blocking: false,
    });
    expect(validateProposal(proposal, { readOnly: false })).toEqual([]);
  });

  it("blocks the save for each place that Assist did not read", () => {
    const outside = noOutside();
    outside.rules = { status: "not-read", reason: "Assist could not read the rules of the scheme from SchemeServe." };
    const { proposal } = withOutside(outside);
    expect(proposal.action.issues).toContainEqual({
      id: "scheme-edit:system-id-not-read:rules",
      title: "Rules: Assist could not check the references to the old system id",
      reason: "Assist could not read the rules of the scheme from SchemeServe. Assist cannot save this change until it can check this place.",
      blocking: true,
    });
  });

  it("blocks the save for each place except the document templates when Assist read no place outside the set", () => {
    const { proposal } = withOutside(undefined);
    const ids = proposal.action.issues.filter((issue) => issue.blocking).map((issue) => issue.id);
    expect(ids).toEqual([
      "scheme-edit:system-id-not-read:rules",
      "scheme-edit:system-id-not-read:ratings",
      "scheme-edit:system-id-not-read:endorsements",
      "scheme-edit:system-id-not-read:email-templates",
    ]);
    expect(proposal.action.issues.find((issue) => issue.id === "scheme-edit:system-id-not-read:document-templates")?.blocking).toBe(false);
  });

  // Slice 15 Task 11. Assist does not write document templates. A reference in a template, and a template that Assist
  // could not read, give a warning that does not block the sign-off.
  it("gives a warning that names each template and each token with its new name, and does not block", () => {
    const outside = noOutside();
    outside.documentTemplates = READ([
      { documentTemplateId: 51, name: "Policy schedule", texts: [{ part: "word/document.xml", text: "<w:t>[ShopName]</w:t><w:t>[shopname_Value]</w:t>" }] },
      { documentTemplateId: 52, name: null, texts: [{ part: "word/footer1.xml", text: "<w:t>[ShopName]</w:t>" }] },
    ]);
    const { proposal } = withOutside(outside);
    expect(proposal.action.issues).toContainEqual({
      id: "scheme-edit:system-id-outside:document-templates",
      title: "Document templates: 3 references to an old system id",
      reason:
        "Assist does not change document templates. Change each token below by hand. This warning does not stop the save.\n" +
        "Old system id to new system id: ShopName to TradingName.\n" +
        'Change the token [ShopName] to [TradingName] in the template "Policy schedule" (document template 51) by hand.\n' +
        'Change the token [shopname_Value] to [TradingName_Value] in the template "Policy schedule" (document template 51) by hand.\n' +
        "Change the token [ShopName] to [TradingName] in the document template 52 by hand.",
      blocking: false,
    });
    expect(proposal.action.issues.filter((issue) => issue.blocking)).toEqual([]);
    expect(validateProposal(proposal, { readOnly: false })).toEqual([]);
  });

  it("gives a warning that names each template that Assist could not read, and does not block", () => {
    const outside = noOutside();
    outside.documentTemplates = { status: "read", records: [], notRead: [{ recordId: 53, name: "Certificate", reason: "Assist does not read a file of the type pdf." }] };
    const { proposal } = withOutside(outside);
    expect(proposal.action.issues).toContainEqual({
      id: "scheme-edit:system-id-not-read:document-templates",
      title: "Document templates: Assist could not check the references to the old system id",
      reason:
        "Assist could not read these templates. Check each template by hand for a token with an old system id. This warning does not stop the save.\n" +
        "Old system id to new system id: ShopName to TradingName.\n" +
        'The template "Certificate" (document template 53): Assist does not read a file of the type pdf.',
      blocking: false,
    });
    expect(validateProposal(proposal, { readOnly: false })).toEqual([]);
  });

  it("gives a warning that does not block when Assist could not read the document templates of the scheme", () => {
    const outside = noOutside();
    outside.documentTemplates = { status: "not-read", reason: "Assist could not read the document templates of the scheme from SchemeServe." };
    const { proposal } = withOutside(outside);
    const issue = proposal.action.issues.find((item) => item.id === "scheme-edit:system-id-not-read:document-templates");
    expect(issue?.reason).toBe(
      "Assist could not read the list of document templates. Check each template of the scheme by hand. This warning does not stop the save.\n" +
        "Old system id to new system id: ShopName to TradingName.\n" +
        "Assist could not read the document templates of the scheme from SchemeServe.",
    );
    expect(issue?.blocking).toBe(false);
    expect(validateProposal(proposal, { readOnly: false })).toEqual([]);
  });

  it("counts each token of a template once in the title when two parts of the template hold it", () => {
    const outside = noOutside();
    outside.documentTemplates = READ([
      {
        documentTemplateId: 51,
        name: "Policy schedule",
        texts: [
          { part: "word/document.xml", text: "[ShopName]" },
          { part: "word/footer1.xml", text: "[ShopName]" },
        ],
      },
    ]);
    const { proposal } = withOutside(outside);
    const issue = proposal.action.issues.find((item) => item.id === "scheme-edit:system-id-outside:document-templates");
    expect(issue?.title).toBe("Document templates: 1 reference to an old system id");
    expect(issue?.reason.split("\n").filter((line) => line.startsWith("Change the token"))).toEqual([
      'Change the token [ShopName] to [TradingName] in the template "Policy schedule" (document template 51) by hand.',
    ]);
  });

  it("keeps the block of the other places when a document template also names the old system id", () => {
    const outside = noOutside();
    outside.rules = { status: "not-read", reason: "Assist could not read the rules of the scheme from SchemeServe." };
    // Slice 15 Task 9: a token that Assist cannot change in place still blocks.
    outside.endorsements = READ([{ endorsementLibId: 41, title: "Clause", body: "<p>[Shop<b>Name</b>]</p>" }]);
    outside.documentTemplates = READ([{ documentTemplateId: 51, name: "Policy schedule", texts: [{ part: "word/document.xml", text: "[ShopName]" }] }]);
    const { proposal } = withOutside(outside);
    expect(proposal.action.issues.filter((issue) => issue.blocking).map((issue) => issue.id)).toEqual([
      "scheme-edit:system-id-not-read:rules",
      "scheme-edit:system-id-outside:endorsements-problems",
    ]);
  });

  it("gives the new name of a row cell token of a changed column", () => {
    const outside = noOutside();
    outside.documentTemplates = READ([{ documentTemplateId: 54, name: "Stock list", texts: [{ part: "word/document.xml", text: "[StockItems_Row#1_Description]" }] }]);
    const { proposal } = buildWithOutside({ op: "change-system-id", formName: "StockItems", column: "Description", newName: "Detail" }, outside);
    const issue = proposal.action.issues.find((item) => item.id === "scheme-edit:system-id-outside:document-templates");
    expect(issue?.reason).toContain('Change the token [StockItems_Row#1_Description] to [StockItems_Row#1_Detail] in the template "Stock list" (document template 54) by hand.');
    expect(issue?.blocking).toBe(false);
  });
});

// Slice 15 Task 15. All the system id changes of a request form one proposal with one Confirm. All names are synthetic.
describe("buildSchemeEditProposal: change-system-ids", () => {
  const OUTSIDE = "scheme-edit:system-id-outside";

  function rename(formName: string, newName: string, item: number) {
    return { item, change: { op: "change-system-id" as const, formName, newName } };
  }

  // The valid set with ten more Text questions Q01 to Q10 on page 1.
  function tenBase(): EditBase {
    const set = validSet();
    const template = set.questionPages[0].questions[0];
    for (let n = 1; n <= 10; n += 1) set.questionPages[0].questions.push({ ...template, formName: `Q${String(n).padStart(2, "0")}` });
    return base({ set });
  }

  const TEN: OneChange = {
    op: "change-system-ids",
    items: Array.from({ length: 10 }, (_, index) => {
      const n = String(index + 1).padStart(2, "0");
      return rename(`Q${n}`, `Item${n}`, index + 1);
    }),
  };

  it("gives one proposal with ten system id changes and one save", () => {
    const { proposal } = build(TEN, { editBase: tenBase() });
    expect(proposal.change.steps.map((item) => item.operation)).toEqual(["question-set.save", "question-set.publish"]);
    const save = step(proposal, 1);
    for (let n = 1; n <= 10; n += 1) {
      const id = String(n).padStart(2, "0");
      expect(save.after).toMatchObject({ [`Page1 / Item${id} / formName`]: `Item${id}` });
    }
    expect(proposal.action.checks?.filter((check) => check.state !== "passed")).toEqual([]);
  });

  it("holds one summary of the references outside the set for the proposal, not one for each change", () => {
    const { proposal } = build(TEN, { editBase: tenBase() });
    expect(issueIds(proposal).filter((id) => id === OUTSIDE)).toHaveLength(1);
  });

  it("can be signed off for a swap of two system ids when no place outside the set names them", () => {
    const swap: OneChange = { op: "change-system-ids", items: [rename("ShopName", "ShopType", 1), rename("ShopType", "ShopName", 2)] };
    const { proposal } = buildWithOutside(swap, noOutside());
    expect(proposal.action.issues.filter((issue) => issue.blocking)).toEqual([]);
    expect(proposal.change.steps).toHaveLength(2);
  });

  it("finds the references outside the set of each item", () => {
    const two: OneChange = { op: "change-system-ids", items: [rename("ShopName", "Store", 1), rename("ShopType", "Kind", 2)] };
    const outside = noOutside();
    outside.endorsements = READ([{ endorsementLibId: 43, title: "Clause", body: "<p>[ShopName] and [ShopType_Value]</p>" }]);
    const { proposal } = buildWithOutside(two, outside);
    const issue = proposal.action.issues.find((item) => item.id === "scheme-edit:system-id-outside:endorsements");
    expect(issue?.reason).toContain("Endorsement 43, body, token 1: <p>[ShopName] and [ShopType_Value]</p> to <p>[Store] and [Kind_Value]</p>");
    expect(issue?.reason).toContain("Endorsement 43, body, token 2: <p>[ShopName] and [ShopType_Value]</p> to <p>[Store] and [Kind_Value]</p>");
    expect(issue?.blocking).toBe(false);
  });

  it("gives one token with the final name when the group changes a question and one of its columns", () => {
    const group: OneChange = {
      op: "change-system-ids",
      items: [rename("StockItems", "Stock", 1), { item: 2, change: { op: "change-system-id", formName: "StockItems", column: "Description", newName: "Detail" } }],
    };
    const outside = noOutside();
    outside.documentTemplates = READ([
      { documentTemplateId: 56, name: "Stock list", texts: [{ part: "word/document.xml", text: "[StockItems_Row#1_Description] [StockItems_Description]" }] },
    ]);
    const { proposal } = buildWithOutside(group, outside);
    const issue = proposal.action.issues.find((item) => item.id === "scheme-edit:system-id-outside:document-templates");
    expect(issue).toEqual({
      id: "scheme-edit:system-id-outside:document-templates",
      title: "Document templates: 2 references to an old system id",
      reason:
        "Assist does not change document templates. Change each token below by hand. This warning does not stop the save.\n" +
        "Old system id to new system id: StockItems to Stock, StockItems_Description to Stock_Detail.\n" +
        'Change the token [StockItems_Row#1_Description] to [Stock_Row#1_Detail] in the template "Stock list" (document template 56) by hand.\n' +
        'Change the token [StockItems_Description] to [Stock_Detail] in the template "Stock list" (document template 56) by hand.',
      blocking: false,
    });
  });

  it("maps each old system id to its new system id in the document template warning", () => {
    const two: OneChange = { op: "change-system-ids", items: [rename("ShopName", "Store", 1), rename("ShopType", "Kind", 2)] };
    const outside = noOutside();
    outside.documentTemplates = READ([{ documentTemplateId: 55, name: "Schedule", texts: [{ part: "word/document.xml", text: "[ShopName] and [ShopType_Value]" }] }]);
    const { proposal } = buildWithOutside(two, outside);
    const issue = proposal.action.issues.find((item) => item.id === "scheme-edit:system-id-outside:document-templates");
    expect(issue?.reason).toContain("Old system id to new system id: ShopName to Store, ShopType to Kind.");
    expect(issue?.reason).toContain('Change the token [ShopType_Value] to [Kind_Value] in the template "Schedule" (document template 55) by hand.');
    expect(issue?.blocking).toBe(false);
  });

  it("names the items of a repeated system id in a blocking issue", () => {
    const repeated: OneChange = { op: "change-system-ids", items: [rename("ShopName", "Store", 2), rename("ShopName", "Outlet", 5)] };
    const { proposal } = build(repeated);
    expect(proposal.action.issues).toContainEqual({
      id: "apply:items-2-5:system-id-items-same-system-id",
      title: "Items 2 and 5 of the list cannot change the system id",
      reason: "Items 2 and 5 change the same system id ShopName. Each system id can have one item only.",
      blocking: true,
    });
    expect(proposal.change.steps).toEqual([]);
  });

  it("names the items of a repeated new system id in a blocking issue", () => {
    const repeated: OneChange = { op: "change-system-ids", items: [rename("ShopName", "Store", 1), rename("ShopType", "Store", 3)] };
    const { proposal } = build(repeated);
    expect(proposal.action.issues).toContainEqual({
      id: "apply:items-1-3:system-id-items-same-new-name",
      title: "Items 1 and 3 of the list cannot change the system id",
      reason: "Items 1 and 3 give the same new system id Store. Each new system id must be different.",
      blocking: true,
    });
  });

  it("names the item of a problem of one change", () => {
    const inUse: OneChange = { op: "change-system-ids", items: [rename("ShopName", "Store", 1), rename("ShopType", "CoverTerm", 2)] };
    const { proposal } = build(inUse);
    expect(proposal.action.issues).toContainEqual({
      id: "apply:item-2:system-id-exists",
      title: "Item 2 of the list cannot change the system id",
      reason: problemText({ kind: "system-id-exists", systemId: "ShopType", newName: "CoverTerm" }),
      blocking: true,
    });
  });
});

// Slice 15 Task 5: the evidence of a change from the model quotes the changes of the model as they came, not the group
// or the mapped change that code made. All names are synthetic.
describe("buildSchemeEditProposal: the evidence of the model changes", () => {
  const RENAME: OneChange = { op: "change-system-id", formName: "ShopName", newName: "TradingName" };
  const GROUP: OneChange = { op: "change-system-ids", items: [{ item: 1, change: RENAME, modelChange: 1 }] };

  function buildQuoted(change: OneChange, modelQuotes: OneChange[]) {
    const editBase = base();
    const request = "Change the system id ShopName to TradingName.";
    return buildSchemeEditProposal({
      id: "scheme-edit-1",
      identity: { environment: "dev", accountId: 7, readOnly: false },
      request,
      base: editBase,
      context: curatedContext(editBase.set, editBase.lookups ?? [], request),
      reply: reply(change),
      modelQuotes,
    });
  }

  it("quotes each change of the model, not the group", () => {
    const { proposal } = buildQuoted(GROUP, [RENAME]);
    expect(proposal.action.evidence).toEqual([{ kind: "model-reply", quote: JSON.stringify(RENAME, null, 2) }]);
    expect(proposal.action.method).toMatchObject({ kind: "model" });
  });

  it("quotes nothing for a group of list items only", () => {
    const listOnly: OneChange = { op: "change-system-ids", items: [{ item: 1, change: RENAME }] };
    expect(buildQuoted(listOnly, []).proposal.action.evidence).toEqual([]);
  });

  it("quotes the change of the model before code mapped its name", () => {
    const asGiven: OneChange = { op: "update-question", formName: "OldName", field: "required", value: false };
    expect(buildQuoted(UPDATE_REQUIRED, [asGiven]).proposal.action.evidence).toEqual([{ kind: "model-reply", quote: JSON.stringify(asGiven, null, 2) }]);
  });
});

// Slice 15 Task 6: the write steps and the rule test values. Core can patch the condition testValue only (Core issue
// R2). All names are synthetic.
describe("buildSchemeEditProposal: the rule test values of a system id change", () => {
  const RENAME: OneChange = { op: "change-system-id", formName: "ShopName", newName: "TradingName" };

  function rule(ruleId: number, testValue: string, questionName = "ShopType"): Rule {
    return {
      ruleId,
      schemeId: SCHEME_ID,
      insurerId: 0,
      enabled: true,
      priority: 1,
      caseRecordType: null,
      caseRecordStatus: null,
      masterAccountId: 7,
      conditions: [
        {
          conditionId: ruleId * 10,
          conditionTypeId: 1,
          conditionTypeName: "Get Answer",
          operator: { known: true, name: "Equal_To" },
          testValue,
          parameters: [{ parameterValueId: ruleId * 100, name: "QuestionName", value: questionName }],
        },
      ],
      actions: [],
    };
  }

  function withRules(rules: Rule[], change: OneChange = RENAME, identity?: Identity) {
    const outside = noOutside();
    outside.rules = READ(rules);
    return buildWithOutside(change, outside, identity);
  }

  // Slice 13 Task 2: the error of UpdateParameters in Core (RulesData.cs). A patch of a rule whose actions have parameters can change an
  // unrelated rule, so Assist does not make this change on live.
  describe("the rules whose actions have parameters", () => {
    const LIVE_USER: Identity = { environment: "live", accountId: 7, readOnly: false };
    const action = (parameters: Rule["actions"][number]["parameters"]) => ({ actionId: 5, actionTypeId: 2, actionTypeName: "Refer", parameters });
    const withActions = (item: Rule, actions: Rule["actions"]): Rule => ({ ...item, actions });
    const plain = withActions(rule(31, "ShopName"), [action([])]);
    const loaded = withActions(rule(32, "ShopName"), [action([]), action([{ parameterValueId: 8, name: "Reason", value: "Check" }])]);
    // Core leaves out the actions of a rule in some reads, and the parser gives an empty list. Assist cannot tell then.
    const unclear = rule(33, "ShopName");
    const ID = "scheme-edit:live-rule-patch";

    it("gives no steps on live, and one short reason that names each such rule", () => {
      const { proposal, newSet, writePlan } = withRules([plain, loaded, unclear], RENAME, LIVE_USER);
      expect(proposal.change.steps).toEqual([]);
      expect(newSet).toBeUndefined();
      expect(writePlan).toBeUndefined();
      const issue = proposal.action.issues.find((item) => item.id === ID);
      expect(issue).toMatchObject({ blocking: true, title: "Assist cannot make this change on live" });
      expect(issue?.reason).toContain("Rule 32, Rule 33");
      expect(issue?.reason).not.toContain("Rule 31");
      expect(validateProposal(proposal, { readOnly: false }).map((item) => item.id)).toEqual([ID]);
      // No issue says that a step changes a rule.
      expect(proposal.action.issues.some((item) => /^Step \d/m.test(item.reason))).toBe(false);
    });

    it("gives the rules step on live when no action has a parameter", () => {
      const { proposal } = withRules([plain], RENAME, LIVE_USER);
      expect(proposal.change.steps.map((item) => item.operation)).toContain("rules.update");
      expect(validateProposal(proposal, { readOnly: false })).toEqual([]);
    });

    it("does not stop a change on live that patches no such rule", () => {
      const other = withActions(rule(34, "Yes"), loaded.actions);
      const { proposal } = withRules([other], RENAME, LIVE_USER);
      expect(proposal.change.steps.map((item) => item.operation)).toEqual(["question-set.save", "question-set.publish"]);
    });

    it.each(["dev", "labs", "beta"] as const)("does not change %s", (environment) => {
      const { proposal } = withRules([loaded, unclear], RENAME, { environment, accountId: 7, readOnly: false });
      expect(proposal.change.steps.map((item) => item.operation)).toContain("rules.update");
      expect(validateProposal(proposal, { readOnly: false })).toEqual([]);
    });
  });

  it("does not block a reference in a test value, and adds the rules step after the set save and Publish", () => {
    const { proposal } = withRules([rule(31, "ShopName"), rule(32, "[ShopName_Value] and [Amount]")]);
    expect(proposal.action.issues.filter((issue) => issue.blocking)).toEqual([]);
    expect(validateProposal(proposal, { readOnly: false })).toEqual([]);
    expect(proposal.change.steps.map((item) => [item.n, item.operation, item.dependsOn ?? []])).toEqual([
      [1, "question-set.save", []],
      [2, "question-set.publish", [1]],
      [3, "rules.update", [1, 2]],
    ]);
    const rules = step(proposal, 3);
    expect(rules.before).toEqual({ "Rule 31 / condition 310 / test value": "ShopName", "Rule 32 / condition 320 / test value": "[ShopName_Value] and [Amount]" });
    expect(rules.after).toEqual({ "Rule 31 / condition 310 / test value": "TradingName", "Rule 32 / condition 320 / test value": "[TradingName_Value] and [Amount]" });
  });

  it("shows each rule change with the rule id, the field, and the values before and after", () => {
    const { proposal } = withRules([rule(31, "ShopName")]);
    expect(proposal.action.issues).toContainEqual({
      id: "scheme-edit:system-id-outside:rules",
      title: "Rules: 1 test value to change",
      reason:
        "Step 3 changes each test value below. Then Assist reads each rule back. " +
        "The rules use the new system ids as soon as Assist writes them.\n" +
        "Rule 31, condition 310, test value: ShopName to TradingName",
      blocking: false,
    });
  });

  it("gives the write plan with the same steps as the proposal", () => {
    const { proposal, writePlan } = withRules([rule(31, "ShopName")]);
    expect(writePlan?.steps.map((item) => [item.n, item.operation])).toEqual(proposal.change.steps.map((item) => [item.n, item.operation]));
    expect(writePlan?.renames).toEqual([{ from: "ShopName", to: "TradingName" }]);
    expect(writePlan?.steps[2].records).toEqual([{ kind: "rule", ruleId: 31, conditions: [{ conditionId: 310, before: "ShopName", after: "TradingName" }] }]);
  });

  it("blocks a reference in a rule parameter, and the issue names Core issue R2", () => {
    const { proposal } = withRules([rule(33, "Yes", "ShopName")]);
    expect(proposal.action.issues).toContainEqual({
      id: "scheme-edit:system-id-outside:rules-parameters",
      title: "Rules: 1 reference in a rule parameter",
      reason:
        "Core cannot change a rule parameter yet (Core issue R2). Change the rule by hand, or wait for R2.\n" +
        "Rule 33: ShopName in condition 330, QuestionName (system id ShopName)",
      blocking: true,
    });
    expect(validateProposal(proposal, { readOnly: false }).map((issue) => issue.id)).toContain("scheme-edit:system-id-outside:rules-parameters");
    expect(proposal.change.steps.map((item) => item.operation)).toEqual(["question-set.save", "question-set.publish"]);
  });

  it("blocks a test value that Assist cannot change", () => {
    const set = validSet();
    const template = set.questionPages[0].questions[0];
    set.questionPages[0].questions.push({ ...template, formName: "SHOPNAME" });
    const group: OneChange = {
      op: "change-system-ids",
      items: [
        { item: 1, change: { op: "change-system-id", formName: "ShopName", newName: "TradingName" } },
        { item: 2, change: { op: "change-system-id", formName: "SHOPNAME", newName: "MarketName" } },
      ],
    };
    const outside = noOutside();
    outside.rules = READ([rule(34, "shopname")]);
    const request = "Change two system ids.";
    const editBase = base({ set });
    const { proposal } = buildSchemeEditProposal({
      id: "scheme-edit-1",
      identity: { environment: "dev", accountId: 7, readOnly: false },
      request,
      base: editBase,
      context: curatedContext(editBase.set, editBase.lookups ?? [], request),
      reply: reply(group),
      outside,
    });
    expect(proposal.action.issues).toContainEqual({
      id: "scheme-edit:system-id-outside:rules-test-values",
      title: "Rules: Assist cannot change 1 test value",
      reason: "Assist cannot find one new system id for each test value below. Change the rule by hand.\nRule 34, condition 340, test value: shopname",
      blocking: true,
    });
  });
});

// Slice 15 Task 8: the ratings step posts each rating that names an old system id again, with the new system ids. A
// rating that Assist cannot rebuild exactly from the read blocks the sign-off. All names are synthetic.
describe("buildSchemeEditProposal: change-system-id with ratings", () => {
  const RENAME: OneChange = { op: "change-system-id", formName: "ShopName", newName: "TradingName" };

  function rawRating(ratingId: number, parameter: string, recordType = "FirstPremium") {
    return {
      ratingId,
      schemeId: SCHEME_ID,
      insurerId: 3,
      riskGroupId: 0,
      isMainRiskGroup: true,
      recordType,
      tables: [{ runIndex: 0, rows: [{ conditions: [{ name: "Answer", parameter, value: "Yes", columnIndex: 0 }], actions: [{ name: "SetRate", parameter: "ShopType", value: "2", columnIndex: 1 }] }] }],
      masterAccountId: 7,
    };
  }

  function rating(ratingId: number, parameter: string, recordType = "FirstPremium", draft = false): RatingRecord {
    const raw = rawRating(ratingId, parameter, recordType);
    const read = parseRatingRead(raw);
    if (!read) throw new Error("The rating does not parse.");
    const items = raw.tables[0].rows[0].conditions.concat(raw.tables[0].rows[0].actions).map(({ name, parameter: text, value }) => ({ name, parameter: text, value }));
    return { ratingId, draft, items, ...(draft ? {} : { read }) };
  }

  function withRatings(ratings: RatingRecord[]) {
    const outside = noOutside();
    outside.ratings = READ(ratings);
    return buildWithOutside(RENAME, outside);
  }

  it("does not block a rating that Assist can rebuild, and adds the ratings step after the set save and Publish", () => {
    const { proposal, writePlan } = withRatings([rating(801, "ShopName|Yes")]);
    expect(proposal.action.issues.filter((issue) => issue.blocking)).toEqual([]);
    expect(validateProposal(proposal, { readOnly: false })).toEqual([]);
    expect(proposal.change.steps.map((item) => [item.n, item.operation, item.dependsOn ?? []])).toEqual([
      [1, "question-set.save", []],
      [2, "question-set.publish", [1]],
      [3, "ratings.replace", [1, 2]],
    ]);
    const ratings = step(proposal, 3);
    expect(ratings.before).toEqual({ "Rating 801 / table 1 / row 1 / condition 1 / parameter part 1": "ShopName" });
    expect(ratings.after).toEqual({ "Rating 801 / table 1 / row 1 / condition 1 / parameter part 1": "TradingName" });
    expect(writePlan?.steps.map((item) => [item.n, item.operation])).toEqual(proposal.change.steps.map((item) => [item.n, item.operation]));
    expect(proposal.action.issues).toContainEqual({
      id: "scheme-edit:system-id-outside:ratings",
      title: "Ratings: 1 rating to change",
      reason:
        "Step 3 posts each rating below again with the new system ids. SchemeServe gives the new rating a new id and deletes the old rating. " +
        "Then Assist reads each new rating back.\n" +
        "Rating 801, table 1, row 1, condition 1, parameter part 1: ShopName to TradingName",
      blocking: false,
    });
  });

  it("blocks a rating when another live rating has the same scheme, insurer, and risk group, and names the Core defect", () => {
    const { proposal } = withRatings([rating(801, "ShopName|Yes"), rating(802, "ShopType|Yes", "Renewal")]);
    expect(proposal.action.issues).toContainEqual({
      id: "scheme-edit:system-id-outside:ratings-limits",
      title: "Ratings: Assist cannot change the system ids in 1 rating",
      reason: `Assist cannot rebuild each rating below exactly from the read. Change the system ids in these ratings by hand.\nRating 801: ${RATING_LIMIT_TEXT.otherLive(802)}`,
      blocking: true,
    });
    expect(proposal.change.steps.map((item) => item.operation)).toEqual(["question-set.save", "question-set.publish"]);
    expect(validateProposal(proposal, { readOnly: false }).map((issue) => issue.id)).toContain("scheme-edit:system-id-outside:ratings-limits");
  });

  it("blocks a draft rating that names an old system id", () => {
    const { proposal } = withRatings([rating(901, "ShopName|Yes", "FirstPremium", true)]);
    const issue = proposal.action.issues.find((item) => item.id === "scheme-edit:system-id-outside:ratings-limits");
    expect(issue?.blocking).toBe(true);
    expect(issue?.reason).toContain(`Draft rating 901: ${RATING_LIMIT_TEXT.draft}`);
  });
});
