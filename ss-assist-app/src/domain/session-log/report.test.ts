import { describe, expect, it } from "vitest";
import { createSessionLog, MAX_LINES, type SessionLogView } from "./log";
import { idText, problemReport, reportFileName, type ReportInput } from "./report";

// The file of "Report a problem" (slice 13 Task 23). All values are made up.

const AT = new Date("2026-12-24T13:31:00Z");
const ID = "0b9e4f0a-6a53-4c6e-9a5e-2f0d8f3c1a77";
const EMPTY: SessionLogView = { lines: [], dropped: 0 };
const BASE: ReportInput = {
  words: { wanted: "Export the scheme.", happened: "Nothing.", expected: "A file." },
  environment: "dev",
  version: "Assist abc1234",
  at: AT,
  log: EMPTY,
};

function logOf(add: (log: ReturnType<typeof createSessionLog>) => void): SessionLogView {
  const log = createSessionLog(() => Date.parse("2026-12-24T13:30:05.120Z"));
  add(log);
  return log.read();
}
const url = "https://api.dev.schemeserve.com/clients?search=Exampleton";

describe("problemReport", () => {
  it("has the parts of the spec, in order", () => {
    const log = logOf((given) => given.add({ kind: "request", method: "GET", url, stage: "sent", status: 500, ms: 120, code: "http", correlationId: ID }));
    const text = problemReport({ ...BASE, scheme: { schemeId: 40055, version: "saved" }, log });
    const order = [
      "## What I wanted", "> Export the scheme.", "## What happened", "> Nothing.", "## What I expected", "> A file.",
      "- Environment: dev", "- Version of Assist: Assist abc1234", "- Scheme: 40055, Saved", "- Time of this report: 2026-12-24T13:31:00.000Z",
      "## Session log", `| 2026-12-24T13:30:05.120Z | read | sent | GET /clients | 500 | 120 ms | http |  | ${ID} |`,
    ].map((part) => text.indexOf(part));
    expect(order.every((at) => at >= 0)).toBe(true);
    expect([...order].sort((a, b) => a - b)).toEqual(order);
    expect(text).not.toContain("Exampleton");
    expect(text).not.toContain("## Conversation");
  });

  it("says what is not there: words, a scheme, and lines of the log", () => {
    const text = problemReport({ ...BASE, words: { wanted: " ", happened: "", expected: "" } });
    expect(text.match(/> Not given\./g)).toHaveLength(3);
    for (const part of ["- Scheme: none open", "The session log is empty."]) expect(text).toContain(part);
    expect(text).not.toContain("| Time |");
  });

  it("gives the route, the status, and the time of a request with no correlation id, and says that the id is missing", () => {
    const log = logOf((given) => {
      given.add({ kind: "request", method: "GET", url, stage: "sent", status: 404, ms: 9, code: "http" });
      given.add({ kind: "chat", code: "stopped" });
    });
    const text = problemReport({ ...BASE, log });
    expect(text).toContain("| 2026-12-24T13:30:05.120Z | read | sent | GET /clients | 404 | 9 ms | http |  | missing |");
    // A line that is not a request has no id to miss.
    expect(text).toContain("| 2026-12-24T13:30:05.120Z | chat | reply |  |  |  | stopped |  |  |");
    expect(text).toContain("Requests with no correlation id: 1. To find such a request, use its route, its status, and its time.");
    expect(log.lines.map(idText)).toEqual(["missing", ""]);
  });

  it("says when older lines went away", () => {
    const log = logOf((given) => {
      for (let n = 0; n < MAX_LINES + 2; n += 1) given.add({ kind: "chat" });
    });
    expect(problemReport({ ...BASE, log })).toContain("2 older lines went away.");
  });

  it("keeps the words inside their quote, so that they cannot look like a line of the log", () => {
    const forged = "Fine.\r\n## Session log\n\n| 2026 | made-up |\u2028# Title\rEnd";
    const text = problemReport({ ...BASE, words: { ...BASE.words, happened: forged } });
    expect(text).toContain("> Fine.\n> ## Session log\n> \n> | 2026 | made-up |\n> # Title\n> End");
    expect(text.split("\n").filter((line) => line === "## Session log")).toHaveLength(1);
  });

  it("has the conversation only when the person adds it, with a warning", () => {
    const text = problemReport({ ...BASE, conversation: "### You\n\nMade-up message" });
    expect(text).toContain("## Conversation\n\nThe person added the conversation. It can hold client details.\n\n### You\n\nMade-up message");
  });

  it("names the file by its time only", () => {
    expect(reportFileName(AT)).toBe("assist-problem-2026-12-24-1331.md");
  });
});
