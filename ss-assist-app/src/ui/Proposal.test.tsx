// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ENVIRONMENTS } from "../domain/environments";
import type { Proposal } from "../domain/proposal";
import { makeProposal, makeStep } from "../../test/make-proposal";
import { ContextPart } from "./ContextPart";
import { DebugProvider } from "./debug";
import { ProposalView, type SessionItem } from "./Proposal";
import type { ConfirmProgress } from "../jobs/useConfirm";
import { validSet } from "../../test/question-set-builder";
import { checkIssues, runChecks } from "../domain/checks/run-checks";
import { failed, notEvaluated, passed, type CheckInput } from "../domain/checks/types";
import { buildNameIndex } from "../domain/question-set/names";

function checkInput(): CheckInput {
  const set = validSet();
  return { set, nameIndex: buildNameIndex(set), version: "saved", savedNames: null, riskGroupsRead: true };
}

afterEach(cleanup);

const session: SessionItem[] = [{ id: "p1", number: 1, title: "Echo" }];

function liveProposal(): Proposal {
  const base = makeProposal();
  return {
    ...base,
    environment: "live",
    context: { ...base.context, sources: base.context.sources.map((source) => ({ ...source, environment: "live" as const })) },
  };
}

function part(name: string) {
  return screen.getByRole("region", { name });
}

function enabledConfirmButtons() {
  return screen
    .queryAllByRole("button")
    .filter((button) => /confirm/i.test(button.textContent ?? "") && !(button as HTMLButtonElement).disabled);
}

describe("ProposalView", () => {
  it("shows the numbered title, the session strip, and the loop strip", () => {
    render(<ProposalView proposal={makeProposal()} number={1} session={session} readOnly={false} />);
    expect(screen.getByRole("heading", { level: 1, name: "Proposal 1: Echo" })).toBeTruthy();

    const strip = screen.getByRole("group", { name: "This session" });
    expect(within(strip).getByText("Proposal 1").closest("[aria-current]")?.getAttribute("aria-current")).toBe("true");

    const loop = screen.getByRole("list", { name: "The loop" });
    const stages = within(loop).getAllByRole("listitem");
    expect(stages.map((stage) => stage.textContent)).toEqual([
      "1 Load1 source read",
      "2 Act0 changes drafted",
      "3 Applynothing to confirm",
    ]);
    expect(stages[2].getAttribute("aria-current")).toBe("step");
  });

  it("shows the echo proposal: method, evidence, no changes, a blocked Confirm, and Not run", () => {
    render(<ProposalView proposal={makeProposal()} number={1} session={session} readOnly={false} />);

    const action = part("Action");
    expect(within(action).getByText("@cf/zai-org/glm-5.3").tagName).toBe("CODE");
    expect(within(action).getByText("replied in 0.120 s")).toBeTruthy();
    expect(within(action).getByText("Hello")).toBeTruthy();
    expect(within(action).getByText("No questions for you. No issues block sign-off.")).toBeTruthy();

    const change = part("Change");
    expect(within(change).getByText("No changes.")).toBeTruthy();
    const button = within(change).getByRole("button", { name: "Confirm 0 changes on dev" }) as HTMLButtonElement;
    expect(button.disabled).toBe(true);
    expect(within(change).getByText("Nothing to confirm")).toBeTruthy();
    expect(within(change).getByText("A typed reply never confirms. This button is the only thing that writes.")).toBeTruthy();

    expect(within(part("Result")).getByText("Not run")).toBeTruthy();
  });

  it("shows a model reply under the label Model reply, with no mapping state", () => {
    const base = makeProposal();
    const proposal = makeProposal({ action: { ...base.action, evidence: [{ kind: "model-reply", quote: "You said hello." }] } });
    render(<ProposalView proposal={proposal} number={1} session={session} readOnly={false} />);
    const action = within(part("Action"));
    expect(action.queryByText("Model reply")).not.toBeNull();
    const item = action.getByText("You said hello.").closest("li")!;
    expect(item.closest("ul")?.getAttribute("aria-label")).toBe("Evidence");
    expect(within(item).getByText("Model reply")).toBeTruthy();
    expect(within(item).queryByText("mapped")).toBeNull();
  });

  it("shows each validation issue in part 2 and a blocked Confirm", () => {
    const wrong = makeStep({ destination: { environment: "labs", base: "https://api.labs.schemeserve.com", accountId: "1" } });
    render(<ProposalView proposal={makeProposal({ change: { steps: [wrong] } })} number={2} session={session} readOnly={false} />);

    const action = part("Action");
    expect(within(action).getByText("Step 1 has the wrong destination")).toBeTruthy();
    expect(within(action).getByText("Blocks sign-off")).toBeTruthy();
    expect(within(action).queryByText(/No issues block sign-off/)).toBeNull();

    const change = part("Change");
    const button = within(change).getByRole("button", { name: "Confirm 1 change on dev" }) as HTMLButtonElement;
    expect(button.disabled).toBe(true);
    // The reason names the first issue that blocks sign-off.
    expect(within(change).getByText("Step 1 has the wrong destination")).toBeTruthy();
    expect(within(change).getByText("rule 101").tagName).toBe("CODE");
  });

  it("shows a blocking issue from the action and blocks Confirm", () => {
    const base = makeProposal();
    const proposal = makeProposal({
      action: { ...base.action, issues: [{ id: "model:failed", title: "The model failed", reason: "Try again.", blocking: true }] },
    });
    render(<ProposalView proposal={proposal} number={1} session={session} readOnly={false} />);
    expect(within(part("Action")).getByText("The model failed")).toBeTruthy();
    expect(enabledConfirmButtons()).toEqual([]);
  });

  it("shows a malformed proposal as an issue and never as ready", () => {
    render(<ProposalView proposal={{} as Proposal} number={3} session={session} readOnly={false} />);
    expect(screen.getByText("The proposal is malformed")).toBeTruthy();
    expect(enabledConfirmButtons()).toEqual([]);
    expect(screen.getByText("Nothing to confirm")).toBeTruthy();
  });

  it.each<[string, () => unknown]>([
    ["no method", () => ({ ...makeProposal(), action: { ...makeProposal().action, method: undefined } })],
    ["no evidence", () => ({ ...makeProposal(), action: { ...makeProposal().action, evidence: undefined } })],
    ["result: {}", () => ({ ...makeProposal(), result: {} })],
    ["an object quote", () => ({ ...makeProposal(), action: { ...makeProposal().action, evidence: [{ state: "mapped", quote: { text: "Hi" } }] } })],
  ])("renders a proposal with %s as malformed", (_name, build) => {
    render(<ProposalView proposal={build() as Proposal} number={1} session={session} readOnly={false} />);
    expect(screen.getByText("The proposal is malformed")).toBeTruthy();
    expect(enabledConfirmButtons()).toEqual([]);
  });

  it("shows a malformed proposal on live as any other when the session can write", () => {
    render(<ProposalView proposal={{ environment: "live" } as Proposal} number={1} session={session} readOnly={false} />);
    expect(screen.queryByRole("status")).toBeNull();
    expect(within(part("Change")).getByText("Nothing to confirm")).toBeTruthy();
  });

  it("shows a malformed proposal on live with the banner and the live part 3 text in a read only session", () => {
    render(<ProposalView proposal={{ environment: "live" } as Proposal} number={1} session={session} readOnly />);
    expect(screen.getByRole("status").textContent).toContain("Local dev does not write to live, so Assist cannot apply a change here.");
    expect(within(part("Change")).getByText("No change can be signed off here")).toBeTruthy();
    expect(screen.queryByText("Nothing to confirm")).toBeNull();
  });

  it("shows a malformed proposal in a read only session as live", () => {
    render(<ProposalView proposal={null as unknown as Proposal} number={1} session={session} readOnly />);
    expect(screen.getByText("The proposal is malformed")).toBeTruthy();
    expect(screen.getByRole("status")).toBeTruthy();
    expect(within(part("Change")).getByText("No change can be signed off here")).toBeTruthy();
  });

  it("in a read only session shows a proposal on dev with the banner and no Confirm button", () => {
    render(<ProposalView proposal={makeProposal()} number={1} session={session} readOnly />);
    expect(screen.getByRole("status").textContent).toContain("Local dev does not write to live, so Assist cannot apply a change here.");
    expect(within(part("Change")).getByText("No change can be signed off here")).toBeTruthy();
    expect(screen.queryAllByRole("button").filter((button) => /confirm/i.test(button.textContent ?? ""))).toEqual([]);
  });

  it("says that no issue blocks sign-off when every listed issue is non-blocking", () => {
    const base = makeProposal();
    const note = { id: "local:account", title: "Local account", reason: "Local dev mode.", blocking: false };
    render(<ProposalView proposal={makeProposal({ action: { ...base.action, issues: [note, { ...note, id: "local:other", title: "Second note" }] } })} number={1} session={session} readOnly={false} />);
    const action = part("Action");
    expect(within(action).getByText("Local account")).toBeTruthy();
    expect(within(action).getByText("Second note")).toBeTruthy();
    expect(within(action).getByText(/No issues block sign-off\./)).toBeTruthy();
  });

  it("shows one row for a failed fail check when the action holds a note with the same id", () => {
    const base = makeProposal();
    const note = { id: "check:main-risk-group", title: "Note from the producer", reason: "A note.", blocking: false };
    const check = {
      id: "main-risk-group",
      level: "fail" as const,
      title: "A risk group named Main exists",
      source: "SchemeServe.QuestionSetsApi/BLL/QuestionSetsService.cs:346-350",
      state: "failed" as const,
      findings: [{ target: "riskGroups", message: 'No risk group has the name "Main".' }],
    };
    render(<ProposalView proposal={makeProposal({ action: { ...base.action, issues: [note], checks: [check] } })} number={1} session={session} readOnly={false} />);
    const action = part("Action");
    expect(within(action).queryByText("Note from the producer")).toBeNull();
    expect(within(action).getAllByText("Blocks sign-off")).toHaveLength(1);
  });

  it("shows a failed check once in part 2, in the check row, and still blocks sign-off", () => {
    const base = makeProposal();
    const results = runChecks(checkInput(), [
      { id: "fail-check", level: "fail", source: "Core.cs:1", title: "A synthetic fail check", run: () => failed([{ target: "Premises", message: "A synthetic finding." }]) },
      { id: "warn-check", level: "warn", source: "Core.cs:2", title: "A synthetic warn check", run: () => failed([{ target: "Premises", message: "A synthetic note." }]) },
      { id: "not-run", level: "fail", source: "Core.cs:3", title: "A synthetic check that did not run", run: () => notEvaluated("A synthetic reason.") },
    ]);
    const proposal = makeProposal({ action: { ...base.action, method: { kind: "code" }, evidence: [], checks: results, issues: checkIssues(results) } });
    render(<ProposalView proposal={proposal} number={1} session={session} readOnly={false} />);
    const action = within(part("Action"));
    expect(action.getAllByText("A synthetic fail check")).toHaveLength(1);
    expect(action.getAllByText("A synthetic warn check")).toHaveLength(1);
    expect(action.getAllByText("A synthetic check that did not run")).toHaveLength(1);
    expect(action.getAllByText("A synthetic reason.")).toHaveLength(1);
    expect(action.queryByText(/A check found|A check did not run/)).toBeNull();
    expect(action.getAllByText("Blocks sign-off")).toHaveLength(1);
    expect(action.queryByText(/No issues block sign-off/)).toBeNull();
  });

  it("shows the Code badge with the check summary, the check notes, and the sign-off line", () => {
    const base = makeProposal();
    const results = runChecks(checkInput(), [{ id: "a", level: "fail", source: "Core.cs:1", title: "A synthetic check", run: () => passed() }]);
    const proposal = makeProposal({
      action: { ...base.action, method: { kind: "code" }, evidence: [], checks: results, checkNotes: ["Two checks apply to the saved version only."] },
    });
    render(<ProposalView proposal={proposal} number={1} session={session} readOnly={false} />);
    const action = within(part("Action"));
    expect(action.getByText("Code").closest(".method-badge")?.textContent).toBe("Code1 check: 1 passed.");
    expect(action.getByText("Two checks apply to the saved version only.")).toBeTruthy();
    expect(action.getByText("No questions for you. No issues block sign-off.")).toBeTruthy();
  });

  // Slice 19 Task 21.
  it("does not say that nothing blocks sign-off while Confirm waits for another reason", () => {
    const base = makeProposal();
    const proposal = makeProposal({ change: { ...base.change, steps: [makeStep()] } });
    const line = "No questions for you. Confirm is off for now. Part 3 says why.";
    const view = render(<ProposalView proposal={proposal} number={1} session={session} readOnly={false} onConfirm={() => {}} waitReason="A made-up reason." />);
    expect(within(part("Action")).getByText(line)).toBeTruthy();
    expect(within(part("Action")).queryByText(/No issues block sign-off/)).toBeNull();
    expect(within(part("Change")).getByText("A made-up reason.")).toBeTruthy();
    view.rerender(<ProposalView proposal={proposal} number={1} session={session} readOnly={false} onConfirm={() => {}} />);
    expect(within(part("Action")).getByText("No questions for you. No issues block sign-off.")).toBeTruthy();
  });

  it("blocks sign-off for a failed fail check when the action has no issue for it", () => {
    const base = makeProposal();
    const results = runChecks(checkInput(), [
      { id: "fail-check", level: "fail", source: "Core.cs:1", title: "A synthetic fail check", run: () => failed([{ target: "Premises", message: "A synthetic finding." }]) },
    ]);
    render(<ProposalView proposal={makeProposal({ action: { ...base.action, checks: results, issues: [] } })} number={1} session={session} readOnly={false} />);
    const action = within(part("Action"));
    expect(action.getAllByText("Blocks sign-off")).toHaveLength(1);
    expect(action.queryByText(/No issues block sign-off/)).toBeNull();
  });

  it("still shows an action note with the id of a check that passed", () => {
    const base = makeProposal();
    const results = runChecks(checkInput(), [{ id: "a", level: "warn", source: "Core.cs:1", title: "A synthetic check", run: () => passed() }]);
    const note = { id: "check:a", title: "A synthetic note from the producer", reason: "A note.", blocking: false };
    render(<ProposalView proposal={makeProposal({ action: { ...base.action, checks: results, issues: [note] } })} number={1} session={session} readOnly={false} />);
    expect(within(part("Action")).getByText("A synthetic note from the producer")).toBeTruthy();
  });

  it("names each session chip with its title", () => {
    render(<ProposalView proposal={makeProposal()} number={1} session={[...session, { id: "p0", number: 2, title: "Earlier work" }]} readOnly={false} />);
    const strip = screen.getByRole("group", { name: "This session" });
    expect(within(strip).getByText("Echo").className).toContain("visually-hidden");
    expect(within(strip).getByText("Earlier work")).toBeTruthy();
  });

  it("on live shows the read only banner and no Confirm button", () => {
    render(<ProposalView proposal={liveProposal()} number={1} session={session} readOnly />);
    expect(screen.getByRole("status").textContent).toContain("Local dev does not write to live, so Assist cannot apply a change here.");
    const change = part("Change");
    expect(within(change).getByText("No change can be signed off here")).toBeTruthy();
    expect(screen.queryAllByRole("button").filter((button) => /confirm/i.test(button.textContent ?? ""))).toEqual([]);
    const stages = within(screen.getByRole("list", { name: "The loop" })).getAllByRole("listitem");
    expect(stages[2].textContent).toBe("3 Applynot available on live");
  });

  it("enables no Confirm button in slice 0, even for a valid proposal with steps", () => {
    const cases: Proposal[] = [
      makeProposal(),
      makeProposal({ change: { steps: [makeStep()] } }),
      makeProposal({ change: { steps: [makeStep({ before: null })] } }),
      liveProposal(),
    ];
    for (const proposal of cases) {
      render(<ProposalView proposal={proposal} number={1} session={session} readOnly={false} />);
      expect(enabledConfirmButtons()).toEqual([]);
      cleanup();
    }
  });
});

describe("ProposalView Confirm and part 4", () => {
  const steps = [makeStep({ n: 1 }), makeStep({ n: 2, dependsOn: [1] })];

  it.each(["dev", "labs", "beta", "live"] as const)("enables Confirm on %s for a valid proposal with steps and a handler", (environment) => {
    const onConfirm = vi.fn();
    const base = makeProposal();
    const destination = { environment, base: ENVIRONMENTS[environment].base, accountId: "1" };
    const proposal = makeProposal({
      environment,
      context: { ...base.context, sources: base.context.sources.map((source) => ({ ...source, environment })) },
      change: { steps: steps.map((step) => ({ ...step, destination })) },
    });
    render(<ProposalView proposal={proposal} number={1} session={session} readOnly={false} onConfirm={onConfirm} />);
    fireEvent.click(screen.getByRole("button", { name: `Confirm 2 changes on ${environment}` }));
    expect(onConfirm).toHaveBeenCalledTimes(1);
  });

  it("gives no Confirm button on live in a read only session, also with a handler and steps", () => {
    const onConfirm = vi.fn();
    const proposal = { ...liveProposal(), change: { steps } };
    render(<ProposalView proposal={proposal} number={1} session={session} readOnly onConfirm={onConfirm} />);
    expect(screen.queryAllByRole("button").filter((button) => /confirm/i.test(button.textContent ?? ""))).toEqual([]);
  });

  it("gives no Confirm button in a read only session, also with a handler", () => {
    render(<ProposalView proposal={makeProposal({ change: { steps } })} number={1} session={session} readOnly onConfirm={vi.fn()} />);
    expect(screen.queryAllByRole("button").filter((button) => /confirm/i.test(button.textContent ?? ""))).toEqual([]);
  });

  it("blocks Confirm with the issue named, also with a handler", () => {
    const base = makeProposal({ change: { steps } });
    const proposal = { ...base, action: { ...base.action, issues: [{ id: "x", title: "A synthetic block", reason: "Why.", blocking: true }] } };
    render(<ProposalView proposal={proposal} number={1} session={session} readOnly={false} onConfirm={vi.fn()} />);
    expect(enabledConfirmButtons()).toEqual([]);
    expect(within(part("Change")).getByText("A synthetic block")).toBeTruthy();
  });

  it("says Confirmed and shows that Apply runs while the steps run", () => {
    const progress: ConfirmProgress = { kind: "running" };
    render(<ProposalView proposal={makeProposal({ change: { steps } })} number={1} session={session} readOnly={false} onConfirm={vi.fn()} progress={progress} />);
    expect(enabledConfirmButtons()).toEqual([]);
    expect(within(part("Change")).getByText("Confirmed")).toBeTruthy();
    expect(within(part("Result")).getByText("Assist is applying the change.").closest(".working-line")).not.toBeNull();
    const stages = within(screen.getByRole("list", { name: "The loop" })).getAllByRole("listitem");
    expect(stages[2].textContent).toBe("3 Applyrunning");
  });

  it.each([
    [["done", "done"], "3 Applydone", "done"],
    [["not run", "not run"], "3 Applynot run at step 1", "stopped"],
    [["done", "not run"], "3 Applynot run at step 2", "stopped"],
    [["failed", "not run"], "3 Applyfailed at step 1", "stopped"],
    [["done", "failed"], "3 Applyfailed at step 2", "stopped"],
    [["outcome unknown", "not run"], "3 Applyoutcome unknown at step 1", "stopped"],
    [["held", "not run"], "3 Applyheld at step 1", "stopped"],
    [["done"], "3 Applynot run at step 2", "stopped"],
  ] as const)("shows in the strip how Apply ended: %j", (states, text, mark) => {
    const progress: ConfirmProgress = {
      kind: "finished",
      run: { loadAgain: false, result: { steps: states.map((state, index) => ({ n: index + 1, state, message: "Synthetic." })), readBack: [], sideEffects: [] } },
    };
    render(<ProposalView proposal={makeProposal({ change: { steps } })} number={1} session={session} readOnly={false} onConfirm={vi.fn()} progress={progress} />);
    const stage = within(screen.getByRole("list", { name: "The loop" })).getAllByRole("listitem")[2];
    expect(stage.textContent).toBe(text);
    expect(stage.querySelector(".loop-strip__icon")?.getAttribute("data-state")).toBe(mark);
    // The banner has the look of a success only when the strip says done.
    expect(document.querySelector(".banner--all-done") !== null).toBe(mark === "done");
  });

  it("does not say done in the strip when a read-back differs", () => {
    const differs: ConfirmProgress = { kind: "finished", run: { loadAgain: false, result: { steps: [{ n: 1, state: "done", message: "Synthetic.", check: "differs" }], readBack: [], sideEffects: [] } } };
    render(<ProposalView proposal={makeProposal({ change: { steps: steps.slice(0, 1) } })} number={1} session={session} readOnly={false} onConfirm={vi.fn()} progress={differs} />);
    const stage = within(screen.getByRole("list", { name: "The loop" })).getAllByRole("listitem")[2];
    expect(stage.textContent).toBe("3 Applydone, but the read-back of step 1 differs");
    expect(stage.querySelector(".loop-strip__icon")?.getAttribute("data-state")).toBe("differs");
    expect(document.querySelector(".banner--warning")).not.toBeNull();
  });

  it("names the status where a held case stays", () => {
    const held: ConfirmProgress = { kind: "finished", run: { loadAgain: false, result: { steps: [{ n: 1, state: "held", message: "Synthetic hold.", check: "differs" }], readBack: [], sideEffects: [] } } };
    render(<ProposalView proposal={makeProposal({ change: { steps: steps.slice(0, 1) } })} number={1} session={session} readOnly={false} onConfirm={vi.fn()} progress={held} landed="Quotation" />);
    expect(within(screen.getByRole("list", { name: "The loop" })).getAllByRole("listitem")[2].textContent).toBe("3 Applyheld at Quotation");
    expect(document.querySelector(".banner--warning")?.textContent).toBe("Held. Synthetic hold.");
    expect(screen.getAllByText("Synthetic hold.")).toHaveLength(1);
  });

  it("shows the banner first in the result, then who confirmed", () => {
    const progress: ConfirmProgress = {
      kind: "finished",
      run: { loadAgain: false, result: { steps: [{ n: 1, state: "done", message: "Synthetic." }, { n: 2, state: "not run", message: "Left out." }], readBack: [], sideEffects: [] } },
    };
    render(<ProposalView proposal={makeProposal({ change: { steps } })} number={1} session={session} readOnly={false} onConfirm={vi.fn()} progress={progress} leftOut={new Set([2])} signOff={{ by: "Ada Test", at: "2026-12-31T10:00:00Z" }} />);
    const body = part("Result").querySelector(".proposal-part__body");
    expect(body?.children[0].textContent).toBe("1 of 2 changes done on dev. You left out step 2, so it did not run.");
    expect(body?.children[1].textContent).toMatch(/^Confirmed by Ada Test at \d\d:\d\d:\d\d on dev\. 1 of 2 changes were included\.$/);
  });

  it("says done in the strip when the only step that did not run is one that the person left out", () => {
    const progress: ConfirmProgress = {
      kind: "finished",
      run: { loadAgain: false, result: { steps: [{ n: 1, state: "done", message: "Synthetic." }, { n: 2, state: "not run", message: "Left out." }], readBack: [], sideEffects: [] } },
    };
    render(<ProposalView proposal={makeProposal({ change: { steps } })} number={1} session={session} readOnly={false} onConfirm={vi.fn()} progress={progress} leftOut={new Set([2])} />);
    expect(within(screen.getByRole("list", { name: "The loop" })).getAllByRole("listitem")[2].textContent).toBe("3 Applydone");
  });

  it("counts the sources that Context shows, when Context is not that of the proposal", () => {
    render(<ProposalView proposal={makeProposal({ change: { steps } })} number={1} session={session} readOnly={false} sourceCount={4} />);
    expect(within(screen.getByRole("list", { name: "The loop" })).getAllByRole("listitem")[0].textContent).toBe("1 Load4 sources read");
  });

  it.each([
    ["reading", "1 Loadreading the case again"],
    ["not open", "1 Loadno case is open"],
  ] as const)("gives no count of sources when the case is %s", (load, text) => {
    render(<ProposalView proposal={makeProposal({ change: { steps } })} number={1} session={session} readOnly={false} sourceCount={load} />);
    expect(within(screen.getByRole("list", { name: "The loop" })).getAllByRole("listitem")[0].textContent).toBe(text);
  });

  it("shows each step state, each message line, the read-back rows, and Load again in part 4", () => {
    const onLoadAgain = vi.fn();
    const progress: ConfirmProgress = {
      kind: "finished",
      run: {
        loadAgain: true,
        result: {
          steps: [
            { n: 1, state: "failed", message: "First line.\nSecond line.", check: "differs" },
            { n: 2, state: "not run", message: "Step 1 did not finish, so this step did not run." },
          ],
          readBack: [{ field: "Page1 / A / text", intended: "One", readBack: { value: 2 }, matches: false }],
          sideEffects: [],
        },
      },
    };
    render(
      <ProposalView
        proposal={makeProposal({ change: { steps } })}
        number={1}
        session={session}
        readOnly={false}
        onConfirm={vi.fn()}
        progress={progress}
        onLoadAgain={onLoadAgain}
      />,
    );
    const result = within(part("Result"));
    const first = within(result.getByRole("listitem", { name: "Step 1: Update" }));
    expect(first.getByText("failed")).toBeTruthy();
    expect(first.getByText("First line.")).toBeTruthy();
    expect(first.getByText("Second line.")).toBeTruthy();
    expect(first.getByText("Read-back: differs")).toBeTruthy();
    const second = within(result.getByRole("listitem", { name: "Step 2: Update" }));
    expect(second.getByText("not run")).toBeTruthy();
    const table = within(result.getByRole("table", { name: "Read-back differences" }));
    expect(table.getAllByRole("columnheader").map((cell) => cell.textContent)).toEqual(["Path", "Intended", "Read back"]);
    const cells = within(table.getAllByRole("row")[1]).getAllByRole("cell");
    expect(cells[0].textContent).toBe("Page1 / A / text");
    expect(cells[1].textContent).toBe("One");
    expect(cells[2].textContent).toContain('"value": 2');
    fireEvent.click(result.getByRole("button", { name: "Load again" }));
    expect(onLoadAgain).toHaveBeenCalledTimes(1);
  });
});

describe("ContextPart", () => {
  it("shows a source row for each source and the not read list", () => {
    const proposal = makeProposal({
      context: { sources: makeProposal().context.sources, notRead: ["Rules: not read."] },
    });
    render(<ContextPart context={proposal.context} />);
    expect(screen.getByText("Signed-in user")).toBeTruthy();
    expect(screen.queryByText("/users/self")).toBeNull();
    expect(screen.getByText("Not read")).toBeTruthy();
    expect(screen.getByText("Rules: not read.")).toBeTruthy();
  });

  it("shows the API path of each source with Debug on", () => {
    render(
      <DebugProvider available storage={{ getItem: () => "true", setItem: () => {} }}>
        <ContextPart context={makeProposal().context} />
      </DebugProvider>,
    );
    expect(screen.getByText("/users/self").tagName).toBe("CODE");
  });

  it("says that nothing was read when the context is empty", () => {
    render(<ContextPart context={{ sources: [], notRead: [] }} />);
    expect(screen.getByText("Nothing read yet.")).toBeTruthy();
  });
});

// Slice 13 Task 47.
describe("Get quote in the result", () => {
  const steps = [makeStep({ n: 1, operation: "question-set.save" }), makeStep({ n: 2, operation: "question-set.publish", dependsOn: [1] })];
  function show(publish: Record<string, unknown>, readOnly = false, given = true) {
    const run = { result: { steps: [{ n: 1, state: "done", check: "matches" }, { n: 2, ...publish }], readBack: [], sideEffects: [] }, loadAgain: false };
    const open = vi.fn();
    const progress = { kind: "finished", run } as unknown as ConfirmProgress;
    render(<ProposalView proposal={makeProposal({ change: { steps } })} number={1} session={session} readOnly={readOnly} progress={progress} getQuote={given ? { open, off: false } : undefined} />);
    return { open, button: screen.queryByRole("button", { name: "Get quote" }) };
  }

  it("shows after a Publish whose read-back matches, and calls its handler", () => {
    const { button, open } = show({ state: "done", check: "matches" });
    fireEvent.click(button!);
    expect(open).toHaveBeenCalledTimes(1);
  });

  it.each([{ state: "done" }, { state: "failed", check: "differs" }, { state: "outcome unknown" }, { state: "not run" }])("does not show for a Publish with %j", (publish) => {
    expect(show(publish).button).toBeNull();
  });

  it("does not show in a read-only session, or with no handler", () => {
    expect(show({ state: "done", check: "matches" }, true).button).toBeNull();
    cleanup();
    expect(show({ state: "done", check: "matches" }, false, false).button).toBeNull();
  });
});
