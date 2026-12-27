// The prompt of the read-page task of the act route (slice 5 Task 18c, Nic's decisions of 2026-11-28). The vision
// model gets an image of one PDF page that code could not read, and gives the text of the page in reading order, with
// each tick box as "[x]" or "[ ]" where it stands. The spike of 2026-11-27 showed that the model reads the ticks, the
// labels, and the table cells, and that it dropped the option "None" from both tick lists. So the prompt names the
// option words of the text layer, and code checks the reply against them (src/domain/ingest/page-vision.ts).
//
// The prompt sets no token cap and no reasoning setting. The act route sets max_tokens to the room left in the window,
// because the default of the model is 256 tokens (src/worker/model.ts).

import { PAGE_IMAGE_MAX_CHARS } from "../../domain/ingest/page-vision";
import type { ChatMessage, ImageMessage, JsonSchema, ModelRequest } from "../model";

export const VISION_MODEL = "@cf/meta/llama-4-scout-17b-16e-instruct";

// The context window of the vision model, in tokens. Source, read on 2026-11-28:
// https://developers.cloudflare.com/workers-ai/models/llama-4-scout-17b-16e-instruct/ ("Context Window 131,000 tokens").
export const VISION_WINDOW_TOKENS = 131_000;

// The tokens kept in the window for the image. Llama 4 cuts an image into tiles of 336 by 336 pixels, with about 144
// tokens for each tile and one tile for the whole image. A page at 1600 pixels on its long side needs at most 30
// tiles, about 4,500 tokens. The reserve is a high estimate, so that max_tokens never asks for more than the window.
export const VISION_IMAGE_TOKENS = 16_384;

// The reply: the lines of the page, top to bottom. A list of lines needs no escaped line break in the JSON.
export const READ_PAGE_SCHEMA: JsonSchema = {
  type: "object",
  properties: {
    lines: { type: "array", items: { type: "string" } },
  },
  required: ["lines"],
  additionalProperties: false,
};

const TASK = [
  "You read one page of a broker submission for an insurance quote in SchemeServe Assist, from an image of the page.",
  "You give one JSON object with the lines of the page. Code checks your reply against the text layer of the page. A person reviews the result. Your reply never writes anything.",
].join("\n");

const RULES = [
  "Rules:",
  "1. Write each line of the page as one item of lines, in reading order: top to bottom, and left to right on a line.",
  "2. Copy the text exactly as the page shows it. Do not change a word, a number, or a sign. Do not correct, explain, or add text.",
  "3. Write each tick box where it stands on its line: [x] for a ticked box, and [ ] for an empty box. A box with a tick, a cross, or a fill is ticked.",
  "4. Give a box state for every option of every tick list, including an option such as None, N/A, or Other.",
  "5. Write the cells of a table row on one line, in column order, with the box of each cell under its column header.",
  "6. Do not leave out a line, a label, or a box. Do not invent a line.",
].join("\n");

const SYSTEM = `${TASK}\n\n${RULES}`;

// The use of the pages. A page of a specification has a prompt of its own, because the build reads its tables by code (spec-checklist.ts), and
// a table then needs its cells (slice 11 Task 35). The prompt of a submission has measured results, so it stays as it is.
export type PageDocument = "submission" | "specification";

function replaced(text: string, old: string, next: string): string {
  if (!text.includes(old)) throw new Error("The prompt of read-page does not have the words that a specification changes.");
  return text.replace(old, () => next);
}

const SPECIFICATION_SYSTEM = replaced(
  replaced(SYSTEM, "one page of a broker submission for an insurance quote in SchemeServe Assist", "one page of the specification of an insurance question set in SchemeServe Assist"),
  "5. Write the cells of a table row on one line, in column order, with the box of each cell under its column header.",
  '5. Write each row of a table as one line, in column order, with "|" before, between, and after its cells: "| Berth | Text | Yes |". Leave an empty cell empty. Write a cell of more than one line on the one line. After the header row, add one line with "---" for each column: "| --- | --- | --- |". Do not write a list or a paragraph as a table.',
);
const SYSTEMS: Readonly<Record<PageDocument, string>> = { submission: SYSTEM, specification: SPECIFICATION_SYSTEM };

// The text of the user message. The option words are words from the text layer that stand next to a tick box. They
// go in the prompt only when the page has them.
function userText(options: readonly string[]): string {
  if (options.length === 0) return "The image is one page. Give its lines.";
  return [
    "The image is one page. Give its lines.",
    `The text layer of the page has these option words next to tick boxes, in page order: ${options.map((word) => JSON.stringify(word)).join(", ")}.`,
    "Give a box state, [x] or [ ], next to each of these option words.",
  ].join("\n");
}

export function readPageMessages(image: string, options: readonly string[], document: PageDocument = "submission"): [ChatMessage, ImageMessage] {
  return [
    { role: "system", content: SYSTEMS[document] },
    {
      role: "user",
      content: [
        { type: "text", text: userText(options) },
        { type: "image_url", image_url: { url: image } },
      ],
    },
  ];
}

// The estimate of the tokens of a text: its UTF-8 bytes divided by 3, as the act route estimates a prompt. A token of
// English text is often longer than 3 bytes, so the estimate is usually high.
const BYTES_PER_TOKEN = 3;

// The model request of one page: the messages, the vision model, the bare json_schema, and max_tokens at the room left
// in the window. The default max_tokens of the model is 256 tokens, so the request sets it: the window less the image
// reserve and a high estimate of the text tokens. The act route and the eval Worker send this request, so that a live
// run of the eval Worker measures what the act route sends.
export function readPageRequest(image: string, options: readonly string[], document: PageDocument = "submission"): ModelRequest & { maxTokens: number } {
  const messages = readPageMessages(image, options, document);
  const [system, user] = messages;
  const text = [system.content, ...user.content.flatMap((part) => (part.type === "text" ? [part.text] : []))].join("\n");
  const tokens = Math.ceil(new TextEncoder().encode(text).length / BYTES_PER_TOKEN);
  return {
    task: "read-page",
    model: VISION_MODEL,
    messages,
    output: { method: "json_schema", schema: READ_PAGE_SCHEMA },
    maxTokens: VISION_WINDOW_TOKENS - VISION_IMAGE_TOKENS - tokens,
  };
}

const MAX_OPTION_WORDS = 1000;
const MAX_OPTION_CHARS = 80;
// A PNG or JPEG data URI. The base64 alphabet only, with up to two "=" at the end.
const IMAGE_URI = /^data:image\/(png|jpeg);base64,([A-Za-z0-9+/]+={0,2})$/;
// The first bytes of each image type, as base64 decodes them.
const IMAGE_MAGIC: Readonly<Record<"png" | "jpeg", readonly number[]>> = { png: [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], jpeg: [0xff, 0xd8, 0xff] };
const CONTROL = /[\u0000-\u001f\u007f]/;

// True when the base64 text starts with the bytes of the image type.
function hasMagic(data: string, kind: "png" | "jpeg"): boolean {
  let bytes: string;
  try {
    bytes = atob(data.slice(0, 12));
  } catch {
    return false;
  }
  return IMAGE_MAGIC[kind].every((byte, index) => bytes.charCodeAt(index) === byte);
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

// The image and the option words of a read-page body, or the text of a 400. The body holds image, options, and the
// keys of extra only. The image is a PNG or JPEG data URI of at most PAGE_IMAGE_MAX_CHARS characters, with the bytes of
// its type. The options are at most 1000 words of at most 80 characters, with no control character.
export function readPageInput(body: Record<string, unknown>, extra: readonly string[]): { image: string; options: string[] } | string {
  const keys = ["image", "options", ...extra];
  if (Object.keys(body).some((key) => !keys.includes(key))) return `The read-page body can hold only ${keys.join(", ")}.`;
  const { image, options } = body;
  if (typeof image !== "string") return "image must be a PNG or JPEG data URI.";
  if (image.length > PAGE_IMAGE_MAX_CHARS) return `image can hold no more than ${PAGE_IMAGE_MAX_CHARS} characters.`;
  const match = IMAGE_URI.exec(image);
  if (match === null || match[2]!.length % 4 !== 0) return "image must be a PNG or JPEG data URI.";
  if (!hasMagic(match[2]!, match[1] as "png" | "jpeg")) return "image must hold the bytes of its type.";
  if (!Array.isArray(options) || options.length > MAX_OPTION_WORDS) return `options must be a list of no more than ${MAX_OPTION_WORDS} words.`;
  for (const word of options) {
    if (typeof word !== "string" || word === "" || word.length > MAX_OPTION_CHARS || CONTROL.test(word))
      return `Each option must be a word of no more than ${MAX_OPTION_CHARS} characters.`;
  }
  return { image, options: [...options] as string[] };
}

// The lines of a read-page reply, read strictly: an object with exactly lines, a list of text. Null for any other value.
export function readPageLines(value: unknown): string[] | null {
  if (!isObject(value) || Object.keys(value).length !== 1 || !Array.isArray(value.lines)) return null;
  return value.lines.every((line): line is string => typeof line === "string") ? [...value.lines] : null;
}
