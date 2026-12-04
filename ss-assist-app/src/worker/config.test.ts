import { describe, expect, it } from "vitest";
import { parse } from "smol-toml";
import source from "../../wrangler.toml?raw";

type Table = Record<string, unknown>;

const ENVIRONMENTS = ["dev", "labs", "beta", "live"] as const;
const STORE_ID = "e21dcfc04fb34214a9b2c20d1a731d33";
const STORE_BINDINGS = [
  ["JWT_SIGNING_KEY_A_STORE", "SS-JWT-SIGNING-KEY-A"],
  ["JWT_SIGNING_KEY_B_STORE", "SS-JWT-SIGNING-KEY-B"],
  ["JWT_AUDIENCE_STORE", "SS-JWT-AUDIENCE"],
  ["JWT_ISSUER_STORE", "SS-JWT-ISSUER"],
] as const;

function isTable(value: unknown): value is Table {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function table(parent: Table, key: string): Table | undefined {
  const value = parent[key];
  return isTable(value) ? value : undefined;
}

// Repeat the rules of tests/worker-logs.test.mjs in the Workers repo, with its
// exception for Assist: invocation logs are off, because they record the request
// headers, and the Cookie header holds the ss_access session token.
// An environment that sets any observability key does not inherit the
// top-level block, so it must restate the full logs block.
function assertLogsEnabled(config: Table, environment?: string): void {
  const envTable = environment ? table(table(config, "env") ?? {}, environment) : undefined;
  if (environment && !envTable) throw new Error(`environment ${environment} is missing`);
  const scope = envTable && "observability" in envTable ? envTable : config;
  const observability = table(scope, "observability") ?? {};
  const logs = table(observability, "logs");
  if (observability.enabled === false) throw new Error("observability must not disable logs");
  if (!logs) throw new Error("explicit logs configuration is required");
  if (logs.enabled !== true) throw new Error("application logs must be enabled");
  if (logs.invocation_logs !== false) throw new Error("invocation logs must be off: they would record the ss_access cookie");
  if (logs.persist === false) throw new Error("logs must not be non-persistent");
  for (const settings of [observability, logs]) {
    if (settings.head_sampling_rate !== undefined && settings.head_sampling_rate !== 1) {
      throw new Error("all invocations must be sampled");
    }
  }
}

const config = parse(source) as Table;
const env = table(config, "env") ?? {};

describe("wrangler.toml logs", () => {
  it("defines exactly the known environments, so each one gets the logs check", () => {
    expect(Object.keys(env).sort()).toEqual([...ENVIRONMENTS].sort());
  });

  // The Workers repo test reads only table headings. It rejects a dotted key
  // or an inline table for the logs block.
  it("writes the logs block under an [observability.logs] heading", () => {
    expect(source).toMatch(/^\[observability\.logs\]\s*$/m);
  });

  it("enables logs in the default configuration", () => {
    expect(() => assertLogsEnabled(config)).not.toThrow();
  });

  it("keeps persist true in the default logs block", () => {
    expect(table(table(config, "observability") ?? {}, "logs")?.persist).toBe(true);
  });

  for (const environment of ENVIRONMENTS) {
    it(`enables logs for ${environment}`, () => {
      expect(() => assertLogsEnabled(config, environment)).not.toThrow();
    });
  }
});

describe("logs rule regression detection", () => {
  const baseline = "[observability.logs]\nenabled = true\ninvocation_logs = false\n";
  const check = (text: string, environment?: string) => () =>
    assertLogsEnabled(parse(text) as Table, environment);

  it("accepts the baseline", () => {
    expect(check(baseline)).not.toThrow();
  });
  it("rejects enabled invocation logs", () => {
    expect(check(baseline.replace("invocation_logs = false", "invocation_logs = true"))).toThrow();
  });
  it("rejects a logs block that leaves invocation logs to the default", () => {
    expect(check(baseline.replace("invocation_logs = false\n", ""))).toThrow();
  });
  it("rejects disabled observability despite enabled logs", () => {
    expect(check(`[observability]\nenabled = false\n${baseline}`)).toThrow();
  });
  it("rejects partial environment overrides", () => {
    expect(check(`${baseline}[env.live.observability.logs]\nenabled = true\n`, "live")).toThrow();
  });
  it("rejects sampling that discards invocations", () => {
    expect(check(baseline.replace("[observability.logs]\n", "[observability.logs]\nhead_sampling_rate = 0.1\n"))).toThrow();
  });
});

describe("wrangler.toml worker settings", () => {
  it("names the Worker and its entry", () => {
    expect(config.name).toBe("ss-assist-ui");
    expect(config.main).toBe("src/worker/index.ts");
    expect(config.compatibility_date).toBe("2026-05-08");
  });

  it("disables workers.dev and preview URLs", () => {
    expect(config.workers_dev).toBe(false);
    expect(config.preview_urls).toBe(false);
  });

  it("serves the Vite build through ASSETS before the SPA fallback", () => {
    expect(table(config, "assets")).toEqual({
      directory: "./dist",
      binding: "ASSETS",
      not_found_handling: "single-page-application",
      run_worker_first: true,
    });
  });

  for (const environment of ENVIRONMENTS) {
    describe(environment, () => {
      const settings = table(env, environment) ?? {};
      const host = environment === "live" ? "*.schemeserve.com" : `*.${environment}.schemeserve.com`;

      it("has the environment name", () => {
        expect(settings.name).toBe(`ss-assist-ui-${environment}`);
      });

      it("routes /apps/assist and /apps/assist/*", () => {
        expect(settings.routes).toEqual([
          { pattern: `${host}/apps/assist`, zone_name: "schemeserve.com" },
          { pattern: `${host}/apps/assist/*`, zone_name: "schemeserve.com" },
        ]);
      });

      it("binds Workers AI as AI", () => {
        expect(table(settings, "ai")).toEqual({ binding: "AI" });
      });

      it("sets AI_MODEL and DEPLOYMENT_ENV", () => {
        expect(table(settings, "vars")).toEqual({
          AI_MODEL: "@cf/zai-org/glm-5.3",
          DEPLOYMENT_ENV: environment,
        });
      });

      it("binds the JWT secrets from the Secrets Store", () => {
        const suffix = environment.toUpperCase();
        expect(settings.secrets_store_secrets).toEqual(
          STORE_BINDINGS.map(([binding, name]) => ({
            binding,
            store_id: STORE_ID,
            secret_name: `${name}-${suffix}`,
          })),
        );
      });
    });
  }
});

// Slice 2a Task 19: no id means Clarity is off. This task sets no id in any environment, so a deploy stays off until
// Task 22. The local id is in the git-ignored .dev.vars only.
describe("wrangler.toml Clarity", () => {
  it("sets no CLARITY_PROJECT_ID at the top level or in any environment", () => {
    const scopes: [string, Table][] = [["top level", config], ...ENVIRONMENTS.map((name): [string, Table] => [name, table(env, name) ?? {}])];
    for (const [name, scope] of scopes) {
      expect(scope, name).not.toHaveProperty("CLARITY_PROJECT_ID");
      expect(table(scope, "vars") ?? {}, name).not.toHaveProperty("CLARITY_PROJECT_ID");
    }
    expect(source).not.toContain("CLARITY_PROJECT_ID");
  });
});
