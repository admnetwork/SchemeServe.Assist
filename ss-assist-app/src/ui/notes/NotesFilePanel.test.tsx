// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, renderHook, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { viewWords } from "../../../test/file-viewer";
import { MOVE_NOTES_TEXT } from "../../jobs/notes/move-notes";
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

  // Slice 19 Task 26.
  it("shows a file in the viewer, and the file still waits for its download", async () => {
    const { files, draw } = start();
    act(() => files.current.add(55, fileOf("one.csv")));
    draw();
    expect((await viewWords("View")).name).toBe("one.csv");
    expect(leavePage()).toBe(true);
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

  // The page asks before a sign-out while this is true (src/ui/ask-first.test.tsx).
  it("says that a file can be lost until the person downloads or closes it", () => {
    const { files } = start();
    expect(files.current.canLose).toBe(false);
    act(() => files.current.add(55, fileOf("one.csv")));
    expect(files.current.canLose).toBe(true);
    act(() => files.current.close(files.current.list[0]!.id));
    expect(files.current.canLose).toBe(false);
  });
});
