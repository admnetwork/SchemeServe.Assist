import { describe, expect, it } from "vitest";
import { parse } from "smol-toml";
import source from "../../wrangler.toml?raw";
import apiSource from "../../wrangler.api.toml?raw";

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

// Slice 14 Phase 0: two Workers. wrangler.toml is the UI Worker. wrangler.api.toml is the API Worker.
const CONFIGS = [
  ["wrangler.toml", source],
  ["wrangler.api.toml", apiSource],
] as const;

const config = parse(source) as Table;
const env = table(config, "env") ?? {};
const apiConfig = parse(apiSource) as Table;
const apiEnv = table(apiConfig, "env") ?? {};

// Slice 2a Task 22: Assist records to the Clarity project of the SchemeServe platform. Only dev has the id for now.
// Only the UI Worker has it: it writes the id into the page and allows the Clarity hosts in the CSP.
const CLARITY_IDS: Record<(typeof ENVIRONMENTS)[number], string | undefined> = {
  dev: "xxozb9ao2d",
  labs: undefined,
  beta: undefined,
  live: undefined,
};

// The Clarity key of the vars of an environment. An environment with no id has no key.
function clarityVars(name: (typeof ENVIRONMENTS)[number]): Table {
  const id = CLARITY_IDS[name];
  return id === undefined ? {} : { CLARITY_PROJECT_ID: id };
}

// Slice 13 Task 10: only dev has the chat, until Checkpoint B3. Task 20 removes the flag. The two Workers have the same flag:
// the UI Worker shows the chat, and the API Worker serves its two routes.
function chatVars(name: (typeof ENVIRONMENTS)[number]): Table {
  return name === "dev" ? { CHAT_ENABLED: "true" } : {};
}

for (const [file, text] of CONFIGS) {
  const parsed = parse(text) as Table;
  const environments = table(parsed, "env") ?? {};

  describe(`${file} logs`, () => {
    it("defines exactly the known environments, so each one gets the logs check", () => {
      expect(Object.keys(environments).sort()).toEqual([...ENVIRONMENTS].sort());
    });

    // The Workers repo test reads only table headings. It rejects a dotted key
    // or an inline table for the logs block.
    it("writes the logs block under an [observability.logs] heading", () => {
      expect(text).toMatch(/^\[observability\.logs\]\s*$/m);
    });

    it("enables logs in the default configuration", () => {
      expect(() => assertLogsEnabled(parsed)).not.toThrow();
    });

    it("keeps persist true in the default logs block", () => {
      expect(table(table(parsed, "observability") ?? {}, "logs")?.persist).toBe(true);
    });

    for (const environment of ENVIRONMENTS) {
      it(`enables logs for ${environment}`, () => {
        expect(() => assertLogsEnabled(parsed, environment)).not.toThrow();
      });
    }
  });
}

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

describe("wrangler.toml UI Worker settings", () => {
  it("names the Worker and its entry", () => {
    expect(config.name).toBe("ss-assist-ui");
    expect(config.main).toBe("src/worker/ui.ts");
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

  // The UI Worker binds no key and no model. The API Worker makes each access decision and each model call.
  it("binds no key and no AI at the top level", () => {
    expect(config).not.toHaveProperty("secrets_store_secrets");
    expect(config).not.toHaveProperty("ai");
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

      it("binds the API Worker of the same environment as API", () => {
        expect(settings.services).toEqual([{ binding: "API", service: `ss-assist-api-${environment}` }]);
      });

      it("binds no key and no AI", () => {
        expect(settings).not.toHaveProperty("secrets_store_secrets");
        expect(settings).not.toHaveProperty("ratelimits");
        expect(settings).not.toHaveProperty("ai");
      });

      it("sets DEPLOYMENT_ENV, the Clarity id, and the chat flag only", () => {
        expect(table(settings, "vars")).toEqual({ DEPLOYMENT_ENV: environment, ...clarityVars(environment), ...chatVars(environment) });
      });
    });
  }
});

describe("wrangler.api.toml API Worker settings", () => {
  it("names the Worker and its entry", () => {
    expect(apiConfig.name).toBe("ss-assist-api");
    expect(apiConfig.main).toBe("src/worker/index.ts");
    expect(apiConfig.compatibility_date).toBe(config.compatibility_date);
  });

  // Slice 13 Task 7: request.signal then aborts when the browser leaves a chat. The compatibility date is before the
  // date on which the flag is the default.
  it("turns on the signal of the incoming request", () => {
    expect(apiConfig.compatibility_flags).toEqual(["enable_request_signal"]);
    for (const environment of ENVIRONMENTS) expect(table(apiEnv, environment)).not.toHaveProperty("compatibility_flags");
  });

  // Only the UI Worker can call the API Worker, through the service binding.
  it("disables workers.dev and preview URLs", () => {
    expect(apiConfig.workers_dev).toBe(false);
    expect(apiConfig.preview_urls).toBe(false);
  });

  it("has no route, no assets, and no service binding at the top level", () => {
    for (const key of ["routes", "route", "assets", "services"]) expect(apiConfig, key).not.toHaveProperty(key);
  });

  for (const environment of ENVIRONMENTS) {
    describe(environment, () => {
      const settings = table(apiEnv, environment) ?? {};

      it("has the environment name", () => {
        expect(settings.name).toBe(`ss-assist-api-${environment}`);
      });

      it("has no route and no service binding", () => {
        for (const key of ["routes", "route", "services"]) expect(settings, key).not.toHaveProperty(key);
      });

      it("keeps workers.dev and preview URLs off", () => {
        // An environment without the key takes the value of the top level, which is false.
        for (const key of ["workers_dev", "preview_urls"]) expect([undefined, false], key).toContain(settings[key]);
      });

      it("binds Workers AI as AI", () => {
        expect(table(settings, "ai")).toEqual({ binding: "AI" });
      });

      // Slice 14 Task 8: the Arden delivery is on in each environment. "true" is the off-switch.
      it("sets AI_MODEL, ARDEN_LOG_DISABLED, DEPLOYMENT_ENV, and the chat flag only", () => {
        expect(table(settings, "vars")).toEqual({
          AI_MODEL: "@cf/zai-org/glm-5.3",
          ARDEN_LOG_DISABLED: "false",
          DEPLOYMENT_ENV: environment,
          ...chatVars(environment),
        });
      });

      // The limits of one user in 60 s: 30 job summaries (slice 14 Task 12), 40 chat calls, and 20 recordings (slice 13).
      // A namespace is one set of counters in the Cloudflare account, so each limit of each environment has its own.
      it("binds the rate limits of the job summaries, the chat, and the recordings", () => {
        const place = ENVIRONMENTS.indexOf(environment) + 1;
        expect(settings.ratelimits).toEqual([
          { name: "USAGE_RATE_LIMIT", namespace_id: `9288000${place}`, simple: { limit: 30, period: 60 } },
          { name: "CHAT_RATE_LIMIT", namespace_id: `9288001${place}`, simple: { limit: 40, period: 60 } },
          { name: "TRANSCRIBE_RATE_LIMIT", namespace_id: `9288002${place}`, simple: { limit: 20, period: 60 } },
        ]);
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

describe("Clarity configuration", () => {
  it("sets no CLARITY_PROJECT_ID at the top level of wrangler.toml", () => {
    expect(config).not.toHaveProperty("CLARITY_PROJECT_ID");
    expect(table(config, "vars") ?? {}).not.toHaveProperty("CLARITY_PROJECT_ID");
  });

  it("names no Clarity setting in wrangler.api.toml", () => {
    expect(apiSource).not.toMatch(/clarity/i);
  });
});
