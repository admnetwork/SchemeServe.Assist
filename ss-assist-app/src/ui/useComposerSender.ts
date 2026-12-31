import { VERSION_TEXT } from "../domain/scheme-version";
import type { SchemeChoice } from "../jobs/find/scheme-choice";
import { isTypedConfirm } from "../jobs/case/case-request-text";
import { SAVE_TEXT } from "../jobs/scheme/save-step";
import type { OpenBase } from "../jobs/scheme/scheme-edit-proposal";
import type { LoopView } from "./useLoop";
import type { OpenStatus } from "../jobs/scheme/useOpenScheme";

// The one place that chooses which request loop gets the message of the composer.
// Plan: docs/specs/doing/slice-13-chat-and-generation-plan.md, Task 9.
// Each request loop keeps its own state, its usage jobs, and its own replies. This hook only chooses.

const TEXT = {
  nothingOpen: "Open a scheme or a case first.",
  // Slice 5 Task 11. A typed yes in the submission view confirms nothing and accepts no choice of Clef.
  ingestTypedYes: "A typed yes does not confirm and does not accept a choice of Clef. Use the controls of each decision.",
  // Slice 11 Task 22. Another loop would take the place of the build view and lose a build of several minutes.
  buildTyped: "A typed message does not confirm, and it does not change the build. Use the controls of the build.",
} as const;

export const EDIT_TEXT = { setUnreadable: "Assist could not read this question set, so it cannot make a change." } as const;

export type ComposerSend = (text: string) => Promise<void>;

export type ComposerSenderInput = {
  viewKind: LoopView["kind"];
  // The open scheme, as useOpenScheme gives it.
  scheme: {
    subject?: SchemeChoice;
    status: OpenStatus;
    editBase?: OpenBase;
    isRetired: (base: OpenBase) => boolean;
  };
  // True when useRules has the rules of the rules view.
  rulesRead: boolean;
  // True when the shown proposal is a status proposal of a case.
  statusProposal: boolean;
  // True while a build is open. The build stays open while the import view shows.
  buildOpen: boolean;
  // Why the chat sends nothing now. Absent when it can send.
  chatNote?: string;
  // chat is absent when the page has no chat flag. The choice is then the choice of slice 12.
  senders: { schemeEdit: ComposerSend; rules: ComposerSend; cases: ComposerSend; chat?: ComposerSend };
  setDraft: (text: string) => void;
  say: (speaker: "you" | "assist", text: string) => void;
};

// With a note, the composer sends nothing. The note says why.
export type ComposerSender = { onSend: ComposerSend; note?: string };

const SEND_NOTHING: ComposerSend = async () => {};

export function useComposerSender({ viewKind, scheme, rulesRead, statusProposal, buildOpen, chatNote, senders, setDraft, say }: ComposerSenderInput): ComposerSender {
  // With the chat, each message goes to it, on every view (slice 13 Task 17). A tool of the chat starts each other request. A typed
  // yes is a message, and no tool writes.
  if (senders.chat) return { onSend: senders.chat, note: chatNote };

  // The rest is for a page with no chat. Task 20 removes it with the flag.
  // A fixed reply calls no model and changes nothing.
  const replyWith = (reply: string, text: string) => {
    setDraft("");
    say("you", text);
    say("assist", reply);
  };

  // With the build view open, or the import view of a build, each message gets a fixed reply, and the build stays.
  if (viewKind === "build" || (viewKind === "import" && buildOpen)) return { onSend: async (text) => replyWith(TEXT.buildTyped, text) };
  // With the find panel, the case view, or a status proposal, the composer sends a request in words on cases.
  if (viewKind === "find" || viewKind === "case" || statusProposal) return { onSend: senders.cases };
  // The rules view takes a request in words about the rules.
  if (viewKind === "rules" && rulesRead) return { onSend: senders.rules };

  const byScheme = senderOfScheme(scheme, senders.schemeEdit);
  if (viewKind !== "ingest") return byScheme;
  // With the submission view open, a typed yes gets a fixed reply. Only the controls of the review close a decision.
  return {
    ...byScheme,
    onSend: async (text) => (isTypedConfirm(text) ? replyWith(TEXT.ingestTypedYes, text) : byScheme.onSend(text)),
  };
}

// With no chat, the composer sends a scheme edit when a Saved set is open.
// A change applies to the Saved version only, so with the Published version open it sends nothing.
function senderOfScheme({ subject, status, editBase, isRetired }: ComposerSenderInput["scheme"], schemeEdit: ComposerSend): ComposerSender {
  if (!subject) return { onSend: SEND_NOTHING, note: TEXT.nothingOpen };
  if (subject.version === "published") return { onSend: SEND_NOTHING, note: VERSION_TEXT.openSaved };
  if (editBase) return isRetired(editBase) ? { onSend: SEND_NOTHING, note: SAVE_TEXT.reload } : { onSend: schemeEdit };
  // The page keeps Send off while the scheme opens.
  return status === "opening" ? { onSend: SEND_NOTHING } : { onSend: SEND_NOTHING, note: EDIT_TEXT.setUnreadable };
}
