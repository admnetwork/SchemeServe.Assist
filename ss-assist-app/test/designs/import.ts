import { fireEvent, within } from "@testing-library/dom";
import { json, type FetchHandler } from "../fake-fetch";
import type { BoardState } from "./board";
import { BUNDLE_SCHEME, COLUMNS, landlordBundle, page } from "./scheme";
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
  await press("Create from the source record", within(await proposal().findByRole("listitem", { name: "Insurer Calder Re" })));
}

async function build() {
  await press("Build the proposal", proposal());
  await proposal().findByRole("button", { name: /^Confirm/ });
}

async function readyToConfirm() {
  await proposal().findByText(/^Ready/);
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

const labs = { environment: "labs" as const, answers: target({ resolved: false }) };

export const IMPORT_BOARDS: Record<string, BoardState> = {
  E07: { environment: "dev", at: "2026-11-25T14:00:00Z", answers: {}, steps: [openImport] },
  E09: { ...labs, at: "2026-11-25T14:02:00Z", steps: LOADED },
  E10: { ...labs, at: "2026-11-25T14:04:00Z", steps: REVIEWED },
  E12: { ...labs, at: "2026-11-25T14:11:00Z", steps: BLOCKED },
  E13: { environment: "dev", at: "2026-11-25T15:20:00Z", answers: target({ resolved: true }), steps: READY },
  E18b: { ...labs, at: "2026-11-25T14:04:00Z", steps: REVIEWED },
  E19b: { ...labs, at: "2026-11-25T14:11:00Z", steps: BLOCKED },
};
