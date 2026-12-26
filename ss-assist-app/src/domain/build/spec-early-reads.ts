import type { Checklist } from "./spec-checklist";
import { needsRead, withTextReads, type TextReads } from "./spec-checklist-text";
import { runPool, type CallEnd } from "./spec-schedule";
import type { SpecSection } from "./spec-sections";

// The calls that list the questions in a text, before the plan is known (slice 11 Task 35). They need the sections only, so they start beside
// the plan call. After the plan, the build makes the calls that are left. The browser and E4 use the same functions.

// The sections that get a call before the plan. A specification with headings has none, because nothing says there which section asks.
export function earlySections(checklist: Checklist, sections: readonly SpecSection[]): string[] {
  const asked = new Set(sections.filter(({ isMadeTitle, asks }) => isMadeTitle === true && asks !== false).map(({ id }) => id));
  return checklist.sections.filter((one) => asked.has(one.sectionId) && needsRead(one)).map(({ sectionId }) => sectionId);
}

export type EarlyCalls<R> = {
  // Starts no other call, and gives the calls in progress to the build, by the id of the section. onEnd does not hear of their end.
  close: () => ReadonlyMap<string, Promise<R>>;
  // Ends when no call is in progress. It has the fault of a call.
  ended: Promise<void>;
};

// Makes the calls in order. onEnd gets each result, and says if the next one can start.
export function startEarly<R>(sectionIds: readonly string[], call: (sectionId: string) => Promise<R>, { limit, maxFailed, onEnd }: { limit: number; maxFailed?: number; onEnd: (sectionId: string, result: R) => CallEnd }): EarlyCalls<R> {
  const inFlight = new Map<string, Promise<R>>();
  let isClosed = false;
  const pool = runPool(
    sectionIds,
    async (sectionId) => {
      const own = call(sectionId);
      inFlight.set(sectionId, own);
      try {
        const result = await own;
        // onEnd gets the result in the same step as the end of the call, so close never misses it.
        return isClosed ? "stop" : onEnd(sectionId, result);
      } finally {
        inFlight.delete(sectionId);
      }
    },
    { limit, isReady: () => !isClosed, ...(maxFailed === undefined ? {} : { maxFailed }) },
  );
  const ended = pool.then(() => undefined);
  // The one who waits for a call gets its fault. No fault is without a reader.
  ended.catch(() => undefined);
  return { close: () => ((isClosed = true), new Map(inFlight)), ended };
}

// A section on no page that asks the client for something. questions is null when no call gave its questions, or when code refused them.
export type LeftOutAsks = { sectionId: string; questions: string[] | null };

// The sections that the plan leaves out, but that ask for something. Without them, a wrong plan would lose questions with no word.
export function leftOutAsks(checklist: Checklist, sections: readonly SpecSection[], { notUsed }: { notUsed: readonly { sectionId: string }[] }, reads: TextReads): LeftOutAsks[] {
  const ids = new Set(notUsed.map(({ sectionId }) => sectionId));
  const read = withTextReads(checklist, sections, [...ids], reads);
  return sections.flatMap(({ id, asks }): LeftOutAsks[] => {
    const own = read.sections.find(({ sectionId }) => sectionId === id);
    if (!ids.has(id) || own === undefined) return [];
    if (own.model?.state !== "read") return asks === true ? [{ sectionId: id, questions: null }] : [];
    const questions = own.items.flatMap(({ from, text }) => (from === undefined ? [] : [text]));
    if (questions.length > 0) return [{ sectionId: id, questions }];
    return own.model.refused.some(({ why }) => why !== "not-asked") ? [{ sectionId: id, questions: null }] : [];
  });
}
