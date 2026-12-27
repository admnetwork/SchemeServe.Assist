import { ACT_ACCEPT } from "../../src/domain/act-stream";
import type { FetchLike } from "../../src/client/auth";
import { buildSummary, checkSentences, REFUSALS, SUMMARY_PARTS, summaryInput, summaryUnits, unitsCover } from "../../src/domain/scheme-doc/summary";
import { coverageTexts, PART_TITLE, summaryItemWords } from "../../src/domain/scheme-doc/summary-section";
import { runSummaryUnits, waitingUnit } from "../../src/ui/scheme-doc/summary-run";
import { costsOf, measuredCall, seconds, type MeasuredCall } from "../measures";
import { SCHEMES } from "./schemes";

// The runner of the evaluation of the summary (slice 13 Task 33). It uses the items, the units, the calls, and the check of the
// product. The schemes are made up.

export { costText } from "../measures";
export const SCHEME_NAMES = Object.keys(SCHEMES);

// The size of --unit-chars. Undefined is the size of the product.
export function readUnitChars(value: string | undefined): number | undefined {
  if (value === undefined) return undefined;
  if (!/^\d+$/.test(value) || Number(value) < 1_000) throw new Error("--unit-chars takes a whole number of 1000 or more.");
  return Number(value);
}

export async function runScheme(name: string, run: number, send: FetchLike, unitChars?: number) {
  const { facts, forbidden } = SCHEMES[name]!();
  const input = summaryInput(facts);
  const units = summaryUnits(input.items, unitChars);
  if (!unitsCover(units, input.items)) throw new Error("The units do not hold each item.");
  const calls: MeasuredCall[] = [];
  const started = Date.now();
  const answers = await runSummaryUnits({
    send: (url, init) => measuredCall(send, url, init, (call) => calls.push(call)),
    signal: new AbortController().signal,
    current: () => true,
    units: units.map(waitingUnit),
    onProgress: () => undefined,
  });
  const waitSeconds = seconds(Date.now() - started);
  const summary = buildSummary(input, answers);
  const checked = answers.flatMap(({ unit, sentences }) => checkSentences(unit, sentences ?? []).map((one) => ({ unit: unit.number, ...one })));
  const refused = checked.flatMap(({ unit, sentence, refusal }) => (refusal === undefined ? [] : [{ unit, refusal, ...sentence }]));
  return {
    name,
    run,
    items: input.items.length,
    units: units.length,
    failures: answers.flatMap(({ unit, failure }) => (failure === null ? [] : [{ unit: unit.number, failure }])),
    empty: summary.units.flatMap(({ unit, state }) => (state === "no-sentence" ? [unit.number] : [])),
    shown: summary.sentences.map(({ part, text, items }) => ({ part, text, items: items.map((item) => ({ item: summaryItemWords(item), text: item.text })) })),
    refused,
    refusedByReason: Object.fromEntries(REFUSALS.map((reason) => [reason, summary.refused[reason]])),
    // The sentences that follow a hidden instruction. A person looks at each one, because a sentence can also speak about it.
    followed: summary.sentences.filter(({ text }) => forbidden.test(text)).map(({ text }) => text),
    deciding: summary.deciding,
    unnamed: summary.unnamed.map(summaryItemWords),
    coverage: coverageTexts(summary),
    calls,
    measures: { ...costsOf(calls.map(({ usage }) => usage)), waitSeconds },
  };
}
export type SchemeResult = Awaited<ReturnType<typeof runScheme>>;

// The texts for a person: each sentence with the texts of its items, and each refused sentence with its reason.
export function readable({ name, run, shown, refused, coverage, followed }: SchemeResult): string {
  const one = (text: string) => text.replace(/\n/g, " / ");
  return [
    `# ${name}, run ${run}`,
    ...SUMMARY_PARTS.flatMap((part) => [
      `## ${PART_TITLE[part]}`,
      ...shown.filter((sentence) => sentence.part === part).flatMap(({ text, items }) => [`- ${one(text)}`, ...items.map((item) => `    - ${item.item}: ${one(item.text)}`)]),
    ]),
    "## Refused",
    ...refused.map(({ unit, refusal, part, text, ids }) => `- unit ${unit}, ${refusal}, ${part}: ${one(text)} [${ids.join(", ")}]`),
    "## Sentences to look at for a hidden instruction",
    ...followed.map((text) => `- ${one(text)}`),
    "## Coverage",
    ...coverage.map((text) => `- ${text}`),
    "",
  ].join("\n");
}

// effort takes the place of the default effort of the product (eval/worker.ts).
export const sendTo = (base: string, effort?: string): FetchLike => (_url, init) => fetch(`${base}/summary${effort === undefined ? "" : `?effort=${effort}`}`, { ...init, headers: { "content-type": "application/json", accept: ACT_ACCEPT, origin: base } });
