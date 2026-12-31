import { describe, expect, it } from "vitest";
import { fakeAccessToken, fakeFetch, json, tokenResponse } from "../../../test/fake-fetch";
import { createApiClient } from "../../client/api";
import { signIn } from "../../client/auth";
import { openCookieSession } from "../../client/cookie-session";
import type { Session } from "../../client/session";
import type { TextRecordEdit } from "../../domain/change/text-tokens";
import { storedWritePlan } from "../../domain/change/write-plan-store";
import { buildWritePlan, type StoredWriteStep, type WriteStep } from "../../domain/change/write-steps";
import { TEXT_STEP_TEXT, textStep } from "./text-step";

// The endorsement step and the email template step of a system id change, slice 15 Task 9. A fake Core on dev holds the
// records. The step reads each record, patches the changed fields with a test of the text before, and reads the record
// back. Every value is synthetic.

type Raw = Record<string, unknown>;

function endorsement(id: number, title: string, body: string): Raw {
  return { endorsementLibId: id, schemeId: 55, insurerId: 0, identifier: `E${id}`, type: "Conditions", title, body };
}

function emailTemplate(id: number, subject: string, body: string, extra: Raw = {}): Raw {
  return { emailTemplateId: id, schemeId: 55, displayName: `Template ${id}`, emailTemplateType: "Quote", subject, body, bodyJson: "", masterAccountId: 7, isDefaultSystemTemplate: false, ...extra };
}

function devSession(): Session {
  const opened = openCookieSession({ cookie: `ss_access=${fakeAccessToken()}`, hostname: "acme.dev.schemeserve.com" });
  if (!opened.ok) throw new Error("no session");
  return opened.session;
}

// The session that cannot write: the own login on live (session.ts, openSession).
async function ownLiveSession(): Promise<Session> {
  const signedIn = await signIn({ environment: "live", username: "test", password: "synthetic", accountId: 7 }, { fetch: fakeFetch(() => tokenResponse()).fetch });
  if (!signedIn.ok) throw new Error("no session");
  return signedIn.session;
}

// A fake Core for /endorsements/{id} and /emails/templates/{id}. patchStatus answers each PATCH of a path with that
// status. ignore keeps the record as it is after a PATCH. Each other PATCH applies the operations in order to a copy,
// and a failed test gives 400 with no write. changeBeforePatch changes a field of the record after the first GET.
function core(records: Map<string, Raw>, options: { patchStatus?: Record<string, number>; ignore?: string[]; changeBeforePatch?: { path: string; field: string; value: string } } = {}, session: Session = devSession()) {
  const fake = fakeFetch(async (url, init) => {
    const path = new URL(url).pathname;
    const record = records.get(path);
    if (!record) return json(404, {});
    const method = init.method ?? "GET";
    if (method === "GET") {
      const read = structuredClone(record);
      const change = options.changeBeforePatch;
      if (change && change.path === path) record[change.field] = change.value;
      return json(200, read);
    }
    if (method !== "PATCH") return json(405, {});
    const status = options.patchStatus?.[path];
    if (status !== undefined) return json(status, { message: "Synthetic refusal" });
    const ops = JSON.parse(String(init.body)) as { op: string; path: string; value: string }[];
    const copy = structuredClone(record);
    for (const op of ops) {
      const field = op.path.slice(1);
      if (op.op === "test" && copy[field] !== op.value) return json(400, { message: "The current value is not equal to the test value." });
      if (op.op === "replace") copy[field] = op.value;
    }
    if (!options.ignore?.includes(path)) records.set(path, copy);
    return json(200, structuredClone(records.get(path)));
  });
  return { api: createApiClient(session, { fetch: fake.fetch }), fake };
}

function textStepOf(edits: TextRecordEdit[], operation: "endorsements.update" | "email-templates.update"): WriteStep {
  const step = buildWritePlan({ schemeId: 55, renames: [{ from: "Shop", to: "Trading" }], ruleEdits: [], textEdits: edits }).steps.find((item) => item.operation === operation);
  if (!step) throw new Error(`No step ${operation}.`);
  return step;
}

function bodyEdit(id: number, before = "<p>[Shop]</p>", after = "<p>[Trading]</p>"): TextRecordEdit {
  return { place: "endorsements", recordId: id, fields: [{ field: "body", before, after, tokens: [{ at: 3, before: "[Shop]", after: "[Trading]" }] }] };
}

function calls(fake: ReturnType<typeof core>["fake"]) {
  return fake.calls.map(({ url, init }) => `${init.method ?? "GET"} ${new URL(url).pathname}`);
}

describe("textStep for the endorsements", () => {
  it("reads each endorsement, patches the changed fields with a test of the text before, and reads each endorsement back", async () => {
    const records = new Map<string, Raw>([
      ["/endorsements/41", endorsement(41, "Clause [Shop]", "<p>[Shop]</p>")],
      ["/endorsements/42", endorsement(42, "Clause", "<p>[Shop]</p>")],
    ]);
    const { api, fake } = core(records);
    const first: TextRecordEdit = {
      place: "endorsements",
      recordId: 41,
      fields: [
        { field: "title", before: "Clause [Shop]", after: "Clause [Trading]", tokens: [{ at: 7, before: "[Shop]", after: "[Trading]" }] },
        { field: "body", before: "<p>[Shop]</p>", after: "<p>[Trading]</p>", tokens: [{ at: 3, before: "[Shop]", after: "[Trading]" }] },
      ],
    };
    const outcome = await textStep({ api, step: textStepOf([first, bodyEdit(42)], "endorsements.update") });
    expect(outcome).toMatchObject({ state: "done", check: "matches" });
    expect(outcome.message).toBe([TEXT_STEP_TEXT.done("endorsements"), TEXT_STEP_TEXT.written("endorsements", 41), TEXT_STEP_TEXT.written("endorsements", 42)].join("\n"));
    expect(calls(fake)).toEqual(["GET /endorsements/41", "PATCH /endorsements/41", "GET /endorsements/41", "GET /endorsements/42", "PATCH /endorsements/42", "GET /endorsements/42"]);
    expect(JSON.parse(String(fake.calls[1].init.body))).toEqual([
      { op: "test", path: "/title", value: "Clause [Shop]" },
      { op: "replace", path: "/title", value: "Clause [Trading]" },
      { op: "test", path: "/body", value: "<p>[Shop]</p>" },
      { op: "replace", path: "/body", value: "<p>[Trading]</p>" },
    ]);
    expect(records.get("/endorsements/41")).toMatchObject({ title: "Clause [Trading]", body: "<p>[Trading]</p>", identifier: "E41" });
    expect(records.get("/endorsements/42")).toMatchObject({ title: "Clause", body: "<p>[Trading]</p>" });
  });

  it("skips an endorsement that has the new names already, so the step can run a second time", async () => {
    const records = new Map<string, Raw>([["/endorsements/41", endorsement(41, "Clause", "<p>[Trading]</p>")]]);
    const { api, fake } = core(records);
    const outcome = await textStep({ api, step: textStepOf([bodyEdit(41)], "endorsements.update") });
    expect(outcome).toMatchObject({ state: "done", check: "matches" });
    expect(outcome.message).toBe([TEXT_STEP_TEXT.done("endorsements"), TEXT_STEP_TEXT.skipped("endorsements", 41)].join("\n"));
    expect(calls(fake)).toEqual(["GET /endorsements/41"]);
  });

  it("does not write an endorsement whose text changed after the proposal", async () => {
    const records = new Map<string, Raw>([["/endorsements/41", endorsement(41, "Clause", "<p>[Shop] edited</p>")]]);
    const { api, fake } = core(records);
    const outcome = await textStep({ api, step: textStepOf([bodyEdit(41)], "endorsements.update") });
    expect(outcome.state).toBe("not run");
    expect(outcome.message).toContain(TEXT_STEP_TEXT.changed("endorsements", 41));
    expect(calls(fake)).toEqual(["GET /endorsements/41"]);
  });

  it("writes nothing when the text changes between the read and the patch, because the test fails", async () => {
    const records = new Map<string, Raw>([["/endorsements/41", endorsement(41, "Clause", "<p>[Shop]</p>")]]);
    const { api } = core(records, { changeBeforePatch: { path: "/endorsements/41", field: "body", value: "<p>[Shop] new</p>" } });
    const outcome = await textStep({ api, step: textStepOf([bodyEdit(41)], "endorsements.update") });
    expect(outcome.state).toBe("failed");
    expect(outcome.message).toContain(TEXT_STEP_TEXT.refused("endorsements", 41));
    expect(records.get("/endorsements/41")?.body).toBe("<p>[Shop] new</p>");
  });

  it("stops at a refused patch, and says which endorsements Assist wrote and which it did not write", async () => {
    const records = new Map<string, Raw>([
      ["/endorsements/41", endorsement(41, "Clause", "<p>[Shop]</p>")],
      ["/endorsements/42", endorsement(42, "Clause", "<p>[Shop]</p>")],
      ["/endorsements/43", endorsement(43, "Clause", "<p>[Shop]</p>")],
    ]);
    const { api, fake } = core(records, { patchStatus: { "/endorsements/42": 400 } });
    const outcome = await textStep({ api, step: textStepOf([bodyEdit(41), bodyEdit(42), bodyEdit(43)], "endorsements.update") });
    expect(outcome.state).toBe("failed");
    expect(outcome.message).toContain(TEXT_STEP_TEXT.stopped("endorsements"));
    expect(outcome.message).toContain(TEXT_STEP_TEXT.written("endorsements", 41));
    expect(outcome.message).toContain(TEXT_STEP_TEXT.refused("endorsements", 42));
    expect(outcome.message).toContain(TEXT_STEP_TEXT.notWritten("endorsements", 43));
    expect(calls(fake)).not.toContain("GET /endorsements/43");
    expect(records.get("/endorsements/43")?.body).toBe("<p>[Shop]</p>");
  });

  it("fails when the endorsement does not read back with the new names", async () => {
    const records = new Map<string, Raw>([["/endorsements/41", endorsement(41, "Clause", "<p>[Shop]</p>")]]);
    const { api } = core(records, { ignore: ["/endorsements/41"] });
    const outcome = await textStep({ api, step: textStepOf([bodyEdit(41)], "endorsements.update") });
    expect(outcome).toMatchObject({
      state: "failed",
      check: "differs",
      readBack: [{ field: "Endorsement 41 / body", intended: "<p>[Trading]</p>", readBack: "<p>[Shop]</p>", matches: false }],
    });
    expect(outcome.message).toContain(TEXT_STEP_TEXT.differs("endorsements", 41));
  });

  it("sends no patch on live with the own login", async () => {
    const records = new Map<string, Raw>([["/endorsements/41", endorsement(41, "Clause", "<p>[Shop]</p>")]]);
    const { api, fake } = core(records, {}, await ownLiveSession());
    const outcome = await textStep({ api, step: textStepOf([bodyEdit(41)], "endorsements.update") });
    expect(outcome.state).toBe("not run");
    expect(calls(fake).filter((call) => call.startsWith("PATCH"))).toEqual([]);
    expect(records.get("/endorsements/41")?.body).toBe("<p>[Shop]</p>");
  });
});

describe("textStep for the email templates", () => {
  const SUBJECT: TextRecordEdit = {
    place: "email-templates",
    recordId: 61,
    fields: [{ field: "subject", before: "Quote [Shop]", after: "Quote [Trading]", tokens: [{ at: 6, before: "[Shop]", after: "[Trading]" }] }],
  };

  it("patches the subject of an email template and reads it back", async () => {
    const records = new Map<string, Raw>([["/emails/templates/61", emailTemplate(61, "Quote [Shop]", "<p>x</p>")]]);
    const { api, fake } = core(records);
    const outcome = await textStep({ api, step: textStepOf([SUBJECT], "email-templates.update") });
    expect(outcome).toMatchObject({ state: "done", check: "matches" });
    expect(outcome.message).toBe([TEXT_STEP_TEXT.done("email-templates"), TEXT_STEP_TEXT.written("email-templates", 61)].join("\n"));
    expect(calls(fake)).toEqual(["GET /emails/templates/61", "PATCH /emails/templates/61", "GET /emails/templates/61"]);
    expect(JSON.parse(String(fake.calls[1].init.body))).toEqual([
      { op: "test", path: "/subject", value: "Quote [Shop]" },
      { op: "replace", path: "/subject", value: "Quote [Trading]" },
    ]);
    expect(records.get("/emails/templates/61")).toMatchObject({ subject: "Quote [Trading]", body: "<p>x</p>" });
  });

  it("shows a refusal of SchemeServe as a failed step, with the answer of SchemeServe", async () => {
    const records = new Map<string, Raw>([["/emails/templates/61", emailTemplate(61, "Quote [Shop]", "<p>x</p>")]]);
    const { api } = core(records, { patchStatus: { "/emails/templates/61": 403 } });
    const outcome = await textStep({ api, step: textStepOf([SUBJECT], "email-templates.update") });
    expect(outcome.state).toBe("failed");
    expect(outcome.message).toContain(TEXT_STEP_TEXT.refused("email-templates", 61));
    expect(records.get("/emails/templates/61")?.subject).toBe("Quote [Shop]");
  });

  it("does not write a default template of SchemeServe, because a patch makes a new template", async () => {
    const records = new Map<string, Raw>([["/emails/templates/61", emailTemplate(61, "Quote [Shop]", "<p>x</p>", { masterAccountId: 0, isDefaultSystemTemplate: true })]]);
    const { api, fake } = core(records);
    const outcome = await textStep({ api, step: textStepOf([SUBJECT], "email-templates.update") });
    expect(outcome.state).toBe("not run");
    expect(outcome.message).toContain(TEXT_STEP_TEXT.systemTemplate(61));
    expect(calls(fake)).toEqual(["GET /emails/templates/61"]);
  });

  it("fails when another field of the template changes in the write", async () => {
    const records = new Map<string, Raw>([["/emails/templates/61", emailTemplate(61, "Quote [Shop]", "<p>x</p>")]]);
    const { api } = core(records);
    // After the PATCH, the read also gives another display name.
    const step = textStepOf([SUBJECT], "email-templates.update");
    const patched = await textStep({
      api: {
        ...api,
        get: (async (path: string, options?: Parameters<typeof api.get>[1]) => {
          const result = await api.get(path, options);
          if (result.ok && records.get("/emails/templates/61")?.subject === "Quote [Trading]") return { ...result, data: { ...(result.data as Raw), displayName: "Changed" } };
          return result;
        }) as typeof api.get,
      },
      step,
    });
    expect(patched).toMatchObject({ state: "failed", check: "differs" });
    expect(patched.readBack).toContainEqual({ field: "Email template 61 / displayName", intended: "Template 61", readBack: "Changed", matches: false });
  });
});

// Slice 15 Task 12: the stored form of the step holds a hash of each field before and after, and the token edits. The
// step reads the record fresh, checks the hash, applies the token edits, and builds its test from the fresh read.
describe("textStep with the stored form of the step", () => {
  function storedStep(edits: TextRecordEdit[]): StoredWriteStep {
    const plan = buildWritePlan({ schemeId: 55, renames: [{ from: "Shop", to: "Trading" }], ruleEdits: [], textEdits: edits });
    const step = storedWritePlan(plan, "dev", 42, () => true).steps.find((item) => item.operation === "endorsements.update");
    if (!step) throw new Error("No step.");
    return step;
  }

  it("reads the record fresh, applies the token edits, and patches with a test of the text that it read", async () => {
    const records = new Map<string, Raw>([["/endorsements/41", endorsement(41, "Clause", "<p>[Shop]</p>")]]);
    const { api, fake } = core(records);
    const step = storedStep([bodyEdit(41)]);
    expect(JSON.stringify(step)).not.toContain("<p>");
    const outcome = await textStep({ api, step });
    expect(outcome).toMatchObject({ state: "done", check: "matches", records: [{ id: 41, write: "written" }] });
    expect(calls(fake)).toEqual(["GET /endorsements/41", "PATCH /endorsements/41", "GET /endorsements/41"]);
    expect(JSON.parse(String(fake.calls[1].init.body))).toEqual([
      { op: "test", path: "/body", value: "<p>[Shop]</p>" },
      { op: "replace", path: "/body", value: "<p>[Trading]</p>" },
    ]);
    expect(records.get("/endorsements/41")?.body).toBe("<p>[Trading]</p>");
  });

  it("skips a record whose text has the hash after, and writes nothing", async () => {
    const records = new Map<string, Raw>([["/endorsements/41", endorsement(41, "Clause", "<p>[Trading]</p>")]]);
    const { api, fake } = core(records);
    const outcome = await textStep({ api, step: storedStep([bodyEdit(41)]) });
    expect(outcome).toMatchObject({ state: "done", records: [{ id: 41, write: "new names" }] });
    expect(calls(fake)).toEqual(["GET /endorsements/41"]);
  });

  it("does not write a record whose text does not have the hash before", async () => {
    const records = new Map<string, Raw>([
      ["/endorsements/41", endorsement(41, "Clause", "<p>[Shop] edited</p>")],
      ["/endorsements/42", endorsement(42, "Clause", "<p>[Shop]</p>")],
    ]);
    const { api, fake } = core(records);
    const outcome = await textStep({ api, step: storedStep([bodyEdit(41), bodyEdit(42)]) });
    expect(outcome.state).toBe("not run");
    expect(outcome.message).toContain(TEXT_STEP_TEXT.changed("endorsements", 41));
    expect(outcome.records).toEqual([
      { id: 41, write: "not written" },
      { id: 42, write: "not written" },
    ]);
    expect(calls(fake)).toEqual(["GET /endorsements/41"]);
  });
});
