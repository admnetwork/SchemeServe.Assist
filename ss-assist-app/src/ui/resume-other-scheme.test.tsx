// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, it } from "vitest";
import { lockRoutes } from "../../test/edit-lock-double";
import { deferred, fakeAccessToken, fakeFetch, json, type FetchHandler } from "../../test/fake-fetch";
import validRaw from "../../test/fixtures/question-sets/valid.json?raw";
import { SEARCH_SIZE } from "../client/schemes";
import { saveWritePlan, storedWritePlan } from "../domain/change/write-plan-store";
import { buildWritePlan } from "../domain/change/write-steps";
import { WRITE_RESUME_TEXT } from "../jobs/scheme/write-resume";
import { App } from "./App";

// A stopped write of one scheme continues while the person has a proposal on another scheme (slice 19 Task 20). The stored
// plan blocks its own scheme only, so only the fact "resuming" blocks the Confirm here. All names and ids are synthetic.

const DEV = "https://api.dev.schemeserve.com";
const RULE_ID = 9002;
const FIRST = { schemeId: 55, name: "Synthetic cargo" };
const SECOND = { schemeId: 56, name: "Synthetic homes" };
const REQUEST = "Make the shop name optional.";

function server(patched: Promise<void>) {
  const page = (items: unknown[], size = SEARCH_SIZE) => json(200, { skip: 0, size, sortBy: null, sortDirection: 0, totalItemCount: items.length, items });
  const record = (scheme: typeof FIRST) => ({ ...scheme, description: "Test only", lcid: 2057, currencyCode: "GBP", masterAccountId: 7 });
  const condition = { conditionId: 71, conditionTypeId: 1, conditionTypeName: "Get Answer", operator: "Equal_To", testValue: "Shop", parameters: [] };
  const rule = { ruleId: RULE_ID, schemeId: FIRST.schemeId, insurerId: 0, enabled: true, priority: 1, caseRecordType: null, caseRecordStatus: null, masterAccountId: 7, conditions: [condition], actions: [] };
  const table: Record<string, FetchHandler> = {
    "/apps/assist/api/session": () => json(200, { environment: "dev", accessGroup: "Administrators", userId: 42 }),
    "/apps/assist/api/act": () => json(200, { changes: [{ op: "update-question", formName: "ShopName", field: "required", value: false }], model: "@cf/zai-org/glm-5.3", durationMs: 1500, issues: [] }),
    [`${DEV}/users/self`]: () => json(200, { firstname: "Test", surname: "Person" }),
    [`${DEV}/schemes/`]: () => page([record(FIRST), record(SECOND)]),
    [`${DEV}/datalookups/`]: () => page([], 100),
    ...lockRoutes(DEV, SECOND.schemeId),
    // The write of the rule stays open until the test ends it.
    [`${DEV}/rules/${RULE_ID}`]: async (_url, init) => {
      if (init.method === "PATCH") {
        await patched;
        condition.testValue = "Trading";
      }
      return json(200, structuredClone(rule));
    },
  };
  for (const scheme of [FIRST, SECOND]) {
    table[`${DEV}/schemes/${scheme.schemeId}`] = () => json(200, record(scheme));
    table[`${DEV}/questionsets/scheme/${scheme.schemeId}/saved`] = () => json(200, { ...(JSON.parse(validRaw) as object), schemeId: scheme.schemeId });
  }
  const api = fakeFetch((url, init) => table[url.split("?")[0]!]?.(url, init) ?? json(404, { error: "not_found" }));
  const writes = () => api.calls.filter(({ url, init }) => url.startsWith(DEV) && (init.method ?? "GET") !== "GET").map(({ url, init }) => `${init.method} ${url.slice(DEV.length)}`);
  return { ...api, writes };
}

const panel = () => within(screen.getByRole("region", { name: "Proposal" }));
const press = (name: string) => fireEvent.click(screen.getByRole("button", { name }));
const confirmButton = () => panel().getByRole<HTMLButtonElement>("button", { name: /^Confirm/ });

async function openSaved({ schemeId, name }: typeof FIRST) {
  press("Open or find");
  fireEvent.change(screen.getByLabelText("Scheme name or id"), { target: { value: "Synthetic" } });
  fireEvent.click(screen.getByRole("radio", { name: "Saved" }));
  press("Find");
  fireEvent.click(await screen.findByRole("button", { name: `Open ${name}, id ${schemeId}` }));
  await panel().findByRole("heading", { name: new RegExp(`^Proposal \\d+: Open ${name}$`) });
}

beforeEach(() => localStorage.clear());
afterEach(() => {
  cleanup();
  localStorage.clear();
});

it("blocks the Confirm of a scheme edit while Assist continues the write of another scheme", async () => {
  const plan = storedWritePlan(
    buildWritePlan({ publish: "in-write", schemeId: FIRST.schemeId, renames: [{ from: "Shop", to: "Trading" }], ruleEdits: [{ ruleId: RULE_ID, conditionId: 71, before: "Shop", after: "Trading" }], ratingEdits: [], textEdits: [] }),
    "dev",
    42,
    () => true,
  );
  saveWritePlan(localStorage, { ...plan, steps: plan.steps.map((step) => ({ ...step, state: step.operation === "rules.update" ? "failed" : "done" })) });
  const patched = deferred<void>();
  const api = server(patched.promise);
  render(<App fetch={api.fetch} page={{ cookie: `ss_access=${fakeAccessToken({ UserId: "42" })}`, hostname: "acme.dev.schemeserve.com" }} />);
  await screen.findByText("Test Person");
  await openSaved(FIRST);
  press(WRITE_RESUME_TEXT.continue);
  const patch = `PATCH /rules/${RULE_ID}`;
  await waitFor(() => expect(api.writes()).toEqual([patch]));

  await openSaved(SECOND);
  fireEvent.change(screen.getByLabelText("Message to Assist"), { target: { value: REQUEST } });
  press("Send");
  await panel().findByRole("heading", { name: `Proposal 3: ${REQUEST}` });
  expect(confirmButton().disabled).toBe(true);
  expect(panel().getByText("A write of this scheme did not finish. Continue it or dismiss it before a new write.")).toBeTruthy();
  fireEvent.click(confirmButton());
  expect(api.writes()).toEqual([patch]);

  // The continue ends, so the person can confirm.
  patched.resolve();
  await waitFor(() => expect(confirmButton().disabled).toBe(false));
  expect(api.writes()).toEqual([patch]);
});
