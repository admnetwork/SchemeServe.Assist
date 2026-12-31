import { describe, expect, it, vi } from "vitest";
import { fakeFetch, json, tokenResponse, type FetchHandler } from "../../../test/fake-fetch";
import { validSet } from "../../../test/question-set-builder";
import { createApiClient } from "../../client/api";
import { signIn } from "../../client/auth";
import { curatedContext } from "../../domain/change/context";
import { diffSets } from "../../domain/change/diff";
import type { InsurerList } from "../../domain/change/insurers";
import type { OneChange } from "../../domain/change/one-change";
import type { Proposal, Step } from "../../domain/proposal";
import type { QuestionSet } from "../../domain/question-set/types";
import { validateProposal } from "../../domain/validate-proposal";
import { problemText } from "./change-problems";
import { describeChange } from "./plain-change";
import { readBackFieldLabel } from "./plain-read-back";
import { insurerLabel } from "./plain-values";
import { PUBLISH_TEXT, publishStep } from "./save-step";
import { buildSchemeEditProposal, isStepIncluded, PUBLISH_REQUIRED, type EditBase, type InsurersRead } from "./scheme-edit-proposal";

// The risk group insurer change in the browser: the proposal, the plain words, and the read-back after Publish.
// Plan: docs/specs/done/slice-2-scheme-edit-plan.md, Task 15. The valid fixture has the risk groups Main
// (defaultInsurer 0) and Contents (defaultInsurer 5). All names and ids are synthetic.

const SCHEME_ID = 55;
const DEV = "https://api.dev.schemeserve.com";
const INSURERS: InsurersRead = {
  status: "loaded",
  readAt: "2026-11-26T10:00:00.000Z",
  list: [
    { insurerId: 5, name: "Harbour Mutual" },
    { insurerId: 7, name: "Northgate Insurance" },
  ],
};
const SET_MAIN: OneChange = { op: "risk-group.set-insurer", riskGroup: "Main", insurerName: "northgate insurance" };

function base(overrides: Partial<EditBase> = {}): EditBase {
  return {
    schemeId: SCHEME_ID,
    name: "Synthetic cargo",
    set: validSet(),
    sources: [],
    notRead: [],
    riskGroupsRead: true,
    raw: undefined,
    unknownFields: [],
    lookups: [],
    insurers: INSURERS,
    ...overrides,
  };
}

function build(change: OneChange, editBase: EditBase = base()) {
  return buildSchemeEditProposal({
    id: "scheme-edit-1",
    identity: { environment: "dev", accountId: 7, readOnly: false },
    request: "Set the insurer of Main.",
    base: editBase,
    context: curatedContext(editBase.set, [], "Set the insurer of Main.", editBase.insurers),
    reply: { change, model: "@cf/zai-org/glm-5.3", durationMs: 1000, issues: [] },
  });
}

function step(proposal: Proposal, n: number): Step {
  const found = proposal.change.steps.find((item) => item.n === n);
  if (!found) throw new Error(`No step ${n}.`);
  return found;
}

describe("the proposal of a risk group insurer change", () => {
  it("saves the new insurer id on the risk group, from the loaded list, and has two steps", () => {
    const { proposal, newSet } = build(SET_MAIN);
    expect(validateProposal(proposal, { readOnly: false })).toEqual([]);
    expect(newSet?.riskGroups[0]?.defaultInsurer).toBe(7);
    expect(step(proposal, 1).before).toEqual({ "riskGroups[Main] / defaultInsurer": 0 });
    expect(step(proposal, 1).after).toEqual({ "riskGroups[Main] / defaultInsurer": 7 });
    expect(step(proposal, 2).operation).toBe("question-set.publish");
  });

  it("shows the insurer names before and after in plain words, from the set and the list, never from the model", () => {
    const { plain } = build(SET_MAIN);
    expect(plain?.change.groups).toEqual([
      {
        page: "Risk groups",
        items: [
          {
            kind: "change",
            action: "Change risk group",
            subject: "Main",
            text: "Change the risk group Main.",
            rows: [{ label: "Insurer", before: "No insurer", after: "Northgate Insurance" }],
            details: [],
          },
        ],
      },
    ]);
  });

  it("makes Publish required, with the reason, and keeps it included when the person leaves it out", () => {
    const { proposal, plain } = build(SET_MAIN);
    expect(plain?.publishRequired).toBe(PUBLISH_REQUIRED);
    expect(PUBLISH_REQUIRED).toBe(
      "This change needs Publish. SchemeServe changes the risk group record, and so the quote, only when it publishes the set. Publish publishes the whole saved set, with each earlier change that was saved and not published. You cannot leave out this step.",
    );
    const publish = step(proposal, 2);
    expect(isStepIncluded(publish, new Set([2]), plain)).toBe(true);
    expect(isStepIncluded(publish, new Set([2]), { change: plain?.change ?? { groups: [], pages: 0, questions: 0 } })).toBe(false);
  });

  it("gives the step runner the risk group and the new insurer id for the read-back after Publish", () => {
    expect(build(SET_MAIN).insurerCheck).toEqual({ riskGroup: "Main", insurerId: 7 });
    expect(build({ op: "update-question", formName: "ShopName", field: "required", value: false }).insurerCheck).toBeUndefined();
  });

  it.each<[string, InsurersRead | undefined]>([
    ["incomplete", { status: "incomplete" }],
    ["failed", { status: "failed" }],
  ])("blocks the change with a plain reason when the insurer list is %s", (_name, insurers) => {
    const { proposal } = build(SET_MAIN, base({ insurers }));
    expect(proposal.change.steps).toEqual([]);
    const reasons = proposal.action.issues.filter((issue) => issue.blocking).map((issue) => issue.reason);
    expect(reasons).toEqual(["Assist could not read all the insurers of this scheme, so it cannot set the insurer of the risk group Main."]);
  });

  it("blocks a name that is not on the list, a name that two insurers have, and an empty name, with plain reasons", () => {
    const reasons = (change: OneChange, insurers: InsurersRead = INSURERS) =>
      build(change, base({ insurers })).proposal.action.issues.filter((issue) => issue.blocking).map((issue) => issue.reason);
    expect(reasons({ ...SET_MAIN, insurerName: "Alder Mutual" })).toEqual(["This scheme has no insurer with the name Alder Mutual. Name one of the scheme's insurers."]);
    const twice: InsurersRead = { ...INSURERS, list: [...INSURERS.list, { insurerId: 8, name: "Northgate Insurance" }] };
    expect(reasons(SET_MAIN, twice)).toEqual(["More than one insurer of this scheme has the name northgate insurance. Assist cannot tell which one to use."]);
    expect(reasons({ ...SET_MAIN, insurerName: "" })).toEqual(["The request names no insurer. Name one insurer."]);
  });

  it("blocks a risk group that the set does not hold", () => {
    const issues = build({ ...SET_MAIN, riskGroup: "Buildings" }).proposal.action.issues.filter((issue) => issue.blocking);
    expect(issues.map((issue) => issue.reason)).toEqual(["The question set has no risk group with the name Buildings."]);
  });

  it("gives no steps and the no-difference note when the risk group has that insurer already", () => {
    const { proposal } = build({ op: "risk-group.set-insurer", riskGroup: "Contents", insurerName: "Harbour Mutual" });
    expect(proposal.change.steps).toEqual([]);
    expect(proposal.action.issues.map((issue) => issue.id)).toContain("scheme-edit:no-difference");
  });

  it("runs the check modifier-insurer-values on the new set, and blocks Confirm when a modifier has insurer values", () => {
    const set = validSet();
    set.riskGroups[0]!.modifiers[0]!.insurerValues = [{ insurerId: 7, value: 1 }];
    const { proposal } = build(SET_MAIN, base({ set }));
    const check = proposal.action.checks?.find((item) => item.id === "modifier-insurer-values");
    expect(check?.state).toBe("failed");
    const issue = validateProposal(proposal, { readOnly: false }).find((item) => item.id === "check:modifier-insurer-values");
    expect(issue?.blocking).toBe(true);
    const findings = check?.state === "failed" ? check.findings : [];
    expect(findings.map((finding) => finding.message)[0]).toMatch(/^Modifier 1 of the risk group "Main" has insurer values\./);
  });
});

describe("insurerLabel", () => {
  const list: InsurerList = INSURERS;

  it("gives the name of an insurer on the list, No insurer for 0, and the id with a note for an id that is not on the list", () => {
    expect(insurerLabel(7, list)).toBe("Northgate Insurance");
    expect(insurerLabel(0, list)).toBe("No insurer");
    expect(insurerLabel(77, list)).toBe("77, not in this scheme's insurer list");
  });

  it("gives the id with another note when the list is not loaded", () => {
    expect(insurerLabel(7, { status: "failed" })).toBe("7, insurer list not read");
    expect(insurerLabel(7, undefined)).toBe("7, insurer list not read");
    expect(insurerLabel(0, undefined)).toBe("No insurer");
  });
});

describe("describeChange for a risk group insurer that is not on the list", () => {
  it("shows the current id with a note and does not fail", () => {
    const before = validSet();
    before.riskGroups[0]!.defaultInsurer = 77;
    const after = structuredClone(before);
    after.riskGroups[0]!.defaultInsurer = 7;
    const change = describeChange({ entries: diffSets(before, after), before, after, insurers: INSURERS });
    expect(change.groups[0]?.items[0]?.rows).toEqual([{ label: "Insurer", before: "77, not in this scheme's insurer list", after: "Northgate Insurance" }]);
  });
});

describe("problemText for a risk group insurer change", () => {
  it("names the risk group and the insurer name of the change only", () => {
    expect(problemText({ kind: "risk-group-repeated", riskGroup: "Main" })).toBe("Two risk groups of the question set have the name Main. Assist cannot tell which one to change.");
    expect(problemText({ kind: "insurer-not-on-scheme", riskGroup: "Main" })).toBe("The new insurer of the risk group Main is not one of this scheme's insurers.");
    expect(problemText({ kind: "risk-group-other-change", riskGroup: "Main" })).toBe("The change of the risk group Main changes more than its insurer. Assist does not save it.");
    expect(problemText({ kind: "insurer-not-found", insurerName: "x".repeat(100) })).toContain(`${"x".repeat(80)}…`);
  });
});

describe("readBackFieldLabel for a risk group", () => {
  it("names the risk group and the field in plain words", () => {
    const set: QuestionSet = validSet();
    expect(readBackFieldLabel("riskGroups[Main] / defaultInsurer", set)).toBe("Risk group Main / Insurer");
    expect(readBackFieldLabel("riskGroups[Contents] / position", set)).toBe("Risk group Contents / Another setting");
    expect(readBackFieldLabel("riskGroupOrder", set)).toBe("The order of the risk groups");
  });
});

describe("publishStep with the risk group check", () => {
  const PUBLISH_URL = `${DEV}/questionsets/scheme/${SCHEME_ID}:publish`;
  const PUBLISHED_URL = `${DEV}/questionsets/scheme/${SCHEME_ID}/published`;
  const RISK_GROUPS_URL = `${DEV}/riskgroups/scheme/${SCHEME_ID}`;
  const CHECK = { riskGroup: "Main", insurerId: 7 };

  function savedSet(): QuestionSet {
    const set = validSet();
    delete set.questionSetId;
    set.riskGroups[0]!.defaultInsurer = 7;
    return set;
  }

  function publishedOf(set: QuestionSet): unknown {
    return { ...(JSON.parse(JSON.stringify(set)) as Record<string, unknown>), questionSetId: 3002 };
  }

  function record(name: string, defaultInsurer: number, riskGroupId = 11) {
    return { riskGroupId, schemeId: SCHEME_ID, name, defaultInsurer, reportName: null, colour: null };
  }

  async function api(records: FetchHandler) {
    const saved = savedSet();
    const fake = fakeFetch((url, init) => {
      if (url.endsWith("/auth/token") || url.endsWith("/auth/refresh")) return tokenResponse();
      if (url === PUBLISH_URL || url === PUBLISHED_URL) return json(200, publishedOf(saved));
      if (url === RISK_GROUPS_URL) return records(url, init);
      return json(404, {});
    });
    const result = await signIn({ environment: "dev", username: "nic", password: "pw", accountId: 7 }, { fetch: fake.fetch });
    if (!result.ok) throw new Error("sign-in failed");
    return { fake, saved, client: createApiClient(result.session, { fetch: fake.fetch }) };
  }

  function calls(fake: { calls: { url: string; init: RequestInit }[] }): string[] {
    return fake.calls.filter((call) => !call.url.includes("/auth/")).map((call) => `${call.init.method ?? "GET"} ${call.url}`);
  }

  it("reads the risk group records after the published read, and gives done when the record has the new insurer", async () => {
    const { fake, saved, client } = await api(() => json(200, [record("Main", 7), record("Contents", 5, 12)]));
    const onPublished = vi.fn();
    const outcome = await publishStep({ api: client, schemeId: SCHEME_ID, saved, onPublished, insurerCheck: CHECK });
    expect(calls(fake)).toEqual([`POST ${PUBLISH_URL}`, `GET ${PUBLISHED_URL}`, `GET ${RISK_GROUPS_URL}`]);
    expect(outcome).toEqual({ state: "done", message: `${PUBLISH_TEXT.matchesKnown(1)} ${PUBLISH_TEXT.recordMatches}`, check: "matches" });
    expect(PUBLISH_TEXT.recordMatches).toBe("The risk group record has the new insurer.");
    expect(onPublished).toHaveBeenCalledTimes(1);
  });

  it("gives failed with the difference when the record has another insurer", async () => {
    const { saved, client } = await api(() => json(200, [record("Main", 0)]));
    const outcome = await publishStep({ api: client, schemeId: SCHEME_ID, saved, onPublished: vi.fn(), insurerCheck: CHECK });
    expect(outcome).toEqual({
      state: "failed",
      message: PUBLISH_TEXT.recordDiffers,
      check: "differs",
      readBack: [{ field: "riskGroups[Main] / defaultInsurer", intended: 7, readBack: 0, matches: false }],
    });
    expect(PUBLISH_TEXT.recordDiffers).toBe(
      "SchemeServe published the set, but the risk group record does not have the new insurer. The difference is in the table below. " +
        "To set the insurer, publish the set in SchemeServe, or make another change with Publish included. A request for the same insurer gives no change, because the saved set has it already.",
    );
  });

  it("gives failed when no record has the name of the risk group, with a match that keeps the case, as Publish does", async () => {
    const { saved, client } = await api(() => json(200, [record("main", 7)]));
    const outcome = await publishStep({ api: client, schemeId: SCHEME_ID, saved, onPublished: vi.fn(), insurerCheck: CHECK });
    expect(outcome).toEqual({
      state: "failed",
      message: PUBLISH_TEXT.noRecord,
      check: "differs",
      readBack: [{ field: "riskGroups[Main] / defaultInsurer", intended: 7, readBack: undefined, matches: false }],
    });
    expect(PUBLISH_TEXT.noRecord).toBe("SchemeServe published the set, but Assist found no risk group record with the name of the changed risk group.");
  });

  it.each<[string, FetchHandler]>([
    ["a 500", () => json(500, {})],
    ["a body that is not a list", () => json(200, { items: [] })],
  ])("gives a could-not-check result, never a pass, when the record read gives %s", async (_name, handler) => {
    const { saved, client } = await api(handler);
    const onPublished = vi.fn();
    const outcome = await publishStep({ api: client, schemeId: SCHEME_ID, saved, onPublished, insurerCheck: CHECK });
    expect(outcome).toEqual({ state: "outcome unknown", message: PUBLISH_TEXT.recordNotChecked });
    expect(PUBLISH_TEXT.recordNotChecked).toBe(
      "SchemeServe published the set, and the published set matches the saved set. Assist could not read the risk group records, so it could not check the insurer. Check the insurer of the risk group in SchemeServe.",
    );
    // The published set matched, so it still becomes the base.
    expect(onPublished).toHaveBeenCalledTimes(1);
  });

  it("does not read the risk group records without the check", async () => {
    const { fake, saved, client } = await api(() => json(200, []));
    await publishStep({ api: client, schemeId: SCHEME_ID, saved, onPublished: vi.fn() });
    expect(calls(fake)).toEqual([`POST ${PUBLISH_URL}`, `GET ${PUBLISHED_URL}`]);
  });
});

describe("describeChange for a risk group field other than the insurer", () => {
  it("shows the field by its name, and does not read it as an insurer", () => {
    const before = validSet();
    const after = structuredClone(before);
    after.riskGroups[0]!.colour = "#000000";
    const change = describeChange({ entries: diffSets(before, after), before, after, insurers: INSURERS });
    const row = change.groups[0]?.items[0]?.rows[0];
    expect(row?.label).toBe("colour");
    expect(row?.after).toBe("#000000");
  });
});
