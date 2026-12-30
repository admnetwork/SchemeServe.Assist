import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import type { SessionIdentity } from "../client/session";
import { useDebug } from "./debug";
import { EnvTag } from "./EnvTag";
import type { SessionItem } from "./Proposal";
import { useTheme, type Theme } from "./theme";

type TopBarProps = {
  identity?: SessionIdentity;
  userName?: string;
  // The name of the signed-in account. Until it arrives, or when its read fails, the bar shows the account id.
  accountName?: string;
  // The number of proposals in this session.
  proposalCount?: number;
  // The proposals of this session, for the History list. With none, or with no onSelectProposal, History is disabled.
  proposals?: readonly SessionItem[];
  // The id of the proposal that the proposal panel shows.
  currentProposal?: string;
  onSelectProposal?: (id: string) => void;
  // Own mode only. Cookie mode has no sign-out in Assist.
  onSignOut?: () => void;
  // Cookie mode only: the time left of the SchemeServe session, such as "Session: 12 min left".
  timeLeft?: string;
  // The product name does the same as "Start" (slice 19, P8). off is the reason that it does nothing now.
  home?: { go: () => void; off?: string };
};

function initials(name: string): string {
  const parts = name.split(/\s+/).filter(Boolean);
  return parts
    .slice(0, 2)
    .map((part) => part[0].toUpperCase())
    .join("");
}

const THEME_CHOICES: readonly { theme: Theme; label: string; icon: ReactNode }[] = [
  {
    theme: "system",
    label: "System",
    icon: <path d="M3 5h18v11H3zM8 20h8M12 16v4" />,
  },
  {
    theme: "light",
    label: "Light",
    icon: (
      <>
        <circle cx="12" cy="12" r="4" />
        <path d="M12 2v2M12 20v2M4.900 4.900l1.400 1.400M17.700 17.700l1.400 1.400M2 12h2M20 12h2M4.900 19.100l1.400-1.400M17.700 6.300l1.400-1.400" />
      </>
    ),
  },
  {
    theme: "dark",
    label: "Dark",
    icon: <path d="M20 14.500A8 8 0 119.500 4a6.500 6.500 0 0010.500 10.500z" />,
  },
];

// Three toggle buttons. System follows the setting of the operating system.
function ThemeControl() {
  const { theme, setTheme } = useTheme();
  return (
    <div className="theme-control" role="group" aria-label="Theme">
      {THEME_CHOICES.map((choice) => (
        <button
          key={choice.theme}
          type="button"
          className="bar-button theme-control__button"
          aria-label={choice.label}
          title={choice.label}
          aria-pressed={theme === choice.theme}
          onClick={() => setTheme(choice.theme)}
        >
          <svg aria-hidden="true" width="15" height="15" viewBox="0 0 24 24" className="icon">
            {choice.icon}
          </svg>
        </button>
      ))}
    </div>
  );
}

type HistoryProps = {
  count: number;
  items: readonly SessionItem[];
  current?: string;
  onSelect?: (id: string) => void;
};

// The History button and its list of the proposals of this session. A pick shows that proposal in the proposal
// panel. Escape, a click outside, or a pick closes the list.
function History({ count, items, current, onSelect }: HistoryProps) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const listId = useId();
  const enabled = onSelect !== undefined && items.length > 0;

  useEffect(() => {
    if (!open) return;
    const outside = (event: MouseEvent) => {
      if (root.current && !root.current.contains(event.target as Node)) setOpen(false);
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      setOpen(false);
      button.current?.focus();
    };
    document.addEventListener("mousedown", outside);
    document.addEventListener("keydown", escape);
    return () => {
      document.removeEventListener("mousedown", outside);
      document.removeEventListener("keydown", escape);
    };
  }, [open]);

  return (
    <div className="history" ref={root}>
      <button
        ref={button}
        type="button"
        className="bar-button"
        disabled={!enabled}
        aria-expanded={enabled ? open : undefined}
        aria-controls={enabled && open ? listId : undefined}
        onClick={() => setOpen((value) => !value)}
      >
        <svg aria-hidden="true" width="15" height="15" viewBox="0 0 24 24" className="icon">
          <path d="M4 12a8 8 0 108-8 8 8 0 00-6.500 3.400M4 4v4h4M12 8v4l3 2" />
        </svg>
        History, {count} {count === 1 ? "proposal" : "proposals"}
      </button>
      {enabled && open && (
        <ul id={listId} className="history__list" aria-label="Proposals of this session" data-clarity-mask="true">
          {items.map((item) => (
            <li key={item.id}>
              <button
                type="button"
                className="history__item"
                aria-current={item.id === current ? "true" : undefined}
                onClick={() => {
                  setOpen(false);
                  // The list goes, so the focus goes to its button. A question of the page gives the focus back to it.
                  button.current?.focus();
                  onSelect(item.id);
                }}
              >
                <span className="history__number">Proposal {item.number}</span>
                <span className="history__title">{item.title}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export function TopBar({
  identity,
  userName,
  accountName,
  proposalCount = 0,
  proposals = [],
  currentProposal,
  onSelectProposal,
  onSignOut,
  timeLeft,
  home,
}: TopBarProps) {
  const { debug, available, setDebug } = useDebug();
  return (
    <header className="top-bar">
      <div className="top-bar__start">
        <img className="top-bar__logo" src={`${import.meta.env.BASE_URL}logo-icon.png`} alt="" height={26} />
        {home ? (
          <button type="button" className="top-bar__product" aria-disabled={home.off !== undefined ? true : undefined} title={home.off} onClick={() => home.off === undefined && home.go()}>
            SchemeServe Assist
          </button>
        ) : (
          <span className="top-bar__product">SchemeServe Assist</span>
        )}
        {identity && <EnvTag environment={identity.environment} />}
      </div>
      <div className="top-bar__end">
        {identity ? (
        <>
          <History
            count={proposalCount}
            items={proposals}
            current={currentProposal}
            onSelect={onSelectProposal}
          />
          {available && (
            <button
              type="button"
              className="bar-button"
              aria-pressed={debug}
              onClick={() => setDebug(!debug)}
            >
              Debug
            </button>
          )}
          <ThemeControl />
          {timeLeft !== undefined && <span className="top-bar__muted top-bar__session">{timeLeft}</span>}
          <span className="top-bar__account">
            {accountName !== undefined && (
              <span className="top-bar__account-name" title={accountName} data-clarity-mask="true">
                {accountName}
              </span>
            )}
            {(accountName === undefined || debug) && <code className="mono">acct {identity.accountId}</code>}
          </span>
          {userName !== undefined && (
            <span className="top-bar__user" data-clarity-mask="true">
              <span className="avatar" aria-hidden="true">
                {initials(userName)}
              </span>
              <span className="top-bar__name">{userName}</span>
            </span>
          )}
          {onSignOut && (
            <button type="button" className="bar-button" onClick={onSignOut}>
              Sign out
            </button>
          )}
        </>
      ) : (
        <>
          <ThemeControl />
          <span className="top-bar__muted">Not signed in</span>
        </>
        )}
      </div>
    </header>
  );
}
