import { describe, expect, it } from "vitest";
import { fakeAccessToken, fakeFetch, json, tokenResponse } from "../../../test/fake-fetch";
import { createApiClient } from "../../client/api";
import { signIn } from "../../client/auth";
import { openCookieSession } from "../../client/cookie-session";
import type { Session } from "../../client/session";
import { parseRatingRead, type RatingBody, type RatingChange } from "../../domain/change/rating-names";
import { buildWritePlan, type WriteStep } from "../../domain/change/write-steps";
import { RATING_STEP_TEXT, ratingStep } from "./rating-step";

// The ratings step of a system id change, slice 15 Task 8. A fake Core on dev holds the ratings of scheme 55. The step
// reads each rating, posts the rating with the new system ids, reads the new rating back, and checks that Core deleted
// the old rating. Contract: docs/core-contract-questions.md, question 28. Every value is synthetic.

const SCHEME = 55;

type Raw = {
  ratingId: number;
  schemeId: number;
  insurerId: number;
  riskGroupId: number;
  isMainRiskGroup: boolean;
  recordType: string;
  tables: { runIndex: number; rows: { conditions: { name: string; parameter: string | null; value: string; columnIndex: number }[]; actions: { name: string; parameter: string | null; value: string; columnIndex: number }[] }[] }[];
  masterAccountId: number;
};

function rawRating(ratingId: number, parameter: string, options: Partial<{ insurerId: number; recordType: string }> = {}): Raw {
  return {
    ratingId,
    schemeId: SCHEME,
    insurerId: options.insurerId ?? 3,
    riskGroupId: 0,
    isMainRiskGroup: true,
    recordType: options.recordType ?? "FirstPremium",
    tables: [{ runIndex: 0, rows: [{ conditions: [{ name: "Answer", parameter, value: "Yes", columnIndex: 0 }], actions: [{ name: "SetRate", parameter: "Bravo", value: "2", columnIndex: 1 }] }] }],
    masterAccountId: 7,
  };
}

function bodyOf(raw: Raw): RatingBody {
  const read = parseRatingRead(raw);
  if (!read) throw new Error("The rating does not parse.");
  return read.body;
}

type Ratings = Map<number, Raw>;

// A fake Core. postStatus answers each POST with that status and writes nothing. postThrows makes the POST fail with no
// answer. keepOld makes the delete after the create fail, so the old rating stays live. corrupt changes the value of the
// action of each new rating. failNew answers the read of each new rating with 500. failOld answers each read of an old
// rating after a post with 500.
type Options = { postStatus?: number; postThrows?: boolean; keepOld?: boolean; corrupt?: boolean; failNew?: boolean; failOld?: boolean };

function devSession(): Session {
  const opened = openCookieSession({ cookie: `ss_access=${fakeAccessToken()}`, hostname: "acme.dev.schemeserve.com" });
  if (!opened.ok) throw new Error("no session");
  return opened.session;
}

// The session that cannot write: the own login on live (session.ts, openSession).
async function ownLiveSession(): Promise<Session> {
  const signedIn = await signIn({ environment: "live", username: "test", password: "synthetic", accountId: 7 }, { fetch: fakeFetch(() => tokenResponse()).fetch });
  if (!signedIn.ok) throw new Error("no session");
  return signedIn.session;
}

function core(ratings: Ratings, options: Options = {}, session: Session = devSession()) {
  let nextId = 900;
  let posted = false;
  const fake = fakeFetch(async (url, init) => {
    const { pathname } = new URL(url);
    const method = init.method ?? "GET";
    const one = /^\/ratings\/(\d+)$/.exec(pathname);
    if (one && method === "GET" && posted) {
      const id = Number(one[1]);
      if (options.failNew && id >= 900) return json(500, {});
      if (options.failOld && id < 900) return json(500, {});
    }
    if (pathname === "/ratings/" && method === "GET") {
      const ids = [...ratings.keys()].map((ratingId) => ({ ratingId }));
      return json(200, { skip: 0, size: 100, totalItemCount: 1, items: [{ schemeId: SCHEME, recordTypes: { FirstPremium: { main: ids, riskGroups: {} } } }] });
    }
    if (pathname === "/ratings/" && method === "POST") {
      if (options.postThrows) throw new TypeError("Synthetic network failure");
      if (options.postStatus !== undefined) return json(options.postStatus, { title: "Synthetic refusal" });
      posted = true;
      const body = JSON.parse(String(init.body)) as RatingBody;
      // Core finds the newest live rating of the same scheme, insurer, and risk group before the create.
      const previous = [...ratings.values()]
        .filter((item) => item.schemeId === body.schemeId && item.insurerId === body.insurerId && item.riskGroupId === body.riskGroupId)
        .sort((a, b) => b.ratingId - a.ratingId)[0];
      const ratingId = nextId++;
      const created: Raw = {
        ratingId,
        schemeId: body.schemeId,
        insurerId: body.insurerId,
        riskGroupId: body.riskGroupId,
        isMainRiskGroup: body.riskGroupId === 0,
        recordType: String(body.recordType),
        tables: body.tables.map((table, runIndex) => ({ runIndex, rows: structuredClone(table.rows) as Raw["tables"][number]["rows"] })),
        masterAccountId: 7,
      };
      if (options.corrupt) created.tables[0].rows[0].actions[0].value = "99";
      ratings.set(ratingId, created);
      if (previous && !options.keepOld) ratings.delete(previous.ratingId);
      return json(200, structuredClone(created));
    }
    const match = /^\/ratings\/(\d+)$/.exec(pathname);
    const record = match ? ratings.get(Number(match[1])) : undefined;
    if (method !== "GET") return json(405, {});
    return record ? json(200, structuredClone(record)) : json(404, {});
  });
  return { api: createApiClient(session, { fetch: fake.fetch }), fake };
}

const CHANGE: RatingChange = { table: 0, row: 0, item: "condition", index: 0, field: "parameter", slot: { kind: "part", part: 0 }, before: "Shop", after: "Trading" };

function ratingsStep(ids: number[]): WriteStep {
  const ratingEdits = ids.map((ratingId) => ({ ratingId, before: bodyOf(rawRating(ratingId, "Shop|Yes")), after: bodyOf(rawRating(ratingId, "Trading|Yes")), changes: [CHANGE] }));
  const step = buildWritePlan({ schemeId: SCHEME, renames: [{ from: "Shop", to: "Trading" }], ruleEdits: [], ratingEdits }).steps.find((item) => item.operation === "ratings.replace");
  if (!step) throw new Error("No ratings step.");
  return step;
}

function calls(fake: ReturnType<typeof core>["fake"]) {
  return fake.calls.map(({ url, init }) => `${init.method ?? "GET"} ${new URL(url).pathname}`);
}

describe("ratingStep", () => {
  it("reads the rating, posts the body with the new system ids, reads the new rating back, and checks that Core deleted the old rating", async () => {
    const ratings: Ratings = new Map([[801, rawRating(801, "Shop|Yes")]]);
    const { api, fake } = core(ratings);
    const outcome = await ratingStep({ api, step: ratingsStep([801]) });
    expect(outcome).toMatchObject({ state: "done", check: "matches" });
    expect(outcome.message).toBe([RATING_STEP_TEXT.done, RATING_STEP_TEXT.written(801, 900)].join("\n"));
    expect(calls(fake)).toEqual(["GET /ratings/801", "GET /ratings/", "POST /ratings/", "GET /ratings/900", "GET /ratings/801"]);
    const post = fake.calls.find((call) => call.init.method === "POST");
    expect(JSON.parse(String(post?.init.body))).toEqual(bodyOf(rawRating(801, "Trading|Yes")));
    expect([...ratings.keys()]).toEqual([900]);
    expect(ratings.get(900)?.tables[0].rows[0].conditions[0].parameter).toBe("Trading|Yes");
  });

  it("skips a rating that has the new system ids already", async () => {
    const ratings: Ratings = new Map([[801, rawRating(801, "Trading|Yes")]]);
    const { api, fake } = core(ratings);
    const outcome = await ratingStep({ api, step: ratingsStep([801]) });
    expect(outcome).toMatchObject({ state: "done", check: "matches" });
    expect(outcome.message).toBe([RATING_STEP_TEXT.done, RATING_STEP_TEXT.skipped(801)].join("\n"));
    expect(calls(fake)).toEqual(["GET /ratings/801"]);
  });

  it("skips a rating that an earlier run posted, when the old rating is not live and the new rating has the new system ids", async () => {
    const ratings: Ratings = new Map([[905, { ...rawRating(905, "Trading|Yes") }]]);
    const { api, fake } = core(ratings);
    const outcome = await ratingStep({ api, step: ratingsStep([801]) });
    expect(outcome).toMatchObject({ state: "done" });
    expect(outcome.message).toBe([RATING_STEP_TEXT.done, RATING_STEP_TEXT.alreadyWritten(801, 905)].join("\n"));
    expect(calls(fake)).not.toContain("POST /ratings/");
  });

  it("does not post a second time when an earlier post wrote the rating and the old rating is still live", async () => {
    const ratings: Ratings = new Map([
      [801, rawRating(801, "Shop|Yes")],
      [905, rawRating(905, "Trading|Yes")],
    ]);
    const { api, fake } = core(ratings);
    const outcome = await ratingStep({ api, step: ratingsStep([801]) });
    expect(outcome.state).toBe("failed");
    expect(outcome.message).toBe([RATING_STEP_TEXT.stopped, RATING_STEP_TEXT.writtenOldLive(801, 905)].join("\n"));
    expect(calls(fake)).not.toContain("POST /ratings/");
  });

  it("reports a written rating whose old rating is still live after the post", async () => {
    const ratings: Ratings = new Map([[801, rawRating(801, "Shop|Yes")]]);
    const { api } = core(ratings, { keepOld: true });
    const outcome = await ratingStep({ api, step: ratingsStep([801]) });
    expect(outcome.state).toBe("failed");
    expect(outcome.message).toBe([RATING_STEP_TEXT.stopped, RATING_STEP_TEXT.writtenOldLive(801, 900)].join("\n"));
    expect([...ratings.keys()]).toEqual([801, 900]);
  });

  it("does not post when another live rating has the same scheme, insurer, and risk group", async () => {
    const ratings: Ratings = new Map([
      [801, rawRating(801, "Shop|Yes")],
      [830, rawRating(830, "Bravo", { recordType: "Renewal" })],
    ]);
    const { api, fake } = core(ratings);
    const outcome = await ratingStep({ api, step: ratingsStep([801]) });
    expect(outcome.state).toBe("not run");
    expect(outcome.message).toBe([RATING_STEP_TEXT.stopped, RATING_STEP_TEXT.otherLive(801, 830)].join("\n"));
    expect(calls(fake)).not.toContain("POST /ratings/");
  });

  it("does not post a rating that changed after the proposal", async () => {
    const ratings: Ratings = new Map([[801, rawRating(801, "Other|Yes")]]);
    const { api, fake } = core(ratings);
    const outcome = await ratingStep({ api, step: ratingsStep([801]) });
    expect(outcome.state).toBe("not run");
    expect(outcome.message).toBe([RATING_STEP_TEXT.stopped, RATING_STEP_TEXT.changed(801)].join("\n"));
    expect(calls(fake)).toEqual(["GET /ratings/801"]);
  });

  it("stops at a refused post, and says which ratings Assist wrote and which it did not write", async () => {
    const ratings: Ratings = new Map([
      [801, rawRating(801, "Shop|Yes")],
      [802, rawRating(802, "Shop|Yes", { insurerId: 4 })],
    ]);
    const { api } = core(ratings, { postStatus: 400 });
    const step = ratingsStep([801, 802]);
    const second = step.records[1];
    if (second.kind === "rating") second.insurerId = 4;
    const outcome = await ratingStep({ api, step });
    expect(outcome.state).toBe("failed");
    expect(outcome.message).toBe([RATING_STEP_TEXT.stopped, `${RATING_STEP_TEXT.refused(801)} Synthetic refusal`, RATING_STEP_TEXT.notWritten(802)].join("\n"));
  });

  it("gives the read-back rows when the new rating does not read back with the planned values", async () => {
    const ratings: Ratings = new Map([[801, rawRating(801, "Shop|Yes")]]);
    const { api } = core(ratings, { corrupt: true });
    const outcome = await ratingStep({ api, step: ratingsStep([801]) });
    expect(outcome).toMatchObject({ state: "failed", check: "differs" });
    expect(outcome.message).toBe([RATING_STEP_TEXT.stopped, RATING_STEP_TEXT.differs(801, 900)].join("\n"));
    expect(outcome.readBack).toEqual([{ field: "Rating 801 / other values", intended: "no change", readBack: "changed", matches: false }]);
  });

  it("does not post a rating that is not live when no newer rating has the planned content", async () => {
    const ratings: Ratings = new Map([[905, rawRating(905, "Other|Yes")]]);
    const { api, fake } = core(ratings);
    const outcome = await ratingStep({ api, step: ratingsStep([801]) });
    expect(outcome.state).toBe("not run");
    expect(outcome.message).toBe([RATING_STEP_TEXT.stopped, RATING_STEP_TEXT.gone(801)].join("\n"));
    expect(calls(fake)).not.toContain("POST /ratings/");
  });

  it("does not send the rating when this session cannot write", async () => {
    const ratings: Ratings = new Map([[801, rawRating(801, "Shop|Yes")]]);
    const { api, fake } = core(ratings, {}, await ownLiveSession());
    const outcome = await ratingStep({ api, step: ratingsStep([801]) });
    expect(outcome.state).toBe("not run");
    expect(outcome.message).toBe([RATING_STEP_TEXT.stopped, RATING_STEP_TEXT.notSent(801)].join("\n"));
    expect(calls(fake)).not.toContain("POST /ratings/");
  });

  it.each([
    ["a 500", { postStatus: 500 }],
    ["no answer", { postThrows: true }],
  ])("gives outcome unknown when the post gets %s", async (_name, options: Options) => {
    const ratings: Ratings = new Map([[801, rawRating(801, "Shop|Yes")]]);
    const { api } = core(ratings, options);
    const outcome = await ratingStep({ api, step: ratingsStep([801]) });
    expect(outcome.state).toBe("outcome unknown");
    expect(outcome.message).toBe([RATING_STEP_TEXT.stopped, RATING_STEP_TEXT.unknown(801)].join("\n"));
  });

  it("gives outcome unknown when Assist cannot read the new rating back", async () => {
    const ratings: Ratings = new Map([[801, rawRating(801, "Shop|Yes")]]);
    const { api } = core(ratings, { failNew: true });
    const outcome = await ratingStep({ api, step: ratingsStep([801]) });
    expect(outcome.state).toBe("outcome unknown");
    expect(outcome.message).toBe([RATING_STEP_TEXT.stopped, RATING_STEP_TEXT.readBackFailed(801, 900)].join("\n"));
  });

  it("gives outcome unknown when Assist cannot read the old rating after the post", async () => {
    const ratings: Ratings = new Map([[801, rawRating(801, "Shop|Yes")]]);
    const { api } = core(ratings, { failOld: true });
    const outcome = await ratingStep({ api, step: ratingsStep([801]) });
    expect(outcome.state).toBe("outcome unknown");
    expect(outcome.message).toBe([RATING_STEP_TEXT.stopped, RATING_STEP_TEXT.oldNotChecked(801, 900)].join("\n"));
  });

  it("checks the limits of question 28 again at write time", async () => {
    const ratings: Ratings = new Map([[801, { ...rawRating(801, "Shop|Yes"), isMainRiskGroup: false }]]);
    const { api, fake } = core(ratings);
    const outcome = await ratingStep({ api, step: ratingsStep([801]) });
    expect(outcome.state).toBe("not run");
    expect(outcome.message).toBe([RATING_STEP_TEXT.stopped, RATING_STEP_TEXT.limits(801)].join("\n"));
    expect(calls(fake)).not.toContain("POST /ratings/");
  });

  it("counts a rating that an earlier run wrote, so a later stop does not read as nothing written", async () => {
    const ratings: Ratings = new Map([
      [802, rawRating(802, "Other|Yes", { insurerId: 4 })],
      [905, rawRating(905, "Trading|Yes")],
    ]);
    const { api } = core(ratings);
    const step = ratingsStep([801, 802]);
    const second = step.records[1];
    if (second.kind === "rating") second.insurerId = 4;
    const outcome = await ratingStep({ api, step });
    expect(outcome.state).toBe("failed");
    expect(outcome.message).toBe([RATING_STEP_TEXT.stopped, RATING_STEP_TEXT.alreadyWritten(801, 905), RATING_STEP_TEXT.changed(802)].join("\n"));
  });
});
