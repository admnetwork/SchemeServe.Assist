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
export function QuestionIcon({ size = 14, className = "qs-tree__icon" }: { size?: number; className?: string }) {
  return (
    <svg aria-hidden="true" width={size} height={size} viewBox="0 0 24 24" className={`icon ${className}`.trim()}>
      <circle cx="12" cy="12" r="8.5" />
      <path d="M9.5 9.5a2.5 2.5 0 114 2c-.9.6-1.5 1.2-1.5 2.2M12 16.8v.1" />
    </svg>
  );
}

// A chip: Clef made the choice. Artboard S04.
export function ClefIcon() {
  return (
    <svg aria-hidden="true" width="12" height="12" viewBox="0 0 24 24" className="icon">
      <rect x="7" y="7" width="10" height="10" rx="1.5" />
      <path d="M10 3v4M14 3v4M10 17v4M14 17v4M3 10h4M3 14h4M17 10h4M17 14h4" />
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
export function PanelIcon({ size = 16 }: { size?: number }) {
  return (
    <svg aria-hidden="true" width={size} height={size} viewBox="0 0 24 24" className="icon">
      <rect x="3" y="4" width="18" height="16" rx="2" />
      <path d="M9 4v16" />
    </svg>
  );
}

// The state of a stage in the strip of the loop, artboards A02 to E16: a tick, a clock, an arc, a lock, a cross, a dash, and
// a mark for a read-back that differs.
const STAGE_PATHS = {
  done: "M5 12.5l4.5 4.5L19 7.5",
  waiting: "M12 3.5a8.5 8.5 0 110 17 8.5 8.5 0 010-17zM12 7.5V12l3 2",
  busy: "M12 3.5a8.5 8.5 0 108.5 8.5",
  blocked: "M7 11h10a2 2 0 012 2v5a2 2 0 01-2 2H7a2 2 0 01-2-2v-5a2 2 0 012-2zM8 11V8a4 4 0 018 0v3",
  stopped: "M6 6l12 12M18 6L6 18",
  none: "M5 12h14",
  differs: "M12 5v9M12 18.5v.5",
} as const;

export type StageState = keyof typeof STAGE_PATHS;

export function StageIcon({ state }: { state: StageState }) {
  return (
    <svg aria-hidden="true" width="14" height="14" viewBox="0 0 24 24" className="icon loop-strip__icon" data-state={state}>
      <path d={STAGE_PATHS[state]} />
    </svg>
  );
}

// The mark of a source or a record that Assist only reads.
export function LockIcon() {
  return (
    <svg aria-hidden="true" width="12" height="12" viewBox="0 0 24 24" className="icon">
      <path d={STAGE_PATHS.blocked} />
    </svg>
  );
}

// The buttons of the subject bar and the start cards, artboards Main and E03. A button with no artboard has an icon of the
// same set.
const JOB_PATHS = {
  start: "M4 11l8-7 8 7v9H4zM10 20v-6h4v6",
  compare: "M10 8h8a2 2 0 012 2v8a2 2 0 01-2 2h-8a2 2 0 01-2-2v-8a2 2 0 012-2zM16 8V6a2 2 0 00-2-2H6a2 2 0 00-2 2v8a2 2 0 002 2h2",
  page: "M7 3h7l5 5v13H7zM14 3v5h5",
  up: "M12 19V5M6 11l6-6 6 6",
  down: "M12 5v14M6 13l6 6 6-6",
  answers: "M8 6h12M8 12h12M8 18h12M3.500 6l1 1 1.500-2M3.500 12l1 1 1.500-2M3.500 18l1 1 1.500-2",
  words: "M7 3h7l5 5v13H7zM14 3v5h5M10 13h6M10 17h6",
  table: "M5 5h14a2 2 0 012 2v10a2 2 0 01-2 2H5a2 2 0 01-2-2V7a2 2 0 012-2zM3 10h18M9 5v14",
  shield: "M12 3l7 3v5c0 4.500-3 8-7 10-4-2-7-5.500-7-10V6z",
  chart: "M4 20h16M7 16v-5M12 16V6M17 16v-8",
  search: "M11 5a6 6 0 110 12 6 6 0 010-12zM20 20l-4.500-4.500",
  person: "M12 4.500a3.500 3.500 0 110 7 3.500 3.500 0 010-7zM5 20a7 7 0 0114 0",
  pencil: "M4 20l1-4L16 5l3 3L8 19zM14 7l3 3",
  layers: "M12 4l9 5-9 5-9-5zM3 14l9 5 9-5",
  list: "M8 6h12M8 12h12M8 18h12M4 6h.1M4 12h.1M4 18h.1",
  again: "M20 12a8 8 0 11-2.300-5.600M20 4v5h-5",
} as const;

export type JobIconName = keyof typeof JOB_PATHS;

export function JobIcon({ name, size = 14, className = "" }: { name: JobIconName; size?: number; className?: string }) {
  return (
    <svg aria-hidden="true" width={size} height={size} viewBox="0 0 24 24" className={`icon ${className}`.trim()}>
      <path d={JOB_PATHS[name]} />
    </svg>
  );
}

// A new conversation: a message with a plus.
export function NewChatIcon() {
  return (
    <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" className="icon">
      <path d="M5 5h14a1 1 0 011 1v10a1 1 0 01-1 1h-8l-4 3v-3H5a1 1 0 01-1-1V6a1 1 0 011-1zM12 8v6M9 11h6" />
    </svg>
  );
}

// The row facts of the question-set tree, in the forms of the Mono editor icons. The text label of each fact is
// beside the icon, so the icon stays decorative.
const FACT_PATHS = {
  // An asterisk.
  required: "M12 5v14M6 8.5l12 7M18 8.5l-12 7",
  // A lightning bolt.
  hasTriggers: "M13 3L5 14h6l-1 7 8-11h-6z",
  // Two links of a chain.
  usedInTrigger: "M10 14a4 4 0 005.7 0l3-3a4 4 0 00-5.7-5.7l-1 1M14 10a4 4 0 00-5.7 0l-3 3a4 4 0 005.7 5.7l1-1",
  // A shield with a tick.
  hasValidators: "M12 3l7 3v5c0 4.5-3 8-7 10-4-2-7-5.5-7-10V6zM9 12l2 2 4-4",
} as const;

export type FactIconName = keyof typeof FACT_PATHS;

export function FactIcon({ name }: { name: FactIconName }) {
  return (
    <svg aria-hidden="true" width="13" height="13" viewBox="0 0 24 24" className="icon qs-tree__fact-icon">
      <path d={FACT_PATHS[name]} />
    </svg>
  );
}

// An envelope: an email of the platform. Artboard C04.
export function MailIcon() {
  return (
    <svg aria-hidden="true" width="14" height="14" viewBox="0 0 24 24" className="icon">
      <path d="M4 6h16v12H4zM4 7l8 6 8-6" />
    </svg>
  );
}

// Two sheets: copy. After a copy, a tick.
export function CopyIcon({ done, size = 13 }: { done: boolean; size?: number }) {
  return (
    <svg aria-hidden="true" width={size} height={size} viewBox="0 0 24 24" className="icon">
      <path d={done ? "M5 12.5l4.5 4.5L19 7.5" : "M9 9h10v11H9zM15 9V4H5v11h4"} />
    </svg>
  );
}

// A page with a folded corner: the note of an author. An item with a note has the lines in it, and one with no note has a plus.
export function NoteIcon({ full }: { full: boolean }) {
  return (
    <svg aria-hidden="true" width="13" height="13" viewBox="0 0 24 24" className="icon">
      <path d={full ? "M5 4h14v10l-6 6H5zM13 20v-6h6M8 8h8M8 12h4" : "M5 4h14v10l-6 6H5zM13 20v-6h6M12 7v6M9 10h6"} />
    </svg>
  );
}

// A tick: a done state, such as the picked client of artboard C02.
export function TickIcon() {
  return (
    <svg aria-hidden="true" width="12" height="12" viewBox="0 0 24 24" className="icon">
      <path d="M5 12.5l4.5 4.5L19 7.5" />
    </svg>
  );
}

// A triangle with a mark: a warning, such as a referred record. Artboard C01.
export function WarningIcon() {
  return (
    <svg aria-hidden="true" width="12" height="12" viewBox="0 0 24 24" className="icon">
      <path d="M12 4l9 16H3zM12 10v4.5M12 17.5v.1" />
    </svg>
  );
}

// The icons of the find panel tabs, artboard C01: a list, a person, and a magnifier.
const FIND_TAB_PATHS = {
  list: "M8 6h12M8 12h12M8 18h12M4 6h.1M4 12h.1M4 18h.1",
  person: "M12 4.5a3.5 3.5 0 110 7 3.5 3.5 0 010-7zM5 20a7 7 0 0114 0",
  search: "M11 5a6 6 0 110 12 6 6 0 010-12zM20 20l-4.5-4.5",
} as const;

export function FindTabIcon({ name }: { name: keyof typeof FIND_TAB_PATHS }) {
  return (
    <svg aria-hidden="true" width="14" height="14" viewBox="0 0 24 24" className="icon">
      <path d={FIND_TAB_PATHS[name]} />
    </svg>
  );
}

// The icons of the case sources in Context, artboard C03: the record, the client, the history, the answers, the
// question set, and the referrals.
const CASE_SOURCE_PATHS = {
  record: "M7 3h7l5 5v13H7zM14 3v5h5M10 13h6M10 17h6",
  client: "M12 4.5a3.5 3.5 0 110 7 3.5 3.5 0 010-7zM5 20a7 7 0 0114 0",
  history: "M4 12a8 8 0 108-8 8 8 0 00-6.5 3.4M4 4v4h4M12 8v4l3 2",
  answers: "M5 5h14a2 2 0 012 2v10a2 2 0 01-2 2H5a2 2 0 01-2-2V7a2 2 0 012-2zM3 10h18M9 5v14",
  set: "M8 6h12M8 12h12M8 18h12M4 6h.1M4 12h.1M4 18h.1",
  referrals: "M12 4l9 16H3zM12 10v4.5M12 17.5v.1",
  // Slice 7 Task 21: the documents on the case, two pages.
  documents: "M9 3h7l4 4v11H9zM16 3v4h4M5 7v14h11",
} as const;

export type CaseSourceIconName = keyof typeof CASE_SOURCE_PATHS;

export function CaseSourceIcon({ name }: { name: CaseSourceIconName }) {
  return (
    <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" className="icon scheme-source__icon">
      <path d={CASE_SOURCE_PATHS[name]} />
    </svg>
  );
}

// The controls and marks of the case view, artboard C03: a run mark, an arrow, and a crossed eye for what was not read.
const CASE_MARK_PATHS = {
  play: "M8 5l11 7-11 7z",
  arrow: "M4 12h15M13 6l6 6-6 6",
  "not-read": "M4 4l16 16M10 6.3A9 9 0 0121 12a12 12 0 01-2.4 3.2M6.3 7.6A12 12 0 003 12a9 9 0 0012 4.8M10 10a3 3 0 004 4",
} as const;

export function CaseMarkIcon({ name, size = 14 }: { name: keyof typeof CASE_MARK_PATHS; size?: number }) {
  return (
    <svg aria-hidden="true" width={size} height={size} viewBox="0 0 24 24" className="icon">
      <path d={CASE_MARK_PATHS[name]} />
    </svg>
  );
}

// The lines of the combined result of the rule test, artboard R06.
const RESULT_PATHS = {
  refer: "M12 3.5a8.5 8.5 0 110 17 8.5 8.5 0 010-17zM9.5 9.5a2.5 2.5 0 114 2c-.9.6-1.5 1.2-1.5 2.2M12 16.8v.1",
  decline: STAGE_PATHS.stopped,
  add: "M12 5v14M5 12h14",
  remove: STAGE_PATHS.none,
  answer: JOB_PATHS.pencil,
  money: "M17 7.5A3.5 3.5 0 0010 8v8a3 3 0 01-2.5 3.500H17M7.500 13H14",
  document: JOB_PATHS.words,
  email: "M4 6h16v12H4zM4 7l8 6 8-6",
  other: "M8 5l11 7-11 7z",
} as const;

export type ResultIconName = keyof typeof RESULT_PATHS;

export function ResultIcon({ name }: { name: ResultIconName }) {
  return (
    <svg aria-hidden="true" width="14" height="14" viewBox="0 0 24 24" className="icon">
      <path d={RESULT_PATHS[name]} />
    </svg>
  );
}

// What a press on the microphone button does. The two marks have different shapes, so the state does not depend on colour.
const MICROPHONE_PATHS = {
  start: "M12 3a3 3 0 0 1 3 3v6a3 3 0 0 1-6 0V6a3 3 0 0 1 3-3zM5.5 11.5a6.5 6.5 0 0 0 13 0M12 18v3",
  stop: "M7 7h10v10H7z",
} as const;

export function MicrophoneIcon({ name }: { name: keyof typeof MICROPHONE_PATHS }) {
  return (
    <svg aria-hidden="true" width="14" height="14" viewBox="0 0 24 24" className="icon">
      <path d={MICROPHONE_PATHS[name]} />
    </svg>
  );
}
