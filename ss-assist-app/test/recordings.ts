// Made-up recordings. Each one has the first bytes of its container, and then bytes that hold no speech.
export type RecordingKind = "webm" | "mp4" | "ogg";

const START: Readonly<Record<RecordingKind, readonly number[]>> = {
  webm: [0x1a, 0x45, 0xdf, 0xa3],
  mp4: [0, 0, 0, 0x1c, 0x66, 0x74, 0x79, 0x70, 0x69, 0x73, 0x6f, 0x35],
  ogg: [0x4f, 0x67, 0x67, 0x53],
};

export function recording(kind: RecordingKind, bytes = 60): string {
  const data = Buffer.alloc(bytes, 0x5a);
  data.set(START[kind]);
  return data.toString("base64");
}

// The reply of Whisper, in the shape that the probe of slice 13 Task 24 recorded on 2026-12-24. The platform gives zero
// tokens, because it bills the length of the audio.
export function whisperReply(text: string, seconds = 60, speechSeconds = seconds, segments: readonly object[] = [{}]): Record<string, unknown> {
  return {
    transcription_info: { language: "en", language_probability: 1, duration: seconds, duration_after_vad: speechSeconds },
    text,
    word_count: text.split(" ").length,
    segments: segments.map((marks) => ({ start: 0, end: Math.min(seconds, text.split(" ").length * 0.4), text, temperature: 0, avg_logprob: -0.1, compression_ratio: 1.1, no_speech_prob: 0, words: [], word_count: 1, ...marks })),
    vtt: `WEBVTT\n\n${text}`,
    usage: { prompt_tokens: 0, completion_tokens: 0, total_tokens: 0, prompt_tokens_details: { cached_tokens: 0 }, neurons: 46.63 },
  };
}
