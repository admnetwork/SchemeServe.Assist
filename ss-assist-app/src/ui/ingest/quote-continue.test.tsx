// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import validRaw from "../../../test/fixtures/question-sets/valid.json?raw";
import { lockRoutes } from "../../../test/edit-lock-double";
import { fakeAccessToken, fakeFetch, json, type FetchHandler } from "../../../test/fake-fetch";
import { SEARCH_SIZE } from "../../client/schemes";
import { App } from "../App";
import { WRITE_RESUME_TEXT } from "../../jobs/scheme/write-resume";

// Slice 13 Task 47: a "Continue" of a stopped write can publish while a submission is open. Confirm of the quote waits
// for it, and a Publish of it makes the check old. All names and ids are synthetic.

const DEV = "https://api.dev.schemeserve.com";
const SCHEME_ID = 55;
const SCHEME_NAME = "Synthetic cargo";
const RULE_ID = 9002;
const REQUEST_ID = "0b7c2f4e-1a2d-4c3b-9e8f-5a6b7c8d9e01";
const PUBLISH_URL = `${DEV}/questionsets/scheme/${SCHEME_ID}:publish`;
const PLAN_KEY = `assist.write-plan.dev.42.${SCHEME_ID}`;

type SetJson = { riskGroups: { name: string; defaultInsurer: number }[]; questionPages: { questions: Record<string, unknown>[] }[] } & Record<string, unknown>;

// The saved set, with a question that names the client.
function savedSet(): SetJson {
  const set = JSON.parse(validRaw) as SetJson;
  delete set.questionSetId;
  const { questions } = set.questionPages[0]!;
  questions.push({ ...structuredClone(questions[0]!), formName: "InsuredName", text: "Insured name", controlType: "Client.CompanyName", required: false, helpText: "" });
  return set;
}

function pageOf(items: unknown[], size = SEARCH_SIZE) {
  return { skip: 0, size, sortBy: null, sortDirection: 0, totalItemCount: items.length, items };
}

// The rule tests ShopType, and its test value names ShopName. The first PATCH of the rule lands and then answers 500, so
// the write stops before the Publish. The scheme is hidden, so its Publish is the last step.
// ruleFails makes each later PATCH fail too. publishWait holds the Publish until it ends.
function server() {
  const control: { ruleFails: boolean; publishWait: Promise<void> } = { ruleFails: false, publishWait: Promise.resolve() };
  let patches = 0;
  let saved = savedSet();
  let published: SetJson = { ...savedSet(), questionSetId: 2001 };
  const scheme = { schemeId: SCHEME_ID, name: SCHEME_NAME, description: "Test only", lcid: 2057, currencyCode: "GBP", masterAccountId: 7, disabled: true };
  const records = published.riskGroups.map((group, index) => ({ riskGroupId: 11 + index, schemeId: SCHEME_ID, name: group.name, defaultInsurer: group.defaultInsurer }));
  const condition = { conditionId: 71, conditionTypeId: 1, conditionTypeName: "Get Answer", operator: "Equal_To", testValue: "ShopName", parameters: [{ parameterValueId: 1, name: "QuestionName", value: "ShopType" }] };
  const rule = { ruleId: RULE_ID, schemeId: SCHEME_ID, insurerId: 0, enabled: true, priority: 1, caseRecordType: null, caseRecordStatus: null, masterAccountId: 7, conditions: [condition], actions: [] };
  const publishedRead = () => json(200, { ...published, schemeId: SCHEME_ID });
  const table: Record<string, FetchHandler> = {
    "/apps/assist/api/session": () => json(200, { environment: "dev", accessGroup: "Administrators", userId: 42 }),
    [`${DEV}/users/self`]: () => json(200, { firstname: "Test", surname: "Person" }),
    [`${DEV}/schemes/`]: () => json(200, pageOf([scheme])),
    [`${DEV}/schemes/${SCHEME_ID}`]: () => json(200, scheme),
    [`${DEV}/questionsets/scheme/${SCHEME_ID}/saved`]: () => json(200, saved),
    [`${DEV}/questionsets/scheme/${SCHEME_ID}/published`]: () => json(200, published),
    [`${DEV}/questionsets/scheme/${SCHEME_ID}/`]: (_url, init) => {
      saved = JSON.parse(String(init.body)) as SetJson;
      delete saved.questionSetId;
      return json(200, saved);
    },
    [PUBLISH_URL]: async () => {
      await control.publishWait;
      published = { ...saved, questionSetId: 3002 };
      saved = published;
      return json(200, published);
    },
    [`${DEV}/questionsets/2001`]: publishedRead,
    [`${DEV}/questionsets/3002`]: publishedRead,
    [`${DEV}/datalookups/`]: () => json(200, pageOf([], 100)),
    ...lockRoutes(DEV),
    [`${DEV}/insurers/`]: () => json(200, pageOf([], 100)),
    [`${DEV}/riskgroups/scheme/${SCHEME_ID}`]: () => json(200, records),
    [`${DEV}/rules/`]: () => json(200, [structuredClone(rule)]),
    [`${DEV}/rules/${RULE_ID}`]: (_url, init) => {
      if ((init.method ?? "GET") === "GET") return json(200, structuredClone(rule));
      patches += 1;
      if (control.ruleFails) return json(500, {});
      for (const op of JSON.parse(String(init.body)) as { op: string; value: string }[]) if (op.op === "replace") condition.testValue = op.value;
      return patches === 1 ? json(500, {}) : json(200, structuredClone(rule));
    },
    [`${DEV}/quote/schemes/${SCHEME_ID}:initialise`]: () =>
      json(200, {
        requestId: REQUEST_ID,
        schemeId: SCHEME_ID,
        questionSetId: published.questionSetId,
        quoteType: "First Premium",
        quoteStage: "Quote",
        answers: published.questionPages.flatMap(({ questions }) => questions.map(({ formName }) => ({ questionName: formName, value: "Synthetic" }))),
      }),
    [`${DEV}/quote/${REQUEST_ID}:validate-all`]: () =>
      json(200, { requestId: REQUEST_ID, schemeId: SCHEME_ID, questionSetId: published.questionSetId, status: "Valid", pages: {}, questions: {} }),
    [`${DEV}/clients/`]: () => json(200, pageOf([], 100)),
    [`${DEV}/ratings/`]: () => json(200, pageOf([])),
    [`${DEV}/ratings/drafts`]: () => json(200, pageOf([])),
    [`${DEV}/endorsements/`]: () => json(200, pageOf([])),
    [`${DEV}/emails/templates`]: () => json(200, pageOf([])),
    [`${DEV}/documenttemplates/`]: () => json(200, pageOf([])),
  };
  const fake = fakeFetch((url, init) => {
    const parsed = new URL(url, "https://assist.invalid");
    const handler = table[url.startsWith("/") ? parsed.pathname : parsed.origin + parsed.pathname];
    return handler ? handler(url, init) : json(404, { error: "not_found" });
  });
  return { ...fake, control, condition };
}

const panel = () => within(screen.getByRole("region", { name: "Proposal" }));
const confirmButton = () => panel().queryByRole("button", { name: /^Confirm/ }) as HTMLButtonElement | null;
const canConfirm = () => confirmButton()?.disabled === false;
const planStates = () => (JSON.parse(localStorage.getItem(PLAN_KEY) ?? "null") as { steps: { state: string }[] } | null)?.steps.map((step) => step.state) ?? [];
const pressContinue = () => fireEvent.click(within(screen.getByRole("region", { name: WRITE_RESUME_TEXT.heading })).getByRole("button", { name: WRITE_RESUME_TEXT.continue }));

// The write stopped before its Publish, and a submission is open with the check Valid.
async function stoppedWriteAndSubmission(ruleFails: boolean) {
  const api = server();
  render(<App fetch={api.fetch} page={{ cookie: `ss_access=${fakeAccessToken()}`, hostname: "acme.dev.schemeserve.com" }} />);
  await screen.findByText("Test Person");
  fireEvent.click(screen.getByRole("button", { name: "Open or find" }));
  fireEvent.change(screen.getByLabelText("Scheme name or id"), { target: { value: "Synthetic" } });
  fireEvent.click(screen.getByRole("radio", { name: "Saved" }));
  fireEvent.click(screen.getByRole("button", { name: "Find" }));
  fireEvent.click(await screen.findByRole("button", { name: `Open ${SCHEME_NAME}, id ${SCHEME_ID}` }));
  await panel().findByRole("heading", { name: `Proposal 1: Open ${SCHEME_NAME}` });
  fireEvent.change(screen.getByLabelText("Message to Assist"), { target: { value: "ShopName - Shop => Store" } });
  fireEvent.click(screen.getByRole("button", { name: "Send" }));
  await panel().findByRole("heading", { name: /^Proposal 2: / });
  fireEvent.click(confirmButton()!);
  await waitFor(() => expect(planStates()).toContain("outcome unknown"));
  await screen.findByRole("region", { name: WRITE_RESUME_TEXT.heading });
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 20));
  });
  if (ruleFails) {
    api.control.ruleFails = true;
    api.condition.testValue = "ShopName";
  }
  fireEvent.click(screen.getByRole("button", { name: "Add a submission" }));
  fireEvent.click(await panel().findByLabelText("Answer the required questions by hand"));
  fireEvent.change(panel().getByLabelText("Submission file"), { target: { files: [new File(["Synthetic text."], "synthetic.md", { type: "text/markdown" })] } });
  await waitFor(() => expect(canConfirm()).toBe(true));
  return api;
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

describe("Continue of a stopped write while a submission is open", { timeout: 20_000 }, () => {
  it("turns Confirm off during the Publish, and until the person reads and checks again", async () => {
    const api = await stoppedWriteAndSubmission(false);
    let endPublish = () => {};
    api.control.publishWait = new Promise((resolve) => (endPublish = resolve));
    pressContinue();
    await waitFor(() => expect(api.calls.some((call) => call.url === PUBLISH_URL)).toBe(true));
    expect(canConfirm()).toBe(false);
    await act(async () => endPublish());
    const again = await panel().findByRole("button", { name: "Read and check again" });
    expect(canConfirm()).toBe(false);
    fireEvent.click(again);
    await waitFor(() => expect(canConfirm()).toBe(true));
  });

  it("turns Confirm on again when the Continue stops before the Publish", async () => {
    const api = await stoppedWriteAndSubmission(true);
    pressContinue();
    expect(canConfirm()).toBe(false);
    await waitFor(() => expect(canConfirm()).toBe(true));
    expect(api.calls.some((call) => call.url === PUBLISH_URL)).toBe(false);
    expect(panel().queryByRole("button", { name: "Read and check again" })).toBeNull();
  });
});
