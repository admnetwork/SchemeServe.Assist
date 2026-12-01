import { createContext, useContext, useMemo, type ReactNode } from "react";
import { createApiClient, type ApiClient } from "../../client/api";
import type { FetchLike } from "../../client/auth";
import type { Session } from "../../client/session";
import type { EnvironmentName } from "../../domain/environments";
import type { Source } from "../../domain/proposal";

// Task 9af: the reader of the source viewers. The page gives its session, so each read goes to the API base of that
// session with the token of that session. A source of another environment is not read.
export type SourceReader = {
  api: ApiClient;
  environment: EnvironmentName;
  onSessionEnded: () => void;
};

const SourceReaderContext = createContext<SourceReader | null>(null);

export function SourceReaderProvider({
  session,
  fetch,
  onSessionEnded,
  children,
}: {
  session: Session;
  fetch: FetchLike;
  onSessionEnded: () => void;
  children: ReactNode;
}) {
  const environment = session.identity.environment;
  const reader = useMemo<SourceReader>(() => ({ api: createApiClient(session, { fetch }), environment, onSessionEnded }), [session, fetch, environment, onSessionEnded]);
  return <SourceReaderContext.Provider value={reader}>{children}</SourceReaderContext.Provider>;
}

// The reader of the page, or null when the page gives none. With no reader, no source can open.
export function useSourceReader(): SourceReader | null {
  return useContext(SourceReaderContext);
}

// The viewer of a source, from its path. One lookup read by its id, or the lookup list of the account. Any other path,
// such as "/datalookups/{id}", which sums up many reads, has no viewer.
export type SourceViewerKind = { kind: "lookup"; id: number } | { kind: "lookup-list" };

export function viewerOf(source: Source): SourceViewerKind | undefined {
  const lookup = /^\/datalookups\/(\d+)$/.exec(source.path);
  if (lookup) return { kind: "lookup", id: Number(lookup[1]) };
  if (source.path === "/datalookups" || source.path === "/datalookups/") return { kind: "lookup-list" };
  return undefined;
}
