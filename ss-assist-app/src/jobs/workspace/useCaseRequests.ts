import type { Session } from "../../client/session";
import type { JobOutcome } from "../../domain/usage/event";
import { CASE_REQUEST_TEXT, proposeReply } from "../case/case-request-text";
import type { FindTab } from "../case/find-view";
import { listFilters } from "../case/useCaseList";
import { useCaseRequest } from "../case/useCaseRequest";
import type { useClientSearch } from "../case/useClientSearch";
import { statusRefusal } from "../case/useStatusChange";
import type { Loop } from "../useLoop";
import type { CaseOpener } from "./open-case-by-id";
import type { CaseWork } from "./useCaseWork";

type Options = {
  session: Session;
  loop: Loop;
  openSchemeId: number | undefined;
  caseWork: CaseWork;
  openCaseById: CaseOpener["openCaseById"];
  clientSearch: ReturnType<typeof useClientSearch>;
  setFindTab: (tab: FindTab) => void;
  closeFind: () => void;
};

// A request in words on cases, while the find panel, the case view, or a status proposal shows (Task 16).
// Each kind sets the same controls as the person would, so each control stays editable after it.
export function useCaseRequests({ session, loop, openSchemeId, caseWork, openCaseById, clientSearch, setFindTab, closeFind }: Options) {
  const { environment, readOnly } = session.identity;
  const { cases, caseJobs, caseList, statusChange, pickByPerson } = caseWork;
  return useCaseRequest({
    session,
    jobs: caseJobs,
    loop,
    context: () => ({
      environment,
      canWrite: !readOnly,
      accessGroup: session.identity.accessGroup,
      schemeId: openSchemeId ?? null,
      caseId: cases.openCase?.caseId ?? null,
    }),
    openProposal: statusChange.openProposal,
    viewKey: () => `${loop.view.kind}|${openSchemeId ?? ""}|${cases.openCase?.caseId ?? ""}`,
    handlers: {
      list: (request, reply, method, job) => {
        const filters = listFilters(request);
        setFindTab("scheme");
        // The list reads only while the find panel shows. A run that keeps the panel leaves the read to the next show.
        if (loop.showFind()) void caseList.show(filters, caseJobs.clientOf(job)).then((failed) => caseJobs.end(job, failed ? "failed" : "not-confirmed"));
        else {
          caseList.setFilter(filters);
          caseJobs.end(job, "not-confirmed");
        }
        loop.say("assist", reply, undefined, method);
      },
      search: (text, reply, method, job) => {
        setFindTab("client");
        loop.showFind();
        void clientSearch.searchFor(text, caseJobs.clientOf(job)).then((failed) => caseJobs.end(job, failed ? "failed" : "not-confirmed"));
        loop.say("assist", reply, undefined, method);
      },
      open: async (caseId, method, job) => {
        closeFind();
        const result = await openCaseById(caseId, { method, client: caseJobs.clientOf(job) });
        caseJobs.end(job, result && "failed" in result ? "failed" : "not-confirmed");
      },
      propose: async (request, method, job) => {
        const caseId = request.caseId;
        const stop = (text: string, outcome: JobOutcome = "not-confirmed") => {
          caseJobs.end(job, outcome);
          loop.say("assist", text, undefined, method);
        };
        // useCaseRequest gives the open case id to a request with none. The check refused a request with no case.
        if (caseId === undefined) return stop(CASE_REQUEST_TEXT.noProposal);
        const open = cases.openCase;
        const opened = open?.caseId === caseId ? undefined : await openCaseById(caseId, { method, quiet: true, client: caseJobs.clientOf(job) });
        if (opened && "failed" in opened) return stop(`${opened.failed} ${CASE_REQUEST_TEXT.noProposal}`, "failed");
        if (opened && "stayed" in opened) return stop(CASE_REQUEST_TEXT.stayed(caseId));
        const openCase = opened ?? open;
        // Another open replaced this one, or the open stopped.
        if (!openCase || openCase.caseId !== caseId) {
          return stop(`Case ${caseId} did not open. ${CASE_REQUEST_TEXT.noProposal} Send the request again.`);
        }
        const refusal = statusRefusal(session, request.status, openCase);
        if (refusal !== undefined) return stop(`${CASE_REQUEST_TEXT.noProposal} ${refusal}`);
        const same = (number: number) => stop(CASE_REQUEST_TEXT.sameStatus(number, caseId, request.status));
        const id = pickByPerson(request.status, same, {
          openCase,
          method,
          job,
          reply: ({ referred, ready }) => proposeReply({ caseId, status: request.status, opened: opened !== undefined, referred, ready }),
        });
        if (id === undefined) stop(`${CASE_REQUEST_TEXT.noProposal} Nothing changed.`);
      },
    },
  });
}
