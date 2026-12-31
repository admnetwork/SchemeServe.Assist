// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { useDropZone } from "./useDropZone";

// The mark of a drop zone while the person drags files over it (Nic, 2026-12-31). The mark went on and off each time that the
// pointer moved over a child element.

function Zone({ onFiles = () => {} }: { onFiles?: (files: FileList | null) => void }) {
  const { over, zone } = useDropZone(onFiles);
  return (
    <>
      <div role="group" aria-label="Zone" data-over={over} {...zone}>
        <p>Title</p>
        <button type="button">Choose a file</button>
      </div>
      <p>Outside</p>
    </>
  );
}

const zone = () => screen.getByRole("group", { name: "Zone" });
const title = () => screen.getByText("Title");
const button = () => screen.getByRole("button");
const outside = () => screen.getByText("Outside");
const isOver = () => zone().dataset.over === "true";

// The browser sends the enter of the new element before the leave of the old one. relatedTarget is the other element, or null in
// a browser that does not give it.
function move(from: Element, to: Element, gives = true) {
  fireEvent.dragEnter(to, { relatedTarget: gives ? from : null });
  fireEvent.dragLeave(from, { relatedTarget: gives ? to : null });
}

afterEach(cleanup);

describe("useDropZone", () => {
  it.each([
    ["gives relatedTarget", true],
    ["gives null", false],
  ])("keeps the mark over each child, and ends it outside, when the browser %s", (_name, gives) => {
    render(<Zone />);
    expect(isOver()).toBe(false);
    move(outside(), zone(), gives);
    expect(isOver()).toBe(true);
    for (const [from, to] of [[zone(), title()], [title(), button()], [button(), zone()], [zone(), button()]] as const) {
      move(from, to, gives);
      expect(isOver()).toBe(true);
    }
    move(button(), outside(), gives);
    expect(isOver()).toBe(false);
  });

  it("ends the mark when the drag leaves the window from a child, or the person cancels it", () => {
    render(<Zone />);
    fireEvent.dragEnter(zone());
    move(zone(), title());
    fireEvent.dragLeave(title(), { relatedTarget: null });
    expect(isOver()).toBe(false);
  });

  it("gives the files of a drop on a child, one time, and ends the mark", () => {
    const onFiles = vi.fn();
    render(<Zone onFiles={onFiles} />);
    fireEvent.dragEnter(zone());
    move(zone(), title());
    const files = [new File(["synth"], "synth.json")];
    // False says that a handler stopped the default, which opens the file in the browser.
    expect(fireEvent.dragOver(title())).toBe(false);
    expect(fireEvent.drop(title(), { dataTransfer: { files } })).toBe(false);
    expect(onFiles).toHaveBeenCalledExactlyOnceWith(files);
    expect(isOver()).toBe(false);
  });

  // The browser sends no mouse move during a drag, so a mouse move says that the drag ended.
  it.each(["dragEnter", "drop", "dragEnd", "mouseMove"] as const)("ends the mark on a %s outside the zone, also when no leave came", (name) => {
    const onFiles = vi.fn();
    render(<Zone onFiles={onFiles} />);
    fireEvent.dragEnter(zone());
    expect(isOver()).toBe(true);
    fireEvent[name](outside());
    expect(isOver()).toBe(false);
    expect(onFiles).not.toHaveBeenCalled();
  });
});
