// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import validRaw from "../../test/fixtures/question-sets/valid.json?raw";
import { fakeAccessToken, fakeFetch, json, type FetchHandler } from "../../test/fake-fetch";
import { lockRoutes } from "../../test/edit-lock-double";
import { SEARCH_SIZE } from "../client/schemes";
import { App } from "./App";
import { WRITE_RESUME_TEXT } from "../jobs/scheme/write-resume";

// The write of a system id change with a rule test value, slice 15 Task 6. The person sends a list item. The proposal
// shows the rules step. After Confirm, Assist saves the set, publishes it, and then changes the rule test value with
// PATCH /rules/{id} and reads the rule back. All names and ids are synthetic.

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

// A SchemeServe double. The rule tests the question ShopType, and its test value names ShopName. saveStatus and
// publishStatus give the save or the Publish that status, with no write. hidden gives a hidden scheme. setHidden changes
// the Disabled flag of the scheme record after the open. savedChangesAtRule changes the saved set when the rule PATCH
// lands, as another user can.
function server(options: { saveStatus?: number; publishStatus?: number; hidden?: boolean; savedChangesAtRule?: boolean } = {}) {
  let hidden = options.hidden ?? false;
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
    [`${DEV}/schemes/`]: () => json(200, page([scheme(hidden)])),
    [`${DEV}/schemes/${SCHEME_ID}`]: () => json(200, scheme(hidden)),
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
      if (options.savedChangesAtRule) {
        saved = structuredClone(saved);
        saved.riskGroups[0].defaultInsurer += 1000;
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
  const setHidden = (value: boolean) => {
    hidden = value;
  };
  return { ...fake, rule, setHidden };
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

// Open the scheme, send the list item, and wait for the proposal.
async function propose(api: ReturnType<typeof server>) {
  render(<App fetch={api.fetch} page={{ cookie: `ss_access=${fakeAccessToken()}`, hostname: "acme.dev.schemeserve.com" }} />);
  await screen.findByText("Test Person");
  fireEvent.click(screen.getByRole("button", { name: "Open or find" }));
  fireEvent.change(screen.getByLabelText("Scheme name or id"), { target: { value: "Synthetic" } });
  fireEvent.click(screen.getByRole("radio", { name: "Saved" }));
  fireEvent.click(screen.getByRole("button", { name: "Find" }));
  fireEvent.click(await screen.findByRole("button", { name: `Open ${SCHEME_NAME}, id ${SCHEME_ID}` }));
  await proposalPanel().findByRole("heading", { name: `Proposal 1: Open ${SCHEME_NAME}` });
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

describe("the write of a system id change with a rule test value", () => {
  it("shows the rules step, then saves, publishes, and changes the rule test value with a read-back", async () => {
    const api = server();
    await propose(api);

    const rules = within(part("Change").getByRole("listitem", { name: "Step 3: Change the rule test values" }));
    expect(rules.getByText("Scheme rules")).toBeTruthy();
    expect(rules.getByText(`Rule ${RULE_ID} / condition 71 / test value: ShopName to StoreName`)).toBeTruthy();

    expect(confirmButton().disabled).toBe(false);
    fireEvent.click(confirmButton());
    await waitFor(() => expect(api.rule.conditions[0].testValue).toBe("StoreName"));
    await waitFor(() => expect(api.calls.filter((call) => call.url === RULE_URL)).toHaveLength(3));

    const writes = api.calls
      .filter((call) => call.url.startsWith(DEV) && !call.url.includes("/interfaceaccess/"))
      .map((call) => `${call.init.method ?? "GET"} ${call.url.slice(DEV.length)}`)
      .filter((call) => !call.startsWith("GET") || call.endsWith(`/rules/${RULE_ID}`));
    expect(writes).toEqual([
      `POST /questionsets/scheme/${SCHEME_ID}/`,
      `POST /questionsets/scheme/${SCHEME_ID}:publish`,
      `GET /rules/${RULE_ID}`,
      `PATCH /rules/${RULE_ID}`,
      `GET /rules/${RULE_ID}`,
    ]);
  });

  it("makes no rules call when the save fails", async () => {
    const api = server({ saveStatus: 400 });
    await propose(api);
    fireEvent.click(confirmButton());
    expect((await stepResult(3)).getByText("Step 1 did not finish, so this step did not run.")).toBeTruthy();
    expect(ruleCalls(api)).toEqual([]);
    expect(api.rule.conditions[0].testValue).toBe("ShopName");
  });

  it.each([
    ["fails", 400],
    ["has no clear answer", 500],
  ])("makes no rules call when Publish %s", async (_name, status) => {
    const api = server({ publishStatus: status });
    await propose(api);
    fireEvent.click(confirmButton());
    expect((await stepResult(3)).getByText("Step 2 did not finish, so this step did not run.")).toBeTruthy();
    expect(ruleCalls(api)).toEqual([]);
    expect(api.rule.conditions[0].testValue).toBe("ShopName");
  });

  it("does not let the person leave out Publish on a visible scheme", async () => {
    const api = server();
    await propose(api);
    const include = part("Change").getByRole("checkbox", { name: "Include step 2" }) as HTMLInputElement;
    expect(include.checked).toBe(true);
    expect(include.disabled).toBe(true);
  });
});

// Slice 15 Task 13: on a hidden scheme, Publish stays a separate step. It comes after the rules, and the rules do not
// depend on it.
describe("the write of a system id change with a rule test value on a hidden scheme", () => {
  function writes(api: ReturnType<typeof server>) {
    return api.calls
      .filter((call) => call.url.startsWith(DEV) && !call.url.includes("/interfaceaccess/"))
      .map((call) => `${call.init.method ?? "GET"} ${call.url.slice(DEV.length)}`)
      .filter((call) => !call.startsWith("GET") || call.endsWith(`/rules/${RULE_ID}`));
  }

  it("changes the rule test value before Publish, and publishes last", async () => {
    const api = server({ hidden: true });
    await propose(api);
    expect(part("Change").getByRole("listitem", { name: "Step 2: Change the rule test values" })).toBeTruthy();
    fireEvent.click(confirmButton());
    await waitFor(() => expect(api.calls.some((call) => call.url === PUBLISH_URL)).toBe(true));
    expect(api.rule.conditions[0].testValue).toBe("StoreName");
    expect(writes(api)).toEqual([
      `POST /questionsets/scheme/${SCHEME_ID}/`,
      `GET /rules/${RULE_ID}`,
      `PATCH /rules/${RULE_ID}`,
      `GET /rules/${RULE_ID}`,
      `POST /questionsets/scheme/${SCHEME_ID}:publish`,
    ]);
  });

  it("runs the rules step and does not publish when the person leaves out Publish", async () => {
    const api = server({ hidden: true });
    await propose(api);
    fireEvent.click(part("Change").getByRole("checkbox", { name: "Include step 3" }));
    fireEvent.click(confirmButton());
    await waitFor(() => expect(api.rule.conditions[0].testValue).toBe("StoreName"));
    expect((await stepResult(3)).getByText("You left out this step.")).toBeTruthy();
    expect(api.calls.some((call) => call.url === PUBLISH_URL)).toBe(false);
    expect(ruleCalls(api).map((call) => call.init.method ?? "GET")).toEqual(["GET", "PATCH", "GET"]);
  });
});

// Review O1 of slice 15 Task 13: Assist reads the Disabled flag only at the open. Step 1 reads the scheme record again
// before the save. A changed flag stops step 1, so the place of Publish never comes from a stale flag.
describe("a change of the visibility of the scheme after the open", () => {
  it.each([
    ["hidden to visible", true],
    ["visible to hidden", false],
  ])("stops step 1 with no save when the scheme changed from %s", async (_name, hiddenAtOpen) => {
    const api = server({ hidden: hiddenAtOpen });
    await propose(api);
    api.setHidden(!hiddenAtOpen);
    fireEvent.click(confirmButton());
    const save = await stepResult(1);
    expect(save.getByText(/The visibility of the scheme changed after the open\. Open the scheme again/)).toBeTruthy();
    expect(api.calls.some((call) => call.url === SAVE_URL && call.init.method === "POST")).toBe(false);
    expect(api.calls.some((call) => call.url === PUBLISH_URL)).toBe(false);
    expect(ruleCalls(api)).toEqual([]);
  });
});

// Review O3 of slice 15 Task 13: on a hidden scheme, Publish runs after the other steps. It publishes only the set that
// step 1 saved, as the continue does.
describe("the Publish of a hidden scheme after the other steps", () => {
  it("does not publish when the saved set changed after step 1", async () => {
    const api = server({ hidden: true, savedChangesAtRule: true });
    await propose(api);
    fireEvent.click(confirmButton());
    const publish = await stepResult(3);
    expect(publish.getByText(WRITE_RESUME_TEXT.savedChanged)).toBeTruthy();
    expect(api.rule.conditions[0].testValue).toBe("StoreName");
    expect(api.calls.some((call) => call.url === PUBLISH_URL)).toBe(false);
  });
});

// Review O4 of slice 15 Task 13: on a visible scheme, the step list shows the run order. Publish is step 2, and its
// control is in the Confirm box.
describe("the step list of a visible scheme", () => {
  it("shows Publish as step 2, between the set save and the rules", async () => {
    const api = server();
    await propose(api);
    const list = within(part("Change").getByRole("list", { name: "Changes" }));
    const names = list.getAllByRole("listitem").map((item) => item.getAttribute("aria-label") ?? "");
    expect(names.filter((name) => /^Step \d+: /.test(name)).map((name) => name.split(":")[0])).toEqual(["Step 1", "Step 2", "Step 3"]);
    expect(list.getByRole("listitem", { name: "Step 2: Publish" }).textContent).toBe("Step 2: publish (in the Confirm box below)");
  });
});
