// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, renderHook, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MOVE_NOTES_TEXT } from "./move-notes";
import { NOTE_TEXT } from "./note-text";
import { NotesFilePanel, useNotesFiles } from "./NotesFilePanel";

// The files of the notes after moves that Assist cannot prove (slice 13 Task 29). Each one can have the only copy of a note.

const fileOf = (name: string) => ({ name, bytes: new TextEncoder().encode(name), type: "text/csv" });
const leavePage = () => !window.dispatchEvent(new Event("beforeunload", { cancelable: true }));

beforeEach(() => {
  URL.createObjectURL = vi.fn(() => "blob:made-up");
  URL.revokeObjectURL = vi.fn();
});
afterEach(cleanup);

function Page({ hook }: { hook: ReturnType<typeof useNotesFiles> }) {
  return <NotesFilePanel files={hook} />;
}

function start() {
  const { result } = renderHook(() => useNotesFiles());
  const view = render(<Page hook={result.current} />);
  return { files: result, draw: () => view.rerender(<Page hook={result.current} />) };
}

describe("the files of the notes", () => {
  it("keeps each file with its scheme until the person closes that file", () => {
    const { files, draw } = start();
    act(() => files.current.add(55, fileOf("one.csv")));
    act(() => files.current.add(66, fileOf("two.csv")));
    draw();
    const all = screen.getAllByRole("region", { name: /^File/ });
    expect(all.map((one) => one.getAttribute("aria-label"))).toEqual([MOVE_NOTES_TEXT.fileTitle(55, 1, 2), MOVE_NOTES_TEXT.fileTitle(66, 2, 2)]);
    fireEvent.click(within(all[0]).getByRole("button", { name: MOVE_NOTES_TEXT.fileClose }));
    draw();
    expect(screen.getAllByRole("region", { name: /^File/ })).toHaveLength(1);
    expect(files.current.list.map(({ file }) => file.name)).toEqual(["two.csv"]);
  });

  it("asks before the page closes while a file is not downloaded", () => {
    const { files, draw } = start();
    expect(leavePage()).toBe(false);
    act(() => files.current.add(55, fileOf("one.csv")));
    act(() => files.current.add(55, fileOf("two.csv")));
    draw();
    const downloads = () => screen.getAllByRole("button", { name: NOTE_TEXT.download });
    fireEvent.click(downloads()[0]);
    draw();
    expect(leavePage()).toBe(true);
    fireEvent.click(downloads()[1]);
    draw();
    expect(leavePage()).toBe(false);
  });

  it("asks before a sign-out while a file is not downloaded", () => {
    const { files, draw } = start();
    const go = vi.fn();
    act(() => files.current.leaveTo(go));
    expect(go).toHaveBeenCalledTimes(1);
    act(() => files.current.add(55, fileOf("one.csv")));
    act(() => files.current.leaveTo(go));
    draw();
    expect(go).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole("button", { name: MOVE_NOTES_TEXT.fileKeep }));
    draw();
    expect(files.current.list).toHaveLength(1);
    act(() => files.current.leaveTo(go));
    draw();
    fireEvent.click(screen.getByRole("button", { name: NOTE_TEXT.leaveFile }));
    expect(go).toHaveBeenCalledTimes(2);
  });
});
