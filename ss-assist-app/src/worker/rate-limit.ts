// The limit of one user on one route. Source, read on 2026-12-24:
// https://developers.cloudflare.com/workers/runtime-apis/bindings/rate-limit/
// limit({ key }) resolves to { success }. The limit and the period are in wrangler.api.toml. The count is approximate,
// and each Cloudflare location has its own.
// The key is the id of the verified user. No log and no reply holds it.

import type { AccessAllowed } from "./access";

// The part of the RateLimit binding that a route uses (@cloudflare/workers-types).
export type RateLimiter = { limit(options: { key: string }): Promise<{ success: boolean }> };

// unavailable: the binding is absent or fails. The route must then refuse the request, so that a lost binding never
// removes the limit.
export async function checkLimit(limiter: RateLimiter | undefined, access: AccessAllowed): Promise<"free" | "over" | "unavailable"> {
  if (limiter === undefined) return "unavailable";
  try {
    return (await limiter.limit({ key: String(access.userId) })).success ? "free" : "over";
  } catch {
    // The error can hold text of the platform. Do not log it.
    return "unavailable";
  }
}
