import { describe, expect, it } from "vitest";
import { ratingSpecOf, startRead, recordRead, type RatingRead } from "../../src/domain/build/ratings/read";
import { buildRating } from "../../src/domain/build/ratings/build-rating";
import type { Match, RatingItem } from "../../src/domain/build/ratings/items";
import { prepareSet } from "../../src/domain/build/ratings/prepare-set";
import { priceRating } from "../../src/domain/build/ratings/price";
import type { GivenCover, GivenItem, GivenMatch, RatingsInput, RatingsReply } from "../../src/domain/build/ratings/reply";
import { BUILD_RATINGS_OUTPUT_NAME } from "../../src/worker/prompts/build-ratings";
import { choicesReply, platformError, withUsage } from "../../test/fake-ai";
import { specItems, specSet } from "../../test/rating-items";
import { DRAFT_KEY, DRAFT_KEY_IPT } from "../../test/rating-key";
import { givenCell, givenItem } from "../../test/rating-read";
import { e4RatingsPromptHash } from "../prompt";
import worker from "../worker";
import { loadE4 } from "./build";
import { RATINGS_FILE, RATINGS_SET_FILE, RATINGS_SUMMARY_FILE, ratingsText, readRatingsArgs, replayedRatings, runRatings, type RatingsIo, type RatingsLine, type RatingsReport } from "./ratings-run";

// The ratings run of E4 (slice 12 Task 19), with the eval Worker and a fake model. No test calls a real model. The fake model gives the
// items that an agent wrote by hand (test/rating-items.ts), so the test also shows that a good reply gives the hand prices.

const BASE = "http://localhost:8790";
const OUT = "/runs/e4-ratings";
const { sections } = loadE4();
const start = startRead(sections);
const units = [...start.units.values()].map(({ unit }) => unit);
const SET_TEXT = JSON.stringify({ folder: "e4-build", questions: { of: 10, passed: 9 }, set: specSet() });

// The unit of each cell of the hand-written items, by its section and the start of its text.
const unitId = (section: string, startOfText: string): string => {
  const found = units.find(({ sectionTitle, text }) => sectionTitle.startsWith(`${section} `) && text.startsWith(startOfText));
  if (found === undefined) throw new Error(`no unit ${section} ${startOfText}`);
  return found.id;
};
const ROWS: Record<string, string> = {
  "Other property type": "| Other |", "Non-standard construction": "| House |", "Owner occupied": "| Other |", "Other alarm": "| Monitored alarm", "Security in place": "| No minimum security", Occupied: "| Property unoccupied 31",
  "Not listed": "| Listed Grade II |", "Grade II": "| Listed Grade II |", "Grade II* or Grade I": "| Listed Grade II* or", "Unoccupied 31 to 90 days": "| Property unoccupied 31", "Unoccupied 91 to 180 days": "| Property unoccupied 91",
  "Total claims GBP 10,000 to GBP 25,000": "| Two claims", "Two claims": "| Two claims", "Three or more claims": "| Three or more", "Total claims over GBP 25,000": "| Three or more", "Unoccupied": "| Unoccupied |",
};
const matchOf = (match: Match): GivenMatch => (match.kind === "answers" ? { answers: match.answers, from: null, to: null } : { answers: null, from: match.kind === "any" ? null : (match.from ?? null), to: match.kind === "any" ? null : (match.to ?? null) });
const BASES = { "per-1000": "rate-per-1000", percent: "percent-of-sum-insured", fixed: "flat-premium", loading: "loading", minimum: "minimum", fee: "fee", commission: "commission", tax: "tax" } as const;
const RESULTS = { built: "number", refer: "refer", decision: "not-decided", "not-built": "no-change" } as const;

function givenOf(item: RatingItem): GivenItem {
  const perProperty = item.id === "property-minimum";
  return givenItem(item.label, BASES[item.basis], item.cells.map((cell) =>
    givenCell(unitId(item.source.section, ROWS[cell.label] ?? `| ${cell.label}`), cell.label, null, cell.when.map(matchOf), {
      result: perProperty ? "number" : RESULTS[cell.state],
      value: perProperty ? "75" : cell.state === "built" ? cell.value : null,
      isDiscount: cell.state === "built" && cell.discount === true,
      alsoRefers: cell.state === "built" && cell.alsoRefers === true,
      reason: "reason" in cell && !perProperty ? cell.reason : null,
    })), {
    target: perProperty ? "property" : item.target.kind,
    cover: item.target.kind === "cover" ? item.target.cover : null,
    coverWords: item.theftExposedOnly ? "theft-exposed covers" : null,
    factors: item.factors.map(({ question }) => ({ question, fact: item.label })),
  });
}
const COVERS: GivenCover[] = specItems().covers.map(({ name, sumInsured = null, selectedBy }) => ({ name, sumInsured, chosenBy: selectedBy ?? null }));
const HAND = specItems().items.map(givenOf);
const idsOf = ({ cells, alsoFrom }: GivenItem) => [...cells.map((cell) => cell.unitId), ...alsoFrom];

// The hand-written items of the units of a call, and "summary" for each other unit.
function goodReply(own: readonly { id: string }[]): RatingsReply {
  const ids = new Set(own.map(({ id }) => id));
  const items = HAND.filter((item) => idsOf(item).some((id) => ids.has(id)));
  const used = new Set(items.flatMap(idsOf));
  return { covers: COVERS, items, noRate: own.filter(({ id }) => !used.has(id)).map(({ id }) => ({ unitId: id, reason: "summary" })) };
}

function harness({ files = new Map([[`${OUT}/${RATINGS_SET_FILE}`, SET_TEXT]]), processes = "", replyOf = goodReply as (own: RatingsInput["units"], isAgain: boolean) => RatingsReply } = {}) {
  const calls: { units: RatingsInput["units"]; effort: unknown }[] = [];
  const printed: string[] = [];
  // A call fails when a unit has one of these starts.
  const down = new Set<string>();
  const run = async (_model: string, inputs: Record<string, unknown>) => {
    expect((inputs.response_format as { json_schema: { name: string } }).json_schema.name).toBe(BUILD_RATINGS_OUTPUT_NAME);
    expect(inputs.stream).toBe(true);
    const user = (inputs.messages as { content: string }[])[1]!.content;
    const own = JSON.parse(user.split("\nThe units, in order:\n").at(-1)!) as RatingsInput["units"];
    calls.push({ units: own, effort: inputs.reasoning_effort });
    if (own.some(({ text }) => [...down].some((begin) => text.startsWith(begin)))) throw platformError(500);
    return withUsage(choicesReply(JSON.stringify(replyOf(own, user.includes("The earlier results:")))), 1000, 50);
  };
  let clock = 0;
  const io: RatingsIo = {
    fetch: (url, init) => worker.fetch(new Request(url, init), { AI: { run }, AI_MODEL: "@cf/zai-org/glm-5.3" }),
    now: () => (clock += 10),
    progress: (text) => void printed.push(text),
    read: (path) => files.get(path),
    append: (path, text) => void files.set(path, (files.get(path) ?? "") + text),
    write: (path, text) => void files.set(path, text),
    processes: () => processes,
    ownPid: 1,
  };
  const lines = () => (files.get(`${OUT}/${RATINGS_FILE}`) ?? "").split("\n").filter(Boolean).map((line) => JSON.parse(line) as RatingsLine);
  const report = () => JSON.parse(files.get(`${OUT}/${RATINGS_SUMMARY_FILE}`)!) as RatingsReport;
  return { files, calls, printed, down, io, lines, report, start: (...argv: string[]) => runRatings(readRatingsArgs(["--out", OUT, "--effort", "high", ...argv]), OUT, io) };
}

describe("a good reply for the test specification", () => {
  const read = start.groups.reduce<RatingRead>((state, { id, unitIds }) => recordRead(state, id, { reply: goodReply(unitIds.map((one) => ({ id: one }))) }, specSet()), start);
  const { spec, aside, wrong } = ratingSpecOf(read, specSet());

  it("gives a rating item for each hand-written item, and puts the property minimum aside", () => {
    expect(wrong).toEqual([]);
    expect(aside.map(({ given, reasons }) => [given.label, ...reasons])).toEqual([["Minimum property premium", "SchemeServe has no action for a minimum for each property."]]);
    expect(spec.items).toHaveLength(specItems().items.length - 1);
  });

  it.each(DRAFT_KEY.map(({ ref, priced, price }) => [ref, priced, price] as const))("gives the hand price of %s", (_, priced, price) => {
    const prepared = prepareSet(specSet(), spec);
    if (!prepared.ok) throw new Error(prepared.reason);
    const built = buildRating(spec, prepared.prepared, { iptRate: DRAFT_KEY_IPT });
    if (!built.ok) throw new Error(built.reasons.join(" "));
    expect(priceRating(built.built.body, prepared.prepared.set, priced)).toMatchObject({ ok: true, price });
  });
});

describe("a run", () => {
  it("calls each group one time with the effort of the option, and reports each unit of the guide", async () => {
    const { calls, lines, report, printed, start: run } = harness();
    await run();
    expect(calls).toHaveLength(start.groups.length);
    expect(new Set(calls.map(({ effort }) => effort))).toEqual(new Set(["high"]));
    expect(lines()[0]).toMatchObject({ status: 200, effort: "high", promptTokens: 1000, completionTokens: 50, promptHash: await e4RatingsPromptHash() });
    const { counts, guide, items, rating, isComplete } = report();
    expect(isComplete).toBe(true);
    expect(counts).toMatchObject({ "not-built": 0, failed: 0, waiting: 0 });
    expect(guide.every(({ state, why }) => (state === "item" || state === "no-rate") && why !== "")).toBe(true);
    expect(items.find(({ label }) => label === "Claims history")!.cells).toContain("Two claims: 15 and refer when ClaimCount from 2 to 2");
    expect(rating).toMatchObject({ ok: true });
    expect(report().prices).toEqual(DRAFT_KEY.map(({ ref, price, refers }) => ({ ref, key: price.total, total: price.total, refers, note: null })));
    const text = printed.join("\n");
    expect(text).toContain("This is not a score");
    expect(text).toContain("The rating builds:");
  });

  it("sends the faults one time, and gives the same report from the saved replies with no call", async () => {
    const wrong = (own: RatingsInput["units"], isAgain: boolean) => {
      const reply = goodReply(own);
      return isAgain ? reply : { ...reply, items: reply.items.map((item) => (item?.label === "New business policy fee" ? { ...item, cells: [{ ...item.cells[0]!, value: "5" }] } : item)) };
    };
    const { files, calls, lines, report, start: run } = harness({ replyOf: wrong });
    await run();
    expect(calls).toHaveLength(start.groups.length + 1);
    const again = lines().filter(({ pass }) => pass === "again");
    expect(again.map(({ unitIds }) => unitIds)).toEqual([[unitId("6.8", "| New business policy fee")]]);
    expect(report().items.every(({ state }) => state !== "wrong")).toBe(true);
    const replayed = await replayedRatings(OUT, (path) => files.get(path));
    expect(calls).toHaveLength(start.groups.length + 1);
    expect(JSON.parse(JSON.stringify(replayed))).toEqual(report());
    files.set(`${OUT}/${RATINGS_FILE}`, files.get(`${OUT}/${RATINGS_FILE}`)!.replaceAll(/"inputHash":"\w+"/g, '"inputHash":"old"'));
    expect(ratingsText(await replayedRatings(OUT, (path) => files.get(path)))).toContain("The prompt or the inputs changed after this run.");
  });

  it("names a failed group, and calls only that group in the next run", async () => {
    const { calls, down, printed, report, start: run } = harness();
    down.add("| House |");
    await run();
    const group = start.groups.find(({ unitIds }) => unitIds.includes(unitId("6.2", "| House |")))!;
    expect(report()).toMatchObject({ isComplete: false, counts: { failed: group.unitIds.length } });
    expect(printed.join("\n")).toContain(`${group.id}: ${group.unitIds.length} units.`);
    const made = calls.length;
    down.clear();
    await run();
    expect(calls.slice(made).map(({ units: own }) => own.map(({ id }) => id))).toEqual([group.unitIds]);
    expect(report().isComplete).toBe(true);
    await run();
    expect(calls).toHaveLength(made + 1);
    expect(printed.join("\n")).toContain("The folder has a complete run.");
  });
});

describe("the checks before the first call", () => {
  it.each<[string, Partial<Parameters<typeof harness>[0]>, string[], string]>([
    ["another evaluation", { processes: "77 node eval/run-e1.mjs --set e4\n" }, [], "Another test run is active"],
    ["a folder with no run and no build", { files: new Map() }, [], "The folder of --out has no ratings run."],
    ["a build folder with no run", { files: new Map() }, ["--build", "/runs/none"], "The folder of --build has no e4.jsonl."],
  ])("refuses %s", async (_, options, argv, words) => {
    const { calls, start: run } = harness(options);
    await expect(run(...argv)).rejects.toThrow(words);
    expect(calls).toEqual([]);
  });

  it("refuses an eval Worker with another prompt, or with no answer", async () => {
    const { io, calls, start: run } = harness();
    io.fetch = async () => new Response(JSON.stringify({ promptHash: "old" }));
    await expect(run()).rejects.toThrow("The eval Worker has another prompt.");
    io.fetch = () => Promise.reject(new TypeError("fetch failed"));
    await expect(run()).rejects.toThrow("The eval Worker gives no answer.");
    expect(calls).toEqual([]);
  });

  it("refuses the folder of a run with another effort", async () => {
    const { start: run } = harness();
    await run();
    await expect(run("--effort", "max")).rejects.toThrow("Give a new --out.");
  });

  it.each([
    [["--build", "a"], "--effort"],
    [["--build", "a", "--effort", "low"], "--effort"],
    [["--effort", "high"], "--build"],
    [["--build", "a", "--effort", "high", "--base", "https://example.com"], "localhost"],
    [["--replay", "a", "--effort", "high"], "--replay"],
  ])("refuses the options %j", (argv, words) => {
    expect(() => readRatingsArgs(argv)).toThrow(words);
  });
});
