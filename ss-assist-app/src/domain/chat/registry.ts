import type { AnyChatTool, ChatPorts, ChatState, JsonSchema, ToolCall, ToolResult } from "./tool";
import { sourcesOf, START_SHARES, type SourceName } from "./sources";
import { readHelpOf, readSessionLog } from "./tools/assist";
import { readCase, readCaseAnswers } from "./tools/case";
import { readChecks } from "./tools/checks";
import { readEndorsements, readLookups, readRatings } from "./tools/library";
import { mapSubmission, proposeQuote } from "./tools/ingest";
import { draftNote, readNotes } from "./tools/notes";
import { proposeStatus } from "./tools/propose-case";
import { proposeScheme } from "./tools/propose-scheme";
import { readQuestionSet } from "./tools/question-set";
import { giveFeedback, reportProblem } from "./tools/report";
import { readRules } from "./tools/rules";
import { findScheme, openScheme, readOpenScheme } from "./tools/scheme";
import { searchScheme } from "./tools/search";
import { openSpecification } from "./tools/specification";
import { openExportTables } from "./tools/tables";
import { makeAnswerSets } from "./tools/synthetic";
import { readSubmission, readSubmissionFacts } from "./tools/submission";
import { compareInsurers, compareSchemes, listCases, openCase, openPanel, searchClients, showInsurerChange, showRule, showRules, showWarnings } from "./tools/views";
import { compareVersions, testRules } from "./tools/work";

// The one list of chat tools. The Worker and the browser both read it. The browser sends tool names only, and the
// Worker makes the definitions from this list.
// No tool exists for Confirm, Publish, the edit lock, sign-in, a change of environment, a URL, or a write route.
export const CHAT_TOOLS: readonly AnyChatTool[] = Object.freeze([
  ...[findScheme, openScheme, readOpenScheme, readQuestionSet, searchScheme, readRules, readEndorsements, readLookups, readRatings, readChecks, readNotes],
  ...[readCase, readCaseAnswers, readSubmission, readSubmissionFacts],
  ...[showRules, showRule, showWarnings, compareInsurers, showInsurerChange, compareSchemes, listCases, searchClients, openCase, openPanel, openSpecification, openExportTables],
  ...[testRules, compareVersions],
  makeAnswerSets,
  draftNote,
  ...[proposeScheme],
  ...[reportProblem, giveFeedback],
  ...[proposeStatus],
  ...[mapSubmission, proposeQuote],
  // The help names the tools of this list, so it reads the list at the time of a call.
  ...[readSessionLog, readHelpOf(() => CHAT_TOOLS)],
]);

// The form that GLM 5.3 takes in tools[]. See src/worker/model.ts.
export type ToolDefinition = { type: "function"; function: { name: string; description: string; parameters: JsonSchema } };

export type ToolDefinitions = { ok: true; tools: ToolDefinition[] } | { ok: false };

// The definitions of the named tools, in the order of the registry, so that the same tools give the same request text.
// names comes from the body of a request. A value that is not a list of different known names is refused.
export function toolDefinitions(names: unknown): ToolDefinitions {
  if (!Array.isArray(names) || new Set(names).size !== names.length) return { ok: false };
  if (!names.every((name) => CHAT_TOOLS.some((tool) => tool.name === name))) return { ok: false };
  return {
    ok: true,
    tools: CHAT_TOOLS.filter((tool) => names.includes(tool.name)).map((tool) => ({
      type: "function",
      function: { name: tool.name, description: tool.description, parameters: tool.schema },
    })),
  };
}

// The result of one call. callId is the id of the call, for the tool message to the model.
export type ToolOutcome = ToolResult & Readonly<{ callId: string }>;

function parseJson(text: string): { ok: true; value: unknown } | { ok: false } {
  try {
    return { ok: true, value: JSON.parse(text) };
  } catch {
    return { ok: false };
  }
}

const SOURCE_TEXT: Readonly<Record<SourceName, { what: string; control: string }>> = {
  scheme: { what: "the open scheme", control: "Open scheme" },
  case: { what: "the open case", control: "Open case" },
  submission: { what: "the submission", control: "Submission" },
};

// Why the call gets nothing from a source. Undefined when the person shares it.
// find_scheme and open_scheme need the scheme source too. Another scheme sets the choices back, so without this rule the
// model could turn the source on.
function sourceBlocked(source: SourceName, { blocked, byHand }: Pick<AnyChatTool, "blocked" | "byHand">, state: ChatState): { reason: string; line: string } | undefined {
  // With no case or submission in the page, a switch does not help. A scheme tool must not say if a scheme is open.
  const closed = source === "scheme" ? "" : blocked(state);
  if (closed !== "") return { reason: closed, line: closed };
  if (source === "submission" && state.hide) {
    return {
      reason: 'Assist cannot hide the personal data of a whole document yet, so you cannot read the submission. The person can choose "Use real data".',
      line: "The chat cannot read a submission with hidden personal data.",
    };
  }
  if ((state.shares ?? START_SHARES)[source] !== 0) return undefined;
  const { what, control } = SOURCE_TEXT[source];
  return {
    reason: `${byHand === undefined ? "" : `${byHand} `}The person does not share ${what} with you. Ask the person to turn on "${control}" in the "Can see" panel below the message box. You cannot turn it on.`,
    line: `The chat asked for ${what}. "${control}" is off.`,
  };
}

// Check one call and run it. Each refusal has a reason that the model can read. The reason holds no text of the call.
// state must be the state at this moment, because an earlier call of the same reply can change it.
// A port that throws, such as a client with a stale session, makes this function throw. The caller then ends the turn.
export async function runCall(
  call: ToolCall,
  state: ChatState,
  ports: ChatPorts,
  tools: readonly AnyChatTool[] = CHAT_TOOLS,
): Promise<ToolOutcome> {
  const refuse = (reason: string, line: string): ToolOutcome => ({ callId: call.id, state: "refused", text: `The call was refused. ${reason}`, line });

  const tool = tools.find((candidate) => candidate.name === call.name);
  if (!tool) return refuse(`Assist has no tool with this name. The tools are ${tools.map(({ name }) => name).join(", ")}.`, "Refused an unknown tool");

  // A read during a write can give a part of the change, and a view must not change under a Confirm.
  if (state.writing) return refuse(state.writing, state.writing);

  const badArguments = `Refused the arguments of ${tool.name}`;
  const json = parseJson(call.arguments);
  if (!json.ok) return refuse("The arguments are not valid JSON.", badArguments);
  const parsed = tool.parse(json.value);
  if (!parsed.ok) return refuse(`The arguments are wrong. ${parsed.issues.map(({ path, message }) => `${path}: ${message}.`).join(" ")}`, badArguments);

  for (const source of sourcesOf(tool)) {
    const off = sourceBlocked(source, tool, state);
    if (off) return refuse(off.reason, off.line);
  }
  const reason = tool.blocked(state);
  if (reason !== "") return refuse(reason, reason);

  return { ...(await tool.run(parsed.args, state, ports)), callId: call.id };
}
