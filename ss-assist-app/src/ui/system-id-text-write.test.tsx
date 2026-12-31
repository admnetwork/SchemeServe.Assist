// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import validRaw from "../../test/fixtures/question-sets/valid.json?raw";
import { fakeAccessToken, fakeFetch, json, type FetchHandler } from "../../test/fake-fetch";
import { lockRoutes } from "../../test/edit-lock-double";
import { SEARCH_SIZE } from "../client/schemes";
import { App } from "./App";

// The write of a system id change with an endorsement token, slice 15 Task 9. The person sends a list item. The proposal
// shows the endorsement step. After Confirm, Assist saves the set, publishes it, and then changes the token with
// PATCH /endorsements/{id} and reads the endorsement back. All names and ids are synthetic.

const SESSION_URL = "/apps/assist/api/session";
const DEV = "https://api.dev.schemeserve.com";
const SCHEME_ID = 55;
const SCHEME_NAME = "Synthetic cargo";
const ENDORSEMENT_ID = 8001;
const SAVED_URL = `${DEV}/questionsets/scheme/${SCHEME_ID}/saved`;
const SAVE_URL = `${DEV}/questionsets/scheme/${SCHEME_ID}/`;
const PUBLISH_URL = `${DEV}/questionsets/scheme/${SCHEME_ID}:publish`;
const PUBLISHED_URL = `${DEV}/questionsets/scheme/${SCHEME_ID}/published`;
const ENDORSEMENT_URL = `${DEV}/endorsements/${ENDORSEMENT_ID}`;
const BODY = '<p class="c">Cover for <b>[ShopName]</b>.</p>';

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

// A SchemeServe double. The endorsement body names ShopName in a token. saveStatus and
// publishStatus give the save or the Publish that status, with no write.
// listBody gives the endorsement list another body than the single read, as the list read of Core can. hidden gives a
// hidden scheme.
function server(options: { saveStatus?: number; publishStatus?: number; listBody?: string; hidden?: boolean } = {}) {
  let saved: QuestionSetJson = savedSet();
  let published: QuestionSetJson = { ...savedSet(), questionSetId: 2001 };
  let nextId = 3002;
  const records = published.riskGroups.map((group, index) => ({ riskGroupId: 11 + index, schemeId: SCHEME_ID, name: group.name, defaultInsurer: group.defaultInsurer }));
  const endorsement = { endorsementLibId: ENDORSEMENT_ID, schemeId: SCHEME_ID, insurerId: 0, identifier: "E1", type: "Conditions", title: "Clause", body: BODY };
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
    [`${DEV}/rules/`]: () => json(200, []),
    [`${DEV}/ratings/`]: () => json(200, page([])),
    [`${DEV}/ratings/drafts`]: () => json(200, page([])),
    [`${DEV}/endorsements/`]: () => json(200, page([{ ...structuredClone(endorsement), ...(options.listBody === undefined ? {} : { body: options.listBody }) }], 100)),
    [ENDORSEMENT_URL]: (_url, init) => {
      if ((init.method ?? "GET") === "GET") return json(200, structuredClone(endorsement));
      if (init.method !== "PATCH") return json(405, {});
      for (const op of JSON.parse(String(init.body)) as { op: string; path: string; value: string }[]) {
        const field = op.path.slice(1) as "title" | "body";
        if (op.op === "test" && endorsement[field] !== op.value) return json(400, {});
        if (op.op === "replace") endorsement[field] = op.value;
      }
      return json(200, structuredClone(endorsement));
    },
    [`${DEV}/emails/templates`]: () => json(200, page([])),
    [`${DEV}/documenttemplates/`]: () => json(200, page([])),
  };
  const fake = fakeFetch((url, init) => {
    const parsed = new URL(url, "https://assist.invalid");
    const key = url.startsWith("/") ? parsed.pathname : parsed.origin + parsed.pathname;
    const handler = table[key];
    return handler ? handler(url, init) : json(404, { error: "not_found" });
  });
  return { ...fake, endorsement };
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

// The calls to the endorsement after the proposal. The proposal reads the endorsement once to plan the step.
function endorsementCalls(api: ReturnType<typeof server>) {
  return api.calls.filter((call) => call.url === ENDORSEMENT_URL).slice(1);
}

describe("the write of a system id change with an endorsement token", () => {
  it("shows the endorsement step, then saves, publishes, and changes the token with a read-back", async () => {
    const api = server();
    await propose(api);

    const item = within(part("Change").getByRole("listitem", { name: "Step 3: Change the endorsement tokens" }));
    expect(item.getByText("Scheme endorsements")).toBeTruthy();
    expect(item.getByText(`Endorsement ${ENDORSEMENT_ID} / body / token 1: ${BODY} to ${BODY.replace("[ShopName]", "[StoreName]")}`)).toBeTruthy();

    expect(confirmButton().disabled).toBe(false);
    fireEvent.click(confirmButton());
    await waitFor(() => expect(api.endorsement.body).toBe(BODY.replace("[ShopName]", "[StoreName]")));
    await waitFor(() => expect(endorsementCalls(api)).toHaveLength(3));

    const writes = api.calls
      .filter((call) => call.url.startsWith(DEV) && !call.url.includes("/interfaceaccess/"))
      .map((call) => `${call.init.method ?? "GET"} ${call.url.slice(DEV.length)}`)
      .filter((call) => !call.startsWith("GET") || call.endsWith(`/endorsements/${ENDORSEMENT_ID}`));
    expect(writes).toEqual([
      // The single read that plans the step.
      `GET /endorsements/${ENDORSEMENT_ID}`,
      `POST /questionsets/scheme/${SCHEME_ID}/`,
      `POST /questionsets/scheme/${SCHEME_ID}:publish`,
      `GET /endorsements/${ENDORSEMENT_ID}`,
      `PATCH /endorsements/${ENDORSEMENT_ID}`,
      `GET /endorsements/${ENDORSEMENT_ID}`,
    ]);
    expect((await stepResult(3)).getByText(/Assist changed the system id tokens of the endorsements/)).toBeTruthy();
  });

  // Review item 1: the plan takes the text before from the single read, so a list read with another text does not stop
  // the step.
  it("plans from the single read of the endorsement when the list gives another text", async () => {
    const api = server({ listBody: "<p>[ShopName]</p>" });
    await propose(api);
    const item = within(part("Change").getByRole("listitem", { name: "Step 3: Change the endorsement tokens" }));
    expect(item.getByText(`Endorsement ${ENDORSEMENT_ID} / body / token 1: ${BODY} to ${BODY.replace("[ShopName]", "[StoreName]")}`)).toBeTruthy();
    fireEvent.click(confirmButton());
    await waitFor(() => expect(api.endorsement.body).toBe(BODY.replace("[ShopName]", "[StoreName]")));
  });

  it("makes no endorsement call when the save fails", async () => {
    const api = server({ saveStatus: 400 });
    await propose(api);
    fireEvent.click(confirmButton());
    expect((await stepResult(3)).getByText("Step 1 did not finish, so this step did not run.")).toBeTruthy();
    expect(endorsementCalls(api)).toEqual([]);
    expect(api.endorsement.body).toBe(BODY);
  });

  it.each([
    ["fails", 400],
    ["has no clear answer", 500],
  ])("makes no endorsement call when Publish %s", async (_name, status) => {
    const api = server({ publishStatus: status });
    await propose(api);
    fireEvent.click(confirmButton());
    expect((await stepResult(3)).getByText("Step 2 did not finish, so this step did not run.")).toBeTruthy();
    expect(endorsementCalls(api)).toEqual([]);
    expect(api.endorsement.body).toBe(BODY);
  });

  // Slice 15 Task 13: only a hidden scheme lets the person leave out Publish. Publish is then the last step.
  it("runs the endorsement step when the person leaves out Publish on a hidden scheme", async () => {
    const api = server({ hidden: true });
    await propose(api);
    fireEvent.click(part("Change").getByRole("checkbox", { name: "Include step 3" }));
    fireEvent.click(confirmButton());
    await waitFor(() => expect(api.endorsement.body).toBe(BODY.replace("[ShopName]", "[StoreName]")));
    expect(api.calls.some((call) => call.url === PUBLISH_URL)).toBe(false);
    expect(endorsementCalls(api).map((call) => call.init.method ?? "GET")).toEqual(["GET", "PATCH", "GET"]);
  });
});
