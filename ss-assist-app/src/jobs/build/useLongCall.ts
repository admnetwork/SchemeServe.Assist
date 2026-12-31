import { useEffect, useState, useSyncExternalStore } from "react";
import { LONG_CALL_MS, type OpenCalls } from "./open-calls";

// The longest call in progress, when it runs for more than LONG_CALL_MS. again stops only this call and makes it again.
export function useLongCall(calls: OpenCalls): { title?: string; minutes: number; again: () => void } | undefined {
  const open = useSyncExternalStore(calls.subscribe, calls.get);
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, []);
  const longest = open.reduce<(typeof open)[number] | undefined>((first, call) => (first === undefined || call.startedAt < first.startedAt ? call : first), undefined);
  if (longest === undefined || now - longest.startedAt <= LONG_CALL_MS) return undefined;
  return { title: longest.title, minutes: Math.floor((now - longest.startedAt) / 60_000), again: longest.again };
}
