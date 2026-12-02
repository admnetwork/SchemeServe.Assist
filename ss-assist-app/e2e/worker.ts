// The local e2e Worker (slice 5 Task 26). Only the Playwright web server runs it, from e2e/, with
// `wrangler dev --config wrangler.toml --local --ip 127.0.0.1 --port <port> --infer-origin-from-routes=false`
// (e2e/playwright.config.ts). It is never deployed. e2e/wrangler.toml gives it no route, no deploy environment, no AI
// binding, and no secret, and scripts/copy-files.sh leaves e2e/ out of the copy.
//
// It calls the real fetch of src/worker/index.ts with env.AI replaced. The model adapter, its effort rules, and its reply
// checks run as in production. Production code does not change. In Task 26 the binding refuses each model call
// (refusing-ai.ts), so the run in the browser stops after the extract-facts request. Task 28 replaces it with a binding
// that records or replays.

import app, { type Env } from "../src/worker/index";
import { refusingAi } from "./refusing-ai";

export default {
  fetch(request: Request, env: Env): Promise<Response> {
    return app.fetch(request, { ...env, AI: refusingAi() });
  },
};
