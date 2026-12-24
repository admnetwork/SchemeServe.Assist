import type { EnvironmentName } from "../environments";
import { droppedText, type LogLine, type SessionLogView } from "./log";

// The file of "Report a problem" (slice 13 Task 23). Spec: docs/specs/doing/slice-13-chat-and-generation.md, "Debug and
// feedback". The words are those of the person, or a draft of the chat that the person sees and edits. Code makes each other
// part. Assist sends the file nowhere.

export type ReportWords = Readonly<{ wanted: string; happened: string; expected: string }>;

export const NO_WORDS: ReportWords = Object.freeze({ wanted: "", happened: "", expected: "" });

export const hasWords = (words: ReportWords): boolean => Object.values(words).some((text) => text.trim() !== "");

// scheme has no name, and the report has no case id. conversation is there only when the person adds it.
export type ReportInput = Readonly<{
  words: ReportWords;
  environment: EnvironmentName;
  version: string;
  at: Date;
  scheme?: Readonly<{ schemeId: number; version: "saved" | "published" }>;
  log: SessionLogView;
  conversation?: string;
}>;

const VERSIONS = { saved: "Saved", published: "Published" } as const;
const MISSING = "missing";

// The id of a line, to find its call in the logs of SchemeServe. Empty for a line that is not a request. This is the one place
// that knows about a missing id.
export function idText({ route, correlationId }: LogLine): string {
  return correlationId ?? (route === undefined ? "" : MISSING);
}

// Each line of a text gets the quote mark, so that no text can look like another part of the report.
export const quoted = (text: string): string =>
  text
    .split(/\r\n|[\r\n\u0085\u2028\u2029]/)
    .map((line) => `> ${line}`)
    .join("\n");

const wordsText = (text: string): string => quoted(text.trim() || "Not given.");

const COLUMNS = ["Time", "Action", "Stage", "Route", "Status", "Duration", "Code", "Call", "Correlation id"];
const row = (cells: readonly (string | number)[]): string => `| ${cells.join(" | ")} |`;

// Each value of a line is one of a fixed list, a number, or an id (log.ts), so it cannot break the table.
function logText({ lines, dropped }: SessionLogView): string {
  if (lines.length === 0) return "The session log is empty.";
  const missing = lines.filter((line) => idText(line) === MISSING).length;
  return [
    "Code wrote these lines. Each time is the end of the action, in UTC. Two lines with the same call number are one call.",
    droppedText(dropped),
    missing === 0 ? "" : `Requests with no correlation id: ${missing}. To find such a request, use its route, its status, and its time.`,
    [
      row(COLUMNS),
      row(COLUMNS.map(() => "---")),
      ...lines.map((line) => row([new Date(line.at).toISOString(), line.action, line.stage, line.route ?? "", line.status ?? "", line.ms === undefined ? "" : `${line.ms} ms`, line.code ?? "", line.call ?? "", idText(line)])),
    ].join("\n"),
  ]
    .filter((part) => part !== "")
    .join("\n\n");
}

export function problemReport({ words, environment, version, at, scheme, log, conversation }: ReportInput): string {
  return [
    "# Problem in SchemeServe Assist",
    "## What I wanted",
    wordsText(words.wanted),
    "## What happened",
    wordsText(words.happened),
    "## What I expected",
    wordsText(words.expected),
    "## Where and when",
    [
      `- Environment: ${environment}`,
      `- Version of Assist: ${version}`,
      `- Scheme: ${scheme ? `${scheme.schemeId}, ${VERSIONS[scheme.version]}` : "none open"}`,
      `- Time of this report: ${at.toISOString()}`,
    ].join("\n"),
    "## Session log",
    logText(log),
    ...(conversation === undefined ? [] : ["## Conversation", "The person added the conversation. It can hold client details.", conversation]),
  ]
    .join("\n\n")
    .concat("\n");
}

export function reportFileName(at: Date): string {
  const [date, time] = at.toISOString().split("T");
  return `assist-problem-${date}-${time.slice(0, 5).replace(":", "")}.md`;
}
