import { describe, expect, it } from "vitest";
import { fakeFetch, json } from "../../test/fake-fetch";
import { createApiClient } from "./api";
import { getRating, listRatingIds, ratingsPath } from "./ratings";
import { openSession, StaleSessionError, type Session } from "./session";
import { bindToken } from "./token-access";

// Slice 10 Task 17: the ratings reads of the export. GET only. Synthetic data only.

const DEV = "https://api.dev.schemeserve.com";
const SCHEME_ID = 55;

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

// A page of GET /ratings?schemes={id}: PagedList<RatingScheme> (RatingsApi/Controllers/RatingsController.cs:76-120).
function page(items: unknown[]) {
  return { skip: 0, size: 100, sortBy: "SchemeId", sortDirection: 0, totalItemCount: items.length, items };
}

const ratingScheme = {
  schemeId: SCHEME_ID,
  recordTypes: {
    firstPremium: { main: [{ ratingId: 901, insurerId: 5 }], riskGroups: { "12": [{ ratingId: 902, insurerId: 5 }] } },
    adjustment: { main: [], riskGroups: {} },
    renewal: { main: [], riskGroups: {} },
  },
};

describe("listRatingIds", () => {
  it("reads the ratings list of the scheme with GET, and gives each rating id", async () => {
    const api = fakeFetch(() => json(200, page([ratingScheme])));
    const result = await listRatingIds(createApiClient(devSession(), { fetch: api.fetch }), SCHEME_ID);
    expect(result).toEqual({ ok: true, status: 200, data: [901, 902] });
    expect(api.calls).toHaveLength(1);
    expect(api.calls[0].init.method ?? "GET").toBe("GET");
    const url = new URL(api.calls[0].url);
    expect(url.origin + url.pathname).toBe(`${DEV}/ratings/`);
    expect(url.searchParams.get("schemes")).toBe(String(SCHEME_ID));
  });

  it("gives no ids for a scheme with no ratings", async () => {
    const api = fakeFetch(() => json(200, page([])));
    expect(await listRatingIds(createApiClient(devSession(), { fetch: api.fetch }), SCHEME_ID)).toEqual({ ok: true, status: 200, data: [] });
  });

  it("gives bad-json for a list in another form, and the failure of a refused read", async () => {
    const bad = fakeFetch(() => json(200, page([{ schemeId: SCHEME_ID, recordTypes: "x" }])));
    expect(await listRatingIds(createApiClient(devSession(), { fetch: bad.fetch }), SCHEME_ID)).toMatchObject({ ok: false, kind: "bad-json" });
    const refused = fakeFetch(() => json(403, { error: "synthetic" }));
    expect(await listRatingIds(createApiClient(devSession(), { fetch: refused.fetch }), SCHEME_ID)).toMatchObject({ ok: false, kind: "http", status: 403 });
  });

  it("sends nothing for a scheme id that is not an id", async () => {
    const api = fakeFetch(() => json(200, page([])));
    expect(await listRatingIds(createApiClient(devSession(), { fetch: api.fetch }), 0)).toEqual({ ok: false, kind: "bad-path" });
    expect(api.calls).toHaveLength(0);
  });
});

describe("getRating", () => {
  it("reads one rating by id with GET", async () => {
    const api = fakeFetch(() => json(200, { ratingId: 901, tables: [] }));
    const result = await getRating(createApiClient(devSession(), { fetch: api.fetch }), 901);
    expect(result).toEqual({ ok: true, status: 200, data: { ratingId: 901, tables: [] } });
    expect(api.calls[0].url).toBe(`${DEV}/ratings/901`);
  });

  it("sends nothing for an id that is not an id", async () => {
    const api = fakeFetch(() => json(200, {}));
    expect(await getRating(createApiClient(devSession(), { fetch: api.fetch }), -1)).toEqual({ ok: false, kind: "bad-path" });
    expect(api.calls).toHaveLength(0);
  });
});

describe("ratingsPath", () => {
  it("gives the path of the ratings list of one scheme", () => {
    expect(ratingsPath(SCHEME_ID)).toBe("/ratings?schemes=55");
  });
});
