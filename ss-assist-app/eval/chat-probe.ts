// The probe of GLM 5.3 as a chat (slice 13 Task 5): the made-up scenarios and the /chat-probe route of the eval Worker.
// The product Worker has no such route. The runner is eval/chat-probe-runner.ts.
//
// POST /chat-probe takes { scenario, effort, history? }. The Worker makes one model call with stream: true. The system
// message, the question, and the tools come from the scenario. history holds the assistant and tool messages of the
// earlier rounds, which the runner sends back as the browser will do in the chat.
// The reply is one JSON line for each event (ProbeLine), with the raw text of each piece of the stream and its time on
// the clock of the Worker. That clock advances on each I/O, and each read of the stream is an I/O:
// https://developers.cloudflare.com/workers/runtime-apis/performance/ (read on 2026-12-24).
// A tick line every 10 s keeps the connection busy while the model is silent. So a stop at a time limit comes from the
// model call, not from the connection between the runner and the Worker.
//
// The probe calls env.AI.run directly, because the adapter (src/worker/model.ts) has no stream. Task 6 adds the stream to
// the adapter, by the shape that this probe records. The error kinds come from the adapter. No line holds platform text.
//
// Sources, read on 2026-12-24:
// - https://developers.cloudflare.com/workers-ai/models/glm-5.3/streaming-input.json: stream, stream_options
//   { include_usage }, tools, tool_choice, parallel_tool_calls (default true), reasoning_effort max, high, or low, an
//   assistant message with content null and tool_calls, and a tool message with tool_call_id and content.
// - https://developers.cloudflare.com/workers-ai/configuration/bindings/: stream: true gives a ReadableStream.

import { isReasoningEffort, platformError, ModelError, type ModelEnv, type ModelErrorKind, type ReasoningEffort } from "../src/worker/model";
import { isObject, parseJson } from "./chat-probe-read";

export type ProbeToolCall = { id: string; type: "function"; function: { name: string; arguments: string } };

export type HistoryMessage = { role: "assistant"; content: string | null; tool_calls?: ProbeToolCall[] } | { role: "tool"; tool_call_id: string; content: string };

export type ProbeLine =
  | { type: "start"; model: string | null; promptHash: string }
  | { type: "open"; atMs: number; stream: boolean }
  | { type: "part"; atMs: number; text: string }
  | { type: "tick"; atMs: number }
  | { type: "reply"; atMs: number; value: unknown }
  | { type: "end"; atMs: number }
  | { type: "error"; atMs: number; error: ModelErrorKind; status?: number; code?: number; duringStream: boolean };

// expects is a text that only the last read of the rounds gives. The final answer must hold it.
type Scenario = { question: string; tools: boolean; includeUsage: boolean; expects?: string };

const SYSTEM = `You help an underwriter who works on an insurance scheme. Answer in plain, short English.
Before you call tools, write one short sentence for the person that says what you will read.
When two reads do not depend on each other, call both tools in the same reply.
Never guess the content of a rule or an endorsement. Read it with a tool.

The open scheme is "Lantern Small Trades". It is a made-up scheme.
Pages: Business (12 questions), Premises (9 questions), Claims (6 questions).
Rules: 18 in total. 11 refer the case, 4 decline it, and 3 add an endorsement.
A rule refers a case when the turnover is more than 2,000,000, when a claim is open, or when the premises are unusual.
Endorsements: 5. Ratings: 2, one for the contents and one for the liability.
The liability rate rises by 10% for each claim in the last three years.`;

const ANSWER = "Which pages does this scheme have, and what are the main reasons that it refers a case? Answer in about 100 words from the summary that you have. You do not need a tool.";

export const CHAT_SCENARIOS = {
  // One short call with a text and two reads that do not depend on each other, for the smoke run.
  smoke: { question: 'Read the page "Premises", and also search the rules for "thatched".', tools: true, includeUsage: true },
  // A plain answer with the tools on offer. It measures the time to the first words.
  answer: { question: ANSWER, tools: true, includeUsage: true },
  // The same call with no stream_options. It shows whether the token counts come without the option.
  "answer-no-usage": { question: ANSWER, tools: true, includeUsage: false },
  // Three reads that depend on each other. The first round also has a second read that depends on nothing.
  rounds: {
    question:
      'A client has a thatched roof. Search the rules for "thatched", and also read the page "Premises". Then tell me which rule applies, which endorsement it adds, and the approval code in the wording of that endorsement.',
    tools: true,
    includeUsage: true,
    expects: "HX-417",
  },
  // A long reply for the time limit of 235 s. It has no tools, so that the model can only write.
  long: {
    question: `Write the full question guide of a made-up commercial insurance scheme with 250 questions, numbered 1 to 250.
For each question, write: the question text, a help text of four full sentences, the reason that an underwriter asks it in four full sentences, two example answers, and one example of a referral.
Write every question in full. Do not summarise, do not group questions, do not refer back to an earlier question, and do not stop before question 250.`,
    tools: false,
    includeUsage: true,
  },
} as const satisfies Record<string, Scenario>;

export type ScenarioName = keyof typeof CHAT_SCENARIOS;

export function scenarioOf(name: ScenarioName): Scenario {
  return CHAT_SCENARIOS[name];
}

function tool(name: string, description: string, argument: string, argumentText: string) {
  return {
    type: "function",
    function: {
      name,
      description,
      parameters: { type: "object", properties: { [argument]: { type: "string", description: argumentText } }, required: [argument], additionalProperties: false },
    },
  };
}

const TOOLS = [
  tool("search_rules", "Search the rules of the open scheme. Gives the id and the name of each rule that matches.", "text", "The words to search for."),
  tool("read_page", "Read one page of the question set of the open scheme.", "name", "The name of the page."),
  tool("read_rule", "Read one rule of the open scheme: its condition and its actions.", "id", "The id of the rule, such as R-01."),
  tool("read_endorsement", "Read the wording of one endorsement of the open scheme.", "id", "The id of the endorsement, such as E-01."),
];

const PAGE = "Page Premises. Questions: Roof type (Tile, Slate, Thatched, Flat), Year built, Floors, Alarm, Sprinklers, Distance to a hydrant, Listed building, Flood area, Contents value.";
const RULE = "Rule R-12, Unusual roof. Condition: Roof type is Thatched. Actions: refer the case, and add endorsement E-07.";
const ENDORSEMENT = "Endorsement E-07, Thatch conditions. Wording: The client must sweep each chimney twice a year. Approval code: HX-417.";

// The made-up result of a tool call. A call that is not known, or that has broken arguments, gets a fixed text.
export function toolResult(name: string, argumentText: string): string {
  if (!TOOLS.some((item) => item.function.name === name)) return "No tool has this name.";
  const args = parseJson(argumentText);
  if (!isObject(args)) return "The arguments are not a JSON object.";
  const id = String(args.id ?? "").trim().toUpperCase();
  switch (name) {
    case "search_rules":
      return /thatch|roof/i.test(String(args.text ?? "")) ? "1 rule matches: R-12, Unusual roof. Read the rule for its condition and its actions." : "No rule matches.";
    case "read_page":
      return /premises/i.test(String(args.name ?? "")) ? PAGE : "No page in this test has that name. Read Premises.";
    case "read_rule":
      return id === "R-12" ? RULE : "No rule has this id.";
    default:
      return id === "E-07" ? ENDORSEMENT : "No endorsement has this id.";
  }
}

// The hash of everything that code sends to the model or gives as a tool result.
export async function chatProbeHash(): Promise<string> {
  const text = JSON.stringify([SYSTEM, CHAT_SCENARIOS, TOOLS, PAGE, RULE, ENDORSEMENT]);
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

type ProbeRequest = { scenario: Scenario; effort: ReasoningEffort; history: HistoryMessage[] };

function readProbeBody(body: unknown): ProbeRequest | string {
  if (!isObject(body)) return "The body must be an object with scenario and effort.";
  if (Object.keys(body).some((key) => !["scenario", "effort", "history"].includes(key))) return "The body can hold only scenario, effort, and history.";
  if (typeof body.scenario !== "string" || !Object.hasOwn(CHAT_SCENARIOS, body.scenario)) return "scenario is not a scenario of the probe.";
  if (!isReasoningEffort(body.effort)) return "effort must be max, high, or low.";
  const history = body.history ?? [];
  if (!Array.isArray(history) || !history.every((message) => isObject(message) && (message.role === "assistant" || message.role === "tool"))) {
    return "history must be a list of assistant and tool messages.";
  }
  return { scenario: scenarioOf(body.scenario as ScenarioName), effort: body.effort, history: history as HistoryMessage[] };
}

// The inputs of env.AI.run. No output cap. The probe always names the effort, max also.
function probeInputs({ scenario, effort, history }: ProbeRequest): Record<string, unknown> {
  return {
    messages: [{ role: "system", content: SYSTEM }, { role: "user", content: scenario.question }, ...history],
    ...(scenario.tools ? { tools: TOOLS, tool_choice: "auto" } : {}),
    reasoning_effort: effort,
    stream: true,
    ...(scenario.includeUsage ? { stream_options: { include_usage: true } } : {}),
  };
}

const TICK_MS = 10_000;

export async function chatProbeResponse(env: ModelEnv, body: unknown, tickMs = TICK_MS): Promise<Response> {
  const request = readProbeBody(body);
  if (typeof request === "string") return Response.json({ error: "bad_request", message: request }, { status: 400 });
  const model = typeof env.AI_MODEL === "string" && env.AI_MODEL !== "" ? env.AI_MODEL : null;
  const promptHash = await chatProbeHash();
  const encoder = new TextEncoder();
  let timer: ReturnType<typeof setInterval> | undefined;
  let reader: ReadableStreamDefaultReader<Uint8Array> | undefined;
  let gone = false;

  const lines = new ReadableStream<Uint8Array>({
    start(controller) {
      const started = Date.now();
      const atMs = () => Math.max(0, Date.now() - started);
      const send = (line: ProbeLine) => {
        if (!gone) controller.enqueue(encoder.encode(`${JSON.stringify(line)}\n`));
      };
      const work = async () => {
        let open = false;
        try {
          if (env.AI === undefined) throw new ModelError("no-binding");
          if (model === null) throw new ModelError("failed");
          const reply = await env.AI.run(model, probeInputs(request));
          open = true;
          const stream = reply instanceof ReadableStream;
          send({ type: "open", atMs: atMs(), stream });
          if (!stream) send({ type: "reply", atMs: atMs(), value: reply });
          else {
            reader = (reply as ReadableStream<Uint8Array>).getReader();
            if (gone) await reader.cancel();
            const decoder = new TextDecoder();
            for (let piece = await reader.read(); !piece.done; piece = await reader.read()) {
              const text = decoder.decode(piece.value, { stream: true });
              if (text !== "") send({ type: "part", atMs: atMs(), text });
            }
          }
          send({ type: "end", atMs: atMs() });
        } catch (caught) {
          const error = caught instanceof ModelError ? caught : platformError(caught);
          send({
            type: "error",
            atMs: atMs(),
            error: error.kind,
            ...(error.status === undefined ? {} : { status: error.status }),
            ...(error.code === undefined ? {} : { code: error.code }),
            duringStream: open,
          });
        } finally {
          clearInterval(timer);
          if (!gone) controller.close();
        }
      };
      send({ type: "start", model, promptHash });
      timer = setInterval(() => send({ type: "tick", atMs: atMs() }), tickMs);
      // The start function must not wait for the work, because a cancel comes only after start ends.
      void work();
    },
    async cancel() {
      gone = true;
      clearInterval(timer);
      await reader?.cancel();
    },
  });
  return new Response(lines, { headers: { "Content-Type": "application/x-ndjson; charset=utf-8", "Cache-Control": "no-store" } });
}
