// The local e2e Worker (slice 5 Tasks 26 and 28). Only the Playwright web server runs it, from e2e/, with
// `wrangler dev --config wrangler.toml --local --ip 127.0.0.1 --port <port> --infer-origin-from-routes=false`
// (e2e/playwright.config.ts). It is never deployed. e2e/wrangler.toml gives it no route, no deploy environment, no AI
// binding, and no secret, and tools/copy-files.sh leaves e2e/ out of the copy. The live tier runs it with
// e2e/wrangler.live.toml, the same config plus a remote AI binding, and with no --local (slice 5 Task 29).
//
// It runs the two real Worker entries in one Worker (slice 14, Phase 0). The UI entry
// (src/worker/ui.ts) serves the page and sends each API path to the API entry (src/worker/index.ts) through its binding
// API. The API entry gets the same env with env.AI replaced. The model adapter, its effort rules, and its reply
// checks run as in production. Production code does not change. The Worker vars E2E_AI_MODE and E2E_RECORDER_URL choose
// the binding (e2e/ai-mode.ts): refuse (refusing-ai.ts), record or replay (recorder/bindings.ts), or
// watch (recorder/watching.ts). A missing or unknown
// mode, or a recorder URL that is not http on 127.0.0.1, gives refuse. pnpm e2e sets no mode, so each model call is
// refused, and the run in the browser stops after the extract-facts request.
//
// Only the AI binding gets the waitUntil of the Worker. The API entry gets no context, so it delivers no usage event.
// ctx is optional for a test that calls the Worker with no context.

import api, { type Env, type WaitContext } from "../src/worker/index";
import ui, { type UiEnv } from "../src/worker/ui";
import { chooseAi } from "./ai-mode";

export type E2eEnv = Env & Pick<UiEnv, "ASSETS"> & { E2E_AI_MODE?: string; E2E_RECORDER_URL?: string };

export default {
  fetch(request: Request, env: E2eEnv, ctx?: WaitContext): Promise<Response> {
    const apiEnv: Env = { ...env, AI: chooseAi(env, undefined, (work) => ctx?.waitUntil(work)) };
    return ui.fetch(request, { ...env, API: { fetch: (forwarded) => api.fetch(forwarded, apiEnv) } });
  },
};
