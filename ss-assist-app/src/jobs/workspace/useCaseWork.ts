import { useRef } from "react";
import type { ApiClient } from "../../client/api";
import type { TargetStatus } from "../../domain/case/statuses";
import { useCaseList } from "../case/useCaseList";
import { caseSchemeSet, useCaseQuestions } from "../case/useCaseQuestions";
import { useConsequences } from "../case/useConsequences";
import { useOpenCase, type OpenCaseResult, type OpenOptions, type OtherScheme } from "../case/useOpenCase";
import { STATUS_CHANGE_TEXT, useStatusChange } from "../case/useStatusChange";
import { leaveQuestion } from "../leave";
import type { OpenSchemeRef } from "../loop";
import { testChoices } from "../rules/rules-request";
import type { RequestedRun } from "../rules/useRequestedRun";
import { testReply } from "../rules/test-text";
import type { RulesData, useRules } from "../rules/useRules";
import { useRulesRequest } from "../rules/useRulesRequest";
import { useRuleTest, type TestChoices } from "../rules/useRuleTest";
import { useJobs } from "../usage/useJobs";
import type { Confirmer, OpenSchemeState, Page } from "./page";
import type { LeaveDoor } from "./useLeaveDoor";

// The open case and its jobs: the rule test, the requests in words on the rules view, the change of a status, the
// consequences of that change, and the list of case records.

type Options = Page & { scheme: OpenSchemeState; rules: ReturnType<typeof useRules>; confirmer: Confirmer; door: LeaveDoor };

export function useCaseWork({ session, fetch, onSessionEnded, loop, scheme, rules, confirmer, door }: Options) {
  // The one open case of the workspace. The subject bar shows its chip whenever a case is open.
  const cases = useOpenCase({ session, fetch, onSessionEnded });
  // The question text for the answers of the open case. It uses the Published set of the open scheme when it can.
  const caseQuestions = useCaseQuestions({
    session,
    fetch,
    onSessionEnded,
    openCase: cases.openCase,
    clientOf: cases.clientOf,
    schemeSet: caseSchemeSet(cases.openCase?.record.schemeId, scheme.subject, scheme.status, scheme.openedSet),
    active: loop.view.kind === "case",
  });
  // The case of the rule test belongs to the open of the scheme whose rules the view shows.
  // The test reads the open case. Its case id box opens a case through useOpenCase.
  const ruleTest = useRuleTest({
    session,
    fetch,
    onSessionEnded,
    scheme: rules.data?.scheme,
    openCase: cases.openCase,
    open: openCaseAsking,
    active: loop.view.kind === "rules",
  });
  // A request in words on the rules view. It acts only while the rules view shows.
  // A test request fills the inputs, reads the case, and asks for a run. The run starts when the case is loaded.
  const pendingRun = useRef<RequestedRun | null>(null);
  const requests = useRulesRequest({
    session,
    fetch,
    onSessionEnded,
    loop,
    data: loop.view.kind === "rules" ? rules.data : undefined,
    onTest: async (request, client) => {
      const openId = rules.data?.scheme.openId;
      if (openId === undefined) return false;
      pendingRun.current = { openId, caseId: request.caseId };
      return ruleTest.readCase(String(request.caseId), testChoices(request), client);
    },
  });
  // The status change of the open case. A pick adds a proposal to the session. Only its Confirm writes.
  const openCaseNow = cases.open;
  // The usage jobs of the requests in words on cases (slice 14 Task 13). A status proposal keeps the job of its request.
  // A case, a search, and a status that the person picks by hand have no job.
  const caseJobs = useJobs("case", session, fetch);
  const statusChange = useStatusChange({
    session,
    jobs: caseJobs,
    loop,
    openCase: cases.openCase,
    isOpen: cases.isOpen,
    isReading: cases.state.kind === "reading",
    readCaseAgain: async (caseId, client) => {
      const result = await openCaseNow(caseId, { openSchemeId: scheme.subject?.schemeId, otherScheme: "open" }, client);
      return result.kind === "open" ? result.openCase : undefined;
    },
    pickAgain: (target, again) => void pickStatus(target, undefined, again),
  });
  // The consequences block of each status proposal: the rule test of the case at the target status. Plan Task 11.
  const consequences = useConsequences({ session, fetch, onSessionEnded });
  // The case records of the open scheme in the find panel. They read only while the find panel shows.
  const caseList = useCaseList({
    session,
    fetch,
    onSessionEnded,
    schemeId: scheme.subject?.schemeId,
    active: loop.view.kind === "find",
  });
  const statusHeld = useRef<object>();
  // Opens a case that the person asked for. Only the read shows the scheme of the case, so the question comes after the read and
  // before the case replaces the open one. A failed read keeps an open case that has a status proposal. statusHeld says so during the read.
  // agreed is the scheme that the person already agreed to open.
  async function openCaseAsking(caseId: number, options: OpenOptions, client?: ApiClient, agreed?: number): Promise<OpenCaseResult> {
    const held = statusOpen() === undefined && statusHeld.current === undefined ? undefined : {};
    statusHeld.current = held;
    const agrees = (otherScheme: OtherScheme | null) =>
      new Promise<boolean>((resolve) => door.leaving.ask(otherScheme && otherScheme.schemeId !== agreed ? leaveQuestion("scheme", door.work.current()) : undefined, () => resolve(true), () => resolve(false)));
    try {
      return await cases.open(caseId, { agrees, keepOnFailure: held !== undefined, ...options }, client);
    } finally {
      if (statusHeld.current === held) statusHeld.current = undefined;
    }
  }
  // The status proposal that waits for the person, from the chat or from the status picker.
  function statusOpen(): number | undefined {
    const id = statusChange.openProposal();
    return id === undefined || confirmer.runs.has(id) ? undefined : loop.proposals.find(({ proposal }) => proposal.id === id)?.number;
  }
  // The last open of the open scheme, for its rules view. The last proposal of the scheme belongs to its last open.
  const subjectSchemeId = scheme.subject?.schemeId;
  const subjectRef =
    scheme.status === "opened" && subjectSchemeId !== undefined
      ? [...loop.proposals].reverse().find((item) => item.scheme?.schemeId === subjectSchemeId)?.scheme
      : undefined;
  const caseSchemeRef = cases.openCase?.record.schemeId === subjectSchemeId ? subjectRef : undefined;
  // A pick of a status: from the picker, or from a request in words with the case that it opened. Both build the
  // proposal through the same pick, so before comes from the record, and start the consequences block.
  function pickStatus(target: TargetStatus, via?: Parameters<typeof statusChange.pick>[1], byChat?: Parameters<typeof statusChange.pick>[2]) {
    const openCase = via?.openCase ?? byChat?.openCase ?? cases.openCase;
    const id = statusChange.pick(target, via, byChat);
    const job = via?.job ?? byChat?.job;
    if (id !== undefined && openCase) consequences.start(id, openCase, target, { rulesData: rules.data, schemeRef: caseSchemeRef }, job && caseJobs.clientOf(job));
    return id;
  }
  // A pick by the person replaces the status proposal that waits, and the conversation says so. The same status changes nothing:
  // same then gets that proposal. The result is the id of the new proposal.
  function pickByPerson(target: TargetStatus, same: (number: number, id: string) => void, via?: Parameters<typeof statusChange.pick>[1]): string | undefined {
    const number = statusOpen();
    const waits = statusChange.openProposal();
    if (number !== undefined && waits !== undefined && statusChange.targetOf(waits) === target) {
      same(number, waits);
      return waits;
    }
    const id = pickStatus(target, via);
    if (id !== undefined && number !== undefined) loop.say("assist", STATUS_CHANGE_TEXT.replaces(number), id);
    return id;
  }
  // "Test the rules on this case": the rules view of the case's scheme on its Test tab. The rule test reads the open
  // case by itself while the rules view shows (useRuleTest). The tab changes only when the rules view shows.
  const showTestTab = requests.showTest;
  async function testRulesOnCase(ref: OpenSchemeRef) {
    if (confirmer.running) return;
    if (await rules.open(ref)) showTestTab();
  }
  // Act: code runs the test in the browser. The conversation gets one line made by code, with counts only.
  // An answer to a question or Change answer gives a change of the choices, and the test runs again at once.
  function runRuleTest(data: RulesData, change?: Partial<TestChoices>) {
    const result = ruleTest.run(data, change);
    if (result) loop.say("assist", testReply(result));
  }
  return { cases, caseQuestions, ruleTest, pendingRun, requests, caseJobs, statusChange, consequences, caseList, openCaseAsking, statusOpen, subjectRef, caseSchemeRef, pickStatus, pickByPerson, testRulesOnCase, runRuleTest };
}

export type CaseWork = ReturnType<typeof useCaseWork>;
