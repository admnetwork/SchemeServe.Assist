import { describe, expect, it, vi } from "vitest";
import { fakeAccessToken, fakeFetch, json } from "../../../test/fake-fetch";
import { createApiClient } from "../../client/api";
import { openCookieSession } from "../../client/cookie-session";
import type { EndorsementToCreate } from "../../domain/build/endorsements/load";
import type { EnvironmentName } from "../../domain/environments";
import { validateProposal } from "../../domain/validate-proposal";
import { ENDORSEMENT_STEP_TEXT, endorsementLoadProposal, endorsementLoadRun, type EndorsementLoadReport } from "./endorsement-steps";

// The write and the read-back of an endorsement load, slice 11 Task 4. A fake fetch stands in for SchemeServe.
// Synthetic data only. Every target id differs from any id that a file or a source could hold.

const DEV = "https://api.dev.schemeserve.com";
const SCHEME_ID = 55_055;
const INSURER_A = 731_551;
type Json = Record<string, unknown>;

function session(environment: EnvironmentName = "dev") {
  const hosts: Record<EnvironmentName, string> = { dev: "acme.dev.schemeserve.com", labs: "acme.labs.schemeserve.com", beta: "acme.beta.schemeserve.com", live: "acme.schemeserve.com" };
  const opened = openCookieSession({ cookie: `ss_access=${fakeAccessToken()}`, hostname: hosts[environment] });
  if (!opened.ok) throw new Error("no session");
  return opened.session;
}

function page(items: unknown[]) {
  return { skip: 0, size: 100, sortBy: null, sortDirection: 0, totalItemCount: items.length, items };
}

const ITEMS: EndorsementToCreate[] = [
  { unitId: "section-1", identifier: "NEW01", title: "Flood exclusion", type: "Conditions", insurerId: INSURER_A, body: "<p>Flood is <strong>excluded</strong>.</p>" },
  { unitId: "section-2", identifier: "NEW02", title: "Theft cover", type: "Memorandum", insurerId: 0, body: "<p>Theft is covered.</p>" },
  { unitId: "section-3", identifier: "NEW03", title: "Fire cover", type: "Conditions", insurerId: INSURER_A, body: "<p>Fire is covered.</p>" },
];

type PostReply = "create" | ((body: Json) => Response | Promise<Response>);

// A fake SchemeServe: the endorsement library of the scheme, and a reply for each POST in order. A created endorsement
// joins the library. onRead can change the library before each library read.
// short(count) true makes a library read report one endorsement more than it sends.
function server(options: { library?: Json[]; posts?: PostReply[]; onRead?: (library: Json[], count: number) => void; mangle?: (record: Json) => Json; short?: (count: number) => boolean } = {}) {
  const library: Json[] = [...(options.library ?? [])];
  let nextId = 880_001;
  let reads = 0;
  let posts = 0;
  const create = (body: Json) => {
    const record = { endorsementLibId: nextId++, ...body };
    library.push(options.mangle ? options.mangle(record) : record);
    return record;
  };
  const api = fakeFetch((url, init) => {
    const path = new URL(url).pathname;
    const method = init.method ?? "GET";
    if (path === "/endorsements/" && method === "GET") {
      options.onRead?.(library, reads);
      const short = options.short?.(reads) ?? false;
      reads += 1;
      return json(200, short ? { ...page(library), totalItemCount: library.length + 1 } : page(library));
    }
    if (path === "/endorsements/" && method === "POST") {
      const body = JSON.parse(String(init.body)) as Json;
      const reply = options.posts?.[posts] ?? "create";
      posts += 1;
      if (reply === "create") return json(200, create(body));
      return reply(body);
    }
    return json(404, { error: "not_found" });
  });
  return { api, library, create };
}

function run(api: ReturnType<typeof fakeFetch>, overrides: Partial<Parameters<typeof endorsementLoadRun>[0]> = {}, environment: EnvironmentName = "dev") {
  const writes = createApiClient(session(environment), { fetch: api.fetch });
  return endorsementLoadRun({ writes, reads: writes, readOnly: false, schemeId: SCHEME_ID, toCreate: ITEMS, insurerIds: [INSURER_A], ...overrides });
}

function posts(api: ReturnType<typeof fakeFetch>) {
  return api.calls.filter((call) => (call.init.method ?? "GET") === "POST");
}

function fieldsOf(report: EndorsementLoadReport, identifier: string) {
  return Object.fromEntries((report.readBack.find((item) => item.identifier === identifier)?.fields ?? []).map(({ field, same }) => [field, same]));
}

describe("endorsementLoadProposal", () => {
  it("has one step that creates each endorsement, with its identifier and title, and is valid", () => {
    const proposal = endorsementLoadProposal({ schemeId: SCHEME_ID, schemeName: "Synthetic shop", environment: "dev", accountId: 7, loadId: 3, toCreate: ITEMS, insurers: [{ id: INSURER_A, name: "Synth Mutual" }], sources: [] });
    expect(proposal.change.steps).toHaveLength(1);
    const [step] = proposal.change.steps;
    expect(step.operation).toBe("create");
    expect(step.target).toBe("Create 3 endorsements");
    expect(step.after).toEqual({
      endorsements: [
        { identifier: "NEW01", title: "Flood exclusion", type: "Conditions", insurer: "Synth Mutual" },
        { identifier: "NEW02", title: "Theft cover", type: "Memorandum", insurer: "Any insurer" },
        { identifier: "NEW03", title: "Fire cover", type: "Conditions", insurer: "Synth Mutual" },
      ],
    });
    expect(validateProposal(proposal, { readOnly: false })).toEqual([]);
  });
});

describe("endorsementLoadRun", () => {
  it("reads the library, creates each endorsement with target ids only, paced, and reads each one back as the same", async () => {
    const { api } = server();
    const sleep = vi.fn(async () => {});
    let clock = 0;
    const { step, report } = run(api, { writeGapMs: 1000, now: () => clock, sleep });
    const outcome = await step.run();

    expect(outcome.state).toBe("done");
    const sent = posts(api);
    expect(sent).toHaveLength(3);
    expect(sent.map((call) => call.url)).toEqual([`${DEV}/endorsements/`, `${DEV}/endorsements/`, `${DEV}/endorsements/`]);
    expect(JSON.parse(String(sent[0].init.body))).toEqual({ schemeId: SCHEME_ID, insurerId: INSURER_A, identifier: "NEW01", title: "Flood exclusion", type: "Conditions", body: "<p>Flood is <strong>excluded</strong>.</p>" });
    expect(JSON.parse(String(sent[1].init.body))).toEqual({ schemeId: SCHEME_ID, insurerId: 0, identifier: "NEW02", title: "Theft cover", type: "Memorandum", body: "<p>Theft is covered.</p>" });
    // The first create does not wait. Each later create waits the gap from the last one.
    expect(sleep).toHaveBeenCalledTimes(2);
    expect(sleep).toHaveBeenCalledWith(1000);
    // The library read comes first, before any write, and the read-back after the last write.
    const methods = api.calls.map((call) => call.init.method ?? "GET");
    expect(methods).toEqual(["GET", "POST", "POST", "POST", "GET"]);

    const result = report();
    expect(result.created.map(({ identifier, id }) => [identifier, id])).toEqual([
      ["NEW01", 880_001],
      ["NEW02", 880_002],
      ["NEW03", 880_003],
    ]);
    expect(result.failure).toBeUndefined();
    expect(result.notSent).toEqual([]);
    for (const identifier of ["NEW01", "NEW02", "NEW03"]) {
      expect(fieldsOf(result, identifier)).toEqual({ identifier: true, title: true, type: true, body: true, insurer: true });
    }
    expect(outcome.check).toBe("matches");
    expect(clock).toBe(0);
  });

  it("compares the body after the whitespace that a person does not see is taken out", async () => {
    const { api } = server({ mangle: (record) => (record.identifier === "NEW01" ? { ...record, body: "<p>Flood is  <strong>excluded</strong>.</p>\n" } : record) });
    const { step, report } = run(api);
    expect((await step.run()).state).toBe("done");
    expect(fieldsOf(report(), "NEW01").body).toBe(true);
  });

  it("shows a field that differs on the read-back as different, and fails the step", async () => {
    const { api } = server({ mangle: (record) => (record.identifier === "NEW02" ? { ...record, title: "Theft cover (changed)" } : record) });
    const { step, report } = run(api);
    const outcome = await step.run();
    expect(outcome.state).toBe("failed");
    expect(outcome.check).toBe("differs");
    expect(fieldsOf(report(), "NEW02")).toEqual({ identifier: true, title: false, type: true, body: true, insurer: true });
    const title = report().readBack.find((item) => item.identifier === "NEW02")?.fields.find(({ field }) => field === "title");
    expect(title).toMatchObject({ intended: "Theft cover", readBack: "Theft cover (changed)", same: false });
  });

  it("stops on a 4xx with the reason, and lists the endorsements not yet sent", async () => {
    const refused = () => json(400, { title: "One or more validation errors occurred.", status: 400, errors: { Title: ["The field Title must be a string with a maximum length of 4000."] } });
    const { api } = server({ posts: ["create", refused] });
    const { step, report } = run(api);
    const outcome = await step.run();

    expect(outcome.state).toBe("failed");
    expect(posts(api)).toHaveLength(2);
    const result = report();
    expect(result.created.map(({ identifier }) => identifier)).toEqual(["NEW01"]);
    expect(result.failure?.identifier).toBe("NEW02");
    expect(result.failure?.reason).toContain("SchemeServe refused it");
    expect(result.failure?.reason).toContain("maximum length of 4000");
    expect(result.notSent.map(({ identifier }) => identifier)).toEqual(["NEW03"]);
    expect(outcome.message).toContain("NEW03");
    // The endorsement that the run created is read back.
    expect(fieldsOf(result, "NEW01")).toEqual({ identifier: true, title: true, type: true, body: true, insurer: true });
  });

  it("after a network failure after the send, reads again by identifier, keeps the one it finds, and stops", async () => {
    const holder: { create?: (body: Json) => Json } = {};
    const lost = (body: Json) => {
      holder.create?.(body);
      throw new TypeError("Failed to fetch");
    };
    const made = server({ posts: ["create", lost] });
    holder.create = made.create;
    const { step, report } = run(made.api);
    const outcome = await step.run();

    expect(outcome.state).toBe("outcome unknown");
    expect(posts(made.api)).toHaveLength(2);
    const result = report();
    expect(result.created.map(({ identifier, id, unknownOutcome }) => [identifier, id, unknownOutcome ?? false])).toEqual([
      ["NEW01", 880_001, false],
      ["NEW02", 880_002, true],
    ]);
    expect(result.failure?.identifier).toBe("NEW02");
    expect(result.failure?.reason).toContain("Assist could not connect to SchemeServe.");
    expect(result.notSent.map(({ identifier }) => identifier)).toEqual(["NEW03"]);
    // The read again by identifier came between the failed write and the read-back.
    expect(made.api.calls.map((call) => call.init.method ?? "GET")).toEqual(["GET", "POST", "POST", "GET", "GET"]);
  });

  it("after a network failure after the send with no endorsement found, stops with the outcome unknown", async () => {
    const lost = () => {
      throw new TypeError("Failed to fetch");
    };
    const { api } = server({ posts: [lost] });
    const { step, report } = run(api);
    const outcome = await step.run();
    expect(outcome.state).toBe("outcome unknown");
    expect(posts(api)).toHaveLength(1);
    const result = report();
    expect(result.created).toEqual([]);
    expect(result.failure?.identifier).toBe("NEW01");
    expect(result.failure?.reason).toContain(ENDORSEMENT_STEP_TEXT.noneFound("NEW01"));
    expect(result.notSent.map(({ identifier }) => identifier)).toEqual(["NEW02", "NEW03"]);
  });

  it("stops before any write when the read at Confirm finds an endorsement of the same identifier and insurer", async () => {
    // The review read an empty library. Another person then added NEW02 for any insurer.
    const { api } = server({ library: [{ endorsementLibId: 770_001, schemeId: SCHEME_ID, insurerId: 0, identifier: "NEW02", title: "Theft cover", type: "Memorandum", body: "x" }] });
    const { step, report } = run(api);
    const outcome = await step.run();

    expect(outcome.state).toBe("failed");
    expect(posts(api)).toEqual([]);
    const result = report();
    expect(result.failure?.reason).toContain(ENDORSEMENT_STEP_TEXT.changed("NEW02", 770_001));
    expect(result.notSent.map(({ identifier }) => identifier)).toEqual(["NEW01", "NEW02", "NEW03"]);
  });

  it("does not stop on an endorsement of the same identifier for another insurer", async () => {
    const { api } = server({ library: [{ endorsementLibId: 770_002, schemeId: SCHEME_ID, insurerId: INSURER_A, identifier: "NEW02", title: "Other", type: "Conditions", body: "x" }] });
    const { step } = run(api);
    expect((await step.run()).state).toBe("done");
    expect(posts(api)).toHaveLength(3);
  });

  it("reports an endorsement that appears on the scheme during the run and that the run did not create", async () => {
    // After the read at Confirm, another person adds NEW03 for insurer A while the run sends NEW01.
    const { api } = server({
      onRead: (library, count) => {
        if (count === 1) library.push({ endorsementLibId: 770_003, schemeId: SCHEME_ID, insurerId: INSURER_A, identifier: "NEW03", title: "Someone else", type: "Conditions", body: "y" });
      },
    });
    const { step, report } = run(api);
    const outcome = await step.run();

    expect(outcome.state).toBe("failed");
    const result = report();
    expect(result.others).toEqual([ENDORSEMENT_STEP_TEXT.other("NEW03", 770_003)]);
    expect(outcome.message).toContain(ENDORSEMENT_STEP_TEXT.other("NEW03", 770_003));
  });

  it("sends nothing for an insurer that is not an insurer of the scheme", async () => {
    const { api } = server();
    const { step, report } = run(api, { toCreate: [{ ...ITEMS[0], insurerId: 12 }] });
    const outcome = await step.run();
    expect(outcome.state).toBe("failed");
    expect(api.calls).toEqual([]);
    expect(report().notSent.map(({ identifier }) => identifier)).toEqual(["NEW01"]);
  });

  it("sends nothing in a read-only session", async () => {
    const { api } = server();
    const { step, report } = run(api, { readOnly: true }, "live");
    const outcome = await step.run();
    expect(outcome.state).toBe("failed");
    expect(outcome.message).toContain(ENDORSEMENT_STEP_TEXT.readOnly);
    expect(report().notSent).toHaveLength(ITEMS.length);
    expect(api.calls).toEqual([]);
  });

  it("creates each endorsement on live in a session that can write", async () => {
    const { api } = server();
    const { step } = run(api, {}, "live");
    expect((await step.run()).state).toBe("done");
    expect(posts(api)).toHaveLength(3);
    expect(api.calls.every(({ url }) => url.startsWith("https://api.schemeserve.com/"))).toBe(true);
  });

  it("lists the current endorsement as not sent when the client did not send its create", async () => {
    const { api } = server();
    const writes = createApiClient(session(), { fetch: api.fetch });
    let sends = 0;
    const refusing = { ...writes, post: (async (...args: Parameters<typeof writes.post>) => (sends++ === 0 ? writes.post(...args) : { ok: false, kind: "read-only" })) as typeof writes.post };
    const { step, report } = endorsementLoadRun({ writes: refusing, reads: writes, readOnly: false, schemeId: SCHEME_ID, toCreate: ITEMS, insurerIds: [INSURER_A] });
    const outcome = await step.run();
    expect(outcome.state).toBe("failed");
    const result = report();
    expect(result.created.map(({ identifier }) => identifier)).toEqual(["NEW01"]);
    expect(result.failure?.identifier).toBe("NEW02");
    expect(result.notSent.map(({ identifier }) => identifier)).toEqual(["NEW02", "NEW03"]);
  });

  it("reports a short read after an unknown outcome as incomplete, and keeps nothing from it", async () => {
    const holder: { create?: (body: Json) => Json } = {};
    const lost = (body: Json) => {
      holder.create?.(body);
      throw new TypeError("Failed to fetch");
    };
    const made = server({ posts: [lost], short: (count) => count === 1 });
    holder.create = made.create;
    const { step, report } = run(made.api);
    const outcome = await step.run();
    expect(outcome.state).toBe("outcome unknown");
    const result = report();
    expect(result.created).toEqual([]);
    expect(result.failure?.reason).toContain(ENDORSEMENT_STEP_TEXT.incomplete);
    expect(result.failure?.reason).toContain(ENDORSEMENT_STEP_TEXT.rereadFailed("NEW01"));
  });

  it("reports a short read-back as incomplete, with no compare", async () => {
    const { api } = server({ short: (count) => count === 1 });
    const { step, report } = run(api);
    const outcome = await step.run();
    expect(outcome.state).toBe("outcome unknown");
    expect(outcome.message).toContain(ENDORSEMENT_STEP_TEXT.readBackFailed(ENDORSEMENT_STEP_TEXT.incomplete));
    expect(report().readBack).toEqual([]);
    expect(report().created).toHaveLength(3);
  });

  it("stops with no write when the library read fails", async () => {
    const api = fakeFetch(() => json(500, {}));
    const { step, report } = run(api);
    const outcome = await step.run();
    expect(outcome.state).toBe("failed");
    expect(posts(api)).toEqual([]);
    expect(report().notSent).toHaveLength(3);
  });
});
