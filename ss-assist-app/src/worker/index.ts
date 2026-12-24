import { isChatOn, type ChatFlagEnv } from "../domain/chat/flag";
import { ACT_STREAM_TYPE } from "../domain/act-stream";
import { CHAT_STREAM_TYPE } from "../domain/chat/stream";
import { ENVIRONMENTS, environmentFromHostname, isEnvironmentName } from "../domain/environments";
import { JOB_HEADER, parseJobContext, USAGE_EVENT_HEADER } from "../domain/usage/job-context";
import { checkAccess, isLocalDev, type AccessAllowed } from "./access";
import { API_PATH, isApiPath, json, text, withPrivateCache, withSecurityHeaders } from "./headers";
import { loadAccessConfig, type KeyEnv } from "./keys";
import { workersAiDecider, workersAiModel, workersAiTranscriber, type ModelEnv } from "./model";
import type { ActResult } from "./routes/act";
import { actReply, type HeldReply } from "./routes/act-stream";
import { chat, type ChatLimitEnv, type ChatStream } from "./routes/chat";
import { convert } from "./routes/convert";
import { session } from "./routes/session";
import { transcribe, type TranscribeLimitEnv } from "./routes/transcribe";
import { usage as jobSummary, type UsageEnv } from "./routes/usage";
import { ardenSink, type ArdenSinkEnv } from "./usage/arden-sink";
import { usageCollector, type UsageCollector } from "./usage/collector";
import { deliver } from "./usage/sink";

// The API Worker entry (slice 14, Phase 0). It serves the API paths only. The UI Worker (ui.ts) serves the pages and
// sends each API path to this Worker through its service binding API.
export interface Env extends KeyEnv, ModelEnv, ArdenSinkEnv, UsageEnv, ChatFlagEnv, ChatLimitEnv, TranscribeLimitEnv {
  DEPLOYMENT_ENV: string;
}

// The part of the ExecutionContext that the Worker uses. The platform always gives it.
export type WaitContext = { waitUntil(task: Promise<unknown>): void };

// The usage of one request: its collector, and the delivery of its events. report gives the id of the last event, or
// undefined when there is no event or the user has no site. With the off-switch on, it still gives the id.
// eventId names the last event in advance, for a streamed reply.
type Usage = { collector: UsageCollector; report(status: number, responseBytes: number, eventId?: string): string | undefined };

function usageOf(env: Env, access: AccessAllowed, host: string, jobHeader: string | null, ctx: WaitContext): Usage | undefined {
  if (!isEnvironmentName(access.environment)) return undefined;
  const { userId, accountId, environment } = access;
  // A header that does not parse gives an event with no job. It never refuses the request.
  const job = parseJobContext(jobHeader);
  const collector = usageCollector({ siteId: accountId ?? 0, userId, environment, host, ...job });
  return {
    collector,
    report(status, responseBytes, eventId) {
      const events = collector.finish(status, responseBytes, eventId);
      if (events.length === 0) return undefined;
      const sink = ardenSink(env, access);
      for (const event of events) deliver(sink, event, ctx);
      return accountId === null ? undefined : events.at(-1)!.eventId;
    },
  };
}

// Run a route that can call the platform, and report its usage. A route that throws still reports its calls, because
// the calls cost money. A streamed reply reports at the end of its stream. The envelope of an act reply names its event.
async function measured(usage: Usage | undefined, run: (report: (result: ActResult) => string | undefined) => Promise<ActResult | ChatStream | HeldReply>, ctx?: WaitContext): Promise<Response> {
  // A route that threw has no body.
  const report = ({ status, body }: ActResult) => usage?.report(status, new TextEncoder().encode(JSON.stringify(body)).length);
  let result;
  try {
    result = await run(report);
  } catch (error) {
    usage?.report(500, 0);
    throw error;
  }
  if ("held" in result) {
    ctx?.waitUntil(result.done);
    return new Response(result.held, { headers: { "Content-Type": ACT_STREAM_TYPE } });
  }
  if ("stream" in result) return streamed(result, usage, ctx);
  const response = json(result.body, result.status);
  const eventId = report(result);
  if (eventId !== undefined) response.headers.set(USAGE_EVENT_HEADER, eventId);
  return response;
}

// Send the stream to the browser with no buffer. The headers go out before the model call ends, so the event gets its id
// now. waitUntil keeps the Worker alive for the report, also when the browser left.
// A chat with a verified user always has a site, so the reply can always name the event.
function streamed({ status, stream, done }: ChatStream, usage: Usage | undefined, ctx: WaitContext | undefined): Response {
  const response = new Response(stream, { status, headers: { "Content-Type": CHAT_STREAM_TYPE } });
  if (usage === undefined) return response;
  const eventId = crypto.randomUUID();
  response.headers.set(USAGE_EVENT_HEADER, eventId);
  ctx?.waitUntil(done.then((bytes) => usage.report(status, bytes, eventId)));
  return response;
}

// The summary of a job (slice 14 Task 12). The reply does not name its event, because the browser counts only the events
// of act, convert, chat, and transcribe.
async function summary(request: Request, env: Env, access: AccessAllowed | "local", ctx?: WaitContext): Promise<Response> {
  const { status, body, event } = await jobSummary(request, env, access);
  if (event !== undefined && ctx !== undefined) deliver(ardenSink(env, access, { summaryStatus: status }), event, ctx);
  return body === undefined ? new Response(null, { status }) : json(body, status);
}

// The routes that an environment serves only when its chat is on. The microphone is a part of the chat.
const CHAT_PATHS: readonly string[] = [`${API_PATH}/chat`, `${API_PATH}/transcribe`];

async function api(request: Request, env: Env, pathname: string, access: AccessAllowed | "local", usage?: Usage, ctx?: WaitContext): Promise<Response> {
  const collector = usage?.collector;
  if (CHAT_PATHS.includes(pathname) && !isChatOn(env)) return json({ error: "not_found" }, 404);
  if (pathname === `${API_PATH}/session`) {
    if (request.method !== "GET") return json({ error: "method_not_allowed" }, 405);
    return json(session(access));
  }
  if (pathname === `${API_PATH}/act`) {
    const model = workersAiModel(env, Date.now, collector?.modelCall);
    const decider = workersAiDecider(env, Date.now, collector?.modelCall);
    return measured(usage, (report) => actReply(request, env, access, model, decider, collector, report), ctx);
  }
  if (pathname === `${API_PATH}/chat`) {
    return measured(usage, () => chat(request, env, access, workersAiModel(env, Date.now, collector?.modelCall), collector), ctx);
  }
  if (pathname === `${API_PATH}/transcribe`) {
    return measured(usage, () => transcribe(request, env, access, workersAiTranscriber(env, Date.now, collector?.modelCall), collector));
  }
  if (pathname === `${API_PATH}/convert`) {
    return measured(usage, () => convert(request, env, access, collector));
  }
  if (pathname === `${API_PATH}/usage`) return summary(request, env, access, ctx);
  return json({ error: "not_found" }, 404);
}

export default {
  // ctx is optional for a test that calls the Worker with no context. The Worker then measures and delivers nothing.
  async fetch(request: Request, env: Env, ctx?: WaitContext): Promise<Response> {
    const url = new URL(request.url);
    if (!isApiPath(url.pathname)) {
      return withSecurityHeaders(text("Not found", 404), []);
    }

    // Local dev mode skips the host check and the access check.
    // The own-login panel picks the environment, so all four bases are allowed.
    const local = isLocalDev(url, env);
    let access: AccessAllowed | "local" = "local";
    let bases: readonly string[] = Object.values(ENVIRONMENTS).map((environment) => environment.base);

    if (!local) {
      const environment = environmentFromHostname(url.hostname);
      if (environment === undefined || !isEnvironmentName(env.DEPLOYMENT_ENV) || environment !== env.DEPLOYMENT_ENV) {
        return withSecurityHeaders(text("Not found", 404), []);
      }
      bases = [ENVIRONMENTS[environment].base];

      let result;
      try {
        result = await checkAccess(request, env, await loadAccessConfig(env));
      } catch {
        // The loader error holds no key text. Do not log it.
        return withSecurityHeaders(json({ error: "access_unavailable" }, 503), bases);
      }
      if (!result.ok) {
        return withSecurityHeaders(json({ error: result.error }, result.status), bases);
      }
      access = result;
    }

    // Local dev mode has no verified site and no verified user, so it measures nothing.
    const usage = access === "local" || ctx === undefined ? undefined : usageOf(env, access, url.host, request.headers.get(JOB_HEADER), ctx);
    const reply = api(request, env, url.pathname, access, usage, ctx);
    // The browser can leave during a long model call, and the platform can then cancel the request. The route stops the call. The
    // neurons are spent, so hold the request open for the event. The platform gives at most 30 s more.
    // https://developers.cloudflare.com/workers/runtime-apis/context/#waituntil
    if (usage !== undefined) ctx?.waitUntil(reply.catch(() => undefined));
    return withSecurityHeaders(withPrivateCache(await reply, false), bases);
  },
};
