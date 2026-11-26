import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from "react";

// The key holds "true" or "false" only. It is a per-browser preference, not case or client data.
export const DEBUG_KEY = "ss-assist.debug";

// The groups that may open Assist. Each of them may also use Debug (Nic, 2026-11-26).
// The same list as ALLOWED_GROUPS in src/worker/access.ts, which decides on the server.
const ASSIST_GROUPS: readonly string[] = ["Administrators", "AdmSuperUsers"];

export type DebugStorage = {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
};

export type DebugState = {
  // Always false when the switch is not available.
  debug: boolean;
  available: boolean;
  setDebug(value: boolean): void;
};

// Outside the provider, Debug is off and cannot change.
const OFF: DebugState = { debug: false, available: false, setDebug: () => {} };

const DebugContext = createContext<DebugState>(OFF);

// True when the access group names a group that may open Assist. The same split as the Worker's access check in
// src/worker/access.ts.
export function hasAssistGroup(accessGroup: unknown): boolean {
  if (typeof accessGroup !== "string") return false;
  return accessGroup.split(/[,\s|]+/).some((group) => ASSIST_GROUPS.includes(group));
}

function browserStorage(): DebugStorage | null {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

function readDebug(storage: DebugStorage | null): boolean {
  try {
    return storage?.getItem(DEBUG_KEY) === "true";
  } catch {
    return false;
  }
}

function writeDebug(storage: DebugStorage | null, value: boolean) {
  try {
    storage?.setItem(DEBUG_KEY, String(value));
  } catch {
    // The switch still works for this page. The state does not survive a reload.
  }
}

type DebugProviderProps = {
  // True in local dev mode and for a session of a group that may open Assist.
  available: boolean;
  // Tests give a double. The page uses localStorage.
  storage?: DebugStorage | null;
  children: ReactNode;
};

export function DebugProvider({ available, storage: given, children }: DebugProviderProps) {
  const [storage] = useState(() => (given === undefined ? browserStorage() : given));
  const [stored, setStored] = useState(() => readDebug(storage));

  const setDebug = useCallback(
    (value: boolean) => {
      if (!available) return;
      setStored(value);
      writeDebug(storage, value);
    },
    [available, storage],
  );

  const state = useMemo<DebugState>(
    () => ({ debug: available && stored, available, setDebug }),
    [available, stored, setDebug],
  );

  return <DebugContext.Provider value={state}>{children}</DebugContext.Provider>;
}

export function useDebug(): DebugState {
  return useContext(DebugContext);
}
