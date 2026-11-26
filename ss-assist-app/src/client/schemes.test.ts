import { describe, expect, it } from "vitest";
import { fakeFetch, json, type FetchHandler } from "../../test/fake-fetch";
import { createApiClient, type ApiClient } from "./api";
import { openSession, StaleSessionError, type Session } from "./session";
import { bindToken } from "./token-access";
import { addInsurerPatch, findSchemes, getQuestionSet, getQuestionSetById, getScheme, listQuestionSetVersions, SEARCH_SIZE, type QuestionSetVersion } from "./schemes";

const DEV = "https://api.dev.schemeserve.com";

function devSession(): Session {
  const state = openSession({ mode: "cookie", environment: "dev", accountId: 7, userId: 42 });
  const identity = state.identity;
  const session: Session = {
    identity,
    current: () => identity,
    assertCurrent: (seen) => {
      if (seen !== identity) throw new StaleSessionError();
    },
    signOut: () => {},
  };
  bindToken(session, () => "t-1");
  return session;
}

// A synthetic scheme list item in the camelCase shape that Core sends.
function item(schemeId: number, name = `Synthetic scheme ${schemeId}`) {
  return { schemeId, name, description: "Test only", lcid: 2057, currencyCode: "GBP", masterAccountId: 7 };
}

function page(items: unknown[], totalItemCount = items.length) {
  return { skip: 0, size: SEARCH_SIZE, sortBy: null, sortDirection: 0, totalItemCount, items };
}

// The client, and a guard that fails the test if any method other than get is used.
function client(handler: FetchHandler) {
  const fake = fakeFetch(handler);
  const real = createApiClient(devSession(), { fetch: fake.fetch });
  const refuse = () => {
    throw new Error("only GET is allowed");
  };
  const api: ApiClient = { get: real.get, post: refuse, put: refuse, patch: refuse, delete: refuse };
  return { api, fake };
}

describe("findSchemes", () => {
  it("reads one scheme by id when the text is a whole number", async () => {
    const { api, fake } = client(() => json(200, { ...item(1234), disabled: false }));
    const result = await findSchemes(api, " 1234 ");
    expect(result).toEqual({ ok: true, status: 200, data: { items: [item(1234)], full: false } });
    expect(fake.calls.map((call) => call.url)).toEqual([`${DEV}/schemes/1234`]);
    expect(fake.calls[0].init.method).toBe("GET");
  });

  it("gives no rows when no scheme has the id", async () => {
    const { api } = client(() => json(404, {}));
    expect(await findSchemes(api, "99")).toEqual({ ok: true, status: 404, data: { items: [], full: false } });
  });

  it("searches by name with Search and Size=100 on the collection route", async () => {
    const { api, fake } = client(() => json(200, page([item(1), item(2)])));
    const result = await findSchemes(api, "Synthetic motor");
    expect(result).toEqual({ ok: true, status: 200, data: { items: [item(1), item(2)], full: false } });
    expect(fake.calls).toHaveLength(1);
    const url = new URL(fake.calls[0].url);
    expect(url.origin + url.pathname).toBe(`${DEV}/schemes/`);
    expect(url.searchParams.get("Search")).toBe("Synthetic motor");
    expect(url.searchParams.get("Size")).toBe("100");
    expect(fake.calls[0].init.method).toBe("GET");
  });

  it("encodes an apostrophe and other marks in the name", async () => {
    const { api, fake } = client(() => json(200, page([])));
    const result = await findSchemes(api, "Owner's (test) & co!");
    expect(result.ok).toBe(true);
    expect(new URL(fake.calls[0].url).searchParams.get("Search")).toBe("Owner's (test) & co!");
  });

  it.each([
    ["24/7", "24%2F7"],
    ["100%", "100%25"],
    ["Home/Contents", "Home%2FContents"],
    ["a..b", "a..b"],
    ["a\\b #1?", "a%5Cb%20%231%3F"],
  ])("sends a search for %j as Search=%s", async (text, encoded) => {
    const { api, fake } = client(() => json(200, page([])));
    expect((await findSchemes(api, text)).ok).toBe(true);
    expect(fake.calls[0].url).toBe(`${DEV}/schemes/?Search=${encoded}&Size=100`);
  });

  it("treats a number too large for an id as a name", async () => {
    const { api, fake } = client(() => json(200, page([])));
    await findSchemes(api, "99999999999");
    expect(new URL(fake.calls[0].url).searchParams.get("Search")).toBe("99999999999");
  });

  it("marks a page of 100 as full", async () => {
    const items = Array.from({ length: SEARCH_SIZE }, (_, index) => item(index + 1));
    const { api } = client(() => json(200, page(items, 250)));
    const result = await findSchemes(api, "Synthetic");
    expect(result.ok && result.data.full).toBe(true);
    expect(result.ok && result.data.items).toHaveLength(100);
  });

  it("gives a failure for an API error", async () => {
    const { api } = client(() => json(500, { message: "boom" }));
    expect(await findSchemes(api, "Synthetic")).toEqual({ ok: false, kind: "http", status: 500 });
  });

  it.each([
    ["a list without items", { totalItemCount: 0 }],
    ["an item without a scheme id", page([{ name: "No id" }])],
    ["an item with a text id", page([{ ...item(1), schemeId: "1" }])],
    ["an array", [item(1)]],
  ])("gives bad-json for %s", async (_label, body) => {
    const { api } = client(() => json(200, body));
    expect(await findSchemes(api, "Synthetic")).toEqual({ ok: false, kind: "bad-json", status: 200 });
  });

  it("gives an empty name when Core sends null", async () => {
    const { api } = client(() => json(200, page([{ ...item(5), name: null }])));
    const result = await findSchemes(api, "Synthetic");
    expect(result.ok && result.data.items[0].name).toBe("");
  });

  it("sends no call for empty text", async () => {
    const { api, fake } = client(() => json(200, page([])));
    expect(await findSchemes(api, "   ")).toEqual({ ok: true, status: 0, data: { items: [], full: false } });
    expect(fake.calls).toHaveLength(0);
  });
});

describe("getScheme", () => {
  it("reads GET /schemes/{id}", async () => {
    const { api, fake } = client(() => json(200, { ...item(12), schemeRef: "S-12" }));
    const result = await getScheme(api, 12);
    expect(result.ok && result.data).toMatchObject({ schemeId: 12, schemeRef: "S-12" });
    expect(fake.calls.map((call) => [call.init.method, call.url])).toEqual([["GET", `${DEV}/schemes/12`]]);
  });

  it("refuses an id that is not a positive whole number, with no call", async () => {
    const { api, fake } = client(() => json(200, item(1)));
    expect(await getScheme(api, 1.5)).toEqual({ ok: false, kind: "bad-path" });
    expect(await getScheme(api, -3)).toEqual({ ok: false, kind: "bad-path" });
    expect(fake.calls).toHaveLength(0);
  });
});

describe("getQuestionSet", () => {
  it.each(["saved", "published"] as const)("reads the %s set and returns the raw JSON", async (version) => {
    const body = { questionPages: [], riskGroups: [] };
    const { api, fake } = client(() => json(200, body));
    const result = await getQuestionSet(api, 12, version);
    expect(result).toEqual({ ok: true, status: 200, data: body });
    expect(fake.calls.map((call) => [call.init.method, call.url])).toEqual([["GET", `${DEV}/questionsets/scheme/12/${version}`]]);
  });

  it("refuses an id that is not a positive whole number, with no call", async () => {
    const { api, fake } = client(() => json(200, {}));
    expect(await getQuestionSet(api, Number.NaN, "saved")).toEqual({ ok: false, kind: "bad-path" });
    expect(fake.calls).toHaveLength(0);
  });

  it("refuses a version other than saved or published, with no call", async () => {
    const { api, fake } = client(() => json(200, {}));
    expect(await getQuestionSet(api, 12, "qbuilding.xml" as QuestionSetVersion)).toEqual({ ok: false, kind: "bad-path" });
    expect(fake.calls).toHaveLength(0);
  });
});

// One row of the version list in the shape that Core sends (QSA/Models/QuestionSetSummary.cs:11-30). Synthetic names.
function versionRow(questionSetId: number | undefined, createdDate: string, file?: string) {
  const row: Record<string, unknown> = { schemeId: 12, createdByUsername: "a.tester", createdDate, masterAccountId: 7, hasBeenPublished: questionSetId !== undefined };
  if (questionSetId !== undefined) row.questionSetId = questionSetId;
  if (file !== undefined) row.quotationTemplateFilePath = file;
  return row;
}

describe("listQuestionSetVersions", () => {
  it("reads the version list with GET and gives the published versions, newest first", async () => {
    const rows = [
      versionRow(undefined, "0001-01-01T00:00:00", "qbuilding.xml"),
      versionRow(301, "2026-10-01T09:15:00"),
      versionRow(undefined, "2026-10-20T11:00:00", "qbuilding_2026-10-20 11-00_a.tester.xml"),
      versionRow(305, "2026-11-02T16:40:00"),
    ];
    const { api, fake } = client(() => json(200, rows));
    const result = await listQuestionSetVersions(api, 12);
    expect(fake.calls.map((call) => [call.init.method, call.url])).toEqual([["GET", `${DEV}/questionsets/scheme/12`]]);
    expect(result).toEqual({
      ok: true,
      status: 200,
      data: {
        published: [
          { questionSetId: 305, createdBy: "a.tester", createdAt: "2026-11-02T16:40:00" },
          { questionSetId: 301, createdBy: "a.tester", createdAt: "2026-10-01T09:15:00" },
        ],
        // The default file is the Saved version. Only the other files count as saves that were never published.
        unpublished: 1,
      },
    });
  });

  it("gives bad-json for a reply that is not a list", async () => {
    const { api } = client(() => json(200, { items: [] }));
    expect(await listQuestionSetVersions(api, 12)).toEqual({ ok: false, kind: "bad-json", status: 200 });
  });

  it("skips a row that has no valid id and no file", async () => {
    const { api } = client(() => json(200, [{ questionSetId: -1 }, "x", versionRow(7, "2026-01-01T00:00:00")]));
    const result = await listQuestionSetVersions(api, 12);
    expect(result.ok && result.data).toEqual({ published: [{ questionSetId: 7, createdBy: "a.tester", createdAt: "2026-01-01T00:00:00" }], unpublished: 0 });
  });

  it("refuses a bad scheme id, with no call", async () => {
    const { api, fake } = client(() => json(200, []));
    expect(await listQuestionSetVersions(api, 0)).toEqual({ ok: false, kind: "bad-path" });
    expect(fake.calls).toHaveLength(0);
  });
});

describe("getQuestionSetById", () => {
  it("reads one published version by its id with GET", async () => {
    const body = { schemeId: 12, questionPages: [], riskGroups: [] };
    const { api, fake } = client(() => json(200, body));
    expect(await getQuestionSetById(api, 305)).toEqual({ ok: true, status: 200, data: body });
    expect(fake.calls.map((call) => [call.init.method, call.url])).toEqual([["GET", `${DEV}/questionsets/305`]]);
  });

  it("refuses a bad id, with no call", async () => {
    const { api, fake } = client(() => json(200, {}));
    expect(await getQuestionSetById(api, 1.5)).toEqual({ ok: false, kind: "bad-path" });
    expect(fake.calls).toHaveLength(0);
  });
});

describe("the scheme calls", () => {
  it("send no call other than GET", async () => {
    const { api, fake } = client((url) => (url.includes("?") ? json(200, page([item(1)])) : json(200, item(1))));
    await findSchemes(api, "1");
    await findSchemes(api, "Synthetic");
    await getScheme(api, 1);
    await getQuestionSet(api, 1, "saved");
    await getQuestionSet(api, 1, "published");
    expect(fake.calls).toHaveLength(5);
    expect(new Set(fake.calls.map((call) => call.init.method))).toEqual(new Set(["GET"]));
  });
});

describe("addInsurerPatch", () => {
  it("gives one JSON Patch add operation on /insurers/- with the insurer id, and nothing else", () => {
    expect(addInsurerPatch(12)).toEqual([{ op: "add", path: "/insurers/-", value: 12 }]);
    expect(JSON.stringify(addInsurerPatch(12))).toBe('[{"op":"add","path":"/insurers/-","value":12}]');
  });

  it.each([0, -1, 1.5, 2_147_483_648, Number.NaN])("gives no body for the insurer id %s", (id) => {
    expect(addInsurerPatch(id)).toBeUndefined();
  });
});
