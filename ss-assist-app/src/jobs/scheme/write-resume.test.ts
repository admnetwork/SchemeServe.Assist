import { describe, expect, it } from "vitest";
import validRaw from "../../../test/fixtures/question-sets/valid.json?raw";
import { fakeAccessToken, fakeFetch, fakeStorage, json } from "../../../test/fake-fetch";
import { LOCK_ACCESS_ID } from "../../../test/edit-lock-double";
import { LOCK_TEXT } from "./save-step";
import { createApiClient } from "../../client/api";
import { openCookieSession } from "../../client/cookie-session";
import { parseRatingRead, type RatingBody, type RatingChange } from "../../domain/change/rating-names";
import { continueKind, loadWritePlan, parsedSetHash, rawSetHash, saveWritePlan, storedWritePlan, withStepResult, writeFinished, type StoredWritePlan } from "../../domain/change/write-plan-store";
import { buildWritePlan, type PublishPlace } from "../../domain/change/write-steps";
import { parseQuestionSet } from "../../domain/question-set/parse";
import { continueWrite, WRITE_RESUME_TEXT } from "./write-resume";

// The continue of a write that stopped, slice 15 Task 12. Plan: docs/specs/doing/slice-15-system-id-change-plan.md,
// Task 12. A fake Core on dev holds the saved and published sets, one rule, one rating, one endorsement, and one email
// template of scheme 55. A stop at a step, a reload, and a continue must give the same records as a write with no stop.
// A step that runs a second time writes nothing new. Every value is synthetic.

const SCHEME = 55;
const RULE = 9002;
const RATING = 800;
const ENDORSEMENT = 41;
const TEMPLATE = 61;

type Raw = Record<string, unknown>;
type Kind = "publish" | "rules" | "ratings" | "endorsements" | "email-templates";

function savedSet(): Raw {
  const set = JSON.parse(validRaw) as Raw;
  delete set.questionSetId;
  return set;
}

function rawRating(ratingId: number, parameter: string): Raw {
  return {
    ratingId,
    schemeId: SCHEME,
    insurerId: 3,
    riskGroupId: 0,
    isMainRiskGroup: true,
    recordType: "FirstPremium",
    tables: [{ runIndex: 0, rows: [{ conditions: [{ name: "Answer", parameter, value: "Yes", columnIndex: 0 }], actions: [{ name: "SetRate", parameter: "Bravo", value: "2", columnIndex: 1 }] }] }],
    masterAccountId: 7,
  };
}

function bodyOf(raw: Raw): RatingBody {
  const read = parseRatingRead(raw);
  if (!read) throw new Error("The rating does not parse.");
  return read.body;
}

// A fake Core. failOnce makes the first write of that kind land, and then answer 500, so Assist cannot tell if Core
// wrote it.
// lockHeld answers the take of the edit lock with 423.
function core(options: { failOnce?: Kind; lockHeld?: boolean } = {}) {
  let failed = false;
  const failNow = (kind: Kind) => {
    if (options.failOnce !== kind || failed) return false;
    failed = true;
    return true;
  };
  const state = {
    saved: savedSet(),
    published: { ...savedSet(), questionSetId: 2001, questionPages: [] } as Raw,
    rule: {
      ruleId: RULE,
      schemeId: SCHEME,
      insurerId: 0,
      enabled: true,
      priority: 1,
      caseRecordType: null,
      caseRecordStatus: null,
      masterAccountId: 7,
      conditions: [{ conditionId: 71, conditionTypeId: 1, conditionTypeName: "Get Answer", operator: "Equal_To", testValue: "Shop", parameters: [{ parameterValueId: 1, name: "QuestionName", value: "Bravo" }] }],
      actions: [],
    },
    ratings: new Map<number, Raw>([[RATING, rawRating(RATING, "Shop|Yes")]]),
    endorsement: { endorsementLibId: ENDORSEMENT, schemeId: SCHEME, insurerId: 0, identifier: "E41", type: "Conditions", title: "Clause", body: "<p>[Shop]</p>" } as Raw,
    template: { emailTemplateId: TEMPLATE, schemeId: SCHEME, displayName: "Template", emailTemplateType: "Quote", subject: "Quote [Shop]", body: "<p>x</p>", bodyJson: "", masterAccountId: 7, isDefaultSystemTemplate: false } as Raw,
  };
  let nextSet = 3001;
  let nextRating = 900;
  const textPatch = (record: Raw, body: unknown): Raw | undefined => {
    const copy = structuredClone(record);
    for (const op of body as { op: string; path: string; value: string }[]) {
      const field = op.path.slice(1);
      if (op.op === "test" && copy[field] !== op.value) return undefined;
      if (op.op === "replace") copy[field] = op.value;
    }
    return copy;
  };
  const fake = fakeFetch(async (url, init) => {
    const { pathname } = new URL(url);
    const method = init.method ?? "GET";
    const body = init.body === undefined ? undefined : (JSON.parse(String(init.body)) as unknown);
    if (pathname === "/interfaceaccess/access" && method === "POST") {
      if (options.lockHeld) return json(423, {});
      return json(200, { accessId: LOCK_ACCESS_ID, interfaceName: "question-set-editor", objectId: SCHEME, ownerId: 42, interfaceAccessExpiry: null });
    }
    if (pathname === `/interfaceaccess/access/${LOCK_ACCESS_ID}:release` && method === "POST") return new Response(null, { status: 202 });
    if (pathname === `/questionsets/scheme/${SCHEME}/saved` && method === "GET") return json(200, state.saved);
    if (pathname === `/questionsets/scheme/${SCHEME}/published` && method === "GET") return json(200, state.published);
    if (pathname === `/questionsets/scheme/${SCHEME}:publish` && method === "POST") {
      state.published = { ...state.saved, questionSetId: nextSet++ };
      state.saved = state.published;
      return failNow("publish") ? json(500, {}) : json(200, state.published);
    }
    if (pathname === `/rules/${RULE}`) {
      if (method === "GET") return json(200, structuredClone(state.rule));
      for (const op of body as { op: string; path: string; value: string }[]) {
        const index = Number(/^\/conditions\/(\d+)\/testValue$/.exec(op.path)?.[1]);
        if (op.op === "test" && state.rule.conditions[index].testValue !== op.value) return json(400, {});
        if (op.op === "replace") state.rule.conditions[index].testValue = op.value;
      }
      return failNow("rules") ? json(500, {}) : json(200, structuredClone(state.rule));
    }
    if (pathname === "/ratings/" && method === "GET") {
      const ids = [...state.ratings.keys()].map((ratingId) => ({ ratingId }));
      return json(200, { skip: 0, size: 100, totalItemCount: 1, items: [{ schemeId: SCHEME, recordTypes: { FirstPremium: { main: ids, riskGroups: {} } } }] });
    }
    if (pathname === "/ratings/" && method === "POST") {
      const posted = body as RatingBody;
      const previous = [...state.ratings.values()].sort((a, b) => Number(b.ratingId) - Number(a.ratingId))[0];
      const ratingId = nextRating++;
      const created: Raw = { ...rawRating(ratingId, ""), tables: posted.tables.map((table, runIndex) => ({ runIndex, rows: structuredClone(table.rows) })) };
      state.ratings.set(ratingId, created);
      if (previous) state.ratings.delete(Number(previous.ratingId));
      return failNow("ratings") ? json(500, {}) : json(200, structuredClone(created));
    }
    const rating = /^\/ratings\/(\d+)$/.exec(pathname);
    if (rating && method === "GET") {
      const record = state.ratings.get(Number(rating[1]));
      return record ? json(200, structuredClone(record)) : json(404, {});
    }
    for (const [path, key, kind] of [
      [`/endorsements/${ENDORSEMENT}`, "endorsement", "endorsements"],
      [`/emails/templates/${TEMPLATE}`, "template", "email-templates"],
    ] as const) {
      if (pathname !== path) continue;
      if (method === "GET") return json(200, structuredClone(state[key]));
      const next = textPatch(state[key], body);
      if (!next) return json(400, {});
      state[key] = next;
      return failNow(kind) ? json(500, {}) : json(200, structuredClone(next));
    }
    return json(404, {});
  });
  const opened = openCookieSession({ cookie: `ss_access=${fakeAccessToken()}`, hostname: "acme.dev.schemeserve.com" });
  if (!opened.ok) throw new Error("no session");
  const api = createApiClient(opened.session, { fetch: fake.fetch });
  // The records that the write changes. The published set leaves out its id, because each publish gives a new id.
  const records = () => {
    const { questionSetId: _id, ...published } = state.published;
    return {
      published,
      testValue: state.rule.conditions[0].testValue,
      ratings: [...state.ratings.values()].map((item) => JSON.stringify(item)),
      endorsement: state.endorsement.body,
      subject: state.template.subject,
    };
  };
  const all = () => fake.calls.map((call) => `${call.init.method ?? "GET"} ${new URL(call.url).pathname}`);
  // The business writes. The edit lock is not one.
  const writes = () => all().filter((call) => !call.startsWith("GET") && !call.includes("/interfaceaccess/"));
  return { api, fake, state, records, writes, all };
}

const CHANGE: RatingChange = { table: 0, row: 0, item: "condition", index: 0, field: "parameter", slot: { kind: "part", part: 0 }, before: "Shop", after: "Trading" };

// The stored plan after step 1: the set save is done, and each later step waits. The default is the plan of a visible
// scheme, with Publish as step 2 (slice 15 Task 13). "separate" gives the plan of a hidden scheme, with Publish last.
function afterSave(included: (n: number) => boolean = () => true, publish: PublishPlace = "in-write"): StoredWritePlan {
  const plan = buildWritePlan({
    publish,
    schemeId: SCHEME,
    renames: [{ from: "Shop", to: "Trading" }],
    ruleEdits: [{ ruleId: RULE, conditionId: 71, before: "Shop", after: "Trading" }],
    ratingEdits: [{ ratingId: RATING, before: bodyOf(rawRating(RATING, "Shop|Yes")), after: bodyOf(rawRating(RATING, "Trading|Yes")), changes: [CHANGE] }],
    textEdits: [
      { place: "endorsements", recordId: ENDORSEMENT, fields: [{ field: "body", before: "<p>[Shop]</p>", after: "<p>[Trading]</p>", tokens: [{ at: 3, before: "[Shop]", after: "[Trading]" }] }] },
      { place: "email-templates", recordId: TEMPLATE, fields: [{ field: "subject", before: "Quote [Shop]", after: "Quote [Trading]", tokens: [{ at: 6, before: "[Shop]", after: "[Trading]" }] }] },
    ],
  });
  return { ...withStepResult(storedWritePlan(plan, "dev", 42, included), 1, "done"), savedHash: rawSetHash(savedSet()) };
}

const ALL_WRITES = [
  `POST /questionsets/scheme/${SCHEME}:publish`,
  `PATCH /rules/${RULE}`,
  "POST /ratings/",
  `PATCH /endorsements/${ENDORSEMENT}`,
  `PATCH /emails/templates/${TEMPLATE}`,
];

async function noStop() {
  const fake = core();
  const result = await continueWrite({ api: fake.api, plan: afterSave(), onChange: () => {} });
  return { fake, result };
}

describe("continueWrite", () => {
  it("runs each step after the set save in order, and gives each record the new system ids", async () => {
    const { fake, result } = await noStop();
    expect(writeFinished(result.plan)).toBe(true);
    expect(fake.writes()).toEqual(ALL_WRITES);
    expect(fake.records()).toMatchObject({ testValue: "Trading", endorsement: "<p>[Trading]</p>", subject: "Quote [Trading]" });
    expect(result.plan.steps.slice(2).map((step) => step.results)).toEqual([
      [{ id: RULE, write: "written" }],
      [{ id: RATING, write: "written" }],
      [{ id: ENDORSEMENT, write: "written" }],
      [{ id: TEMPLATE, write: "written" }],
    ]);
  });

  it.each([
    [2, "publish"],
    [3, "rules"],
    [4, "ratings"],
    [5, "endorsements"],
    [6, "email-templates"],
  ] as const)("gives the same result after a stop at step %i (%s), a reload, and a continue", async (n, kind) => {
    const { fake: clean } = await noStop();
    const fake = core({ failOnce: kind });
    const storage = fakeStorage();
    const save = (plan: StoredWritePlan) => void saveWritePlan(storage, plan);

    const first = await continueWrite({ api: fake.api, plan: afterSave(), onChange: save });
    const stopped = first.plan.steps.find((step) => step.n === n);
    expect(stopped?.state).toBe("outcome unknown");
    expect(first.plan.steps.filter((step) => step.n > n).map((step) => step.state)).toEqual(first.plan.steps.filter((step) => step.n > n).map(() => "pending"));

    // The reload: the next page has only the stored plan.
    const loaded = loadWritePlan(storage, "dev", 42, SCHEME);
    expect(loaded).toEqual(first.plan);
    if (!loaded) return;
    const second = await continueWrite({ api: fake.api, plan: loaded, onChange: save });
    expect(writeFinished(second.plan)).toBe(true);
    expect(fake.records()).toEqual(clean.records());
    // Each record got one write only. The step that stopped wrote nothing new on the continue.
    expect(fake.writes()).toEqual(ALL_WRITES);
  });

  it("writes nothing new when each step runs a second time", async () => {
    const { fake } = await noStop();
    const again = await continueWrite({ api: fake.api, plan: afterSave(), onChange: () => {} });
    expect(writeFinished(again.plan)).toBe(true);
    expect(fake.writes()).toEqual(ALL_WRITES);
    expect(again.plan.steps.slice(2).map((step) => step.results?.[0]?.write)).toEqual(["new names", "new names", "new names", "new names"]);
  });

  it("writes the state before and after each step", async () => {
    const fake = core();
    const seen: string[] = [];
    await continueWrite({
      api: fake.api,
      plan: afterSave(),
      onChange: (plan) => seen.push(plan.steps.map((step) => `${step.n}:${step.state}`).join(" ")),
    });
    expect(seen[0]).toBe("1:done 2:running 3:pending 4:pending 5:pending 6:pending");
    expect(seen[1]).toBe("1:done 2:done 3:pending 4:pending 5:pending 6:pending");
    expect(seen.at(-1)).toBe("1:done 2:done 3:done 4:done 5:done 6:done");
    expect(seen).toHaveLength(10);
  });

  it("does not continue a write that stopped before the set save finished, and sends nothing", async () => {
    const fake = core();
    const plan = withStepResult(afterSave(), 1, "outcome unknown");
    const result = await continueWrite({ api: fake.api, plan, onChange: () => {} });
    expect(result.plan).toEqual(plan);
    expect(fake.fake.calls).toEqual([]);
  });

  it("does not publish when the saved set changed after step 1, and runs no later step", async () => {
    const fake = core();
    fake.state.saved = { ...savedSet(), questionPages: [] };
    const result = await continueWrite({ api: fake.api, plan: afterSave(), onChange: () => {} });
    expect(result.plan.steps[1].state).toBe("not run");
    expect(result.messages.get(2)).toBe(WRITE_RESUME_TEXT.savedChanged);
    expect(result.plan.steps.slice(2).map((step) => step.state)).toEqual(["pending", "pending", "pending", "pending"]);
    expect(fake.writes()).toEqual([]);
  });

  it("on a hidden scheme, runs the other steps and then publishes last", async () => {
    const fake = core();
    const result = await continueWrite({ api: fake.api, plan: afterSave(() => true, "separate"), onChange: () => {} });
    expect(writeFinished(result.plan)).toBe(true);
    expect(fake.writes()).toEqual([...ALL_WRITES.slice(1), ALL_WRITES[0]]);
  });

  it("on a hidden scheme, does not publish when the person left out Publish, and runs the other steps", async () => {
    const fake = core();
    const result = await continueWrite({ api: fake.api, plan: afterSave((n) => n !== 6, "separate"), onChange: () => {} });
    expect(writeFinished(result.plan)).toBe(true);
    expect(fake.writes()).toEqual(ALL_WRITES.slice(1));
  });

  // Slice 15 Task 12, review R4: a set save with no clear answer. The plan holds the hash of the set that the person
  // confirmed. Continue reads the saved set and compares.
  it.each([
    ["landed", true],
    ["did not land", false],
  ] as const)("checks a set save that stopped with an unknown outcome and %s", async (_name, landed) => {
    const { fake: clean } = await noStop();
    const fake = core();
    if (!landed) fake.state.saved = { ...savedSet(), questionPages: [] };
    const parsed = parseQuestionSet(savedSet());
    if (!parsed.ok) throw new Error("The set does not parse.");
    const { savedHash: _none, ...rest } = withStepResult(afterSave(), 1, "outcome unknown");
    const plan: StoredWritePlan = { ...rest, intendedHash: parsedSetHash(parsed.set) };
    expect(continueKind(plan)).toBe("check-save");
    const result = await continueWrite({ api: fake.api, plan, onChange: () => {} });
    if (landed) {
      expect(writeFinished(result.plan)).toBe(true);
      expect(result.plan.steps[0].state).toBe("done");
      expect(fake.records()).toEqual(clean.records());
      expect(fake.writes()).toEqual(ALL_WRITES);
      return;
    }
    expect(result.plan.saveUnclear).toBe(true);
    expect(result.plan.steps[0].state).toBe("outcome unknown");
    expect(continueKind(result.plan)).toBe("before-save");
    expect(result.messages.get(1)).toBe(WRITE_RESUME_TEXT.saveUnclear);
    expect(fake.writes()).toEqual([]);
  });

  // Review R3: Publish publishes only the set that the person confirmed.
  it("takes the edit lock before the read of the saved set, and releases it after the publish and its read-back", async () => {
    const fake = core();
    await continueWrite({ api: fake.api, plan: afterSave((n) => n <= 2), onChange: () => {} });
    expect(fake.all()).toEqual([
      "POST /interfaceaccess/access",
      `GET /questionsets/scheme/${SCHEME}/saved`,
      `GET /questionsets/scheme/${SCHEME}/published`,
      `POST /questionsets/scheme/${SCHEME}:publish`,
      `GET /questionsets/scheme/${SCHEME}/published`,
      `POST /interfaceaccess/access/${LOCK_ACCESS_ID}:release`,
    ]);
  });

  it("does not publish when it cannot take the edit lock", async () => {
    const fake = core({ lockHeld: true });
    const result = await continueWrite({ api: fake.api, plan: afterSave(), onChange: () => {} });
    expect(result.plan.steps[1].state).toBe("not run");
    expect(result.messages.get(2)).toBe(LOCK_TEXT.held);
    expect(fake.all()).toEqual(["POST /interfaceaccess/access"]);
  });

  it("does not publish when the saved set has a field that Assist does not know", async () => {
    const fake = core();
    fake.state.saved = { ...savedSet(), syntheticNewField: "x" };
    const result = await continueWrite({ api: fake.api, plan: afterSave(), onChange: () => {} });
    expect(result.plan.steps[1].state).toBe("not run");
    expect(result.messages.get(2)).toBe(WRITE_RESUME_TEXT.unknownField);
    expect(fake.writes()).toEqual([]);
  });

  it("does not publish when a value of the raw saved set changed after step 1", async () => {
    const fake = core();
    const changed = savedSet() as { questionPages: Raw[] };
    changed.questionPages[0] = { ...changed.questionPages[0], pageTitle: "Synthetic other title" };
    fake.state.saved = { questionSetId: 77, ...(changed as Raw) };
    const result = await continueWrite({ api: fake.api, plan: afterSave(), onChange: () => {} });
    expect(result.messages.get(2)).toBe(WRITE_RESUME_TEXT.savedChanged);
    expect(fake.writes()).toEqual([]);
  });

  it("gives the published set to onPublished after a Publish continue", async () => {
    const fake = core();
    const seen: unknown[] = [];
    await continueWrite({ api: fake.api, plan: afterSave(), onChange: () => {}, onPublished: (set, raw) => seen.push([set.schemeId, raw]) });
    expect(seen).toEqual([[fake.state.published.schemeId, fake.state.published]]);
  });
});
