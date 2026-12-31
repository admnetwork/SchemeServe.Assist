import type { FetchLike } from "../../client/auth";
import { listParts, optionOfReply, optionsToAsk, parseMatches, valueOf, type AskedOption, type MatchAsk, type OptionMatch } from "../../domain/ingest/match-options";
import { callUnits, failureOf, MODEL_WINDOW_TOKENS, sendAct, UNIT_RETRY_KINDS, type MappingCall, type RetryWaits, type UnitFailureKind } from "./mapping-run";

// The calls that match values with the full list of their question (slice 13 Task 49). The caller makes them only with "Use real
// data". One call has one list and each value with no match in it. A list that does not fit in one call goes in parts, and the
// answer says so. A call that failed gets one more call, as for a unit. Nothing here logs or stores a value or a row.

// question is the text of the question, or null. options is the full list of the control. labels has the label of a value, when the
// two differ.
export type ListAsk = { key: string; question: string | null; value: string; options: readonly string[]; labels?: ReadonlyMap<string, string> };

// The answer for one value. parts is the count of parts that the list went in, and missed is the count of parts with no answer.
// refused: the model gave a text that is not an option of the list. failed: no part has an answer.
export type ListAnswer = { parts: number; missed: number } & (
  | { kind: "suggested"; option: string; reason: string }
  | { kind: "none"; reason: string }
  | { kind: "refused" }
  | { kind: "failed"; failure: UnitFailureKind }
);

type Unit = { options: readonly AskedOption[]; asks: MatchAsk[] };
type Result = { matches: OptionMatch[] | null; failure: UnitFailureKind | null; call: MappingCall | null };
type Group = { options: AskedOption[]; asks: MatchAsk[]; keysOf: Map<string, string[]>; parts: AskedOption[][] | null };

export type ListInput = {
  send: FetchLike;
  signal: AbortSignal;
  current: () => boolean;
  asks: readonly ListAsk[];
  onSessionEnded?: () => void;
  // UNIT_RETRY when absent.
  retryWaits?: RetryWaits;
  // MODEL_WINDOW_TOKENS when absent. A test can give a small window.
  windowTokens?: number;
};

// The group with its parts. When the values leave no room for the list, each half of the values gets the full list.
function fitted(group: Group, windowTokens: number): Group[] {
  const parts = listParts(group.options, group.asks, windowTokens);
  if (parts !== null || group.asks.length === 1) return [{ ...group, parts }];
  const half = Math.ceil(group.asks.length / 2);
  return [group.asks.slice(0, half), group.asks.slice(half)].flatMap((asks) => fitted({ ...group, asks }, windowTokens));
}

// One group for each different list. The same value of the same question goes one time, for each row that has it.
function groupsOf(asks: readonly ListAsk[], windowTokens: number): Group[] {
  const groups = new Map<string, Group>();
  for (const { key, question, value, options, labels } of asks) {
    const sent = optionsToAsk(options, labels);
    if (sent.length === 0) continue;
    const id = JSON.stringify(sent);
    const group = groups.get(id) ?? { options: sent, asks: [], keysOf: new Map<string, string[]>(), parts: null };
    groups.set(id, group);
    const same = group.asks.find((item) => item.question === question && item.value === value);
    if (same !== undefined) {
      group.keysOf.get(same.id)!.push(key);
      continue;
    }
    const ask = { id: `value-${group.asks.length + 1}`, question, value };
    group.asks.push(ask);
    group.keysOf.set(ask.id, [key]);
  }
  return [...groups.values()].flatMap((group) => fitted(group, windowTokens));
}

export async function runLists(input: ListInput): Promise<{ answers: Map<string, ListAnswer>; calls: MappingCall[] }> {
  const { send, signal, current } = input;
  const calls: MappingCall[] = [];
  const answers = new Map<string, ListAnswer>();

  const ask = async (units: readonly Unit[]): Promise<(Result | undefined)[]> => {
    const results = await callUnits<Unit, Result>({
      units,
      signal,
      current,
      retryWaits: input.retryWaits,
      call: async ({ options, asks }) => {
        const reply = await sendAct(send, { task: "match-options", values: asks, options }, signal);
        const body = (reply?.status === 200 ? reply.body : null) as { matches?: unknown; model?: unknown; durationMs?: unknown } | null | undefined;
        const matches = parseMatches({ matches: body?.matches }, asks.map(({ id }) => id));
        if (matches === null || typeof body?.model !== "string" || typeof body.durationMs !== "number") return { matches: null, failure: failureOf(reply, 0).kind, call: null };
        return { matches, failure: null, call: { kind: "list", number: 0, model: body.model, task: "match-options", durationMs: body.durationMs, values: asks.length, options: options.length } };
      },
      again: ({ failure }) => (failure !== null && UNIT_RETRY_KINDS.has(failure) ? "wait" : null),
      onDone: (_index, { failure }) => {
        if (failure === "session-ended" && current()) input.onSessionEnded?.();
      },
    });
    for (const result of results) if (result?.call?.kind === "list") calls.push({ ...result.call, number: calls.length + 1 });
    return results;
  };

  const groups = groupsOf(input.asks, input.windowTokens ?? MODEL_WINDOW_TOKENS);
  const give = (group: Group, id: string, answer: ListAnswer) => {
    for (const key of group.keysOf.get(id)!) answers.set(key, answer);
  };
  const units = groups.flatMap((group) => (group.parts ?? []).map((options) => ({ options, asks: group.asks })));
  const results = await ask(units);

  // The values with a different option from more than one part. One last call has only those options.
  const last: { group: Group; unit: Unit; parts: number; missed: number }[] = [];
  let at = 0;
  for (const group of groups) {
    const parts = (group.parts ?? []).map((options) => ({ options, result: results[at++] }));
    if (parts.length === 0) {
      for (const { id } of group.asks) give(group, id, { kind: "failed", failure: "too-large", parts: 0, missed: 0 });
      continue;
    }
    const read = parts.flatMap(({ options, result }) => (result?.matches ? [{ options, matches: result.matches }] : []));
    const counts = { parts: parts.length, missed: parts.length - read.length };
    const open: MatchAsk[] = [];
    const found = new Set<string>();
    for (const [index, item] of group.asks.entries()) {
      if (read.length === 0) {
        give(group, item.id, { kind: "failed", failure: parts.find(({ result }) => result?.failure)?.result?.failure ?? "failed", ...counts });
        continue;
      }
      const given = read.map(({ options, matches }) => ({ ...matches[index]!, listed: matches[index]!.option === null ? undefined : optionOfReply(matches[index]!.option!, options, group.options) }));
      const listed = given.filter((match) => match.listed !== undefined);
      const names = new Set(listed.map((match) => match.listed!));
      if (names.size > 1) {
        open.push(item);
        for (const name of names) found.add(name);
      } else if (names.size === 1) give(group, item.id, { kind: "suggested", option: listed[0]!.listed!, reason: listed[0]!.reason, ...counts });
      else if (given.some(({ option }) => option !== null)) give(group, item.id, { kind: "refused", ...counts });
      else give(group, item.id, { kind: "none", reason: counts.parts === 1 ? given[0]!.reason : "", ...counts });
    }
    if (open.length > 0) last.push({ group, unit: { options: group.options.filter((option) => found.has(valueOf(option))), asks: open }, ...counts });
  }

  const chosen = last.length === 0 ? [] : await ask(last.map(({ unit }) => unit));
  for (const [index, { group, unit, parts, missed }] of last.entries()) {
    const result = chosen[index];
    for (const [place, { id }] of unit.asks.entries()) {
      const match = result?.matches?.[place];
      const option = match?.option ? optionOfReply(match.option, unit.options, group.options) : undefined;
      if (match === undefined) give(group, id, { kind: "failed", failure: result?.failure ?? "failed", parts, missed });
      else if (option !== undefined) give(group, id, { kind: "suggested", option, reason: match.reason, parts, missed });
      else if (match.option !== null) give(group, id, { kind: "refused", parts, missed });
      else give(group, id, { kind: "none", reason: match.reason, parts, missed });
    }
  }
  return { answers, calls };
}
