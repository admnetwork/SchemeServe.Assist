import type { FetchLike } from "../client/auth";
import type { Session } from "../client/session";
import { Composer } from "./Composer";
import { ContextPart } from "./ContextPart";
import { Conversation } from "./Conversation";
import { greetingText, NothingRead } from "./EmptyPanels";
import { LoopFailure, LoopProgress, ProposalView, type SessionItem } from "./Proposal";
import { EmptyProposal } from "./StartingPoints";
import { useLoop } from "./useLoop";
import { Workspace, type PanelStorage } from "./Workspace";

export type LoopWorkspaceProps = {
  session: Session;
  fetch: FetchLike;
  onSessionEnded: () => void;
  // Tests give a width and a storage double. The page measures the element and uses localStorage.
  width?: number;
  storage?: PanelStorage | null;
};

// The workspace with the echo loop. The loop state lives here, above Workspace,
// so the draft and the messages stay when the composer moves to the dock and back.
export function LoopWorkspace({ session, fetch, onSessionEnded, width, storage }: LoopWorkspaceProps) {
  const loop = useLoop({ session, fetch, onSessionEnded });
  const { environment, readOnly } = session.identity;
  const { view } = loop;

  const replies = loop.messages.filter((message) => message.speaker === "assist");
  const lastReply = replies.length > 0 ? replies[replies.length - 1].text : greetingText(environment);
  const items: SessionItem[] = loop.proposals.map(({ number, proposal }) => ({ id: proposal.id, number, title: proposal.title }));
  const shown = view.kind === "proposal" ? loop.proposals.find((item) => item.proposal.id === view.id) : undefined;

  let context = <NothingRead />;
  let proposal = <EmptyProposal />;
  if (view.kind === "running") {
    proposal = <LoopProgress stage={view.stage} />;
  } else if (view.kind === "failed") {
    context = <ContextPart context={{ sources: view.sources, notRead: [] }} />;
    proposal = <LoopFailure stage={view.stage} issue={view.issue} readOnly={readOnly} />;
  } else if (shown) {
    context = <ContextPart context={shown.proposal.context} />;
    proposal = <ProposalView proposal={shown.proposal} number={shown.number} session={items} readOnly={readOnly} />;
  }

  return (
    <Workspace
      width={width}
      storage={storage}
      conversation={
        <Conversation
          environment={environment}
          messages={loop.messages}
          proposals={loop.proposals}
          selected={shown?.proposal.id}
          onSelect={loop.select}
        />
      }
      composer={<Composer draft={loop.draft} busy={loop.busy} onDraft={loop.setDraft} onSend={loop.send} />}
      lastReply={lastReply}
      messageCount={1 + loop.messages.length}
      context={context}
      proposal={proposal}
    />
  );
}
