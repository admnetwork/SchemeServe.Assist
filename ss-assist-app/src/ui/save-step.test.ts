import { describe, expect, it, vi } from "vitest";
import { fakeFetch, json, tokenResponse, type FetchHandler } from "../../test/fake-fetch";
import { validSet } from "../../test/question-set-builder";
import { createApiClient } from "../client/api";
import { signIn } from "../client/auth";
import type { QuestionSet } from "../domain/question-set/types";
import { SAVE_TEXT, saveStep, type PendingSave } from "./save-step";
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
      return json(200, JSON.parse(String(init.body)));
    });
    const onSaved = vi.fn();
    const outcome = await saveStep({ api, pending, isCurrentBase: () => true, onSaved });
    expect(outcome.state).toBe("done");
    expect(onSaved).toHaveBeenCalledWith(pending.newSet, asJson(pending.newSet));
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
