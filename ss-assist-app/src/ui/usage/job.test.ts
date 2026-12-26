import { describe, expect, it, vi } from "vitest";
import { deferred, fakeAccessToken, fakeFetch, json, type FetchHandler } from "../../../test/fake-fetch";
import { jobIdOf, jobIdsOf } from "../../../test/usage-jobs";
import { openCookieSession } from "../../client/cookie-session";
import { RawFile } from "../../client/api";
import type { Session } from "../../client/session";
import { sessionLog } from "../../client/session-log";
import { ACT_ROUTE, ACT_SILENCE_LIMIT_MS, ACT_STREAM_TYPE, ACT_WORKING_LINE, actPhaseLine, actResultLine } from "../../domain/act-stream";
import { JOB_HEADER, parseJobContext } from "../../domain/usage/job-context";
import { changeMade, createJobs, NO_ANSWER_TEXT, openJob, USAGE_ROUTE, withJob } from "./job";

function devSession(): Session {
  const opened = openCookieSession({ cookie: `ss_access=${fakeAccessToken()}`, hostname: "acme.dev.schemeserve.com" });
  if (!opened.ok) throw new Error("no session");
  return opened.session;
}

describe("the job in the browser", () => {
  it("gives each job its own id", () => {
    expect(openJob({ browserInputKind: "pasted" }).jobId).not.toBe(openJob({ browserInputKind: "pasted" }).jobId);
  });

  it("adds the header, and keeps the request as it is", async () => {
    const fake = fakeFetch(() => json(200, {}));
    const job = openJob({ browserInputKind: "docx", browserInputBytes: 9 });
    const init: RequestInit = { method: "POST", credentials: "same-origin", headers: { "content-type": "application/json" }, body: "{}" };
    await withJob(fake.fetch, job)("/synthetic", init);
    const [call] = fake.calls;
    const headers = new Headers(call!.init.headers);
    expect(parseJobContext(headers.get(JOB_HEADER))).toEqual(job);
    expect(headers.get("content-type")).toBe("application/json");
    expect(call!.init).toMatchObject({ method: "POST", credentials: "same-origin", body: "{}" });
    // The init of the caller stays as it was.
    expect(init.headers).toEqual({ "content-type": "application/json" });
  });

  it("opens a job that sends no header when the browser gives no id", () => {
    vi.spyOn(crypto, "randomUUID").mockImplementationOnce(() => {
      throw new TypeError("synthetic");
    });
    const { fetch } = fakeFetch(() => json(200, {}));
    expect(withJob(fetch, openJob())).toBe(fetch);
    vi.restoreAllMocks();
  });

  it("sends no header with no job, or with an id that is not a GUID", () => {
    const { fetch } = fakeFetch(() => json(200, {}));
    expect(withJob(fetch, null)).toBe(fetch);
    expect(withJob(fetch, { jobId: "12345" })).toBe(fetch);
  });
});

// Slice 14 Task 12: the jobs of one workflow send one summary each.
describe("the jobs of a workflow", () => {
  const EVENT = "0b7c2f4e-1a2d-4c3b-9e8f-5a6b7c8d9e01";
  const measured = () => new Response("{}", { headers: { "X-Assist-Usage-Event": EVENT } });

  function setup(handler: FetchHandler = measured) {
    let time = 1000;
    const identity = { userId: 42 } as Session["identity"];
    const session = { identity, current: vi.fn<Session["current"]>(() => identity), checkCookie: vi.fn<NonNullable<Session["checkCookie"]>>(() => "kept") };
    const fake = fakeFetch((url, init) => (url === USAGE_ROUTE ? new Response(null, { status: 204 }) : handler(url, init)));
    const jobs = createJobs("ingestion", session as unknown as Session, fake.fetch, () => time);
    const sent = () => fake.calls.filter((call) => call.url === USAGE_ROUTE);
    const bodies = () => sent().map((call) => JSON.parse(String(call.init.body)) as Record<string, unknown>);
    return { jobs, fake, session, sent, bodies, pass: (ms: number) => void (time += ms) };
  }

  it("counts the replies that name a usage event, and sends one summary with the time and the input", async () => {
    const replies = [measured, () => json(502, {}), measured];
    const { jobs, sent, bodies, pass } = setup(() => replies.shift()!());
    const job = jobs.open({ browserInputKind: "docx", browserInputBytes: 9 });
    for (let index = 0; index < 3; index += 1) await jobs.send(job)("/synthetic", { method: "POST" });
    pass(2500.4);
    jobs.update({ ...job, browserInputChars: 12 });
    // The input of the summary is that of the last update, not that of the job that end gets.
    jobs.end(job, "confirmed");
    jobs.end(job, "failed");
    expect(bodies()).toEqual([
      { jobId: job.jobId, workflow: "ingestion", outcome: "confirmed", browserMs: 2500, browserEvents: 2, browserInputKind: "docx", browserInputBytes: 9, browserInputChars: 12 },
    ]);
    expect(sent()[0]!.init).toMatchObject({ method: "POST", credentials: "same-origin", keepalive: true, headers: { "content-type": "application/json" } });
    // The summary is not an act or a convert call, so it has no job header.
    expect(new Headers(sent()[0]!.init.headers).has(JOB_HEADER)).toBe(false);
  });

  // Slice 11 Task 36: each act call goes through here, so each caller gets the status and the body of the envelope.
  it("asks for the streamed form of an act call, and gives the reply of its envelope with its status, its log lines, and its event", async () => {
    const line = actResultLine({ status: 502, body: { error: "unavailable", message: "Synthetic." }, usageEvent: EVENT });
    const fake = fakeFetch((url) => (url === USAGE_ROUTE ? new Response(null, { status: 204 }) : new Response(`${ACT_WORKING_LINE}${line}`, { headers: { "content-type": ACT_STREAM_TYPE } })));
    const session = devSession();
    const jobs = createJobs("scheme-edit", session, fake.fetch);
    const job = jobs.open();
    const reply = await jobs.send(job)(ACT_ROUTE, { method: "POST", headers: { accept: "application/json" }, body: "{}" });
    expect(new Headers(fake.calls[0]!.init.headers).get("accept")).toContain(ACT_STREAM_TYPE);
    expect([reply.status, await reply.json()]).toEqual([502, { error: "unavailable", message: "Synthetic." }]);
    expect(sessionLog(session).lines.map(({ status, code }) => [status, code])).toEqual([[502, "http"], [502, "unavailable"]]);
    jobs.end(job, "failed");
    expect(JSON.parse(String(fake.calls.at(-1)!.init.body))).toMatchObject({ browserEvents: 1 });
  });

  // Slice 11 Task 38.
  it("gives the phase of its open act calls, and no call after a reply or an abort", async () => {
    const open: ReadableStreamDefaultController<Uint8Array>[] = [];
    const fake = fakeFetch((_url, init) => {
      const body = new ReadableStream<Uint8Array>({
        start(controller) {
          open.push(controller);
          init.signal?.addEventListener("abort", () => controller.error(new DOMException("synthetic", "AbortError")));
        },
      });
      return new Response(body, { headers: { "content-type": ACT_STREAM_TYPE } });
    });
    const jobs = createJobs("ingestion", devSession(), fake.fetch);
    const stop = new AbortController();
    const send = jobs.send(jobs.open());
    const [one, two] = [send(ACT_ROUTE, { method: "POST" }), send(ACT_ROUTE, { method: "POST", signal: stop.signal }).catch((error: unknown) => error)];
    await vi.waitFor(() => expect(open).toHaveLength(2));
    open[0]!.enqueue(new TextEncoder().encode(ACT_WORKING_LINE + actPhaseLine("writing")));
    await vi.waitFor(() => expect(jobs.progress.get()).toEqual({ atWork: 2, phase: "working" }));
    stop.abort();
    expect(await two).toBeInstanceOf(DOMException);
    await vi.waitFor(() => expect(jobs.progress.get()).toEqual({ atWork: 1, phase: "writing" }));
    open[0]!.enqueue(new TextEncoder().encode(actResultLine({ status: 200, body: {} })));
    expect((await one).status).toBe(200);
    expect(jobs.progress.get()).toEqual({ atWork: 0 });
  });

  it("gives a dead connection of an act call as a silent call, and makes no line at work", async () => {
    vi.useFakeTimers();
    try {
      const jobs = createJobs("ingestion", devSession(), fakeFetch(() => new Promise<Response>(() => undefined)).fetch);
      const sent = jobs.send(jobs.open())(ACT_ROUTE, { method: "POST" });
      await vi.advanceTimersByTimeAsync(ACT_SILENCE_LIMIT_MS);
      const reply = await sent;
      expect(reply.status).toBe(502);
      expect(await reply.json()).toEqual({ error: "unavailable", message: NO_ANSWER_TEXT, silent: true });
      expect(jobs.progress.get()).toEqual({ atWork: 0 });
    } finally {
      vi.useRealTimers();
    }
  });

  it("asks for no other form for a route that is not act", async () => {
    const fake = fakeFetch(() => json(200, {}));
    await createJobs("chat", devSession(), fake.fetch).send(null)("/apps/assist/api/chat", { headers: { accept: "x/y" } });
    expect(new Headers(fake.calls[0]!.init.headers).get("accept")).toBe("x/y");
  });

  it("does not add the reply of one job to another job", async () => {
    const { jobs, bodies } = setup();
    const [one, two] = [jobs.open(), jobs.open()];
    await jobs.send(one)("/synthetic", {});
    jobs.end(two, "failed");
    jobs.end(one, "failed");
    expect(bodies().map((body) => [body.jobId, body.browserEvents])).toEqual([[two.jobId, 0], [one.jobId, 1]]);
  });

  it("leave sends each open job as abandoned, with its latest input, and no job a second time", () => {
    const { jobs, bodies } = setup();
    const [done, open] = [jobs.open(), jobs.open()];
    jobs.end(done, "confirmed");
    jobs.update({ ...open, browserInputChars: 5 });
    jobs.leave();
    jobs.leave();
    jobs.update(open);
    jobs.end(open, "confirmed");
    expect(bodies().map((body) => [body.jobId, body.outcome, body.browserInputChars])).toEqual([[done.jobId, "confirmed", undefined], [open.jobId, "abandoned", 5]]);
  });

  it("endIfCalled sends a job with a call, also a failed call, and closes a job with none", async () => {
    const { jobs, bodies } = setup(() => Promise.reject(new Error("synthetic")));
    const [quiet, called] = [jobs.open(), jobs.open()];
    await expect(jobs.send(called)("/synthetic", {})).rejects.toThrow("synthetic");
    jobs.endIfCalled(quiet, "failed");
    jobs.endIfCalled(called, "failed");
    jobs.leave();
    expect(bodies().map((body) => [body.jobId, body.browserEvents])).toEqual([[called.jobId, 0]]);
  });

  it.each<[string, (parts: ReturnType<typeof setup>) => void]>([
    ["the session ended", ({ session }) => session.current.mockReturnValue(undefined)],
    ["the cookie is of another user or site", ({ session }) => session.checkCookie.mockReturnValue("ended")],
  ])("sends none when %s", (_name, change) => {
    const parts = setup();
    const job = parts.jobs.open();
    change(parts);
    parts.jobs.end(job, "confirmed");
    parts.jobs.leave();
    expect(parts.sent()).toEqual([]);
  });

  it.each<[string, () => Promise<Response>]>([
    ["rejects", () => Promise.reject(new Error("synthetic"))],
    ["throws", () => { throw new Error("synthetic"); }],
    ["gives a 429", async () => json(429, {})],
  ])("a send that %s changes nothing, and is not tried again", async (_name, reply) => {
    const identity = {} as Session["identity"];
    const send = vi.fn(reply);
    const jobs = createJobs("ingestion", { identity, current: () => identity } as unknown as Session, send);
    const job = jobs.open();
    expect(() => jobs.end(job, "confirmed")).not.toThrow();
    await Promise.resolve();
    jobs.end(job, "confirmed");
    expect(send).toHaveBeenCalledTimes(1);
  });

  it("a reply that comes after the summary changes nothing", async () => {
    const reply = deferred<Response>();
    const { jobs, bodies } = setup(() => reply.promise);
    const job = jobs.open();
    const call = jobs.send(job)("/synthetic", {});
    jobs.end(job, "not-confirmed");
    reply.resolve(measured());
    expect((await call).status).toBe(200);
    expect(bodies()).toMatchObject([{ browserEvents: 0 }]);
  });

  // Slice 14 Task 13: the SchemeServe calls of a job, and a change that SchemeServe made.
  it("clientOf sends the job id, counts as a call for endIfCalled, and adds no usage event", async () => {
    const { jobs, fake, bodies } = setup();
    const session = devSession();
    const own = createJobs("export", session, fake.fetch, () => 0);
    const job = own.open();
    await own.clientOf(job).get("/schemes/55");
    expect(jobIdOf(fake.calls[0]!)).toBe(job.jobId);
    own.endIfCalled(job, "failed");
    expect(bodies()).toEqual([{ jobId: job.jobId, workflow: "export", outcome: "failed", browserMs: 0, browserEvents: 0 }]);
    // The client of an ended job keeps its id. With no job, the client sends no id.
    await own.clientOf(job).get("/schemes/55");
    await own.clientOf(undefined).get("/schemes/55");
    expect(jobIdsOf(fake.calls).slice(1)).toEqual([job.jobId, undefined]);
    jobs.leave();
    expect(bodies()).toHaveLength(1);
  });

  it("clientOf tells of each write that SchemeServe took, not of a read or a refused write", async () => {
    let status = 200;
    const fake = fakeFetch(() => json(status, {}));
    const own = createJobs("import", devSession(), fake.fetch);
    const onWrite = vi.fn();
    const client = own.clientOf(own.open(), onWrite);
    await client.get("/schemes/55");
    status = 400;
    await client.post("/insurers/", {});
    expect(onWrite).not.toHaveBeenCalled();
    status = 200;
    await client.post("/insurers/", {});
    expect(onWrite).toHaveBeenCalledTimes(1);
  });

  it("clientOf does not tell of a file upload, because it makes no change of its own", async () => {
    const fake = fakeFetch(() => json(200, {}));
    const own = createJobs("import", devSession(), fake.fetch);
    const onWrite = vi.fn();
    const result = await own.clientOf(own.open(), onWrite).post("/fileuploads/upload", new RawFile("synth.txt", new Blob(["x"])));
    expect(result.ok).toBe(true);
    expect(onWrite).not.toHaveBeenCalled();
  });

  it("a job whose change was made ends as confirmed on each way to end", () => {
    const { jobs, bodies } = setup();
    const [ended, left] = [jobs.open(), jobs.open()];
    jobs.made(ended);
    jobs.made(left);
    jobs.end(ended, "failed");
    jobs.leave();
    jobs.made(ended);
    expect(bodies().map(({ jobId, outcome }) => [jobId, outcome])).toEqual([[ended.jobId, "confirmed"], [left.jobId, "confirmed"]]);
  });

  it("a change is made when a step is done or held, or when only its read-back differs", () => {
    expect(changeMade([{ n: 1, state: "failed" }, { n: 2, state: "not run" }])).toBe(false);
    expect(changeMade([{ n: 1, state: "outcome unknown" }])).toBe(false);
    expect(changeMade([{ n: 1, state: "failed", check: "differs" }])).toBe(true);
    expect(changeMade([{ n: 1, state: "held" }])).toBe(true);
    expect(changeMade([{ n: 1, state: "done" }, { n: 2, state: "failed" }])).toBe(true);
  });
});
