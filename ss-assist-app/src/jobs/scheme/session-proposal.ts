import type { Issue, Method, Proposal, Source } from "../../domain/proposal";
import type { QuestionSet } from "../../domain/question-set/types";
import type { FromChat, LoopStage, OpenSchemeRef } from "../loop";
import type { PlannedChanges } from "./planned-changes";
import type { PlainCoverage, PlainEdit } from "./scheme-edit-proposal";

// The sources are the summaries that the browser read. Part 1 shows them, not the copy in the Worker reply.
// An open-scheme proposal also keeps its parsed question set, in memory only. The tree of Task 4 reads it.
// riskGroupsRead is false when Core did not give the risk groups, so a risk-group check cannot be evaluated.
export type SessionProposal = {
  number: number;
  proposal: Proposal;
  sources: Source[];
  questionSet?: QuestionSet;
  riskGroupsRead?: boolean;
  // The open scheme, for the one scheme row in part 1. Open-scheme and scheme-edit proposals have it.
  scheme?: OpenSchemeRef;
  // Plain lines for part 1 that the proposal contract has no field for, such as the lookup shortlist count.
  contextNotes?: string[];
  // The plain words of a scheme edit for parts 2 to 4. In memory only.
  plain?: PlainEdit;
  // The coverage of the request kind of a scheme edit, in plain words. In memory only.
  coverage?: PlainCoverage;
  // The list of planned changes of a scheme edit with more than one change. In memory only.
  planned?: PlannedChanges;
  // Present when a tool of the chat made the proposal (slice 13 Task 16). In memory only.
  fromChat?: FromChat;
};

// A proposal from another loop of this session, such as open a scheme. The session list gives it its number.
export type OtherProposal = Omit<SessionProposal, "number">;

// The parts of the loop of the page that the open and the edit of a scheme use. useLoop has them, and a second UI gives its own.
export type SchemeLoop = {
  begin: (title: string, stage?: LoopStage) => number;
  settle: (token: number, reply?: string, method?: Method) => void;
  stop: (stage: LoopStage, issue: Issue, sources: Source[], token?: number) => void;
  add: (entry: OtherProposal, reply?: { text: (ready: boolean) => string; method?: Method }) => number | undefined;
  say: (speaker: "you" | "assist", text: string, proposalId?: string, method?: Method, quote?: string, fold?: string) => void;
  setDraft: (draft: string) => void;
};
