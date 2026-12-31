// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { cloneElement } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { fakeAccessToken, fakeFetch, json } from "../../../test/fake-fetch";
import { OFFSET, plan, RESOLVING, TARGET } from "../../../test/import-plan";
import { question, setWithPages } from "../../../test/question-set-builder";
import { TARGET_SCHEME, TARGET_SCHEME_ID } from "../../../test/target-scheme";
import { openCookieSession } from "../../client/cookie-session";
import { addDoneBatch, addEntry, emptyImportMap } from "../../domain/bundle/import-map";
import type { ImportPlan, ImportStep } from "../../domain/bundle/import-plan";
import { encodeBatchFile } from "../../domain/bundle/manifest";
import { buildMappings, mappingKey, reviewMappings, type MappingChoice } from "../../domain/bundle/mapping";
import { ratingRecord } from "../../domain/bundle/ratings";
import { unitKeyText, type BundleRecord, type Manifest, type ManifestRating } from "../../domain/bundle/types";
import { IMPORT_PROPOSAL_TEXT } from "./ImportProposal";
import { ImportPanel } from "./ImportPanel";
import { RULE_REVIEW_TEXT } from "./RuleMatchReview";
import { TARGET_CHOICE_TEXT } from "./TargetChoice";
import { RATINGS_RESULT_TEXT } from "../../jobs/import/ratings-words";
import { proposalReply } from "../../jobs/import/words";
import { useConfirm } from "../../jobs/useConfirm";
import { useImportRun } from "../../jobs/import/useImportRun";
import type { TargetRead } from "../../jobs/import/useTargetScheme";

// Slice 12 Task 10b: an import of only ratings into an existing scheme (spec, "What the build found", "Review of a
// ratings-only import"). The bundle holds two ratings of insurer 7: a First Premium rating of risk group 11, and a main
// Renewal rating. The target scheme 1501 has insurer 1007 and risk group Buildings (1011). Every value is synthetic.

afterEach(cleanup);

type Json = Record<string, unknown>;

function rating(ratingId: number, riskGroupId: number, recordType: string, empty?: "condition" | "action"): { record: BundleRecord; entry: ManifestRating } {
  const raw = {
    ratingId,
    isMainRiskGroup: riskGroupId === 0,
    schemeId: 501,
    insurerId: 7,
    riskGroupId,
    recordType,
    effectiveFromDate: "2026-01-01T00:00:00",
    tables: [{ runIndex: 0, rows: [{ conditions: [{ name: "Answer", parameter: "Town", value: empty === "condition" ? "" : "A", columnIndex: 0 }], actions: [{ name: "SetValue", parameter: "Zone", value: empty === "action" ? "" : "2", columnIndex: 1 }] }] }],
  } satisfies Json;
  const result = ratingRecord(raw, new Set([11]), "2026-12-18T10:00:00.000Z");
  if (!result.ok) throw new Error("expected a rating record");
  return result;
}

const RATINGS = [rating(6101, 11, "First Premium"), rating(6102, 0, "Renewal")];
const RECORDS = RATINGS.map(({ record }) => record);
const MANIFEST: Manifest = {
  format: { name: "schemeserve-assist-bundle", version: 1 },
  bundleId: "b-ratings-only",
  source: { environment: "labs", schemeId: 501, schemeName: "Synth Home", questionSetVersion: "saved", readAt: "2026-12-18T10:00:00Z" },
  scheme: {
    primaryCategory: { sourceId: 4, name: "Synth Category" },
    insurers: [{ sourceId: 7, name: "Synth Insurer", prefix: "SYN", policyRefPrefix: "SYNP", fullname: "Synth Insurer Limited", regulator: null, tradeDeclaration: null }],
  },
  cut: { kinds: ["ratings"], riskGroups: [], insurers: [] },
  units: RECORDS.map((record) => ({ ...record.unit, batch: "ratings-1.json" })),
  batches: [{ file: "ratings-1.json", kinds: [], unitCount: RECORDS.length, bytes: 1, sha256: "a".repeat(64), dependsOn: [] }],
  references: [
    { kind: "insurer", sourceId: 7, name: "Synth Insurer", held: true },
    { kind: "risk-group", sourceId: 11, name: "Buildings", held: false },
  ],
  unmoved: [],
  ratings: RATINGS.map(({ entry }) => entry),
};
const MAPPINGS = buildMappings(MANIFEST, RECORDS, TARGET);

function files(): Map<string, Uint8Array> {
  const byUnit = new Map(MANIFEST.units.map((unit) => [unitKeyText(unit), unit.batch]));
  const map = new Map<string, Uint8Array>();
  for (const batch of MANIFEST.batches) map.set(batch.file, encodeBatchFile(MANIFEST.bundleId, batch.file, RECORDS.filter(({ unit }) => byUnit.get(unitKeyText(unit)) === batch.file)));
  return map;
}

const runner = {
  state: { status: "idle" as const },
  map: undefined,
  saved: true,
  missing: [],
  mapFile: undefined,
  later: undefined,
  show: () => {},
  readLater: async () => {},
  start: async () => undefined,
  recreate: async () => undefined,
  download: () => {},
  downloadResult: () => {},
  forget: vi.fn(),
};

const STATE = { status: "checked" as const, files: files(), check: { problems: [], manifest: MANIFEST }, format: undefined, readAt: "2026-12-18T10:00:00Z" };
const CHOICES = new Map<string, MappingChoice>();
const REVIEWED = reviewMappings(MAPPINGS, CHOICES, TARGET);
const MAPPING = { status: "ready" as const, mappings: MAPPINGS, target: TARGET, sources: [], notRead: [] };

const READ: TargetRead = { status: "ready", schemeId: TARGET_SCHEME_ID, target: TARGET_SCHEME };

const panel = (run: object, onBuilt?: (built: ImportPlan) => void) => (
  <ImportPanel
    environment="dev"
    readOnly={false}
    state={STATE as never}
    onLoad={() => {}}
    mapping={MAPPING}
    review={REVIEWED}
    onMap={() => {}}
    onChoose={() => {}}
    choices={CHOICES}
    accountId={4471}
    {...(onBuilt ? { onBuilt } : {})}
    runner={{ ...runner, ...run } as never}
    target={{ search: { status: "idle" }, read: READ, find: vi.fn(async () => {}), readScheme: vi.fn(async () => {}) }}
  />
);

function renderExisting(run: object = {}) {
  const view = render(panel(run));
  fireEvent.click(screen.getByRole("radio", { name: TARGET_CHOICE_TEXT.existingScheme }));
  return view;
}

describe("An import of only ratings into an existing scheme", () => {
  it("does not talk about rules in the import-into text, and shows no rule match", () => {
    renderExisting();
    expect(screen.getByText(TARGET_CHOICE_TEXT.existingNoteNoRules)).toBeTruthy();
    expect(screen.queryByText(TARGET_CHOICE_TEXT.existingNote)).toBeNull();
    expect(TARGET_CHOICE_TEXT.existingNoteNoRules).not.toMatch(/rule/);
    // Slice 10 Task 18 can add pages, and the person reads this text before the plan exists.
    for (const note of [TARGET_CHOICE_TEXT.existingNote, TARGET_CHOICE_TEXT.existingNoteNoRules]) {
      expect(note).not.toMatch(/does not change the question set/);
      expect(note).toContain("It changes no page or question that the scheme already has. It adds a page only when the proposal shows it and you confirm. It adds no insurer to the scheme.");
    }
    fireEvent.click(screen.getByRole("button", { name: "Build the proposal" }));
    expect(screen.queryByRole("region", { name: RULE_REVIEW_TEXT.title })).toBeNull();
  });

  it("shows the target scheme as matched in the mapping review, with no create row", () => {
    renderExisting();
    const scheme = within(screen.getByRole("list", { name: "Scheme" }));
    expect(scheme.getByText("Matched")).toBeTruthy();
    expect(scheme.queryByText("Create")).toBeNull();
    expect(scheme.queryByText(/creates a new scheme/)).toBeNull();
    expect(scheme.getByText(String(TARGET_SCHEME_ID))).toBeTruthy();
    expect(screen.queryByRole("list", { name: "Set by SchemeServe on create" })).toBeNull();
  });

  it("lists only the ratings in the Confirm text, with no time for rules, and counts the routes of the ratings in the ready text", () => {
    renderExisting();
    fireEvent.click(screen.getByRole("button", { name: "Build the proposal" }));
    const confirm = screen.getByText(/^Confirm writes to dev/);
    expect(confirm.textContent).toMatch(/the ratings/);
    expect(confirm.textContent).not.toMatch(/rules|insurers|endorsements|question set|minutes/);
    const banner = screen.getByText(/^Ready\./);
    expect(banner.textContent).toContain(IMPORT_PROPOSAL_TEXT.ratingsReady({ post: 1, files: 1, notMoved: 0, blocked: 0, pending: 0 }));
  });

  // Slice 19 Task 9, R1: the run writes the risk group of the target to the import map, so its reason in the plan changes.
  it("shows no Confirm after a complete run, although the import map of the run changed the plan", () => {
    const start = vi.fn();
    const view = renderExisting({ start });
    fireEvent.click(screen.getByRole("button", { name: "Build the proposal" }));
    const confirm = () => screen.queryByRole("button", { name: /^Confirm \d+ steps? on dev$/ });
    fireEvent.click(confirm()!);
    const { plan: ran } = start.mock.calls[0]![0] as { plan: ImportPlan };
    const run = { result: { steps: ran.steps.map(({ n }) => ({ n, state: "done" })), readBack: [], sideEffects: [] }, loadAgain: false };
    const map = addEntry(emptyImportMap(MANIFEST.bundleId, "dev"), { key: mappingKey("risk-group", 11), idKind: "risk-group", sourceId: 11, name: "Buildings", targetId: 11 + OFFSET, how: "matched" });
    view.rerender(panel({ start, map, state: { status: "finished", run, plan: ran } }));
    expect(confirm()).toBeNull();
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("Import a bundle: run finished");
    expect(screen.getByText("Confirmed on dev. 1 of 1 step was included.")).toBeTruthy();
    expect(screen.queryByText(/changed after it/)).toBeNull();
  });
});

describe("An import whose run stopped", () => {
  it("says run finished only when each included step is done", () => {
    const start = vi.fn();
    const view = renderExisting({ start });
    fireEvent.click(screen.getByRole("button", { name: "Build the proposal" }));
    fireEvent.click(screen.getByRole("button", { name: /^Confirm \d+ steps? on dev$/ }));
    const { plan: ran } = start.mock.calls[0]![0] as { plan: ImportPlan };
    const end = (state: string) => {
      const run = { result: { steps: ran.steps.map(({ n, included }) => ({ n, state: included ? state : "not run" })), readBack: [], sideEffects: [] }, loadAgain: false };
      view.rerender(panel({ start, state: { status: "finished", run, plan: ran } }));
      return screen.getByRole("heading", { level: 1 }).textContent;
    };
    for (const state of ["failed", "outcome unknown", "not run"]) {
      expect(end(state)).toBe("Import a bundle: run stopped");
      expect(screen.getAllByText("run stopped").length).toBeGreaterThan(0);
      expect(screen.queryByText("run finished")).toBeNull();
    }
    expect(end("done")).toBe("Import a bundle: run finished");
    expect(screen.getAllByText("run finished").length).toBeGreaterThan(0);
  });

  it("names the open proposal in the question of a new import map", () => {
    const map = addEntry(emptyImportMap(MANIFEST.bundleId, "dev"), { key: mappingKey("insurer", 7), idKind: "insurer", sourceId: 7, name: "Synth Insurer", targetId: 7 + OFFSET, how: "matched" });
    renderExisting({ map });
    const ask = () => fireEvent.click(screen.getByRole("button", { name: "Start a new import map" }));
    ask();
    expect(screen.queryByText(/closes the open proposal/)).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    fireEvent.click(screen.getByRole("button", { name: "Build the proposal" }));
    ask();
    expect(screen.getByText(/closes the open proposal/).textContent).toContain(IMPORT_PROPOSAL_TEXT.forget);
  });
});

// The import map names the scheme that an earlier run created, and no batch is done yet.
describe("The title of the import panel", () => {
  it("tells if a proposal is open and if a run is going", () => {
    const title = () => screen.getByRole("heading", { level: 1 }).textContent;
    const view = render(panel({}));
    expect(title()).toBe("Import a bundle: no proposal open");
    fireEvent.click(screen.getByRole("button", { name: "Build the proposal" }));
    expect(title()).toBe("Import a bundle: proposal open");
    view.rerender(panel({ state: { status: "running" } }));
    expect(title()).toBe("Import a bundle: run in progress");
    // The run of another plan ended. The proposal on the page has no run yet.
    view.rerender(panel({ state: { status: "finished", run: { result: { steps: [], readBack: [], sideEffects: [] }, loadAgain: false }, plan: { ...plan(RESOLVING) } } }));
    expect(title()).toBe("Import a bundle: proposal open");
  });
});

describe("An import of ratings that goes on in the scheme of an earlier run", () => {
  const map = addEntry(
    addEntry(emptyImportMap(MANIFEST.bundleId, "dev"), { key: mappingKey("scheme", 501), idKind: "scheme", sourceId: 501, name: "Synth Home", targetId: 70002, how: "created" }),
    { key: mappingKey("risk-group", 11), idKind: "risk-group", sourceId: 11, name: "Buildings", targetId: 11 + OFFSET, how: "matched" },
  );
  const later = (ratings: object) => ({ status: "ready", schemeId: 70002, insurers: [7 + OFFSET], ratings });

  it("reads the live ratings of that scheme on each build, and the read decides the post", () => {
    const readLater = vi.fn(async () => {});
    const view = render(panel({ map, readLater }));
    fireEvent.click(screen.getByRole("button", { name: "Build the proposal" }));
    expect(readLater.mock.calls).toEqual([[70002, true]]);
    const route = (post: number, files: number) => screen.queryByText(RATINGS_RESULT_TEXT.routes(post, files, 0));
    expect(route(0, 2)).toBeTruthy();
    view.rerender(panel({ map, readLater, later: later({ ok: true, list: [] }) }));
    expect(route(1, 1)).toBeTruthy();
    view.rerender(panel({ map, readLater, later: later({ ok: false, reason: "The read failed." }) }));
    expect(route(0, 2)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Build the proposal" }));
    expect(readLater).toHaveBeenCalledTimes(2);
  });

  it("keeps Confirm off during the read of the scheme, gives the reason, and says the proposal after it", () => {
    const [start, onBuilt] = [vi.fn(), vi.fn()];
    const page = (read: object) => panel({ map, start, later: read }, onBuilt);
    const view = render(page({ status: "reading", schemeId: 70002 }));
    fireEvent.click(screen.getByRole("button", { name: "Build the proposal" }));
    const confirm = () => screen.getByRole<HTMLButtonElement>("button", { name: /^Confirm \d+ steps? on dev$/ });
    expect(confirm().disabled).toBe(true);
    fireEvent.click(confirm());
    expect(start).not.toHaveBeenCalled();
    expect(screen.getByText(IMPORT_PROPOSAL_TEXT.readingScheme(70002))).toBeTruthy();
    expect(document.getElementById(confirm().getAttribute("aria-describedby")!.split(" ").at(-1)!)?.textContent).toBe(IMPORT_PROPOSAL_TEXT.confirmWaits(70002));
    expect(screen.queryByText(/^Ready\./)).toBeNull();
    view.rerender(page(later({ ok: true, list: [] })));
    expect(onBuilt).toHaveBeenCalledOnce();
    expect(screen.queryByText(IMPORT_PROPOSAL_TEXT.readingScheme(70002))).toBeNull();
    fireEvent.click(confirm());
    expect(start).toHaveBeenCalledOnce();
  });

  it("shows a failed read of the scheme when no batch is done, and reads again on request", () => {
    const readLater = vi.fn(async () => {});
    render(panel({ map, readLater, later: { status: "failed", schemeId: 70002, reason: "The read failed." } }));
    fireEvent.click(screen.getByRole("button", { name: "Build the proposal" }));
    const alert = screen.getByRole("alert");
    expect(alert.textContent).toBe("The read failed.");
    fireEvent.click(within(alert.parentElement!).getByRole("button", { name: "Read again" }));
    expect(readLater.mock.calls).toEqual([[70002, true], [70002, true]]);
  });

  it("says the proposal in the conversation one time, after the read of the scheme ends", () => {
    // A batch of the scheme is done, so the plan needs the insurers of the scheme.
    const manifest: Manifest = {
      ...MANIFEST,
      units: [{ kind: "rule", sourceId: 45, batch: "rules-1.json" }, ...MANIFEST.units],
      batches: [{ file: "rules-1.json", kinds: [], unitCount: 1, bytes: 1, sha256: "b".repeat(64), dependsOn: [] }, ...MANIFEST.batches],
    };
    const state = { ...STATE, check: { problems: [], manifest } };
    const withDone = addDoneBatch(map, { file: "rules-1.json", sha256: "b".repeat(64) });
    const onBuilt = vi.fn();
    const page = (later: object | undefined) => cloneElement(panel({ map: withDone, later }, onBuilt), { state: state as never });
    const view = render(page({ status: "reading", schemeId: 70002 }));
    fireEvent.click(screen.getByRole("button", { name: "Build the proposal" }));
    expect(screen.getByRole("list", { name: "Steps" })).toBeTruthy();
    expect(onBuilt).not.toHaveBeenCalled();
    view.rerender(page(later({ ok: true, list: [] })));
    expect(onBuilt).toHaveBeenCalledOnce();
    expect(proposalReply(onBuilt.mock.calls[0]![0] as ImportPlan, "dev")).toMatch(/Your Confirm adds the loaded batches to scheme 70002/);
    view.rerender(page(later({ ok: true, list: [] })));
    expect(onBuilt).toHaveBeenCalledOnce();
    // A failed read ends the wait too. The block is then true.
    fireEvent.click(screen.getByRole("button", { name: "Build the proposal" }));
    view.rerender(page({ status: "failed", schemeId: 70002, reason: "The read failed." }));
    expect(onBuilt).toHaveBeenCalledTimes(2);
  });

  const CONTINUES = "Continues with Synth Home (70002).";

  it("names the scheme and gives no choice of the target, also after the person chose an existing scheme", () => {
    const view = renderExisting();
    expect(screen.getAllByRole("radio")).toHaveLength(2);
    view.rerender(panel({ map }));
    expect(screen.queryAllByRole("radio")).toEqual([]);
    expect(screen.getByText(CONTINUES)).toBeTruthy();
    expect(screen.getByText(TARGET_CHOICE_TEXT.continuesNote)).toBeTruthy();
    // The target scheme of the earlier choice does not change the import.
    fireEvent.click(screen.getByRole("button", { name: "Build the proposal" }));
    expect(screen.queryByText(/adds to the existing scheme/)).toBeNull();
    // A new import map starts with a new scheme.
    view.rerender(panel({ map: emptyImportMap(MANIFEST.bundleId, "dev") }));
    expect(screen.getByRole<HTMLInputElement>("radio", { name: TARGET_CHOICE_TEXT.newScheme, hidden: true }).checked).toBe(true);
  });

  it("keeps the choice for an import map of another bundle or another environment", () => {
    const view = render(panel({ map: { ...map, bundleId: "b-other" } }));
    expect(screen.getAllByRole("radio")).toHaveLength(2);
    view.rerender(panel({ map: { ...map, environment: "labs" } }));
    expect(screen.getAllByRole("radio")).toHaveLength(2);
  });

  it("does not call the scheme of the run that is going an earlier one", () => {
    const view = render(panel({}));
    fireEvent.click(screen.getByRole("button", { name: "Build the proposal" }));
    view.rerender(panel({ map, state: { status: "running" } }));
    expect(screen.queryAllByText(CONTINUES)).toEqual([]);
    view.rerender(panel({ map }));
    // The folded step says it, and its body.
    expect(screen.getAllByText(CONTINUES)).toHaveLength(2);
  });

  it("drops the proposal when the person starts a new import map", () => {
    const forget = vi.fn();
    render(panel({ map, forget }));
    fireEvent.click(screen.getByRole("button", { name: "Build the proposal" }));
    const part = within(screen.getByRole("region", { name: "Import map" }));
    fireEvent.click(part.getByRole("button", { name: "Start a new import map" }));
    fireEvent.click(part.getByRole("button", { name: "Confirm: forget this import map in this browser" }));
    expect(forget).toHaveBeenCalledOnce();
    expect(screen.queryByRole("list", { name: "Steps" })).toBeNull();
  });
});

// Slice 19 Task 9, review R2: the real run, from Confirm to the result, with a post that SchemeServe refuses.
describe("A rating with an empty value", () => {
  // empty: the cell of the First Premium rating that has no value. A rating file cannot hold a row with an empty first cell.
  async function confirmed(empty: "condition" | "action") {
    const refused = rating(6101, 0, "First Premium", empty);
    const renewal = rating(6102, 0, "Renewal");
    const records = [refused.record, renewal.record];
    const manifest: Manifest = { ...MANIFEST, units: records.map((record) => ({ ...record.unit, batch: "ratings-1.json" })), ratings: [refused.entry, renewal.entry] };
    const loaded = { ...STATE, files: new Map([["ratings-1.json", encodeBatchFile(MANIFEST.bundleId, "ratings-1.json", records)]]), check: { problems: [], manifest } };
    const mappings = buildMappings(manifest, records, TARGET);
    const set = { ...setWithPages([question("Town"), question("Zone")]), schemeId: TARGET_SCHEME_ID, riskGroups: [] };
    const opened = openCookieSession({ cookie: `ss_access=${fakeAccessToken()}`, hostname: "acme.dev.schemeserve.com" });
    if (!opened.ok) throw new Error("no session");
    const { session } = opened;
    const posts: string[] = [];
    const fake = fakeFetch((url, init) => {
      const { pathname } = new URL(url);
      if (init.method === "POST") {
        posts.push(pathname);
        return json(400, { title: "Invalid Request", detail: "A value is empty.", status: 400 });
      }
      if (pathname === `/schemes/${TARGET_SCHEME_ID}`) return json(200, { schemeId: TARGET_SCHEME_ID, name: "Synth Home Dev", insurers: [7 + OFFSET], masterAccountId: session.identity.accountId });
      if (pathname.endsWith("/saved")) return json(200, set);
      return pathname === "/ratings/" ? json(200, { skip: 0, size: 100, totalItemCount: 0, items: [] }) : json(404, {});
    });
    const mapping = { ...MAPPING, mappings };
    const review = reviewMappings(mappings, CHOICES, TARGET);
    const target = { search: { status: "idle" as const }, read: READ, find: async () => {}, readScheme: async () => {} };
    function Page() {
      const confirmer = useConfirm(session.identity, session);
      const run = useImportRun({ session, fetch: fake.fetch, confirmer, storage: null, pauseMs: 0 });
      return <ImportPanel environment="dev" readOnly={false} state={loaded as never} onLoad={() => {}} mapping={mapping} review={review} choices={CHOICES} onMap={() => {}} onChoose={() => {}} accountId={4471} runner={run} target={target} />;
    }
    render(<Page />);
    fireEvent.click(screen.getByRole("radio", { name: TARGET_CHOICE_TEXT.existingScheme }));
    fireEvent.click(screen.getByRole("button", { name: "Build the proposal" }));
    fireEvent.click(screen.getByRole("button", { name: "Confirm 1 step on dev" }));
    const row = within(await screen.findByRole("listitem", { name: "Result of step 1" }, { timeout: 10000 }));
    return { posts, row };
  }

  it("shows files to upload, never Done, with the count of the posts, and takes Confirm away", async () => {
    const { posts, row } = await confirmed("action");
    expect(posts).toEqual(["/ratings/"]);
    expect(row.getByText("Files to upload")).toBeTruthy();
    expect(row.queryByText("Done")).toBeNull();
    expect(row.getByText("0 of 2")).toBeTruthy();
    expect(screen.getByRole("region", { name: "Not finished: upload 2 rating files in the admin site" })).toBeTruthy();
    expect(screen.queryByRole("region", { name: /did not move/ })).toBeNull();
    expect(screen.getByText("Confirmed on dev. 1 of 1 step was included.")).toBeTruthy();
    expect(screen.queryByRole("button", { name: /^Confirm \d/ })).toBeNull();
  }, 30000);

  it("names a rating that neither the post nor a file moved", async () => {
    const { row } = await confirmed("condition");
    expect(row.queryByText("Done")).toBeNull();
    expect(row.getByText("0 of 2")).toBeTruthy();
    expect(within(screen.getByRole("region", { name: "1 rating did not move" })).getByText(/^Rating 6101:/)).toBeTruthy();
    expect(screen.getByRole("region", { name: "Not finished: upload 1 rating file in the admin site" })).toBeTruthy();
  }, 30000);
});

describe("The ready text of a plan with ratings", () => {
  it("counts the blocked ratings apart, as the ratings review does, and names the states that Confirm does not move", () => {
    expect(IMPORT_PROPOSAL_TEXT.ratingsReady({ post: 1, files: 2, notMoved: 3, blocked: 4, pending: 0 })).toBe(
      'Ratings: 1 to post, 2 in the rating files, 3 not moved, 4 blocked. Confirm does not move the ratings that show "not moved" or "blocked".',
    );
    expect(IMPORT_PROPOSAL_TEXT.ratingsReady({ post: 1, files: 2, notMoved: 0, blocked: 0, pending: 0 })).toBe("Ratings: 1 to post, 2 in the rating files, 0 not moved, 0 blocked.");
  });
});

describe("The Confirm text of the import proposal", () => {
  const step = (n: number, kind: ImportStep["kind"], count: number, included = true): ImportStep =>
    ({ n, key: `${kind}-${n}`, kind, batch: null, title: kind, count, needs: [], open: [], dependsOn: [], included, after: null }) as ImportStep;

  it("lists only the kinds of the included steps, in step order", () => {
    const text = IMPORT_PROPOSAL_TEXT.writes("dev", [step(1, "lookups", 2), step(2, "rules", 30, false), step(3, "ratings", 4)]);
    expect(text).toMatch(/^Confirm writes to dev: lookups and the ratings, in the order of the steps\./);
    expect(text).not.toMatch(/rules|minutes/);
  });

  it("gives the time from the rules of the included steps only", () => {
    const text = IMPORT_PROPOSAL_TEXT.writes("dev", [step(1, "rules", 600), step(2, "rules", 600), step(3, "rules", 5000, false)]);
    expect(text).toMatch(/the rules, in the order of the steps/);
    expect(text).toMatch(/1,200 rules take about 20 minutes/);
  });

  it("keeps the list of a new scheme with rules", () => {
    const built = plan(RESOLVING);
    const text = IMPORT_PROPOSAL_TEXT.writes("dev", built.steps);
    expect(text).toMatch(/the scheme/);
    expect(text).toMatch(/the rules/);
  });
});
