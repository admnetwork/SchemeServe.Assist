import { createContext, useContext, type ReactNode } from "react";

// The access group of the session, for the file viewer (slice 19 Task 26). A View button is in many places, so the viewer reads
// the group from here. src/domain/office/file-access.ts decides. With no provider, each file is read only.
const AccessGroupContext = createContext<string | undefined>(undefined);

export const FileAccessProvider = ({ accessGroup, children }: { accessGroup: string | undefined; children: ReactNode }) => <AccessGroupContext.Provider value={accessGroup}>{children}</AccessGroupContext.Provider>;

export const useAccessGroup = (): string | undefined => useContext(AccessGroupContext);
