// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import type { SessionIdentity } from "../client/session";
import { Conversation } from "./Conversation";
import { MappingRunDetails, MappingRunNotes } from "./ingest/MappingRunView";
import type { MappingResult } from "../jobs/submission/mapping-run";
import { SubmissionSource } from "./ingest/SubmissionSource";
import { SignIn } from "./SignIn";
import { TopBar } from "./TopBar";
import { Workspace } from "./Workspace";
import factsReviewSource from "./ingest/FactsReview.tsx?raw";
import sourceViewerSource from "./parts/SourceViewer.tsx?raw";
import subjectBarSource from "./SubjectBar.tsx?raw";

// Slice 2a Task 19: Clarity records the page. Each panel that can show case or client data has
// data-clarity-mask="true", so the code keeps that data out of Clarity whatever the project settings are.
// All values are synthetic.

afterEach(cleanup);

const MASK = "data-clarity-mask";

function expectMasked(element: Element | null) {
  expect(element).not.toBeNull();
  expect(element?.getAttribute(MASK)).toBe("true");
}

function workspace(width: number) {
  return render(
    <Workspace
      width={width}
      storage={null}
      conversation={<p>Synthetic message</p>}
      composer={<textarea aria-label="Request" />}
      lastReply="Synthetic reply"
      messageCount={2}
      context={<p>Synthetic context</p>}
      proposal={<p>Synthetic proposal</p>}
    />,
  );
}

const RUN: MappingResult = {
  mapping: { facts: [], dispositions: [] },
  coverage: [{ pageId: "Page1", state: "not covered" }] as MappingResult["coverage"],
  clef: new Map(),
  clefFailed: new Set(),
  calls: [],
  titles: new Map(),
};

describe("Clarity masks", () => {
  it("masks the Conversation, Context, and Proposal panels of the workspace", () => {
    workspace(1400);
    for (const name of ["Conversation", "Context", "Proposal"]) {
      expectMasked(screen.getByRole("region", { name }));
    }
  });

  it("masks the stacked Context and the docked Conversation", () => {
    workspace(700);
    expectMasked(screen.getByRole("region", { name: "Context" }));
    expectMasked(screen.getByRole("region", { name: "Conversation" }));
  });

  it("masks the message list of the conversation", () => {
    render(<Conversation environment="dev" messages={[{ id: 1, speaker: "you", text: "Synthetic request" }]} />);
    expectMasked(screen.getByRole("log", { name: "Messages" }));
  });

  it("masks the submission source of the ingestion view", () => {
    const { container } = render(<SubmissionSource text="Synthetic submission" marks={[]} />);
    expectMasked(container.querySelector(".submission-source"));
  });

  it("masks the mapping notes and the mapping details of the ingestion view", () => {
    const notes = render(<MappingRunNotes run={RUN} />);
    expectMasked(notes.container.querySelector(".mapping-run__notes"));
    const details = render(<MappingRunDetails run={RUN} />);
    expectMasked(details.container.querySelector(".mapping-run"));
  });

  it("masks the root of the facts review", () => {
    expect(factsReviewSource).toMatch(/<div className="facts-review" data-clarity-mask="true">/);
  });

  it("masks every root of the source viewer", () => {
    const roots = sourceViewerSource.match(/<div className="source-viewer"[^>]*>/g) ?? [];
    expect(roots.length).toBeGreaterThan(0);
    for (const root of roots) expect(root).toContain('data-clarity-mask="true"');
  });

  it("masks the History list of proposal titles", () => {
    const identity = { environment: "dev", accountId: 7, mode: "own" } as unknown as SessionIdentity;
    render(
      <TopBar identity={identity} proposalCount={1} proposals={[{ id: "p1", number: 1, title: "Synthetic title" }]} onSelectProposal={() => {}} />,
    );
    fireEvent.click(screen.getByRole("button", { name: /History/ }));
    expectMasked(screen.getByRole("list", { name: "Proposals of this session" }));
  });

  it("masks the user name and the initials in the top bar", () => {
    const identity = { environment: "dev", accountId: 7, mode: "own" } as unknown as SessionIdentity;
    const { container } = render(<TopBar identity={identity} userName="Ada Lovelace" />);
    expectMasked(container.querySelector(".top-bar__user"));
    expect(container.querySelector(".top-bar__user")?.textContent).toContain("Ada Lovelace");
  });

  it("masks the sign-in form", () => {
    const { container } = render(<SignIn onSignedIn={() => {}} />);
    expectMasked(container.querySelector("form.sign-in__panel"));
  });

  it("masks the case chip of the subject bar", () => {
    expect(subjectBarSource).toMatch(/<div role="group" aria-label="Open case" className="subject-chip" data-clarity-mask="true">/);
  });
});
