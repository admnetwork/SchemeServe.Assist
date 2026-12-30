import { fireEvent, within } from "@testing-library/dom";
import { json, type FetchHandler } from "../fake-fetch";
import type { BoardState } from "./board";
import { BUNDLE_SCHEME, COLUMNS, landlordBundle, landlordFiles, page } from "./scheme";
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

async function loadLarge() {
  fireEvent.change(proposal().getByLabelText("Bundle files"), { target: { files: [await landlordBundle({ large: true })] } });
  await proposal().findByRole("heading", { name: `Bundle of ${BUNDLE_SCHEME}` });
}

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

const labs = { environment: "labs" as const, answers: target({ resolved: false }) };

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
  E10Large: { environment: "labs", answers: largeTarget(), like: "E10", at: "2026-11-25T14:04:00Z", steps: [openImport, loadLarge, review("labs")] },
  E19b: { ...labs, at: "2026-11-25T14:11:00Z", steps: BLOCKED },
};
