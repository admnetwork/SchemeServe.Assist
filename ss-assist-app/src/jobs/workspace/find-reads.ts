import type { Source } from "../../domain/proposal";
import type { FindReads } from "../case/find-view";
import { caseListContext } from "../case/useCaseList";
import { clientSearchContext, type useClientSearch } from "../case/useClientSearch";
import type { SessionProposal } from "../scheme/session-proposal";
import type { OpenSchemeState } from "./page";
import type { CaseWork } from "./useCaseWork";

type Reads = { sources: Source[]; notRead: string[] };

// The reads of the find panel for Context: the case records of the scheme, then the client search.
const joinContext = (a: Reads, b: Reads): Reads => ({ sources: [...a.sources, ...b.sources], notRead: [...a.notRead, ...b.notRead] });

// What the find panel read: the scheme, and the page of case records with its counts.
export function findReads({ subject }: OpenSchemeState, proposals: readonly SessionProposal[], { cases, caseList }: CaseWork, clientSearch: ReturnType<typeof useClientSearch>, environment: Parameters<typeof caseListContext>[1]) {
  const schemeRead = [...proposals]
    .reverse()
    .find((item) => item.scheme?.schemeId === subject?.schemeId)
    ?.sources.find((source) => source.id === "scheme")?.readAt;
  return {
    scheme: subject ? { schemeId: subject.schemeId, name: subject.name, readAt: schemeRead } : undefined,
    list: joinContext(caseListContext(caseList.state, environment), clientSearchContext(clientSearch.state, environment)),
    caseOpen: cases.openCase !== undefined,
  } satisfies FindReads;
}
