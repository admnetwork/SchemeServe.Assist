// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { callFor, dataOf, rawRule, THATCH, validSet, NO_VIEWS } from "../../../test/chat-reads";
import { fakeAccessToken, fakeFetch, json, type FetchHandler } from "../../../test/fake-fetch";
import { createApiClient } from "../../client/api";
import { openCookieSession } from "../../client/cookie-session";
import { runCall } from "../../domain/chat/registry";
import type { ChatState } from "../../domain/chat/tool";
import { chatPorts, newReadStore } from "./chat-ports";

// The real reads of the chat tools on a fake SchemeServe. All data is made up.

const DEV = "https://api.dev.schemeserve.com";
const views = NO_VIEWS;
const page = (items: unknown[]) => ({ skip: 0, size: 100, sortBy: null, sortDirection: "ASC", totalItemCount: items.length, items });

function publishedSet() {
  const set = validSet() as { questionPages: { questions: { formName: string; text: string }[] }[] };
  const [shop] = set.questionPages[0].questions;
  set.questionPages[0].questions.push({ ...shop, formName: "RoofType", text: "<b>What is the roof made of?</b>" });
  return set;
}

function setup(extra: Record<string, FetchHandler> = {}, isCurrent = () => true) {
  const table: Record<string, FetchHandler> = {
    "/schemes/40001": () => json(200, { schemeId: 40001, name: "Synthetic homes", insurers: [41], masterAccountId: 7 }),
    "/insurers/41": () => json(200, { insurerId: 41, name: "Synthetic Mutual" }),
    "/rules/": () => json(200, [THATCH]),
    "/questionsets/scheme/40001/published": () => json(200, publishedSet()),
    "/questionsets/scheme/40001/saved": () => json(200, validSet()),
    "/endorsements/": () => json(200, page([])),
    "/documenttemplates/": () => json(200, page([])),
    ...extra,
  };
  const fake = fakeFetch((url, init) => (table[new URL(url).pathname] ?? table[`${new URL(url).pathname}/`] ?? (() => json(404, {})))(url, init));
  const opened = openCookieSession({ cookie: `ss_access=${fakeAccessToken()}`, hostname: "acme.dev.schemeserve.com" });
  if (!opened.ok) throw new Error("no session");
  const { session } = opened;
  const client = createApiClient(session, { fetch: fake.fetch });
  const state: { openId: number } = { openId: 1 };
  const chatState = (): ChatState => ({ environment: "dev", scheme: { schemeId: 40001, name: "Synthetic homes", version: "saved" }, openId: state.openId });
  const ports = chatPorts({ client, session, store: newReadStore(), state: chatState, views, isCurrent });
  const run = (name: string, args: unknown = {}) => runCall(callFor(name, args), chatState(), ports);
  const ruleReads = () => fake.calls.filter(({ url }) => /\/rules\/?\?/.test(url)).length;
  return { fake, client, state, run, ruleReads };
}

describe("the reads of the chat tools", () => {
  it("answers why the scheme refers a thatched roof, with the question text of the Published set", async () => {
    const { run, fake } = setup();
    const outcome = await run("read_rules");
    expect(outcome.state).toBe("done");
    expect(dataOf<{ rules: unknown[] }>(outcome.text).rules).toEqual([
      expect.objectContaining({ id: 5010, summary: "Refers when the answer to “What is the roof made of?” is Thatched" }),
    ]);
    for (const { url, init } of fake.calls) {
      expect(init.method).toBe("GET");
      expect(new URL(url).origin).toBe(DEV);
    }
  });

  it("finds the rule from the words of the person, and uses the reads of the search for the rule", async () => {
    const { run, fake, ruleReads } = setup({ "/ratings/": () => json(200, page([])) });
    const found = await run("search_scheme", { text: "thatch" });
    expect(found.line).toBe("Found 1 match in 6 sources, and 2 were not searched in full");
    const [hit] = dataOf<{ hits: { source: string; id: number }[] }>(found.text).hits;
    expect(hit).toMatchObject({ source: "rules", id: 5010 });
    const before = fake.calls.length;
    const rule = await run("read_rules", { ruleId: hit.id });
    expect(rule.text).toContain("The answer to “What is the roof made of?” is Thatched");
    expect(rule.text).toContain("Made-up reason: roof construction");
    expect(fake.calls).toHaveLength(before);
    expect(ruleReads()).toBe(1);
  });

  it("shows the test value of a question about passwords when the Published set proves that it is a choice", async () => {
    const set = publishedSet();
    const [shop] = set.questionPages[0].questions;
    set.questionPages[0].questions.push(Object.assign({}, shop, { formName: "PasswordPolicy", controlType: "YesNo" }), Object.assign({}, shop, { formName: "AdminPassword", controlType: "Text" }));
    const rule = (id: number, QuestionName: string) => rawRule(id, [{ type: "Get Answer", values: { QuestionName }, testValue: "synthetic-value" }], [{ type: "Refer" }]);
    const { run } = setup({ "/questionsets/scheme/40001/published": () => json(200, set), "/rules/": () => json(200, [rule(1, "PasswordPolicy"), rule(2, "AdminPassword")]) });
    expect((await run("read_rules", { ruleId: 1 })).text).toContain("synthetic-value");
    const held = await run("read_rules", { ruleId: 2 });
    expect(held.text).not.toContain("synthetic-value");
    expect(held.text).toContain("AdminPassword");
  });

  it("sends nothing after the turn ended", async () => {
    const { run, fake } = setup({}, () => false);
    expect(await run("read_rules")).toMatchObject({ state: "failed", failure: { kind: "stopped" } });
    expect(fake.calls).toEqual([]);
  });

  it("gives the kind and the status of a rules read that failed", async () => {
    const { run } = setup({ "/rules/": () => json(403, {}) });
    expect(await run("read_rules")).toMatchObject({ state: "failed", failure: { kind: "http", status: 403 } });
  });

  it.each(["/rules/", "/schemes/40001", "/insurers/41"])("ends with the session when %s gets 401", async (path) => {
    const { run } = setup({ [path]: () => json(401, {}) });
    expect(await run("read_rules")).toMatchObject({ state: "failed", failure: { kind: "session-ended" } });
  });

  it("reads the rules with no insurer list when it cannot read the scheme record, and says so", async () => {
    const { run } = setup({ "/schemes/40001": () => json(500, {}) });
    const outcome = await run("read_rules");
    expect(outcome.state).toBe("done");
    expect(outcome.text).toContain("Insurers of the scheme not read");
  });
});

// SchemeServe hides the endorsements of another account (slice 13 Task 15). The session has the account 7.
describe("the check missing-reference", () => {
  const rule = rawRule(5011, [{ type: "Always Run" }], [{ type: "Include Endorsement", values: { EndorsementValue: "SYN77" } }]);
  const outcomeOf = async (record: object) => {
    const { run } = setup({ "/rules/": () => json(200, [rule]), "/schemes/40001": () => json(200, { schemeId: 40001, name: "Synthetic homes", insurers: [41], ...record }) });
    return dataOf<{ checks: { state: string; findingCount: number }[] }>((await run("read_checks", { checkId: "missing-reference" })).text).checks[0];
  };

  it("warns for a scheme of the account of the session", async () => {
    expect(await outcomeOf({ masterAccountId: 7 })).toMatchObject({ findingCount: 1 });
  });

  it.each([{ masterAccountId: 8 }, {}])("gives no false warning for %j", async (record) => {
    expect(await outcomeOf(record)).toMatchObject({ findingCount: 0, reason: expect.stringContaining("SchemeServe can hide the endorsements") });
  });
});

// Slice 13 Task 28.
it("does not give the notes lookup of a scheme to the model", async () => {
  const { fake, client } = setup({ "/datalookups/": () => json(200, page([{ dataLookupId: 1, displayName: "Vehicle makes" }, { dataLookupId: 2, displayName: "Assist notes - scheme 40001" }])) });
  const opened = openCookieSession({ cookie: `ss_access=${fakeAccessToken()}`, hostname: "acme.dev.schemeserve.com" });
  if (!opened.ok) throw new Error("no session");
  const ports = chatPorts({ client, session: opened.session, store: newReadStore(), state: () => ({ environment: "dev", scheme: undefined, openId: 1 }), views, isCurrent: () => true });
  expect(await ports.reads.listLookups()).toMatchObject({ ok: true, data: [{ dataLookupId: 1, displayName: "Vehicle makes" }] });
  expect(fake.calls).toHaveLength(1);
});

describe("the reuse of a read in one turn", () => {
  it("reads the rules once for three calls", async () => {
    const { run, ruleReads, fake } = setup();
    await run("read_rules");
    const { length } = fake.calls;
    await run("read_rules", { ruleId: 5010 });
    expect(fake.calls).toHaveLength(length);
    await run("read_checks");
    expect(ruleReads()).toBe(1);
  });

  it("reads again after a new open of the same scheme", async () => {
    const { run, ruleReads, state } = setup();
    await run("read_rules");
    state.openId += 1;
    await run("read_rules", { ruleId: 5010 });
    expect(ruleReads()).toBe(2);
  });

  it("reads again after a write of any client of the session, also a write that failed", async () => {
    const { run, ruleReads, client } = setup();
    await run("read_rules");
    await client.patch("/rules/5010", []);
    await run("read_rules", { ruleId: 5010 });
    expect(ruleReads()).toBe(2);
  });

  it("does not keep a read when a write ended while it ran", async () => {
    let answer = () => {};
    const { run, ruleReads, client } = setup({
      "/rules/5010": () => new Promise<Response>((resolve) => (answer = () => resolve(json(200, {})))),
    });
    const write = client.patch("/rules/5010", []);
    const read = run("read_rules");
    answer();
    await write;
    await read;
    await run("read_rules");
    expect(ruleReads()).toBe(2);
  });

  it("does not keep a read that failed", async () => {
    let status = 500;
    const { run, ruleReads } = setup({ "/rules/": () => (status === 500 ? json(500, {}) : json(200, [THATCH])) });
    expect((await run("read_rules")).state).toBe("failed");
    status = 200;
    expect((await run("read_rules")).state).toBe("done");
    expect(ruleReads()).toBe(2);
  });
});

// Slice 13 Task 22.
it("gives the session log after a failed read, with the status and what the person can do", async () => {
  const { run } = setup({ "/rules/": () => json(500, { message: "Made-up server text" }) });
  expect((await run("read_rules")).state).toBe("failed");
  const outcome = await run("read_session_log");
  expect(outcome.state).toBe("done");
  expect(outcome.text).toMatch(/read, sent, GET \/rules, status 500, \d+ ms, error http\. Next: SchemeServe had a fault\./);
  expect(outcome.text).not.toContain("Made-up server text");
});

it("does not give a row of the notes lookup to the model when it asks for the id", async () => {
  const table = (id: number, displayName: string) => () => json(200, { dataLookupId: id, displayName, columns: [{ position: 1, name: "Item", dataType: "VarChar" }], rows: [{ rowNumber: 1, items: ["Made-up reason"] }], rowCount: 1 });
  const { run } = setup({ "/datalookups/71": table(71, "Assist notes - scheme 410"), "/datalookups/72": table(72, "Vehicle makes"), "/datalookups/": () => json(200, page([{ dataLookupId: 72, displayName: "Vehicle makes" }])) });
  const refused = await run("read_lookups", { lookupId: 71 });
  expect(refused.state).toBe("refused");
  expect(JSON.stringify(refused)).not.toContain("Made-up reason");
  const given = await run("read_lookups", { lookupId: 72 });
  expect(given.state).toBe("done");
  expect(given.text).toContain("Made-up reason");
});
