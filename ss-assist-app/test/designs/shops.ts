import { NOTES_COLUMNS } from "../../src/domain/notes/table";
import type { Note } from "../../src/domain/notes/note";
import type { ChatEvent } from "../../src/domain/chat/stream";
import type { ToolCall } from "../../src/domain/chat/tool";
import { done, reply, say } from "../chat-page";
import { json, type FetchHandler } from "../fake-fetch";
import { fakeLookups, type OnWrite } from "../fake-lookups";
import { notesLookup } from "../scheme-facts";
import { FABRIKANT, MUTUAL, QUILLON, threeDocuments, threeEndorsements, threeNotes, threeReads, threeRules, threeSet } from "../three-insurers";
import type { BoardState } from "./board";
import { ACCOUNT_ID, page } from "./scheme";
import { openScheme } from "./steps";

// The small scheme of the panels with no artboard (slice 19 Task 21): the chat, the notes, the product specification, the tables,
// the answer sets, and the personal data. Synthetic data only.

export const SHOPS_ID = 40001;
export const SHOPS_NAME = "Synthetic shops";
export const NOTES_ID = 71;
export const ACT = "POST /apps/assist/api/act";

type ShopsOptions = { set?: object; rules?: readonly unknown[]; notes?: readonly Note[]; onWrite?: OnWrite };

export function shopsAnswers({ set = threeSet(), rules = threeRules(), notes = threeNotes(), onWrite }: ShopsOptions = {}): Record<string, FetchHandler> {
  const scheme = { schemeId: SHOPS_ID, name: SHOPS_NAME, description: "Made-up scheme", lcid: 2057, currencyCode: "GBP", masterAccountId: ACCOUNT_ID, insurers: [], viaAgent: false };
  const questions = { ...set, schemeId: SHOPS_ID };
  const { rows } = notesLookup(...notes).data.lookup;
  const core = fakeLookups(notes.length === 0 ? [] : [{ id: NOTES_ID, displayName: `Assist notes - scheme ${SHOPS_ID}`, organiseDirectory: null, columns: [...NOTES_COLUMNS], rows: rows.map(({ items }) => [...items]) }], { onWrite });
  const { ratingRecords, ratings } = threeReads();
  return {
    "GET /schemes/": () => json(200, page([scheme])),
    [`GET /schemes/${SHOPS_ID}`]: () => json(200, scheme),
    [`GET /questionsets/scheme/${SHOPS_ID}/saved`]: () => json(200, questions),
    [`GET /questionsets/scheme/${SHOPS_ID}/published`]: () => json(200, questions),
    [`GET /riskgroups/scheme/${SHOPS_ID}`]: () => json(200, []),
    "GET /rules/": () => json(200, rules),
    "GET /insurers/": () => json(200, page([FABRIKANT, MUTUAL, QUILLON])),
    ...Object.fromEntries([FABRIKANT, MUTUAL, QUILLON].map((one) => [`GET /insurers/${one.insurerId}`, () => json(200, one)])),
    "GET /endorsements/": () => json(200, page(threeEndorsements())),
    "GET /documenttemplates/": () => json(200, page(threeDocuments())),
    ...Object.fromEntries(threeDocuments().map((one) => [`GET /documenttemplates/${one.documentTemplateId}`, () => json(200, one)])),
    "GET /ratings/": () => json(200, page([{ schemeId: SHOPS_ID, recordTypes: { FirstPremium: { main: ratings.ok ? ratings.data : [], riskGroups: {} } } }])),
    ...Object.fromEntries([...ratingRecords].flatMap(([id, rating]) => (rating.ok ? [[`GET /ratings/${id}`, () => json(200, rating.data)]] : []))),
    "GET /ratings/drafts": () => json(200, page([])),
    "GET /emails/templates": () => json(200, page([])),
    "GET /datalookups/999": () => json(404, {}),
    "GET /datalookups/": core.handler,
    "POST /datalookups/": core.handler,
    [`GET /datalookups/${NOTES_ID}`]: core.handler,
    [`PUT /datalookups/${NOTES_ID}`]: core.handler,
  };
}

export const openShops = () => openScheme(SHOPS_NAME, SHOPS_ID);

// The time for the effects of a result, such as a scroll or a second read.
export const settle = (ms = 300) => new Promise<void>((resolve) => setTimeout(resolve, ms));

export const never = () => new Promise<Response>(() => {});

// A download has no place for its file in the page of the pictures.
export function keepFiles(): void {
  HTMLAnchorElement.prototype.click = () => {};
  URL.createObjectURL = () => "blob:made-up";
  URL.revokeObjectURL = () => {};
}

type Sent = { messages: { role: string; calls?: readonly ToolCall[] }[] };

/**
 * Gives reply n to the request with n replies after the last message of the person. So one handler can answer each show of a board.
 * The page adds a call of its own for the open scheme, with an id that starts with "page-". It is not a reply.
 */
export const chatOf = (...replies: (ChatEvent[] | (() => Response))[]): FetchHandler => (_url, init) => {
  const { messages } = JSON.parse(String(init.body)) as Sent;
  const isReply = ({ role, calls }: Sent["messages"][number]) => role === "assistant" && !calls?.some(({ id }) => id.startsWith("page-"));
  const next = replies[messages.slice(messages.map(({ role }) => role).lastIndexOf("user")).filter(isReply).length] ?? [say("Done."), done()];
  return typeof next === "function" ? next() : reply(...next);
};

type Looks = { dark?: boolean; narrow?: boolean };
// The artboards beside the pictures. They have the height of a usual window, so our panel is not longer than its content.
const LIKE = { wide: "Main", narrow: "C10a" } as const;

/** Gives one board for each look: `<id>`, and `<id>Dark` or `<id>Narrow` when `looks` asks for it. */
export function inLooks(id: string, board: Pick<BoardState, "answers" | "steps" | "isLargeRun">, { dark = false, narrow = false }: Looks = {}): Record<string, BoardState> {
  const own = { environment: "dev", at: "2026-12-31T10:00:00Z", ...board } as const;
  return {
    [id]: { ...own, like: LIKE.wide },
    ...(dark ? { [`${id}Dark`]: { ...own, like: LIKE.wide, theme: "dark" as const } } : {}),
    ...(narrow ? { [`${id}Narrow`]: { ...own, like: LIKE.narrow } } : {}),
  };
}
