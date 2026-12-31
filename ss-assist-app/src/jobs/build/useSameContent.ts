import { useMemo, useRef } from "react";

// The object of an earlier render, while the content is the same. useRulesReview.ts in src/ui/build has the same function, and takes this
// one when the review of the rules moves to the jobs.
export function useSameContent<T>(value: T): T {
  const content = useMemo(() => JSON.stringify(value), [value]);
  const held = useRef({ content, value });
  if (held.current.content !== content) held.current = { content, value };
  return held.current.value;
}
