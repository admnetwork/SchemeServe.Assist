// Pure parts of scripts/dev.mjs, so that tests can run them with no keychain and no child process.
//
// The Cloudflare token for local dev comes from the Linux keychain, as in the experiment's bin/cf.
// The token goes only into the env of the wrangler child. This module never prints it and never writes it to a file.

import { spawnSync } from "node:child_process";
import { join } from "node:path";

// The SchemeServe sandpit account. The experiment's bin/cf uses the same account.
export const SANDPIT_ACCOUNT_ID = "ef056ebef7193953b503867b84027896";

export const KEYCHAIN_LOOKUP = ["lookup", "service", "cloudflare", "account", "schemeserve-sandpit"];

export const NO_TOKEN_TEXT = "No Cloudflare token in the keychain. The model is not available in local dev.";

export const TOKEN_TEXT = "Cloudflare token found in the keychain. wrangler dev uses the AI binding in the sandpit account.";

// Run a command and capture stdout. stderr is discarded, because it can hold keychain text.
export function defaultRunner(command, args) {
  return spawnSync(command, args, { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] });
}

// Return the token, or null when secret-tool is missing, fails, or prints nothing.
export function lookupToken(run = defaultRunner) {
  try {
    const result = run("secret-tool", KEYCHAIN_LOOKUP);
    if (!result || result.error || result.status !== 0 || typeof result.stdout !== "string") return null;
    const token = result.stdout.trim();
    return token === "" ? null : token;
  } catch {
    return null;
  }
}

function withoutToken(baseEnv) {
  const env = { ...baseEnv };
  delete env.CLOUDFLARE_API_TOKEN;
  return env;
}

// Return the two child commands: wrangler dev and Vite.
// - With a token: wrangler runs without --local, so env.AI reaches Workers AI in the sandpit account.
//   wrangler keeps its config in <root>/.wrangler/xdg, so it does not read the OAuth login in ~/.config.
// - With no token: wrangler runs with --local, and env.AI is absent.
// --infer-origin-from-routes=false keeps the real loopback origin in request.url, so local dev mode applies.
// One wrangler dev runs both Workers (slice 14, Phase 0). The first config, the UI Worker, gets the port. The second
// config, the API Worker, gets no port. The UI Worker reaches it through the service binding API.
// The Vite child never gets a Cloudflare token.
export const WRANGLER_CONFIGS = ["wrangler.toml", "wrangler.api.toml"];

export function devCommands({ token, baseEnv, root, bin, workerPort = 8788 }) {
  const configs = WRANGLER_CONFIGS.flatMap((config) => ["--config", config]);
  const args = ["dev", ...configs, "--env", "dev", "--infer-origin-from-routes=false", "--ip", "127.0.0.1", "--port", String(workerPort)];
  let wranglerEnv;
  if (token) {
    wranglerEnv = {
      ...baseEnv,
      CLOUDFLARE_API_TOKEN: token,
      CLOUDFLARE_ACCOUNT_ID: SANDPIT_ACCOUNT_ID,
      XDG_CONFIG_HOME: join(root, ".wrangler", "xdg"),
    };
    delete wranglerEnv.CLOUDFLARE_API_BASE_URL;
  } else {
    args.splice(args.indexOf("--env") + 2, 0, "--local");
    wranglerEnv = withoutToken(baseEnv);
  }
  return [
    { command: bin("wrangler"), args, env: wranglerEnv },
    { command: bin("vite"), args: [], env: withoutToken(baseEnv) },
  ];
}
