import { describe, expect, it } from "vitest";
import { fakeFetch, json, type FetchHandler } from "../../test/fake-fetch";
import { AGENT_PAGE_SIZE, agentsPath, listAgents } from "./agents";
import { createApiClient, type ApiClient } from "./api";
import { openSession, StaleSessionError, type Session } from "./session";
import { bindToken } from "./token-access";

// Slice 5 Task 14: the agent picker reads GET /agents. Synthetic data only.

const DEV = "https://api.dev.schemeserve.com";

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

// One AgentListItem (AgentsApi/Models/AgentListItem.cs:7-18). AccountId is not sent. agentId is.
function agent(agentId: number, name: string) {
  return { agentId, masterAccountId: 7, accountRef: `REF${agentId}`, name, insurer: "", badBroker: false, importBatchId: 0, sendAgentStatementsTo: null };
}

function agentPage(items: unknown[], total = items.length) {
  return { skip: 0, size: AGENT_PAGE_SIZE, sortBy: null, sortDirection: "ASC", totalItemCount: total, items };
}

describe("agentsPath", () => {
  it("asks for the first page, and puts the text in the search with LIKE wildcards escaped", () => {
    expect(agentsPath("")).toBe(`/agents/?Size=${AGENT_PAGE_SIZE}&Skip=0`);
    expect(agentsPath("  Synthetic 50%_ [x] ")).toBe(`/agents/?search=${encodeURIComponent("Synthetic 50[%][_] [[]x]")}&Size=${AGENT_PAGE_SIZE}&Skip=0`);
  });
});

describe("listAgents", () => {
  it("sends one GET and reads the id, the name, and the account reference of each agent", async () => {
    const { api, fake } = client(() => json(200, agentPage([agent(600001, "Synthetic Agent A"), agent(600002, "Synthetic Agent B")])));
    const result = await listAgents(api, "Synthetic");
    expect(fake.calls).toHaveLength(1);
    expect(fake.calls[0]!.url).toBe(`${DEV}${agentsPath("Synthetic")}`);
    expect(result).toEqual({
      ok: true,
      status: 200,
      data: {
        agents: [
          { agentId: 600001, name: "Synthetic Agent A", accountRef: "REF600001", badBroker: false },
          { agentId: 600002, name: "Synthetic Agent B", accountRef: "REF600002", badBroker: false },
        ],
        more: false,
      },
    });
  });

  it("says when more agents match than the page holds", async () => {
    const { api } = client(() => json(200, agentPage([agent(600001, "Synthetic Agent A")], 250)));
    const result = await listAgents(api, "");
    expect(result.ok && result.data.more).toBe(true);
  });

  it("gives bad-json for a reply that is not a page, or an item with no agent id", async () => {
    expect(await listAgents(client(() => json(200, [])).api, "")).toEqual({ ok: false, kind: "bad-json", status: 200 });
    const noId = { ...agent(600001, "Synthetic"), agentId: undefined };
    expect(await listAgents(client(() => json(200, agentPage([noId]))).api, "")).toEqual({ ok: false, kind: "bad-json", status: 200 });
  });

  it("gives the failure of a refused read", async () => {
    expect(await listAgents(client(() => json(403, {})).api, "")).toMatchObject({ ok: false, kind: "http", status: 403 });
  });
});
