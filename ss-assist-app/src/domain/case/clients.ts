import { boolean, integer, object, readPage, text } from "./read";
import type { ParsedPage } from "./read";

// One item of GET /clients/?search={text} (CL/Models/ClientListItem.cs:6-19). CL is SchemeServe.ClientsApi.
// The names stay in memory. They never go into a log line, browser storage, or a request to the Worker.
export type ClientRow = {
  clientId: number;
  clientRef: string | null;
  name: string | null;
  title: string | null;
  firstname: string | null;
  surname: string | null;
  badClient: boolean;
};

const clientRow = object<ClientRow>({
  clientId: integer,
  clientRef: text,
  name: text,
  title: text,
  firstname: text,
  surname: text,
  badClient: boolean,
});

// Checks one page of GET /clients/?search={text} (CL/Controllers/ClientsController.cs:34-62). It never throws.
export function parseClientPage(json: unknown): ParsedPage<ClientRow> {
  return readPage(json, clientRow, "clientId");
}

// The name fields of one client of GET /clients/{id}. The route is the GetSingle of CrudController
// (BaseApi/Controllers/CrudController.cs:48-73) under the empty route of ClientsController (CL/Controllers/ClientsController.cs:17-18).
// The reply is a Client (CL/Models/Client.cs:11-31, :68-72). Assist reads the id and the name fields only.
// The name stays in React state. It never goes into a Source, the conversation, a log line, or browser storage.
export type CaseClient = {
  clientId: number;
  name: string | null;
  title: string | null;
  firstname: string | null;
  surname: string | null;
};

const NAME_FIELDS = ["name", "title", "firstname", "surname"] as const;

// Checks the reply of GET /clients/{id} for the client clientId. It never throws.
// The id must be the id that Assist asked for. Each name field must be a string or null. An absent name field is null.
// A reply with any other shape gives undefined.
export function parseClient(json: unknown, clientId: number): CaseClient | undefined {
  try {
    if (typeof json !== "object" || json === null || Array.isArray(json)) return undefined;
    const value = json as Record<string, unknown>;
    if (value.clientId !== clientId || !Number.isInteger(clientId)) return undefined;
    const client: CaseClient = { clientId, name: null, title: null, firstname: null, surname: null };
    for (const key of NAME_FIELDS) {
      if (!Object.prototype.hasOwnProperty.call(value, key)) continue;
      const field = value[key];
      if (field !== null && typeof field !== "string") return undefined;
      client[key] = field;
    }
    return client;
  } catch {
    return undefined;
  }
}

// The fields of one client of GET /clients/{id} that Core sets from the Client.* answers of a new quote
// (QA/BLL/CaseRecordCreationService.cs:1130-1236). Slice 5 Task 20 compares them with the proposed client. The reply is
// a Client (CL/Models/Client.cs:11-31, :68-72). dateOfBirth is Core's DateTime text, such as "1980-05-01T00:00:00".
// The values stay in React state. They never go into a Source, the conversation, a log line, or browser storage.
export type ClientDetail = CaseClient & {
  phoneNo: string | null;
  address1: string | null;
  address2: string | null;
  townCity: string | null;
  county: string | null;
  postcode: string | null;
  businessDescription: string | null;
  mobileNumber: string | null;
  dateOfBirth: string | null;
};

const DETAIL_FIELDS = ["phoneNo", "address1", "address2", "townCity", "county", "postcode", "businessDescription", "mobileNumber", "dateOfBirth"] as const;

// Checks the reply of GET /clients/{id} for the client clientId, as parseClient does, and reads the fields of a ClientRow
// too: ClientRef and BadClient (CL/Models/Client.cs:71-72). It is the pick of the ClientId of a quote request (slice 5
// Task 23). An absent clientRef is null, and an absent badClient is false. Another type gives undefined. It never throws.
export function parseClientRow(json: unknown, clientId: number): ClientRow | undefined {
  const base = parseClient(json, clientId);
  if (base === undefined) return undefined;
  const value = json as Record<string, unknown>;
  const clientRef = Object.prototype.hasOwnProperty.call(value, "clientRef") ? value.clientRef : null;
  const badClient = Object.prototype.hasOwnProperty.call(value, "badClient") ? value.badClient : false;
  if (clientRef !== null && typeof clientRef !== "string") return undefined;
  if (typeof badClient !== "boolean") return undefined;
  return { ...base, clientRef, badClient };
}

// Checks the reply of GET /clients/{id} for the client clientId, as parseClient does, and reads the other fields too.
// Each field must be a string or null. An absent field is null. It never throws.
export function parseClientDetail(json: unknown, clientId: number): ClientDetail | undefined {
  const base = parseClient(json, clientId);
  if (base === undefined) return undefined;
  const value = json as Record<string, unknown>;
  const detail: ClientDetail = {
    ...base,
    phoneNo: null,
    address1: null,
    address2: null,
    townCity: null,
    county: null,
    postcode: null,
    businessDescription: null,
    mobileNumber: null,
    dateOfBirth: null,
  };
  for (const key of DETAIL_FIELDS) {
    if (!Object.prototype.hasOwnProperty.call(value, key)) continue;
    const field = value[key];
    if (field !== null && typeof field !== "string") return undefined;
    detail[key] = field;
  }
  return detail;
}
