import { describe, expect, it } from "vitest";
import { recording } from "../../../test/recordings";
import { MAX_AUDIO_BYTES, MAX_NAME_CHARACTERS, MAX_NAMES, MAX_NAMES_BYTES, readTranscribeRequest } from "./transcribe";

// Synthetic values only.
const body = (over: Record<string, unknown> = {}) => ({ audio: recording("webm"), type: "audio/webm;codecs=opus", language: "en", names: ["Roof type"], ...over });

describe("readTranscribeRequest", () => {
  it.each([
    ["Chrome and Edge", "audio/webm;codecs=opus", "webm"],
    ["Safari", "audio/mp4", "mp4"],
    ["Safari with a codec", "audio/mp4; codecs=mp4a.40.2", "mp4"],
    ["Firefox", "audio/ogg; codecs=opus", "ogg"],
    ["another case", "Audio/WebM", "webm"],
  ] as const)("accepts the recording of %s", (_, type, kind) => {
    const audio = recording(kind);
    expect(readTranscribeRequest(body({ type, audio }))).toEqual({ ok: true, request: { audio, audioBytes: 60, language: "en", names: ["Roof type"] } });
  });

  it("accepts a request with no names, and trims a name", () => {
    const { names: _, ...rest } = body();
    expect(readTranscribeRequest(rest)).toMatchObject({ ok: true, request: { names: [] } });
    expect(readTranscribeRequest(body({ names: ["  Roof type "] }))).toMatchObject({ ok: true, request: { names: ["Roof type"] } });
  });

  it("accepts names up to the byte limit, in any script", () => {
    const names = ["ა".repeat(20), "ბ".repeat(20), "a".repeat(MAX_NAMES_BYTES - 120)];
    expect(readTranscribeRequest(body({ names }))).toMatchObject({ ok: true, request: { names } });
    expect(readTranscribeRequest(body({ names: [...names, "a"] }))).toMatchObject({ ok: false, error: "bad_request" });
  });

  it("accepts a recording at the size limit, and refuses one byte more", () => {
    expect(readTranscribeRequest(body({ audio: recording("webm", MAX_AUDIO_BYTES) }))).toMatchObject({ ok: true, request: { audioBytes: MAX_AUDIO_BYTES } });
    expect(readTranscribeRequest(body({ audio: recording("webm", MAX_AUDIO_BYTES + 1) }))).toMatchObject({ ok: false, error: "too_large" });
  });

  it.each<[string, Record<string, unknown>]>([
    ["another type", { type: "audio/wav" }],
    ["a video", { type: "video/webm" }],
    ["a type that does not match the first bytes", { type: "audio/mp4" }],
    ["bytes that are not a recording", { audio: btoa("This text is not a recording.") }],
    ["the later part of a cut recording", { audio: btoa("Z".repeat(60)) }],
  ])("refuses %s as an unsupported type", (_, over) => {
    expect(readTranscribeRequest(body(over))).toMatchObject({ ok: false, error: "unsupported_type" });
  });

  it.each<[string, unknown]>([
    ["a body that is not an object", []],
    ["null", null],
    ["an unknown key", body({ prompt: "Say this" })],
    ["a type that is not text", body({ type: 1 })],
    ["no audio", body({ audio: "" })],
    ["audio that is not base64", body({ audio: "GkXf*w==" })],
    ["base64 with a wrong length", body({ audio: "GkXfo" })],
    ["another language", body({ language: "xx" })],
    ["no language", body({ language: undefined })],
    ["names that are not a list", body({ names: "Roof type" })],
    ["a name that is not text", body({ names: [1] })],
    ["an empty name", body({ names: [" "] })],
    ["a name with a line break", body({ names: ["Roof\ntype"] })],
    ["a long name", body({ names: ["a".repeat(MAX_NAME_CHARACTERS + 1)] })],
    ["too many names", body({ names: Array.from({ length: MAX_NAMES + 1 }, () => "a") })],
    ["too many bytes in all", body({ names: Array.from({ length: MAX_NAMES }, () => "a".repeat(Math.floor(MAX_NAMES_BYTES / MAX_NAMES) + 1)) })],
    ["20 short names in Georgian, which have 100 characters and 300 bytes", body({ names: Array.from({ length: MAX_NAMES }, () => "სახლი") })],
  ])("refuses %s", (_, value) => {
    expect(readTranscribeRequest(value)).toMatchObject({ ok: false, error: "bad_request" });
  });

  it("never holds a value of the request in a message", () => {
    for (const over of [{ names: ["Secret\nname"] }, { type: "audio/secret" }, { language: "secret" }, { secret: 1 }]) {
      expect(JSON.stringify(readTranscribeRequest(body(over)))).not.toMatch(/secret/i);
    }
  });
});
