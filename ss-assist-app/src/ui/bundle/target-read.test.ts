import { describe, expect, it } from "vitest";
import { fakeAccessToken, fakeFetch, json } from "../../../test/fake-fetch";
import { OFFSET } from "../../../test/import-plan";
import { column, question, setWithPages } from "../../../test/question-set-builder";
import { createApiClient } from "../../client/api";
import { openCookieSession } from "../../client/cookie-session";
import { readTargetScheme, TARGET_READ_TEXT } from "./target-read";

// Slice 10 Task 4: the read of an existing target scheme. Each read is a GET. A fake Core on dev holds scheme 1501.
// Every value is synthetic.

const SCHEME = 501 + OFFSET;

type Answers = Partial<Record<"scheme" | "published" | "saved" | "riskGroups" | "rules" | "endorsements" | "templates", Response>>;

function core(answers: Answers = {}) {
  const page = (items: unknown[]) => json(200, { skip: 0, size: 100, totalItemCount: items.length, items });
  const set = setWithPages([question("Town", "Text", [column("Code")]), question("Zone")]);
  const fake = fakeFetch(async (url, init) => {
    const { pathname } = new URL(url);
    if ((init.method ?? "GET") !== "GET") return json(405, {});
    if (pathname === `/schemes/${SCHEME}`) return answers.scheme ?? json(200, { schemeId: SCHEME, name: "Synth Home Dev", insurers: [1007, 1050] });
    if (pathname === `/questionsets/scheme/${SCHEME}/published`) return answers.published ?? json(200, set);
    if (pathname === `/questionsets/scheme/${SCHEME}/saved`) return answers.saved ?? json(200, setWithPages([question("Town"), question("Extra")]));
    if (pathname === `/riskgroups/scheme/${SCHEME}`) return answers.riskGroups ?? json(200, [{ riskGroupId: 1011, schemeId: SCHEME, name: "Buildings", defaultInsurer: 0 }]);
    if (pathname === "/rules/") return answers.rules ?? json(200, [{ ruleId: 90001, schemeId: SCHEME, insurerId: 1007, conditions: [], actions: [] }]);
    if (pathname === "/endorsements/") return answers.endorsements ?? page([{ endorsementLibId: 2001, schemeId: SCHEME, insurerId: 1007, identifier: "END1", title: "Flood", body: "<p>x</p>", type: "Conditions" }]);
    if (pathname === "/documenttemplates/") return answers.templates ?? page([{ documentTemplateId: 3001, name: "Schedule", insurerId: 1007 }]);
    return json(404, {});
  });
  const opened = openCookieSession({ cookie: `ss_access=${fakeAccessToken()}`, hostname: "acme.dev.schemeserve.com" });
  if (!opened.ok) throw new Error("no session");
  return { api: createApiClient(opened.session, { fetch: fake.fetch }), fake };
}

describe("readTargetScheme", () => {
  it("reads the insurers, both question sets, the risk groups, the rules by the list route, the endorsements, and the templates", async () => {
    const { api, fake } = core();
    const read = await readTargetScheme(api, SCHEME);
    if (!read.ok) throw new Error(read.reason);
    expect(read.target).toEqual({
      schemeId: SCHEME,
      name: "Synth Home Dev",
      insurers: [1007, 1050],
      published: ["Town", "Town_Code", "Zone"],
      saved: ["Town", "Extra"],
      riskGroups: [{ id: 1011, name: "Buildings" }],
      rules: [{ id: 90001, rule: { ruleId: 90001, schemeId: SCHEME, insurerId: 1007, conditions: [], actions: [] } }],
      endorsements: [{ id: 2001, identifier: "END1", insurerId: 1007, title: "Flood", body: "<p>x</p>", type: "Conditions" }],
      templates: [{ id: 3001, name: "Schedule", insurerId: 1007 }],
    });
    expect(fake.calls.every(({ init }) => (init.method ?? "GET") === "GET")).toBe(true);
    // The rules come from the list route, in one call (R9: the read by id comes in Task 7, for the matched rules only).
    expect(fake.calls.filter(({ url }) => new URL(url).pathname.startsWith("/rules"))).toHaveLength(1);
    expect(read.sources.map(({ id }) => id)).toEqual(["target-scheme", "target-published", "target-saved", "target-risk-groups", "target-rules", "target-endorsements", "target-templates"]);
  });

  it("gives no published set for a scheme that was never published", async () => {
    const { api } = core({ published: json(404, {}) });
    const read = await readTargetScheme(api, SCHEME);
    if (!read.ok) throw new Error(read.reason);
    expect(read.target.published).toBeNull();
  });

  it("marks the scheme gone when the target has no such scheme", async () => {
    const { api } = core({ scheme: json(404, {}) });
    const read = await readTargetScheme(api, SCHEME);
    expect(read).toMatchObject({ ok: false, gone: true });
    if (!read.ok) expect(read.reason).toContain(TARGET_READ_TEXT.failed(SCHEME, "the scheme"));
  });

  it("fails the whole read when one part cannot be read, and names the part", async () => {
    const { api } = core({ rules: json(500, {}) });
    const read = await readTargetScheme(api, SCHEME);
    expect(read).toMatchObject({ ok: false, gone: false });
    if (!read.ok) expect(read.reason).toContain(TARGET_READ_TEXT.failed(SCHEME, "the rules"));
  });

  it("fails the read when the published set does not parse", async () => {
    const { api } = core({ published: json(200, { questionPages: "x" }) });
    const read = await readTargetScheme(api, SCHEME);
    expect(read.ok).toBe(false);
  });
});
