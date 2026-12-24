import { describe, expect, it } from "vitest";
import validRaw from "../../../test/fixtures/question-sets/valid.json?raw";
import type { ApiClient, ApiResult } from "../../client/api";
import { openSession } from "../../client/session";
import type { OpenSchemeRef } from "../useLoop";
import { DOCUMENT_TEMPLATES_SOURCE_ID, ENDORSEMENT_LIBRARY_SOURCE_ID, INSURERS_SOURCE_ID, loadRules } from "./useRules";

// The check sources of the rules view: the endorsement library, the document templates, the insurer ids of the
// scheme, and the name index of the Published set. Synthetic data only.
// The fake client answers each GET by its route, the path before the query. createApiClient has its own tests.

const SCHEME_ID = 900;
const SCHEME: OpenSchemeRef = { schemeId: SCHEME_ID, name: "Synthetic Scheme", insurerIds: [41], openId: "open-1" };
const IDENTITY = openSession({ mode: "cookie", environment: "dev", accountId: 7, userId: 42 }).identity;

function page(items: unknown[], totalItemCount = items.length) {
  return { skip: 0, size: 100, sortBy: null, sortDirection: "ASC", totalItemCount, items };
}

const ENDORSEMENTS = [
  { endorsementLibId: 1, schemeId: SCHEME_ID, insurerId: 0, title: "T", body: "B", type: "Conditions", identifier: "SYN01A" },
  { endorsementLibId: 2, schemeId: SCHEME_ID, insurerId: 0, title: "T", body: "B", type: "Conditions", identifier: "SYN01M" },
];
const TEMPLATES = [{ documentTemplateId: 1, type: "Docx", name: "Synthetic Schedule", schemeId: SCHEME_ID, insurerId: 41, history: 1 }];

type Answer = () => ApiResult;

function ok(data: unknown): ApiResult {
  return { ok: true, status: 200, data };
}

function routes(extra: Record<string, Answer> = {}) {
  const table: Record<string, Answer> = {
    "/rules": () => ok([]),
    "/insurers/41": () => ok({ insurerId: 41, name: "Synthetic Mutual" }),
    [`/questionsets/scheme/${SCHEME_ID}/published`]: () => ok(JSON.parse(validRaw)),
    "/endorsements": () => ok(page(ENDORSEMENTS)),
    "/documenttemplates": () => ok(page(TEMPLATES)),
    ...extra,
  };
  const calls: string[] = [];
  const refuse = () => {
    throw new Error("only GET is allowed");
  };
  const api: ApiClient = {
    get: async <T,>(path: string) => {
      calls.push(path);
      const answer = table[path.split("?")[0]];
      return (answer ? answer() : { ok: false, kind: "http", status: 404 }) as ApiResult<T>;
    },
    post: refuse,
    put: refuse,
    patch: refuse,
    delete: refuse,
  };
  return { api, calls };
}

async function load(extra: Record<string, Answer> = {}, scheme = SCHEME) {
  const fake = routes(extra);
  const outcome = await loadRules(fake.api, IDENTITY, scheme, () => true);
  if (outcome.kind !== "loaded") throw new Error(`The rules do not load: ${outcome.kind}`);
  return { data: outcome.data, calls: fake.calls };
}

// Two synthetic On Cover rules that send one document and test different versions of one answer.
function documentRule(ruleId: number, version: string) {
  return {
    ruleId,
    schemeId: SCHEME_ID,
    insurerId: 0,
    enabled: true,
    priority: 10,
    caseRecordType: "All",
    caseRecordStatus: "On Cover",
    masterAccountId: 1,
    conditions: [
      {
        conditionId: ruleId * 10,
        conditionTypeId: 902,
        conditionTypeName: "Get Answer",
        operator: "Equal_To",
        testValue: version,
        parameters: [{ parameterValueId: ruleId * 100, name: "QuestionName", value: "SYN_DocVersion" }],
      },
    ],
    actions: [
      {
        actionId: ruleId * 10,
        actionTypeId: 44,
        actionTypeName: "Generate document and send to client",
        parameters: [{ parameterValueId: ruleId * 100 + 1, name: "DocumentName", value: "SYN Policy Schedule" }],
      },
    ],
  };
}

describe("the account of the scheme", () => {
  it("goes to the rule checks", async () => {
    expect((await load()).data.checkSources.otherAccount).toBe(false);
    expect((await load({}, { ...SCHEME, otherAccount: true })).data.checkSources.otherAccount).toBe(true);
  });
});

describe("the rules that the two document rules check confirms by id", () => {
  const list = [documentRule(11, "1"), documentRule(12, "2"), { ...documentRule(13, "3"), caseRecordStatus: "Quotation" }];

  it("reads each rule of a candidate pair once with GET /rules/{id}, and gives the live rules to the checks", async () => {
    const { data, calls } = await load({ "/rules": () => ok(list), "/rules/11": () => ok(documentRule(11, "1")), "/rules/12": () => ok(documentRule(12, "2")) });
    expect(calls.filter((path) => /^\/rules\/\d+$/.test(path))).toEqual(["/rules/11", "/rules/12"]);
    expect([...(data.checkSources.liveRules?.keys() ?? [])]).toEqual([11, 12]);
    expect(data.notRead).toEqual([]);
  });

  it("lists a failed read in Not read, and leaves that rule out of the live rules", async () => {
    const { data } = await load({ "/rules": () => ok(list), "/rules/11": () => ok(documentRule(11, "1")), "/rules/12": () => ({ ok: false, kind: "http", status: 500 }) });
    expect([...(data.checkSources.liveRules?.keys() ?? [])]).toEqual([11]);
    expect(data.notRead).toContain("Rule 12 not read by id. SchemeServe returned status 500. The two document rules check keeps its warning for this rule.");
  });

  it("ends the session when a read by id ends it", async () => {
    const fake = routes({ "/rules": () => ok(list), "/rules/11": () => ({ ok: false, kind: "session-ended", status: 401 }), "/rules/12": () => ok(documentRule(12, "2")) });
    expect((await loadRules(fake.api, IDENTITY, SCHEME, () => true)).kind).toBe("session-ended");
  });

  it("sends at most 4 reads by id at one time", async () => {
    const many = Array.from({ length: 10 }, (_value, index) => documentRule(21 + index, String(index + 1)));
    let open = 0;
    let most = 0;
    const answers: Record<string, Answer> = { "/rules": () => ok(many) };
    const fake = routes(answers);
    const get = fake.api.get;
    fake.api.get = async <T,>(path: string, options?: Parameters<typeof get>[1]) => {
      if (!/^\/rules\/\d+$/.test(path)) return get<T>(path, options);
      open += 1;
      most = Math.max(most, open);
      await new Promise((resolve) => setTimeout(resolve, 5));
      open -= 1;
      return ok(documentRule(Number(path.slice(7)), "1")) as ApiResult<T>;
    };
    const outcome = await loadRules(fake.api, IDENTITY, SCHEME, () => true);
    expect(outcome.kind).toBe("loaded");
    expect(most).toBe(4);
  });

  it("sends no new read by id after the load is no longer current", async () => {
    const many = Array.from({ length: 10 }, (_value, index) => documentRule(21 + index, String(index + 1)));
    let current = true;
    const fake = routes({ "/rules": () => ok(many) });
    const get = fake.api.get;
    fake.api.get = async <T,>(path: string, options?: Parameters<typeof get>[1]) => {
      if (/^\/rules\/\d+$/.test(path)) current = false;
      return get<T>(path, options);
    };
    expect((await loadRules(fake.api, IDENTITY, SCHEME, () => current)).kind).toBe("dropped");
    expect(fake.calls.filter((path) => /^\/rules\/\d+$/.test(path)).length).toBeLessThanOrEqual(4);
  });

  it("gives the checks the count of rules not parsed, and sends no read by id then", async () => {
    const { data, calls } = await load({ "/rules": () => ok([...list, { ruleId: "bad" }]) });
    expect(data.checkSources.rulesNotRead).toBe(1);
    expect(calls.some((path) => /^\/rules\/\d+$/.test(path))).toBe(false);
  });

  it("starts no new read by id after a read ends the session", async () => {
    const many = Array.from({ length: 10 }, (_value, index) => documentRule(21 + index, String(index + 1)));
    const fake = routes({ "/rules": () => ok(many) });
    const get = fake.api.get;
    fake.api.get = async <T,>(path: string, options?: Parameters<typeof get>[1]) => {
      if (!/^\/rules\/\d+$/.test(path)) return get<T>(path, options);
      fake.calls.push(path);
      await new Promise((resolve) => setTimeout(resolve, 5));
      return { ok: false, kind: "session-ended", status: 401 } as ApiResult<T>;
    };
    expect((await loadRules(fake.api, IDENTITY, SCHEME, () => true)).kind).toBe("session-ended");
    expect(fake.calls.filter((path) => /^\/rules\/\d+$/.test(path))).toHaveLength(4);
  });

  it("sends no read by id when no pair needs it", async () => {
    const { calls } = await load();
    expect(calls.some((path) => /^\/rules\/\d+$/.test(path))).toBe(false);
  });
});

describe("the check sources of the rules view", () => {
  it("reads the library and the templates once each, lists them in Context, and gives every source to the checks", async () => {
    const { data, calls } = await load();
    expect(calls.filter((path) => path.startsWith("/endorsements?"))).toHaveLength(1);
    expect(calls.filter((path) => path.startsWith("/documenttemplates?"))).toHaveLength(1);
    const library = data.sources.find((source) => source.id === ENDORSEMENT_LIBRARY_SOURCE_ID);
    expect(library).toMatchObject({ name: "Endorsement library", path: `/endorsements/?Schemes=${SCHEME_ID}`, size: { endorsements: 2 } });
    const templates = data.sources.find((source) => source.id === DOCUMENT_TEMPLATES_SOURCE_ID);
    expect(templates).toMatchObject({ name: "Document templates", path: `/documenttemplates/?Schemes=${SCHEME_ID}`, size: { templates: 1 } });
    expect(data.notRead).toEqual([]);
    expect(data.checkSources.library?.map((item) => item.identifier)).toEqual(["SYN01A", "SYN01M"]);
    expect(data.checkSources.templates?.map((item) => item.name)).toEqual(["Synthetic Schedule"]);
    expect(data.checkSources.insurerIds).toEqual([41]);
    expect(data.checkSources.nameIndex?.entries.length).toBeGreaterThan(0);
  });

  it("records the id and the name of each insurer that it read by id, so that the card can show them (slice 7 Task 19)", async () => {
    const { data } = await load();
    expect(data.sources.find((source) => source.id === INSURERS_SOURCE_ID)).toMatchObject({ path: "/insurers/{id}", records: [{ id: 41, name: "Synthetic Mutual" }] });
  });

  it("lists a short count in Not read, and gives the checks no library", async () => {
    const { data } = await load({ "/endorsements": () => ok(page(ENDORSEMENTS, 5)) });
    expect(data.notRead).toContain("Endorsement library: the count differs from the count that SchemeServe reported. SchemeServe reported 5 endorsements, and Assist read 2.");
    expect(data.checkSources.library).toBeNull();
    expect(data.sources.find((source) => source.id === ENDORSEMENT_LIBRARY_SOURCE_ID)?.size).toEqual({ endorsements: 2 });
  });

  it("lists a failed read in Not read, and gives the checks no templates", async () => {
    const { data } = await load({ "/documenttemplates": () => ({ ok: false, kind: "http", status: 403 }) });
    expect(data.notRead).toContain("Document templates not read. SchemeServe returned status 403.");
    expect(data.checkSources.templates).toBeNull();
    expect(data.sources.some((source) => source.id === DOCUMENT_TEMPLATES_SOURCE_ID)).toBe(false);
  });

  it("gives the checks no name index when the Published set was not read", async () => {
    const { data } = await load({ [`/questionsets/scheme/${SCHEME_ID}/published`]: () => ({ ok: false, kind: "http", status: 404 }) });
    expect(data.checkSources.nameIndex).toBeNull();
  });

  it("gives the checks no insurer ids when the scheme record has no insurer list", async () => {
    const { data } = await load({}, { ...SCHEME, insurerIds: null });
    expect(data.checkSources.insurerIds).toBeNull();
  });

  it("lists a count above the reported count in Not read with the same words", async () => {
    const { data } = await load({ "/endorsements": () => ok(page(ENDORSEMENTS, 1)) });
    expect(data.notRead).toContain(
      "Endorsement library: the count differs from the count that SchemeServe reported. SchemeServe reported 1 endorsement, and Assist read 2.",
    );
    expect(data.checkSources.library).toBeNull();
  });

  it("drops the load when the library read is no longer current between two pages", async () => {
    let current = true;
    const full = Array.from({ length: 100 }, (_value, index) => ({ ...ENDORSEMENTS[0], endorsementLibId: index + 1 }));
    const fake = routes({
      "/endorsements": () => {
        current = false;
        return ok(page(full, 250));
      },
    });
    expect((await loadRules(fake.api, IDENTITY, SCHEME, () => current)).kind).toBe("dropped");
    expect(fake.calls.filter((path) => path.startsWith("/endorsements?"))).toHaveLength(1);
  });

  it("ends the session when the library read ends it", async () => {
    const fake = routes({ "/endorsements": () => ({ ok: false, kind: "session-ended", status: 401 }) });
    expect((await loadRules(fake.api, IDENTITY, SCHEME, () => true)).kind).toBe("session-ended");
  });
});
