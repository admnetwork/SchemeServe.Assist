import { json } from "./fake-fetch";

// The answers of SchemeServe for "Open or find" (slice 19 Task 30). Each name and id is made up.

export const listOf = (items: readonly unknown[], total = items.length) => ({ skip: 0, size: 100, sortBy: null, sortDirection: "DESC", totalItemCount: total, items });

export const foundRecord = (caseRecordId: number, caseId: number, more: Record<string, unknown> = {}) => ({
  caseRecordId, caseId, clientId: 71, schemeId: 12, agentId: 61, referred: false, status: "Quotation", type: "First Premium", inceptionDate: "2030-02-01T00:00:00", expiryDate: "2031-01-31T00:00:00", createdDate: "2030-01-15T10:00:00", totalPremium: 1033, caseRecordRiskGroups: null, tags: null, ...more,
});

export const foundClient = (clientId: number, name: string) => ({ clientId, agentId: 61, masterAccountId: 7, clientRef: `CL-${clientId}`, name, title: "", firstname: "", surname: "", badClient: false });

export const foundAgent = (agentId: number, name: string) => ({ agentId, name, accountRef: `AG-${agentId}`, badBroker: false });

// The routes of the search, with no match. A test replaces the routes that it needs.
export const NOTHING_FOUND = {
  "GET /schemes/": () => json(200, listOf([])),
  "GET /clients/": () => json(200, listOf([])),
  "GET /agents/": () => json(200, listOf([])),
  "GET /cases/caserecords/": () => json(200, listOf([])),
};
