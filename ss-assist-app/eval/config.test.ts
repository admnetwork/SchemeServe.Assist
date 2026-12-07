import { describe, expect, it } from "vitest";
import { parse } from "smol-toml";
// The API Worker config holds the AI binding and the model (slice 14 Phase 0).
import mainSource from "../wrangler.api.toml?raw";
import source from "./wrangler.toml?raw";

type Table = Record<string, unknown>;

const config = parse(source) as Table;
const main = parse(mainSource) as Table;

function table(parent: Table | undefined, key: string): Table | undefined {
  const value = parent?.[key];
  return typeof value === "object" && value !== null && !Array.isArray(value) ? (value as Table) : undefined;
}

describe("eval/wrangler.toml", () => {
  it("is a local eval Worker with no route, no deploy environment, no workers.dev URL, and no preview URL", () => {
    expect(config.name).toBe("ss-assist-eval-local");
    expect(config.main).toBe("worker.ts");
    expect(config).not.toHaveProperty("env");
    expect(config).not.toHaveProperty("routes");
    expect(config).not.toHaveProperty("route");
    expect(config.workers_dev).toBe(false);
    expect(config.preview_urls).toBe(false);
    expect(config).not.toHaveProperty("assets");
  });

  it("has the AI binding and the model of the main config", () => {
    expect(table(config, "ai")).toEqual({ binding: "AI" });
    const devModel = table(table(table(main, "env"), "dev"), "vars")?.AI_MODEL;
    expect(typeof devModel).toBe("string");
    expect(table(config, "vars")).toEqual({ AI_MODEL: devModel });
  });

  // The copy leaves out eval/, so the log test of the Workers repo never sees this file. No logs block is needed.
  it("has no observability block", () => {
    expect(config).not.toHaveProperty("observability");
  });
});
