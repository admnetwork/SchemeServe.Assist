// Stroke icons from design A02. Each one is decorative, so each is hidden from screen readers.
// The colour comes from the class of the icon, as currentColor.

// The chevron of a row that opens: right when closed, down when open.
export function Chevron({ open, size = 12 }: { open: boolean; size?: number }) {
  return (
    <svg aria-hidden="true" width={size} height={size} viewBox="0 0 24 24" className="icon chevron">
      <path d={open ? "M6 9l6 6 6-6" : "M9 6l6 6-6 6"} />
    </svg>
  );
}

export function PageIcon() {
  return (
    <svg aria-hidden="true" width="14" height="14" viewBox="0 0 24 24" className="icon qs-tree__icon">
      <path d="M7 3h7l5 5v13H7zM14 3v5h5M10 13h6M10 17h6" />
    </svg>
  );
}

// A circle with a question mark.
export function QuestionIcon() {
  return (
    <svg aria-hidden="true" width="14" height="14" viewBox="0 0 24 24" className="icon qs-tree__icon">
      <circle cx="12" cy="12" r="8.5" />
      <path d="M9.5 9.5a2.5 2.5 0 114 2c-.9.6-1.5 1.2-1.5 2.2M12 16.8v.1" />
    </svg>
  );
}

// Two layers: a scheme.
export function SchemeIcon() {
  return (
    <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" className="icon scheme-source__icon">
      <path d="M12 4l9 5-9 5-9-5zM3 14l9 5 9-5" />
    </svg>
  );
}

// A panel with a side bar: the Context rail button, artboard R09a.
export function PanelIcon() {
  return (
    <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" className="icon">
      <rect x="3" y="4" width="18" height="16" rx="2" />
      <path d="M9 4v16" />
    </svg>
  );
}
