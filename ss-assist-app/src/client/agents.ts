import type { ApiClient, ApiResult } from "./api";
import { escapeLike } from "./clients";
import { encodeQuery, isId } from "./schemes";

// The agent picker of a new business quote (slice 5 Task 14, spec A2). GET only. Source: ../SchemeServe.Core.
// AG is SchemeServe.AgentsApi.
// - GET /agents (AG/Controllers/AgentsController.cs:16-17 and :32-51, prefix "agents" from
//   SchemeServe.Libs/SchemeServe.Core.Common/RoutePrefixes.cs:22). The query is an AgentQueryOptions
//   (AG/Models/AgentQueryOptions.cs:8-14). Core matches Name or FullTextSearch with LIKE %text% (AG/DAL/AgentsDb.cs:55-59).
//   A master user gets the agents of the master account. Any other user gets only the own account (AgentsDb.cs:63-71).
// - Each item is an AgentListItem (AG/Models/AgentListItem.cs:7-18). AccountId is not sent. AgentId is.
// - GET /agents/{id} (AG/Controllers/AgentsController.cs:55-60): the GetSingle of CrudController
//   (BaseApi/Controllers/CrudController.cs:48-73). Core gives 404 when the agent is not found or not permitted, and 403
//   when the access check fails. The reply is an Agent (AG/Models/Agent.cs:87-97, with AgentBase at :10-45). AgentId is
//   set from AccountId (AG/BLL/AgentTranslationService.cs:23). Name, AccountRef, and BadBroker come from AgentBase.
// The search text and the agent names stay in memory with the caller.

// One page. PageOptions.MAX_SIZE is 100 (Core.Data/DataStructures/PageOptions.cs:25).
export const AGENT_PAGE_SIZE = 100;

export type AgentRow = { agentId: number; name: string; accountRef: string | null; badBroker: boolean };

// more is true when more agents match than the page holds.
export type AgentPage = { agents: AgentRow[]; more: boolean };

// The path of the first page. Blank text asks for every agent that the user may see.
export function agentsPath(text: string): string {
  const search = text.trim();
  const query = search === "" ? "" : `search=${encodeQuery(escapeLike(search))}&`;
  return `/agents/?${query}Size=${AGENT_PAGE_SIZE}&Skip=0`;
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

// The largest value of a C# int.
const MAX_ID = 2_147_483_647;

function toAgent(value: unknown): AgentRow | undefined {
  if (!isObject(value)) return undefined;
  const { agentId, name, accountRef, badBroker } = value;
  if (typeof agentId !== "number" || !Number.isInteger(agentId) || agentId <= 0 || agentId > MAX_ID) return undefined;
  return {
    agentId,
    name: typeof name === "string" ? name : "",
    accountRef: typeof accountRef === "string" ? accountRef : null,
    badBroker: badBroker === true,
  };
}

// The first page of the agents that match. A reply that is not a PagedList, or an item with no agent id, is bad-json.
export async function listAgents(api: ApiClient, text: string): Promise<ApiResult<AgentPage>> {
  const result = await api.get(agentsPath(text));
  if (!result.ok) return result;
  const data = result.data;
  const bad = { ok: false, kind: "bad-json", status: result.status } as const;
  if (!isObject(data) || !Array.isArray(data.items) || typeof data.totalItemCount !== "number") return bad;
  const agents: AgentRow[] = [];
  for (const item of data.items) {
    const agent = toAgent(item);
    if (agent === undefined) return bad;
    agents.push(agent);
  }
  return { ok: true, status: result.status, data: { agents, more: data.totalItemCount > agents.length } };
}

export function agentPath(agentId: number): string {
  return `/agents/${agentId}`;
}

// One agent, for the agent named by a quote request (slice 5 Task 23). A reply that does not parse, or that names
// another agent, is bad-json.
export async function getAgent(api: ApiClient, agentId: number): Promise<ApiResult<AgentRow>> {
  if (!isId(agentId)) return { ok: false, kind: "bad-path" };
  const result = await api.get(agentPath(agentId));
  if (!result.ok) return result;
  const agent = toAgent(result.data);
  return agent !== undefined && agent.agentId === agentId ? { ok: true, status: result.status, data: agent } : { ok: false, kind: "bad-json", status: result.status };
}
