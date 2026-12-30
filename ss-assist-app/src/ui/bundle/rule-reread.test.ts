import { describe, expect, it } from "vitest";
import { fakeAccessToken, fakeFetch, json } from "../../../test/fake-fetch";
import { createApiClient } from "../../client/api";
import { openCookieSession } from "../../client/cookie-session";
import { readRulesById, RULE_REREAD_TEXT } from "./rule-reread";

// Slice 10 Task 7: the read by id of the target rules that the rule match names (R9). Every value is synthetic.

function core(rules: Record<number, unknown>) {
  const paths: string[] = [];
  const fake = fakeFetch(async (url, init) => {
    const { pathname } = new URL(url);
    paths.push(`${init.method ?? "GET"} ${pathname}`);
    const match = /^\/rules\/(\d+)$/.exec(pathname);
    return match && rules[Number(match[1])] !== undefined ? json(200, rules[Number(match[1])]) : json(404, {});
  });
  const opened = openCookieSession({ cookie: `ss_access=${fakeAccessToken()}`, hostname: "acme.dev.schemeserve.com" });
  if (!opened.ok) throw new Error("no session");
  return { api: createApiClient(opened.session, { fetch: fake.fetch }), paths };
}

describe("readRulesById", () => {
  it("sends one GET for each id given, and no other request", async () => {
    const { api, paths } = core({ 90001: { ruleId: 90001, schemeId: 1501 }, 90002: { ruleId: 90002, schemeId: 1501 } });
    const seen: number[] = [];
    const results = await readRulesById(api, 1501, [90002, 90001], (result) => seen.push(result.id));
    expect(paths).toEqual(["GET /rules/90002", "GET /rules/90001"]);
    expect(results.map(({ ok }) => ok)).toEqual([true, true]);
    expect(seen).toEqual([90002, 90001]);
  });

  it("refuses a rule of another scheme, a rule that is gone, and an answer of another form", async () => {
    const { api } = core({ 90001: { ruleId: 90001, schemeId: 2002 }, 90003: { id: 1 } });
    const results = await readRulesById(api, 1501, [90001, 90002, 90003]);
    expect(results).toEqual([
      { id: 90001, ok: false, reason: RULE_REREAD_TEXT.gone(90001, 1501) },
      { id: 90002, ok: false, reason: RULE_REREAD_TEXT.gone(90002, 1501) },
      { id: 90003, ok: false, reason: RULE_REREAD_TEXT.shape(90003) },
    ]);
  });
});
