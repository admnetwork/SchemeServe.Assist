// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import validRaw from "../../test/fixtures/question-sets/valid.json?raw";
import { fakeAccessToken, fakeFetch, json, type FetchHandler } from "../../test/fake-fetch";
import { lockRoutes } from "../../test/edit-lock-double";
import { SEARCH_SIZE } from "../client/schemes";
import { App } from "./App";
import { WRITE_RESUME_TEXT } from "./write-resume";

// The stored write plan and the continue in the workspace, slice 15 Task 12. Plan:
// docs/specs/doing/slice-15-system-id-change-plan.md, Task 12. The person confirms a system id change with a rule test
// value. Assist keeps the steps of the write in browser storage. After a stop and a reload, the workspace shows what
// Assist wrote and what it did not write, and the person can continue the write. All names and ids are synthetic.

const SESSION_URL = "/apps/assist/api/session";
const DEV = "https://api.dev.schemeserve.com";
const SCHEME_ID = 55;
const SCHEME_NAME = "Synthetic cargo";
const RULE_ID = 9002;
const SAVED_URL = `${DEV}/questionsets/scheme/${SCHEME_ID}/saved`;
const SAVE_URL = `${DEV}/questionsets/scheme/${SCHEME_ID}/`;
const PUBLISH_URL = `${DEV}/questionsets/scheme/${SCHEME_ID}:publish`;
const PUBLISHED_URL = `${DEV}/questionsets/scheme/${SCHEME_ID}/published`;
const RULE_URL = `${DEV}/rules/${RULE_ID}`;

type QuestionSetJson = { riskGroups: { name: string; defaultInsurer: number }[] } & Record<string, unknown>;

function savedSet(): QuestionSetJson {
  const set = JSON.parse(validRaw) as QuestionSetJson;
  delete set.questionSetId;
  return set;
}

// A hidden scheme has Disabled true. Core leaves out a false value, so a visible scheme has no field.
function scheme(hidden = false) {
  return { schemeId: SCHEME_ID, name: SCHEME_NAME, description: "Test only", lcid: 2057, currencyCode: "GBP", masterAccountId: 7, ...(hidden ? { disabled: true } : {}) };
}

function page(items: unknown[], size = SEARCH_SIZE) {
  return { skip: 0, size, sortBy: null, sortDirection: 0, totalItemCount: items.length, items };
}

// A SchemeServe double. The rule tests the question ShopType, and its test value names ShopName. saveStatus gives the
// save that status, with no write. ruleFailsOnce makes the first rule PATCH land, and then answer 500. hidden gives a
// hidden scheme.
function server(options: { saveStatus?: number; publishStatus?: number; ruleFailsOnce?: boolean; hidden?: boolean } = {}) {
  let ruleFailed = false;
  let saved: QuestionSetJson = savedSet();
  let published: QuestionSetJson = { ...savedSet(), questionSetId: 2001 };
  let nextId = 3002;
  const records = published.riskGroups.map((group, index) => ({ riskGroupId: 11 + index, schemeId: SCHEME_ID, name: group.name, defaultInsurer: group.defaultInsurer }));
  const rule = {
    ruleId: RULE_ID,
    schemeId: SCHEME_ID,
    insurerId: 0,
    enabled: true,
    priority: 1,
    caseRecordType: null,
    caseRecordStatus: null,
    masterAccountId: 7,
    conditions: [
      { conditionId: 71, conditionTypeId: 1, conditionTypeName: "Get Answer", operator: "Equal_To", testValue: "ShopName", parameters: [{ parameterValueId: 1, name: "QuestionName", value: "ShopType" }] },
    ],
    actions: [],
  };
  const table: Record<string, FetchHandler> = {
    [SESSION_URL]: () => json(200, { environment: "dev", accessGroup: "Administrators", userId: 42 }),
    [`${DEV}/users/self`]: () => json(200, { firstname: "Test", surname: "Person" }),
    [`${DEV}/schemes/`]: () => json(200, page([scheme(options.hidden)])),
    [`${DEV}/schemes/${SCHEME_ID}`]: () => json(200, scheme(options.hidden)),
    [SAVED_URL]: (_url, init) => (init.method === "GET" ? json(200, saved) : json(405, {})),
    [PUBLISHED_URL]: (_url, init) => (init.method === "GET" ? json(200, published) : json(405, {})),
    [SAVE_URL]: (_url, init) => {
      if (options.saveStatus !== undefined) return json(options.saveStatus, { errors: { Questions: ["Synthetic refusal"] } });
      saved = JSON.parse(String(init.body)) as QuestionSetJson;
      delete saved.questionSetId;
      return json(200, saved);
    },
    [PUBLISH_URL]: (_url, init) => {
      if (init.method !== "POST") return json(405, {});
      if (options.publishStatus !== undefined) return json(options.publishStatus, {});
      published = { ...saved, questionSetId: nextId++ };
      saved = published;
      return json(200, published);
    },
    [`${DEV}/datalookups/`]: () => json(200, page([], 100)),
    ...lockRoutes(DEV),
    [`${DEV}/insurers/`]: () => json(200, page([], 100)),
    [`${DEV}/riskgroups/scheme/${SCHEME_ID}`]: () => json(200, records),
    [`${DEV}/rules/`]: () => json(200, [structuredClone(rule)]),
    [RULE_URL]: (_url, init) => {
      if ((init.method ?? "GET") === "GET") return json(200, structuredClone(rule));
      if (init.method !== "PATCH") return json(405, {});
      for (const op of JSON.parse(String(init.body)) as { op: string; path: string; value: string }[]) {
        const index = Number(/^\/conditions\/(\d+)\/testValue$/.exec(op.path)?.[1]);
        if (op.op === "test" && rule.conditions[index].testValue !== op.value) return json(400, {});
        if (op.op === "replace") rule.conditions[index].testValue = op.value;
      }
      if (options.ruleFailsOnce && !ruleFailed) {
        ruleFailed = true;
        return json(500, {});
      }
      return json(200, structuredClone(rule));
    },
    [`${DEV}/ratings/`]: () => json(200, page([])),
    [`${DEV}/ratings/drafts`]: () => json(200, page([])),
    [`${DEV}/endorsements/`]: () => json(200, page([])),
    [`${DEV}/emails/templates`]: () => json(200, page([])),
    [`${DEV}/documenttemplates/`]: () => json(200, page([])),
  };
  const fake = fakeFetch((url, init) => {
    const parsed = new URL(url, "https://assist.invalid");
    const key = url.startsWith("/") ? parsed.pathname : parsed.origin + parsed.pathname;
    const handler = table[key];
    return handler ? handler(url, init) : json(404, { error: "not_found" });
  });
  return { ...fake, rule };
}

function proposalPanel() {
  return within(screen.getByRole("region", { name: "Proposal" }));
}

function part(name: "Action" | "Change" | "Result") {
  return within(proposalPanel().getByRole("region", { name }));
}

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  localStorage.clear();
  sessionStorage.clear();
});

// Open the scheme, as after a reload of the page. userId gives the session of another user.
async function openScheme(api: ReturnType<typeof server>, userId = "42") {
  render(<App fetch={api.fetch} page={{ cookie: `ss_access=${fakeAccessToken({ UserId: userId })}`, hostname: "acme.dev.schemeserve.com" }} />);
  await screen.findByText("Test Person");
  fireEvent.click(screen.getByRole("button", { name: "Open or find" }));
  fireEvent.change(screen.getByLabelText("Scheme name or id"), { target: { value: "Synthetic" } });
  fireEvent.click(screen.getByRole("button", { name: "Find" }));
  fireEvent.click(await screen.findByRole("button", { name: `Open ${SCHEME_NAME}, id ${SCHEME_ID}` }));
  await proposalPanel().findByRole("heading", { name: `Proposal 1: Open ${SCHEME_NAME}` });
}

// Open the scheme, send the list item, and wait for the proposal.
async function propose(api: ReturnType<typeof server>) {
  await openScheme(api);
  fireEvent.change(screen.getByLabelText("Message to Assist"), { target: { value: "ShopName - Shop => Store" } });
  fireEvent.click(screen.getByRole("button", { name: "Send" }));
  await proposalPanel().findByRole("heading", { name: /^Proposal 2: / });
}

function confirmButton() {
  return part("Change").getByRole("button", { name: /^Confirm/ }) as HTMLButtonElement;
}

// The result line of a step in part 4, once the run shows it.
async function stepResult(n: number) {
  return within(await part("Result").findByRole("listitem", { name: new RegExp(`^Step ${n}: `) }));
}

function ruleCalls(api: ReturnType<typeof server>) {
  return api.calls.filter((call) => call.url === RULE_URL);
}

const KEY = `assist.write-plan.dev.42.${SCHEME_ID}`;

function earlierWrite() {
  return within(screen.getByRole("region", { name: WRITE_RESUME_TEXT.heading }));
}

function storedPlan(): { steps: { n: number; state: string }[] } | null {
  const text = localStorage.getItem(KEY);
  return text === null ? null : (JSON.parse(text) as { steps: { n: number; state: string }[] });
}

describe("the stored write plan in the workspace", () => {
  it("keeps the steps in browser storage, and after a reload continues from the step that stopped", async () => {
    const api = server({ ruleFailsOnce: true });
    await propose(api);
    fireEvent.click(confirmButton());
    await stepResult(3);
    expect(api.rule.conditions[0].testValue).toBe("StoreName");
    await waitFor(() => expect(storedPlan()?.steps.map((step) => step.state)).toEqual(["done", "done", "outcome unknown"]));
    const text = localStorage.getItem(KEY) ?? "";
    expect(text).not.toContain("questionPages");

    // The reload.
    cleanup();
    await openScheme(api);
    const panel = earlierWrite();
    expect(panel.getByText(`Step 3, ${WRITE_RESUME_TEXT.operation["rules.update"]}: ${WRITE_RESUME_TEXT.state["outcome unknown"]}`)).toBeTruthy();
    expect(panel.getByText(`Rule ${RULE_ID}: ${WRITE_RESUME_TEXT.write.unknown}`)).toBeTruthy();
    // Review R1: the panel shows the exact change that Continue writes.
    const changes = within(panel.getByRole("region", { name: WRITE_RESUME_TEXT.changesHeading }));
    expect(changes.getByText(WRITE_RESUME_TEXT.rename("ShopName", "StoreName"))).toBeTruthy();
    expect(changes.getByText(`Rule ${RULE_ID} / condition 71 / test value: ShopName to StoreName`)).toBeTruthy();
    const before = ruleCalls(api).length;
    fireEvent.click(panel.getByRole("button", { name: WRITE_RESUME_TEXT.continue }));
    await waitFor(() => expect(storedPlan()).toBeNull());
    await waitFor(() => expect(screen.queryByRole("region", { name: WRITE_RESUME_TEXT.heading })).toBeNull());
    // The continue reads the rule, finds the new system ids, and writes nothing.
    expect(ruleCalls(api).slice(before).map((call) => call.init.method ?? "GET")).toEqual(["GET"]);
    expect(await screen.findByText(WRITE_RESUME_TEXT.finished)).toBeTruthy();
  });

  // Slice 15 Task 13: on a hidden scheme, Publish is the last step. A stop at the rules step leaves Publish not run, and
  // the continue runs the rules step and then Publish.
  it("on a hidden scheme, continues from the rules step and then publishes", async () => {
    const api = server({ ruleFailsOnce: true, hidden: true });
    await propose(api);
    fireEvent.click(confirmButton());
    await stepResult(3);
    await waitFor(() => expect(storedPlan()?.steps.map((step) => step.state)).toEqual(["done", "outcome unknown", "pending"]));
    expect(api.calls.some((call) => call.url === PUBLISH_URL)).toBe(false);

    // The reload.
    cleanup();
    await openScheme(api);
    const panel = earlierWrite();
    const changes = within(panel.getByRole("region", { name: WRITE_RESUME_TEXT.changesHeading }));
    expect(changes.getByText(WRITE_RESUME_TEXT.publishLine)).toBeTruthy();
    fireEvent.click(panel.getByRole("button", { name: WRITE_RESUME_TEXT.continue }));
    await waitFor(() => expect(storedPlan()).toBeNull());
    expect(api.calls.filter((call) => call.url === PUBLISH_URL && call.init.method === "POST")).toHaveLength(1);
    expect(await screen.findByText(WRITE_RESUME_TEXT.finished)).toBeTruthy();
  });

  it("clears the stored plan when each step is done", async () => {
    const api = server();
    await propose(api);
    fireEvent.click(confirmButton());
    await waitFor(() => expect(api.rule.conditions[0].testValue).toBe("StoreName"));
    await stepResult(3);
    await waitFor(() => expect(storedPlan()).toBeNull());
    expect(screen.queryByRole("region", { name: WRITE_RESUME_TEXT.heading })).toBeNull();
  });

  it("forgets the plan when SchemeServe refuses the set save, because Assist wrote nothing", async () => {
    const api = server({ saveStatus: 400 });
    await propose(api);
    fireEvent.click(confirmButton());
    await stepResult(3);
    expect(storedPlan()).toBeNull();
    expect(screen.queryByRole("region", { name: WRITE_RESUME_TEXT.heading })).toBeNull();
  });

  it("forgets the plan only when the person dismisses it", async () => {
    const api = server({ ruleFailsOnce: true });
    await propose(api);
    fireEvent.click(confirmButton());
    await stepResult(3);
    await waitFor(() => expect(storedPlan()).not.toBeNull());
    fireEvent.click(earlierWrite().getByRole("button", { name: WRITE_RESUME_TEXT.dismiss }));
    expect(storedPlan()).toBeNull();
    expect(screen.queryByRole("region", { name: WRITE_RESUME_TEXT.heading })).toBeNull();
  });

  it("makes a new Confirm on the scheme wait while a write that can continue is stored", async () => {
    const api = server({ ruleFailsOnce: true });
    await propose(api);
    fireEvent.click(confirmButton());
    await stepResult(3);
    await waitFor(() => expect(storedPlan()).not.toBeNull());
    fireEvent.change(screen.getByLabelText("Message to Assist"), { target: { value: "StoreName - Store => Shop" } });
    fireEvent.click(screen.getByRole("button", { name: "Send" }));
    await proposalPanel().findByRole("heading", { name: /^Proposal 3: / });
    expect(await proposalPanel().findByText(WRITE_RESUME_TEXT.blocked)).toBeTruthy();
    expect(confirmButton().disabled).toBe(true);
  });

  // Review R2: a plan belongs to the user who confirmed it.
  it("does not show, continue, or block with the plan of another user", async () => {
    const api = server({ ruleFailsOnce: true });
    await propose(api);
    fireEvent.click(confirmButton());
    await stepResult(3);
    await waitFor(() => expect(storedPlan()).not.toBeNull());

    cleanup();
    await openScheme(api, "43");
    expect(screen.queryByRole("region", { name: WRITE_RESUME_TEXT.heading })).toBeNull();
    fireEvent.change(screen.getByLabelText("Message to Assist"), { target: { value: "StoreName - Store => Shop" } });
    fireEvent.click(screen.getByRole("button", { name: "Send" }));
    await proposalPanel().findByRole("heading", { name: /^Proposal 2: / });
    expect(proposalPanel().queryByText(WRITE_RESUME_TEXT.blocked)).toBeNull();
    expect(confirmButton().disabled).toBe(false);
    // The plan of user 42 stays.
    expect(storedPlan()).not.toBeNull();
  });

  it("finishes the write when browser storage refuses the plan, and says that Assist cannot continue after a reload", async () => {
    const setItem = Storage.prototype.setItem;
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(function (this: Storage, key: string, value: string) {
      if (key.startsWith("assist.write-plan.")) throw new DOMException("Synthetic quota", "QuotaExceededError");
      setItem.call(this, key, value);
    });
    const api = server({ ruleFailsOnce: true });
    await propose(api);
    fireEvent.click(confirmButton());
    await stepResult(3);
    expect(api.rule.conditions[0].testValue).toBe("StoreName");
    expect(earlierWrite().getByText(WRITE_RESUME_TEXT.notStored)).toBeTruthy();
    expect(storedPlan()).toBeNull();
  });
});
