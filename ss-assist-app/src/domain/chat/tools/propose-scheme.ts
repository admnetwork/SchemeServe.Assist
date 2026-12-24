import { canBuildText, cannotBuildText } from "../../change/can-build";
import { isTypedConfirm } from "../../typed-confirm";
import { counted } from "../index-text";
import { wordsOfPerson } from "../said";
import { sourceText } from "../source-text";
import { readArgs, type ChatState, type ChatTool } from "../tool";
import { needsScheme, onOpenScheme, refused } from "./common";
import { shownResult, viewBlocked } from "./views";

// The tool that starts a scheme edit (slice 13 Task 16). The page calls the same loop as before the chat, and the loop stops at the
// proposal. Only the Confirm button of the person writes.

const MAX_EARLIER = 20;

const NOT_AGAIN = "Do not call the tool again for this message. Tell the person the reason. The person can ask you to try again.";

const EARLIER_ISSUE = { path: "$.earlier", message: `expected a list of 1 to ${MAX_EARLIER} texts that are not blank` };

function proposeBlocked(state: ChatState): string {
  const reason = needsScheme(state);
  if (reason !== "") return reason;
  if (state.scheme?.version === "published") return "The Published version is open. To make a change, the person must open the Saved version.";
  if (state.proposed !== undefined) return `Proposal ${state.proposed} is already open for this message. Wait for the next message of the person.`;
  if (state.draft !== undefined && isTypedConfirm(state.said?.at(-1) ?? "")) return `A typed yes does not confirm. To write proposal ${state.draft}, the person must select its Confirm button.`;
  return viewBlocked(state);
}

export const proposeScheme: ChatTool<{ earlier?: readonly string[] }> = {
  name: "propose_scheme_change",
  class: "propose",
  source: "scheme",
  description: [
    `Open a proposal for a change of the open scheme. It can ${canBuildText()}. It cannot build ${cannotBuildText()}.`,
    "Assist sends the words of the person, and not your words. With no argument, it sends the last message of the person. When the change needs an earlier message too, give the first words of that message in earlier, exactly as the person wrote them. Assist then sends the whole message.",
    "If an earlier proposal is still open and the person adds to it, name its message in earlier too, because the new proposal stands alone. If you suggested a detail, the person must say it first.",
    "Call it one time for a request, also when the request has a part that Assist cannot build. It writes nothing.",
  ].join(" "),
  help: "Opens a proposal for a change of the open scheme, from your words. It writes nothing.",
  schema: {
    type: "object",
    properties: {
      earlier: { type: "array", items: { type: "string" }, description: "The first words of each earlier message of the person that the change needs. Leave it out when the last message says it all." },
    },
    required: [],
    additionalProperties: false,
  },
  parse(value) {
    const read = readArgs(value, ["earlier"]);
    if (!read.ok) return read;
    const { earlier } = read.fields;
    if (earlier === undefined || (Array.isArray(earlier) && earlier.length === 0)) return { ok: true, args: {} };
    if (!Array.isArray(earlier) || earlier.length > MAX_EARLIER || !earlier.every((text): text is string => typeof text === "string" && text.trim() !== "")) return { ok: false, issues: [EARLIER_ISSUE] };
    return { ok: true, args: { earlier } };
  },
  blocked: proposeBlocked,
  run: onOpenScheme("Assist could not make a proposal.", async ({ earlier }, { environment, scheme, said = [], draft }, { views }) => {
    const found = wordsOfPerson(said, earlier);
    if (!found.ok) return refused(found.reason, found.line);
    const { words } = found;
    const result = shownResult(await views.proposeScheme(words), ({ proposal, changes, blocked, canConfirm }) => {
      const notes = [
        `Proposal ${proposal} is open beside the chat, with ${counted(changes.length, "change")}. Nothing is written. Only the person's Confirm writes.`,
        `Compare changes with the request. Name each part of the request that the proposal does not have. Assist cannot build ${cannotBuildText()} from words.`,
        ...(changes.length > 1 ? ["The proposal shows the first change. The next one comes after the person confirms it."] : []),
        ...(blocked ? ["The proposal has an issue that blocks Confirm. The page shows the issue, so ask the person to read it."] : []),
        ...(canConfirm ? [] : ["The proposal has no Confirm in this session."]),
        ...(draft === undefined ? [] : [`Proposal ${draft} is still in "This session". The person can select it there.`]),
      ];
      return {
        state: "done",
        text: sourceText({ source: "the proposal of the page", environment, scheme, note: notes.join(" "), data: { proposal, changes } }),
        line: `Proposal ${proposal} is open, from ${words.length === 1 ? "your message" : `${words.length} of your messages`}`,
      };
    });
    return result.state === "failed" ? { ...result, text: `${result.text} ${NOT_AGAIN}` } : result;
  }),
};
