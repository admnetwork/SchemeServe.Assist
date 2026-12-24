import type { SchemeChoice } from "./FindScheme";
import { isTypedConfirm } from "./case/case-request-text";
import { SAVE_TEXT } from "./save-step";
import type { OpenBase } from "./scheme-edit-proposal";
import type { LoopView } from "./useLoop";
import type { OpenStatus } from "./useOpenScheme";

// The one place that chooses which request loop gets the message of the composer.
// Plan: docs/specs/doing/slice-13-chat-and-generation-plan.md, Task 9.
// Each request loop keeps its own state, its usage jobs, and its own replies. This hook only chooses.

const TEXT = {
  openSaved: "Open the Saved version to make a change.",
  setUnreadable: "Assist could not read this question set, so it cannot make a change.",
  // Slice 5 Task 11. A typed yes in the submission view confirms nothing and accepts no choice of Clef.
  ingestTypedYes: "A typed yes does not confirm and does not accept a choice of Clef. Use the controls of each decision.",
  // Slice 11 Task 22. Another loop would take the place of the build view and lose a build of several minutes.
  buildTyped: "A typed message does not confirm, and it does not change the build. Use the controls of the build.",
} as const;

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
  // True when a tool of the chat opened the view that shows. In the rules view and the find panel, the message then goes to the
  // chat. Temporary until Task 17.
  byChat?: boolean;
  // True when the shown proposal is a status proposal of a case.
  statusProposal: boolean;
  // True while a build is open. The build stays open while the import view shows.
  buildOpen: boolean;
  // True while a case is open.
  caseOpen: boolean;
  // Temporary until Task 16, when the chat can propose a scheme edit. True when the person chose "Change the scheme".
  changeScheme: boolean;
  // Temporary until Task 17, when the chat can propose a status change. True when the person chose "Change the case".
  changeCase: boolean;
  // Why the chat sends nothing now. Absent when it can send. It stops the chat only, and no other sender.
  chatNote?: string;
  // chat is absent when the page has no chat flag. The choice is then the choice of slice 12.
  senders: { echo: ComposerSend; schemeEdit: ComposerSend; rules: ComposerSend; cases: ComposerSend; chat?: ComposerSend };
  setDraft: (text: string) => void;
  say: (speaker: "you" | "assist", text: string) => void;
};

// With a note, the composer sends nothing. The note says why.
// choice is true while the person can choose the scheme edit in place of the chat. Temporary until Task 16.
// caseChoice is true while the person can choose a request on cases in place of the chat. Temporary until Task 17.
// toChat is true when the chat gets the message.
// to names the receiver, for the line below the message box: when it is not the chat, and when a tool changed the view. So a
// person who writes sees where the message goes. Absent when the page has no chat.
export type ComposerSender = { onSend: ComposerSend; note?: string; choice?: boolean; caseChoice?: boolean; toChat?: boolean; to?: string };

const TO = { chat: "chat", rules: "rules request", cases: "case request", scheme: "scheme change", none: "no one" } as const;

export function useComposerSender(input: ComposerSenderInput): ComposerSender {
  const sender = chooseSender(input);
  if (!input.senders.chat) return { ...sender, to: undefined };
  return sender.toChat ? { ...sender, to: input.byChat ? TO.chat : undefined } : sender;
}

function chooseSender({ viewKind, scheme, rulesRead, byChat = false, statusProposal, buildOpen, caseOpen, changeScheme, changeCase, chatNote, senders, setDraft, say }: ComposerSenderInput): ComposerSender {
  // A fixed reply calls no model and changes nothing.
  const replyWith = (reply: string, text: string) => {
    setDraft("");
    say("you", text);
    say("assist", reply);
  };

  // With the build view open, or the import view of a build, each message gets a fixed reply, and the build stays.
  if (viewKind === "build" || (viewKind === "import" && buildOpen)) {
    return { onSend: async (text) => replyWith(TEXT.buildTyped, text), to: TO.none };
  }
  // On the view of an open case, the chat gets the message, or the person chooses a request on cases.
  if (senders.chat && viewKind === "case" && caseOpen && !statusProposal) {
    return changeCase ? { onSend: senders.cases, caseChoice: true, to: TO.cases } : { onSend: senders.chat, caseChoice: true, note: chatNote, toChat: true };
  }
  // The chat opened the rules view or the find panel, so the conversation goes on.
  const toChat = byChat && senders.chat !== undefined;
  // With the find panel, the case view, or a status proposal, the composer sends a request in words on cases.
  if ((viewKind === "find" && !toChat) || viewKind === "case" || statusProposal) return { onSend: senders.cases, to: TO.cases };
  // With the rules view open, the composer sends a request in words about the rules.
  if (viewKind === "rules" && rulesRead && !toChat) return { onSend: senders.rules, to: TO.rules };

  // The chat gets the message, with each state of the scheme. It only reads, so it needs no Saved version.
  // Until Task 16, the person can choose the scheme edit of today in place of the chat.
  const choice = senders.chat !== undefined && canChangeScheme(scheme);
  const byScheme: ComposerSender = senders.chat && !(choice && changeScheme) ? { onSend: senders.chat, choice, note: chatNote, toChat: true } : { ...senderOfScheme(scheme, senders), choice };
  if (viewKind !== "ingest") return byScheme;
  // With the submission view open, a typed yes gets a fixed reply. Only the controls of the review close a decision.
  return {
    ...byScheme,
    onSend: async (text) => (isTypedConfirm(text) ? replyWith(TEXT.ingestTypedYes, text) : byScheme.onSend(text)),
  };
}

// Temporary until Task 16. True when the composer of today can take a scheme edit: a Saved set is open, and Assist can read
// it. A base that a save retired counts too, because its note then tells the person to load the scheme again.
function canChangeScheme({ subject, editBase }: ComposerSenderInput["scheme"]): boolean {
  return subject?.version === "saved" && editBase !== undefined;
}

// The composer sends a scheme edit when a Saved set is open, and the echo message when no scheme is open.
// A change applies to the Saved version only, so with the Published version open it sends nothing.
function senderOfScheme({ subject, status, editBase, isRetired }: ComposerSenderInput["scheme"], senders: ComposerSenderInput["senders"]): ComposerSender {
  const { echo, schemeEdit } = senders;
  if (!subject) return { onSend: echo, to: TO.none };
  if (subject.version === "published") return { onSend: echo, note: TEXT.openSaved, to: TO.none };
  if (editBase) return isRetired(editBase) ? { onSend: echo, note: SAVE_TEXT.reload, to: TO.none } : { onSend: schemeEdit, to: TO.scheme };
  return status === "opening" ? { onSend: echo, to: TO.none } : { onSend: echo, note: TEXT.setUnreadable, to: TO.none };
}
