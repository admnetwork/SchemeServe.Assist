// Slice 0 has no subject. "Open or find" stays inactive until a later slice.
export function SubjectBar() {
  return (
    <div className="subject-bar">
      <span className="subject-bar__label">Subject</span>
      <span className="subject-bar__empty">No subject yet</span>
      <button type="button" className="small-button" disabled>
        <svg aria-hidden="true" width="14" height="14" viewBox="0 0 24 24" className="icon">
          <circle cx="11" cy="11" r="6" />
          <path d="M20 20l-4.5-4.5" />
        </svg>
        Open or find
      </button>
    </div>
  );
}
