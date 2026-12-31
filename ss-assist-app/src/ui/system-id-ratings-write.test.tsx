// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import validRaw from "../../test/fixtures/question-sets/valid.json?raw";
import { fakeAccessToken, fakeFetch, json, type FetchHandler } from "../../test/fake-fetch";
import { lockRoutes } from "../../test/edit-lock-double";
import { SEARCH_SIZE } from "../client/schemes";
import { App } from "./App";

// The write of a system id change with a rating, slice 15 Task 8. The person sends a list item. The proposal shows the
// ratings step. After Confirm, Assist saves the set, publishes it, and then posts the rating with the new system ids,
// reads the new rating back, and checks that Core deleted the old rating. All names and ids are synthetic.

const SESSION_URL = "/apps/assist/api/session";
const DEV = "https://api.dev.schemeserve.com";
const SCHEME_ID = 55;
const SCHEME_NAME = "Synthetic cargo";
const RATING_ID = 801;
const SAVED_URL = `${DEV}/questionsets/scheme/${SCHEME_ID}/saved`;
const SAVE_URL = `${DEV}/questionsets/scheme/${SCHEME_ID}/`;
const PUBLISH_URL = `${DEV}/questionsets/scheme/${SCHEME_ID}:publish`;
const PUBLISHED_URL = `${DEV}/questionsets/scheme/${SCHEME_ID}/published`;
const RATINGS_URL = `${DEV}/ratings/`;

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

type Rating = { ratingId: number; schemeId: number; insurerId: number; riskGroupId: number; isMainRiskGroup: boolean; recordType: string; tables: { runIndex: number; rows: unknown[] }[] };

// A SchemeServe double. The rating tests the question ShopName in a condition parameter. saveStatus and publishStatus
// give the save or the Publish that status, with no write. A rating post makes a new rating and deletes the old one.
// ruleStatus adds a rule whose test value names ShopName, and answers its PATCH with that status, with no write.
function server(options: { saveStatus?: number; publishStatus?: number; ruleStatus?: number } = {}) {
  let saved: QuestionSetJson = savedSet();
  let published: QuestionSetJson = { ...savedSet(), questionSetId: 2001 };
  let nextId = 3002;
  let nextRating = 900;
  const records = published.riskGroups.map((group, index) => ({ riskGroupId: 11 + index, schemeId: SCHEME_ID, name: group.name, defaultInsurer: group.defaultInsurer }));
  const ratings = new Map<number, Rating>([
    [
      RATING_ID,
      {
        ratingId: RATING_ID,
        schemeId: SCHEME_ID,
        insurerId: 3,
        riskGroupId: 0,
        isMainRiskGroup: true,
        recordType: "FirstPremium",
        tables: [{ runIndex: 0, rows: [{ conditions: [{ name: "Answer", parameter: "ShopName|Yes", value: "Yes", columnIndex: 0 }], actions: [{ name: "SetRate", parameter: "ShopType", value: "2", columnIndex: 1 }] }] }],
      },
    ],
  ]);
  const rule = {
    ruleId: 9002,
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
    [`${DEV}/rules/`]: () => json(200, options.ruleStatus === undefined ? [] : [structuredClone(rule)]),
    [`${DEV}/rules/${rule.ruleId}`]: (_url, init) => ((init.method ?? "GET") === "GET" ? json(200, structuredClone(rule)) : json(options.ruleStatus ?? 405, {})),
    [RATINGS_URL]: (_url, init) => {
      if ((init.method ?? "GET") === "GET") {
        const ids = [...ratings.keys()].map((ratingId) => ({ ratingId }));
        return json(200, page([{ schemeId: SCHEME_ID, recordTypes: { FirstPremium: { main: ids, riskGroups: {} } } }]));
      }
      if (init.method !== "POST") return json(405, {});
      const body = JSON.parse(String(init.body)) as Omit<Rating, "ratingId" | "isMainRiskGroup" | "tables"> & { tables: { rows: unknown[] }[] };
      const created: Rating = { ...body, ratingId: nextRating++, isMainRiskGroup: body.riskGroupId === 0, tables: body.tables.map((item, runIndex) => ({ runIndex, rows: item.rows })) };
      ratings.delete(RATING_ID);
      ratings.set(created.ratingId, created);
      return json(200, created);
    },
    [`${DEV}/ratings/drafts`]: () => json(200, page([])),
    [`${DEV}/endorsements/`]: () => json(200, page([])),
    [`${DEV}/emails/templates`]: () => json(200, page([])),
    [`${DEV}/documenttemplates/`]: () => json(200, page([])),
  };
  const fake = fakeFetch((url, init) => {
    const parsed = new URL(url, "https://assist.invalid");
    const key = url.startsWith("/") ? parsed.pathname : parsed.origin + parsed.pathname;
    const one = /^\/ratings\/(\d+)$/.exec(parsed.pathname);
    if (one && parsed.origin === DEV) {
      const rating = ratings.get(Number(one[1]));
      return rating && (init.method ?? "GET") === "GET" ? json(200, structuredClone(rating)) : json(404, {});
    }
    const handler = table[key];
    return handler ? handler(url, init) : json(404, { error: "not_found" });
  });
  return { ...fake, ratings };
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


describe("the write of a system id change with a rating", () => {
  it("shows the ratings step, then saves, publishes, and posts the rating with a read-back", async () => {
    const api = server();
    await propose(api);

    const ratings = within(part("Change").getByRole("listitem", { name: "Step 3: Change the system ids in the ratings" }));
    expect(ratings.getByText("Scheme ratings")).toBeTruthy();
    expect(ratings.getByText(`Rating ${RATING_ID} / table 1 / row 1 / condition 1 / parameter part 1: ShopName to StoreName`)).toBeTruthy();

    expect(confirmButton().disabled).toBe(false);
    fireEvent.click(confirmButton());
    await waitFor(() => expect([...api.ratings.keys()]).toEqual([900]));
    await waitFor(() => expect(api.calls.filter((call) => call.url === `${DEV}/ratings/${RATING_ID}`)).toHaveLength(3));
    expect((api.ratings.get(900)?.tables[0].rows[0] as { conditions: { parameter: string }[] }).conditions[0].parameter).toBe("StoreName|Yes");

    const writes = api.calls
      .filter((call) => call.url.startsWith(DEV) && !call.url.includes("/interfaceaccess/"))
      .map((call) => `${call.init.method ?? "GET"} ${new URL(call.url).pathname}`)
      .filter((call) => !call.startsWith("GET") || /\/ratings\/\d+$/.test(call));
    // The proposal read GET /ratings/801 once before Confirm.
    expect(writes).toEqual([
      `GET /ratings/${RATING_ID}`,
      `POST /questionsets/scheme/${SCHEME_ID}/`,
      `POST /questionsets/scheme/${SCHEME_ID}:publish`,
      `GET /ratings/${RATING_ID}`,
      "POST /ratings/",
      "GET /ratings/900",
      `GET /ratings/${RATING_ID}`,
    ]);
  });

  it("makes no rating write when the save fails", async () => {
    const api = server({ saveStatus: 400 });
    await propose(api);
    fireEvent.click(confirmButton());
    expect((await stepResult(3)).getByText("Step 1 did not finish, so this step did not run.")).toBeTruthy();
    expect(api.calls.some((call) => call.url === RATINGS_URL && call.init.method === "POST")).toBe(false);
    expect([...api.ratings.keys()]).toEqual([RATING_ID]);
  });

  it("makes no rating write when Publish fails", async () => {
    const api = server({ publishStatus: 400 });
    await propose(api);
    fireEvent.click(confirmButton());
    expect((await stepResult(3)).getByText("Step 2 did not finish, so this step did not run.")).toBeTruthy();
    expect(api.calls.some((call) => call.url === RATINGS_URL && call.init.method === "POST")).toBe(false);
    expect([...api.ratings.keys()]).toEqual([RATING_ID]);
  });

  it("makes no rating write when the rules step did not finish", async () => {
    const api = server({ ruleStatus: 400 });
    await propose(api);
    expect(part("Change").getByRole("listitem", { name: "Step 4: Change the system ids in the ratings" })).toBeTruthy();
    fireEvent.click(confirmButton());
    expect((await stepResult(4)).getByText("Step 3 did not finish, so this step did not run.")).toBeTruthy();
    expect(api.calls.some((call) => call.url === RATINGS_URL && call.init.method === "POST")).toBe(false);
    expect([...api.ratings.keys()]).toEqual([RATING_ID]);
  });
});
