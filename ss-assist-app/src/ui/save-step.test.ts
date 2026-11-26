import { describe, expect, it, vi } from "vitest";
import { fakeFetch, json, tokenResponse, type FetchHandler } from "../../test/fake-fetch";
import { validSet } from "../../test/question-set-builder";
import { createApiClient, type ApiClient } from "../client/api";
import { signIn } from "../client/auth";
import type { QuestionSet } from "../domain/question-set/types";
import { PUBLISH_TEXT, publishStep, SAVE_TEXT, saveStep, type PendingSave } from "./save-step";
import type { OpenBase } from "./scheme-edit-proposal";

// Step 1 of a scheme edit: read the Saved set again, save, and compare. Plan: slice-2-scheme-edit-plan.md, Task 9.
// All values are synthetic.

const DEV = "https://api.dev.schemeserve.com";
const SCHEME_ID = 55;
const SAVED_URL = `${DEV}/questionsets/scheme/${SCHEME_ID}/saved`;
const SAVE_URL = `${DEV}/questionsets/scheme/${SCHEME_ID}/`;

function asJson(set: QuestionSet): unknown {
  return JSON.parse(JSON.stringify(set));
}

function openBase(set: QuestionSet = validSet()): OpenBase {
  return {
    schemeId: SCHEME_ID,
    name: "Synthetic cargo",
    set,
    sources: [],
    notRead: [],
    riskGroupsRead: true,
    raw: asJson(set),
    unknownFields: [],
    lookups: Promise.resolve({ ok: false }),
    insurers: Promise.resolve({ status: "failed" }),
    scheme: { schemeId: SCHEME_ID, name: "Synthetic cargo", insurerIds: null, openId: "open-1" },
  };
}

function pendingSave(): PendingSave {
  const base = openBase();
  const newSet = structuredClone(base.set);
  newSet.questionPages[0].questions[0].required = false;
  return { base, newSet };
}

// A session from the tool's own login, which can refresh its token.
async function ownApi(handler: FetchHandler) {
  const fake = fakeFetch((url, init) => {
    if (url.endsWith("/auth/token") || url.endsWith("/auth/refresh")) return tokenResponse();
    return handler(url, init);
  });
  const result = await signIn({ environment: "dev", username: "nic", password: "pw", accountId: 7 }, { fetch: fake.fetch });
  if (!result.ok) throw new Error(`sign-in failed: ${result.kind}`);
  return { fake, api: createApiClient(result.session, { fetch: fake.fetch }) };
}

function writes(fake: { calls: { url: string; init: RequestInit }[] }) {
  return fake.calls.filter((call) => call.init.method === "POST" && !call.url.includes("/auth/"));
}

describe("saveStep", () => {
  it("gives outcome unknown and Load again for a 401 after a refresh, and sends the save once", async () => {
    const pending = pendingSave();
    const { fake, api } = await ownApi((url, init) => {
      if (url === SAVED_URL) return json(200, asJson(pending.base.set));
      if (url === SAVE_URL && init.method === "POST") return json(401, {});
      return json(404, {});
    });
    const onSaved = vi.fn();
    const outcome = await saveStep({ api, pending, isCurrentBase: () => true, onSaved });
    expect(outcome).toEqual({ state: "outcome unknown", message: SAVE_TEXT.unknown, loadAgain: true });
    expect(writes(fake)).toHaveLength(1);
    expect(onSaved).not.toHaveBeenCalled();
  });

  it("stops before the POST when the raw saved set changed in a way that the parsed sets do not show", async () => {
    const pending = pendingSave();
    const { fake, api } = await ownApi((url) => {
      const raw = asJson(pending.base.set) as { questionPages: { questions: Record<string, unknown>[] }[] };
      raw.questionPages[0].questions[0].futureField = "x";
      return url === SAVED_URL ? json(200, raw) : json(200, {});
    });
    const outcome = await saveStep({ api, pending, isCurrentBase: () => true, onSaved: vi.fn() });
    expect(outcome).toEqual({ state: "not run", message: SAVE_TEXT.changed, loadAgain: true });
    expect(writes(fake)).toEqual([]);
  });

  it("sends no call when the base holds a field that Assist does not know", async () => {
    const pending = pendingSave();
    const raw = asJson(pending.base.set) as Record<string, unknown>;
    raw.futureField = 1;
    pending.base = { ...pending.base, raw, unknownFields: ["$.futureField"] };
    const { fake, api } = await ownApi(() => json(200, raw));
    const before = fake.calls.length;
    const outcome = await saveStep({ api, pending, isCurrentBase: () => true, onSaved: vi.fn() });
    expect(outcome).toEqual({ state: "not run", message: SAVE_TEXT.unknownField });
    expect(fake.calls.slice(before)).toEqual([]);
  });

  it("gives the raw set that Core returned to the base after a save that passes", async () => {
    const pending = pendingSave();
    const { api } = await ownApi((url, init) => {
      if (url === SAVED_URL) return json(200, asJson(pending.base.set));
      // Core's save response reads the file, so it has no template id (QSA/DAL/QuestionSetsData.cs:126-130, :221).
      const back = JSON.parse(String(init.body)) as Record<string, unknown>;
      delete back.questionSetId;
      return json(200, back);
    });
    const onSaved = vi.fn();
    const outcome = await saveStep({ api, pending, isCurrentBase: () => true, onSaved });
    expect(pending.newSet.questionSetId).toBe(2001);
    expect(outcome).toEqual({
      state: "done",
      message: "SchemeServe saved the set. The read-back matches the new set. 1 difference is a known change that SchemeServe makes on a save.",
      check: "matches",
    });
    const { questionSetId: _id, ...returned } = pending.newSet;
    expect(onSaved).toHaveBeenCalledWith(returned, asJson(returned));
  });

  it("gives outcome unknown and Load again when the save takes too long", async () => {
    const pending = pendingSave();
    const { fake, api } = await ownApi((url) => {
      if (url === SAVED_URL) return json(200, asJson(pending.base.set));
      throw new DOMException("The operation timed out.", "TimeoutError");
    });
    const outcome = await saveStep({ api, pending, isCurrentBase: () => true, onSaved: vi.fn() });
    expect(outcome).toEqual({ state: "outcome unknown", message: SAVE_TEXT.timeout, loadAgain: true });
    expect(SAVE_TEXT.timeout).toContain("may have saved");
    expect(writes(fake)).toHaveLength(1);
  });

  it("says that SchemeServe may have saved the set when the outcome is unknown", () => {
    expect(SAVE_TEXT.unknown).toBe("Assist did not get a clear answer from SchemeServe. SchemeServe may have saved the set. Load the scheme again to see the saved set.");
  });

  it("sends no call for a proposal from an older base", async () => {
    const pending = pendingSave();
    const { fake, api } = await ownApi(() => json(200, asJson(pending.base.set)));
    const before = fake.calls.length;
    const outcome = await saveStep({ api, pending, isCurrentBase: () => false, onSaved: vi.fn() });
    expect(outcome).toEqual({ state: "not run", message: SAVE_TEXT.olderBase });
    expect(fake.calls.slice(before)).toEqual([]);
  });
});

// Step 2 of a scheme edit: publish, read the Published set, and compare it with the set that the save of step 1
// returned. Plan: slice-2-scheme-edit-plan.md, Task 10.
describe("publishStep", () => {
  const PUBLISH_URL = `${DEV}/questionsets/scheme/${SCHEME_ID}:publish`;
  const PUBLISHED_URL = `${DEV}/questionsets/scheme/${SCHEME_ID}/published`;

  // The set that the save of step 1 returned. A file read gives no template id (QuestionSet.cs:16-17).
  function savedSet(): QuestionSet {
    const set = validSet();
    delete set.questionSetId;
    return set;
  }

  // Core's published read: the saved set with the id of the new template row.
  function publishedOf(set: QuestionSet): unknown {
    return { ...(asJson(set) as Record<string, unknown>), questionSetId: 3002 };
  }

  function calls(fake: { calls: { url: string; init: RequestInit }[] }, from: number): string[] {
    return fake.calls.slice(from).map((call) => `${call.init.method ?? "GET"} ${call.url}`);
  }

  it("publishes, reads the Published set, and gives done when it matches the saved set", async () => {
    const saved = savedSet();
    const { fake, api } = await ownApi((url) => {
      if (url === PUBLISH_URL) return json(200, publishedOf(saved));
      if (url === PUBLISHED_URL) return json(200, publishedOf(saved));
      return json(404, {});
    });
    const before = fake.calls.length;
    const onPublished = vi.fn();

    const outcome = await publishStep({ api, schemeId: SCHEME_ID, saved, onPublished });

    expect(calls(fake, before)).toEqual([`POST ${PUBLISH_URL}`, `GET ${PUBLISHED_URL}`]);
    expect(outcome).toEqual({ state: "done", message: PUBLISH_TEXT.matchesKnown(1), check: "matches" });
    expect(PUBLISH_TEXT.matchesKnown(1)).toBe(
      "SchemeServe published the set. The published set matches the saved set. 1 difference is a known change that SchemeServe makes on a publish.",
    );
    expect(onPublished).toHaveBeenCalledWith({ ...saved, questionSetId: 3002 }, publishedOf(saved));
  });

  it("gives failed when the published set has another template id than the publish response", async () => {
    const saved = savedSet();
    const { api } = await ownApi((url) => {
      if (url === PUBLISH_URL) return json(200, publishedOf(saved));
      return json(200, { ...(publishedOf(saved) as Record<string, unknown>), questionSetId: 3003 });
    });
    const outcome = await publishStep({ api, schemeId: SCHEME_ID, saved, onPublished: vi.fn() });
    expect(outcome).toEqual({
      state: "failed",
      message: PUBLISH_TEXT.differs,
      check: "differs",
      readBack: [{ field: "questionSetId", intended: undefined, readBack: 3003, matches: false }],
    });
  });

  it("gives the plain match text when the published set equals the saved set", async () => {
    const saved = { ...savedSet(), questionSetId: 3002 };
    const { api } = await ownApi(() => json(200, asJson(saved)));
    const outcome = await publishStep({ api, schemeId: SCHEME_ID, saved, onPublished: vi.fn() });
    expect(outcome).toEqual({ state: "done", message: PUBLISH_TEXT.matches, check: "matches" });
    expect(PUBLISH_TEXT.matches).toBe("SchemeServe published the set. The published set matches the saved set.");
  });

  it("gives failed with each read-back row when the published set does not match", async () => {
    const saved = savedSet();
    const published = publishedOf(saved) as { questionPages: { questions: Record<string, unknown>[] }[] };
    published.questionPages[0].questions[0].text = "Business name";
    const { fake, api } = await ownApi((url) => json(200, url === PUBLISHED_URL ? published : publishedOf(saved)));
    const onPublished = vi.fn();

    const outcome = await publishStep({ api, schemeId: SCHEME_ID, saved, onPublished });

    expect(outcome).toEqual({
      state: "failed",
      message: PUBLISH_TEXT.differs,
      check: "differs",
      readBack: [{ field: "Page1 / ShopName / text", intended: "Shop name", readBack: "Business name", matches: false }],
    });
    expect(PUBLISH_TEXT.differs).toBe(
      "SchemeServe published the set, but the published set does not match the saved set. Each difference is in the table below.",
    );
    expect(onPublished).not.toHaveBeenCalled();
    expect(writes(fake)).toHaveLength(1);
  });

  it.each<[string, FetchHandler]>([
    ["a 500", () => json(500, {})],
    ["a 503", () => json(503, {})],
    ["a 404", () => json(404, {})],
    ["a 400", () => json(400, {})],
    ["a 401 after a refresh", () => json(401, {})],
    [
      "a network failure",
      () => {
        throw new TypeError("Failed to fetch");
      },
    ],
    ["a reply that is not JSON", () => new Response("not json", { status: 200 })],
  ])("gives outcome unknown for %s, says that Publish may be partial, and sends the publish once", async (_name, handler) => {
    const { fake, api } = await ownApi((url, init) => (url === PUBLISH_URL ? handler(url, init) : json(200, {})));
    const before = fake.calls.length;
    const onPublished = vi.fn();

    const outcome = await publishStep({ api, schemeId: SCHEME_ID, saved: savedSet(), onPublished });

    expect(outcome).toEqual({ state: "outcome unknown", message: PUBLISH_TEXT.unknown });
    expect(calls(fake, before).filter((call) => !call.includes("/auth/"))).toEqual([`POST ${PUBLISH_URL}`]);
    expect(onPublished).not.toHaveBeenCalled();
  });

  it("says that SchemeServe may have published part of the set when the outcome is unknown", () => {
    expect(PUBLISH_TEXT.unknown).toBe(
      "Assist did not get a clear answer from SchemeServe. SchemeServe may have published part of the set. Read the published set to see what it holds.",
    );
  });

  it("gives outcome unknown when the publish takes too long", async () => {
    const { fake, api } = await ownApi(() => {
      throw new DOMException("The operation timed out.", "TimeoutError");
    });
    const outcome = await publishStep({ api, schemeId: SCHEME_ID, saved: savedSet(), onPublished: vi.fn() });
    expect(outcome).toEqual({ state: "outcome unknown", message: PUBLISH_TEXT.timeout });
    expect(PUBLISH_TEXT.timeout).toBe(
      "SchemeServe did not answer within 2 minutes. SchemeServe may have published part of the set. Read the published set to see what it holds.",
    );
    expect(writes(fake)).toHaveLength(1);
  });

  it("gives outcome unknown when the publish call throws", async () => {
    const api = { post: vi.fn().mockRejectedValue(new Error("unexpected")), get: vi.fn() } as unknown as ApiClient;
    const outcome = await publishStep({ api, schemeId: SCHEME_ID, saved: savedSet(), onPublished: vi.fn() });
    expect(outcome).toEqual({ state: "outcome unknown", message: PUBLISH_TEXT.unknown });
    expect(api.post).toHaveBeenCalledTimes(1);
    expect(api.get).not.toHaveBeenCalled();
  });

  it.each<[string, FetchHandler]>([
    ["a 500", () => json(500, {})],
    [
      "a network failure",
      () => {
        throw new TypeError("Failed to fetch");
      },
    ],
  ])("gives outcome unknown when the read of the Published set fails with %s", async (_name, handler) => {
    const saved = savedSet();
    const { fake, api } = await ownApi((url, init) => (url === PUBLISHED_URL ? handler(url, init) : json(200, publishedOf(saved))));
    const outcome = await publishStep({ api, schemeId: SCHEME_ID, saved, onPublished: vi.fn() });
    expect(outcome).toEqual({ state: "outcome unknown", message: PUBLISH_TEXT.readFailed });
    expect(PUBLISH_TEXT.readFailed).toBe(
      "SchemeServe says that it published the set, but Assist could not read the published set to check it. Read the published set to see what it holds.",
    );
    expect(writes(fake)).toHaveLength(1);
  });

  it("gives not run and sends nothing when the client refuses the publish before the send", async () => {
    const api = { post: vi.fn().mockResolvedValue({ ok: false, kind: "read-only" }), get: vi.fn() } as unknown as ApiClient;
    const outcome = await publishStep({ api, schemeId: SCHEME_ID, saved: savedSet(), onPublished: vi.fn() });
    expect(outcome).toEqual({ state: "not run", message: PUBLISH_TEXT.notSent });
    expect(PUBLISH_TEXT.notSent).toBe("Assist did not send the publish, because this session cannot write now. Nothing was published.");
    expect(api.get).not.toHaveBeenCalled();
  });

  it("sends no call when step 1 gave no saved set", async () => {
    const { fake, api } = await ownApi(() => json(200, {}));
    const before = fake.calls.length;
    const outcome = await publishStep({ api, schemeId: SCHEME_ID, saved: undefined, onPublished: vi.fn() });
    expect(outcome).toEqual({ state: "not run", message: PUBLISH_TEXT.noSaved });
    expect(fake.calls.slice(before)).toEqual([]);
  });
});
