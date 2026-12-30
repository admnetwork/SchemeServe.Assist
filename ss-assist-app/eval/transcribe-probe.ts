// The probe of Whisper (slice 13 Task 24): the /transcribe-probe route of the eval Worker. The product Worker has no such
// route. The runner is eval/run-transcribe-probe.mjs, and it makes each recording from a made-up text.
//
// POST /transcribe-probe takes the bytes of one recording. The query can hold prompt, language, vad=true, and condition=false.
// The reply is { model, atMs, reply }, with the whole reply of the platform, or { model, atMs, error, status?, code? }.
// It holds no platform text of an error.

import { ModelError, platformError, WHISPER, type ModelEnv } from "../src/worker/model";

function base64Of(bytes: Uint8Array): string {
  let binary = "";
  for (let at = 0; at < bytes.length; at += 0x8000) binary += String.fromCharCode(...bytes.subarray(at, at + 0x8000));
  return btoa(binary);
}

export async function transcribeProbeResponse(env: ModelEnv, request: Request): Promise<Response> {
  const query = new URL(request.url).searchParams;
  const audio = base64Of(new Uint8Array(await request.arrayBuffer()));
  const inputs = {
    audio,
    ...(query.has("language") ? { language: query.get("language") } : {}),
    ...(query.has("prompt") ? { initial_prompt: query.get("prompt") } : {}),
    ...(query.get("vad") === "true" ? { vad_filter: true } : {}),
    ...(query.get("condition") === "false" ? { condition_on_previous_text: false } : {}),
  };
  const model = WHISPER;
  const started = Date.now();
  try {
    if (env.AI === undefined) throw new ModelError("no-binding");
    const reply = await env.AI.run(model, inputs);
    return Response.json({ model, atMs: Date.now() - started, reply });
  } catch (caught) {
    const failure = caught instanceof ModelError ? caught : platformError(caught);
    return Response.json({ model, atMs: Date.now() - started, error: failure.kind, status: failure.status, code: failure.code });
  }
}
