import type { ApiFailureKind } from "../client/api";

// Shared text helpers for the jobs and the views.

// A count with the singular or the plural noun: "1 rule", "2 rules", "3 statuses".
export function plural(count: number, one: string, many: string): string {
  return `${count} ${count === 1 ? one : many}`;
}

// The reason of a failed SchemeServe read: a fixed base text, then the kind of failure in plain words.
export function failureReason(base: string, kind: ApiFailureKind, status: number | undefined): string {
  if (kind === "http" && status !== undefined) return `${base} SchemeServe returned status ${status}.`;
  if (kind === "network") return `${base} Assist could not connect to SchemeServe.`;
  if (kind === "bad-json") return `${base} The answer is not JSON that Assist can read.`;
  return base;
}
