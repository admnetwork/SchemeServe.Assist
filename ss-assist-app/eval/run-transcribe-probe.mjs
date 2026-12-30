// The probe of Whisper (slice 13 Task 24). Run it with Node 22 from ss-assist-app/: pnpm eval:transcribe-probe [name...].
// Start the eval Worker first: pnpm eval:worker. A name picks one recording of RECORDINGS. With no name, all of them run.
// It needs espeak-ng and ffmpeg. espeak-ng makes the speech from rules, so no recording holds the voice of a person.
// Each text and each name is made up. The script makes one call at a time.
//
// The output folder inputs/eval-runs/<YYYY-MM-DD>-transcribe-probe/ gets each recording and transcribe-probe.jsonl, with
// one line for each call. Git ignores inputs/. Never commit a results file.

import { execFileSync } from "node:child_process";
import { appendFileSync, mkdirSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { refuseOtherRuns } from "./active-runs.ts";

const BASE = "http://localhost:8790";
const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");
const outDir = join(repoRoot, "inputs", "eval-runs", `${new Date().toISOString().slice(0, 10)}-transcribe-probe`);

const MINUTE = `This rule exists because the insurer had two large losses at bakeries with old ovens.
We ask for the age of the oven, and we refer the case when the oven is more than ten years old.
The endorsement for hot work applies to every joiner who uses a blow lamp away from the premises.
The excess goes up when the client had a claim in the last three years.
The insurer wants a survey for each property with a thatched roof, before the inception date.
Loss of rent is optional, and most brokers leave it out by mistake, so the question has a warning.
The indemnity limit for public liability is the same for each trade in this scheme.
Quillfeather Mutual takes the first half of the risk, and Osterby Lantern takes the rest.
A mid term adjustment never changes the premium for less than ten pounds.
The bordereau goes to the insurer in the first week of each month.
We decline a case when the building is empty for more than thirty days, and nobody checks it.`;
const NAMES = "The question Brindlewick Cover belongs to the page Quillfeather Risks. The insurer is Osterby Lantern.";
const TERMS = "Insurance terms: endorsement, excess, indemnity, bordereau, inception, mid-term adjustment.";
const PROMPT = `${TERMS} Names: Brindlewick Cover, Quillfeather Risks, Osterby Lantern.`;
const FILLER = "Names: " + Array.from({ length: 120 }, (_, n) => `Question ${n + 1} about the premises`).join(", ") + ".";

// The containers as a browser writes them: no length in the header of webm, and fragments in mp4.
const WEBM = ["-c:a", "libopus", "-b:a", "128k", "-f", "webm", "-live", "1"];
const MP4 = ["-c:a", "aac", "-b:a", "128k", "-f", "mp4", "-movflags", "frag_keyframe+empty_moov+default_base_moof"];
const OGG = ["-c:a", "libopus", "-b:a", "128k", "-f", "ogg"];
const MP4_OPUS = ["-c:a", "libopus", "-b:a", "128k", "-f", "mp4", "-movflags", "frag_keyframe+empty_moov+default_base_moof"];
const WAV = ["-c:a", "pcm_s16le", "-ar", "48000", "-ac", "2", "-f", "wav"];

const en = { language: "en" };
const silence = "anullsrc=r=48000:cl=mono";
const noise = "anoisesrc=r=48000:a=0.002:c=pink";
const RECORDINGS = {
  "minute-webm": { text: MINUTE, as: WEBM, query: { ...en, prompt: TERMS } },
  "minute-mp4": { text: MINUTE, as: MP4, query: { ...en, prompt: TERMS } },
  "minute-ogg": { text: MINUTE, as: OGG, query: { ...en, prompt: TERMS } },
  "short-mp4-opus": { text: NAMES, as: MP4_OPUS, query: en },
  "names-no-prompt": { text: NAMES, as: WEBM, query: en },
  "names-prompt": { text: NAMES, as: WEBM, query: { ...en, prompt: PROMPT } },
  "names-first-in-long-prompt": { text: NAMES, as: WEBM, query: { ...en, prompt: `${PROMPT} ${FILLER}` } },
  "names-last-in-long-prompt": { text: NAMES, as: WEBM, query: { ...en, prompt: `${FILLER} ${PROMPT}` } },
  "silence": { source: silence, seconds: 5, as: WEBM, query: en },
  "silence-prompt": { source: silence, seconds: 5, as: WEBM, query: { ...en, prompt: PROMPT } },
  "silence-prompt-vad": { source: silence, seconds: 5, as: WEBM, query: { ...en, prompt: PROMPT, vad: "true" } },
  "noise-prompt": { source: noise, seconds: 5, as: WEBM, query: { ...en, prompt: PROMPT } },
  "noise-prompt-vad": { source: noise, seconds: 5, as: WEBM, query: { ...en, prompt: PROMPT, vad: "true" } },
  "minute-webm-vad": { text: MINUTE, as: WEBM, query: { ...en, prompt: PROMPT, vad: "true" } },
  "speech-then-silence": { text: NAMES, as: WEBM, query: { ...en, prompt: PROMPT }, pad: 40 },
  "speech-then-silence-vad": { text: NAMES, as: WEBM, query: { ...en, prompt: PROMPT, vad: "true" }, pad: 40 },
  "no-header": { text: MINUTE, as: WEBM, query: en, cut: "tail" },
  "not-audio": { bytes: "This is not a recording.", query: en },
  "wav-12mb": { text: MINUTE, as: WAV, query: en },
  "wav-24mb": { text: MINUTE, as: WAV, query: en, repeat: 2 },
  "minutes-5": { text: MINUTE, as: WEBM, query: en, repeat: 5 },
};

const run = (command, args, input) => execFileSync(command, args, { input, maxBuffer: 256 * 1024 * 1024, stdio: ["pipe", "pipe", "ignore"] });

function record({ text, source, seconds, as, repeat = 1, cut, bytes, pad = 0 }) {
  if (bytes !== undefined) return Buffer.from(bytes);
  const from = text === undefined ? ["-f", "lavfi", "-t", String(seconds), "-i", source] : ["-i", "pipe:0"];
  const speech = text === undefined ? undefined : run("espeak-ng", ["-v", "en-gb", "-s", "150", "--stdout", Array(repeat).fill(text).join("\n")]);
  const recording = run("ffmpeg", ["-hide_banner", "-threads", "2", ...from, "-ar", "48000", "-ac", "1", ...(pad > 0 ? ["-af", `apad=pad_dur=${pad}`] : []), ...as, "pipe:1"], speech);
  return cut === "tail" ? recording.subarray(Math.floor(recording.length / 2)) : recording;
}

const picked = process.argv.slice(2);
const unknown = picked.filter((name) => !Object.hasOwn(RECORDINGS, name));
if (unknown.length > 0) throw new Error(`No recording has the name ${unknown.join(", ")}.`);
refuseOtherRuns(execFileSync("ps", ["-eo", "pid=,args="], { encoding: "utf8" }), process.pid);
mkdirSync(outDir, { recursive: true });
for (const name of picked.length > 0 ? picked : Object.keys(RECORDINGS)) {
  const recording = record(RECORDINGS[name]);
  const response = await fetch(`${BASE}/transcribe-probe?${new URLSearchParams(RECORDINGS[name].query)}`, { method: "POST", body: recording });
  const result = await response.json();
  appendFileSync(join(outDir, "transcribe-probe.jsonl"), `${JSON.stringify({ name, bytes: recording.length, httpStatus: response.status, ...result })}\n`);
  const { reply, ...rest } = result;
  const segments = (reply?.segments ?? []).map((s) => [s.start, s.end, s.no_speech_prob, s.avg_logprob, s.compression_ratio]);
  console.log(JSON.stringify({ name, bytes: recording.length, ...rest, keys: reply && Object.keys(reply), info: reply?.transcription_info, words: reply?.word_count, text: reply?.text, segments }));
}
