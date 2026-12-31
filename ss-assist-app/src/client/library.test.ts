import { describe, expect, it } from "vitest";
import { fakeFetch, json, type FetchHandler } from "../../test/fake-fetch";
import { createApiClient, type ApiClient } from "./api";
import { getDocumentTemplates, getEndorsementLibrary, getEndorsementRecords, LIBRARY_PAGE_SIZE, readTemplate, readTemplateFile } from "./library";
import { openSession, StaleSessionError, type Session } from "./session";
import { bindToken } from "./token-access";

const DEV = "https://api.dev.schemeserve.com";
const SCHEME_ID = 900;

function devSession(): Session {
  const state = openSession({ mode: "cookie", environment: "dev", accountId: 7, userId: 42 });
  const identity = state.identity;
  const session: Session = {
    identity,
    current: () => identity,
    assertCurrent: (seen) => {
      if (seen !== identity) throw new StaleSessionError();
    },
    signOut: () => {},
  };
  bindToken(session, () => "t-1");
  return session;
}

// A synthetic library item in the camelCase shape of EndorsementLibsListItem (EndorsementsApi/Models/EndorsementLibs.cs:39-58,
// :124-162). It has a title and a body, which Assist does not keep.
function endorsement(id: number) {
  return {
    endorsementLibId: id,
    schemeId: SCHEME_ID,
    insurerId: 0,
    title: `Synthetic endorsement ${id}`,
    body: "<p>Synthetic body</p>",
    type: "Conditions",
    identifier: `SYN${id}A`,
    orderByField: id,
    masterAccountId: 7,
  };
}

// A synthetic template in the camelCase shape of DocumentTemplateListItem (DocumentTemplatesApi/Models/DocumentTemplateListItem.cs:9-53).
function template(id: number) {
  return { documentTemplateId: id, type: "Docx", name: `Synthetic document ${id}`, schemeId: SCHEME_ID, insurerId: 41, history: 1 };
}

function range<T>(from: number, count: number, make: (id: number) => T): T[] {
  return Array.from({ length: count }, (_value, index) => make(from + index));
}

// A PagedList in the shape that Core sends. PagedList.cs:15-20.
function page(skip: number, list: unknown[], totalItemCount: number) {
  return { skip, size: LIBRARY_PAGE_SIZE, sortBy: null, sortDirection: "ASC", totalItemCount, items: list };
}

function query(url: string, name: string): string | null {
  return new URL(url).searchParams.get(name);
}

// The client, and a guard that fails the test if any method other than get is used.
function client(handler: FetchHandler) {
  const fake = fakeFetch(handler);
  const real = createApiClient(devSession(), { fetch: fake.fetch });
  const refuse = () => {
    throw new Error("only GET is allowed");
  };
  const api: ApiClient = { get: real.get, post: refuse, put: refuse, patch: refuse, delete: refuse };
  return { api, fake };
}

// A list of the given items that Core serves page by page, with the given total.
function served(all: unknown[], total = all.length): FetchHandler {
  return (url) => {
    const skip = Number(query(url, "Skip"));
    return json(200, page(skip, all.slice(skip, skip + LIBRARY_PAGE_SIZE), total));
  };
}

describe("getEndorsementLibrary", () => {
  it("walks three pages with GET, filtered by the scheme and sorted by id, and keeps the identifier and the insurer", async () => {
    const { api, fake } = client(served(range(1, 250, endorsement)));
    const result = await getEndorsementLibrary(api, SCHEME_ID);
    if (!result.ok) throw new Error("The library does not load.");
    expect(result.data.reported).toBe(250);
    expect(result.data.items).toHaveLength(250);
    expect(result.data.items[0]).toEqual({ endorsementLibId: 1, identifier: "SYN1A", insurerId: 0 });
    expect(result.data.items[249]).toEqual({ endorsementLibId: 250, identifier: "SYN250A", insurerId: 0 });
    expect(fake.calls.map((call) => Number(query(call.url, "Skip")))).toEqual([0, 100, 200]);
    for (const call of fake.calls) {
      expect(call.init.method).toBe("GET");
      expect(new URL(call.url).pathname).toBe("/endorsements/");
      expect(query(call.url, "Schemes")).toBe(String(SCHEME_ID));
      expect(query(call.url, "Size")).toBe(String(LIBRARY_PAGE_SIZE));
      expect(query(call.url, "SortBy")).toBe("EndorsementLibId");
      expect(query(call.url, "SortDirection")).toBe("ASC");
    }
  });

  it("reports the count that Core gave when the pages hold fewer items", async () => {
    // Core reports 250, but the list ends after 230 items.
    const { api, fake } = client(served(range(1, 230, endorsement), 250));
    const result = await getEndorsementLibrary(api, SCHEME_ID);
    if (!result.ok) throw new Error("The library does not load.");
    expect(result.data.items).toHaveLength(230);
    expect(result.data.reported).toBe(250);
    expect(fake.calls).toHaveLength(3);
  });

  it("does not keep an item that it cannot read, so the count shows the difference", async () => {
    const all: unknown[] = range(1, 5, endorsement);
    all[2] = { endorsementLibId: "three" };
    const { api } = client(served(all));
    const result = await getEndorsementLibrary(api, SCHEME_ID);
    if (!result.ok) throw new Error("The library does not load.");
    expect(result.data.items.map((item) => item.endorsementLibId)).toEqual([1, 2, 4, 5]);
    expect(result.data.reported).toBe(5);
  });

  it("keeps an id that comes twice only once, so the count shows the difference", async () => {
    const all = [...range(1, 100, endorsement), endorsement(100), ...range(101, 49, endorsement)];
    const { api } = client(served(all));
    const result = await getEndorsementLibrary(api, SCHEME_ID);
    if (!result.ok) throw new Error("The library does not load.");
    expect(result.data.items).toHaveLength(149);
    expect(result.data.reported).toBe(150);
  });

  it("gives the failure of a page and keeps no item", async () => {
    const all = range(1, 250, endorsement);
    const { api } = client((url) => (query(url, "Skip") === "100" ? json(500, {}) : served(all)(url, {})));
    expect(await getEndorsementLibrary(api, SCHEME_ID)).toEqual({ ok: false, kind: "http", status: 500 });
  });

  it("gives bad-json for an answer that is not a page", async () => {
    const { api } = client(() => json(200, [endorsement(1)]));
    expect(await getEndorsementLibrary(api, SCHEME_ID)).toEqual({ ok: false, kind: "bad-json", status: 200 });
  });

  it("sends no request for a scheme id that is not a whole number", async () => {
    const { api, fake } = client(served([]));
    expect(await getEndorsementLibrary(api, 1.5)).toEqual({ ok: false, kind: "bad-path" });
    expect(fake.calls).toHaveLength(0);
  });

  it("stops between two pages when the read is no longer current, and keeps no item", async () => {
    let current = true;
    const all = range(1, 250, endorsement);
    const { api, fake } = client((url) => {
      current = false;
      return served(all)(url, {});
    });
    expect(await getEndorsementLibrary(api, SCHEME_ID, () => current)).toEqual({ ok: false, kind: "dropped" });
    expect(fake.calls).toHaveLength(1);
  });

  it("reads an empty library with one request", async () => {
    const { api, fake } = client(served([]));
    expect(await getEndorsementLibrary(api, SCHEME_ID)).toEqual({ ok: true, status: 200, data: { items: [], reported: 0 } });
    expect(fake.calls).toHaveLength(1);
  });
});

describe("getDocumentTemplates", () => {
  it("walks three pages with GET, filtered by the scheme and sorted by id, and keeps the name and the insurer", async () => {
    const { api, fake } = client(served(range(1, 201, template)));
    const result = await getDocumentTemplates(api, SCHEME_ID);
    if (!result.ok) throw new Error("The templates do not load.");
    expect(result.data.reported).toBe(201);
    expect(result.data.items).toHaveLength(201);
    expect(result.data.items[200]).toEqual({ documentTemplateId: 201, name: "Synthetic document 201", insurerId: 41 });
    expect(fake.calls.map((call) => Number(query(call.url, "Skip")))).toEqual([0, 100, 200]);
    for (const call of fake.calls) {
      expect(new URL(call.url).pathname).toBe("/documenttemplates/");
      expect(query(call.url, "Schemes")).toBe(String(SCHEME_ID));
      expect(query(call.url, "SortBy")).toBe("DocumentTemplateId");
      expect(query(call.url, "SortDirection")).toBe("ASC");
    }
  });

  it("reports the count that Core gave when the pages hold more items than the first total", async () => {
    // The first page reports 150, a later page reports 160: the list grew during the read.
    const all = range(1, 160, template);
    const { api } = client((url) => {
      const skip = Number(query(url, "Skip"));
      return json(200, page(skip, all.slice(skip, skip + LIBRARY_PAGE_SIZE), skip === 0 ? 150 : 160));
    });
    const result = await getDocumentTemplates(api, SCHEME_ID);
    if (!result.ok) throw new Error("The templates do not load.");
    expect(result.data.items).toHaveLength(160);
    expect(result.data.reported).toBe(160);
  });

  it("keeps a template with a null name, so the count stays whole", async () => {
    const { api } = client(served([{ ...template(1), name: null }]));
    const result = await getDocumentTemplates(api, SCHEME_ID);
    if (!result.ok) throw new Error("The templates do not load.");
    expect(result.data.items).toEqual([{ documentTemplateId: 1, name: null, insurerId: 41 }]);
  });
});

describe("getEndorsementRecords", () => {
  it("walks every page and keeps each whole record for the export", async () => {
    const all = range(1, 150, endorsement);
    const { api, fake } = client(served(all));
    const result = await getEndorsementRecords(api, SCHEME_ID);
    if (!result.ok) throw new Error("expected the records");
    expect(result.data.items).toHaveLength(150);
    expect(result.data.items[0]).toEqual(endorsement(1));
    expect(result.data.reported).toBe(150);
    expect(fake.calls.map((call) => query(call.url, "Schemes"))).toEqual([String(SCHEME_ID), String(SCHEME_ID)]);
    expect(fake.calls.map((call) => query(call.url, "SortBy"))).toEqual(["EndorsementLibId", "EndorsementLibId"]);
  });

  it("leaves out an item with no id, so the count shows the difference", async () => {
    const { api } = client(served([endorsement(1), { title: "no id" }]));
    const result = await getEndorsementRecords(api, SCHEME_ID);
    if (!result.ok) throw new Error("expected the records");
    expect(result.data.items).toHaveLength(1);
    expect(result.data.reported).toBe(2);
  });
});

// Template export, slice 7 Task 13. The record comes from GET /documenttemplates/{id} with the session. Its fileUrl is
// a signed link to the archive container of the environment's storage account
// (DocumentTemplatesApi/DAL/DocumentTemplateData.cs:81-85). Assist fetches the link bare. Synthetic data only.
describe("readTemplate", () => {
  const DEV_FILES = "https://schemeservedevuk.blob.core.windows.net";
  const LINK = `${DEV_FILES}/archive/7/documenttemplate_id_8401_2.docx?sv=1&sig=synthetic`;
  const BYTES = new Uint8Array([80, 75, 3, 4, 0, 255]);

  function record(id = 8401, fields: Record<string, unknown> = {}) {
    return { documentTemplateId: id, schemeId: SCHEME_ID, insurerId: 0, name: "Synth schedule", type: "DOCX", fileExtension: "docx", fileUrl: LINK, history: 2, ...fields };
  }

  // The API answers the record. Storage answers the file.
  function routes(answer: { record?: () => Response; file?: () => Response | Promise<Response> } = {}) {
    const fake = fakeFetch((url) => {
      if (url.startsWith(`${DEV_FILES}/`)) return answer.file ? answer.file() : new Response(BYTES, { status: 200 });
      return answer.record ? answer.record() : json(200, record());
    });
    const real = createApiClient(devSession(), { fetch: fake.fetch });
    return { api: real, fake };
  }

  it("reads the record with the session, then the file from the signed link with no token, no cookie, and no redirect", async () => {
    const { api, fake } = routes();
    const result = await readTemplate(api, fake.fetch, 8401, "dev");
    // The signed link does not stay in the record.
    const { fileUrl: _link, ...kept } = record();
    expect(result).toEqual({ ok: true, data: { documentTemplateId: 8401, record: kept, file: { fileExtension: "docx", bytes: BYTES } } });
    expect(JSON.stringify(result)).not.toContain("sig=");
    expect(fake.calls.map((call) => call.url)).toEqual([`${DEV}/documenttemplates/8401`, LINK]);
    const file = fake.calls[1];
    expect(file.init.method).toBe("GET");
    expect(file.init.credentials).toBe("omit");
    expect(file.init.redirect).toBe("error");
    expect(file.init.referrerPolicy).toBe("no-referrer");
    expect(new Headers(file.init.headers).get("Authorization")).toBeNull();
  });

  it("gives bad-link, and reads no file, for a link to the storage account of another environment", async () => {
    const { api, fake } = routes();
    expect(await readTemplate(api, fake.fetch, 8401, "labs")).toEqual({ ok: true, data: "bad-link" });
    expect(fake.calls).toHaveLength(1);
  });

  it("gives not-found for a 404 and forbidden for a 403 on the record, and reads no file", async () => {
    const missing = routes({ record: () => json(404, { error: "synthetic" }) });
    expect(await readTemplate(missing.api, missing.fake.fetch, 8401, "dev")).toEqual({ ok: true, data: "not-found" });
    const refused = routes({ record: () => json(403, { error: "synthetic" }) });
    expect(await readTemplate(refused.api, refused.fake.fetch, 8401, "dev")).toEqual({ ok: true, data: "forbidden" });
    expect(refused.fake.calls).toHaveLength(1);
  });

  it("gives no-file when the record has no file link, and unreadable for a record of another id or with no extension", async () => {
    const noLink = routes({ record: () => json(200, record(8401, { fileUrl: null })) });
    expect(await readTemplate(noLink.api, noLink.fake.fetch, 8401, "dev")).toEqual({ ok: true, data: "no-file" });
    const other = routes({ record: () => json(200, record(8499)) });
    expect(await readTemplate(other.api, other.fake.fetch, 8401, "dev")).toEqual({ ok: true, data: "unreadable" });
    const noExtension = routes({ record: () => json(200, record(8401, { fileExtension: null })) });
    expect(await readTemplate(noExtension.api, noExtension.fake.fetch, 8401, "dev")).toEqual({ ok: true, data: "unreadable" });
    expect([...noLink.fake.calls, ...other.fake.calls, ...noExtension.fake.calls].some((call) => call.url.includes("blob"))).toBe(false);
  });

  it("gives file-unreadable when storage refuses the file or the fetch fails", async () => {
    const refused = routes({ file: () => new Response("synthetic", { status: 403 }) });
    expect(await readTemplate(refused.api, refused.fake.fetch, 8401, "dev")).toEqual({ ok: true, data: "file-unreadable" });
    const failed = routes({
      file: () => {
        throw new TypeError("Failed to fetch");
      },
    });
    expect(await readTemplate(failed.api, failed.fake.fetch, 8401, "dev")).toEqual({ ok: true, data: "file-unreadable" });
  });

  it("gives other failures of the record read to the caller", async () => {
    const broken = routes({ record: () => json(500, { error: "synthetic" }) });
    const result = await readTemplate(broken.api, broken.fake.fetch, 8401, "dev");
    expect(result).toMatchObject({ ok: false, kind: "http", status: 500 });
  });

  it("stops before the file when the read is no longer current", async () => {
    const { api, fake } = routes();
    // The read is current until the record arrives.
    const result = await readTemplate(api, fake.fetch, 8401, "dev", () => fake.calls.length === 0);
    expect(result).toEqual({ ok: false, kind: "stopped" });
    expect(fake.calls).toHaveLength(1);
  });

  it("sends no request for a template id that is not a whole number", async () => {
    const { api, fake } = routes();
    expect(await readTemplate(api, fake.fetch, 0, "dev")).toEqual({ ok: false, kind: "bad-path" });
    expect(fake.calls).toEqual([]);
  });
});

describe("readTemplateFile", () => {
  const LIVE_FILE = "https://schemeservelive.blob.core.windows.net/archive/7/documenttemplate_id_8401_2.docx?sig=synthetic";

  it("accepts only the archive of the storage account of the environment, from Core's settings", async () => {
    const fake = fakeFetch(() => new Response(new Uint8Array([9, 8, 7]), { status: 200 }));
    expect(await readTemplateFile(fake.fetch, "https://schemeservedevuk.blob.core.windows.net/archive/a.docx", "dev")).toMatchObject({ ok: true });
    expect(await readTemplateFile(fake.fetch, "https://schemeservebetauk.blob.core.windows.net/archive/a.docx", "beta")).toMatchObject({ ok: true });
    expect(await readTemplateFile(fake.fetch, LIVE_FILE, "labs")).toMatchObject({ ok: true });
    expect(await readTemplateFile(fake.fetch, LIVE_FILE, "live")).toEqual({ ok: true, bytes: new Uint8Array([9, 8, 7]) });
  });

  it("refuses every other link before any request", async () => {
    const fake = fakeFetch(() => new Response(new Uint8Array([1]), { status: 200 }));
    const refused = [
      // Another storage account on blob.core.windows.net.
      "https://synthstore.blob.core.windows.net/archive/a.docx",
      // The account of another environment.
      "https://schemeservedevuk.blob.core.windows.net/archive/a.docx",
      "https://schemeservebetauk.blob.core.windows.net/archive/a.docx",
      "http://schemeservelive.blob.core.windows.net/archive/a.docx",
      "https://schemeservelive.blob.core.windows.net.example.com/archive/a.docx",
      // A trailing dot.
      "https://schemeservelive.blob.core.windows.net./archive/a.docx",
      // Userinfo that hides the real host.
      "https://schemeservelive.blob.core.windows.net@example.com/archive/a.docx",
      "https://user:secret@schemeservelive.blob.core.windows.net/archive/a.docx",
      "https://schemeservelive.blob.core.windows.net:8443/archive/a.docx",
      // An IP literal.
      "https://20.38.110.1/archive/a.docx",
      "https://[::1]/archive/a.docx",
      // Another container, also by a dot segment.
      "https://schemeservelive.blob.core.windows.net/medialib/a.png",
      "https://schemeservelive.blob.core.windows.net/archive/../medialib/a.png",
      "https://schemeservelive.blob.core.windows.net/archive",
      "https://example.com/a.docx?x=.blob.core.windows.net",
      "not a link",
      42,
      null,
    ];
    for (const link of refused) expect(await readTemplateFile(fake.fetch, link, "live"), String(link)).toEqual({ ok: false, kind: "bad-link" });
    expect(fake.calls).toEqual([]);
  });

  it("gives the signal to the file read only when the caller has one", async () => {
    const fake = fakeFetch(() => new Response(new Uint8Array([1]), { status: 200 }));
    const { signal } = new AbortController();
    await readTemplateFile(fake.fetch, LIVE_FILE, "live", signal);
    await readTemplateFile(fake.fetch, LIVE_FILE, "live");
    expect(fake.calls.map(({ init }) => init.signal)).toEqual([signal, undefined]);
  });

  it("gives the status of a failed answer, and never the link", async () => {
    const fake = fakeFetch(() => new Response("synthetic", { status: 404 }));
    const result = await readTemplateFile(fake.fetch, LIVE_FILE, "live");
    expect(result).toEqual({ ok: false, kind: "http", status: 404 });
    expect(JSON.stringify(result)).not.toContain("sig=");
  });
});
