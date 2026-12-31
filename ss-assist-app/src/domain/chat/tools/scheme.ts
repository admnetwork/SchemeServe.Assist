import { DEFAULT_VERSION, VERSION_TEXT } from "../../scheme-version";
import type { ParseIssue } from "../../question-set/parse";
import type { ChatTurnMessage } from "../request";
import { schemeData, sourceText } from "../source-text";
import { readArgs, wholeNumber, type ChatState, type ChatTool, type OpenScheme, type ToolResult } from "../tool";
import { START_SHARES } from "../sources";
import { failed, MAX_ID } from "./common";

// The tools that find and open a scheme.

const VERSIONS = ["saved", "published"] as const;

export const findScheme: ChatTool<{ text: string }> = {
  name: "find_scheme",
  class: "read",
  source: "scheme",
  inAddress: true,
  description:
    "Find schemes by a part of the name, or by the scheme id. Gives the id and the name of each match. Use it before open_scheme when the person did not give the id.",
  help: "Finds schemes by a part of the name, or by the scheme id.",
  schema: {
    type: "object",
    properties: { text: { type: "string", description: "A part of the scheme name, or the scheme id." } },
    required: ["text"],
    additionalProperties: false,
  },
  parse(value) {
    const read = readArgs(value, ["text"]);
    if (!read.ok) return read;
    const { text } = read.fields;
    // The URL encoder throws on half of a surrogate pair.
    if (typeof text !== "string" || text.trim() === "" || /\p{Surrogate}/u.test(text)) {
      return { ok: false, issues: [{ path: "$.text", message: "expected a text that is not blank" }] };
    }
    return { ok: true, args: { text: text.trim() } };
  },
  blocked: () => "",
  async run({ text }, { environment }, { reads }) {
    const found = await reads.findSchemes(text);
    if (!found.ok) return failed("Assist could not read the schemes.", found);
    const schemes = found.data.items.map(({ schemeId, name }) => ({ schemeId, name }));
    const more = found.data.full;
    const count = schemes.length === 0 ? "no scheme" : schemes.length === 1 ? "1 scheme" : `${schemes.length} schemes`;
    return {
      state: "done",
      text: sourceText({
        source: "the scheme search",
        environment,
        note: `Schemes in the list: ${schemes.length}.${more ? " The list is not complete. Use more of the name." : ""}`,
        data: { schemes },
      }),
      line: `Found ${count}${more ? ", and more can match" : ""}`,
    };
  },
};

export const openScheme: ChatTool<{ schemeId: number; version?: OpenScheme["version"] }> = {
  name: "open_scheme",
  class: "read",
  source: "scheme",
  inAddress: true,
  description:
    "Open one scheme by its id, so that the person sees it and other tools can read it. Take the id from find_scheme or from the person. version is saved or published. Without a version, the Published version opens. A change needs the Saved version.",
  help: "Opens a scheme by its id, in the Published version, or in the Saved version when you ask for it.",
  schema: {
    type: "object",
    properties: {
      schemeId: { type: "integer", minimum: 1, maximum: MAX_ID, description: "The scheme id." },
      version: { type: "string", enum: [...VERSIONS], description: "The version of the question set." },
    },
    required: ["schemeId"],
    additionalProperties: false,
  },
  parse(value) {
    const read = readArgs(value, ["schemeId", "version"]);
    if (!read.ok) return read;
    const { version: given } = read.fields;
    const issues: ParseIssue[] = [];
    const schemeId = wholeNumber(read.fields.schemeId);
    const isId = schemeId !== undefined && schemeId >= 1 && schemeId <= MAX_ID;
    if (!isId) issues.push({ path: "$.schemeId", message: `expected an integer from 1 to ${MAX_ID}` });
    const version = given === undefined ? undefined : VERSIONS.find((name) => name === given);
    const isVersion = given === undefined || version !== undefined;
    if (!isVersion) issues.push({ path: "$.version", message: `expected one of ${VERSIONS.join(", ")}` });
    return isId && isVersion ? { ok: true, args: version === undefined ? { schemeId } : { schemeId, version } } : { ok: false, issues };
  },
  // The run looks at openBlocked, because a call for the scheme that is open drops nothing.
  blocked: () => "",
  async run({ schemeId, version: asked }, { environment, scheme: open, openBlocked }, { reads, views }) {
    // With no version, the open scheme keeps its version. So the chat does not leave a Saved set that the person opened.
    const version = asked ?? (open?.schemeId === schemeId ? open.version : DEFAULT_VERSION);
    const opened = (scheme: OpenScheme, note = "The scheme is open."): ToolResult => ({
      state: "done",
      text: sourceText({ source: "the scheme record", environment, note, data: scheme }),
      line: `Opened scheme ${schemeId}`,
    });
    if (open?.schemeId === schemeId && open.version === version) return opened(open);
    if (openBlocked) return { state: "refused", text: `The call was refused. ${openBlocked}`, line: openBlocked };
    const record = await reads.getScheme(schemeId);
    // Core gives 404 for an id that does not exist, and 403 for a scheme that the person may not read.
    if (!record.ok && record.kind === "http" && (record.status === 404 || record.status === 403)) {
      return {
        state: "refused",
        text: `The call was refused. The environment ${environment} gives no scheme with this id to this person. Use find_scheme to find the id.`,
        line: `Found no scheme ${schemeId} on ${environment}`,
      };
    }
    if (!record.ok) return failed("Assist could not read the scheme.", record);
    if (record.data.schemeId !== schemeId) return failed("Assist could not read the scheme.", { kind: "bad-json" });
    const scheme: OpenScheme = { schemeId, name: typeof record.data.name === "string" ? record.data.name : "", version };
    const result = await views.openScheme(scheme);
    if (!result) return failed("The scheme did not open.", { kind: "not-opened" });
    // The result names the version that is open, and not the one that the call asked for.
    return opened(result === "saved" ? { ...scheme, version: "saved" } : scheme, result === "saved" ? VERSION_TEXT.noPublished : undefined);
  },
};

// The scheme that is open in the page now. The person can open another one by hand at any time. So the page gives this
// result to the model with each message of the person, and after a change in a turn. It is the result of a call, as each other
// source text is. So the Worker needs no new part in the request, and the text cannot look like a text of the person.

const OPEN_NOW = "This scheme is open in the page now. The person can open another one at any time. Each result names its scheme. A result with another scheme or version says nothing about this one, so read again.";
const OPENING_NOW = "The page opens a scheme now. It is not open yet, so no tool can read it. A result that names a scheme is about a scheme that was open before.";
const NONE_NOW = "No scheme is open in the page now. A result that names a scheme is about a scheme that was open before.";

const WRITTEN = "The page sent a write or a check to SchemeServe after the earlier results. They can be out of date, so read again before you use them.";

const WRITING = "The page writes to SchemeServe now. No tool runs until the write ends. The page tells you when it ends.";

const PROPOSALS = "proposals has each proposal that you opened in this conversation. message is the number of the message of the person where its request starts, for fromMessage. open: it waits for the Confirm of the person. saved: SchemeServe has its change now. held: SchemeServe accepted the write, but the record then had another status. The page shows it, so do not propose it again. not-saved: its save failed, or Assist does not know its end. closed: it is not open any more, and nothing was saved.";

const NOT_SHARED = "The person does not share the open scheme with you. Do not say which scheme is open. If you need it, ask the person to turn on \"Open scheme\" in the \"Can see\" panel below the message box.";

const isShared = ({ shares }: ChatState): boolean => (shares ?? START_SHARES).scheme !== 0;

function openNow(state: ChatState, written = false, writing = false): string {
  const { environment, scheme, opening } = state;
  const withWrites = (text: string): string => [text, ...(written ? [WRITTEN] : []), ...(writing ? [WRITING] : [])].join(" ");
  // With the source off, the text does not say if a scheme is open.
  if (!isShared(state)) return sourceText({ source: "the page of Assist", environment, note: withWrites(NOT_SHARED), data: {} });
  const { proposals = [] } = state;
  const note = [scheme ? OPEN_NOW : opening ? OPENING_NOW : NONE_NOW, ...(proposals.length > 0 ? [PROPOSALS] : [])].join(" ");
  return sourceText({
    source: "the page of Assist",
    environment,
    note: withWrites(note),
    data: { scheme: scheme ? schemeData(scheme) : null, ...(!scheme && opening ? { opening: schemeData(opening) } : {}), ...(proposals.length > 0 ? { proposals: proposals.map(({ changes: _changes, ...proposal }) => proposal) } : {}) },
  });
}

export const readOpenScheme: ChatTool<Record<string, never>> = {
  name: "read_open_scheme",
  class: "read",
  source: "scheme",
  description:
    "Tell which scheme and version are open in the page now. Assist runs this itself with each message of the person and after a change of the open scheme, so you seldom need it. It takes no argument.",
  help: "Tells the model which scheme is open.",
  schema: { type: "object", properties: {}, required: [], additionalProperties: false },
  parse(value) {
    const read = readArgs(value, []);
    return read.ok ? { ok: true, args: {} } : read;
  },
  blocked: () => "",
  async run(_args, state) {
    return { state: "done", text: openNow(state), line: state.scheme ? `Scheme ${state.scheme.schemeId} is open` : state.opening ? `Scheme ${state.opening.schemeId} opens now` : "No scheme is open" };
  },
};

// A call of read_open_scheme with its result, for the history. id must be new in the history. written is true when the page
// sent a write after the last such result. writing is true when a write runs now, and the model did not hear of it.
export function openSchemeMessages(state: ChatState, id: string, written: boolean, writing = false): [ChatTurnMessage, ChatTurnMessage] {
  return [
    { role: "assistant", content: "", calls: [{ id, name: readOpenScheme.name, arguments: "{}" }] },
    { role: "tool", callId: id, content: openNow(state, written, writing) },
  ];
}

// A text that changes when the model must hear of the open scheme again. Undefined with no scheme that is open or opens.
export function openSchemeKey(state: ChatState): string | undefined {
  const { scheme, opening } = state;
  if (!isShared(state)) return "not shared";
  if (scheme) return JSON.stringify(schemeData(scheme));
  return opening ? `opening ${JSON.stringify(schemeData(opening))}` : undefined;
}
