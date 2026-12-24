// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { downloadFile } from "./download";

// Slice 7 Task 2: the download of a bundle file. Some browsers cancel a download when the page revokes its object URL
// in the same task as the click, so the revoke waits.

beforeEach(() => {
  vi.useFakeTimers();
  URL.createObjectURL = vi.fn(() => "blob:assist/1");
  URL.revokeObjectURL = vi.fn();
  vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("downloadFile", () => {
  it("clicks a link with the file name, and revokes the object URL only after a delay", () => {
    downloadFile("bundle.zip", new Uint8Array([1, 2, 3]));
    expect(HTMLAnchorElement.prototype.click).toHaveBeenCalledTimes(1);
    expect(URL.revokeObjectURL).not.toHaveBeenCalled();
    vi.runAllTimers();
    expect(URL.revokeObjectURL).toHaveBeenCalledWith("blob:assist/1");
  });

  it("gives a function that revokes the object URL at once, one time", () => {
    const release = downloadFile("bundle.zip", new Uint8Array([1]));
    release();
    expect(URL.revokeObjectURL).toHaveBeenCalledTimes(1);
    release();
    vi.runAllTimers();
    expect(URL.revokeObjectURL).toHaveBeenCalledTimes(1);
  });

  it("leaves no link in the page", () => {
    downloadFile("bundle.zip", new Uint8Array([1]));
    expect(document.querySelectorAll("a[download]")).toHaveLength(0);
  });
});
