import { useEffect, useMemo, useRef } from "react";
import type { FetchLike } from "../client/auth";
import type { Session } from "../client/session";
import { Composer } from "./Composer";
import { ContextPart, type SourceBodies } from "./ContextPart";
import { Conversation } from "./Conversation";
import { greetingText, NothingRead } from "./EmptyPanels";
import { LoopFailure, LoopProgress, ProposalView, type SessionItem } from "./Proposal";
import { QUESTION_SET_SOURCE_ID } from "./useOpenScheme";
import { QuestionSetTree } from "./QuestionSetTree";
import { EmptyProposal } from "./StartingPoints";
import { SubjectBar } from "./SubjectBar";
import { useLoop } from "./useLoop";
import { useOpenScheme } from "./useOpenScheme";
import { Workspace, type PanelStorage } from "./Workspace";

export type LoopWorkspaceProps = {
  session: Session;
  fetch: FetchLike;
  onSessionEnded: () => void;
  // Gives the number of proposals in this session to the top bar.
  onProposalCount?: (count: number) => void;
  // Tests give a width and a storage double. The page measures the element and uses localStorage.
  width?: number;
  storage?: PanelStorage | null;
};

// The subject bar and the workspace with the loops of this session: the echo loop and open a scheme.
// The loop state lives here, above Workspace, so the draft and the messages stay when the composer moves to the dock and back.
// Both loops add to the one session list in useLoop.
export function LoopWorkspace({ session, fetch, onSessionEnded, onProposalCount, width, storage }: LoopWorkspaceProps) {
  const loop = useLoop({ session, fetch, onSessionEnded });
  const scheme = useOpenScheme({ session, fetch, onSessionEnded, loop });
  const { environment, readOnly } = session.identity;
  const { view } = loop;

  const replies = loop.messages.filter((message) => message.speaker === "assist");
  const lastReply = replies.length > 0 ? replies[replies.length - 1].text : greetingText(environment);
  const items: SessionItem[] = loop.proposals.map(({ number, proposal }) => ({ id: proposal.id, number, title: proposal.title }));
  const shown = view.kind === "proposal" ? loop.proposals.find((item) => item.proposal.id === view.id) : undefined;

  // The tree reads the parsed set from memory. A set that does not parse has none, so it shows no tree.
  // useMemo keeps the same element while the set is the same, so a composer keystroke does not render the tree.
  const questionSet = shown?.questionSet;
  const bodies = useMemo(() => {
    const result: SourceBodies = {};
    if (questionSet) result[QUESTION_SET_SOURCE_ID] = { label: "Pages and questions", body: <QuestionSetTree set={questionSet} /> };
    return result;
  }, [questionSet]);

  const proposalCount = loop.proposals.length;
  useEffect(() => {
    onProposalCount?.(proposalCount);
  }, [proposalCount, onProposalCount]);

  // A reply link moves focus to the heading of its proposal, after the panel shows it.
  const panel = useRef<HTMLDivElement>(null);
  const focusHeading = useRef(false);
  function select(id: string) {
    focusHeading.current = true;
    loop.select(id);
  }
  useEffect(() => {
    if (!focusHeading.current) return;
    focusHeading.current = false;
    panel.current?.querySelector<HTMLElement>("h1[tabindex='-1']")?.focus();
  });

  let context = <NothingRead />;
  let proposal = <EmptyProposal />;
  if (view.kind === "running") {
    proposal = <LoopProgress stage={view.stage} title={view.title} />;
  } else if (view.kind === "failed") {
    context = <ContextPart context={{ sources: view.sources, notRead: [] }} />;
    proposal = <LoopFailure stage={view.stage} issue={view.issue} readOnly={readOnly} />;
  } else if (shown) {
    // The key gives each proposal its own open state, so a page open on one proposal is not open on the next.
    context = (
      <ContextPart
        key={shown.proposal.id}
        context={{ sources: shown.sources, notRead: shown.proposal.context.notRead }}
        bodies={bodies}
      />
    );
    proposal = <ProposalView proposal={shown.proposal} number={shown.number} session={items} readOnly={readOnly} />;
  }

  return (
    <>
      <SubjectBar
        session={session}
        fetch={fetch}
        subject={scheme.subject}
        subjectFailed={scheme.status === "failed"}
        onOpen={(choice) => void scheme.open(choice)}
        onVersion={scheme.changeVersion}
        onSessionEnded={onSessionEnded}
      />
      <Workspace
        width={width}
        storage={storage}
        conversation={
          <Conversation
            environment={environment}
            messages={loop.messages}
            proposals={loop.proposals}
            selected={shown?.proposal.id}
            onSelect={select}
          />
        }
        composer={<Composer draft={loop.draft} busy={loop.busy} onDraft={loop.setDraft} onSend={loop.send} />}
        lastReply={lastReply}
        messageCount={1 + loop.messages.length}
        context={context}
        proposal={<div ref={panel}>{proposal}</div>}
      />
    </>
  );
}
