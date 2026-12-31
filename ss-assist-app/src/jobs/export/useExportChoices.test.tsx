// @vitest-environment jsdom
import { act, cleanup, render, renderHook, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import validRaw from "../../../test/fixtures/question-sets/valid.json?raw";
import { fakeAccessToken, fakeFetch, json, type FetchHandler } from "../../../test/fake-fetch";
import { withoutSummaries } from "../../../test/usage-jobs";
import { openCookieSession } from "../../client/cookie-session";
import { DEFAULT_BATCH_LIMITS } from "../../domain/bundle/batch";
import { checkBundle } from "../../domain/bundle/check";
import type { Manifest } from "../../domain/bundle/types";
import { useExport, type ExportPlan, type ExportState } from "./useExport";
import { useExportChoices, type ExportChoices, type ExportChoicesOptions } from "./useExportChoices";
import { EXPORT_RESULT_TEXT } from "./words";

// Slice 19 Task 5: a full export with the hooks of the job only, and no view. Synthetic data only.

// The pause of the read queue has its own tests (useExport.test.tsx).
vi.mock("../../client/retry", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../client/retry")>();
  return { ...actual, pacedReads: (api: Parameters<typeof actual.pacedReads>[0]) => actual.pacedReads(api, { pauseMs: 0 }) };
});

afterEach(cleanup);

const PAGE = { cookie: `ss_access=${fakeAccessToken()}`, hostname: "acme.schemeserve.com" };
const LIVE = "https://api.schemeserve.com";
const SCHEME_ID = 55;

type Json = Record<string, unknown>;

// The pages of the set that the admin screen shows, and the triggers of the set.
type RawPage = { questionPageId: string; questions: unknown[]; questionTriggers: unknown[] };
const SET = JSON.parse(validRaw) as { questionPages: RawPage[]; pageTriggers: unknown[] };
const SET_PAGES = SET.questionPages.filter(({ questionPageId }) => !["PageCalculation", "PageUnderwriting"].includes(questionPageId));
const SET_TRIGGERS = SET.pageTriggers.length + SET_PAGES.flatMap(({ questionTriggers }) => questionTriggers).length;

function liveSession() {
  const opened = openCookieSession(PAGE);
  if (!opened.ok) throw new Error("no session");
  return opened.session;
}

function page(items: unknown[]) {
  return { skip: 0, size: 100, sortBy: null, sortDirection: 0, totalItemCount: items.length, items };
}

function insurer(insurerId: number, name: string) {
  return { insurerId, name, prefix: "SYN", policyRefPrefix: "SYNP", fullname: name, regulator: null, tradeDeclaration: null, masterAccountId: 7, logoPath: null };
}

function rawRule(ruleId: number, insurerId: number, endorsement: string): Json {
  return {
    schemeId: SCHEME_ID,
    insurerId,
    enabled: true,
    priority: ruleId,
    caseRecordType: "All",
    caseRecordStatus: "Quotation",
    ruleId,
    masterAccountId: 7,
    conditions: [
      {
        conditionTypeId: 4,
        operator: "In_File",
        testValue: "3302",
        conditionId: ruleId + 1000,
        conditionTypeName: "Get Answer",
        parameters: [{ name: "QuestionName", value: "ShopType", parameterValueId: ruleId + 2000 }],
      },
    ],
    actions: [
      { actionTypeId: 3, actionId: ruleId + 4000, actionTypeName: "Include Endorsement", parameters: [{ name: "EndorsementValue", value: endorsement, parameterValueId: ruleId + 5000 }] },
    ],
  };
}

const RULES = [rawRule(4001, 5, "END5"), rawRule(4002, 0, "END5"), rawRule(4003, 6, "END6")];

function endorsement(endorsementLibId: number, insurerId: number, identifier: string): Json {
  return { schemeId: SCHEME_ID, insurerId, title: `Title ${identifier}`, body: "Synthetic body", type: "Conditions", identifier, endorsementLibId, orderByField: 0, masterAccountId: 7 };
}

function fakeApi({ rows = 1 } = {}) {
  const table: Record<string, FetchHandler> = {
    [`/schemes/${SCHEME_ID}`]: () => json(200, { schemeId: SCHEME_ID, name: "Synthetic shop", lcid: 2057, currencyCode: "GBP", masterAccountId: 7, primaryCategoryId: 4, insurers: [5, 6] }),
    [`/questionsets/scheme/${SCHEME_ID}/published`]: () => json(200, { ...(JSON.parse(validRaw) as Json), schemeId: SCHEME_ID }),
    "/insurers/": () => json(200, page([insurer(5, "Synth Insurer"), insurer(6, "Other Insurer")])),
    "/datalookups/": () =>
      json(
        200,
        page([
          { dataLookupId: 3302, displayName: "Postcodes" },
          { dataLookupId: 3311, displayName: "Synth Picked" },
        ]),
      ),
    "/documenttemplates/": () => json(200, page([])),
    "/ratings/": () => json(200, page([])),
    "/rules/": () => json(200, RULES),
    "/endorsements/": () => json(200, page([endorsement(2201, 5, "END5"), endorsement(2202, 6, "END6")])),
  };
  for (const raw of RULES) table[`/rules/${String(raw.ruleId)}`] = () => json(200, raw);
  for (const [id, displayName] of [[3302, "Postcodes"], [3311, "Synth Picked"]] as const) {
    table[`/datalookups/${id}`] = () =>
      json(200, { dataLookupId: id, displayName, organiseDirectory: null, columns: [{ position: 0, name: "Code", dataType: "NVarChar" }], rows: Array.from({ length: rows }, (_, index) => ({ rowNumber: index + 1, items: [`ZZ${index + 1}`] })), rowCount: rows });
  }
  return fakeFetch((url, init) => {
    const handler = url.startsWith(LIVE) ? table[new URL(url).pathname] : undefined;
    return handler ? handler(url, init) : json(404, { error: "not_found" });
  });
}

function plan(change: Partial<ExportPlan> = {}): ExportPlan {
  return {
    version: "saved",
    kinds: ["question-set", "ratings"],
    choices: [{ sourceId: 12, name: "Contents" }],
    chosen: [],
    insurerChoices: [],
    chosenInsurers: [],
    exclusions: [],
    historic: [],
    historicCut: { leftOut: [], kept: [] },
    references: { total: 0, held: 0 },
    units: 1,
    batches: 1,
    batchList: [],
    limits: { ...DEFAULT_BATCH_LIMITS, maxBytes: 1024 * 1024 },
    bytes: 500,
    unmoved: 0,
    recommended: "zip",
    sources: [],
    accountLookups: [],
    picked: [],
    lookupNotes: [],
    ratings: 0,
    ratingNotes: [],
    ...change,
  };
}

const ready = (change: Partial<ExportPlan> = {}, building = false): ExportState => ({ status: "ready", plan: plan(change), building });

function show(first: Partial<ExportChoicesOptions> = {}) {
  const calls = { onRead: vi.fn(), onChoose: vi.fn(), onDownload: vi.fn() };
  const base: ExportChoicesOptions = { version: "saved", state: { status: "idle" }, off: false, ...calls };
  const { result, rerender, unmount } = renderHook((options: Partial<ExportChoicesOptions>) => useExportChoices({ ...base, ...options }), { initialProps: first });
  return { ...calls, result, rerender, unmount };
}

describe("an export with the hooks only", () => {
  it("reads, cuts, and downloads a bundle", async () => {
    const api = fakeApi();
    const session = liveSession();
    const onSessionEnded = vi.fn();
    const files = new Map<string, Uint8Array>();
    const download = (name: string, content: Uint8Array | Blob) => void files.set(name, content as Uint8Array);
    const { result } = renderHook(() => {
      const exporter = useExport({ session, fetch: api.fetch, onSessionEnded, download });
      return useExportChoices({ version: "saved", off: false, ...exporter.ofScheme(SCHEME_ID) });
    });
    const planReady = () => waitFor(() => expect(result.current).toMatchObject({ building: false, plan: expect.anything() }), { timeout: 5000 });

    act(() => result.current.chooseVersion("published"));
    act(() => result.current.holdKind("rules", true));
    expect(result.current.kinds).toEqual(["question-set", "rules", "endorsements", "lookups", "ratings"]);
    act(() => result.current.read());
    expect(result.current.busy).toBe(true);
    await planReady();
    // 4 units of the question set, 3 rules, 2 endorsements, and 1 lookup.
    expect(result.current.plan?.units).toBe(10);

    // X9: the counts of the question set come from the read of the set.
    const setSource = result.current.plan?.sources.find(({ id }) => id === "export-question-set");
    expect(setSource?.size).toEqual({ pages: SET_PAGES.length, questions: SET_PAGES.flatMap(({ questions }) => questions).length, triggers: SET_TRIGGERS });
    expect(result.current.plan?.sources.find(({ id }) => id === "export-rules")?.size).toEqual({ rules: 3 });

    act(() => result.current.holdPick(3311, true));
    act(() => result.current.read());
    await planReady();
    expect(result.current.plan?.units).toBe(11);
    expect(result.current.picked).toEqual([3311]);

    act(() => result.current.holdInsurer(5, true));
    expect(result.current).toMatchObject({ building: true, limitsOff: true, downloadOff: true, plan: { chosenInsurers: [5] } });
    act(() => result.current.holdItem({ kind: "lookup", sourceId: 3302 }, false));
    await planReady();
    // Rule 4003, endorsement END6, and lookup 3302 go out.
    expect(result.current.plan?.units).toBe(8);

    act(() => result.current.typeRules("1"));
    act(() => result.current.applyLimits());
    await planReady();
    // X5: no lookup is split.
    expect(result.current.plan?.batchList.flatMap(({ parts }) => parts)).toEqual([]);
    expect(result.current.plan?.limits.maxRules).toBe(1);

    act(() => result.current.chooseShape("files"));
    act(() => result.current.chooseSummary(false));
    act(() => result.current.download());
    await waitFor(() => expect(result.current.done?.files).toEqual([...files.keys()]));

    expect([...files.keys()]).toEqual(expect.arrayContaining(["manifest.json", "rules-1.json", "rules-2.json"]));
    expect(files.has("summary.md")).toBe(false);
    const manifest = JSON.parse(new TextDecoder().decode(files.get("manifest.json"))) as Manifest;
    expect(manifest.source?.questionSetVersion).toBe("published");
    expect(manifest.cut.insurers).toEqual([{ sourceId: 5, name: "Synth Insurer" }]);
    expect(manifest.units.filter(({ kind }) => kind === "rule" || kind === "lookup").map(({ sourceId }) => sourceId).sort()).toEqual([3311, 4001, 4002]);
    expect((await checkBundle(files)).problems).toEqual([]);
    expect(withoutSummaries(api.calls).filter(({ init }) => (init.method ?? "GET") !== "GET")).toEqual([]);
  });
});

describe("a split lookup", () => {
  it("gives the part of each batch file in the plan", async () => {
    const api = fakeApi({ rows: 60 });
    const session = liveSession();
    const onSessionEnded = vi.fn();
    const { result } = renderHook(() => useExportChoices({ version: "published", off: false, ...useExport({ session, fetch: api.fetch, onSessionEnded }).ofScheme(SCHEME_ID) }));
    act(() => result.current.holdKind("rules", true));
    act(() => result.current.read());
    await waitFor(() => expect(result.current).toMatchObject({ building: false, plan: expect.anything() }), { timeout: 5000 });
    act(() => result.current.typeMegabytes("0.002"));
    act(() => result.current.applyLimits());
    await waitFor(() => expect(result.current).toMatchObject({ building: false, plan: { limits: { maxBytes: 2097 } } }), { timeout: 5000 });
    const parts = result.current.plan!.batchList.flatMap((batch) => batch.parts);
    expect(parts.length).toBeGreaterThan(1);
    expect(parts).toEqual(parts.map((_, index) => ({ sourceId: 3302, part: index + 1, of: parts.length })));
  });
});

describe("the choices of an export", () => {
  it("chooses Endorsements and Lookups with Rules, and lets the person clear each", () => {
    const { result } = show();
    act(() => result.current.holdKind("rules", true));
    act(() => result.current.holdKind("lookups", false));
    expect(result.current.kinds).toEqual(["question-set", "rules", "endorsements", "ratings"]);
  });

  it("reads nothing with no kind, or while another run is in progress", () => {
    const { result, onRead, rerender } = show();
    rerender({ off: true });
    act(() => result.current.read());
    act(() => result.current.holdKind("rules", true));
    act(() => result.current.chooseVersion("published"));
    expect(result.current).toMatchObject({ readOff: true, version: "saved", kinds: ["question-set", "ratings"] });
    rerender({ off: false });
    act(() => result.current.holdKind("question-set", false));
    act(() => result.current.holdKind("ratings", false));
    act(() => result.current.read());
    expect(result.current.readOff).toBe(true);
    expect(onRead).not.toHaveBeenCalled();
  });

  it("drops the rating files with Lookups, also a file that is still in the read", async () => {
    const { result, onRead } = show();
    act(() => result.current.holdKind("lookups", true));
    await act(async () => result.current.takeRatingFiles([new File(["synth one"], "one.csv")]));
    await waitFor(() => expect(result.current.ratingFileCount).toBe(1));
    let give: (text: string) => void = () => {};
    const slow = { text: () => new Promise<string>((resolve) => (give = resolve)) } as File;
    act(() => result.current.takeRatingFiles([slow]));
    act(() => result.current.holdKind("lookups", false));
    await act(async () => give("synth late"));
    expect(result.current.ratingFileCount).toBe(0);
    act(() => result.current.read());
    expect(onRead).toHaveBeenCalledWith("saved", ["question-set", "ratings"], { ratingFiles: [], picked: [] });
  });

  it("shows no plan when the version or the kinds differ from the read", () => {
    const { result } = show({ state: ready() });
    expect(result.current).toMatchObject({ plan: expect.anything(), limitsOff: false, downloadOff: false });
    act(() => result.current.chooseVersion("published"));
    expect(result.current.plan).toBeUndefined();
    expect(result.current).toMatchObject({ limitsOff: true, downloadOff: true });
    expect(result.current.shape).toBeUndefined();
  });

  it("follows the recommended shape until the person picks one", () => {
    const { result, rerender } = show({ state: ready() });
    expect(result.current.shape).toBe("zip");
    rerender({ state: ready({ recommended: "files" }) });
    expect(result.current.shape).toBe("files");
    act(() => result.current.chooseShape("zip"));
    expect(result.current.shape).toBe("zip");
  });

  it.each([
    ["", "1"],
    ["0", "1"],
    ["1.5", "1"],
    ["10", ""],
    ["10", "0.0009"],
  ])("refuses the limits %j and %j, and keeps the plan", (rules, size) => {
    const { result, onChoose } = show({ state: ready() });
    act(() => result.current.typeRules(rules));
    act(() => result.current.typeMegabytes(size));
    act(() => result.current.applyLimits());
    expect(result.current.limitsProblem).toBe(EXPORT_RESULT_TEXT.badLimits);
    expect(onChoose).not.toHaveBeenCalled();
  });

  it("changes nothing of the limits and gives no file while the plan builds", () => {
    const { result, onChoose, onDownload } = show({ state: ready({}, true) });
    act(() => result.current.typeRules("10"));
    act(() => result.current.applyLimits());
    act(() => result.current.download());
    expect(result.current.rulesText).toBe("500");
    expect(onChoose).not.toHaveBeenCalled();
    expect(onDownload).not.toHaveBeenCalled();
  });

  it.each<[string, Partial<ExportChoicesOptions>]>([
    ["another run is in progress", { off: true, state: ready() }],
    ["a read is in progress", { state: { status: "reading" } }],
  ])("keeps the cut, the picks, and the typed limits while %s", (_name, during) => {
    const insurerChoices = [{ sourceId: 5, name: "Synth Insurer" }];
    const { result, rerender, onChoose, onDownload } = show({ state: ready({ insurerChoices }) });
    rerender({ ...during, ...(during.off ? { state: ready({ insurerChoices }) } : {}) });
    const { rulesText, megabytesText } = result.current;
    expect(result.current).toMatchObject({ busy: true, readOff: true, limitsOff: true, downloadOff: true });
    act(() => result.current.holdRiskGroup("Contents", true));
    act(() => result.current.holdInsurer(5, true));
    act(() => result.current.chooseInsurers([5]));
    act(() => result.current.leaveOutHistoric("disabled", true));
    act(() => result.current.holdHistoricItem({ kind: "rule", sourceId: 4001 }, true));
    act(() => result.current.holdItem({ kind: "lookup", sourceId: 3302 }, false));
    act(() => result.current.holdPick(3311, true));
    act(() => result.current.typeRules("7"));
    act(() => result.current.typeMegabytes("7"));
    act(() => result.current.applyLimits());
    act(() => result.current.download());
    expect(result.current).toMatchObject({ picked: [], rulesText, megabytesText });
    expect(onChoose).not.toHaveBeenCalled();
    expect(onDownload).not.toHaveBeenCalled();
  });

  it("sets the whole list of insurers in one action, and takes only the insurers of the plan", () => {
    const insurerChoices = [5, 6, 7].map((sourceId) => ({ sourceId, name: `Insurer ${sourceId}` }));
    const { result, onChoose } = show({ state: ready({ insurerChoices, chosenInsurers: [6] }) });
    act(() => result.current.chooseInsurers([7, 5, 99]));
    expect(onChoose).toHaveBeenLastCalledWith(expect.objectContaining({ insurers: [5, 7] }));
    // No insurer means every insurer.
    act(() => result.current.chooseInsurers([]));
    expect(onChoose).toHaveBeenLastCalledWith(expect.objectContaining({ insurers: [] }));
    expect(onChoose).toHaveBeenCalledTimes(2);
  });

  it("gives every insurer as a choice of its own, which holds no list of insurers", () => {
    const insurerChoices = [5, 6].map((sourceId) => ({ sourceId, name: `Insurer ${sourceId}` }));
    const { result, rerender, onChoose } = show({ state: ready({ insurerChoices }) });
    expect(result.current.allInsurers).toBe(true);
    act(() => result.current.chooseInsurers([]));
    expect(onChoose).not.toHaveBeenCalled();
    rerender({ state: ready({ insurerChoices, chosenInsurers: [6] }) });
    expect(result.current.allInsurers).toBe(false);
    act(() => result.current.holdInsurer(6, false));
    expect(onChoose).toHaveBeenLastCalledWith(expect.objectContaining({ insurers: [] }));
  });

  it("gives the same function to hold an item on each render, and it uses the last plan", () => {
    const lookup = (sourceId: number, excluded: boolean) => ({ kind: "lookup" as const, sourceId, name: "", excluded });
    const { result, rerender, onChoose } = show({ state: ready({ exclusions: [lookup(1, false), lookup(2, false)] }) });
    const first = result.current.holdItem;
    rerender({ state: ready({ exclusions: [lookup(1, true), lookup(2, false)] }) });
    expect(result.current.holdItem).toBe(first);
    act(() => first({ kind: "lookup", sourceId: 2 }, false));
    expect(onChoose).toHaveBeenLastCalledWith(expect.objectContaining({ excluded: [{ kind: "lookup", sourceId: 1 }, { kind: "lookup", sourceId: 2 }] }));
  });
});

describe("the lifetime of the choices", () => {
  it("resets the choices when the hook unmounts, and keeps the read and the cut", async () => {
    const api = fakeApi();
    const session = liveSession();
    const onSessionEnded = vi.fn();
    const download = vi.fn();
    let shown: ExportChoices | undefined;
    function Panel(options: ExportChoicesOptions) {
      shown = useExportChoices(options);
      return null;
    }
    function Workspace({ open }: { open: boolean }) {
      const exporter = useExport({ session, fetch: api.fetch, onSessionEnded, download });
      return open ? <Panel version="published" off={false} {...exporter.ofScheme(SCHEME_ID)} /> : null;
    }
    const { rerender } = render(<Workspace open />);
    act(() => shown!.read());
    await waitFor(() => expect(shown!).toMatchObject({ building: false, plan: expect.anything() }));
    act(() => shown!.holdRiskGroup("Contents", true));
    await waitFor(() => expect(shown!).toMatchObject({ building: false, plan: expect.anything() }));
    act(() => shown!.chooseShape("files"));
    act(() => shown!.chooseSummary(false));
    act(() => shown!.typeRules("7"));
    expect(shown).toMatchObject({ shape: "files", summary: false, rulesText: "7", hasUnsent: true });

    rerender(<Workspace open={false} />);
    rerender(<Workspace open />);
    expect(shown).toMatchObject({ shape: "zip", summary: true, rulesText: "500", hasUnsent: false, plan: { chosen: ["Contents"] } });
  });

  it("takes the picks of each new read, and keeps a tick for a new plan of the same read", () => {
    const picked = [3311];
    const { result, rerender } = show({ state: ready({ picked }) });
    act(() => result.current.holdPick(3312, true));
    rerender({ state: ready({ picked, chosen: ["Contents"] }) });
    expect(result.current.picked).toEqual([3311, 3312]);
    rerender({ state: ready({ picked: [3313] }) });
    expect(result.current.picked).toEqual([3313]);
  });

  it.each<[string, (choices: ExportChoices) => void]>([
    ["the version", (choices) => choices.chooseVersion("published")],
    ["a kind", (choices) => choices.holdKind("templates", true)],
    ["the shape", (choices) => choices.chooseShape("zip")],
    ["the summary", (choices) => choices.chooseSummary(false)],
    ["a typed limit", (choices) => choices.typeMegabytes("2")],
    ["a pick", (choices) => choices.holdPick(3311, true)],
  ])("reports %s as a choice that it alone has", (_name, choose) => {
    const { result } = show({ state: ready() });
    expect(result.current.hasUnsent).toBe(false);
    act(() => choose(result.current));
    expect(result.current.hasUnsent).toBe(true);
  });

  it("reports a rating file as a choice that it alone has", async () => {
    // The kinds stay as they are at the start, so the rating file is the only choice.
    const { result } = show();
    await act(async () => result.current.takeRatingFiles([new File(["synth one"], "one.csv")]));
    await waitFor(() => expect(result.current.ratingFileCount).toBe(1));
    expect(result.current).toMatchObject({ version: "saved", kinds: ["question-set", "ratings"], picked: [], hasUnsent: true });
  });
});
