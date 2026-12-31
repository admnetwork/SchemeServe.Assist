import { describe, expect, it, vi } from "vitest";
import { fakeFetch, json, tokenResponse, type FetchHandler } from "../../../test/fake-fetch";
import { validSet } from "../../../test/question-set-builder";
import { createApiClient, type ApiClient } from "../../client/api";
import { signIn } from "../../client/auth";
import type { QuestionSet } from "../../domain/question-set/types";
import { createEditLock, LOCK_TEXT, PUBLISH_TEXT, publishStep, SAVE_TEXT, saveStep, type EditLockHolder, type PendingSave } from "./save-step";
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
    accountInsurers: Promise.resolve({ status: "failed" }),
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

// A lock that sends no call. The tests of the edit lock are in "saveStep with the edit lock".
const NO_LOCK: EditLockHolder = {
  take: async () => ({ ok: true }),
  release: async () => ({ notes: [], debugNotes: [] }),
};

describe("saveStep", () => {
  it("gives outcome unknown and Load again for a 401 after a refresh, and sends the save once", async () => {
    const pending = pendingSave();
    const { fake, api } = await ownApi((url, init) => {
      if (url === SAVED_URL) return json(200, asJson(pending.base.set));
      if (url === SAVE_URL && init.method === "POST") return json(401, {});
      return json(404, {});
    });
    const onSaved = vi.fn();
    const outcome = await saveStep({ api, pending, isCurrentBase: () => true, onSaved, lock: NO_LOCK });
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
    const outcome = await saveStep({ api, pending, isCurrentBase: () => true, onSaved: vi.fn(), lock: NO_LOCK });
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
    const outcome = await saveStep({ api, pending, isCurrentBase: () => true, onSaved: vi.fn(), lock: NO_LOCK });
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
    const outcome = await saveStep({ api, pending, isCurrentBase: () => true, onSaved, lock: NO_LOCK });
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
    const outcome = await saveStep({ api, pending, isCurrentBase: () => true, onSaved: vi.fn(), lock: NO_LOCK });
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
    const outcome = await saveStep({ api, pending, isCurrentBase: () => false, onSaved: vi.fn(), lock: NO_LOCK });
    expect(outcome).toEqual({ state: "not run", message: SAVE_TEXT.olderBase });
    expect(fake.calls.slice(before)).toEqual([]);
  });
});

// The edit lock of the question set editor. Plan: docs/specs/done/slice-2-scheme-edit-plan.md, Task 21.
// Contract: docs/core-contract-questions.md, question 47. All values are synthetic.
describe("saveStep with the edit lock", () => {
  const TAKE_URL = `${DEV}/interfaceaccess/access`;
  const ACCESS_ID = "cXVlc3Rpb24tc2V0LWVkaXRvcl81NV80Mg==";
  const RELEASE_URL = `${DEV}/interfaceaccess/access/${ACCESS_ID}:release`;
  const NOW = Date.parse("2026-11-26T10:00:00Z");
  const EXPIRY = "2026-11-26T10:04:30+00:00";

  function lockBody() {
    return { accessId: ACCESS_ID, interfaceName: "question-set-editor", objectId: SCHEME_ID, ownerId: 42, interfaceAccessExpiry: EXPIRY };
  }

  // The SchemeServe calls after the sign-in, as method and URL.
  function calls(fake: { calls: { url: string; init: RequestInit }[] }): string[] {
    return fake.calls.filter((call) => !call.url.includes("/auth/")).map((call) => `${call.init.method ?? "GET"} ${call.url}`);
  }

  // A server that answers the lock routes with the given handlers, and the saved read and the save as Core does.
  async function lockServer(pending: PendingSave, take: FetchHandler, release: FetchHandler = () => new Response(null, { status: 202 })) {
    return ownApi((url, init) => {
      if (url === TAKE_URL) return take(url, init);
      if (url === RELEASE_URL) return release(url, init);
      if (url === SAVED_URL) return json(200, asJson(pending.base.set));
      if (url === SAVE_URL) {
        const back = JSON.parse(String(init.body)) as Record<string, unknown>;
        delete back.questionSetId;
        return json(200, back);
      }
      return json(404, {});
    });
  }

  it("takes the lock first, then reads the saved set, then saves, and the release lets the lock go", async () => {
    const pending = pendingSave();
    const { fake, api } = await lockServer(pending, () => json(200, lockBody()));
    const lock = createEditLock(api, { schemeId: SCHEME_ID, userId: 42 }, () => NOW);
    const outcome = await saveStep({ api, pending, isCurrentBase: () => true, onSaved: vi.fn(), lock });
    expect(outcome.state).toBe("done");
    expect(calls(fake)).toEqual([`POST ${TAKE_URL}`, `GET ${SAVED_URL}`, `POST ${SAVE_URL}`]);
    const take = fake.calls.find((call) => call.url === TAKE_URL);
    expect(JSON.parse(String(take?.init.body))).toEqual({ interfaceName: "question-set-editor", objectId: SCHEME_ID });

    const notes = await lock.release();
    expect(calls(fake)).toEqual([`POST ${TAKE_URL}`, `GET ${SAVED_URL}`, `POST ${SAVE_URL}`, `POST ${RELEASE_URL}`]);
    expect(notes.notes).toEqual([]);
    expect(notes.debugNotes).toEqual([LOCK_TEXT.debugTaken(EXPIRY), LOCK_TEXT.debugReleased]);
  });

  it("sends the release once when the runner calls it twice", async () => {
    const pending = pendingSave();
    const { fake, api } = await lockServer(pending, () => json(200, lockBody()));
    const lock = createEditLock(api, { schemeId: SCHEME_ID, userId: 42 }, () => NOW);
    await saveStep({ api, pending, isCurrentBase: () => true, onSaved: vi.fn(), lock });
    await lock.release();
    await lock.release();
    expect(fake.calls.filter((call) => call.url === RELEASE_URL)).toHaveLength(1);
  });

  it("stops before any other call on 423, and says that another user is editing the scheme", async () => {
    const pending = pendingSave();
    const { fake, api } = await lockServer(pending, () => json(423, { ...lockBody(), ownerId: 77 }));
    const lock = createEditLock(api, { schemeId: SCHEME_ID, userId: 42 }, () => NOW);
    const outcome = await saveStep({ api, pending, isCurrentBase: () => true, onSaved: vi.fn(), lock });
    expect(outcome).toEqual({ state: "not run", message: LOCK_TEXT.held });
    expect(LOCK_TEXT.held).toBe(
      "Another user has this scheme open in the SchemeServe question set editor, or had it open recently. Try again later.",
    );
    expect(LOCK_TEXT.held).not.toContain("77");
    expect(calls(fake)).toEqual([`POST ${TAKE_URL}`]);

    const notes = await lock.release();
    expect(calls(fake)).toEqual([`POST ${TAKE_URL}`]);
    expect(notes).toEqual({ notes: [], debugNotes: [LOCK_TEXT.debugHeld] });
  });

  it.each<[string, FetchHandler, string, string[]]>([
    ["a 500", () => json(500, {}), `${LOCK_TEXT.failed} ${LOCK_TEXT.mayStay}`, ["http", "500"]],
    ["a 403", () => json(403, {}), LOCK_TEXT.forbidden, ["http", "403"]],
    ["a 404", () => json(404, {}), LOCK_TEXT.failed, ["http", "404"]],
    ["a body with no lock id", () => json(200, { ...lockBody(), accessId: undefined }), `${LOCK_TEXT.failed} ${LOCK_TEXT.mayStay}`, ["bad-reply"]],
    [
      "a timeout",
      () => {
        throw new DOMException("The operation timed out.", "TimeoutError");
      },
      `${LOCK_TEXT.timeout} ${LOCK_TEXT.mayStay}`,
      ["timeout"],
    ],
    [
      "a network failure",
      () => {
        throw new TypeError("Failed to fetch");
      },
      `${LOCK_TEXT.failed} ${LOCK_TEXT.mayStay}`,
      ["network"],
    ],
  ])("stops before any write after %s of the take", async (_name, take, message, detail) => {
    const pending = pendingSave();
    const { fake, api } = await lockServer(pending, take);
    const lock = createEditLock(api, { schemeId: SCHEME_ID, userId: 42 }, () => NOW);
    const outcome = await saveStep({ api, pending, isCurrentBase: () => true, onSaved: vi.fn(), lock });
    expect(outcome).toEqual({ state: "not run", message });
    expect(calls(fake)).toEqual([`POST ${TAKE_URL}`]);
    const notes = await lock.release();
    expect(calls(fake)).toEqual([`POST ${TAKE_URL}`]);
    expect(notes.notes).toEqual([]);
    for (const part of detail) expect(notes.debugNotes.join(" ")).toContain(part);
  });

  it.each<[string, FetchHandler, boolean]>([
    ["a timeout", () => {
      throw new DOMException("The operation timed out.", "TimeoutError");
    }, true],
    ["a 500", () => json(500, {}), true],
    ["a 403", () => json(403, {}), false],
  ])("says in Debug whether a lock may exist with no id after %s", async (_name, take, mayExist) => {
    const pending = pendingSave();
    const { api } = await lockServer(pending, take);
    const lock = createEditLock(api, { schemeId: SCHEME_ID, userId: 42 }, () => NOW);
    await saveStep({ api, pending, isCurrentBase: () => true, onSaved: vi.fn(), lock });
    const notes = await lock.release();
    expect(notes.debugNotes.includes(LOCK_TEXT.debugNoId)).toBe(mayExist);
  });

  it("gives the plain texts with no repeated sentence, and a text for a missing permission", () => {
    expect(LOCK_TEXT.failed).toBe("Assist could not take the edit lock of the scheme in SchemeServe. Nothing was saved.");
    expect(LOCK_TEXT.timeout).toBe("SchemeServe did not answer the request for the edit lock within 2 minutes. Nothing was saved.");
    expect(LOCK_TEXT.mayStay).toBe("SchemeServe may have given you the edit lock. If so, the lock stays until it ends by itself.");
    expect(LOCK_TEXT.forbidden).toBe(
      "You do not have permission to use the edit lock of the question set editor in SchemeServe. Nothing was saved. An administrator can give you this permission.",
    );
    expect(LOCK_TEXT.debugNone).toContain("no lock is set up");
    expect(LOCK_TEXT.debugNone).toContain("could not delete an expired lock");
    expect(LOCK_TEXT.debugTaken()).toContain("another user can open the scheme");
  });

  it("sends no release for a lock id of another scheme or user, and gives the plain note", async () => {
    const pending = pendingSave();
    const { fake, api } = await lockServer(pending, () => json(200, { ...lockBody(), accessId: btoa("question-set-editor_55_43") }));
    const lock = createEditLock(api, { schemeId: SCHEME_ID, userId: 42 }, () => NOW);
    const outcome = await saveStep({ api, pending, isCurrentBase: () => true, onSaved: vi.fn(), lock });
    expect(outcome.state).toBe("done");
    const notes = await lock.release();
    expect(notes.notes).toEqual([LOCK_TEXT.notReleased(5)]);
    expect(fake.calls.filter((call) => call.url.includes(":release"))).toEqual([]);
  });

  it("sends the take once after a 401 and a refresh, and saves nothing", async () => {
    const pending = pendingSave();
    const { fake, api } = await lockServer(pending, () => json(401, {}));
    const lock = createEditLock(api, { schemeId: SCHEME_ID, userId: 42 }, () => NOW);
    const outcome = await saveStep({ api, pending, isCurrentBase: () => true, onSaved: vi.fn(), lock });
    expect(outcome).toEqual({ state: "not run", message: LOCK_TEXT.failed });
    expect(calls(fake)).toEqual([`POST ${TAKE_URL}`]);
  });

  it("goes on when no lock is set up, records that no lock applied, and sends no release", async () => {
    const pending = pendingSave();
    const { fake, api } = await lockServer(pending, () => new Response(null, { status: 200 }));
    const lock = createEditLock(api, { schemeId: SCHEME_ID, userId: 42 }, () => NOW);
    const outcome = await saveStep({ api, pending, isCurrentBase: () => true, onSaved: vi.fn(), lock });
    expect(outcome.state).toBe("done");
    const notes = await lock.release();
    expect(calls(fake)).toEqual([`POST ${TAKE_URL}`, `GET ${SAVED_URL}`, `POST ${SAVE_URL}`]);
    expect(notes).toEqual({ notes: [], debugNotes: [LOCK_TEXT.debugNone] });
  });

  it("takes no lock for a proposal from an older base, or for a base with an unknown field", async () => {
    const pending = pendingSave();
    const { fake, api } = await lockServer(pending, () => json(200, lockBody()));
    const lock = createEditLock(api, { schemeId: SCHEME_ID, userId: 42 }, () => NOW);
    await saveStep({ api, pending, isCurrentBase: () => false, onSaved: vi.fn(), lock });
    pending.base = { ...pending.base, unknownFields: ["$.futureField"] };
    await saveStep({ api, pending, isCurrentBase: () => true, onSaved: vi.fn(), lock });
    expect(await lock.release()).toEqual({ notes: [], debugNotes: [] });
    expect(calls(fake)).toEqual([]);
  });

  it.each<[string, FetchHandler]>([
    ["a 404", () => json(404, {})],
    ["a 500", () => json(500, {})],
    [
      "a timeout",
      () => {
        throw new DOMException("The operation timed out.", "TimeoutError");
      },
    ],
  ])("gives a plain note with the minutes left after %s of the release", async (_name, release) => {
    const pending = pendingSave();
    const { api } = await lockServer(pending, () => json(200, lockBody()), release);
    const lock = createEditLock(api, { schemeId: SCHEME_ID, userId: 42 }, () => NOW);
    await saveStep({ api, pending, isCurrentBase: () => true, onSaved: vi.fn(), lock });
    const notes = await lock.release();
    // 4 minutes and 30 seconds are left, so the note says 5 minutes.
    expect(notes.notes).toEqual([LOCK_TEXT.notReleased(5)]);
    expect(LOCK_TEXT.notReleased(5)).toBe("Assist could not release the edit lock. It ends by itself after 5 minutes.");
    expect(LOCK_TEXT.notReleased(1)).toBe("Assist could not release the edit lock. It ends by itself after 1 minute.");
  });

  it.each<[string, unknown]>([
    ["no expiry", { ...lockBody(), interfaceAccessExpiry: undefined }],
    ["an expiry that is not a date", { ...lockBody(), interfaceAccessExpiry: "soon" }],
    ["an expiry in the past", { ...lockBody(), interfaceAccessExpiry: "2026-11-26T09:00:00+00:00" }],
  ])("gives the plain note with no minutes for a lock with %s", async (_name, body) => {
    const pending = pendingSave();
    const { api } = await lockServer(pending, () => json(200, body), () => json(404, {}));
    const lock = createEditLock(api, { schemeId: SCHEME_ID, userId: 42 }, () => NOW);
    await saveStep({ api, pending, isCurrentBase: () => true, onSaved: vi.fn(), lock });
    const notes = await lock.release();
    expect(notes.notes).toEqual([LOCK_TEXT.notReleased()]);
    expect(LOCK_TEXT.notReleased()).toBe("Assist could not release the edit lock. It ends by itself after the time that SchemeServe sets.");
  });

  it("gives the plain note and sends no release for a lock id that the route cannot hold", async () => {
    const pending = pendingSave();
    const { fake, api } = await lockServer(pending, () => json(200, { ...lockBody(), accessId: "ab/c" }));
    const lock = createEditLock(api, { schemeId: SCHEME_ID, userId: 42 }, () => NOW);
    const outcome = await saveStep({ api, pending, isCurrentBase: () => true, onSaved: vi.fn(), lock });
    expect(outcome.state).toBe("done");
    const notes = await lock.release();
    expect(notes.notes).toEqual([LOCK_TEXT.notReleased(5)]);
    expect(fake.calls.filter((call) => call.url.includes(":release"))).toEqual([]);
  });

  it("releases the lock after a 400 of the save, and after a save with an unknown outcome", async () => {
    for (const answer of [() => json(400, { errors: { ShopName: ["Not valid."] } }), () => json(500, {})]) {
      const pending = pendingSave();
      const { fake, api } = await ownApi((url) => {
        if (url === TAKE_URL) return json(200, lockBody());
        if (url === RELEASE_URL) return new Response(null, { status: 202 });
        if (url === SAVED_URL) return json(200, asJson(pending.base.set));
        return answer();
      });
      const lock = createEditLock(api, { schemeId: SCHEME_ID, userId: 42 }, () => NOW);
      const outcome = await saveStep({ api, pending, isCurrentBase: () => true, onSaved: vi.fn(), lock });
      expect(["failed", "outcome unknown"]).toContain(outcome.state);
      await lock.release();
      expect(calls(fake)).toEqual([`POST ${TAKE_URL}`, `GET ${SAVED_URL}`, `POST ${SAVE_URL}`, `POST ${RELEASE_URL}`]);
    }
  });

  it("keeps the step outcome when the release throws", async () => {
    const pending = pendingSave();
    const { api } = await lockServer(pending, () => json(200, lockBody()), () => {
      throw new Error("boom");
    });
    const lock = createEditLock(api, { schemeId: SCHEME_ID, userId: 42 }, () => NOW);
    const outcome = await saveStep({ api, pending, isCurrentBase: () => true, onSaved: vi.fn(), lock });
    expect(outcome.state).toBe("done");
    const notes = await lock.release();
    expect(notes.notes).toEqual([LOCK_TEXT.notReleased(5)]);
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
