export type EnvironmentName = "dev" | "labs" | "beta" | "live";

export type Environment = { name: EnvironmentName; base: string };

// The only API bases that Assist may call.
export const ENVIRONMENTS: Readonly<Record<EnvironmentName, Environment>> = {
  dev: { name: "dev", base: "https://api.dev.schemeserve.com" },
  labs: { name: "labs", base: "https://api.labs.schemeserve.com" },
  beta: { name: "beta", base: "https://api.beta.schemeserve.com" },
  live: { name: "live", base: "https://api.schemeserve.com" },
};

// The environments where the emails that the platform sends go to real people. Core does not read sendAllEmailsTo, so
// emails go to the scheme's own recipients (QA/BLL/CaseRecordCreationService.cs:2449-2496, R11). Dev has no warning.
// Live is read-only. The email warning of the Confirm box and the status warning "Real emails" both read this set.
export const REAL_EMAIL_ENVIRONMENTS: ReadonlySet<EnvironmentName> = new Set<EnvironmentName>(["labs", "beta"]);

// Exact match only. A trailing slash, another scheme, or another case is not a known base.
export function isKnownBase(base: string): boolean {
  return Object.values(ENVIRONMENTS).some((environment) => environment.base === base);
}

// One tenant label, then an optional environment label, then schemeserve.com.
// The tenant label is one DNS label: letters, digits, and hyphens, with no hyphen at either end.
const HOST = /^([a-z0-9](?:[a-z0-9-]*[a-z0-9])?)\.(?:(dev|labs|beta)\.)?schemeserve\.com$/;

const LABELLED = new Set<string>(["dev", "labs", "beta"]);

export function isEnvironmentName(value: unknown): value is EnvironmentName {
  return typeof value === "string" && Object.hasOwn(ENVIRONMENTS, value);
}

// Map a SchemeServe hostname to its environment. Compare without case, for ASCII letters only.
// Return no result for any other host. This includes:
// - a host with a character outside ASCII, because lowercase can map some of them to ASCII letters,
// - a host with a port, because location.hostname never has one,
// - a host with a trailing dot,
// - nested labels such as a.b.schemeserve.com, because only one tenant label is allowed,
// - dev.schemeserve.com, labs.schemeserve.com, and beta.schemeserve.com, because they have no tenant label.
export function environmentFromHostname(host: string): EnvironmentName | undefined {
  if (/[^\x00-\x7f]/.test(host)) return undefined;
  const match = HOST.exec(host.toLowerCase());
  if (!match) return undefined;
  const [, tenant, label] = match;
  if (label === "dev" || label === "labs" || label === "beta") return label;
  if (LABELLED.has(tenant)) return undefined;
  return "live";
}
