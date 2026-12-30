import { useRef, type KeyboardEvent, type PointerEvent } from "react";

// One arrow key press moves the divider by this many pixels.
export const KEY_STEP = 16;

type DividerProps = {
  label: string;
  // The id of the panel on the left of the divider.
  controls: string;
  // The width of the panel on the left of the divider.
  value: number;
  min: number;
  max: number;
  // Each move of a drag.
  onChange: (value: number) => void;
  // The end of a drag, and each key press. Only this one keeps the value.
  onCommit: (value: number) => void;
};

function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), Math.max(min, max));
}

// A vertical divider between two panels. It moves by pointer drag and by keyboard.
export function Divider({ label, controls, value, min, max, onChange, onCommit }: DividerProps) {
  const drag = useRef<{ pointerId: number; startX: number; startValue: number; last: number } | null>(null);

  function pointerDown(event: PointerEvent<HTMLDivElement>) {
    if (event.button !== 0) return;
    event.preventDefault();
    drag.current = { pointerId: event.pointerId, startX: event.clientX, startValue: value, last: value };
    // jsdom has no pointer capture. Real browsers keep the drag when the pointer leaves the divider.
    event.currentTarget.setPointerCapture?.(event.pointerId);
  }

  function pointerMove(event: PointerEvent<HTMLDivElement>) {
    const current = drag.current;
    if (!current || current.pointerId !== event.pointerId) return;
    // No button is down: the release happened outside the page. End the drag.
    if (event.buttons === 0) return pointerEnd(event);
    current.last = clamp(current.startValue + event.clientX - current.startX, min, max);
    onChange(current.last);
  }

  // Pointer up, cancel, or a lost capture. Keep the last value once.
  function pointerEnd(event: PointerEvent<HTMLDivElement>) {
    const current = drag.current;
    if (!current || current.pointerId !== event.pointerId) return;
    drag.current = null;
    if (event.currentTarget.hasPointerCapture?.(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
    if (current.last !== current.startValue) onCommit(current.last);
  }

  function keyDown(event: KeyboardEvent<HTMLDivElement>) {
    const next: Record<string, number> = {
      ArrowLeft: value - KEY_STEP,
      ArrowRight: value + KEY_STEP,
      Home: min,
      End: max,
    };
    if (!(event.key in next)) return;
    event.preventDefault();
    onCommit(clamp(next[event.key], min, max));
  }

  return (
    <div
      role="separator"
      aria-orientation="vertical"
      aria-label={label}
      aria-controls={controls}
      aria-valuenow={value}
      aria-valuemin={min}
      aria-valuemax={Math.max(min, max)}
      tabIndex={0}
      className="divider"
      onPointerDown={pointerDown}
      onPointerMove={pointerMove}
      onPointerUp={pointerEnd}
      onPointerCancel={pointerEnd}
      onLostPointerCapture={pointerEnd}
      onKeyDown={keyDown}
    >
      <span className="divider__grip" aria-hidden="true" />
      <span className="divider__handle" aria-hidden="true" />
    </div>
  );
}
