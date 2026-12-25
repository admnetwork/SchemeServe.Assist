import { describe, expect, it } from "vitest";
import { callFor, portsWith } from "../../../../test/chat-reads";
import { createLabels } from "../../privacy/labels";
import { createSessionLog, ERROR_CODES, type LogInput, type LogLine, type SessionLogView } from "../../session-log/log";
import { HELP, HELP_TOPICS } from "../help";
import { CHAT_TOOLS, runCall } from "../registry";
import type { ChatState } from "../tool";

// The tools that explain Assist: the session log and the help (slice 13 Task 22). All values are made up.

const STATE: ChatState = { environment: "dev" };
const GUID = "0f8fad5b-d9cb-469f-a165-70867728950e";
const read = (url: string, over: Partial<LogInput> = {}): LogInput => ({ kind: "request", method: "GET", url, stage: "sent", status: 200, ms: 12, ...over }) as LogInput;
const FAILED = read("https://api.dev.schemeserve.com/rules?schemeId=12", { status: 500, ms: 812, code: "http", correlationId: GUID });
const tool = (name: string, over: Partial<LogInput> = {}): LogInput => ({ kind: "tool", name, tools: CHAT_TOOLS, ...over }) as LogInput;

function logOf(...inputs: LogInput[]): SessionLogView {
  const log = createSessionLog(() => new Date(2026, 11, 24, 14, 2, 31).getTime());
  for (const input of inputs) log.add(input);
  return log.read();
}
const askLog = (view: SessionLogView, state: ChatState = STATE) => runCall(callFor("read_session_log", {}), state, { ...portsWith({}), log: () => view });
const askHelp = (args: unknown = {}, state: ChatState = STATE) => runCall(callFor("read_help", args), state, portsWith({}));
const linesOf = (text: string) => text.split("\n").filter((line) => /^\d\d:\d\d:\d\d /.test(line));

describe("read_session_log", () => {
  it("names the step, the status, and what the person can do after a failed read", async () => {
    const outcome = await askLog(logOf(FAILED, tool("read_rules", { status: 500, code: "http" })));
    expect(outcome).toMatchObject({ state: "done", line: "Read 2 lines of the session log, 2 with an error" });
    const [request, call] = linesOf(outcome.text);
    expect(request).toBe('14:02:31 read, sent, GET /rules, status 500, 812 ms, error http. Next: SchemeServe had a fault. The person can try the read again. If it fails again, the person can press "Report a problem" below the message box.');
    expect(call).toMatch(/^14:02:31 tool, read_rules, status 500, error http\. Next: SchemeServe had a fault\./);
  });

  it("gives no id of a call and no part of a URL", async () => {
    const { text } = await askLog(logOf(read("https://api.dev.schemeserve.com/clients?Search=Quillet", { status: 500, code: "http", correlationId: GUID })));
    expect(text).not.toMatch(/Quillet|schemeserve\.com|0f8fad5b/);
  });

  it("needs no source, so it runs with each source off", async () => {
    expect(await askLog(logOf(FAILED), { ...STATE, shares: { scheme: 0, case: 0, submission: 0 } })).toMatchObject({ state: "done" });
  });

  it("says plainly when no line has an error, and when the log is empty", async () => {
    const good = await askLog(logOf(read("/schemes/12"), tool("open_scheme")));
    expect(good).toMatchObject({ state: "done", line: "Read 2 lines of the session log, with no error" });
    expect(good.text).toContain("No line of the log has an error.");
    expect(good.text).not.toContain("Next:");
    const empty = await askLog(logOf());
    expect(empty).toMatchObject({ state: "done", line: "The session log is empty" });
    expect(empty.text).toContain("The log is empty");
  });

  it("gives the last 20 lines, the count of the rest, and the last errors before them", async () => {
    const good = Array.from({ length: 30 }, () => read("/schemes/12"));
    const { text } = await askLog(logOf(...Array.from({ length: 7 }, () => FAILED), ...good));
    expect(linesOf(text)).toHaveLength(25);
    expect(text).toContain("The log has 37 lines. These are the last 20, the oldest first.");
    expect(text).toContain("The 17 lines before them have 7 failures. These are the last 5 of those:");
    expect(text.length).toBeLessThan(5_000);
  });

  it("keeps an earlier failed read when lines with no fault come after it", async () => {
    const usage = read("/apps/assist/api/usage", { method: "POST", stage: "chat", status: 404, code: "http" } as Partial<LogInput>);
    const noFault: LogInput[] = [
      ...Array.from({ length: 6 }, () => usage),
      ...(["many-calls", "model-calls", "repeated-call", "stopped"] as const).map((code) => ({ kind: "chat", code }) as LogInput),
      read("/schemes/12", { status: undefined, code: "dropped" }),
      { kind: "step", operation: "question-set.publish", code: "step-not-run" },
    ];
    const { text } = await askLog(logOf(FAILED, ...noFault, ...Array.from({ length: 20 }, () => read("/schemes/12"))));
    expect(text).toContain("have 1 failure. This is that line:");
    expect(linesOf(text).at(-1)).toContain("GET /rules, status 500");
  });

  // Each status and each code of a sent write.
  it("never says to repeat a write that went out and failed", async () => {
    const at = 0;
    const lines: LogLine[] = [undefined, 200, 400, 401, 403, 404, 409, 413, 422, 429, 500, 503].flatMap((status) =>
      [undefined, ...ERROR_CODES].flatMap((code) => (code === undefined && (status ?? 0) < 400 ? [] : [{ at, action: "write", stage: "sent", route: "POST /quote", status, code } as LogLine])));
    expect(lines.length).toBeGreaterThan(500);
    for (const line of lines) {
      const [shown] = linesOf((await askLog({ lines: [line], dropped: 0 })).text);
      expect(shown, JSON.stringify(line)).toContain("The page shows the result. The person must read the record again before another Confirm.");
      expect(shown, JSON.stringify(line)).not.toMatch(/try|wait a minute|can ask|can send/i);
    }
  });

  // Each failure of a read and of a tool after a write. "Try again" with no object can mean the write.
  it("warns of the earlier write in each failed read and tool line", async () => {
    const write: LogLine = { at: 0, action: "write", stage: "sent", route: "POST /quote", status: 200 };
    const failures = [[401, "unauthorized"], [403, "http"], [404, "http"], [429, "http"], [500, "http"], [undefined, "timeout"], [undefined, "network"], [418, "http"]] as const;
    for (const [status, code] of failures)
      for (const from of [{ action: "read", stage: "sent", route: "GET /rules" }, { action: "tool", stage: "read_rules" }] as const) {
        const line = { at: 0, ...from, status, code } as LogLine;
        const shown = linesOf((await askLog({ lines: [write, line], dropped: 0 })).text)[1];
        expect(shown, JSON.stringify(line)).toContain("A write ran before this. The person must read the record again before another Confirm.");
        expect(shown, JSON.stringify(line)).not.toMatch(/try again/i);
        if (status === 429) expect(shown).toContain("wait a minute and then try the read again.");
        expect(linesOf((await askLog({ lines: [line], dropped: 0 })).text)[0]).not.toContain("A write ran");
      }
  });

  it("says that a write can have run when older lines went away", async () => {
    const { lines } = logOf(FAILED);
    expect(linesOf((await askLog({ lines, dropped: 1 })).text)[0]).toContain("A write can have run before this. The person must read the record again before another Confirm.");
    expect((await askLog({ lines, dropped: 0 })).text).not.toContain("before this");
  });

  it("always shows the earlier failed writes, with a limit and a count", async () => {
    const write = (status: number): LogInput => ({ kind: "request", method: "POST", url: "/quote", stage: "sent", status, code: "http" });
    const good = Array.from({ length: 20 }, () => read("/schemes/12"));
    const failed = Array.from({ length: 7 }, () => FAILED);
    const one = (await askLog(logOf(write(500), ...failed, ...good))).text;
    expect(one).toContain("The 8 lines before them have 1 failed write. This is that line:");
    expect(one).toContain("They have 7 other failures. These are the last 5 of those:");
    expect(linesOf(one)).toHaveLength(26);
    expect(linesOf(one)[20]).toContain("write, sent, POST /quote, status 500");
    const many = (await askLog(logOf(...Array.from({ length: 6 }, () => write(503)), ...failed, ...good))).text;
    expect(many).toContain("have 6 failed writes. These are the last 5 of those:");
    expect(linesOf(many)).toHaveLength(30);
  });

  it("does not say that the session cannot write for a path that the client refused", async () => {
    const [line] = linesOf((await askLog(logOf({ kind: "request", method: "POST", url: "/questionsets/scheme/12", stage: "not-sent", code: "read-only" }))).text);
    expect(line).toContain("Assist did not send this call, so SchemeServe did not get it.");
    expect(line).not.toContain("cannot write");
  });

  it("says when older lines went away", async () => {
    const { text } = await askLog({ lines: logOf(FAILED).lines, dropped: 3 });
    expect(text).toContain("3 older lines went away.");
  });

  // Each write can have landed when its reply is not clear, so "try again" is wrong for it.
  it.each([
    ["a fault", { status: 500, code: "http" }],
    ["no answer in time", { code: "timeout" }],
    ["a lost connection", { code: "network" }],
    ["an old token after the send", { status: 401, code: "unauthorized-after-send" }],
  ] as const)("does not say to try a write again after %s", async (_label, over) => {
    const { text } = await askLog(logOf({ kind: "request", method: "POST", url: "/questionsets/scheme/12", stage: "sent", ...over }));
    expect(text).toContain("SchemeServe can have applied this write, or a part of it.");
    expect(text).not.toMatch(/try again/i);
  });

  it.each([
    [{ kind: "request", method: "GET", url: "/schemes/12", stage: "sent", status: 403, code: "http" }, /has no access/],
    [{ kind: "request", method: "GET", url: "/schemes/12", stage: "sent", status: 404, code: "http" }, /did not find/],
    [{ kind: "request", method: "POST", url: "/questionsets/scheme/12", stage: "not-sent", code: "read-only" }, /did not send this call/],
    [{ kind: "request", method: "POST", url: "/apps/assist/api/chat", stage: "chat", status: 429 }, /wait a minute/],
    [{ kind: "request", method: "POST", url: "/apps/assist/api/usage", stage: "chat", status: 404, code: "http" }, /changes nothing for the person/],
    [{ kind: "request", method: "POST", url: "/apps/assist/api/chat", stage: "chat", status: 500 }, /The Assist server had a fault/],
    [{ kind: "step", operation: "question-set.publish", code: "step-outcome-unknown" }, /can have applied this step/],
    [{ kind: "step", operation: "question-set.publish", code: "step-not-run" }, /did not run/],
    [{ kind: "tool", name: "read_case", tools: CHAT_TOOLS, code: "refused" }, /Code refused this call/],
    [{ kind: "chat", code: "time-limit" }, /smaller question/],
    [{ kind: "request", method: "POST", url: "/apps/assist/api/transcribe", stage: "chat", status: 504, code: "time-limit" }, /record a shorter part/],
    [{ kind: "chat", code: "repeated-call" }, /The chat paused\. The person can ask for the rest in a new message\./],
    [{ kind: "step", operation: "quote.create", code: "step-held" }, /SchemeServe has this write\. The page shows the record\. The person must not confirm it again\./],
  ] as [LogInput, RegExp][])("knows the cause of %j", async (input, next) => {
    expect(linesOf((await askLog(logOf(input))).text)[0]).toMatch(next);
  });

  it.each([
    [{ kind: "request", method: "GET", url: "/schemes/12", stage: "sent", status: 418, code: "http" }],
    [{ kind: "chat", code: "unexpected" }],
    [{ kind: "tool", name: "read_rules", tools: CHAT_TOOLS, code: "other" }],
  ] as [LogInput][])("says that the cause of %j is unknown", async (input) => {
    expect(linesOf((await askLog(logOf(input))).text)[0]).toContain("Next: Assist does not know the cause.");
  });

  it("holds nothing that Hide personal data changes", async () => {
    const { text } = await askLog(logOf(FAILED, read("/schemes/12"), tool("read_rules", { status: 500, code: "http" })));
    expect(createLabels().hideData(text)).toBe(text);
  });
});

describe("read_help", () => {
  it("lists each topic with its text, and points at the topics", async () => {
    const outcome = await askHelp();
    expect(outcome).toMatchObject({ state: "done", line: `Read the help of Assist: ${HELP_TOPICS.length} topics` });
    for (const topic of HELP_TOPICS) expect(outcome.text).toContain(`- ${topic}: ${HELP[topic].what}`);
    expect(outcome.text.length).toBeLessThan(3_000);
  });

  it("says who publishes, and where", async () => {
    const { text } = await askHelp({ topic: "publish" });
    expect(text).toContain("You cannot publish");
    expect(text).toMatch(/Only the person can publish/);
    expect(text).toMatch(/"Change"/);
    expect(text).toMatch(/in SchemeServe, outside Assist/);
  });

  it("gives the tools of a topic with the help text of the registry", async () => {
    const { text } = await askHelp({ topic: "case" });
    for (const { name, help } of CHAT_TOOLS) expect(text.includes(help), name).toBe(HELP.case.tools.includes(name));
  });

  it("gives a small text for each topic, with no source and with a hidden choice", async () => {
    for (const topic of HELP_TOPICS) {
      const outcome = await askHelp({ topic }, { ...STATE, hide: true, shares: { scheme: 0, case: 0, submission: 0 } });
      expect(outcome.state).toBe("done");
      expect(outcome.text.length, topic).toBeLessThan(2_500);
      expect(createLabels().hideData(outcome.text)).toBe(outcome.text);
    }
  });
});

describe("the conditions in the help", () => {
  it.each([
    ["change", /with the Saved version open/],
    ["publish", /session that cannot write has no Confirm/],
    ["rules", /search for a scheme.*"Rules" button/],
    ["case", /in a session that can write.*only while the scheme of the case is open/],
    ["submission", /If the person started the load, the first validation check runs by itself after it, also with open decisions\. If the chat started the load, no validation check runs before the person presses a button for it, such as "Check now"\. In both cases, a check then runs by itself after a change, when no decision is open\. Each check stores a copy.*no quote is written before that/],
    ["start", /On Cover case of a renewable scheme/],
    ["not-in-assist", /quote, an adjustment, or a renewal.*"Load endorsements".*"Import a bundle".*change of a system id.*updates only the test values of rules.*blocks the change/],
    ["answer-sets", /Its name has "Check" and the number of the sets/],
    ["chat", /Only the person can copy or download a report\. Assist sends it to nobody\./],
  ] as const)("%s names its condition", async (topic, condition) => {
    expect((await askHelp({ topic })).text.replaceAll("\n", " ")).toMatch(condition);
  });
});

describe("the completeness of the help", () => {
  it("has each tool of the registry in one topic, and no other name", () => {
    const listed = HELP_TOPICS.flatMap((topic) => [...HELP[topic].tools]);
    expect(listed.sort()).toEqual(CHAT_TOOLS.map(({ name }) => name).sort());
  });

  it.each(HELP_TOPICS)("%s says what it is and where it is", (topic) => {
    expect(HELP[topic].what.trim()).not.toBe("");
    expect(HELP[topic].where.trim()).not.toBe("");
  });
});
