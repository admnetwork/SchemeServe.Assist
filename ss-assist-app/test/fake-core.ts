import { createApiClient } from "../src/client/api";
import { openCookieSession } from "../src/client/cookie-session";
import type { Session } from "../src/client/session";
import { fakeAccessToken, fakeFetch, json, type FetchHandler } from "./fake-fetch";
import { COLUMNS, OFFSET } from "./import-plan";

// A fake Core for the import tests. It holds the target of test/import-plan.ts, stores each write, and gives each new record
// an id far from every source id. Every value is synthetic.

export type Row = Record<string, unknown>;
export type Failure = (method: string, path: string, body: Row | undefined) => Response | undefined;

function makeSession() {
  const opened = openCookieSession({ cookie: `ss_access=${fakeAccessToken()}`, hostname: "acme.dev.schemeserve.com" });
  if (!opened.ok) throw new Error("no session");
  return opened.session;
}

// The two ids of an upload in the fake, as Guids. A counter makes each one new.
export function guid(n: number): string {
  return `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
}

// The extension that Core gives each template type (DocumentTemplateTranslationService.cs:93-100).
const TYPE_EXTENSION: Record<string, string> = { PDF: "pdf", DOC: "doc", DOCX: "docx", QSD: "qsd" };

// A fake Core with the target of the fixture: insurers 1007 and 1050, lookups 1003 and 1099.
// onUnknown gets each request with a route that the fake does not have. A record that is not there is a 404 and no unknown route.
export function fakeCore(fail: Failure = () => undefined, { now = () => 0, session = makeSession(), onUnknown = () => {} }: { now?: () => number; session?: Session; onUnknown?: (method: string, path: string) => void } = {}) {
  const insurers = new Map<number, Row>([
    [7 + OFFSET, { insurerId: 7 + OFFSET, name: "Synth Insurer" }],
    [50 + OFFSET, { insurerId: 50 + OFFSET, name: "Other Re" }],
  ]);
  const schemes = new Map<number, Row>();
  const lookups = new Map<number, Row>([
    [3 + OFFSET, { dataLookupId: 3 + OFFSET, displayName: "Synth Postcodes", columns: COLUMNS, rows: [] }],
    [99 + OFFSET, { dataLookupId: 99 + OFFSET, displayName: "Synth Other", columns: COLUMNS, rows: [] }],
  ]);
  const endorsements = new Map<number, Row>();
  const ratings = new Map<number, Row>();
  // The rules, as Core reads them again: each condition and action with its own id and its type name.
  const rules = new Map<number, Row>();
  // Changes the rule that Core stores, to test the read-back.
  const ruleStore: { change?: (rule: Row) => Row } = {};
  const ruleRecord = (body: Row, id: number): Row => {
    const record: Row = {
      ...body,
      ruleId: id,
      masterAccountId: 4471,
      conditions: ((body.conditions as Row[] | undefined) ?? []).map((item, at) => ({ ...item, conditionId: id * 10 + at, conditionTypeName: "Synth Type" })),
      actions: ((body.actions as Row[] | undefined) ?? []).map((item, at) => ({ ...item, actionId: id * 10 + at, actionTypeName: "Synth Type" })),
    };
    return ruleStore.change ? ruleStore.change(record) : record;
  };
  // The templates, each with its file name when a file is attached. The file name is never a signed link here.
  const templates = new Map<number, Row>();
  // The uploads by message id: the file-name header and the bytes.
  const uploads = new Map<string, { name: string; bytes: Uint8Array }>();
  // The saved and the published question set of each scheme, and the risk group records. The save writes the file
  // only. Publish creates a risk group record for each new name and deletes the others but Main
  // (QuestionSetsApi/DAL/QuestionSetsData.cs:123-131, :467-500, :520-531).
  const savedSets = new Map<number, Row>();
  const publishedSets = new Map<number, Row>();
  const riskGroupRecords: Row[] = [];
  // Changes the set that the save gives back, to test the read-back.
  const saveRead: { change?: (set: Row) => Row } = {};
  let next = 70001;
  let uploadCount = 0;
  const posts: { path: string; body: Row; at: number }[] = [];
  const page = (items: Row[]) => json(200, { skip: 0, size: 100, totalItemCount: items.length, items });
  const fake = fakeFetch(async (url, init) => {
    const { pathname, searchParams } = new URL(url);
    const method = init.method ?? "GET";
    const raw = init.body instanceof Blob ? init.body : undefined;
    const body = init.body === undefined ? undefined : raw ? { fileName: new Headers(init.headers).get("file-name"), size: raw.size } : (JSON.parse(String(init.body)) as Row);
    const unknown = () => {
      onUnknown(method, pathname);
      return json(404, {});
    };
    const failed = fail(method, pathname, body);
    if (method === "POST" && body) posts.push({ path: pathname, body, at: now() });
    if (failed) return failed;
    let found: RegExpExecArray | null;
    if (method === "POST" && pathname === "/fileuploads/upload" && raw) {
      uploadCount += 1;
      const ids = { correlationId: guid(uploadCount), messageId: guid(500 + uploadCount) };
      uploads.set(ids.messageId, { name: String(body?.fileName), bytes: new Uint8Array(await raw.arrayBuffer()) });
      return json(202, { ...ids, correlationUri: "https://api.dev.schemeserve.com/logs/status/x", messageUri: "https://api.dev.schemeserve.com/logs/status/x/y" });
    }
    if (method === "POST" && (found = /^\/documenttemplates\/(\d+):uploaddocument$/.exec(pathname))) {
      const template = templates.get(Number(found[1]));
      if (!template) return json(404, {});
      const upload = uploads.get(String(body?.fileUploadMessageId));
      if (!upload) return json(404, {});
      if (!upload.name.endsWith(`.${String(template.fileExtension)}`)) return json(400, { title: "Invalid file upload for Document ID", status: 400 });
      const history = Number(template.history) + 1;
      templates.set(template.documentTemplateId as number, { ...template, history, file: upload.bytes });
      return json(202, { status: "Complete" });
    }
    // A set as Core reads it: the risk-group ids come from the records with the same name, else 0 (SER:146-178).
    const setRead = (schemeId: number, set: Row, questionSetId: number) => ({
      schemeId,
      questionSetId,
      ...set,
      riskGroups: ((set.riskGroups as Row[] | undefined) ?? []).map((group) => ({
        ...group,
        id: (riskGroupRecords.find((record) => record.schemeId === schemeId && record.name === group.name)?.riskGroupId as number | undefined) ?? 0,
      })),
    });
    if (method === "POST" && (found = /^\/questionsets\/scheme\/(\d+)\/$/.exec(pathname)) && body) {
      const schemeId = Number(found[1]);
      savedSets.set(schemeId, structuredClone(body));
      const read = setRead(schemeId, body, 0);
      return json(200, saveRead.change ? saveRead.change(read) : read);
    }
    if (method === "POST" && (found = /^\/questionsets\/scheme\/(\d+):publish$/.exec(pathname))) {
      const schemeId = Number(found[1]);
      const set = savedSets.get(schemeId);
      if (!set) return json(404, {});
      const names = ((set.riskGroups as Row[] | undefined) ?? []).map((group) => String(group.name));
      for (const name of names) {
        if (!riskGroupRecords.some((record) => record.schemeId === schemeId && record.name === name)) riskGroupRecords.push({ riskGroupId: next++, schemeId, name, defaultInsurer: 0 });
      }
      for (let at = riskGroupRecords.length - 1; at >= 0; at--) {
        const record = riskGroupRecords[at];
        if (record.schemeId === schemeId && record.name !== "Main" && !names.includes(String(record.name))) riskGroupRecords.splice(at, 1);
      }
      const questionSetId = next++;
      publishedSets.set(schemeId, { set: structuredClone(set), questionSetId });
      return json(200, setRead(schemeId, set, questionSetId));
    }
    if (method === "GET" && (found = /^\/questionsets\/scheme\/(\d+)\/(saved|published)$/.exec(pathname))) {
      const schemeId = Number(found[1]);
      if (found[2] === "saved") {
        const set = savedSets.get(schemeId);
        return set ? json(200, setRead(schemeId, set, 0)) : json(404, {});
      }
      const published = publishedSets.get(schemeId);
      return published ? json(200, setRead(schemeId, published.set as Row, published.questionSetId as number)) : json(404, {});
    }
    if (method === "GET" && (found = /^\/riskgroups\/scheme\/(\d+)$/.exec(pathname))) {
      return json(200, riskGroupRecords.filter((record) => record.schemeId === Number(found?.[1])));
    }
    const one = (store: Map<number, Row>, id: string) => {
      const record = store.get(Number(id));
      return record ? json(200, record) : json(404, {});
    };
    let match: RegExpExecArray | null;
    if (method === "POST") {
      const id = next++;
      if (!body) return json(400, {});
      // A new rating takes the place of the newest live rating of its scheme, insurer, and risk group (RatingsApi/BLL/RatingsService.cs:31-60).
      if (pathname === "/ratings/") {
        const old = [...ratings.values()].filter((one) => ["schemeId", "insurerId", "riskGroupId"].every((name) => one[name] === body[name])).at(-1);
        if (old) ratings.delete(old.ratingId as number);
        const tables = ((body.tables as Row[] | undefined) ?? []).map((table, runIndex) => ({ ...table, runIndex }));
        ratings.set(id, { ...body, tables, ratingId: id, isMainRiskGroup: body.riskGroupId === 0 });
        return json(200, ratings.get(id));
      }
      if (pathname === "/insurers/") insurers.set(id, { ...body, insurerId: id });
      else if (pathname === "/schemes/") schemes.set(id, { ...body, schemeId: id, accountId: 4471 });
      else if (pathname === "/datalookups/") lookups.set(id, { ...body, dataLookupId: id });
      else if (pathname === "/endorsements/") endorsements.set(id, { ...body, endorsementLibId: id });
      else if (pathname === "/documenttemplates/") templates.set(id, { ...body, documentTemplateId: id, fileExtension: TYPE_EXTENSION[String(body.type)], history: 0, masterAccountId: 4471 });
      else if (pathname === "/rules/") rules.set(id, ruleRecord(body, id));
      else return unknown();
      const store = { "/insurers/": insurers, "/schemes/": schemes, "/datalookups/": lookups, "/endorsements/": endorsements, "/documenttemplates/": templates, "/rules/": rules }[pathname];
      return json(200, store?.get(id));
    }
    if ((match = /^\/insurers\/(\d+)$/.exec(pathname))) return one(insurers, match[1]);
    if ((match = /^\/schemes\/(\d+)$/.exec(pathname))) return one(schemes, match[1]);
    if ((match = /^\/endorsements\/(\d+)$/.exec(pathname))) return one(endorsements, match[1]);
    if ((match = /^\/rules\/(\d+)$/.exec(pathname))) return one(rules, match[1]);
    if ((match = /^\/ratings\/(\d+)$/.exec(pathname))) return one(ratings, match[1]);
    // GET /ratings?schemes={id}: one item for the scheme, with its ratings by record type (src/domain/bundle/rating-lookups.ts).
    if (pathname === "/ratings/") {
      const schemeId = Number(searchParams.get("schemes"));
      const own = [...ratings.values()].filter((item) => item.schemeId === schemeId);
      const recordTypes: Record<string, { main: Row[]; riskGroups: Record<string, Row[]> }> = {};
      for (const { ratingId, insurerId, riskGroupId, recordType, effectiveFromDate, effectiveToDate } of own) {
        // The body has "First Premium", and the list has the name of the type with no space.
        const ofType = (recordTypes[String(recordType).replaceAll(" ", "")] ??= { main: [], riskGroups: {} });
        const list = riskGroupId ? (ofType.riskGroups[String(riskGroupId)] ??= []) : ofType.main;
        list.push({ ratingId, insurerId, effectiveFromDate, effectiveToDate });
      }
      return page(own.length === 0 ? [] : [{ schemeId, recordTypes }]);
    }
    // GET /rules?Schemes={id}: every rule of the scheme in one bare list (src/client/rules.ts).
    if (pathname === "/rules/") return json(200, [...rules.values()].filter((item) => item.schemeId === Number(searchParams.get("Schemes"))));
    if ((match = /^\/documenttemplates\/(\d+)$/.exec(pathname))) {
      const record = templates.get(Number(match[1]));
      if (!record) return json(404, {});
      const { file, ...rest } = record;
      return json(200, { ...rest, ...(file ? { fileUrl: `https://schemeservedevuk.blob.core.windows.net/archive/t_${String(record.history)}.pdf?sig=synthetic` } : {}) });
    }
    if (pathname === "/documenttemplates/") {
      const scheme = Number(searchParams.get("Schemes"));
      return page([...templates.values()].filter((item) => item.schemeId === scheme).map(({ documentTemplateId, name, insurerId, type }) => ({ documentTemplateId, name, insurerId, type })));
    }
    if ((match = /^\/datalookups\/(\d+)$/.exec(pathname))) {
      const record = lookups.get(Number(match[1]));
      if (!record) return json(404, {});
      const rows = record.rows as unknown[];
      const size = Number(searchParams.get("Size") ?? rows.length);
      return json(200, { ...record, rows: rows.slice(0, size), ...(rows.length > 0 ? { rowCount: rows.length } : {}) });
    }
    if (pathname === "/insurers/") return page([...insurers.values()].map(({ insurerId, name }) => ({ insurerId, name })));
    if (pathname === "/schemes/") {
      const search = (searchParams.get("Search") ?? "").toLowerCase();
      return page([...schemes.values()].filter((item) => String(item.name).toLowerCase().includes(search)).map(({ schemeId, name }) => ({ schemeId, name })));
    }
    if (pathname === "/datalookups/") {
      const search = (searchParams.get("search") ?? "").toLowerCase();
      return page([...lookups.values()].filter((item) => String(item.displayName).toLowerCase().includes(search)).map(({ dataLookupId, displayName }) => ({ dataLookupId, displayName })));
    }
    if (pathname === "/endorsements/") {
      const scheme = Number(searchParams.get("Schemes"));
      return page([...endorsements.values()].filter((item) => item.schemeId === scheme));
    }
    return unknown();
  });
  const api = createApiClient(session, { fetch: fake.fetch });
  return { api, fake, posts, insurers, schemes, lookups, endorsements, ratings, templates, uploads, session, savedSets, publishedSets, riskGroupRecords, saveRead, rules, ruleRecord, ruleStore };
}

// The fake Core with the account id in its reads of a scheme and of a set, as Core gives them.
export function pathCore(accountId: number, options: Parameters<typeof fakeCore>[1] = {}) {
  const core = fakeCore(undefined, options);
  const answer: FetchHandler = async (url, init) => {
    const { pathname } = new URL(url);
    const response = await core.fake.fetch(url, init);
    return (pathname.endsWith("/saved") || (init.method !== "POST" && /^\/schemes\/\d+$/.test(pathname))) && response.ok ? json(200, { ...((await response.json()) as object), masterAccountId: accountId }) : response;
  };
  return { ...core, answer };
}
