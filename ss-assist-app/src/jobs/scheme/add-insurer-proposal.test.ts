import { describe, expect, it, vi } from "vitest";
import { validSet } from "../../../test/question-set-builder";
import { curatedContext } from "../../domain/change/context";
import type { OneChange } from "../../domain/change/one-change";
import type { Proposal } from "../../domain/proposal";
import { validateProposal } from "../../domain/validate-proposal";
import {
  ADD_INSURER_NOT_AVAILABLE,
  buildSchemeEditProposal,
  withLookups,
  type EditBase,
  type InsurersRead,
  type OpenBase,
} from "./scheme-edit-proposal";

// The add of an account insurer to the scheme in the browser: the proposal and its plain words. Plan:
// docs/specs/done/slice-2-scheme-edit-plan.md, Task 25, part A. Part A has no write: Confirm stays blocked with a plain
// reason until Nic checks the PATCH on labs (plan open question 1). All names and ids are synthetic.

const SCHEME_ID = 55;
const READ_AT = "2026-11-26T10:00:00.000Z";
const SCHEME: InsurersRead = {
  status: "loaded",
  readAt: READ_AT,
  list: [
    { insurerId: 5, name: "Harbour Mutual" },
    { insurerId: 7, name: "Northgate Insurance" },
  ],
};
const ACCOUNT: InsurersRead = {
  status: "loaded",
  readAt: READ_AT,
  list: [...SCHEME.list, { insurerId: 12, name: "Fernhill Casualty" }],
};
const ADD: OneChange = { op: "scheme.add-insurer", insurerName: "fernhill casualty" };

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
    insurers: SCHEME,
    accountInsurers: ACCOUNT,
    ...overrides,
  };
}

function build(change: OneChange, editBase: EditBase = base(), environment: "dev" | "live" = "dev", readOnly = false, make = buildSchemeEditProposal) {
  return make({
    id: "scheme-edit-1",
    identity: { environment, accountId: 7, readOnly },
    request: "Add Fernhill Casualty to this scheme.",
    base: editBase,
    context: curatedContext(editBase.set, [], "Add Fernhill Casualty to this scheme.", editBase.insurers, editBase.accountInsurers),
    reply: { change, model: "@cf/zai-org/glm-5.3", durationMs: 1000, issues: [] },
  });
}

function blockingReasons(proposal: Proposal): string[] {
  return proposal.action.issues.filter((issue) => issue.blocking).map((issue) => issue.reason);
}

describe("the proposal of an add of an insurer to the scheme", () => {
  it("has one step on the scheme insurers, with the names before and after from the Core lists, never from the model", () => {
    const { proposal, newSet, insurerCheck } = build(ADD);
    expect(proposal.change.steps).toHaveLength(1);
    const [step] = proposal.change.steps;
    expect(step).toMatchObject({
      n: 1,
      operation: "scheme.add-insurer",
      target: `scheme ${SCHEME_ID}, insurers`,
      destination: { environment: "dev", accountId: "7" },
      before: { insurers: ["Harbour Mutual", "Northgate Insurance"] },
      after: { insurers: ["Harbour Mutual", "Northgate Insurance", "Fernhill Casualty"] },
      included: true,
    });
    expect(step?.dependsOn).toBeUndefined();
    // The add writes the scheme, so no question set is saved and Publish is not a step.
    expect(newSet).toBeUndefined();
    expect(insurerCheck).toBeUndefined();
  });

  it("shows the change in plain words, with the account insurer's own name", () => {
    const { plain } = build(ADD);
    expect(plain?.change).toEqual({
      groups: [
        {
          page: "The scheme",
          items: [
            {
              kind: "add",
              action: "Add insurer",
              subject: "Fernhill Casualty",
              text: "Add the insurer Fernhill Casualty to the scheme.",
              rows: [{ label: "Insurers", before: "Harbour Mutual, Northgate Insurance", after: "Harbour Mutual, Northgate Insurance, Fernhill Casualty" }],
              details: [],
            },
          ],
        },
      ],
      pages: 0,
      questions: 0,
    });
    expect(plain?.publishRequired).toBeUndefined();
  });

  it("shows No insurer before when the scheme has no insurer", () => {
    const empty: InsurersRead = { status: "loaded", readAt: READ_AT, list: [] };
    const { plain, proposal } = build(ADD, base({ insurers: empty }));
    expect(plain?.change.groups[0]?.items[0]?.rows).toEqual([{ label: "Insurers", before: "No insurer", after: "Fernhill Casualty" }]);
    expect(proposal.change.steps[0]?.before).toEqual({ insurers: [] });
  });

  it("blocks Confirm in part A with one plain reason that the add is not available yet, and no other issue", () => {
    const { proposal } = build(ADD);
    const issues = validateProposal(proposal, { readOnly: false });
    expect(issues).toEqual([ADD_INSURER_NOT_AVAILABLE]);
    expect(ADD_INSURER_NOT_AVAILABLE).toMatchObject({ id: "scheme-edit:add-insurer-not-available", blocking: true });
    expect(ADD_INSURER_NOT_AVAILABLE.title).toBe("Assist cannot add an insurer yet");
    expect(ADD_INSURER_NOT_AVAILABLE.reason).toBe(
      "SchemeServe's API cannot add an insurer to a scheme yet. Add the insurer in SchemeServe, then ask again.",
    );
  });

  // The texts of the chat use the same switch (domain/change/can-build.test.ts).
  it("has no block when the switch of the domain is on", async () => {
    vi.resetModules();
    vi.doMock("../../domain/change/add-insurer-available", () => ({ ADD_INSURER_AVAILABLE: true }));
    try {
      const fresh = await import("./scheme-edit-proposal");
      expect(blockingReasons(build(ADD, base(), "dev", false, fresh.buildSchemeEditProposal).proposal)).toEqual([]);
    } finally {
      vi.doUnmock("../../domain/change/add-insurer-available");
      vi.resetModules();
    }
  });

  it("has its step on live when the session can write", () => {
    const { proposal } = build(ADD, base(), "live");
    expect(proposal.change.steps.map((item) => item.destination.environment)).toEqual(["live"]);
  });

  it("has no steps in a read-only session on live, as for every slice 2 change", () => {
    const { proposal } = build(ADD, base(), "live", true);
    expect(proposal.change.steps).toEqual([]);
    expect(blockingReasons(proposal)).toEqual([]);
  });

  it.each<[string, OneChange, Partial<EditBase>, string]>([
    ["an empty name", { op: "scheme.add-insurer", insurerName: "" }, {}, "The request names no insurer. Name one insurer."],
    [
      "a name that is not in the account",
      { op: "scheme.add-insurer", insurerName: "Alder Mutual" },
      {},
      "This account has no insurer with the name Alder Mutual. Assist cannot create an insurer. Name an insurer of the account.",
    ],
    [
      "an insurer that is on the scheme",
      { op: "scheme.add-insurer", insurerName: "Northgate Insurance" },
      {},
      "The insurer Northgate Insurance is already on this scheme. Assist has nothing to add.",
    ],
    [
      "an account list that is not complete",
      ADD,
      { accountInsurers: { status: "incomplete" } },
      "Assist could not read all the insurers of this account, so it cannot add an insurer to the scheme.",
    ],
    [
      "an account insurer whose name a scheme insurer with another id has",
      { op: "scheme.add-insurer", insurerName: "Harbour Mutual" },
      { accountInsurers: { status: "loaded", readAt: READ_AT, list: [{ insurerId: 40, name: "Harbour Mutual" }] } },
      "This scheme has another insurer with the name Harbour Mutual. After the add, Assist could not tell the two apart.",
    ],
    ["a scheme list that failed", ADD, { insurers: { status: "failed" } }, "Assist could not read all the insurers of this scheme, so it cannot add an insurer to it."],
  ])("blocks %s with a plain reason and no steps", (_name, change, overrides, reason) => {
    const { proposal } = build(change, base(overrides));
    expect(proposal.change.steps).toEqual([]);
    expect(blockingReasons(proposal)).toEqual([reason]);
  });

  it("blocks a set with an empty insurer name with the same reason as the add", () => {
    const { proposal } = build({ op: "risk-group.set-insurer", riskGroup: "Main", insurerName: "" });
    expect(blockingReasons(proposal)).toEqual(["The request names no insurer. Name one insurer."]);
  });

  it("blocks a request to clear an insurer with its own reason", () => {
    const { proposal } = build({ op: "risk-group.clear-insurer", riskGroup: "Main" });
    expect(blockingReasons(proposal)).toEqual(["Assist cannot clear the insurer of the risk group Main. Name the insurer to set."]);
  });
});

describe("withLookups and the account insurers", () => {
  function open(): OpenBase {
    const { insurers: _insurers, accountInsurers: _account, lookups: _lookups, ...rest } = base();
    return {
      ...rest,
      lookups: Promise.resolve({ ok: true, list: [], readAt: READ_AT }),
      insurers: Promise.resolve(SCHEME),
      accountInsurers: Promise.resolve(ACCOUNT),
      scheme: { schemeId: SCHEME_ID, name: "Synthetic cargo", insurerIds: [5, 7], openId: "open-1" },
    };
  }

  it("gives the scheme insurers the path of the scheme filter, so that the card can show them (slice 7 Task 19)", () => {
    const edit = withLookups(open(), { ok: true, list: [], readAt: READ_AT }, "dev", SCHEME, ACCOUNT);
    expect(edit.sources.find((source) => source.name === "Scheme insurers")?.path).toBe(`/insurers?schemes=${SCHEME_ID}`);
  });

  it("adds the account insurers as a source with the count, and no list values", () => {
    const edit = withLookups(open(), { ok: true, list: [], readAt: READ_AT }, "dev", SCHEME, ACCOUNT);
    expect(edit.accountInsurers).toEqual(ACCOUNT);
    expect(edit.sources).toContainEqual({
      id: "account-insurers",
      name: "Account insurers",
      environment: "dev",
      path: "/insurers",
      readAt: READ_AT,
      size: { insurers: 3 },
      fields: ["insurerId", "name"],
    });
  });

  it("adds a not read line when the account list is not complete, and nothing while the read goes on", () => {
    const failed = withLookups(open(), { ok: true, list: [], readAt: READ_AT }, "dev", SCHEME, { status: "incomplete" });
    expect(failed.notRead).toContain("Account insurers: Assist could not read all the insurers of this account, so no change can add an insurer");
    const waiting = withLookups(open(), { ok: true, list: [], readAt: READ_AT }, "dev", SCHEME, undefined);
    expect(waiting.accountInsurers).toBeUndefined();
    expect(waiting.notRead.some((line) => line.startsWith("Account insurers"))).toBe(false);
  });
});
