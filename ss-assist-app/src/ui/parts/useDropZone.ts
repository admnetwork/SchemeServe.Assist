import { useEffect, useRef, useState, type DragEvent } from "react";

// A zone that takes files by drag and drop. `over` is true while the person drags over the zone or over an element in it.
// Spread `zone` on the element of the zone. The panel decides in onFiles what it does with the files.

// True when the drag leaves the zone. The browser sends a leave each time that the pointer moves from one element of the zone to
// another. relatedTarget is the element that the pointer enters. It is null when the drag leaves the window, and also in some
// browsers for each leave. The enter of the new element comes before the leave of the old one, so with null, a leave of
// the last element that the drag entered is the end.
function leavesZone({ currentTarget, relatedTarget, target }: DragEvent<HTMLElement>, lastEntered: EventTarget | null): boolean {
  if (relatedTarget instanceof Node) return !currentTarget.contains(relatedTarget);
  return target === lastEntered;
}

export function useDropZone(onFiles: (files: FileList | null) => void) {
  const [over, setOver] = useState(false);
  const element = useRef<HTMLElement | null>(null);
  const lastEntered = useRef<EventTarget | null>(null);

  // A leave can be missing, such as when the last element goes from the page. So a drag that enters an element outside the zone,
  // or ends, also ends the mark. The browser sends no mouse move during a drag, so a mouse move says that the drag ended.
  useEffect(() => {
    if (!over) return;
    const end = () => setOver(false);
    const enter = ({ target }: Event) => {
      if (!(target instanceof Node && element.current?.contains(target))) end();
    };
    document.addEventListener("dragenter", enter, true);
    document.addEventListener("drop", end, true);
    document.addEventListener("dragend", end, true);
    document.addEventListener("mousemove", end, true);
    return () => {
      document.removeEventListener("dragenter", enter, true);
      document.removeEventListener("drop", end, true);
      document.removeEventListener("dragend", end, true);
      document.removeEventListener("mousemove", end, true);
    };
  }, [over]);

  const zone = {
    onDragEnter: (event: DragEvent<HTMLElement>) => {
      event.preventDefault();
      element.current = event.currentTarget;
      lastEntered.current = event.target;
      setOver(true);
    },
    onDragOver: (event: DragEvent<HTMLElement>) => event.preventDefault(),
    onDragLeave: (event: DragEvent<HTMLElement>) => {
      if (leavesZone(event, lastEntered.current)) setOver(false);
    },
    onDrop: (event: DragEvent<HTMLElement>) => {
      event.preventDefault();
      setOver(false);
      onFiles(event.dataTransfer?.files ?? null);
    },
  };
  return { over, zone };
}
