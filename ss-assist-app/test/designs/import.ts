import { fireEvent, waitFor, within } from "@testing-library/dom";
import { json, type FetchHandler } from "../fake-fetch";
import type { RatingBody } from "../../src/domain/change/rating-names";
import { fakeCore, type Failure, type Row } from "../fake-core";
import type { BoardState } from "./board";
import { ACCOUNT_ID, BUNDLE_SCHEME, COLUMNS, landlordBundle, landlordFiles, page } from "./scheme";
import { press, proposal, tick } from "./steps";

// The import of the made-up bundle. Each target id differs from its source id.

// `resolved` gives the target the exact name of the second insurer, so that only Calder Re needs a choice.
function target({ resolved }: { resolved: boolean }): Record<string, FetchHandler> {
  const insurers = [[207, "Aldgate Syndicate 4410"], [213, resolved ? "Northgate mutual" : "Northgate Mutual"], [221, "Tannery Specialty"]];
  const lookups = [[318, "Postcode rating areas"], [322, "Construction factors"], [330, "Trade codes"]] as const;
  return {
    "GET /insurers/": () => json(200, page(insurers.map(([insurerId, name]) => ({ insurerId, name })))),
    "GET /datalookups/": () => json(200, page(lookups.map(([dataLookupId, displayName]) => ({ dataLookupId, displayName })))),
    ...Object.fromEntries(lookups.map(([id]) => [`GET /datalookups/${id}`, () => json(200, { dataLookupId: id, columns: COLUMNS, rows: [], rowCount: 0 })])),
    "GET /schemes/": () => json(200, page([])),
  };
}

async function openImport() {
  await press(/^Import a scheme bundle/);
  await proposal().findByRole("heading", { name: "Import a bundle: no proposal open" });
}

// The bundle of the labs boards has rules with an action type that the target does not have.
const load = (unknownType: boolean) => async () => {
  const file = await landlordBundle({ unknownType });
  fireEvent.change(proposal().getByLabelText("Bundle files"), { target: { files: [file] } });
  await proposal().findByRole("heading", { name: `Bundle of ${BUNDLE_SCHEME}` });
};

const review = (environment: string) => async () => {
  await press(`Map to ${environment}`, proposal());
  await proposal().findByRole("heading", { name: `Mapping review: ${BUNDLE_SCHEME} to ${environment}` });
};

async function createCalderRe() {
  fireEvent.click(within(await proposal().findByRole("listitem", { name: "Insurer Calder Re" })).getByRole("radio", { name: "Create from the source record" }));
}

// The files of E08: one batch file changed. Another one is not loaded, which is a problem only for a batch that needs it.
async function loadRefused() {
  const files = await landlordFiles();
  files.delete("endorsements-1.json");
  files.set("rules-1.json", new TextEncoder().encode(`${new TextDecoder().decode(files.get("rules-1.json"))} `));
  fireEvent.change(proposal().getByLabelText("Bundle files"), { target: { files: [...files].map(([name, bytes]) => new File([bytes.slice()], name)) } });
  await proposal().findByRole("heading", { name: "Assist cannot use this bundle" });
}

// The rows of E11: a new insurer, and one whose name SchemeServe does not take.
async function insurerChoices() {
  await createCalderRe();
  const row = () => within(proposal().getByRole("listitem", { name: "Insurer Northgate mutual" }));
  fireEvent.click(row().getByRole("radio", { name: "Create from the source record" }));
  fireEvent.change(row().getByLabelText("Name"), { target: { value: "Northgate & Co" } });
  await row().findByText("Not resolved");
}

async function build() {
  await press("Build the proposal", proposal());
  await proposal().findByRole("button", { name: /^Confirm/ });
}

async function readyToConfirm() {
  await proposal().findByText(/^Ready/, undefined, { timeout: 20_000 });
}

// The person leaves out the step that creates the lookup.
async function leaveOutLookup() {
  const step = (await proposal().findByText(/^Create 1 lookup from/)).closest("li");
  if (!step) throw new Error("The proposal has no lookup step.");
  await tick(/^Include step/, within(step));
}

const LOADED = [openImport, load(true)];
const REVIEWED = [...LOADED, review("labs")];
const BLOCKED = [...REVIEWED, build, leaveOutLookup];
const READY = [openImport, load(false), review("dev"), createCalderRe, build, readyToConfirm];

// `unknownType` and the ratings are not in the bundle of E10Large.
const loadLarge = (more: Parameters<typeof landlordBundle>[0] = {}) => async () => {
  fireEvent.change(proposal().getByLabelText("Bundle files"), { target: { files: [await landlordBundle({ large: true, ...more })] } });
  await proposal().findByRole("heading", { name: `Bundle of ${BUNDLE_SCHEME}` });
};

// An account with many insurers and lookups. One held lookup has the name of a target lookup in other letters.
function largeTarget(): Record<string, FetchHandler> {
  const base = target({ resolved: false });
  const insurers = [[207, "Aldgate Syndicate 4410"], [213, "Northgate Mutual"], ...Array.from({ length: 60 }, (_, index) => [400 + index, `Made-up insurer ${index + 1}`] as const)];
  const lookups = [[318, "Postcode rating areas"], [322, "Construction factors"], [330, "made-up table 9"], ...Array.from({ length: 400 }, (_, index) => [600 + index, `Made-up table ${index + 20}`] as const)];
  return {
    ...base,
    "GET /insurers/": () => json(200, page(insurers.map(([insurerId, name]) => ({ insurerId, name })))),
    // One page has 100 items.
    "GET /datalookups/": (url) => {
      const skip = Number(new URL(url).searchParams.get("Skip") ?? 0);
      return json(200, { ...page(lookups), skip, items: lookups.slice(skip, skip + 100).map(([dataLookupId, displayName]) => ({ dataLookupId, displayName })) });
    },
  };
}

// A SchemeServe that stores each write. `fail` gives the answer of a write that does not go well.
const storing = (fail?: () => Failure) => () => {
  const core = fakeCore(fail?.());
  core.insurers.clear();
  core.lookups.clear();
  for (const [insurerId, name] of [[207, "Aldgate Syndicate 4410"], [213, "Northgate mutual"], [221, "Tannery Specialty"]] as const) core.insurers.set(insurerId, { insurerId, name });
  for (const [dataLookupId, displayName] of [[318, "Postcode rating areas"], [322, "Construction factors"]] as const) core.lookups.set(dataLookupId, { dataLookupId, displayName, columns: COLUMNS, rows: [] });
  const ratings = new Map<number, Row>();
  const fetch: FetchHandler = async (url, init) => {
    const { pathname, searchParams } = new URL(url);
    if (!pathname.startsWith("/ratings/")) {
      const answer = await core.fake.fetch(url, init);
      // A read of the saved set or of the scheme has the account. The body of the create does not have it.
      return (pathname.endsWith("/saved") || (init.method !== "POST" && /^\/schemes\/\d+$/.test(pathname))) && answer.ok ? json(200, { ...(await answer.json()), masterAccountId: ACCOUNT_ID }) : answer;
    }
    if (init.method === "POST") {
      const body = JSON.parse(String(init.body)) as RatingBody;
      const empty = body.tables.some(({ rows }) => rows.some((row) => [...row.conditions, ...row.actions].some(({ value }) => !value)));
      if (empty) return json(400, { title: "Invalid Request", detail: "A value is empty.", status: 400 });
      const ratingId = 90001 + ratings.size;
      ratings.set(ratingId, { ...body, ratingId, isMainRiskGroup: body.riskGroupId === 0, tables: body.tables.map((table, runIndex) => ({ ...table, runIndex })) });
      return json(200, ratings.get(ratingId));
    }
    const id = /^\/ratings\/(\d+)$/.exec(pathname);
    if (id) return ratings.has(Number(id[1])) ? json(200, ratings.get(Number(id[1]))) : json(404, {});
    const schemeId = Number(searchParams.get("schemes"));
    const main = [...ratings.values()].filter((rating) => rating.schemeId === schemeId).map(({ ratingId, insurerId }) => ({ ratingId, insurerId }));
    return json(200, page(main.length > 0 ? [{ schemeId, recordTypes: { FirstPremium: { main, riskGroups: {} } } }] : []));
  };
  return fetch;
};

// Answers the first `count` creates of a rule, and then does what `then` says.
const rulesUntil = (count: number, then: Failure) => (): Failure => {
  let rules = 0;
  return (method, path, body) => (method === "POST" && path === "/rules/" && (rules += 1) > count ? then(method, path, body) : undefined);
};
const never = new Promise<Response>(() => {}) as unknown as Response;

async function publish() {
  await tick(/^Publish the saved question set/, proposal());
}

async function confirm() {
  await press(/^Confirm \d+ steps? on dev$/, proposal());
}

async function finished() {
  await proposal().findByRole("list", { name: "Result" }, { timeout: 55_000 });
}

// The run stops here, with 47 rules on the target.
async function runs() {
  await proposal().findByText(/^47 of 120$/, undefined, { timeout: 55_000 });
}

// The first batches of E16, and then the files of the next one.
// Both come from one build, because the ids of the made-up rules differ in each build.
let whole: ReturnType<typeof landlordFiles> | undefined;
const loadPart = (keeps: (name: string) => boolean) => async () => {
  whole ??= landlordFiles({ large: true, known: true });
  const files = [...(await whole)].filter(([name]) => keeps(name));
  fireEvent.change(proposal().getByLabelText("Bundle files"), { target: { files: files.map(([name, bytes]) => new File([bytes.slice()], name)) } });
};
const isRules = (name: string) => /^rules-[23]/.test(name);

async function onlyLoaded() {
  await tick("Import only these batches", proposal());
}

async function nextBatch() {
  // The result shows before the run gives the panel free.
  await waitFor(() => expectOn(proposal().getByRole("button", { name: "Close this import" })));
  await new Promise((resolve) => setTimeout(resolve, 100));
  await loadPart((name) => name === "manifest.json" || name === "rules-2.json")();
  await press("Yes, load a bundle");
  await proposal().findByText(/1 batch file is not loaded/);
  await onlyLoaded();
}

const expectOn = (control: HTMLElement) => {
  if (control.matches(":disabled") || control.getAttribute("aria-disabled") === "true") throw new Error("The control is off.");
};

const LARGE_RUN = [openImport, loadLarge({ known: true, ratings: true }), review("dev"), createCalderRe, build, publish, readyToConfirm];
const onDev = { environment: "dev" as const, answers: {}, at: "2026-11-25T15:31:00Z" };

const labs = { environment: "labs" as const, answers: target({ resolved: false }) };
const labsLarge = { environment: "labs" as const, answers: largeTarget(), at: "2026-11-25T14:11:00Z" };
const LARGE_BLOCKED = [openImport, loadLarge(), review("labs"), build];

export const IMPORT_BOARDS: Record<string, BoardState> = {
  E07: { environment: "dev", at: "2026-11-25T14:00:00Z", answers: {}, steps: [openImport] },
  E08: { ...labs, at: "2026-11-25T14:01:00Z", steps: [openImport, loadRefused] },
  E09: { ...labs, at: "2026-11-25T14:02:00Z", steps: LOADED },
  E10: { ...labs, at: "2026-11-25T14:04:00Z", steps: REVIEWED },
  E11: { ...labs, at: "2026-11-25T14:05:00Z", steps: [...REVIEWED, insurerChoices] },
  E12: { ...labs, at: "2026-11-25T14:11:00Z", steps: BLOCKED },
  E13: { environment: "dev", at: "2026-11-25T15:20:00Z", answers: target({ resolved: true }), steps: READY },
  E18b: { ...labs, at: "2026-11-25T14:04:00Z", steps: REVIEWED },
  // E18b in dark, and E10 with a bundle of the size of a real one. No artboard shows them.
  E18bDark: { ...labs, like: "E18b", theme: "dark", at: "2026-11-25T14:04:00Z", steps: REVIEWED },
  E10Large: { environment: "labs", answers: largeTarget(), like: "E10", at: "2026-11-25T14:04:00Z", steps: [openImport, loadLarge(), review("labs")] },
  E19b: { ...labs, at: "2026-11-25T14:11:00Z", steps: BLOCKED },
  // The same states with the bundle of the size of a real one, and the states of a run.
  E12Large: { ...labsLarge, like: "E12", steps: LARGE_BLOCKED },
  E19bLarge: { ...labsLarge, like: "E19b", steps: LARGE_BLOCKED },
  E13Large: { ...onDev, target: storing(), like: "E13", steps: LARGE_RUN },
  E14Running: { ...onDev, isLargeRun: true, target: storing(rulesUntil(47, () => never)), like: "E14", steps: [...LARGE_RUN, confirm, runs] },
  E14: { ...onDev, isLargeRun: true, target: storing(), steps: [...LARGE_RUN, confirm, finished] },
  E15: { ...onDev, isLargeRun: true, target: storing(rulesUntil(47, () => json(500, { title: "RuleSaveError: action type id 0 is not valid" }))), steps: [...LARGE_RUN, confirm, finished] },
  E16: {
    ...onDev,
    isLargeRun: true,
    target: storing(),
    steps: [openImport, loadPart((name) => !isRules(name)), onlyLoaded, review("dev"), createCalderRe, build, publish, readyToConfirm, confirm, finished, nextBatch, review("dev"), build, readyToConfirm],
  },
};
