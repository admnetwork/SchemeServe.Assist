import type { SpecPlan } from "./spec-plan";

// The order of the section calls of a specification build (slice 11 Task 39). The plan says which sections each section
// needs. A section starts when all of them ended well, so the sections that need nothing run at the same time. The browser
// and E4 use the same functions.
//
// Code never trusts the needs of the model. When they are not usable, the sections run one after the other, in the order of the plan.

// The calls in flight at one time, for each step of a build. The account has about 20 calls of the model in a minute, and other work uses
// them too. A call takes 20 seconds to 5 minutes, so 5 at one time start about 4 to 8 in a minute. A browser on HTTP/1.1 has 6
// connections to one host, so one stays free for the rest of the page. The result of a build does not depend on this number.
export const CALLS_IN_FLIGHT = 5;

// The build stops after this count of calls in a row that failed, in the browser and in E4. The cause is then probably not
// the section, and one call can take more than 5 minutes.
export const MAX_FAILED_CALLS = 3;

// The sections that each section of a page needs. null means that the sections run one after the other.
export type SectionNeeds = ReadonlyMap<string, readonly string[]> | null;

// The usable needs of a plan, or null. They are not usable when a section has no list, when an id is not a section of the
// plan, or when sections need each other in a circle. A need of a section that no page reads has no effect, because
// that section has no call. checkPlanCoverage accepted the plan before, so the plan names each section of the specification.
export function planNeeds({ pages, notUsed, needs }: SpecPlan): SectionNeeds {
  if (needs === undefined) return null;
  const ids = pages.flatMap(({ sectionIds }) => sectionIds);
  const placed = new Set(ids);
  const known = new Set([...ids, ...notUsed.map(({ sectionId }) => sectionId)]);
  const usable = new Map<string, string[]>();
  for (const id of ids) {
    const own = Object.hasOwn(needs, id) ? needs[id] : undefined;
    if (own === undefined || own.some((need) => !known.has(need))) return null;
    usable.set(id, [...new Set(own)].filter((need) => placed.has(need)));
  }
  // Take away the sections whose needs are all away. With a circle, some stay.
  const left = new Set(ids);
  for (let next = [...left]; next.length > 0; ) {
    next = [...left].filter((id) => usable.get(id)!.every((need) => !left.has(need)));
    for (const id of next) left.delete(id);
  }
  return left.size === 0 ? usable : null;
}

// The sections that a section needs, directly or through another one.
export function allNeeds(needs: NonNullable<SectionNeeds>, sectionId: string): Set<string> {
  const found = new Set<string>();
  const queue = [...(needs.get(sectionId) ?? [])];
  for (let id = queue.pop(); id !== undefined; id = queue.pop()) {
    if (found.has(id)) continue;
    found.add(id);
    queue.push(...(needs.get(id) ?? []));
  }
  return found;
}

// The order in which code puts the replies together: the order of the plan, but each section after the ones that it needs.
// The place of a question on its page does not depend on it (nameBefore in spec-build.ts).
export function buildOrder(sectionIds: readonly string[], needs: NonNullable<SectionNeeds>): string[] {
  const order = new Set<string>();
  const add = (id: string): void => {
    if (order.has(id)) return;
    // planNeeds refused each circle, so this ends.
    const own = needs.get(id) ?? [];
    for (const need of sectionIds.filter((one) => own.includes(one))) add(need);
    order.add(id);
  };
  sectionIds.forEach(add);
  return [...order];
}

// - failed: the call failed. After MAX_FAILED_CALLS of them in a row, no other call starts.
// - stop: no other call starts, for example after a stop of the person or at the end of the session.
// - apart: the call changes no build, so its end has no effect on the count of the failed calls.
export type CallEnd = "next" | "failed" | "stop" | "apart";
// left holds the items with no call. stopped is null when no other item could start.
export type PoolEnd<T> = { left: T[]; stopped: "failures" | "stop" | null };
// isAside is true for a call that no other call needs, such as the ones that read the questions in a text. While another item still has to
// run, all these calls together get at most one place. waits is false for an item that probably never runs, so that it holds no place.
export type PoolOptions<T> = { limit?: number; maxFailed?: number; isReady?: (item: T) => boolean; isAside?: (item: T) => boolean; waits?: (item: T) => boolean };

// Makes the call of each item, in order, at most limit at one time. An item that is not ready waits, and the ones after it can
// start before it. There is no automatic new try. The function ends when no call is in flight. A fault of a call
// stops the pool, and the function throws it at its end.
export async function runPool<T>(items: readonly T[], call: (item: T) => Promise<CallEnd>, { limit = CALLS_IN_FLIGHT, maxFailed = MAX_FAILED_CALLS, isReady = () => true, isAside = () => false, waits = () => true }: PoolOptions<T> = {}): Promise<PoolEnd<T>> {
  const left = [...items];
  const inFlight = new Map<Promise<void>, T>();
  let failed = 0;
  let stopped: PoolEnd<T>["stopped"] = null;
  let fault: { error: unknown } | undefined;
  const make = async (item: T) => {
    try {
      const end = await call(item);
      if (end !== "apart") failed = end === "failed" ? failed + 1 : 0;
      if (end === "stop") stopped = "stop";
      else if (failed >= maxFailed) stopped ??= "failures";
    } catch (error) {
      fault ??= { error };
      stopped = "stop";
    }
  };
  for (;;) {
    while (stopped === null && inFlight.size < limit) {
      const running = [...inFlight.values()];
      const others = left.filter((item) => !isAside(item) && waits(item));
      // Items that wait for a call that failed never start. They hold no place when nothing else can help them.
      const isHeld = running.some(isAside) && others.length > 0 && (running.some((item) => !isAside(item)) || others.some(isReady));
      const at = left.findIndex((item) => isReady(item) && !(isHeld && isAside(item)));
      if (at === -1) break;
      const item = left.splice(at, 1)[0]!;
      const one: Promise<void> = make(item).finally(() => inFlight.delete(one));
      inFlight.set(one, item);
    }
    if (inFlight.size === 0) break;
    await Promise.race(inFlight.keys());
  }
  if (fault !== undefined) throw fault.error;
  return { left, stopped };
}
