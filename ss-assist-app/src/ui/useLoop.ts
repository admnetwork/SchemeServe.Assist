import { useCallback, useEffect, useRef, useState } from "react";
import type { Session } from "../client/session";
import type { Issue, Method, Proposal, Source } from "../domain/proposal";
import type { QuestionSet } from "../domain/question-set/types";
import { validateProposal } from "../domain/validate-proposal";
import type { PlainCoverage, PlainEdit } from "./scheme-edit-proposal";
import type { PlannedChanges } from "./planned-changes";
import type { ChatReply } from "./chat/chat-reply";
import { clockTime } from "./clock";

// The state of the session in the page: the messages, the draft, the proposals, and the open view. Each request loop reports here.
// The state lives in memory only. Nothing here writes to browser storage.
// Workspace mounts the composer again when the width crosses 1100, so the draft lives here and not in the composer.

export { ACT_ROUTE } from "../domain/act-stream";

// A field with another name stays out of the summary of a read.
const FIELD_NAME = /^[A-Za-z_][A-Za-z0-9_.-]{0,99}$/;

const TEXT = {
  loadFailed: "Load failed",
  actFailed: "Act failed",
} as const;

export type LoopStage = "Load" | "Act";

export type Message = {
  id: number;
  speaker: "you" | "assist";
  text: string;
  // The time of the message in the clock of the browser, as "09:02".
  at?: string;
  // An Assist reply that links to a proposal of this session.
  proposalId?: string;
  // An Assist reply to a request that a model read. The conversation shows the model badge with it.
  method?: Method;
  // Words of the model in a reply, such as the reason of a request that Assist did not run. The conversation shows them
  // in their own element, marked as the model's words, never inside the text of Assist.
  quote?: string;
  // The history lines of one request share a fold key. The conversation shows the latest line of a key and folds the
  // older lines (plan docs/specs/doing/slice-2a-feedback-from-user-plan.md, Task 7).
  fold?: string;
  // The chat has this message (slice 13 Task 10). "you" is a message of the person. A ChatReply is a turn of Assist. It
  // holds its own text, so that a part of a reply does not render the workspace. The field text is then empty.
  chat?: "you" | ChatReply;
};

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

// What the person must see above Confirm: the messages of the person that made the change, and each source with personal data
// that the chat used in the conversation. answered is the reply of the chat with the question that the last message answers.
// notNamed has the title of each page that gets a new question, and that these texts do not name. kind is absent for a scheme edit.
export type FromChat = Readonly<{ words: readonly string[]; answered?: string; notNamed?: readonly string[]; used: readonly ("case" | "submission")[]; kind?: "status" }>;

// The open scheme of an open-scheme proposal, or of the open that a scheme edit used. insurerIds holds the insurers list of the scheme record
// (SchemesApi/Models/Schemes/Scheme.cs:104), or null when the record has no valid list. Ids only, no names.
// openId is the id of the open-scheme proposal. Each open gives a new id, so the rules view reads the rules again.
// renewable is the Renewable flag of the scheme record (SchemesApi/Models/Schemes/Scheme.cs:75), or null when the record
// has no boolean flag. A ref with no renewable field is the same as null (slice 5 Task 17). hidden is the Disabled flag
// of the scheme record (slice 15 Task 14), or null when it is not a boolean.
export type OpenSchemeRef = { schemeId: number; name: string; insurerIds: readonly number[] | null; openId: string; renewable?: boolean | null; hidden?: boolean | null; otherAccount?: boolean };

// A proposal from another loop of this session, such as open a scheme. The session list gives it its number.
export type OtherProposal = Omit<SessionProposal, "number">;

export type LoopView =
  | { kind: "empty" }
  // The title names the work, for example "Opening <scheme>". With no title, the panel names the message.
  // startedAt is the start of the run, in epoch milliseconds. The view keeps it, so that the working line
  // keeps its time when the panel mounts again (plan Task 10 of slice 2a). A change of stage keeps it.
  | { kind: "running"; stage: LoopStage; title?: string; startedAt: number }
  | { kind: "failed"; stage: LoopStage; issue: Issue; sources: Source[] }
  | { kind: "proposal"; id: string }
  // The rules view of the open scheme. It has no proposal. useRules holds the rules.
  | { kind: "rules" }
  // The compare of two versions of the open scheme's question set. It has no proposal. useCompareVersions holds it.
  | { kind: "compare" }
  // The open case. It has no proposal. useOpenCase holds the case.
  | { kind: "case" }
  // The find panel: the case records of the open scheme, and a case id. It has no proposal. useCaseList holds the list.
  | { kind: "find" }
  // The submission drop and the manual form of the open scheme. It has no proposal in phase 1. useIngest holds it.
  | { kind: "ingest" }
  // The export panel of the open scheme. It only reads, so it has no proposal. useExport holds it.
  | { kind: "export" }
  // The import of a bundle, slice 7 Task 6. It opens with no scheme, in a session that can write. useImport holds it.
  | { kind: "import" }
  // The read view of "Build from a source", slice 11 Task 7. It has the rule of the import. BuildPanel holds the read.
  | { kind: "build" }
  // The endorsement load of the open scheme, slice 11 Task 3. Only in a session that can write. useEndorsementLoad holds it.
  | { kind: "endorsement-load" }
  // The usage page, slice 14 Task 16. For an AdmSuperUser, with or without a scheme. useUsageReport holds its rows.
  | { kind: "usage" }
  // The generator of answer sets of the open scheme (slice 13 Task 37). It has no proposal. useGenerator holds the sets.
  | { kind: "synthetic" }
  // The product specification of the open scheme (slice 13 Task 32). It has no proposal. SpecificationPanel holds the document.
  | { kind: "specification" }
  // The export tables of the open scheme (slice 13 Task 46). It has no proposal. TablesPanel holds the file.
  | { kind: "tables" }
  // The panel that finds the personal data of a document (slice 13 Task 42), with or without a scheme. The panel holds the text.
  | { kind: "personal" };

type LoopOptions = { session: Session };

// The blocking issue of a loop that stopped at a stage.
export function loopIssue(stage: LoopStage, reason: string): Issue {
  return { id: `loop:${stage.toLowerCase()}`, title: stage === "Load" ? TEXT.loadFailed : TEXT.actFailed, reason, blocking: true };
}

// The names of the fields of a record that the Worker accepts. Names only, never values.
export function fieldNames(record: Record<string, unknown>): string[] {
  return Object.keys(record).filter((field) => FIELD_NAME.test(field));
}

export function useLoop({ session }: LoopOptions) {
  const [messages, setMessages] = useState<Message[]>([]);
  const [draft, setDraft] = useState("");
  const [proposals, setProposals] = useState<SessionProposal[]>([]);
  const [view, setView] = useState<LoopView>({ kind: "empty" });
  // The steps that the person left out, for each proposal id. Only a publish step has an include control.
  // Task 9 reads it when the person confirms. It holds step numbers only.
  const [leftOut, setLeftOut] = useState<ReadonlyMap<string, ReadonlySet<number>>>(() => new Map());

  // Refs give the next numbers without a wait for a render.
  const nextMessage = useRef(1);
  const nextProposal = useRef(1);
  // A reply link and the session strip find a proposal by its id, so each id must be new.
  const seen = useRef(new Set<string>());
  // False after unmount. A loop that ends after unmount changes no state.
  const mounted = useRef(false);
  // The token of the view. Each action that sets the view takes a new token. A loop that began with an older
  // token gives no view and no reply, so a late read cannot replace what the person chose after it.
  const viewToken = useRef(0);
  // The view before the last begin. settle shows it again.
  const beforeRun = useRef<LoopView>({ kind: "empty" });

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const say = useCallback((speaker: Message["speaker"], text: string, proposalId?: string, method?: Method, quote?: string, fold?: string) => {
    const id = nextMessage.current++;
    const message: Message = { id, speaker, text, proposalId, at: clockTime() };
    if (method) message.method = method;
    if (quote !== undefined) message.quote = quote;
    if (fold !== undefined) message.fold = fold;
    setMessages((current) => [...current, message]);
  }, []);

  // The messages of a chat turn: the text of the person, or the reply of Assist.
  const addChat = useCallback((entry: string | ChatReply) => {
    const id = nextMessage.current++;
    const message: Message = typeof entry === "string" ? { id, speaker: "you", text: entry, chat: "you", at: clockTime() } : { id, speaker: "assist", text: "", chat: entry, at: clockTime() };
    setMessages((current) => [...current, message]);
  }, []);

  // A new conversation of the chat. The messages of the other loops stay.
  const dropChat = useCallback(() => setMessages((current) => current.filter((message) => message.chat === undefined)), []);

  // A reply link selects its proposal.
  const select = useCallback((id: string) => {
    viewToken.current += 1;
    setView({ kind: "proposal", id });
  }, []);

  // Another loop of this session, such as open a scheme, reports its progress, its stop, and its proposal here.
  // Its proposals join the same list, so the "This session" strip and the top bar count show all of them.
  // A loop that starts at Act, such as a scheme edit, uses the open set as its Load.
  // begin returns the token of its view. stop and showRules with that token act only while it is current.
  const begin = useCallback((title: string, stage: LoopStage = "Load"): number => {
    const token = ++viewToken.current;
    // settle shows this view again. A run never starts from a run view, but the empty view replaces one.
    beforeRun.current = viewRef.current.kind === "running" ? { kind: "empty" } : viewRef.current;
    if (mounted.current) setView({ kind: "running", stage, title, startedAt: Date.now() });
    return token;
  }, []);

  // A run that began with begin ends with a reply and no proposal and no failure (Task T3b, a typed request that is
  // not a scheme edit). The view from before the run shows again. It acts only while the token is current. With no reply, it says
  // nothing: a tool of the chat gives its own line.
  const settle = useCallback(
    (token: number, reply?: string, method?: Method) => {
      if (!mounted.current || token !== viewToken.current) return;
      setView(beforeRun.current);
      if (reply !== undefined) say("assist", reply, undefined, method);
    },
    [say],
  );

  const stop = useCallback(
    (stage: LoopStage, issue: Issue, sources: Source[], token?: number) => {
      if (!mounted.current) return;
      if (token !== undefined && token !== viewToken.current) return;
      setView({ kind: "failed", stage, issue, sources });
      say("assist", issue.reason);
    },
    [say],
  );

  // Returns the number of the proposal in this session, or undefined when the id is already in this session. The
  // proposal is then not added. Without a reply, only a proposal with a blocking issue gets a line. A reply gets the
  // readiness of the proposal.
  const add = useCallback(
    (entry: OtherProposal, reply?: { text: (ready: boolean) => string; method?: Method }): number | undefined => {
      if (!mounted.current || seen.current.has(entry.proposal.id)) return undefined;
      const number = nextProposal.current++;
      seen.current.add(entry.proposal.id);
      setProposals((list) => [...list, { ...entry, number }]);
      viewToken.current += 1;
      setView({ kind: "proposal", id: entry.proposal.id });
      const ready = validateProposal(entry.proposal, session.identity).length === 0;
      if (reply) say("assist", reply.text(ready), entry.proposal.id, reply.method);
      else if (!ready) say("assist", `Proposal ${number} has an issue that blocks sign-off.`, entry.proposal.id);
      return number;
    },
    [say, session],
  );

  const setIncluded = useCallback((id: string, n: number, included: boolean) => {
    setLeftOut((current) => {
      const steps = new Set(current.get(id) ?? []);
      if (included) steps.delete(n);
      else steps.add(n);
      const next = new Map(current);
      next.set(id, steps);
      return next;
    });
  }, []);

  // The rules view takes the proposal column. With a reply, the conversation says what was read.
  // Without a reply, the view comes back with no new message.
  // With a token from begin, it acts only while that token is current. It returns false when it does nothing.
  const showRules = useCallback(
    (reply?: string, token?: number): boolean => {
      if (!mounted.current) return false;
      if (token !== undefined && token !== viewToken.current) return false;
      if (token === undefined) viewToken.current += 1;
      setView({ kind: "rules" });
      if (reply !== undefined) say("assist", reply);
      return true;
    },
    [say],
  );

  // The compare view takes the proposal column. A later proposal replaces the view. While any loop runs, such as an
  // open or a scheme edit that began with begin, the panel stays and showCompare does nothing.
  const viewRef = useRef(view);
  viewRef.current = view;
  const showCompare = useCallback(() => {
    if (!mounted.current || viewRef.current.kind === "running") return;
    viewToken.current += 1;
    setView({ kind: "compare" });
  }, []);

  // The case view takes the proposal column. With a reply, the conversation says what was read. A reply to a request
  // in words has the method of the model.
  const showCase = useCallback(
    (reply?: string, method?: Method) => {
      if (!mounted.current) return;
      viewToken.current += 1;
      setView({ kind: "case" });
      if (reply !== undefined) say("assist", reply, undefined, method);
    },
    [say],
  );

  // The find panel takes the proposal column. A later proposal or case replaces it. While any loop runs, the panel
  // stays, as for showCompare, so the reason of a failed run still shows. It returns false when it does nothing.
  const showFind = useCallback((): boolean => {
    if (!mounted.current || viewRef.current.kind === "running") return false;
    viewToken.current += 1;
    setView({ kind: "find" });
    return true;
  }, []);

  // The submission drop and the manual form take the proposal column. While any loop runs, the panel stays, as for
  // showFind. It returns false when it does nothing.
  // With a token from begin, it ends that run: it acts only while that token is current (Task T3b, a typed request
  // for a submission).
  const showIngest = useCallback((token?: number): boolean => {
    if (!mounted.current) return false;
    if (token !== undefined) {
      if (token !== viewToken.current) return false;
    } else {
      if (viewRef.current.kind === "running") return false;
      viewToken.current += 1;
    }
    setView({ kind: "ingest" });
    return true;
  }, []);

  // The export panel takes the proposal column. While any loop runs, the panel stays, as for showFind. It returns
  // false when it does nothing.
  const showExport = useCallback((): boolean => {
    if (!mounted.current || viewRef.current.kind === "running") return false;
    viewToken.current += 1;
    setView({ kind: "export" });
    return true;
  }, []);

  // The import panel takes the proposal column. While any loop runs, the panel stays, as for showExport. It returns
  // false when it does nothing.
  const showImport = useCallback((): boolean => {
    if (!mounted.current || viewRef.current.kind === "running") return false;
    viewToken.current += 1;
    setView({ kind: "import" });
    return true;
  }, []);

  // The read view of "Build from a source" takes the proposal column, as showImport does. It returns false when it does
  // nothing.
  const showBuild = useCallback((): boolean => {
    if (!mounted.current || viewRef.current.kind === "running") return false;
    viewToken.current += 1;
    setView({ kind: "build" });
    return true;
  }, []);

  // The endorsement load panel takes the proposal column, as for showExport. It returns false when it does nothing.
  const showEndorsementLoad = useCallback((): boolean => {
    if (!mounted.current || viewRef.current.kind === "running") return false;
    viewToken.current += 1;
    setView({ kind: "endorsement-load" });
    return true;
  }, []);

  // The usage page takes the proposal column, as for showExport. It returns false when it does nothing.
  const showUsage = useCallback((): boolean => {
    if (!mounted.current || viewRef.current.kind === "running") return false;
    viewToken.current += 1;
    setView({ kind: "usage" });
    return true;
  }, []);

  // The generator panel takes the proposal column, as for showExport. It returns false when it does nothing.
  const showSynthetic = useCallback((): boolean => {
    if (!mounted.current || viewRef.current.kind === "running") return false;
    viewToken.current += 1;
    setView({ kind: "synthetic" });
    return true;
  }, []);

  // The product specification takes the proposal column, as for showExport. It returns false when it does nothing.
  const showSpecification = useCallback((): boolean => {
    if (!mounted.current || viewRef.current.kind === "running") return false;
    viewToken.current += 1;
    setView({ kind: "specification" });
    return true;
  }, []);

  // The export tables take the proposal column, as for showExport. It returns false when it does nothing.
  const showTables = useCallback((): boolean => {
    if (!mounted.current || viewRef.current.kind === "running") return false;
    viewToken.current += 1;
    setView({ kind: "tables" });
    return true;
  }, []);

  // The panel for personal data takes the proposal column, as for showExport. It returns false when it does nothing.
  const showPersonal = useCallback((): boolean => {
    if (!mounted.current || viewRef.current.kind === "running") return false;
    viewToken.current += 1;
    setView({ kind: "personal" });
    return true;
  }, []);

  // "Start" in the subject bar: the start cards take the proposal column again. While any loop runs, the panel stays,
  // as for showImport. It returns false when it does nothing. The proposals of the session stay.
  const showStart = useCallback((): boolean => {
    if (!mounted.current || viewRef.current.kind === "running") return false;
    viewToken.current += 1;
    setView({ kind: "empty" });
    return true;
  }, []);

  return {
    messages,
    draft,
    setDraft,
    proposals,
    view,
    select,
    begin,
    settle,
    stop,
    add,
    say,
    addChat,
    dropChat,
    leftOut,
    setIncluded,
    showRules,
    showCompare,
    showCase,
    showFind,
    showIngest,
    showExport,
    showImport,
    showBuild,
    showEndorsementLoad,
    showUsage,
    showSynthetic,
    showSpecification,
    showTables,
    showPersonal,
    showStart,
  };
}

export type Loop = ReturnType<typeof useLoop>;
