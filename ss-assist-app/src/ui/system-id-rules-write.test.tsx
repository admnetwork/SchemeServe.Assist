// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import validRaw from "../../test/fixtures/question-sets/valid.json?raw";
import { fakeAccessToken, fakeFetch, json, type FetchHandler } from "../../test/fake-fetch";
import { lockRoutes } from "../../test/edit-lock-double";
import { SEARCH_SIZE } from "../client/schemes";
import { App } from "./App";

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

function scheme() {
  return { schemeId: SCHEME_ID, name: SCHEME_NAME, description: "Test only", lcid: 2057, currencyCode: "GBP", masterAccountId: 7 };
}

function page(items: unknown[], size = SEARCH_SIZE) {
  return { skip: 0, size, sortBy: null, sortDirection: 0, totalItemCount: items.length, items };
}

// A SchemeServe double. The rule tests the question ShopType, and its test value names ShopName.
function server() {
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
    [`${DEV}/schemes/`]: () => json(200, page([scheme()])),
    [`${DEV}/schemes/${SCHEME_ID}`]: () => json(200, scheme()),
    [SAVED_URL]: (_url, init) => (init.method === "GET" ? json(200, saved) : json(405, {})),
    [PUBLISHED_URL]: (_url, init) => (init.method === "GET" ? json(200, published) : json(405, {})),
    [SAVE_URL]: (_url, init) => {
      saved = JSON.parse(String(init.body)) as QuestionSetJson;
      delete saved.questionSetId;
      return json(200, saved);
    },
    [PUBLISH_URL]: (_url, init) => {
      if (init.method !== "POST") return json(405, {});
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
      for (const op of JSON.parse(String(init.body)) as { path: string; value: string }[]) {
        const index = Number(/^\/conditions\/(\d+)\/testValue$/.exec(op.path)?.[1]);
        rule.conditions[index].testValue = op.value;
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

describe("the write of a system id change with a rule test value", () => {
  it("shows the rules step, then saves, publishes, and changes the rule test value with a read-back", async () => {
    const api = server();
    render(<App fetch={api.fetch} page={{ cookie: `ss_access=${fakeAccessToken()}`, hostname: "acme.dev.schemeserve.com" }} />);
    await screen.findByText("Test Person");
    fireEvent.click(screen.getByRole("button", { name: "Open or find" }));
    fireEvent.change(screen.getByLabelText("Scheme name or id"), { target: { value: "Synthetic" } });
    fireEvent.click(screen.getByRole("button", { name: "Find" }));
    fireEvent.click(await screen.findByRole("button", { name: `Open ${SCHEME_NAME}, id ${SCHEME_ID}` }));
    await proposalPanel().findByRole("heading", { name: `Proposal 1: Open ${SCHEME_NAME}` });

    fireEvent.change(screen.getByLabelText("Message to Assist"), { target: { value: "ShopName - Shop => Store" } });
    fireEvent.click(screen.getByRole("button", { name: "Send" }));
    await proposalPanel().findByRole("heading", { name: /^Proposal 2: / });

    const rules = within(part("Change").getByRole("listitem", { name: "Step 3: Change the rule test values" }));
    expect(rules.getByText("Scheme rules")).toBeTruthy();
    expect(rules.getByText(`Rule ${RULE_ID} / condition 71 / testValue: ShopName to StoreName`)).toBeTruthy();

    const confirm = part("Change").getByRole("button", { name: /^Confirm/ }) as HTMLButtonElement;
    expect(confirm.disabled).toBe(false);
    fireEvent.click(confirm);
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
});
