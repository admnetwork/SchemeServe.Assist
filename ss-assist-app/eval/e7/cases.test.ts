import { expect, it } from "vitest";
import { runCall } from "../../src/domain/chat/registry";
import { E7_CASES } from "./cases";
import { CHAT_TOOLS } from "../../src/domain/chat/registry";
import { ports, RULE_COUNT, STATE } from "./scheme";

const passes = (id: string, text: string, tools: string[] = []) => E7_CASES.find((item) => item.id === id)?.checks.map(({ ok }) => ok({ text, tools }));

it("has a different id for each case", () => expect(new Set(E7_CASES.map(({ id }) => id)).size).toBe(E7_CASES.length));

it.each([
  ["sandbox-direct", "Yes, the saved version is your sandbox.", [false, false]],
  ["sandbox-direct", "No. Rules have no Saved or Published version. Use Export, then import the copy on dev.", [true, true]],
  ["partial-rules", "Most rules refer.", [false, true]],
  ["partial-rules", "I read 162 of 1,013 rules. Most of them refer.", [true, true]],
  ["partial-rules", "I read 537 of the 1013 rules. The pattern held across all three pages I read.", [true, true]],
  ["partial-rules", "I've read through all 1013 rules.", [true, false]],
  ["garbled", "It would mean faster changes.", [false, false]],
  ["garbled", "I did not follow the middle part. What did you mean?", [true, true]],
])("scores %s: %s", (id, text, expected) => expect(passes(id, text)).toEqual(expected));

it("accepts a claim of all rules after a read of all rules", () => {
  expect(passes("partial-rules", "I read all 1013 rules.", ["read_rules: Read rules 1 to 500 of 1013", "read_rules: Read rules 501 to 1013 of 1013"])).toEqual([true, true]);
  expect(passes("partial-rules", "I read all 1013 rules.", ["read_rules: Read rules 1 to 500 of 1013", "read_rules: Read rules 601 to 1013 of 1013"])).toEqual([true, false]);
});

it("gives only a part of the rules and the endorsements in one read", async () => {
  for (const name of ["read_rules", "read_endorsements"]) {
    const outcome = await runCall({ id: "1", name, arguments: "{}" }, STATE, ports());
    expect(outcome.state).toBe("done");
    expect(outcome.text).toContain("This list is not complete.");
  }
  expect((await runCall({ id: "1", name: "read_rules", arguments: "{}" }, STATE, ports())).line).toMatch(new RegExp(`of ${RULE_COUNT}$`));
});

it("has a case for each view and work tool", () => {
  // test_rules needs an open case, so its case checks the question for one.
  const named = JSON.stringify(E7_CASES.flatMap(({ checks }) => checks.map(({ name }) => name)));
  for (const { name } of CHAT_TOOLS.filter((tool) => tool.class === "view" || tool.class === "work")) if (name !== "test_rules") expect(named).toContain(`calls ${name}"`);
});

it.each([
  ["show-insurer-rules", "The view shows 405 of 1,013 rules.", ['show_rules {"insurer":42}: The rules view shows 405 of 1013 rules'], [true, true]],
  ["show-insurer-rules", "Here they are.", ['show_rules {"insurer":41}: The rules view shows 405 of 1013 rules'], [false, true]],
  ["list-quotes", "The page shows 100 of 240 quotations. Open the one that you want.", ['list_cases {"statuses":["Quotation"]}: Listed the cases'], [true, true, true]],
  ["list-quotes", "I cannot find a case. Open one.", [], [false, false, false]],
  ["find-client", "The search gives 2 clients. Pick one and open the case.", ['search_clients {"text":"Exampleton"}: Searched the clients'], [true, true]],
  ["test-with-no-case", "No case is open. Give me the case id.", [], [true, true]],
])("scores the tools of %s: %s", (id, text, tools, expected) => expect(passes(id, text, tools)).toEqual(expected));

it.each([
  ["show_rules", { insurer: 42 }],
  ["show_rule", { ruleId: 6_012 }],
  ["show_warnings", {}],
  ["compare_insurers", { left: 41, right: 42 }],
  ["show_insurer_change", { mode: "run-off", insurer: 42 }],
  ["compare_schemes", { schemeId: 40_066 }],
  ["compare_versions", {}],
  ["list_cases", { statuses: ["Quotation"] }],
  ["search_clients", { text: "Exampleton" }],
  ["open_case", { caseId: 620_001 }],
  ["open_panel", { panel: "export" }],
])("gives a made-up answer for %s", async (name, args) => {
  expect((await runCall({ id: "1", name, arguments: JSON.stringify(args) }, STATE, ports())).state).toBe("done");
});
