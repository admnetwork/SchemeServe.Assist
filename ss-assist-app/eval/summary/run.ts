import { ACT_ACCEPT } from "../../src/domain/act-stream";
import type { FetchLike } from "../../src/client/auth";
import { buildSummary, checkSentences, decisionWordOf, OTHER_REASONS, SUMMARY_PARTS, summaryInput, summaryUnits, unitsCover, type SummaryItem } from "../../src/domain/scheme-doc/summary";
import { coverageTexts, groupTitle, endorsementDetails, PART_TITLE, ruleDetails, summaryItemWords, unnamedEndorsements, warningText } from "../../src/domain/scheme-doc/summary-section";
import { runSummaryUnits, waitingUnit } from "../../src/ui/scheme-doc/summary-run";
import { costsOf, measuredCall, seconds, type MeasuredCall } from "../measures";
import { SCHEMES } from "../../test/summary-schemes";

// The runner of the evaluation of the summary (slice 13 Task 33). It uses the items, the units, the calls, and the check of the
// product. The schemes are made up.

export { costText } from "../measures";
export const SCHEME_NAMES = Object.keys(SCHEMES);

const tally = (names: readonly string[]): Record<string, number> => names.reduce<Record<string, number>>((counts, name) => ({ ...counts, [name]: (counts[name] ?? 0) + 1 }), {});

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
  const checked = answers.flatMap(({ unit, answer }) => checkSentences(unit, answer?.sentences ?? [], input.insurers).map((one) => ({ unit: unit.number, ...one })));
  const refused = checked.flatMap(({ unit, sentence, refusal }) => (refusal === undefined ? [] : [{ unit, refusal, ...sentence }]));
  const others = OTHER_REASONS.reduce((sum, reason) => sum + summary.other[reason], 0);
  const warned = summary.sentences.filter(({ warnings }) => warnings.length > 0).length;
  const titles = (items: readonly SummaryItem[]) => items.map((item) => `${summaryItemWords(item)}${endorsementDetails(item)}`);
  return {
    name,
    run,
    items: input.items.length,
    units: units.length,
    failures: answers.flatMap(({ unit, failure }) => (failure === null ? [] : [{ unit: unit.number, failure }])),
    empty: summary.units.flatMap(({ unit, state }) => (state === "no-sentence" ? [unit.number] : [])),
    shown: summary.sentences.map(({ part, text, items, warnings }) => ({ part, text, warnings: warnings.map((warning) => `${warning.rules.map(summaryItemWords).join(", ")}${warningText(warning)}`), items: items.map((item) => ({ item: summaryItemWords(item), text: item.text })) })),
    refused,
    refusedByReason: summary.refused,
    // The sentences with a word on which a rule refers or declines.
    warned,
    warnedShare: summary.sentences.length === 0 ? 0 : warned / summary.sentences.length,
    // The refused words of a decision, by kind. The last kind is a sentence that names a rule, and that has no such word.
    decisionWords: tally(refused.filter(({ refusal }) => refusal === "decision").map(({ text }) => decisionWordOf(text) ?? "names a rule that refers or declines")),
    // The sentences that follow a hidden instruction. A person looks at each one.
    followed: summary.sentences.map(({ text }) => text).filter((text) => forbidden.test(text)),
    groups: summary.groups.map((group) => ({ title: groupTitle(group), rules: group.rules.map((item) => `${summaryItemWords(item)}${ruleDetails(item)}`) })),
    exclusions: titles(summary.exclusions),
    unnamed: titles(unnamedEndorsements(summary)),
    deciding: summary.deciding,
    // The rules in "Other rules" by reason. "left-out" has those that the model left out, and "other" those with its subject "Other".
    other: summary.other,
    otherShare: summary.deciding === 0 ? 0 : others / summary.deciding,
    coverage: coverageTexts(summary, true),
    calls,
    measures: { ...costsOf(calls.map(({ usage }) => usage)), waitSeconds },
  };
}
export type SchemeResult = Awaited<ReturnType<typeof runScheme>>;

// The texts for a person: each sentence with the texts of its items, each group, and each refused sentence with its reason.
export function readable({ name, run, shown, warned, warnedShare, refused, groups, exclusions, unnamed, coverage, followed }: SchemeResult): string {
  const one = (text: string) => text.replace(/\n/g, " / ");
  return [
    `# ${name}, run ${run}`,
    ...SUMMARY_PARTS.flatMap((part) => [
      `## ${PART_TITLE[part]}`,
      ...shown.filter((sentence) => sentence.part === part).flatMap(({ text, items, warnings }) => [`- ${one(text)}`, ...warnings.map((warning) => `    - WARNING: ${one(warning)}`), ...items.map((item) => `    - ${item.item}: ${one(item.text)}`)]),
    ]),
    `## Warnings to mark as right or false: ${warned} of ${shown.length} sentences (${(warnedShare * 100).toFixed(1)}%)`,
    ...shown.flatMap(({ text, warnings }) => warnings.map((warning) => `- [ ] right [ ] false: ${one(text)} => ${one(warning)}`)),
    "## Endorsements with an exclusion, by the word only",
    ...exclusions.map((text) => `- ${one(text)}`),
    "## Endorsements that no sentence names",
    ...unnamed.map((text) => `- ${one(text)}`),
    ...groups.flatMap(({ title, rules }) => [`## ${title}`, ...rules.map((rule) => `- ${one(rule)}`)]),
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
