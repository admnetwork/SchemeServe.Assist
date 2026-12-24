// @vitest-environment jsdom
import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { useChatSettings, type SettingsStorage } from "./chat-settings";

// The two settings of the chat that the browser keeps (slice 13 Task 11).

afterEach(cleanup);

const MODE = "ss-assist.chat-mode";
const DATA = "ss-assist.chat-data";

function storageOf(values: Record<string, string> = {}) {
  const kept = new Map(Object.entries(values));
  const storage: SettingsStorage = { getItem: (key) => kept.get(key) ?? null, setItem: (key, value) => void kept.set(key, value), removeItem: (key) => void kept.delete(key) };
  return { kept, storage };
}

const read = (storage: SettingsStorage | null) => renderHook(() => useChatSettings(storage)).result;

describe("useChatSettings", () => {
  it("starts in Fast with no data choice, and writes nothing", () => {
    const { kept, storage } = storageOf();
    expect(read(storage).current).toMatchObject({ mode: "fast", data: undefined });
    expect(kept.size).toBe(0);
  });

  it("keeps the two choices of the person, and reads them again", () => {
    const { kept, storage } = storageOf();
    const first = read(storage);
    act(() => first.current.setMode("deep"));
    act(() => first.current.setData("real"));
    expect(first.current).toMatchObject({ mode: "deep", data: "real" });
    expect(Object.fromEntries(kept)).toEqual({ [MODE]: "deep", [DATA]: "real" });
    expect(read(storage).current).toMatchObject({ mode: "deep", data: "real" });
  });

  it("keeps Hide personal data, and reads it again", () => {
    const { kept, storage } = storageOf();
    const first = read(storage);
    act(() => first.current.setData("hide"));
    expect(kept.get(DATA)).toBe("hide");
    expect(read(storage).current.data).toBe("hide");
    expect(read(storage).current.dataNow()).toBe("hide");
  });

  // A value that this version does not know must never turn into real data.
  it.each(["HIDE", "", "REAL", " real", "true", '"real"', "null", "toString"])("counts the stored data choice %j as no choice, and leaves it", (value) => {
    const { kept, storage } = storageOf({ [DATA]: value, [MODE]: "deep" });
    expect(read(storage).current).toMatchObject({ mode: "deep", data: undefined });
    expect(kept.get(DATA)).toBe(value);
  });

  it.each(["", "max", "DEEP", "deep "])("reads the stored mode %j as Fast, and keeps the data choice", (value) => {
    expect(read(storageOf({ [MODE]: value, [DATA]: "real" }).storage).current).toMatchObject({ mode: "fast", data: "real" });
  });

  it.each<[string, SettingsStorage | null]>([
    ["is absent", null],
    [
      "throws",
      {
        getItem: vi.fn(() => {
          throw new DOMException("Denied", "SecurityError");
        }),
        setItem: vi.fn(() => {
          throw new DOMException("Full", "QuotaExceededError");
        }),
      },
    ],
  ])("has no data choice when the storage %s, and a choice still applies to the page", (_name, storage) => {
    const settings = read(storage);
    expect(settings.current).toMatchObject({ mode: "fast", data: undefined });
    act(() => settings.current.setMode("deep"));
    act(() => settings.current.setData("real"));
    expect(settings.current).toMatchObject({ mode: "deep", data: "real" });
  });

  it("removes the old value when the storage refuses the new one, so that it does not come back after a reload", () => {
    const { kept, storage } = storageOf({ [DATA]: "real", [MODE]: "deep" });
    storage.setItem = () => {
      throw new DOMException("Full", "QuotaExceededError");
    };
    const settings = read(storage);
    act(() => settings.current.setMode("fast"));
    act(() => settings.current.setData("real"));
    expect(kept.size).toBe(0);
    expect(settings.current).toMatchObject({ mode: "fast", data: "real" });
    expect(settings.current.dataNow()).toBe("real");
    expect(read(storage).current).toMatchObject({ mode: "fast", data: undefined });
  });

  it("keeps the choice of the page when the storage refuses the removal too", () => {
    const { storage } = storageOf({ [DATA]: "hide" });
    storage.setItem = storage.removeItem = () => {
      throw new DOMException("Denied", "SecurityError");
    };
    const settings = read(storage);
    act(() => settings.current.setData("real"));
    expect(settings.current.dataNow()).toBe("real");
    expect(settings.current.data).toBe("real");
  });

  it("reads the choice of another tab at the event, and at each use", () => {
    const { kept, storage } = storageOf({ [DATA]: "real" });
    const settings = read(storage);
    kept.set(DATA, "other");
    act(() => void window.dispatchEvent(new StorageEvent("storage", { key: "other" })));
    expect(settings.current.data).toBe("real");
    act(() => void window.dispatchEvent(new StorageEvent("storage", { key: DATA })));
    expect(settings.current.data).toBeUndefined();
    kept.set(DATA, "real");
    act(() => void expect(settings.current.dataNow()).toBe("real"));
    expect(settings.current.data).toBe("real");
    // The other tab cleared the whole storage. The event then has no key.
    kept.clear();
    act(() => void window.dispatchEvent(new StorageEvent("storage", { key: null })));
    expect(settings.current.data).toBeUndefined();
  });
});

// Slice 13 Task 14. Another user of the browser makes the data choice again. Nic can still change this.
describe("the owner of the data choice", () => {
  const readAs = (storage: SettingsStorage | null, owner: string) => renderHook(() => useChatSettings(storage, owner)).result;

  it("keeps the choice for the user who made it only", () => {
    const { kept, storage } = storageOf({ [MODE]: "deep" });
    const first = readAs(storage, "dev/7/42");
    act(() => first.current.setData("real"));
    expect(kept.get(DATA)).toBe("real dev/7/42");
    expect(readAs(storage, "dev/7/42").current).toMatchObject({ data: "real", mode: "deep" });
    for (const other of ["dev/7/43", "dev/8/42", "labs/7/42", "dev/7/4"]) {
      const { current } = readAs(storage, other);
      expect(current).toMatchObject({ data: undefined, mode: "deep" });
      expect(current.dataNow()).toBeUndefined();
    }
  });

  it("asks again for a choice with no owner, and takes the last choice in the browser only", () => {
    const { storage } = storageOf({ [DATA]: "real" });
    const first = readAs(storage, "dev/7/42");
    expect(first.current.data).toBeUndefined();
    act(() => first.current.setData("hide"));
    const second = readAs(storage, "dev/7/43");
    act(() => second.current.setData("real"));
    expect(first.current.dataNow()).toBeUndefined();
  });
});
