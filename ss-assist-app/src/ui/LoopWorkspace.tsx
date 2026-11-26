import { useEffect, useMemo, useRef, useState } from "react";
import type { FetchLike } from "../client/auth";
import type { Session } from "../client/session";
import type { SchemeChoice } from "./FindScheme";
import { Composer } from "./Composer";
import { ContextPart } from "./ContextPart";
import { Conversation } from "./Conversation";
import { greetingText, NothingRead } from "./EmptyPanels";
import { LoopFailure, LoopProgress, ProposalView, type SessionItem } from "./Proposal";
import { QuestionSetTree } from "./QuestionSetTree";
import { RulesColumn } from "./rules/RulesColumn";
import { useRules } from "./rules/useRules";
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

// The subject bar and the workspace with the loops of this session: the echo loop, open a scheme, and the rules view.
// The loop state lives here, above Workspace, so the draft and the messages stay when the composer moves to the dock and back.
// Both loops add to the one session list in useLoop.
export function LoopWorkspace({ session, fetch, onSessionEnded, onProposalCount, width, storage }: LoopWorkspaceProps) {
  const loop = useLoop({ session, fetch, onSessionEnded });
  const scheme = useOpenScheme({ session, fetch, onSessionEnded, loop });
  const rules = useRules({ session, fetch, onSessionEnded, loop });
  const { environment, readOnly } = session.identity;
  // The find panel of the subject bar. The "Update rules" starting point opens it with the purpose "rules":
  // the pick then opens the scheme as usual and shows its rules view. "Open or find" opens it with the purpose "open".
  const [finding, setFinding] = useState(false);
  const findPurpose = useRef<"open" | "rules">("open");
  function onFinding(open: boolean) {
    if (open) findPurpose.current = "open";
    setFinding(open);
  }
  function findForRules() {
    findPurpose.current = "rules";
    setFinding(true);
  }
  async function openChoice(choice: SchemeChoice) {
    const purpose = findPurpose.current;
    findPurpose.current = "open";
    const opened = await scheme.open(choice);
    if (purpose === "rules" && opened) await rules.open(opened);
  }
  const { view } = loop;

  const replies = loop.messages.filter((message) => message.speaker === "assist");
  const lastReply = replies.length > 0 ? replies[replies.length - 1].text : greetingText(environment);
  const items: SessionItem[] = loop.proposals.map(({ number, proposal }) => ({ id: proposal.id, number, title: proposal.title }));
  const shown = view.kind === "proposal" ? loop.proposals.find((item) => item.proposal.id === view.id) : undefined;

  // The tree reads the parsed set from memory. A set that does not parse has none, so it shows no tree.
  // useMemo keeps the same element while the set is the same, so a composer keystroke does not render the tree.
  const questionSet = shown?.questionSet;
  const tree = useMemo(() => (questionSet ? <QuestionSetTree set={questionSet} /> : undefined), [questionSet]);
  const schemeOfShown = shown?.scheme;
  const openRules = rules.open;
  const schemeSource = schemeOfShown
    ? { ...schemeOfShown, set: questionSet, tree, onRules: () => void openRules(schemeOfShown) }
    : undefined;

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
  let proposal = <EmptyProposal onRules={findForRules} />;
  // Only the rules view gives a rail. Below 1000 its Context then collapses to the rail first.
  let contextRail: { sources: number; notRead: number } | undefined;
  if (view.kind === "running") {
    proposal = <LoopProgress stage={view.stage} title={view.title} />;
  } else if (view.kind === "failed") {
    context = <ContextPart context={{ sources: view.sources, notRead: [] }} />;
    proposal = <LoopFailure stage={view.stage} issue={view.issue} readOnly={readOnly} />;
  } else if (view.kind === "rules" && rules.data) {
    // The rules view takes the proposal column when no proposal is selected. Context lists its sources only.
    context = <ContextPart context={{ sources: rules.data.sources, notRead: rules.data.notRead }} />;
    proposal = <RulesColumn data={rules.data} />;
    contextRail = { sources: rules.data.sources.length, notRead: rules.data.notRead.length };
  } else if (shown) {
    // The key gives each proposal its own open state, so a page open on one proposal is not open on the next.
    context = (
      <ContextPart
        key={shown.proposal.id}
        context={{ sources: shown.sources, notRead: shown.proposal.context.notRead }}
        scheme={schemeSource}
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
        onOpen={(choice) => void openChoice(choice)}
        onVersion={scheme.changeVersion}
        onSessionEnded={onSessionEnded}
        finding={finding}
        onFinding={onFinding}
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
        contextRail={contextRail}
        proposal={<div ref={panel}>{proposal}</div>}
      />
    </>
  );
}
