import { droppedText, type ErrorCode, type LogLine } from "../../session-log/log";
import { HELP, HELP_TOPICS, type HelpTopic } from "../help";
import { counted } from "../index-text";
import { readArgs, type AnyChatTool, type ChatTool } from "../tool";

// The tools that explain Assist (slice 13 Task 22): the session log and the help. They read no scheme, case, or submission, so they
// need no source. Each text is a fixed text of code, and each field of a log line comes from a fixed list or is a number in a range.
// So nothing needs the marks of source text, and nothing here can be personal data.

const LINES = 20;
// The most earlier failed writes, and the most other earlier failures.
const EARLIER = 5;

const REPORT = 'press "Report a problem" below the message box.';
const UNKNOWN = `Assist does not know the cause. The person can ${REPORT}`;
const WAIT = "The person can wait a minute and then try again.";
const REPLY = "The person can send a message to go on.";
const READ_RECORD = "The person must read the record again before another Confirm.";
// For each write that went out and failed, with no exception. Core can answer 401 after the write landed (call in client/api.ts), and a
// 4xx can come after the status changed (domain/case/status-read-back.ts). So no answer proves that nothing was written.
const MAY_HAVE_WRITTEN = `SchemeServe can have applied this write, or a part of it. The page shows the result. ${READ_RECORD}`;
const STEPS = "The page shows the result of each step.";
const PAUSED = "The chat paused. The person can ask for the rest in a new message.";
const SESSION = "The session ended. The person must sign in again.";
const NOT_READ = "The answer was not complete, or Assist could not read it.";
const NO_CONNECTION = "Assist could not connect.";

// The causes that a code gives by itself. A code that is not here has a cause that Assist does not know, or its status tells more.
const CAUSES: Partial<Record<ErrorCode, string>> = {
  "signed-out": SESSION,
  "session-ended": SESSION,
  unauthenticated: SESSION,
  unauthorized: "The sign-in token was too old. Assist gets a new one and tries a read again by itself. If the next lines fail too, the person must sign in again.",
  dropped: "Assist stopped this read, because the page did not need it any more. The person needs to do nothing.",
  stopped: "The person or the page stopped it. The person can ask again.",
  "rate-limited": `The model is busy. ${WAIT}`,
  rate_limited: `Too many calls came in one minute. ${WAIT}`,
  "too-many-requests": `Too many calls came in one minute. ${WAIT}`,
  cut: `The reply stopped before its end. ${REPLY}`,
  "many-calls": PAUSED,
  "model-calls": PAUSED,
  "repeated-call": PAUSED,
  "not-hidden": "Assist could not hide the personal data, so it sent nothing to the model. The person can start a new conversation.",
  // The words of CHAT_TEXT.errors in ui/chat/useChat.ts. help.test.ts there compares them.
  refused: "The Assist server refused the message. The person can reload the page if it happens again.",
  "no-binding": "The model is not set up on this server.",
  "step-failed": `This step of a Confirm failed. ${STEPS} ${READ_RECORD}`,
  // A status step and a quote step give "held" only after SchemeServe accepted the write (status-step.ts and quote-step.ts in ui/).
  "step-held": "SchemeServe has this write. The page shows the record. The person must not confirm it again.",
  "step-not-run": `This step of a Confirm did not run. The person left it out, or Assist could not start it. ${STEPS}`,
  "step-outcome-unknown": `The answer was not clear. SchemeServe can have applied this step, or a part of it. ${STEPS} ${READ_RECORD}`,
};
// The causes after which the same thing can work the next time.
const PASSING: Partial<Record<ErrorCode, string>> = {
  network: NO_CONNECTION,
  unreachable: "Assist could not reach the Assist server.",
  lost: "The connection ended before the end of the reply.",
  timeout: "The answer did not come in time.",
  "bad-json": NOT_READ,
  "bad-reply": NOT_READ,
  incomplete: NOT_READ,
  unavailable: "The model or the service is not available.",
  failed: "The model call failed.",
  repeated: "The model repeated itself, so Assist stopped the call.",
};
const TOO_LARGE: readonly (ErrorCode | undefined)[] = ["too-large", "too_large", "too_large_for_model"];
// A pause, a stop, and a step that the person left out are no fault. A usage record changes nothing for the person.
const NO_FAULT: readonly (ErrorCode | undefined)[] = ["many-calls", "model-calls", "repeated-call", "stopped", "dropped", "step-not-run"];

const isError = ({ status = 0, code }: LogLine): boolean => code !== undefined || status >= 400;
const isSentWrite = ({ action, stage }: LogLine): boolean => action === "write" && stage === "sent";
const isFault = (line: LogLine): boolean => isError(line) && line.action !== "usage" && !NO_FAULT.includes(line.code);

// A failed read, or a tool that failed. No tool of the chat writes.
const isRead = ({ action }: LogLine): boolean => action === "read" || action === "tool";

// The cause and what the person can do. Code decides it from the line. before: what the log knows of a write before this line.
// Without the sentence on the record, "try again" after a write can lead to a second write.
function nextText(line: LogLine, before: "ran" | "can have run" | undefined): string {
  return `${causeText(line)}${before !== undefined && isRead(line) && isFault(line) ? ` A write ${before} before this. ${READ_RECORD}` : ""}`;
}

function causeText(line: LogLine): string {
  const { action, stage, route, status, code } = line;
  if (isSentWrite(line)) return MAY_HAVE_WRITTEN;
  if (stage === "not-sent" && code !== "signed-out") return `Assist did not send this call, so SchemeServe did not get it. The person can ${REPORT}`;
  if (action === "check" && stage === "sent") return "The validation check gave no result. Each check stores a copy of the request in SchemeServe. The page shows the state of the check.";
  if (action === "usage") return "Assist could not send a usage record. This changes nothing for the person.";
  if (action === "tool" && code === "refused") return "Code refused this call of the chat. The line of the tool in the conversation gives the reason.";
  const act = isRead(line) ? "try the read again" : action === "chat" ? "send a message to try again" : "try again";
  const again = `The person can ${act}. If it fails again, the person can ${REPORT}`;
  const isSpeech = route === "POST /apps/assist/api/transcribe";
  const isChat = action === "chat" || (action === "model" && stage === "chat" && !isSpeech);
  if (code === "time-limit") {
    if (isChat) return "The reply reached its time limit. The person can ask a smaller question.";
    return `The model reached its time limit. ${isSpeech ? "The person can record a shorter part." : again}`;
  }
  if (TOO_LARGE.includes(code)) return isChat ? "The conversation is too large. The person can start a new conversation." : "The file or the text is too large. The person can use a smaller one.";
  const cause = code === undefined ? undefined : CAUSES[code];
  if (cause !== undefined) return cause;
  const passing = code === undefined ? undefined : PASSING[code];
  if (passing !== undefined) return `${passing} ${again}`;
  const who = action === "tool" || stage === "sent" ? "SchemeServe" : "The Assist server";
  if (status === 403) return `${who} refused it, because this user has no access. The person can ask an administrator for the access.`;
  if (status === 404) return `${who} did not find the item, or this user cannot open it. The person can check the id and the environment.`;
  if (status === 429) return `Too many calls came in one minute. The person can wait a minute and then ${act}.`;
  if (status !== undefined && status >= 500) return `${who} had a fault. ${again}`;
  return UNKNOWN;
}

const two = (value: number) => String(value).padStart(2, "0");

// next is undefined for a line with no error, and for a line whose call has a later line.
function lineText(line: LogLine, next: string | undefined): string {
  const { at, action, stage, route, status, ms, code } = line;
  const time = new Date(at);
  const parts = [
    `${two(time.getHours())}:${two(time.getMinutes())}:${two(time.getSeconds())} ${action}`,
    stage,
    ...(route === undefined ? [] : [route]),
    ...(status === undefined ? [] : [`status ${status}`]),
    ...(ms === undefined ? [] : [`${ms} ms`]),
    ...(code === undefined ? [] : [`error ${code}`]),
  ];
  return `${parts.join(", ")}${next === undefined ? "" : `. Next: ${next}`}`;
}

type Shown = Readonly<{ isFault: boolean; isWrite: boolean; text: string }>;

// The last lines of a list of earlier failures, with the count of all of them.
function earlierText(start: string, name: string, lines: readonly Shown[]): string[] {
  if (lines.length === 0) return [];
  const which = lines.length > EARLIER ? `These are the last ${EARLIER} of those:` : lines.length === 1 ? "This is that line:" : "These are those lines:";
  return [`${start} have ${counted(lines.length, name)}. ${which}`, ...lines.slice(-EARLIER).map(({ text }) => text)];
}

export const readSessionLog: ChatTool<Record<string, never>> = {
  name: "read_session_log",
  class: "read",
  description:
    "Read the last lines of the session log of this page: each request, step, tool, and reply, with its route, status, time, and error code. A line with an error says what the person can do next. Use it when the person asks what happened or why something failed.",
  help: "Reads what Assist did in this page, with each error. It holds no data of a case or a client.",
  schema: { type: "object", properties: {}, required: [], additionalProperties: false },
  parse(value) {
    const read = readArgs(value, []);
    return read.ok ? { ok: true, args: {} } : read;
  },
  blocked: () => "",
  async run(_args, _state, { log }) {
    const { lines, dropped } = log();
    if (lines.length === 0) return { state: "done", text: "The log is empty, so it does not show what happened. Ask the person what the page shows.", line: "The session log is empty" };
    // One call of the Assist server can have two lines: the status, and then the code of its body. Only the last one gives the next act.
    const lastOfCall = new Map(lines.map(({ call }, n) => [call, n]));
    const firstWrite = lines.findIndex(isSentWrite);
    const shown = lines.map((line, n): Shown => {
      const isLast = line.call === undefined || lastOfCall.get(line.call) === n;
      return { isFault: isLast && isFault(line), isWrite: isSentWrite(line), text: lineText(line, isLast && isError(line) ? nextText(line, firstWrite >= 0 && firstWrite < n ? "ran" : dropped > 0 ? "can have run" : undefined) : undefined) };
    });
    const last = shown.slice(-LINES);
    const before = shown.slice(0, -LINES);
    // The failed writes have their own list, so later failed reads cannot push them out.
    const writes = before.filter((line) => line.isFault && line.isWrite);
    const faults = before.filter((line) => line.isFault && !line.isWrite);
    const start = `The ${counted(before.length, "line")} before them`;
    const count = lines.filter(isError).length;
    const text = [
      `The log has ${counted(lines.length, "line")}. ${before.length === 0 ? "These are all of them, the oldest first." : `These are the last ${LINES}, the oldest first.`} The times are local.`,
      droppedText(dropped),
      count === 0 ? "No line of the log has an error." : "An error here can be one that the page expected, such as an item that does not exist.",
      "The log has the acts of Assist only. It does not show a wrong text or a wrong view, so ask the person what the page shows if the log does not explain it.",
      ...last.map((line) => line.text),
      ...earlierText(start, "failed write", writes),
      ...(writes.length === 0 ? earlierText(start, "failure", faults) : earlierText("They", "other failure", faults)),
    ];
    return { state: "done", text: text.filter((part) => part !== "").join("\n"), line: `Read ${counted(lines.length, "line")} of the session log, ${count === 0 ? "with no error" : `${count} with an error`}` };
  },
};

// tools gives the registry at the time of a call, because the registry holds this tool too.
export const readHelpOf = (tools: () => readonly Pick<AnyChatTool, "name" | "help">[]): ChatTool<{ topic?: HelpTopic }> => ({
  name: "read_help",
  class: "read",
  description:
    "Read the help of Assist: what each part does, where it is on the page, and what only the person can do. With no topic, it gives the list of the topics. Use it before you say that Assist can or cannot do something, or where a button is.",
  help: "Reads the help of Assist.",
  schema: { type: "object", properties: { topic: { type: "string", enum: HELP_TOPICS } }, required: [], additionalProperties: false },
  parse(value) {
    const read = readArgs(value, ["topic"]);
    if (!read.ok) return read;
    if (!Object.hasOwn(read.fields, "topic")) return { ok: true, args: {} };
    const topic = HELP_TOPICS.find((name) => name === read.fields.topic);
    return topic ? { ok: true, args: { topic } } : { ok: false, issues: [{ path: "$.topic", message: `expected one of ${HELP_TOPICS.join(", ")}` }] };
  },
  blocked: () => "",
  async run({ topic }) {
    if (topic === undefined) {
      const list = HELP_TOPICS.map((name) => `- ${name}: ${HELP[name].what}`);
      return { state: "done", text: ["These are the topics. Call read_help with a topic for the place on the page and for what only the person can do.", ...list].join("\n"), line: `Read the help of Assist: ${counted(HELP_TOPICS.length, "topic")}` };
    }
    const { what, where, person, tools: names } = HELP[topic];
    const helps = tools().filter(({ name }) => names.includes(name)).map(({ name, help }) => `- ${name}: ${help}`);
    const text = [what, `Where: ${where}`, ...(person === undefined ? [] : [`The person: ${person}`]), ...(helps.length === 0 ? ["You have no tool for this."] : ["Your tools for this:", ...helps])];
    return { state: "done", text: text.join("\n"), line: `Read the help of Assist: ${topic}` };
  },
});
