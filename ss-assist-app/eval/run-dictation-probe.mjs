// The dictation probe: long made-up speech in parts, through Whisper and the join of the page (slice 13).
// Run it with Node 22 from ss-assist-app/: node eval/run-dictation-probe.mjs <arm,...> <talk,...>. Start the eval Worker first:
// pnpm eval:worker. It needs espeak-ng and ffmpeg. No recording holds the voice of a person, and each text is made up.
// The script makes one call at a time, and stops after MAX_CALLS.
// "node eval/run-dictation-probe.mjs score" makes no call. It joins the texts of the last run of each talk and arm again, and
// scores them. Use it after a change to the join.
//
// The output folder inputs/eval-runs/<YYYY-MM-DD>-dictation-probe/ gets each talk as wav, dictation-probe.jsonl with one line
// for each call, and scores.jsonl with one line for each talk and arm. Git ignores inputs/. Never commit a results file.

import { execFileSync } from "node:child_process";
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { afterOverlap, insertSpoken, OVERLAP_MS, wordsInOverlap } from "../src/domain/voice/spoken-text.ts";
import { refuseOtherRuns } from "./active-runs.ts";
import { scoreDictation } from "./dictation-score.ts";

const BASE = "http://localhost:8790";
const MAX_CALLS = 40;
const OVERLAP_S = OVERLAP_MS / 1000;
const root = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");
const outDir = join(root, "inputs", "eval-runs", `${new Date().toISOString().slice(0, 10)}-dictation-probe`);
// The product prompt with no names (src/worker/prompts/transcribe.ts).
const PROMPT = "Insurance terms: underwriter, proposer, endorsement, excess, indemnity, sum insured, bordereau, inception, mid-term adjustment, reinstatement, declinature, subsidence.";

const ARMS = {
  "60": { part: 60, query: {} },
  "60-false": { part: 60, query: { condition: "false" } },
  "28": { part: 28, query: {} },
  "28-false": { part: 28, query: { condition: "false" } },
};

const WORKSHOP = `So what I want to do here is explain how we look at a small workshop, because the new people keep asking me about it.
First of all we look at the building itself, and whether the roof is timber or steel, and who else uses the yard.
If there is a paint store then I want to know how they keep the thinners, and whether somebody checks the store at night.
Most of them say yes to that question, but when the surveyor goes out he finds the door open, so I do not trust the answer on its own.
Then we come to the heating, and that is where most of our losses came from over the last few winters.
A waste oil heater is fine if they clean it every week, but nobody writes it down, so ask for the log.
The next thing is the people. Some of them use a labour agency, and then the wages on the form are far too low.
What I normally do is phone the broker and say, look, does this figure have the agency staff in it or not.
If he does not know, I put the endorsement on and raise the excess, and we talk about it again at renewal.
I would also like the system to warn me when the turnover goes up and the wages stay the same, because that is usually a mistake.
And please do not let anybody bind the case when the survey is still open, even when the broker is in a hurry.
The last point is the vehicles in the yard at night. The keys must be in a safe, not on a hook behind the counter.
I think that is everything for the workshop, and tomorrow I will do the same for the car wash.`;
const HOLIDAY = `Okay, this one is about the holiday cottages, and why the questions are in such a strange order.
Years ago we only had owners with one cottage each, so the first page asks about the owner and not about the property.
Now we see farms with a whole row of cottages, and a swimming pool, and sometimes a tree house as well.
The broker types the same answer again and again, and by the end he does not read the question any more.
So my idea is that we ask once for the whole site, and then only ask about the cottage that is different.
The pool needs its own page, because we want to know about the fence, the depth, and who tests the water in the morning.
If guests bring a dog that is not a problem for us, but it is a problem if there is a lake with no barrier.
Hot tubs are the thing that worries me most, since the insurer had a very bad claim after a guest became ill.
The insurer now wants a written plan for the water, and a named person who signs it.
When there is no plan we decline, and I would like the wording of that message to be a little more friendly.
Fires and stoves come next. Somebody must sweep the chimney before the season starts, and keep the certificate.
We never ask for the certificate at the quote, only after inception, because the brokers complained about it.
And if the cottage stays empty over the winter, the water must be off, or the escape of water cover stops.`;

const office = "aecho=0.8:0.7:35|70|110:0.45|0.3|0.2";
// noise is the level of pink noise. voices is the level of a second talk behind the first one. filter shapes the voice.
const TALKS = {
  "clean": { text: WORKSHOP, rate: 150 },
  "noise": { text: HOLIDAY, rate: 165, noise: 0.08 },
  "loud-noise": { text: WORKSHOP, rate: 165, noise: 0.25 },
  "low-level": { text: HOLIDAY, rate: 160, filter: "volume=-34dB", noise: 0.002 },
  "fast-slurred": { text: WORKSHOP, rate: 270, filter: `lowpass=f=2200,${office}`, noise: 0.02 },
  "speed-changes": { text: HOLIDAY, rate: 175, speeds: true, filter: office, noise: 0.03 },
  "pauses": { text: WORKSHOP, rate: 190, pauses: true, filter: office, noise: 0.03 },
  "voices": { text: HOLIDAY, rate: 170, voices: 0.25, filter: office },
  "far-away": { text: WORKSHOP, rate: 200, pauses: true, filter: "volume=-22dB,lowpass=f=1600,aecho=0.8:0.8:60|130|210:0.6|0.5|0.4", noise: 0.012 },
  // The person turns away from the microphone for some time, and then comes back.
  "turns-away": { text: WORKSHOP, rate: 175, filter: "volume=-23dB:enable='between(t,28,52)',lowpass=f=1700:enable='between(t,28,52)'," + office, noise: 0.01 },
  // The same, but nearer: the text of the middle is hard to read, and not too quiet for the model.
  "turns-half": { text: WORKSHOP, rate: 185, filter: "volume=-17dB:enable='between(t,28,52)',lowpass=f=1500:enable='between(t,28,52)',aecho=0.8:0.8:60|130|210:0.5|0.4|0.3", noise: 0.01 },
  "worst": { text: HOLIDAY, rate: 230, speeds: true, pauses: true, filter: `lowpass=f=1900,${office}`, noise: 0.05, voices: 0.08 },
};

const run = (command, args, input) => execFileSync(command, args, { input, maxBuffer: 256 * 1024 * 1024, stdio: ["pipe", "pipe", "ignore"] });
const speak = (text, rate, voice) => run("espeak-ng", ["-m", "-v", voice, "-s", String(rate), "--stdout"], `<speak>${text}</speak>`);

function marked({ text, speeds, pauses }) {
  return text
    .split("\n")
    .map((line, at) => {
      // A pause of a different length after each 9 words, and then "erm".
      const words = pauses ? line.split(" ").map((word, n) => (n > 0 && n % 9 === 0 ? `<break time="${400 + ((at * 7 + n) % 5) * 500}ms"/> erm, ${word}` : word)) : line.split(" ");
      const spoken = words.join(" ");
      return speeds ? `<prosody rate="${[70, 150, 100, 190, 85][at % 5]}%">${spoken}</prosody>` : spoken;
    })
    .join("\n");
}

function makeTalk(name) {
  const file = join(outDir, `${name}.wav`);
  if (existsSync(file)) return file;
  const { rate, filter = "anull", noise = 0, voices = 0, ...talk } = TALKS[name];
  writeFileSync(join(outDir, "voice.wav"), speak(marked(talk), rate, "en-gb"));
  writeFileSync(join(outDir, "behind.wav"), speak(talk.text === WORKSHOP ? HOLIDAY : WORKSHOP, 160, "en-us+f3"));
  const graph = `[0:a]aresample=48000,${filter}[v];[1:a]aresample=48000,volume=${voices}[b];[v][b][2:a]amix=inputs=3:duration=first:normalize=0,alimiter=limit=0.95[out]`;
  run("ffmpeg", ["-hide_banner", "-y", "-i", join(outDir, "voice.wav"), "-i", join(outDir, "behind.wav"), "-f", "lavfi", "-i", `anoisesrc=r=48000:c=pink:a=${noise}:seed=7`, "-filter_complex", graph, "-map", "[out]", "-ac", "1", "-ar", "48000", file]);
  return file;
}

const lengthOf = (file) => (readFileSync(file).length - 44) / 2 / 48000;
// The recorder of the page makes webm with Opus at 64 kbit/s.
const cut = (file, from, seconds) => run("ffmpeg", ["-hide_banner", "-ss", String(from), "-t", String(seconds), "-i", file, "-c:a", "libopus", "-b:a", "64k", "-f", "webm", "-live", "1", "pipe:1"]);

function joinParts(replies) {
  let [box, before, at] = ["", "", 0];
  for (const reply of replies) {
    const text = reply.text.trim();
    const joined = afterOverlap(before, text, wordsInOverlap(reply.segments));
    if (joined.text !== "") ({ value: box, end: at } = insertSpoken(box, at, joined.text, joined.broken));
    before = text;
  }
  return box;
}

if (process.argv[2] === "score") {
  const replies = new Map();
  for (const line of readFileSync(join(outDir, "dictation-probe.jsonl"), "utf8").trim().split("\n")) {
    const { talk, arm, n, reply } = JSON.parse(line);
    if (n === 1) replies.set(`${talk} ${arm}`, []);
    if (reply) replies.get(`${talk} ${arm}`).push(reply);
  }
  for (const [name, parts] of replies) console.log(JSON.stringify({ name, ...scoreDictation(TALKS[name.split(" ")[0]].text, joinParts(parts)) }));
  process.exit(0);
}

const [armList = "", talkList = ""] = process.argv.slice(2);
const arms = armList.split(",");
const talks = talkList === "all" ? Object.keys(TALKS) : talkList.split(",");
for (const [given, known] of [[arms, ARMS], [talks, TALKS]]) for (const name of given) if (!Object.hasOwn(known, name)) throw new Error(`Give one or more of ${Object.keys(known).join(", ")}.`);
refuseOtherRuns(execFileSync("ps", ["-eo", "pid=,args="], { encoding: "utf8" }), process.pid);
mkdirSync(outDir, { recursive: true });

let calls = 0;
for (const talk of talks) {
  const file = makeTalk(talk);
  const seconds = lengthOf(file);
  for (const arm of arms) {
    const { part, query } = ARMS[arm];
    const replies = [];
    for (let from = 0, n = 1; from === 0 || from + OVERLAP_S < seconds; from += part - OVERLAP_S, n += 1) {
      if (calls === MAX_CALLS) throw new Error(`Stopped after ${MAX_CALLS} calls.`);
      calls += 1;
      const recording = cut(file, from, part);
      const response = await fetch(`${BASE}/transcribe-probe?${new URLSearchParams({ language: "en", prompt: PROMPT, vad: "true", ...query })}`, { method: "POST", body: recording });
      const result = await response.json();
      appendFileSync(join(outDir, "dictation-probe.jsonl"), `${JSON.stringify({ talk, arm, n, from, bytes: recording.length, httpStatus: response.status, ...result })}\n`);
      if (typeof result.reply?.text !== "string") throw new Error(`No text: ${JSON.stringify({ talk, arm, n, status: result.status, code: result.code, error: result.error })}`);
      replies.push(result.reply);
      const marks = (result.reply.segments ?? []).map((s) => [s.start, s.end, s.temperature, s.avg_logprob, s.compression_ratio].map((value) => Math.round(value * 100) / 100));
      console.log(JSON.stringify({ talk, arm, n, ms: result.atMs, marks }));
    }
    const box = joinParts(replies);
    const score = scoreDictation(TALKS[talk].text, box);
    appendFileSync(join(outDir, "scores.jsonl"), `${JSON.stringify({ talk, arm, seconds, ...score, text: box })}\n`);
    console.log(JSON.stringify({ talk, arm, seconds: Math.round(seconds), ...score }));
  }
}
console.log(`${calls} calls`);
