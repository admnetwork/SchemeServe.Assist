import { describe, expect, it } from "vitest";
import { createSessionLog, droppedText, errorCodeOf, MAX_LINES, type LogInput } from "./log";

// The session log (slice 13 Task 21). All names and values are made up.

const GUID = "3f0c5a1e-6b2d-4c7f-8a9e-1d2c3b4a5f60";
const CLIENT = "Zebedee Quill";
const TOOLS = [{ name: "find_scheme" }];
const logAt = (at = 1000) => createSessionLog(() => at);

describe("createSessionLog", () => {
  it("keeps the action, the stage, the route, the status, the time, the code, and the correlation id of a request", () => {
    const log = logAt();
    log.add({ kind: "request", method: "GET", url: "/schemes/55", stage: "sent", status: 500, ms: 12.4, code: "http", correlationId: GUID });
    expect(log.read()).toEqual({
      lines: [{ at: 1000, action: "read", stage: "sent", route: "GET /schemes/{id}", status: 500, ms: 12, code: "http", correlationId: GUID }],
      dropped: 0,
    });
  });

  it("keeps a step, a tool, and a chat reply", () => {
    const log = logAt();
    log.add({ kind: "step", operation: "question-set.save", code: "step-failed" });
    log.add({ kind: "tool", name: "find_scheme", tools: TOOLS, ms: 3 });
    log.add({ kind: "chat", code: "time-limit" });
    expect(log.read().lines).toEqual([
      { at: 1000, action: "step", stage: "question-set.save", code: "step-failed" },
      { at: 1000, action: "tool", stage: "find_scheme", ms: 3 },
      { at: 1000, action: "chat", stage: "reply", code: "time-limit" },
    ]);
  });

  // The types stop these values in the code. This is the check at run time, for a value that comes from outside.
  it.each<[string, Record<string, unknown>]>([
    ["a method", { kind: "request", method: CLIENT, url: "/schemes/55", stage: "sent" }],
    ["a path", { kind: "request", method: "GET", url: `/${CLIENT}`, stage: "sent" }],
    ["a stage", { kind: "request", method: "GET", url: "/schemes/55", stage: CLIENT }],
    ["an operation", { kind: "step", operation: CLIENT }],
    ["a tool name", { kind: "tool", name: CLIENT, tools: TOOLS }],
    ["a kind", { kind: CLIENT }],
    ["a code", { kind: "chat", code: CLIENT }],
    ["a status", { kind: "chat", status: CLIENT }],
    ["a time", { kind: "chat", ms: CLIENT }],
    ["a correlation id", { kind: "chat", correlationId: CLIENT }],
    ["a field that the log does not know", { kind: "chat", message: CLIENT, body: { name: CLIENT }, [CLIENT]: CLIENT }],
  ])("keeps no client data from %s", (_name, input) => {
    const log = logAt();
    log.add(input as unknown as LogInput);
    expect(JSON.stringify(log.read())).not.toMatch(/zebedee|quill/i);
  });

  it.each([99, 600, 200.5, 7700900123, Number.NaN])("keeps no status %s, because it is not an HTTP status", (status) => {
    const log = logAt();
    log.add({ kind: "chat", status });
    expect(log.read().lines).toEqual([{ at: 1000, action: "chat", stage: "reply" }]);
  });

  it.each([-1, Number.NaN, Number.POSITIVE_INFINITY, 7700900123])("keeps no time %s", (ms) => {
    const log = logAt();
    log.add({ kind: "chat", ms });
    expect(log.read().lines).toEqual([{ at: 1000, action: "chat", stage: "reply" }]);
  });

  it("keeps the number of a call, and no other value there", () => {
    const log = logAt();
    log.add({ kind: "chat", call: 7 });
    for (const call of [CLIENT, 0, -1, 1.5, Number.NaN]) log.add({ kind: "chat", call } as LogInput);
    expect(log.read().lines.map(({ call }) => call)).toEqual([7, undefined, undefined, undefined, undefined, undefined]);
  });

  it("keeps the last lines only, and counts the lines that went away", () => {
    let at = 0;
    const log = createSessionLog(() => (at += 1));
    for (let n = 0; n < MAX_LINES + 3; n += 1) log.add({ kind: "chat" });
    const { lines, dropped } = log.read();
    expect(lines).toHaveLength(MAX_LINES);
    expect(lines[0].at).toBe(4);
    expect(dropped).toBe(3);
    expect(droppedText(dropped)).toBe(`The log keeps the last ${MAX_LINES} lines of the session. 3 older lines went away.`);
    expect(droppedText(1)).toBe(`The log keeps the last ${MAX_LINES} lines of the session. 1 older line went away.`);
    expect(droppedText(0)).toBe("");
  });

  it("gives a copy, so a reader cannot change the log", () => {
    const log = logAt();
    log.add({ kind: "chat" });
    const { lines } = log.read();
    (lines as unknown[]).push("x");
    expect(() => Object.assign(lines[0], { stage: CLIENT })).toThrow();
    expect(log.read().lines).toEqual([{ at: 1000, action: "chat", stage: "reply" }]);
  });
});

describe("errorCodeOf", () => {
  it("knows the codes of the list only", () => {
    expect(errorCodeOf("too_large_for_model")).toBe("too_large_for_model");
    // The kinds of the view and work tools of Task 15.
    for (const kind of ["incomplete", "not-read", "not-opened"]) expect(errorCodeOf(kind)).toBe(kind);
    for (const value of [CLIENT, "", undefined, null, 5, { error: "http" }, ["http"]]) expect(errorCodeOf(value)).toBe("other");
  });
});
