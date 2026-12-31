import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { parseClientPage } from "../../src/domain/case/clients";
import { SYNTHETIC_CORPUS, readEntry } from "../helpers/corpus";
import { findMock } from "../helpers/mocks";

// The SchemeServe calls that the presentation entry makes after the review opens (first live run, 2026-12-02):
// - the check by itself, POST /quote/{requestId}:validate-all (src/jobs/submission/useIngest.ts);
// - the client search with the client name that the model extracted, GET /clients/?search=... (useQuoteWrite.ts, the
//   search that goes once when the proposal shows). The search term is model output, so the mock has no query and
//   matches any term. It gives no client, so no record read follows and the proposal keeps the new client.

const entry = readEntry(join(SYNTHETIC_CORPUS, "presentation"));
const API = "https://api.dev.schemeserve.com";

describe("the mocks of the presentation entry", () => {
  it("answers the client search for any spelling of the name, with no client", () => {
    for (const term of ["Synthetic%20Widget%20Co%20Ltd", "Synthetic%20Widget%20Co.%20Limited", "x"]) {
      const mock = findMock(entry.mocks, "GET", new URL(`${API}/clients/?search=${term}&Size=100&Skip=0`));
      expect(mock?.name, term).toBe("mocks/clients-search.json");
      const { page, problems } = parseClientPage(mock?.file.data);
      expect(page?.items).toEqual([]);
      expect(page?.totalItemCount).toBe(0);
      expect(problems).toEqual([]);
    }
  });

  it("answers the check by itself with Valid", () => {
    const mock = findMock(entry.mocks, "POST", new URL(`${API}/quote/3f6c1e2a-8b4d-4c7e-9a1f-0d2e4b6c8a10:validate-all`));
    expect(mock?.name).toBe("mocks/quote-validate-all.json");
  });

  it("does not answer a read of one client, which needs a pick by the person", () => {
    expect(findMock(entry.mocks, "GET", new URL(`${API}/clients/990001`))).toBeUndefined();
  });
});
