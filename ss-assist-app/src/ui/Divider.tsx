import { useRef, type KeyboardEvent, type PointerEvent } from "react";

// One arrow key press moves the divider by this many pixels.
export const KEY_STEP = 16;

type DividerProps = {
  label: string;
  // The width of the panel on the left of the divider.
  value: number;
  min: number;
  max: number;
  onChange: (value: number) => void;
};

function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), Math.max(min, max));
}

// A vertical divider between two panels. It moves by pointer drag and by keyboard.
export function Divider({ label, value, min, max, onChange }: DividerProps) {
  const drag = useRef<{ pointerId: number; startX: number; startValue: number } | null>(null);

  function pointerDown(event: PointerEvent<HTMLDivElement>) {
    if (event.button !== 0) return;
    event.preventDefault();
    drag.current = { pointerId: event.pointerId, startX: event.clientX, startValue: value };
    // jsdom has no pointer capture. Real browsers keep the drag when the pointer leaves the divider.
    event.currentTarget.setPointerCapture?.(event.pointerId);
  }

  function pointerMove(event: PointerEvent<HTMLDivElement>) {
    const current = drag.current;
    if (!current || current.pointerId !== event.pointerId) return;
    onChange(clamp(current.startValue + event.clientX - current.startX, min, max));
  }

  function pointerEnd(event: PointerEvent<HTMLDivElement>) {
    if (drag.current?.pointerId !== event.pointerId) return;
    drag.current = null;
    event.currentTarget.releasePointerCapture?.(event.pointerId);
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
    onChange(clamp(next[event.key], min, max));
  }

  return (
    <div
      role="separator"
      aria-orientation="vertical"
      aria-label={label}
      aria-valuenow={value}
      aria-valuemin={min}
      aria-valuemax={Math.max(min, max)}
      tabIndex={0}
      className="divider"
      onPointerDown={pointerDown}
      onPointerMove={pointerMove}
      onPointerUp={pointerEnd}
      onPointerCancel={pointerEnd}
      onKeyDown={keyDown}
    >
      <span className="divider__grip" aria-hidden="true" />
    </div>
  );
}
