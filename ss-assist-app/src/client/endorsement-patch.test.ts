import { describe, expect, it } from "vitest";
import { fakeFetch, header, json, type FetchHandler } from "../../test/fake-fetch";
import { createApiClient } from "./api";
import { patchEndorsement, type EndorsementPatchOp } from "./library";
import { openSession, StaleSessionError, type Session } from "./session";
import { bindToken } from "./token-access";

// Slice 10 Task 9: PATCH /endorsements/{id}, the update of a matched endorsement. Every value is synthetic.

type Env = "dev" | "labs" | "beta" | "live";

function makeSession(environment: Env): Session {
  // On live, only the own login is read-only (session.ts, openSession).
  const state = openSession({ mode: environment === "live" ? "own" : "cookie", environment, accountId: 7, userId: 42 });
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

function client(handler: FetchHandler, environment: Env = "dev") {
  const fake = fakeFetch(handler);
  const api = createApiClient(makeSession(environment), { fetch: fake.fetch });
  return { api, fake };
}

const OPS: EndorsementPatchOp[] = [
  { op: "replace", path: "/title", value: "Synth title" },
  { op: "replace", path: "/body", value: "Synth body" },
  { op: "replace", path: "/type", value: "Conditions" },
];

describe("patchEndorsement", () => {
  it.each(["dev", "labs", "beta"] as const)("sends PATCH with the JSON Patch body as application/json on %s", async (env) => {
    const { api, fake } = client(() => json(200, { endorsementLibId: 21001, title: "Synth title" }), env);
    const result = await patchEndorsement(api, 21001, OPS);
    expect(result.ok).toBe(true);
    expect(fake.calls).toHaveLength(1);
    const { url, init } = fake.calls[0];
    expect(init.method).toBe("PATCH");
    expect(new URL(url).pathname).toBe("/endorsements/21001");
    expect(header(init, "content-type")).toBe("application/json");
    expect(JSON.parse(String(init.body))).toEqual(OPS);
  });

  it("sends no call on live with the own login", async () => {
    const { api, fake } = client(() => json(200, {}), "live");
    const result = await patchEndorsement(api, 21001, OPS);
    expect(result).toMatchObject({ ok: false, kind: "read-only" });
    expect(fake.calls).toEqual([]);
  });

  it.each<[string, EndorsementPatchOp[]]>([
    ["identifier", [{ op: "replace", path: "/identifier" as "/title", value: "X" }]],
    ["insurerId", [{ op: "replace", path: "/insurerId" as "/title", value: "1" }]],
    ["schemeId", [{ op: "replace", path: "/schemeId" as "/title", value: "1" }]],
    ["an add", [{ op: "add" as "replace", path: "/title", value: "X" }]],
    ["no operation", []],
  ])("sends nothing for a patch with %s", async (_name, ops) => {
    const { api, fake } = client(() => json(200, {}));
    const result = await patchEndorsement(api, 21001, ops);
    expect(result).toMatchObject({ ok: false, kind: "bad-path" });
    expect(fake.calls).toEqual([]);
  });

  it("sends nothing for an id that is not an id", async () => {
    const { api, fake } = client(() => json(200, {}));
    expect(await patchEndorsement(api, 0, OPS)).toMatchObject({ ok: false, kind: "bad-path" });
    expect(fake.calls).toEqual([]);
  });

  it.each([400, 415])("gives the status and the body text of a %d", async (status) => {
    const { api } = client(() => json(status, { title: "Unsupported Media Type" }));
    const result = await patchEndorsement(api, 21001, OPS);
    expect(result).toMatchObject({ ok: false, kind: "http", status });
    expect(result.ok === false && "body" in result ? result.body : undefined).toContain("Unsupported Media Type");
  });
});
