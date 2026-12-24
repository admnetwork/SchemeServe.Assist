import { describe, expect, it } from "vitest";
import { parse } from "smol-toml";
import { RATES } from "../domain/usage/rates";
import { CLEF, CLEF_FLASH } from "./decision";
import { WHISPER } from "./model";
import { VISION_MODEL } from "./prompts/read-page";

// Every model that the Worker can call must be in the rate table. Then a model call always gets neurons, and its
// usage event always passes checkUsageEvent (docs/specs/doing/slice-14-usage-cost-logging.md, The usage event).
// The glob reads each Worker config, so a config that a later phase adds is checked too.
const configs = import.meta.glob<string>("../../wrangler*.toml", { query: "?raw", import: "default", eager: true });

type Table = Record<string, unknown>;
const isTable = (value: unknown): value is Table => typeof value === "object" && value !== null && !Array.isArray(value);

// The AI_MODEL of the top-level vars and of the vars of each environment.
function configuredModels(source: string): string[] {
  const config = parse(source) as Table;
  const scopes: Table[] = [config, ...Object.values(isTable(config.env) ? config.env : {}).filter(isTable)];
  return scopes.flatMap((scope) => {
    const vars = isTable(scope.vars) ? scope.vars : {};
    return vars.AI_MODEL === undefined ? [] : [String(vars.AI_MODEL)];
  });
}

describe("the rate table covers every model of the Worker", () => {
  it("reads wrangler.toml and finds at least one AI_MODEL", () => {
    expect(Object.keys(configs)).toContain("../../wrangler.toml");
    expect(Object.values(configs).flatMap(configuredModels).length).toBeGreaterThan(0);
  });

  it.each(Object.entries(configs))("has each AI_MODEL of %s", (_path, source) => {
    expect(configuredModels(source).filter((model) => !Object.hasOwn(RATES.models, model))).toEqual([]);
  });

  it.each([CLEF, CLEF_FLASH, VISION_MODEL, WHISPER])("has the fixed model %s", (model) => {
    expect(Object.keys(RATES.models)).toContain(model);
  });
});
