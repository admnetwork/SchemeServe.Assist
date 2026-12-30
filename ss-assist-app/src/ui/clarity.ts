import { CLARITY_META_NAME, isClarityProjectId } from "../domain/clarity";
import { hasAssistGroup } from "../client/claims";
import type { SessionIdentity } from "../client/session";

// Microsoft Clarity for Assist (slice 2a Task 19). The UI Worker writes the project id into the page. No id means
// that Clarity is off, and then Assist loads no Clarity code: only startClarity loads the package, with a dynamic
// import, so the package stays out of the main chunk.

// The four calls of @microsoft/clarity 1.0.2 that Assist uses (node_modules/@microsoft/clarity/index.d.ts).
export type ClarityApi = {
  init(projectId: string): void;
  consentV2(options: { ad_Storage: "granted" | "denied"; analytics_Storage: "granted" | "denied" }): void;
  identify(customId: string): void;
  setTag(key: string, value: string): void;
};

export type ClarityLoader = () => Promise<ClarityApi>;

// The page values that the tags need.
export type ClarityPage = { hostname: string; origin: string };

const LOOPBACK = new Set(["localhost", "127.0.0.1", "[::1]"]);

// The id from the meta tag of the page. Undefined means that Clarity is off. Vite serves the page in local dev, so a
// page on its port has no tag. A page on the port of the UI Worker has it.
export function pageClarityProjectId(): string | undefined {
  const value = document.querySelector(`meta[name="${CLARITY_META_NAME}"]`)?.getAttribute("content");
  return isClarityProjectId(value) ? value : undefined;
}

// The tag names come from the SchemeServe frontend: initClarity in
// SchemeServe.Frontend/src/modules/Tracking/initTrackingScripts.ts. Assist leaves out the email and the user name tags,
// and the accountId tag, because the token gives the master account id only.
// Assist shares the Clarity project of the SchemeServe platform (slice 2a Task 22), so each session gets an app tag:
// app=assist on a SchemeServe host, and app=assist-local in local dev.
export function clarityTags(identity: SessionIdentity, page: ClarityPage): [string, string][] {
  const tags: [string, string][] = [
    ["masterAccountId", String(identity.accountId)],
    ["userId", String(identity.userId)],
  ];
  if (identity.accessGroup !== undefined) tags.push(["accessGroup", identity.accessGroup]);
  tags.push(["masterUrl", page.origin]);
  tags.push(["app", LOOPBACK.has(page.hostname) ? "assist-local" : "assist"]);
  return tags;
}

export const loadClarity: ClarityLoader = () => import("@microsoft/clarity").then((module) => module.default);

// Start Clarity for a session that passed the access check. Return true when Clarity started.
// The Worker checks the group of a cookie session on the server. Own login opens only in local dev mode, where the
// Worker checks no group, so this function checks the AccessGroup claim of the session for both modes.
// identify gets the user id only. A failed load starts nothing and throws nothing.
export async function startClarity(
  projectId: string | undefined,
  identity: SessionIdentity,
  page: ClarityPage,
  load: ClarityLoader = loadClarity,
): Promise<boolean> {
  if (!isClarityProjectId(projectId) || !hasAssistGroup(identity.accessGroup)) return false;
  let clarity: ClarityApi;
  try {
    clarity = await load();
  } catch {
    return false;
  }
  clarity.init(projectId);
  clarity.consentV2({ ad_Storage: "denied", analytics_Storage: "granted" });
  clarity.identify(String(identity.userId));
  for (const [key, value] of clarityTags(identity, page)) clarity.setTag(key, value);
  return true;
}
