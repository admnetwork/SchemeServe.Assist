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
