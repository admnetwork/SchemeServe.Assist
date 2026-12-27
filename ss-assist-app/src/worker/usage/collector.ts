// The figures of one API request, and its usage events (slice 14, spec "The usage event").
// One collector serves one request. The adapter reports each model call, and a route reports its measures and its
// conversion. finish gives one event for each platform call. A request with no platform call gives no event.
// The collector holds ids, counts, and names from closed lists only. A route imports this file, and never the sink.

import type { EnvironmentName } from "../../domain/environments";
import { MODEL_TASKS, type ConversionEvent, type ConversionOutcome, type FileKind, type ModelCallEvent, type ModelTask, type Workflow } from "../../domain/usage/event";
import type { JobContext } from "../../domain/usage/job-context";
import { neuronsOf, RATES, type RatedModel } from "../../domain/usage/rates";
import { workflowOfTask } from "../../domain/usage/workflow";
import type { ModelCallReport } from "../model";
import { writeFailure } from "./sink";

// The figures that a route measures. task names the task of a Clef call, because a Clef report has none.
export type RouteMeasures = {
  task?: ModelTask;
  // The workflow of a task that more than one workflow uses.
  workflow?: Workflow;
  requestBytes?: number;
  submissionChars?: number;
  fileBytes?: number;
  fileKind?: FileKind;
  unitPages?: number;
  facts?: number;
};

// The report of one call of env.AI.toMarkdown(). textChars and tokens are of the converted text.
export type ConversionReport = { outcome: ConversionOutcome; durationMs: number; textChars?: number; tokens?: number };

export interface RouteObserver {
  measure(measures: RouteMeasures): void;
  conversion(report: ConversionReport): void;
}

// The verified owner of the request. siteId is 0 for a user with no site. The sink then sends nothing.
export type UsageOwner = { siteId: number; userId: number; environment: EnvironmentName; host: string };

export interface UsageCollector extends RouteObserver {
  modelCall(report: ModelCallReport): void;
  // The events of the request, with the status and the size of its reply. lastEventId is the id of the last event, for a
  // streamed reply that named its event before the call ended.
  finish(status: number, responseBytes: number, lastEventId?: string): (ModelCallEvent | ConversionEvent)[];
}

type Call = { endedAt: number } & ({ model: ModelCallReport } | { conversion: ConversionReport });

function isModelTask(task: string | undefined): task is ModelTask {
  return (MODEL_TASKS as readonly (string | undefined)[]).includes(task);
}

// Make the collector at the start of the route, because wallMs starts here.
// source is the owner, and the job when the browser sent a good X-Assist-Job header. Each event gets both.
export function usageCollector(source: UsageOwner & Partial<JobContext>, clock: () => number = Date.now): UsageCollector {
  const started = clock();
  const calls: Call[] = [];
  const measures: RouteMeasures = {};

  return {
    measure: (more) => void Object.assign(measures, more),
    modelCall: (model) => void calls.push({ endedAt: clock(), model }),
    conversion: (conversion) => void calls.push({ endedAt: clock(), conversion }),

    finish(status, responseBytes, lastEventId) {
      const wallMs = Math.max(0, Math.round(clock() - started));
      const { task: routeTask, workflow, requestBytes = 0, ...sizes } = measures;
      const common = (endedAt: number, durationMs: number) => ({
        v: 1 as const,
        eventId: crypto.randomUUID(),
        startedAt: new Date(endedAt - durationMs).toISOString(),
        endedAt: new Date(endedAt).toISOString(),
        ...source,
        status,
        durationMs,
        wallMs,
        requestBytes,
        responseBytes,
        rates: RATES.date,
        ...sizes,
      });

      const events = calls.flatMap((call): (ModelCallEvent | ConversionEvent)[] => {
        if ("conversion" in call) {
          const { outcome, durationMs, textChars, tokens } = call.conversion;
          return [{
            ...common(call.endedAt, durationMs),
            kind: "conversion",
            route: "convert",
            task: "convert",
            workflow: workflowOfTask("convert"),
            model: "toMarkdown",
            outcome,
            // A conversion has no messages.
            promptBytes: 0,
            ...(textChars === undefined ? {} : { textChars }),
            ...(tokens === undefined ? {} : { completionTokens: tokens }),
          }];
        }
        const { task: reported, model, ...report } = call.model;
        const task = reported ?? routeTask;
        if (!isModelTask(task)) {
          writeFailure("usage_event_invalid", null, null);
          return [];
        }
        const neurons = neuronsOf(model, report);
        return [{
          ...common(call.endedAt, report.durationMs),
          ...report,
          kind: "model-call",
          route: task === "chat" || task === "transcribe" ? task : "act",
          task,
          workflow: workflow ?? workflowOfTask(task),
          // The sink checks the model against the rate table.
          model: model as RatedModel,
          ...(neurons === undefined ? {} : { neurons }),
        }];
      });
      const last = events.at(-1);
      if (last !== undefined && lastEventId !== undefined) last.eventId = lastEventId;
      return events;
    },
  };
}
