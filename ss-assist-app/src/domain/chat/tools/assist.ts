import { droppedText, type ErrorCode, type LogLine } from "../../session-log/log";
import { HELP, HELP_TOPICS, type HelpTopic } from "../help";
import { counted } from "../index-text";
import { readArgs, type AnyChatTool, type ChatTool } from "../tool";

// The tools that explain Assist (slice 13 Task 22): the session log and the help. They read no scheme, case, or submission, so they
// need no source. Each text is a fixed text of code, and each field of a log line comes from a fixed list or is a number in a range.
// So nothing needs the marks of source text, and nothing here can be personal data.

const LINES = 20;
const EARLIER_ERRORS = 5;

const AGAIN = 'The person can try again. If it fails again, the person can press "Report a problem" below the message box.';
const UNKNOWN = 'Assist does not know the cause. The person can press "Report a problem" below the message box.';
const WAIT = "The person can wait a minute and then try again.";
const REPLY = "The person can send a message to go on.";
const MAY_HAVE_WRITTEN = "The person must read the record again before another Confirm.";
const NOT_READ = `The answer was not complete, or Assist could not read it. ${AGAIN}`;
const PAUSED = 'The chat paused. "Continue" goes on.';
const NO_CONNECTION = `Assist could not connect. ${AGAIN}`;
const TOO_LARGE = "The file or the text is too large. The person can use a smaller one, or start a new conversation if it was a message of the chat.";
const SESSION = "The session ended. The person must sign in again.";

// The causes that a code gives by itself. A code that is not here has a cause that Assist does not know, or its status tells more.
const CAUSES: Partial<Record<ErrorCode, string>> = {
  "signed-out": SESSION,
  "session-ended": SESSION,
  unauthenticated: SESSION,
  unauthorized: "The sign-in token was too old. Assist gets a new one and tries a read again by itself. If the next lines fail too, the person must sign in again.",
  "read-only": "This session cannot write on this environment, so Assist sent nothing.",
  network: NO_CONNECTION,
  unreachable: NO_CONNECTION,
  lost: `The connection ended before the end of the reply. ${AGAIN}`,
  timeout: `The answer did not come in time. ${AGAIN}`,
  "bad-json": NOT_READ,
  "bad-reply": NOT_READ,
  incomplete: NOT_READ,
  dropped: "Assist stopped this read, because the page did not need it any more. The person needs to do nothing.",
  stopped: "The person or the page stopped it. The person can ask again.",
  "rate-limited": `The model is busy. ${WAIT}`,
  rate_limited: `Too many calls came in one minute. ${WAIT}`,
  "too-many-requests": `Too many calls came in one minute. ${WAIT}`,
  unavailable: `The model or the service is not available. ${AGAIN}`,
  "time-limit": "The reply reached its time limit. The person can ask a smaller question.",
  cut: `The reply stopped before its end. ${REPLY}`,
  "many-calls": PAUSED,
  "model-calls": PAUSED,
  "repeated-call": PAUSED,
  "too-large": TOO_LARGE,
  too_large: TOO_LARGE,
  too_large_for_model: TOO_LARGE,
  "not-hidden": "Assist could not hide the personal data, so it sent nothing to the model. The person can start a new conversation.",
  "step-failed": `This step of a Confirm failed. The page shows the result of each step. ${MAY_HAVE_WRITTEN}`,
  "step-held": "SchemeServe accepted the change, but the record then had another status than the one of the proposal. The page shows the result of each step.",
  "step-not-run": "This step of a Confirm did not run. The person left it out, or Assist could not start it. The page shows the result of each step.",
  "step-outcome-unknown": `The answer was not clear. SchemeServe can have applied this step, or a part of it. ${MAY_HAVE_WRITTEN}`,
};

const isError = ({ status = 0, code }: LogLine): boolean => code !== undefined || status >= 400;

// The cause and what the person can do. Code decides it from the status and the code of the line.
function nextText({ action, stage, status, code }: LogLine): string {
  // A write with no clear answer can have landed. A 4xx answer is a clear refusal, but not a 401 after the send.
  const isRefused = status !== undefined && status >= 400 && status < 500 && code !== "unauthorized-after-send";
  if (action === "write" && stage === "sent" && !isRefused) return `The answer was not clear. SchemeServe can have applied this write, or a part of it. ${MAY_HAVE_WRITTEN}`;
  if (action === "usage") return "Assist could not send a usage record. This changes nothing for the person.";
  if (action === "tool" && code === "refused") return "Code refused this call of the chat. The line of the tool in the conversation gives the reason.";
  const cause = code === undefined ? undefined : CAUSES[code];
  if (cause !== undefined) return cause;
  const who = action === "tool" || stage === "sent" ? "SchemeServe" : "The Assist server";
  if (status === 403) return `${who} refused it, because this user has no access. The person can ask an administrator for the access.`;
  if (status === 404) return `${who} did not find the item, or this user cannot open it. The person can check the id and the environment.`;
  if (status === 429) return `Too many calls came in one minute. ${WAIT}`;
  if (status !== undefined && status >= 500) return `${who} had a fault. ${AGAIN}`;
  return UNKNOWN;
}

const two = (value: number) => String(value).padStart(2, "0");

function lineText(line: LogLine): string {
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
  return `${parts.join(", ")}${isError(line) ? `. Next: ${nextText(line)}` : ""}`;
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
    const last = lines.slice(-LINES);
    const before = lines.slice(0, -LINES);
    const errors = before.filter(isError);
    const count = lines.filter(isError).length;
    const text = [
      `The log has ${counted(lines.length, "line")}. ${before.length === 0 ? "These are all of them, the oldest first." : `These are the last ${LINES}, the oldest first.`} The times are local.`,
      droppedText(dropped),
      count === 0 ? "No line of the log has an error." : "An error here can be one that the page expected, such as an item that does not exist.",
      "The log has the acts of Assist only. It does not show a wrong text or a wrong view, so ask the person what the page shows if the log does not explain it.",
      ...last.map(lineText),
      ...(errors.length === 0 ? [] : [`The ${counted(before.length, "line")} before them have ${counted(errors.length, "line")} with an error. ${errors.length > EARLIER_ERRORS ? `These are the last ${EARLIER_ERRORS} of those:` : "These are those lines:"}`, ...errors.slice(-EARLIER_ERRORS).map(lineText)]),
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
