// @vitest-environment jsdom
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { json, type FakeFetch } from "../../../test/fake-fetch";
import { SPEC, specAct } from "../../../test/spec-build";
import type * as SpecBuildModule from "../../domain/build/spec-build";
import { specSections } from "../../domain/build/spec-sections";
import { useSpecBuild, type SpecSource } from "./useSpecBuild";

// The state of a specification build (slice 11 Task 22): the parts that the view alone cannot show. Synthetic values only.

const mocks = vi.hoisted(() => ({ faultFor: "" }));
vi.mock("../../domain/build/spec-build", async (load) => {
  const real = await load<typeof SpecBuildModule>();
  return {
    ...real,
    recordSection: (...given: Parameters<typeof real.recordSection>) => {
      if (given[1] === mocks.faultFor && "reply" in given[2]) throw new Error("a fault of the apply code");
      return real.recordSection(...given);
    },
  };
});

afterEach(() => {
  cleanup();
  mocks.faultFor = "";
});

const SOURCE: SpecSource = { file: "synth.txt", read: { ok: true, kind: "text", text: SPEC, sections: specSections(SPEC), startOnly: false, unread: [] } };

function open(api: FakeFetch) {
  const ended = vi.fn();
  const hook = renderHook(() => useSpecBuild({ send: api.fetch, onSessionEnded: ended, source: SOURCE, reference: undefined }));
  return { hook, ended };
}

it("makes one plan call and one build when an action comes twice before the view shows the first", async () => {
  const api = specAct();
  const { hook } = open(api);
  act(() => {
    hook.result.current.makePlan();
    hook.result.current.makePlan();
  });
  await waitFor(() => expect(hook.result.current.plan).toBeDefined());
  expect(api.bodies("build-plan")).toHaveLength(1);
  act(() => {
    hook.result.current.confirm();
    hook.result.current.confirm();
  });
  await waitFor(() => expect(hook.result.current.result?.importState.canImport).toBe(true));
  expect(api.bodies("build-page").map(({ section }) => section.title)).toEqual(["1. Proposer", "2. Premises", "3. Heating"]);
});

it("ends the session on a 401 of the plan call", async () => {
  const { hook, ended } = open(specAct({ plan: () => json(401, { error: "unauthorized" }) }));
  act(() => hook.result.current.makePlan());
  await waitFor(() => expect(ended).toHaveBeenCalledTimes(1));
  expect(hook.result.current.plan).toBeUndefined();
});

it("fails the section and goes on when the apply code has a fault", async () => {
  mocks.faultFor = "section-1";
  const { hook } = open(specAct());
  act(() => hook.result.current.makePlan());
  await waitFor(() => expect(hook.result.current.plan).toBeDefined());
  act(() => hook.result.current.confirm());
  await waitFor(() => expect(hook.result.current.build?.pages[1]?.sections[1]?.state).toBe("built"));
  expect(hook.result.current.build?.pages[0]?.sections[0]).toMatchObject({ state: "failed", failure: { kind: "call-failed", error: "fault" } });
});
