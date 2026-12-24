import type { ParseIssue } from "../../question-set/parse";
import { sourceText } from "../source-text";
import { readArgs, wholeNumber, type ChatTool, type OpenScheme, type ToolFailure, type ToolResult } from "../tool";

// The tools that find and open a scheme.

// The largest value of a C# int. Core binds a scheme id to an int. MAX_ID in src/client/allowlist.ts has the same value.
const MAX_ID = 2_147_483_647;
const VERSIONS = ["saved", "published"] as const;

export function failed(what: string, failure: ToolFailure): ToolResult {
  const status = failure.status === undefined ? "" : `, status ${failure.status}`;
  return {
    state: "failed",
    text: `${what} The kind of failure is ${failure.kind}${status}.`,
    line: what,
    failure: failure.status === undefined ? { kind: failure.kind } : { kind: failure.kind, status: failure.status },
  };
}

export const findScheme: ChatTool<{ text: string }> = {
  name: "find_scheme",
  class: "read",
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

export const openScheme: ChatTool<{ schemeId: number; version: OpenScheme["version"] }> = {
  name: "open_scheme",
  class: "read",
  description:
    "Open one scheme by its id, so that the person sees it and other tools can read it. Take the id from find_scheme or from the person. version is saved or published. Without a version, the Saved version opens.",
  help: "Opens a scheme by its id, in the Saved or the Published version.",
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
    const version = given === undefined ? "saved" : VERSIONS.find((name) => name === given);
    if (version === undefined) issues.push({ path: "$.version", message: `expected one of ${VERSIONS.join(", ")}` });
    return isId && version !== undefined ? { ok: true, args: { schemeId, version } } : { ok: false, issues };
  },
  // The run looks at openBlocked, because a call for the scheme that is open drops nothing.
  blocked: () => "",
  async run({ schemeId, version }, { environment, scheme: open, openBlocked }, { reads, views }) {
    const opened = (scheme: OpenScheme): ToolResult => ({
      state: "done",
      text: sourceText({ source: "the scheme record", environment, note: "The scheme is open.", data: scheme }),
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
    if (!(await views.openScheme(scheme))) return failed("The scheme did not open.", { kind: "not-opened" });
    return opened(scheme);
  },
};
