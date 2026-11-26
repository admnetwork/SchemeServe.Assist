import { boolean, integer, object, readPage, text } from "./read";
import type { ParsedPage } from "./read";

// One item of GET /clients?search={text} (CL/Models/ClientListItem.cs:6-19). CL is SchemeServe.ClientsApi.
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

// Checks one page of GET /clients?search={text} (CL/Controllers/ClientsController.cs:34-62). It never throws.
export function parseClientPage(json: unknown): ParsedPage<ClientRow> {
  return readPage(json, clientRow, "clientId");
}
