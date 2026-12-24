import type { AnyChatTool, ChatPorts, ChatState, JsonSchema, ToolCall, ToolResult } from "./tool";
import { readChecks } from "./tools/checks";
import { readEndorsements, readLookups, readRatings } from "./tools/library";
import { readQuestionSet } from "./tools/question-set";
import { readRules } from "./tools/rules";
import { findScheme, openScheme, readOpenScheme } from "./tools/scheme";
import { searchScheme } from "./tools/search";

// The one list of chat tools. The Worker and the browser both read it. The browser sends tool names only, and the
// Worker makes the definitions from this list.
// No tool exists for Confirm, Publish, the edit lock, sign-in, a change of environment, a URL, or a write route.
export const CHAT_TOOLS: readonly AnyChatTool[] = Object.freeze([findScheme, openScheme, readOpenScheme, readQuestionSet, searchScheme, readRules, readEndorsements, readLookups, readRatings, readChecks]);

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

  const badArguments = `Refused the arguments of ${tool.name}`;
  const json = parseJson(call.arguments);
  if (!json.ok) return refuse("The arguments are not valid JSON.", badArguments);
  const parsed = tool.parse(json.value);
  if (!parsed.ok) return refuse(`The arguments are wrong. ${parsed.issues.map(({ path, message }) => `${path}: ${message}.`).join(" ")}`, badArguments);

  const reason = tool.blocked(state);
  if (reason !== "") return refuse(reason, reason);

  return { ...(await tool.run(parsed.args, state, ports)), callId: call.id };
}
