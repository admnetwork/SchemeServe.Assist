// The prompt of the read-page task of the act route (slice 5 Task 18c, Nic's decisions of 2026-11-28). The vision
// model gets an image of one PDF page that code could not read, and gives the text of the page in reading order, with
// each tick box as "[x]" or "[ ]" where it stands. The spike of 2026-11-27 showed that the model reads the ticks, the
// labels, and the table cells, and that it dropped the option "None" from both tick lists. So the prompt names the
// option words of the text layer, and code checks the reply against them (src/domain/ingest/page-vision.ts).
//
// The prompt sets no token cap and no reasoning setting. The act route sets max_tokens to the room left in the window,
// because the default of the model is 256 tokens (src/worker/model.ts).

import type { ChatMessage, ImageMessage, JsonSchema } from "../model";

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

export function readPageMessages(image: string, options: readonly string[]): [ChatMessage, ImageMessage] {
  return [
    { role: "system", content: SYSTEM },
    {
      role: "user",
      content: [
        { type: "text", text: userText(options) },
        { type: "image_url", image_url: { url: image } },
      ],
    },
  ];
}
