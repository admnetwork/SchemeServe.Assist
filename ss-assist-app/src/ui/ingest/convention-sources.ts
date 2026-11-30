import type { ApiClient } from "../../client/api";
import { getDataLookup, listDataLookups } from "../../client/data-lookups";
import { conventionRowsOfLookup, parseConventionRows, type ConventionRow } from "../../domain/ingest/conventions";
import type { EnvironmentName } from "../../domain/environments";

// Task 9u: where the scheme conventions come from. Each source gives the rows of one scheme, or null when it has none.
// The rows are scheme configuration only. Code checks them against the set before use (checkConventions).

// name and path describe the source for the source row. bad is the count of rows that the source could not read.
export type ConventionRead = { name: string; path: string; rows: ConventionRow[]; bad: number };

export interface ConventionSource {
  rows(env: EnvironmentName, schemeId: number): Promise<ConventionRead | null>;
}

// The local files, ss-assist-app/dev-conventions/<schemeId>.json. A build reads them only when the build-time flag
// VITE_ASSIST_LOCAL_CONVENTIONS is "1", for example from a git-ignored .env.local. Vite replaces the flag with its
// value at build time, so a build without the flag drops the import of the files, and no row is in the bundle.
export const LOCAL_CONVENTIONS_ON = import.meta.env.VITE_ASSIST_LOCAL_CONVENTIONS === "1";

const LOCAL_FILES: Record<string, () => Promise<unknown>> = LOCAL_CONVENTIONS_ON
  ? import.meta.glob<unknown>("../../../dev-conventions/*.json", { import: "default" })
  : {};

const LOCAL_DIRECTORY = "dev-conventions";

// The local file source. A file that does not parse gives no rows.
export function localConventionSource(files: Record<string, () => Promise<unknown>> = LOCAL_FILES): ConventionSource {
  return {
    async rows(_env, schemeId) {
      if (!LOCAL_CONVENTIONS_ON || !Number.isSafeInteger(schemeId) || schemeId <= 0) return null;
      const file = `${schemeId}.json`;
      const key = Object.keys(files).find((path) => path.endsWith(`/${LOCAL_DIRECTORY}/${file}`));
      if (key === undefined) return null;
      const rows = parseConventionRows(await files[key]!());
      const name = `${LOCAL_DIRECTORY}/${file}`;
      return rows === null ? null : { name, path: name, rows, bad: 0 };
    },
  };
}

// The environments where Assist reads the scheme lookup. Empty until Nic switches the lookup on for an environment.
export const LOOKUP_CONVENTION_ENVIRONMENTS: ReadonlySet<EnvironmentName> = new Set<EnvironmentName>();

// A data lookup belongs to the account, not to a scheme (DataLookupsApi/Models/DataLookup.cs:41-42: DataLookupId and
// AccountId, no scheme id). So the name of the lookup names the scheme.
export function lookupConventionName(schemeId: number): string {
  return `AssistConventions ${schemeId}`;
}

// The scheme lookup source: the one data lookup whose name is lookupConventionName, read with GET through the lookup
// reader. The browser makes each call with the person's token. No lookup, more than one, or a failed read gives no rows.
export function lookupConventionSource(api: ApiClient, environments: ReadonlySet<EnvironmentName> = LOOKUP_CONVENTION_ENVIRONMENTS): ConventionSource {
  return {
    async rows(env, schemeId) {
      if (!environments.has(env)) return null;
      const name = lookupConventionName(schemeId);
      const list = await listDataLookups(api);
      if (!list.ok) return null;
      const found = list.data.filter((lookup) => lookup.displayName.trim() === name);
      if (found.length !== 1) return null;
      const id = found[0]!.dataLookupId;
      const read = await getDataLookup(api, id);
      if (!read.ok) return null;
      const { rows, bad } = conventionRowsOfLookup(read.data.rows);
      return { name, path: `/datalookups/${id}`, rows, bad };
    },
  };
}

// The source of a session: the local files when the build flag is on, else the scheme lookup.
export function conventionSourceFor(api: ApiClient): ConventionSource {
  return LOCAL_CONVENTIONS_ON ? localConventionSource() : lookupConventionSource(api);
}
