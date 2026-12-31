import { describe, expect, it } from "vitest";
import recordPageRaw from "../../test/fixtures/case/record-page.json?raw";
import { boundSession } from "../../test/bound-session";
import { fakeFetch, json, type FetchHandler } from "../../test/fake-fetch";
import { createApiClient } from "./api";
import { listFoundRecords } from "./find-cases";

// Slice 19 Task 30: the case records of a search. Synthetic data only.

function client(handler: FetchHandler) {
  const fake = fakeFetch(handler);
  return { api: createApiClient(boundSession(), { fetch: fake.fetch }), fake };
}

const page = () => JSON.parse(recordPageRaw) as Record<string, unknown>;

describe("listFoundRecords", () => {
  it.each([
    ["Cases", [910002], "Cases=910002"],
    ["CaseRecords", [900003], "CaseRecords=900003"],
    ["Clients", [700001, 700002], "Clients=700001&Clients=700002"],
    ["Agents", [600001, 600002], "Agents=600001&Agents=600002"],
  ] as const)("reads one page with the filter %s, and a key for each id", async (filter, ids, query) => {
    const { api, fake } = client(() => json(200, page()));
    const result = await listFoundRecords(api, filter, ids);
    expect(fake.calls.map(({ url, init }) => [init.method, url])).toEqual([["GET", `https://api.dev.schemeserve.com/cases/caserecords/?${query}&Skip=0&Size=100`]]);
    expect(result).toMatchObject({ ok: true, data: { page: { totalItemCount: 3 } } });
    expect(result.ok && result.data.page.items[0]).toMatchObject({ caseRecordId: 900003, agentId: 600001 });
  });

  // Core gives every record of the site for a filter with no id.
  it("sends no call with no id, with an id that is not valid, or with more ids than one page", async () => {
    const { api, fake } = client(() => json(200, page()));
    for (const ids of [[], [0], [1.5], Array.from({ length: 101 }, (_, index) => index + 1)]) {
      expect(await listFoundRecords(api, "Clients", ids)).toEqual({ ok: false, kind: "bad-path" });
    }
    expect(fake.calls).toEqual([]);
  });

  it("gives a failure, and a reply that is not a page as bad-json", async () => {
    expect(await listFoundRecords(client(() => json(403, {})).api, "Agents", [600001])).toMatchObject({ ok: false, kind: "http", status: 403 });
    expect(await listFoundRecords(client(() => json(200, [])).api, "Agents", [600001])).toMatchObject({ ok: false, kind: "bad-json" });
  });
});
