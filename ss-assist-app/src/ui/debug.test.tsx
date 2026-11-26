// @vitest-environment jsdom
import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { fakeStorage } from "../../test/fake-fetch";
import { DEBUG_KEY, DebugProvider, hasSuperUserGroup, useDebug, type DebugStorage } from "./debug";

afterEach(cleanup);

let latest: ReturnType<typeof useDebug> | undefined;

function Probe() {
  latest = useDebug();
  return <span>{`debug ${latest.debug}, available ${latest.available}`}</span>;
}

function throwingStorage(): DebugStorage {
  return {
    getItem() {
      throw new Error("blocked");
    },
    setItem() {
      throw new Error("blocked");
    },
  };
}

describe("useDebug", () => {
  it("gives debug false outside the provider", () => {
    render(<Probe />);
    expect(screen.getByText("debug false, available false")).toBeTruthy();
    act(() => latest?.setDebug(true));
    expect(screen.getByText("debug false, available false")).toBeTruthy();
  });

  it("starts off when storage holds no value", () => {
    render(
      <DebugProvider available storage={fakeStorage()}>
        <Probe />
      </DebugProvider>,
    );
    expect(screen.getByText("debug false, available true")).toBeTruthy();
  });

  it("keeps the state across a reload", () => {
    const storage = fakeStorage();
    const first = render(
      <DebugProvider available storage={storage}>
        <Probe />
      </DebugProvider>,
    );
    act(() => latest?.setDebug(true));
    expect(screen.getByText("debug true, available true")).toBeTruthy();
    expect(storage.getItem(DEBUG_KEY)).toBe("true");
    first.unmount();

    render(
      <DebugProvider available storage={storage}>
        <Probe />
      </DebugProvider>,
    );
    expect(screen.getByText("debug true, available true")).toBeTruthy();
  });

  it("keeps debug false when the switch is not available, even if storage says true", () => {
    const storage = fakeStorage();
    storage.setItem(DEBUG_KEY, "true");
    render(
      <DebugProvider available={false} storage={storage}>
        <Probe />
      </DebugProvider>,
    );
    expect(screen.getByText("debug false, available false")).toBeTruthy();
    act(() => latest?.setDebug(true));
    expect(screen.getByText("debug false, available false")).toBeTruthy();
  });

  it("works and stays off when storage throws", () => {
    render(
      <DebugProvider available storage={throwingStorage()}>
        <Probe />
      </DebugProvider>,
    );
    expect(screen.getByText("debug false, available true")).toBeTruthy();
    act(() => latest?.setDebug(true));
    expect(screen.getByText("debug true, available true")).toBeTruthy();
  });

  it("works and stays off when no storage exists", () => {
    render(
      <DebugProvider available storage={null}>
        <Probe />
      </DebugProvider>,
    );
    expect(screen.getByText("debug false, available true")).toBeTruthy();
  });
});

describe("hasSuperUserGroup", () => {
  it.each([
    ["AdmSuperUsers", true],
    ["Administrators, AdmSuperUsers", true],
    ["Administrators|AdmSuperUsers", true],
    ["Administrators", false],
    ["AdmSuperUsersX", false],
    ["", false],
    [undefined, false],
    [7, false],
  ])("gives %j as %s", (group, expected) => {
    expect(hasSuperUserGroup(group)).toBe(expected);
  });
});
