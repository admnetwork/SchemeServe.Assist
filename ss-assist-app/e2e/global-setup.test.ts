import { mkdtempSync, rmSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import globalSetup, { recorderOptionsOf, workerVarFlags } from "./global-setup";

// The Playwright global setup of the e2e tests (slice 5 Task 28). It starts the recorder for record and replay mode, and
// does nothing in refuse mode, which is the mode of pnpm e2e.

const folders: string[] = [];

afterEach(() => {
  for (const folder of folders.splice(0)) rmSync(folder, { recursive: true, force: true });
});

function folder(): string {
  const path = mkdtempSync(join(tmpdir(), "assist-setup-"));
  folders.push(path);
  return path;
}

// A port that the system gave and that is free now.
function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const server = createServer();
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      server.close(() => (typeof address === "object" && address !== null ? resolve(address.port) : reject(new Error("No port."))));
    });
  });
}

describe("recorderOptionsOf", () => {
  it("gives no recorder in refuse mode or with no mode", () => {
    expect(recorderOptionsOf({})).toBeUndefined();
    expect(recorderOptionsOf({ ASSIST_E2E_AI_MODE: "refuse" })).toBeUndefined();
  });

  it("gives the record options with the output folder and the port", () => {
    expect(recorderOptionsOf({ ASSIST_E2E_AI_MODE: "record", ASSIST_E2E_RECORD_DIR: "/synthetic/out", ASSIST_E2E_RECORDER_PORT: "9100" })).toEqual({
      mode: "record",
      outDir: "/synthetic/out",
      port: 9100,
    });
  });

  it("gives the replay options with each recordings folder and the default port", () => {
    expect(recorderOptionsOf({ ASSIST_E2E_AI_MODE: "replay", ASSIST_E2E_RECORDINGS_DIR: ["/synthetic/a", "/synthetic/b"].join(delimiter) })).toEqual({
      mode: "replay",
      recordingsDirs: ["/synthetic/a", "/synthetic/b"],
      port: 8792,
    });
  });

  it("stops with a reason for an unknown mode, a missing folder, or a bad port", () => {
    expect(() => recorderOptionsOf({ ASSIST_E2E_AI_MODE: "live" })).toThrow(/ASSIST_E2E_AI_MODE/);
    expect(() => recorderOptionsOf({ ASSIST_E2E_AI_MODE: "record" })).toThrow(/ASSIST_E2E_RECORD_DIR/);
    expect(() => recorderOptionsOf({ ASSIST_E2E_AI_MODE: "replay" })).toThrow(/ASSIST_E2E_RECORDINGS_DIR/);
    expect(() => recorderOptionsOf({ ASSIST_E2E_AI_MODE: "record", ASSIST_E2E_RECORD_DIR: "/synthetic/out", ASSIST_E2E_RECORDER_PORT: "0" })).toThrow(/ASSIST_E2E_RECORDER_PORT/);
  });
});

describe("workerVarFlags", () => {
  it("gives no flag in refuse mode, so the default run does not change", () => {
    expect(workerVarFlags({})).toBe("");
    expect(workerVarFlags({ ASSIST_E2E_AI_MODE: "refuse" })).toBe("");
  });

  it("gives the mode and the loopback recorder URL to the Worker", () => {
    expect(workerVarFlags({ ASSIST_E2E_AI_MODE: "replay", ASSIST_E2E_RECORDINGS_DIR: "/synthetic/a" })).toBe(" --var E2E_AI_MODE:replay --var E2E_RECORDER_URL:http://127.0.0.1:8792");
  });
});

describe("globalSetup", () => {
  it("does nothing in refuse mode", async () => {
    expect(await globalSetup(undefined, {})).toBeUndefined();
  });

  it("starts the recorder in record mode and gives a teardown that stops it", async () => {
    const out = folder();
    const port = await freePort();
    const teardown = await globalSetup(undefined, { ASSIST_E2E_AI_MODE: "record", ASSIST_E2E_RECORD_DIR: out, ASSIST_E2E_RECORDER_PORT: String(port) });
    expect(typeof teardown).toBe("function");
    const response = await fetch(`http://127.0.0.1:${port}/misses`);
    expect(response.status).toBe(200);
    await teardown?.();
    await expect(fetch(`http://127.0.0.1:${port}/misses`)).rejects.toThrow();
  });

  it("takes the mode that the config chose from the metadata, so pnpm e2e starts the replay recorder", async () => {
    const port = await freePort();
    const teardown = await globalSetup({ metadata: { aiEnv: { ASSIST_E2E_AI_MODE: "replay", ASSIST_E2E_RECORDINGS_DIR: folder() } } }, { ASSIST_E2E_RECORDER_PORT: String(port) });
    expect(typeof teardown).toBe("function");
    expect((await fetch(`http://127.0.0.1:${port}/status`)).status).toBe(200);
    await teardown?.();
  });
});
