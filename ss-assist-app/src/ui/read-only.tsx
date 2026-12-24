import { createContext, useContext, type ReactNode } from "react";

// Slice 13 Task 2: readOnly of the session, for the labels "Read only". openSession in client/session.ts sets it. The
// labels are in many places, so they read it from here. It controls labels only. Each write reads the session itself.
const ReadOnlyContext = createContext(false);

export function ReadOnlyProvider({ readOnly, children }: { readOnly: boolean; children: ReactNode }) {
  return <ReadOnlyContext.Provider value={readOnly}>{children}</ReadOnlyContext.Provider>;
}

export function useReadOnly(): boolean {
  return useContext(ReadOnlyContext);
}
