// @vitest-environment jsdom
import { cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import type { Proposal } from "../domain/proposal";
import { makeProposal, makeStep } from "../../test/make-proposal";
import { ContextPart } from "./ContextPart";
import { ProposalView, type SessionItem } from "./Proposal";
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
    expect(within(action).getByText("0.120 s")).toBeTruthy();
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

  it("shows a malformed proposal on live with the banner and the live part 3 text", () => {
    render(<ProposalView proposal={{ environment: "live" } as Proposal} number={1} session={session} readOnly={false} />);
    expect(screen.getByRole("status").textContent).toContain("Changes cannot be applied on live. This environment is read only.");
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
    expect(screen.getByRole("status").textContent).toContain("Changes cannot be applied on live. This environment is read only.");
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
    expect(screen.getByRole("status").textContent).toContain("Changes cannot be applied on live. This environment is read only.");
    const change = part("Change");
    expect(within(change).getByText("No change can be signed off here")).toBeTruthy();
    expect(screen.queryAllByRole("button").filter((button) => /confirm/i.test(button.textContent ?? ""))).toEqual([]);
    const stages = within(screen.getByRole("list", { name: "The loop" })).getAllByRole("listitem");
    expect(stages[2].textContent).toBe("3 Applynot available on live");
  });

  it("treats a proposal on live as read only even when readOnly is false", () => {
    render(<ProposalView proposal={liveProposal()} number={1} session={session} readOnly={false} />);
    expect(screen.getByText("No change can be signed off here")).toBeTruthy();
    expect(screen.queryAllByRole("button").filter((button) => /confirm/i.test(button.textContent ?? ""))).toEqual([]);
  });

  it("enables no Confirm button in slice 0, even for a valid proposal with steps", () => {
    const cases: Proposal[] = [
      makeProposal(),
      makeProposal({ change: { steps: [makeStep()] } }),
      makeProposal({ change: { steps: [makeStep({ before: null })] } }),
      liveProposal(),
    ];
    for (const proposal of cases) {
      render(<ProposalView proposal={proposal} number={1} session={session} readOnly={proposal.environment === "live"} />);
      expect(enabledConfirmButtons()).toEqual([]);
      cleanup();
    }
  });
});

describe("ContextPart", () => {
  it("shows a source row for each source and the not read list", () => {
    const proposal = makeProposal({
      context: { sources: makeProposal().context.sources, notRead: ["Rules: not read."] },
    });
    render(<ContextPart context={proposal.context} />);
    expect(screen.getByText("Signed-in user")).toBeTruthy();
    expect(screen.getByText("/users/self").tagName).toBe("CODE");
    expect(screen.getByText("Not read")).toBeTruthy();
    expect(screen.getByText("Rules: not read.")).toBeTruthy();
  });

  it("says that nothing was read when the context is empty", () => {
    render(<ContextPart context={{ sources: [], notRead: [] }} />);
    expect(screen.getByText("Nothing read yet.")).toBeTruthy();
  });
});
