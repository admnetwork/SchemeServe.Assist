import { screen } from "@testing-library/dom";
import type { OneChange } from "../../src/domain/change/one-change";
import { json, type FetchHandler } from "../fake-fetch";
import type { BoardState } from "./board";
import { SCHEME_ID, SCHEME_NAME, schemeAnswers } from "./scheme";
import { openScheme, press, proposal, type } from "./steps";

// The change of a scheme from a request in words. The boards are on labs, because the chat of dev takes the request there.

const REQUEST = "Ask on the page Occupancy if the business works at height above 10 metres. Make the first question of that page optional.";
const CHANGES: OneChange[] = [
  { op: "add-question", page: "PageHarbour2", after: "Harbour2_3", question: { formName: "WorksAtHeightOver10m", controlType: "YesNo", text: "Do you work at height above 10 metres?", required: true } },
  { op: "update-question", formName: "Harbour2_1", field: "required", value: false },
];

// The access id as Core makes it: Base64 of "question-set-editor_{scheme}_{user}".
const LOCK = btoa(`question-set-editor_${SCHEME_ID}_42`);

function answers(changes: OneChange[], save?: () => Response): Record<string, FetchHandler> {
  const base = schemeAnswers({ ruleCount: 12 });
  let saved: unknown;
  let published: unknown;
  const read = async (url: string, init: RequestInit) => (await base[`GET /questionsets/scheme/${SCHEME_ID}/saved`](url, init)).json() as Promise<unknown>;
  return {
    ...base,
    [`GET /questionsets/scheme/${SCHEME_ID}/saved`]: async (url, init) => json(200, saved ?? (await read(url, init))),
    [`GET /questionsets/scheme/${SCHEME_ID}/published`]: async (url, init) => json(200, published ?? (await read(url, init))),
    [`POST /questionsets/scheme/${SCHEME_ID}/`]: (_url, init) => {
      if (save) return save();
      saved = JSON.parse(String(init.body));
      return json(200, saved);
    },
    [`POST /questionsets/scheme/${SCHEME_ID}:publish`]: () => {
      published = { ...(saved as object), questionSetId: 3002 };
      saved = published;
      return json(200, published);
    },
    "POST /interfaceaccess/access": () => json(200, { accessId: LOCK, interfaceName: "question-set-editor", objectId: SCHEME_ID, ownerId: 42, interfaceAccessExpiry: null }),
    [`POST /interfaceaccess/access/${LOCK}:release`]: () => new Response(null, { status: 202 }),
    "POST /apps/assist/api/act": () => json(200, { changes, model: "@cf/zai-org/glm-5.3", durationMs: 6000, issues: [] }),
  };
}

const open = () => openScheme(SCHEME_NAME, SCHEME_ID);
const request = async () => {
  await type("Message to Assist", REQUEST);
  await press("Send");
  await screen.findByRole("heading", { name: /^Proposal 2: / });
  await proposal().findByRole("button", { name: /^Confirm/ });
  await new Promise((resolve) => setTimeout(resolve, 500));
};
const confirm = async () => {
  await press(/^Confirm/, proposal());
  await proposal().findByRole("list", { name: "Results" });
  await new Promise((resolve) => setTimeout(resolve, 1000));
};

const board = { environment: "labs" as const, at: "2026-11-25T10:41:00Z" };
const refuse = () => json(400, { title: "One or more validation errors occurred.", errors: { WorksAtHeightOver10m: ["Made-up message: the form name is not valid."] } });
export const EDIT_BOARDS: Record<string, BoardState> = {
  A02Open: { ...board, like: "A02", answers: answers(CHANGES), steps: [open] },
  A02: { ...board, answers: answers(CHANGES), steps: [open, request] },
  A09: { ...board, answers: answers(CHANGES, refuse), steps: [open, request, confirm] },
  A10: { ...board, answers: answers(CHANGES.slice(0, 1)), steps: [open, request, confirm] },
  // V1 can change a live scheme (SE15). The artboard is read only.
  A11: { ...board, environment: "live", answers: answers(CHANGES), steps: [open, request] },
  // The dark theme, which has no artboard of these states (slice 19 Task 20).
  A02Dark: { ...board, like: "A02", theme: "dark", answers: answers(CHANGES), steps: [open, request] },
  A09Dark: { ...board, like: "A09", theme: "dark", answers: answers(CHANGES, refuse), steps: [open, request, confirm] },
  A10Dark: { ...board, like: "A10", theme: "dark", answers: answers(CHANGES.slice(0, 1)), steps: [open, request, confirm] },
  A11Dark: { ...board, like: "A11", theme: "dark", environment: "live", answers: answers(CHANGES), steps: [open, request] },
  A12a: { ...board, answers: answers(CHANGES), steps: [open, request] },
};
