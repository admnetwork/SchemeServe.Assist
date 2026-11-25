// ADM shared chrome: internal strip, dark header, grouped sidebar, launcher panel.

const AdmStrip = ({ onExit }) => (
  <div className="adm-stripwrap">
    <div className="adm-strip">
      <i className="fa-solid fa-shield-halved"></i>
      Internal administration — actions here affect live client data and are logged against your name
      <a className="adm-strip__exit" href="#" onClick={(e) => { e.preventDefault(); onExit(); }}>
        Leave ADM
      </a>
    </div>
  </div>
);

const AdmHeader = ({ onToggleLauncher, launcherOpen }) => (
  <header className="adm-header">
    <div className="adm-header__brand">
      <img src="../../assets/logo-linear.png" alt="SchemeServe" />
      <span className="adm-header__mark">ADM</span>
    </div>
    <button
      className={`adm-btn ${launcherOpen ? "adm-btn--primary" : "adm-btn--ghost"}`}
      onClick={onToggleLauncher}
    >
      <i className={`fa-light fa-${launcherOpen ? "xmark" : "grid-2"}`}></i>
      All admin tools
    </button>
    <div className="adm-header__search">
      <i className="fa-light fa-magnifying-glass"></i>
      <input placeholder="Jump to tenant, user, policy ref or job ID…" />
    </div>
    <div className="adm-header__right">
      <div className="adm-header__who">
        <b>Simon Barnes</b>
        <span>Super admin · SchemeServe internal</span>
      </div>
      <span className="ssk-avatar ssk-avatar--md ssk-avatar--purple">SB</span>
    </div>
  </header>
);

const ADM_SECTIONS = [
  {
    label: "Tenants",
    items: [
      { id: "tenants",   icon: "buildings",     name: "Tenant directory",   desc: "All client instances" },
      { id: "tenants",   icon: "sliders",       name: "Instance settings",  desc: "Per-tenant configuration" },
      { id: "tenants",   icon: "palette",       name: "Branding overrides", desc: "Logo & primary colour" },
      { id: "tenants",   icon: "box-archive",   name: "Decommissioning",    desc: "Offboard an instance", guarded: true },
    ],
  },
  {
    label: "Access",
    items: [
      { id: "audit",     icon: "user-group",         name: "Internal users",    desc: "SchemeServe staff accounts" },
      { id: "audit",     icon: "key",                name: "Role definitions",  desc: "Permission templates" },
      { id: "tenant",    icon: "user-secret",        name: "Impersonation",     desc: "Act as a client user", guarded: true },
      { id: "audit",     icon: "shield-check",       name: "Session control",   desc: "Force sign-out, MFA resets", guarded: true },
    ],
  },
  {
    label: "Platform",
    items: [
      { id: "tenant",    icon: "toggle-on",     name: "Feature flags",      desc: "Global & per-tenant rollout" },
      { id: "overview",  icon: "heart-pulse",   name: "System health",      desc: "Queues, jobs, integrations" },
      { id: "overview",  icon: "code-branch",   name: "Release channels",   desc: "Who gets what build" },
      { id: "overview",  icon: "gauge-high",    name: "Rate limits",        desc: "API throttles per tenant" },
    ],
  },
  {
    label: "Data & records",
    items: [
      { id: "audit",     icon: "clipboard-list", name: "Audit log",         desc: "Every internal action" },
      { id: "overview",  icon: "database",       name: "Data tools",        desc: "Bulk correction & replay", guarded: true },
      { id: "overview",  icon: "file-export",    name: "Export requests",   desc: "Client data extractions" },
      { id: "overview",  icon: "trash-can-arrow-up", name: "Restore bin",   desc: "Recover deleted records" },
    ],
  },
];

const AdmLauncher = ({ onNavigate, onClose }) => (
  <React.Fragment>
    <div className="adm-launcher-backdrop" onClick={onClose}></div>
    <div className="adm-launcher">
      <div className="adm-launcher__grid">
        {ADM_SECTIONS.map((sec) => (
          <div className="adm-launcher__col" key={sec.label}>
            <div className="adm-launcher__coltitle">{sec.label}</div>
            {sec.items.map((it) => (
              <button
                key={it.name}
                className={`adm-launch-item ${it.guarded ? "adm-launch-item--guarded" : ""}`}
                onClick={() => { onNavigate(it.id); onClose(); }}
              >
                <i className={`fa-light fa-${it.icon}`}></i>
                <span>
                  <b>{it.name}</b>
                  <span>{it.desc}</span>
                </span>
              </button>
            ))}
          </div>
        ))}
      </div>
    </div>
  </React.Fragment>
);

const ADM_NAV = [
  {
    label: "Overview",
    items: [{ id: "overview", icon: "gauge-high", name: "Platform overview" }],
  },
  {
    label: "Tenants",
    items: [
      { id: "tenants", icon: "buildings", name: "Tenant directory", count: "142" },
      { id: "tenant",  icon: "sliders",   name: "Instance settings" },
    ],
  },
  {
    label: "Platform",
    items: [
      { id: "overview", icon: "toggle-on",   name: "Feature flags", count: "38" },
      { id: "overview", icon: "heart-pulse", name: "System health" },
    ],
  },
  {
    label: "Oversight",
    items: [
      { id: "audit",  icon: "clipboard-list", name: "Audit log" },
      { id: "tenant", icon: "user-secret",    name: "Impersonation", danger: true },
    ],
  },
];

const AdmSidebar = ({ route, onNavigate }) => (
  <aside className="adm-sidebar">
    {ADM_NAV.map((group) => (
      <div className="adm-group" key={group.label}>
        <div className="adm-group__label">{group.label}</div>
        {group.items.map((it) => (
          <button
            key={it.name}
            className={`adm-nav ${route === it.id ? "adm-nav--active" : ""} ${it.danger ? "adm-nav--danger" : ""}`}
            onClick={() => onNavigate(it.id)}
          >
            <i className={`fa-light fa-${it.icon}`}></i>
            <span>{it.name}</span>
            {it.count && <span className="adm-nav__count">{it.count}</span>}
          </button>
        ))}
      </div>
    ))}
  </aside>
);

const AdmPageHead = ({ crumbs = [], title, subtitle, actions }) => (
  <div className="adm-pagehead">
    <div>
      {crumbs.length > 0 && (
        <div className="adm-crumbs">
          {crumbs.map((c, i) => (
            <React.Fragment key={i}>
              {i > 0 && <i className="fa-light fa-angle-right"></i>}
              {i === crumbs.length - 1 ? <b>{c}</b> : <span>{c}</span>}
            </React.Fragment>
          ))}
        </div>
      )}
      <h1>{title}</h1>
      {subtitle && <p>{subtitle}</p>}
    </div>
    {actions && <div className="adm-pagehead__actions">{actions}</div>}
  </div>
);

const AdmButton = ({ kind = "ghost", icon, children, onClick, disabled }) => (
  <button
    className={`adm-btn adm-btn--${disabled ? "disabled" : kind}`}
    onClick={disabled ? undefined : onClick}
    disabled={disabled}
  >
    {icon && <i className={`fa-light fa-${icon}`}></i>}
    {children}
  </button>
);

const AdmBadge = ({ kind, children }) => (
  <span className={`adm-badge adm-badge--${kind}`}>
    <span className="adm-badge__dot"></span>
    {children}
  </span>
);

// Typed-confirmation modal — the guard on every destructive ADM action.
const ConfirmDestructive = ({ title, body, confirmWord, confirmLabel, onCancel, onConfirm }) => {
  const [typed, setTyped] = React.useState("");
  const ready = typed.trim() === confirmWord;
  return (
    <div className="adm-modal-backdrop" onClick={onCancel}>
      <div className="adm-modal" onClick={(e) => e.stopPropagation()}>
        <div className="adm-modal__head">
          <i className="fa-solid fa-triangle-exclamation"></i>
          <h3>{title}</h3>
        </div>
        <div className="adm-modal__body">
          <p>{body}</p>
          <p>Type <code>{confirmWord}</code> to confirm.</p>
          <input
            className="adm-modal__input"
            value={typed}
            onChange={(e) => setTyped(e.target.value)}
            placeholder={confirmWord}
            autoFocus
          />
        </div>
        <div className="adm-modal__foot">
          <AdmButton kind="ghost" onClick={onCancel}>Cancel</AdmButton>
          <AdmButton kind={ready ? "solid-danger" : undefined} disabled={!ready} onClick={onConfirm}>
            {confirmLabel}
          </AdmButton>
        </div>
      </div>
    </div>
  );
};

Object.assign(window, {
  AdmStrip, AdmHeader, AdmLauncher, AdmSidebar, AdmPageHead,
  AdmButton, AdmBadge, ConfirmDestructive, ADM_SECTIONS,
});
