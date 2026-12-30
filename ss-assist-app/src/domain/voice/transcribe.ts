// The body of POST /apps/assist/api/transcribe (slice 13 Task 24): { audio, type, language, names? }. The page and the
// Worker share the limits. The answer is { text, audioMs, speechMs, unsure,
// overlapWords }.
//
// - audio: the whole recording in base64. Whisper takes base64, so the Worker changes nothing. Each part must be a complete
//   recording: stop the recorder and start it again. A later chunk of MediaRecorder has no header, and Whisper refuses it.
// - type: the mimeType of the MediaRecorder. The first bytes must match it.
// - names: names of questions, pages, and options of the open scheme, for the spelling. The Worker cannot tell a name from
//   client data. So the page must take each name from the question set, and never from a case, an answer, or a submission.

// The recordings that the browsers make: webm with Opus (Chrome, Edge, and Safari from 18.4), mp4 with AAC (Safari), and
// ogg with Opus (Firefox). docs/model-results.md has the sources, and the probe sent all three to Whisper.
const KIND_OF_TYPE: Readonly<Record<string, "webm" | "mp4" | "ogg">> = { "audio/webm": "webm", "audio/mp4": "mp4", "audio/ogg": "ogg" };

// The first bytes of each container: the EBML header, the ftyp box after its size, and the Ogg page.
const FIRST_BYTES: Readonly<Record<"webm" | "mp4" | "ogg", { at: number; text: string }>> = {
  webm: { at: 0, text: "\x1a\x45\xdf\xa3" },
  mp4: { at: 4, text: "ftyp" },
  ogg: { at: 0, text: "OggS" },
};

// Our limit, not one of the model: the probe sent 23 MB and 5 minutes, and Whisper accepted both. A part of 60 seconds at
// 128 kbit/s has 1 to 1.6 MB, so 4 MiB leaves room for a higher bit rate.
// The page sends parts of about 28 seconds (src/ui/voice/recording.ts). The Worker limits only the size, so a file with a low bit rate can be much
// longer. At about 6 kbit/s, 4 MiB holds about 90 minutes.
export const MAX_AUDIO_BYTES = 4 * 1024 * 1024;

// Whisper keeps only the last 223 tokens of a prompt, and it repeated a prompt of 120 names in place of the speech. So the
// names stay few and short. The limit in all is in UTF-8 bytes, because a token has at least one byte. So the names cannot
// push the insurance terms out of the prompt, in any script (src/worker/prompts/transcribe.test.ts has the count).
export const MAX_NAMES = 20;
export const MAX_NAME_CHARACTERS = 60;
export const MAX_NAMES_BYTES = 130;

// The tests of the probe are in English only.
export const TRANSCRIBE_LANGUAGES = ["en"] as const;

export type TranscribeLanguage = (typeof TRANSCRIBE_LANGUAGES)[number];

export type TranscribeRequestBody = { audio: string; type: string; language: TranscribeLanguage; names?: readonly string[] };

// text is empty when the model found no speech. The voice filter can also remove quiet speech. audioMs is the length of the recording, and speechMs is the length that
// the voice filter kept. Each one is null when the model did not give it. unsure is true when the marks of the model say that
// it can have invented or lost words. overlapWords is the count of the words that start in the overlap with the part before
// (wordsInOverlap), or null when the model gave no times.
export type TranscribeAnswer = { text: string; audioMs: number | null; speechMs: number | null; unsure: boolean; overlapWords: number | null };

export type ReadTranscribeRequest =
  | { ok: true; request: { audio: string; audioBytes: number; language: TranscribeLanguage; names: string[] } }
  | { ok: false; error: "bad_request" | "unsupported_type" | "too_large"; message: string };

const KEYS = ["audio", "type", "language", "names"];
const BASE64 = /^[A-Za-z0-9+/]+={0,2}$/;
const CONTROL = /[\u0000-\u001f\u007f-\u009f\u2028\u2029]/;

const bad = (message: string): ReadTranscribeRequest => ({ ok: false, error: "bad_request", message });

// The names, or a text that says what is wrong. The text never holds a name.
function readNames(value: unknown): string[] | string {
  if (value === undefined) return [];
  if (!Array.isArray(value) || value.length > MAX_NAMES) return `names must be a list of at most ${MAX_NAMES} names.`;
  const names: string[] = [];
  for (const item of value) {
    const name = typeof item === "string" ? item.trim() : "";
    if (name === "" || name.length > MAX_NAME_CHARACTERS || CONTROL.test(name)) return `Each name must be one line of 1 to ${MAX_NAME_CHARACTERS} characters.`;
    names.push(name);
  }
  if (new TextEncoder().encode(names.join("")).length > MAX_NAMES_BYTES) return `The names can have at most ${MAX_NAMES_BYTES} bytes in all, in UTF-8.`;
  return names;
}

export function readTranscribeRequest(body: unknown): ReadTranscribeRequest {
  if (typeof body !== "object" || body === null || Array.isArray(body)) return bad("The body must be an object.");
  if (Object.keys(body).some((key) => !KEYS.includes(key))) return bad(`The body can hold only ${KEYS.join(", ")}.`);
  const { audio, type, language: given, names: list } = body as Record<string, unknown>;
  if (typeof type !== "string") return bad("type must be the media type of the recording.");
  const language = TRANSCRIBE_LANGUAGES.find((item) => item === given);
  if (language === undefined) return bad(`language must be ${TRANSCRIBE_LANGUAGES.join(" or ")}.`);
  const names = readNames(list);
  if (typeof names === "string") return bad(names);
  if (typeof audio !== "string" || audio.length % 4 !== 0 || !BASE64.test(audio)) return bad("audio must be a recording in base64.");

  const audioBytes = (audio.length / 4) * 3 - (audio.endsWith("==") ? 2 : audio.endsWith("=") ? 1 : 0);
  if (audioBytes > MAX_AUDIO_BYTES) return { ok: false, error: "too_large", message: "The recording is too large. Record a shorter part." };
  const essence = type.split(";")[0]!.trim().toLowerCase();
  const kind = Object.hasOwn(KIND_OF_TYPE, essence) ? KIND_OF_TYPE[essence] : undefined;
  const first = kind === undefined ? undefined : FIRST_BYTES[kind];
  if (first === undefined || !atob(audio.slice(0, 16)).startsWith(first.text, first.at)) {
    return { ok: false, error: "unsupported_type", message: "Assist can read a recording in webm, mp4, or ogg only." };
  }
  return { ok: true, request: { audio, audioBytes, language, names } };
}
