import type { ReactNode } from "react";
import type { SessionIdentity } from "../client/session";
import { useDebug } from "./debug";
import { EnvTag } from "./EnvTag";
import { useTheme, type Theme } from "./theme";

type TopBarProps = {
  identity?: SessionIdentity;
  userName?: string;
  // The number of proposals in this session. History is not active yet.
  proposalCount?: number;
  // Own mode only. Cookie mode has no sign-out in Assist.
  onSignOut?: () => void;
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

export function TopBar({ identity, userName, proposalCount = 0, onSignOut }: TopBarProps) {
  const { debug, available, setDebug } = useDebug();
  return (
    <header className="top-bar">
      <div className="top-bar__start">
        <span className="top-bar__product">SchemeServe Assist</span>
        {identity && <EnvTag environment={identity.environment} />}
      </div>
      <div className="top-bar__end">
        {identity ? (
        <>
          <button type="button" className="bar-button" disabled>
            <svg aria-hidden="true" width="15" height="15" viewBox="0 0 24 24" className="icon">
              <path d="M4 12a8 8 0 108-8 8 8 0 00-6.500 3.400M4 4v4h4M12 8v4l3 2" />
            </svg>
            History, {proposalCount} {proposalCount === 1 ? "proposal" : "proposals"}
          </button>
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
          <span className="top-bar__account">
            <code className="mono">acct {identity.accountId}</code>
          </span>
          {userName !== undefined && (
            <span className="top-bar__user">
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
