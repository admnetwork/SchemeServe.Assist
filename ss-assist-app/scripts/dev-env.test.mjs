import { describe, expect, it } from "vitest";
import { KEYCHAIN_LOOKUP, NO_TOKEN_TEXT, SANDPIT_ACCOUNT_ID, devCommands, lookupToken } from "./dev-env.mjs";

const TOKEN = "fake-token-for-test-only";
const ROOT = "/pkg";
const bin = (name) => `/pkg/node_modules/.bin/${name}`;

function runner(result) {
  const calls = [];
  const run = (command, args) => {
    calls.push([command, args]);
    return result;
  };
  return { run, calls };
}

describe("lookupToken", () => {
  it("runs secret-tool with the sandpit attributes and returns the token", () => {
    const { run, calls } = runner({ status: 0, stdout: `${TOKEN}\n` });
    expect(lookupToken(run)).toBe(TOKEN);
    expect(calls).toEqual([["secret-tool", ["lookup", "service", "cloudflare", "account", "schemeserve-sandpit"]]]);
    expect(KEYCHAIN_LOOKUP).toEqual(["lookup", "service", "cloudflare", "account", "schemeserve-sandpit"]);
  });

  it("returns null when the keychain has no token", () => {
    expect(lookupToken(runner({ status: 1, stdout: "" }).run)).toBeNull();
    expect(lookupToken(runner({ status: 0, stdout: "  \n" }).run)).toBeNull();
  });

  it("returns null when secret-tool is missing", () => {
    const error = Object.assign(new Error("spawnSync secret-tool ENOENT"), { code: "ENOENT" });
    expect(lookupToken(runner({ status: null, stdout: null, error }).run)).toBeNull();
  });

  it("returns null when the runner throws", () => {
    expect(
      lookupToken(() => {
        throw new Error("no");
      }),
    ).toBeNull();
  });
});

describe("devCommands", () => {
  const baseEnv = {
    PATH: "/usr/bin",
    CLOUDFLARE_API_BASE_URL: "https://example.invalid",
    CLOUDFLARE_API_TOKEN: "inherited-token",
  };

  it("with a token, starts wrangler without --local and gives the token to wrangler only", () => {
    const [wrangler, vite] = devCommands({ token: TOKEN, baseEnv, root: ROOT, bin });
    expect(wrangler.command).toBe(bin("wrangler"));
    expect(wrangler.args).toEqual([
      "dev",
      "--config",
      "wrangler.toml",
      "--config",
      "wrangler.api.toml",
      "--env",
      "dev",
      "--infer-origin-from-routes=false",
      "--ip",
      "127.0.0.1",
      "--port",
      "8788",
    ]);
    expect(wrangler.env).toMatchObject({
      PATH: "/usr/bin",
      CLOUDFLARE_API_TOKEN: TOKEN,
      CLOUDFLARE_ACCOUNT_ID: SANDPIT_ACCOUNT_ID,
      XDG_CONFIG_HOME: "/pkg/.wrangler/xdg",
    });
    expect(wrangler.env).not.toHaveProperty("CLOUDFLARE_API_BASE_URL");
    expect(SANDPIT_ACCOUNT_ID).toBe("ef056ebef7193953b503867b84027896");

    expect(vite.command).toBe(bin("vite"));
    expect(vite.args).toEqual([]);
    expect(vite.env).not.toHaveProperty("CLOUDFLARE_API_TOKEN");
    expect(JSON.stringify(vite)).not.toContain(TOKEN);
  });

  it("without a token, keeps --local and passes no token to either child", () => {
    const [wrangler, vite] = devCommands({ token: null, baseEnv, root: ROOT, bin });
    expect(wrangler.args).toEqual([
      "dev",
      "--config",
      "wrangler.toml",
      "--config",
      "wrangler.api.toml",
      "--env",
      "dev",
      "--local",
      "--infer-origin-from-routes=false",
      "--ip",
      "127.0.0.1",
      "--port",
      "8788",
    ]);
    expect(wrangler.env).not.toHaveProperty("CLOUDFLARE_API_TOKEN");
    expect(wrangler.env).not.toHaveProperty("CLOUDFLARE_ACCOUNT_ID");
    expect(vite.env).not.toHaveProperty("CLOUDFLARE_API_TOKEN");
  });

  // Slice 14 Phase 0: one wrangler dev runs both Workers. The first config is the UI Worker, so it gets the port.
  // The UI Worker reaches the API Worker through the service binding API, in the same process.
  it("starts the UI config first and the API config second, on the given port", () => {
    const [wrangler] = devCommands({ token: null, baseEnv, root: ROOT, bin, workerPort: 8888 });
    const configs = wrangler.args.flatMap((arg, index) => (arg === "--config" ? [wrangler.args[index + 1]] : []));
    expect(configs).toEqual(["wrangler.toml", "wrangler.api.toml"]);
    expect(wrangler.args.slice(-2)).toEqual(["--port", "8888"]);
  });

  it("does not change the base environment", () => {
    const copy = { ...baseEnv };
    devCommands({ token: TOKEN, baseEnv: copy, root: ROOT, bin });
    expect(copy).toEqual(baseEnv);
  });

  it("states the no-token line", () => {
    expect(NO_TOKEN_TEXT).toBe("No Cloudflare token in the keychain. The model is not available in local dev.");
  });
});
