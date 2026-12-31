import type { ParseIssue } from "../../question-set/parse";
import { counted, type Page } from "../index-text";
import { sourceText } from "../source-text";
import { readArgs, wholeNumber, type ChatPorts, type ChatState, type OpenScheme, type ParsedArgs, type ToolFailure, type ToolResult } from "../tool";

// The parts that the read tools of a scheme share (slice 13 Task 13).

// The largest value of a C# int. Core binds an id to an int. MAX_ID in src/client/allowlist.ts has the same value.
export const MAX_ID = 2_147_483_647;

export const needsScheme = ({ scheme, opening }: ChatState): string => (scheme ? "" : opening ? "A scheme opens now. Wait until it is open." : "No scheme is open. Open a scheme first.");

// The rules, endorsements, and ratings of a scheme are records of their own. No version is on them, for example in
// SchemeServe.RulesApi/Models/Rule.cs (RuleBase and DboRule). So a write changes what live cases use.
export const NO_VERSION = (many: string): string => `The ${many} have no Saved or Published version, so a change to them has no draft and is live at once. They can differ from the version of the question set that is open.`;

export const idSchema = (description: string) => ({ type: "integer", minimum: 1, maximum: MAX_ID, description });
export const FROM_SCHEMA = idSchema("The number of the first item to give, from 1. Use the number that an earlier result gave.");

// One optional whole number from 1, also as text.
export function optionalNumber(fields: Record<string, unknown>, key: string, issues: ParseIssue[]): number | undefined {
  if (!Object.hasOwn(fields, key)) return undefined;
  const value = wholeNumber(fields[key]);
  if (value !== undefined && value >= 1 && value <= MAX_ID) return value;
  issues.push({ path: `$.${key}`, message: `expected an integer from 1 to ${MAX_ID}` });
  return undefined;
}

// The arguments of a tool that takes optional whole numbers only.
export function numberArgs<Key extends string>(value: unknown, keys: readonly Key[]): ParsedArgs<Partial<Record<Key, number>>> {
  const read = readArgs(value, keys);
  if (!read.ok) return read;
  const issues: ParseIssue[] = [];
  const args: Partial<Record<Key, number>> = {};
  for (const key of keys) {
    const number = optionalNumber(read.fields, key, issues);
    if (number !== undefined) args[key] = number;
  }
  return issues.length === 0 ? { ok: true, args } : { ok: false, issues };
}

export function failed(what: string, failure: ToolFailure): ToolResult {
  const status = failure.status === undefined ? "" : `, status ${failure.status}`;
  return {
    state: "failed",
    text: `${what} The kind of failure is ${failure.kind}${status}.`,
    line: what,
    failure: failure.status === undefined ? { kind: failure.kind } : { kind: failure.kind, status: failure.status },
  };
}

type OpenState = ChatState & Readonly<{ scheme: OpenScheme }>;

// The run of a tool that reads the open scheme. A result that is not "done" gets the scheme here. A result that is "done"
// gives the scheme to sourceText itself. scheme-in-result.test.ts checks both for each tool.
export function onOpenScheme<Args>(what: string, run: (args: Args, state: OpenState, ports: ChatPorts) => Promise<ToolResult>) {
  return async (args: Args, state: ChatState, ports: ChatPorts): Promise<ToolResult> => {
    const { environment, scheme } = state;
    // blocked refuses a call with no scheme before this point.
    if (!scheme) return failed(what, { kind: "not-opened" });
    const result = await run(args, { ...state, scheme }, ports);
    if (result.state === "done") return result;
    return { ...result, text: `${result.text}\n${sourceText({ source: "the scheme of this call", environment, note: "The call used this scheme.", scheme, data: {} })}` };
  };
}

export const refused = (reason: string, line: string): ToolResult => ({ state: "refused", text: `The call was refused. ${reason}`, line });

export const pastEnd = (total: number): ToolResult => refused(`The list ends at ${total}. Call the tool with a smaller from.`, "Refused a place after the end of the list");

// "Read 3 rules", or "Read rules 1 to 40 of 120" for a part.
export function readLine({ complete, from, to, total }: Page<unknown>, one: string, many = `${one}s`): string {
  return complete ? `Read ${counted(total, one, many)}` : `Read ${many} ${from} to ${to} of ${total}`;
}

// A failure that ends the session of the page. A tool gives it as its own failure, also when another part was read.
export const endsSession = ({ kind }: ToolFailure): boolean => kind === "session-ended" || kind === "signed-out";

// The kind of a failure, for a note about a part that was not read.
export const failureText = ({ kind, status }: ToolFailure): string => (status === undefined ? kind : `${kind}, status ${status}`);

// The validation check. POST validate-all stores a copy of the request on the platform, so no tool starts it. jobs/submission/useIngest.ts has
// the times: due, held, and checkNow. The model mixes the two cases of the first check, so a tool gives only the case that applies.
const firstCheck = (after: string): string => `the first validation check runs by itself after ${after}, also with open decisions.`;
// "Check now anyway", "Run again", and "Read and check again" start a check too.
const CHECK_WAITS = 'no validation check runs before the person presses a button for it, such as "Check now".';
const LATER_CHECKS = "runs by itself after a change, when no decision is open. Each check stores a copy of the request in SchemeServe.";
export const CHECK_BY_CHAT = `The chat started this load, so ${CHECK_WAITS} After that, a check ${LATER_CHECKS}`;
export const CHECK_BY_PERSON = `The person started this load, so ${firstCheck("it")} After that, a check ${LATER_CHECKS}`;
// For the submission panel, which can show a load that somebody started before.
export const CHECK_AFTER_ADD = `When the person adds a file or a text there, ${firstCheck("the load")} After that, a check ${LATER_CHECKS}`;
// Each button of a failed load is a start by the person: startByHand and mapOpen in jobs/submission/useIngest.ts.
export const CHECK_AFTER_FAILURE = `The load stopped, so no validation check runs now. When the person starts it again on the page, or answers by hand, ${firstCheck("the load")} After that, a check ${LATER_CHECKS}`;
// For a load that is done and does not wait for the person.
export const CHECK_RUNS = `A check ${LATER_CHECKS}`;
// For the help, which cannot know who started the load.
export const CHECK_CASES = `If the person started the load, ${firstCheck("it")} If the chat started the load, ${CHECK_WAITS} In both cases, a check then ${LATER_CHECKS}`;
