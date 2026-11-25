/* @ds-bundle: {"format":4,"namespace":"SchemeServeDesignSystem_fdb960","components":[{"name":"AlertBar","sourcePath":"components/AlertBar/AlertBar.jsx"},{"name":"Badge","sourcePath":"components/Badge/Badge.jsx"},{"name":"Button","sourcePath":"components/Button/Button.jsx"}],"sourceHashes":{"components/AlertBar/AlertBar.jsx":"5f09bab24578","components/Badge/Badge.jsx":"725c5f14b030","components/Button/Button.jsx":"7d5fe6b66231","ui_kits/adm-console/components/AdmChrome.jsx":"34ab46d679b3","ui_kits/adm-console/components/screens/AdmAudit.jsx":"278e3383ce4f","ui_kits/adm-console/components/screens/AdmOverview.jsx":"ee90140ff1a1","ui_kits/adm-console/components/screens/AdmTenantDetail.jsx":"778e60a79aa9","ui_kits/adm-console/components/screens/AdmTenants.jsx":"0a3d8b6d8d1b","ui_kits/back-office/components/DataTable.jsx":"712b61d05f07","ui_kits/back-office/components/Header.jsx":"b0721f8b96e7","ui_kits/back-office/components/PageHeader.jsx":"093096f18f64","ui_kits/back-office/components/Primitives.jsx":"58b2843f819e","ui_kits/back-office/components/Sidebar.jsx":"9bd0e5dd16ae","ui_kits/back-office/components/screens/Accounting.jsx":"42617f90a6ef","ui_kits/back-office/components/screens/Dashboard.jsx":"d5d59fb5e110","ui_kits/back-office/components/screens/NewQuote.jsx":"0b188d4fa242","ui_kits/back-office/components/screens/Policies.jsx":"bbad09fa5ccc","ui_kits/back-office/components/screens/PolicyDetail.jsx":"25f354f18a94"},"inlinedExternals":[],"unexposedExports":[]} */

(() => {

const __ds_ns = (window.SchemeServeDesignSystem_fdb960 = window.SchemeServeDesignSystem_fdb960 || {});

const __ds_scope = {};

(__ds_ns.__errors = __ds_ns.__errors || []);

// components/AlertBar/AlertBar.jsx
try { (() => {
const RAILS = {
  success: "var(--ss-success-500)",
  warning: "var(--ss-warning-600)",
  danger: "var(--ss-danger-500)",
  info: "var(--ss-primary-500)"
};
const GLYPHS = {
  success: "check",
  warning: "exclamation",
  danger: "xmark",
  info: "info"
};

/**
 * Alert bar — a white card with a semantic left rail and soft lift shadow.
 * Optional inline text action and a dismiss control. British sentence-case copy.
 */
function AlertBar({
  kind = "success",
  message,
  action,
  onDismiss
}) {
  return /*#__PURE__*/React.createElement("div", {
    style: {
      display: "grid",
      gridTemplateColumns: "8px 1fr auto",
      alignItems: "stretch",
      background: "#fff",
      borderRadius: "var(--ss-radius-sm)",
      boxShadow: "var(--ss-shadow-alert)",
      overflow: "hidden",
      fontFamily: "var(--ss-font-sans)"
    }
  }, /*#__PURE__*/React.createElement("div", {
    style: {
      background: RAILS[kind]
    }
  }), /*#__PURE__*/React.createElement("div", {
    style: {
      display: "flex",
      alignItems: "center",
      gap: 12,
      padding: "14px 18px"
    }
  }, /*#__PURE__*/React.createElement("span", {
    style: {
      width: 22,
      height: 22,
      borderRadius: "50%",
      border: "1px solid currentColor",
      display: "inline-flex",
      alignItems: "center",
      justifyContent: "center",
      fontSize: 11,
      flexShrink: 0,
      color: RAILS[kind]
    }
  }, /*#__PURE__*/React.createElement("i", {
    className: `fa-solid fa-${GLYPHS[kind]}`
  })), /*#__PURE__*/React.createElement("span", {
    style: {
      fontSize: 14,
      lineHeight: 1.4,
      color: "var(--ss-fg)"
    }
  }, message)), /*#__PURE__*/React.createElement("div", {
    style: {
      display: "flex",
      alignItems: "center",
      gap: 18,
      paddingRight: 18
    }
  }, action ? /*#__PURE__*/React.createElement("a", {
    href: "#",
    onClick: e => {
      e.preventDefault();
      action.onClick && action.onClick();
    },
    style: {
      color: "var(--ss-primary-500)",
      textDecoration: "underline",
      fontSize: 14,
      fontWeight: 500
    }
  }, action.label) : null, onDismiss ? /*#__PURE__*/React.createElement("i", {
    className: "fa-light fa-xmark",
    onClick: onDismiss,
    style: {
      color: "var(--ss-fg-muted)",
      cursor: "pointer"
    }
  }) : null));
}
Object.assign(__ds_scope, { AlertBar });
})(); } catch (e) { __ds_ns.__errors.push({ path: "components/AlertBar/AlertBar.jsx", error: String((e && e.message) || e) }); }

// components/Badge/Badge.jsx
try { (() => {
const KINDS = {
  default: {
    background: "var(--ss-tag-neutral)",
    color: "var(--ss-neutral-800)"
  },
  success: {
    background: "var(--ss-success-100)",
    color: "#1F5A26"
  },
  warning: {
    background: "var(--ss-warning-100)",
    color: "#8A5500"
  },
  danger: {
    background: "#FCE5E5",
    color: "#8A1B1B"
  },
  info: {
    background: "var(--ss-tag-dark-blue)",
    color: "#1B2C8A"
  }
};

/**
 * Status badge — a pill with an optional leading dot. Semantic colours are
 * system-wide (never re-skinned per client). Uses the DM Sans display face.
 */
function Badge({
  kind = "default",
  dot = false,
  children
}) {
  return /*#__PURE__*/React.createElement("span", {
    style: {
      display: "inline-flex",
      alignItems: "center",
      gap: 6,
      padding: "3px 12px",
      borderRadius: "var(--ss-radius-pill)",
      fontFamily: "var(--ss-font-display)",
      fontSize: 12,
      lineHeight: 1.5,
      whiteSpace: "nowrap",
      ...KINDS[kind]
    }
  }, dot ? /*#__PURE__*/React.createElement("span", {
    style: {
      width: 6,
      height: 6,
      borderRadius: "50%",
      background: "currentColor"
    }
  }) : null, children);
}
Object.assign(__ds_scope, { Badge });
})(); } catch (e) { __ds_ns.__errors.push({ path: "components/Badge/Badge.jsx", error: String((e && e.message) || e) }); }

// components/Button/Button.jsx
try { (() => {
const SIZES = {
  sm: {
    padding: "6px 15px",
    fontSize: 12
  },
  md: {
    padding: "9px 18px",
    fontSize: 14
  },
  lg: {
    padding: "12px 22px",
    fontSize: 16
  }
};
const KINDS = {
  primary: {
    background: "var(--ss-primary-500)",
    color: "#fff",
    borderColor: "transparent"
  },
  secondary: {
    background: "#fff",
    color: "var(--ss-fg-strong)",
    borderColor: "var(--ss-border)"
  },
  ghost: {
    background: "transparent",
    color: "var(--ss-primary-500)",
    borderColor: "transparent"
  },
  destructive: {
    background: "var(--ss-danger-500)",
    color: "#fff",
    borderColor: "transparent"
  }
};
const HOVERS = {
  primary: {
    background: "var(--ss-primary-600)"
  },
  secondary: {
    color: "var(--ss-primary-600)",
    borderColor: "var(--ss-primary-500)"
  },
  ghost: {
    background: "var(--ss-primary-25)"
  },
  destructive: {
    background: "#B81C1C"
  }
};

/**
 * SchemeServe primary action button. British sentence-case labels, Font
 * Awesome Light icons, restrained 120ms hover. Configurable per client brand.
 */
function Button({
  kind = "primary",
  size = "md",
  icon,
  disabled = false,
  children,
  onClick
}) {
  const [hover, setHover] = React.useState(false);
  const base = {
    display: "inline-flex",
    alignItems: "center",
    gap: 8,
    fontFamily: "var(--ss-font-sans)",
    fontWeight: 700,
    lineHeight: 1.2,
    borderRadius: "var(--ss-radius-sm)",
    border: "1px solid transparent",
    cursor: disabled ? "not-allowed" : "pointer",
    whiteSpace: "nowrap",
    transition: "background 120ms cubic-bezier(0.4,0,0.2,1), border-color 120ms cubic-bezier(0.4,0,0.2,1)",
    ...SIZES[size],
    ...KINDS[kind],
    ...(hover && !disabled ? HOVERS[kind] : null),
    ...(disabled ? {
      background: "var(--ss-neutral-100)",
      color: "var(--ss-neutral-400)",
      borderColor: "transparent"
    } : null)
  };
  return /*#__PURE__*/React.createElement("button", {
    style: base,
    onClick: disabled ? undefined : onClick,
    disabled: disabled,
    onMouseEnter: () => setHover(true),
    onMouseLeave: () => setHover(false)
  }, icon ? /*#__PURE__*/React.createElement("i", {
    className: `fa-light fa-${icon}`
  }) : null, children);
}
Object.assign(__ds_scope, { Button });
})(); } catch (e) { __ds_ns.__errors.push({ path: "components/Button/Button.jsx", error: String((e && e.message) || e) }); }

// ui_kits/adm-console/components/AdmChrome.jsx
try { (() => {
// ADM shared chrome: internal strip, dark header, grouped sidebar, launcher panel.

const AdmStrip = ({
  onExit
}) => /*#__PURE__*/React.createElement("div", {
  className: "adm-stripwrap"
}, /*#__PURE__*/React.createElement("div", {
  className: "adm-strip"
}, /*#__PURE__*/React.createElement("i", {
  className: "fa-solid fa-shield-halved"
}), "Internal administration \u2014 actions here affect live client data and are logged against your name", /*#__PURE__*/React.createElement("a", {
  className: "adm-strip__exit",
  href: "#",
  onClick: e => {
    e.preventDefault();
    onExit();
  }
}, "Leave ADM")));
const AdmHeader = ({
  onToggleLauncher,
  launcherOpen
}) => /*#__PURE__*/React.createElement("header", {
  className: "adm-header"
}, /*#__PURE__*/React.createElement("div", {
  className: "adm-header__brand"
}, /*#__PURE__*/React.createElement("img", {
  src: "../../assets/logo-linear.png",
  alt: "SchemeServe"
}), /*#__PURE__*/React.createElement("span", {
  className: "adm-header__mark"
}, "ADM")), /*#__PURE__*/React.createElement("button", {
  className: `adm-btn ${launcherOpen ? "adm-btn--primary" : "adm-btn--ghost"}`,
  onClick: onToggleLauncher
}, /*#__PURE__*/React.createElement("i", {
  className: `fa-light fa-${launcherOpen ? "xmark" : "grid-2"}`
}), "All admin tools"), /*#__PURE__*/React.createElement("div", {
  className: "adm-header__search"
}, /*#__PURE__*/React.createElement("i", {
  className: "fa-light fa-magnifying-glass"
}), /*#__PURE__*/React.createElement("input", {
  placeholder: "Jump to tenant, user, policy ref or job ID\u2026"
})), /*#__PURE__*/React.createElement("div", {
  className: "adm-header__right"
}, /*#__PURE__*/React.createElement("div", {
  className: "adm-header__who"
}, /*#__PURE__*/React.createElement("b", null, "Simon Barnes"), /*#__PURE__*/React.createElement("span", null, "Super admin \xB7 SchemeServe internal")), /*#__PURE__*/React.createElement("span", {
  className: "ssk-avatar ssk-avatar--md ssk-avatar--purple"
}, "SB")));
const ADM_SECTIONS = [{
  label: "Tenants",
  items: [{
    id: "tenants",
    icon: "buildings",
    name: "Tenant directory",
    desc: "All client instances"
  }, {
    id: "tenants",
    icon: "sliders",
    name: "Instance settings",
    desc: "Per-tenant configuration"
  }, {
    id: "tenants",
    icon: "palette",
    name: "Branding overrides",
    desc: "Logo & primary colour"
  }, {
    id: "tenants",
    icon: "box-archive",
    name: "Decommissioning",
    desc: "Offboard an instance",
    guarded: true
  }]
}, {
  label: "Access",
  items: [{
    id: "audit",
    icon: "user-group",
    name: "Internal users",
    desc: "SchemeServe staff accounts"
  }, {
    id: "audit",
    icon: "key",
    name: "Role definitions",
    desc: "Permission templates"
  }, {
    id: "tenant",
    icon: "user-secret",
    name: "Impersonation",
    desc: "Act as a client user",
    guarded: true
  }, {
    id: "audit",
    icon: "shield-check",
    name: "Session control",
    desc: "Force sign-out, MFA resets",
    guarded: true
  }]
}, {
  label: "Platform",
  items: [{
    id: "tenant",
    icon: "toggle-on",
    name: "Feature flags",
    desc: "Global & per-tenant rollout"
  }, {
    id: "overview",
    icon: "heart-pulse",
    name: "System health",
    desc: "Queues, jobs, integrations"
  }, {
    id: "overview",
    icon: "code-branch",
    name: "Release channels",
    desc: "Who gets what build"
  }, {
    id: "overview",
    icon: "gauge-high",
    name: "Rate limits",
    desc: "API throttles per tenant"
  }]
}, {
  label: "Data & records",
  items: [{
    id: "audit",
    icon: "clipboard-list",
    name: "Audit log",
    desc: "Every internal action"
  }, {
    id: "overview",
    icon: "database",
    name: "Data tools",
    desc: "Bulk correction & replay",
    guarded: true
  }, {
    id: "overview",
    icon: "file-export",
    name: "Export requests",
    desc: "Client data extractions"
  }, {
    id: "overview",
    icon: "trash-can-arrow-up",
    name: "Restore bin",
    desc: "Recover deleted records"
  }]
}];
const AdmLauncher = ({
  onNavigate,
  onClose
}) => /*#__PURE__*/React.createElement(React.Fragment, null, /*#__PURE__*/React.createElement("div", {
  className: "adm-launcher-backdrop",
  onClick: onClose
}), /*#__PURE__*/React.createElement("div", {
  className: "adm-launcher"
}, /*#__PURE__*/React.createElement("div", {
  className: "adm-launcher__grid"
}, ADM_SECTIONS.map(sec => /*#__PURE__*/React.createElement("div", {
  className: "adm-launcher__col",
  key: sec.label
}, /*#__PURE__*/React.createElement("div", {
  className: "adm-launcher__coltitle"
}, sec.label), sec.items.map(it => /*#__PURE__*/React.createElement("button", {
  key: it.name,
  className: `adm-launch-item ${it.guarded ? "adm-launch-item--guarded" : ""}`,
  onClick: () => {
    onNavigate(it.id);
    onClose();
  }
}, /*#__PURE__*/React.createElement("i", {
  className: `fa-light fa-${it.icon}`
}), /*#__PURE__*/React.createElement("span", null, /*#__PURE__*/React.createElement("b", null, it.name), /*#__PURE__*/React.createElement("span", null, it.desc)))))))));
const ADM_NAV = [{
  label: "Overview",
  items: [{
    id: "overview",
    icon: "gauge-high",
    name: "Platform overview"
  }]
}, {
  label: "Tenants",
  items: [{
    id: "tenants",
    icon: "buildings",
    name: "Tenant directory",
    count: "142"
  }, {
    id: "tenant",
    icon: "sliders",
    name: "Instance settings"
  }]
}, {
  label: "Platform",
  items: [{
    id: "overview",
    icon: "toggle-on",
    name: "Feature flags",
    count: "38"
  }, {
    id: "overview",
    icon: "heart-pulse",
    name: "System health"
  }]
}, {
  label: "Oversight",
  items: [{
    id: "audit",
    icon: "clipboard-list",
    name: "Audit log"
  }, {
    id: "tenant",
    icon: "user-secret",
    name: "Impersonation",
    danger: true
  }]
}];
const AdmSidebar = ({
  route,
  onNavigate
}) => /*#__PURE__*/React.createElement("aside", {
  className: "adm-sidebar"
}, ADM_NAV.map(group => /*#__PURE__*/React.createElement("div", {
  className: "adm-group",
  key: group.label
}, /*#__PURE__*/React.createElement("div", {
  className: "adm-group__label"
}, group.label), group.items.map(it => /*#__PURE__*/React.createElement("button", {
  key: it.name,
  className: `adm-nav ${route === it.id ? "adm-nav--active" : ""} ${it.danger ? "adm-nav--danger" : ""}`,
  onClick: () => onNavigate(it.id)
}, /*#__PURE__*/React.createElement("i", {
  className: `fa-light fa-${it.icon}`
}), /*#__PURE__*/React.createElement("span", null, it.name), it.count && /*#__PURE__*/React.createElement("span", {
  className: "adm-nav__count"
}, it.count))))));
const AdmPageHead = ({
  crumbs = [],
  title,
  subtitle,
  actions
}) => /*#__PURE__*/React.createElement("div", {
  className: "adm-pagehead"
}, /*#__PURE__*/React.createElement("div", null, crumbs.length > 0 && /*#__PURE__*/React.createElement("div", {
  className: "adm-crumbs"
}, crumbs.map((c, i) => /*#__PURE__*/React.createElement(React.Fragment, {
  key: i
}, i > 0 && /*#__PURE__*/React.createElement("i", {
  className: "fa-light fa-angle-right"
}), i === crumbs.length - 1 ? /*#__PURE__*/React.createElement("b", null, c) : /*#__PURE__*/React.createElement("span", null, c)))), /*#__PURE__*/React.createElement("h1", null, title), subtitle && /*#__PURE__*/React.createElement("p", null, subtitle)), actions && /*#__PURE__*/React.createElement("div", {
  className: "adm-pagehead__actions"
}, actions));
const AdmButton = ({
  kind = "ghost",
  icon,
  children,
  onClick,
  disabled
}) => /*#__PURE__*/React.createElement("button", {
  className: `adm-btn adm-btn--${disabled ? "disabled" : kind}`,
  onClick: disabled ? undefined : onClick,
  disabled: disabled
}, icon && /*#__PURE__*/React.createElement("i", {
  className: `fa-light fa-${icon}`
}), children);
const AdmBadge = ({
  kind,
  children
}) => /*#__PURE__*/React.createElement("span", {
  className: `adm-badge adm-badge--${kind}`
}, /*#__PURE__*/React.createElement("span", {
  className: "adm-badge__dot"
}), children);

// Typed-confirmation modal — the guard on every destructive ADM action.
const ConfirmDestructive = ({
  title,
  body,
  confirmWord,
  confirmLabel,
  onCancel,
  onConfirm
}) => {
  const [typed, setTyped] = React.useState("");
  const ready = typed.trim() === confirmWord;
  return /*#__PURE__*/React.createElement("div", {
    className: "adm-modal-backdrop",
    onClick: onCancel
  }, /*#__PURE__*/React.createElement("div", {
    className: "adm-modal",
    onClick: e => e.stopPropagation()
  }, /*#__PURE__*/React.createElement("div", {
    className: "adm-modal__head"
  }, /*#__PURE__*/React.createElement("i", {
    className: "fa-solid fa-triangle-exclamation"
  }), /*#__PURE__*/React.createElement("h3", null, title)), /*#__PURE__*/React.createElement("div", {
    className: "adm-modal__body"
  }, /*#__PURE__*/React.createElement("p", null, body), /*#__PURE__*/React.createElement("p", null, "Type ", /*#__PURE__*/React.createElement("code", null, confirmWord), " to confirm."), /*#__PURE__*/React.createElement("input", {
    className: "adm-modal__input",
    value: typed,
    onChange: e => setTyped(e.target.value),
    placeholder: confirmWord,
    autoFocus: true
  })), /*#__PURE__*/React.createElement("div", {
    className: "adm-modal__foot"
  }, /*#__PURE__*/React.createElement(AdmButton, {
    kind: "ghost",
    onClick: onCancel
  }, "Cancel"), /*#__PURE__*/React.createElement(AdmButton, {
    kind: ready ? "solid-danger" : undefined,
    disabled: !ready,
    onClick: onConfirm
  }, confirmLabel))));
};
Object.assign(window, {
  AdmStrip,
  AdmHeader,
  AdmLauncher,
  AdmSidebar,
  AdmPageHead,
  AdmButton,
  AdmBadge,
  ConfirmDestructive,
  ADM_SECTIONS
});
})(); } catch (e) { __ds_ns.__errors.push({ path: "ui_kits/adm-console/components/AdmChrome.jsx", error: String((e && e.message) || e) }); }

// ui_kits/adm-console/components/screens/AdmAudit.jsx
try { (() => {
// Screen 4 — Audit log. Every internal action, attributable and filterable.
const AdmAudit = () => {
  const [scope, setScope] = React.useState("All actions");
  const ENTRIES = [{
    t: "22 Jul · 14:12",
    k: "warn",
    icon: "toggle-on",
    who: "S. Barnes",
    what: /*#__PURE__*/React.createElement(React.Fragment, null, "Enabled ", /*#__PURE__*/React.createElement("b", null, "mta.auto_approval"), " for ", /*#__PURE__*/React.createElement("b", null, "Marsh Commercial")),
    meta: "Feature flag · previous value: off · IP 82.14.· UK-South"
  }, {
    t: "22 Jul · 14:00",
    k: "danger",
    icon: "user-secret",
    who: "R. Whitfield",
    what: /*#__PURE__*/React.createElement(React.Fragment, null, "Started impersonation of ", /*#__PURE__*/React.createElement("b", null, "T. Ellery"), " at ", /*#__PURE__*/React.createElement("b", null, "Marsh Commercial")),
    meta: "Session active · 27 min remaining · reason: \"Customer reported quote error\""
  }, {
    t: "22 Jul · 13:04",
    k: "",
    icon: "pen",
    who: "A. Kaur",
    what: /*#__PURE__*/React.createElement(React.Fragment, null, "Updated branding override for ", /*#__PURE__*/React.createElement("b", null, "Coastal Broking Group")),
    meta: "Primary colour #1F5A9E → #17457C"
  }, {
    t: "22 Jul · 11:38",
    k: "danger",
    icon: "mobile-screen",
    who: "A. Kaur",
    what: /*#__PURE__*/React.createElement(React.Fragment, null, "Reset MFA device for ", /*#__PURE__*/React.createElement("b", null, "1 client user"), " at ", /*#__PURE__*/React.createElement("b", null, "Pennine Risk Partners")),
    meta: "Confirmed by typed challenge · ticket SS-48120"
  }, {
    t: "22 Jul · 09:15",
    k: "danger",
    icon: "ban",
    who: "System",
    what: /*#__PURE__*/React.createElement(React.Fragment, null, "Suspended ", /*#__PURE__*/React.createElement("b", null, "Alder Speciality Lines")),
    meta: "Automatic · non-payment rule after 60 days"
  }, {
    t: "21 Jul · 17:52",
    k: "",
    icon: "code-branch",
    who: "S. Barnes",
    what: /*#__PURE__*/React.createElement(React.Fragment, null, "Moved ", /*#__PURE__*/React.createElement("b", null, "Ridgeway Underwriting"), " to ", /*#__PURE__*/React.createElement("b", null, "Early access"), " channel"),
    meta: "Release 2026.8.0-rc1 · requested by account manager"
  }, {
    t: "21 Jul · 16:20",
    k: "warn",
    icon: "database",
    who: "M. Osei",
    what: /*#__PURE__*/React.createElement(React.Fragment, null, "Ran bulk premium correction on ", /*#__PURE__*/React.createElement("b", null, "412 policies")),
    meta: "Data tool · dry-run passed · rollback available for 7 days"
  }, {
    t: "21 Jul · 10:05",
    k: "",
    icon: "plus",
    who: "P. Raman",
    what: /*#__PURE__*/React.createElement(React.Fragment, null, "Provisioned tenant ", /*#__PURE__*/React.createElement("b", null, "Hartley & Vance MGA")),
    meta: "Trial · 30 days · UK-South"
  }];
  return /*#__PURE__*/React.createElement("div", {
    className: "adm-screen"
  }, /*#__PURE__*/React.createElement(AdmPageHead, {
    crumbs: ["Oversight", "Audit log"],
    title: "Audit log",
    subtitle: "Every internal action taken against client data, retained for seven years",
    actions: /*#__PURE__*/React.createElement(React.Fragment, null, /*#__PURE__*/React.createElement(AdmButton, {
      icon: "arrow-down-to-line"
    }, "Export CSV"), /*#__PURE__*/React.createElement(AdmButton, {
      icon: "bell"
    }, "Alert rules"))
  }), /*#__PURE__*/React.createElement("div", {
    className: "adm-toolbar"
  }, /*#__PURE__*/React.createElement("div", {
    className: "adm-toolbar__search"
  }, /*#__PURE__*/React.createElement("i", {
    className: "fa-light fa-magnifying-glass"
  }), /*#__PURE__*/React.createElement("input", {
    placeholder: "Search by admin, tenant, flag key or ticket reference\u2026"
  })), /*#__PURE__*/React.createElement("div", {
    className: "adm-seg"
  }, ["All actions", "Destructive", "Impersonation", "Config"].map(s => /*#__PURE__*/React.createElement("button", {
    key: s,
    className: scope === s ? "on" : "",
    onClick: () => setScope(s)
  }, s)))), /*#__PURE__*/React.createElement("div", {
    className: "adm-stats",
    style: {
      gridTemplateColumns: "repeat(3, 1fr)"
    }
  }, /*#__PURE__*/React.createElement("div", {
    className: "adm-stat"
  }, /*#__PURE__*/React.createElement("div", {
    className: "adm-stat__label"
  }, "Actions today"), /*#__PURE__*/React.createElement("div", {
    className: "adm-stat__value"
  }, "37"), /*#__PURE__*/React.createElement("div", {
    className: "adm-stat__meta"
  }, "Across 6 internal users")), /*#__PURE__*/React.createElement("div", {
    className: "adm-stat"
  }, /*#__PURE__*/React.createElement("div", {
    className: "adm-stat__label"
  }, "Destructive actions (30 days)"), /*#__PURE__*/React.createElement("div", {
    className: "adm-stat__value"
  }, "9"), /*#__PURE__*/React.createElement("div", {
    className: "adm-stat__meta adm-stat__meta--warn"
  }, /*#__PURE__*/React.createElement("i", {
    className: "fa-solid fa-triangle-exclamation"
  }), "All typed-confirmed")), /*#__PURE__*/React.createElement("div", {
    className: "adm-stat"
  }, /*#__PURE__*/React.createElement("div", {
    className: "adm-stat__label"
  }, "Impersonation minutes (30 days)"), /*#__PURE__*/React.createElement("div", {
    className: "adm-stat__value"
  }, "418"), /*#__PURE__*/React.createElement("div", {
    className: "adm-stat__meta"
  }, "Median session 14 min"))), /*#__PURE__*/React.createElement("div", {
    className: "adm-card"
  }, /*#__PURE__*/React.createElement("div", {
    className: "adm-card__head"
  }, /*#__PURE__*/React.createElement("div", null, /*#__PURE__*/React.createElement("h3", null, scope), /*#__PURE__*/React.createElement("div", {
    className: "sub"
  }, "Newest first \xB7 timestamps in Europe/London")), /*#__PURE__*/React.createElement(AdmBadge, {
    kind: "off"
  }, "Read-only")), /*#__PURE__*/React.createElement("div", {
    className: "adm-audit"
  }, ENTRIES.map((e, i) => /*#__PURE__*/React.createElement("div", {
    className: "adm-audit__row",
    key: i
  }, /*#__PURE__*/React.createElement("div", {
    className: "adm-audit__time"
  }, e.t), /*#__PURE__*/React.createElement("span", {
    className: `adm-audit__icon ${e.k ? "adm-audit__icon--" + e.k : ""}`
  }, /*#__PURE__*/React.createElement("i", {
    className: `fa-solid fa-${e.icon}`
  })), /*#__PURE__*/React.createElement("div", null, /*#__PURE__*/React.createElement("div", {
    className: "adm-audit__what"
  }, e.what), /*#__PURE__*/React.createElement("div", {
    className: "adm-audit__meta"
  }, e.who, " \xB7 ", e.meta)), /*#__PURE__*/React.createElement(AdmButton, {
    icon: "arrow-up-right-from-square"
  }, "Detail")))), /*#__PURE__*/React.createElement("div", {
    className: "adm-table__foot",
    style: {
      marginTop: 8,
      borderTop: "1px solid var(--ss-surface-dark-border)"
    }
  }, /*#__PURE__*/React.createElement("span", null, "Showing 8 of 12,480 entries"), /*#__PURE__*/React.createElement("span", null, "Entries cannot be edited or deleted by any role, including super admin"))));
};
window.AdmAudit = AdmAudit;
})(); } catch (e) { __ds_ns.__errors.push({ path: "ui_kits/adm-console/components/screens/AdmAudit.jsx", error: String((e && e.message) || e) }); }

// ui_kits/adm-console/components/screens/AdmOverview.jsx
try { (() => {
// Screen 1 — Platform overview. The landing view when a super admin enters ADM.
const AdmOverview = ({
  onNavigate,
  onOpenLauncher
}) => {
  const INCIDENTS = [{
    t: "09:42",
    icon: "triangle-exclamation",
    k: "warn",
    what: /*#__PURE__*/React.createElement(React.Fragment, null, /*#__PURE__*/React.createElement("b", null, "Bordereaux export queue"), " backing up \u2014 1,204 jobs pending on ", /*#__PURE__*/React.createElement("b", null, "Marsh Commercial")),
    meta: "Auto-detected · threshold 500"
  }, {
    t: "08:15",
    icon: "plug-circle-xmark",
    k: "danger",
    what: /*#__PURE__*/React.createElement(React.Fragment, null, /*#__PURE__*/React.createElement("b", null, "Companies House lookup"), " failing for all tenants \u2014 upstream 503"),
    meta: "Auto-detected · 3rd occurrence today"
  }, {
    t: "Yesterday",
    icon: "clock-rotate-left",
    k: "",
    what: /*#__PURE__*/React.createElement(React.Fragment, null, /*#__PURE__*/React.createElement("b", null, "Nightly renewal run"), " completed 41 min late"),
    meta: "Scheduled job · no data impact"
  }];
  return /*#__PURE__*/React.createElement("div", {
    className: "adm-screen"
  }, /*#__PURE__*/React.createElement(AdmPageHead, {
    title: "Platform overview",
    subtitle: "142 live tenants \xB7 release 2026.7.2 \xB7 you have full super-admin scope",
    actions: /*#__PURE__*/React.createElement(React.Fragment, null, /*#__PURE__*/React.createElement(AdmButton, {
      icon: "grid-2",
      onClick: onOpenLauncher
    }, "All admin tools"), /*#__PURE__*/React.createElement(AdmButton, {
      kind: "primary",
      icon: "buildings",
      onClick: () => onNavigate("tenants")
    }, "Tenant directory"))
  }), /*#__PURE__*/React.createElement("div", {
    className: "adm-stats"
  }, /*#__PURE__*/React.createElement("div", {
    className: "adm-stat"
  }, /*#__PURE__*/React.createElement("div", {
    className: "adm-stat__label"
  }, "Live tenants"), /*#__PURE__*/React.createElement("div", {
    className: "adm-stat__value"
  }, "142"), /*#__PURE__*/React.createElement("div", {
    className: "adm-stat__meta adm-stat__meta--ok"
  }, /*#__PURE__*/React.createElement("i", {
    className: "fa-solid fa-arrow-up"
  }), "+3 this month")), /*#__PURE__*/React.createElement("div", {
    className: "adm-stat"
  }, /*#__PURE__*/React.createElement("div", {
    className: "adm-stat__label"
  }, "Queue depth"), /*#__PURE__*/React.createElement("div", {
    className: "adm-stat__value"
  }, "1,247"), /*#__PURE__*/React.createElement("div", {
    className: "adm-stat__meta adm-stat__meta--warn"
  }, /*#__PURE__*/React.createElement("i", {
    className: "fa-solid fa-triangle-exclamation"
  }), "Above threshold")), /*#__PURE__*/React.createElement("div", {
    className: "adm-stat"
  }, /*#__PURE__*/React.createElement("div", {
    className: "adm-stat__label"
  }, "Failed integrations"), /*#__PURE__*/React.createElement("div", {
    className: "adm-stat__value"
  }, "2"), /*#__PURE__*/React.createElement("div", {
    className: "adm-stat__meta adm-stat__meta--bad"
  }, /*#__PURE__*/React.createElement("i", {
    className: "fa-solid fa-circle-exclamation"
  }), "Companies House, Experian")), /*#__PURE__*/React.createElement("div", {
    className: "adm-stat"
  }, /*#__PURE__*/React.createElement("div", {
    className: "adm-stat__label"
  }, "Active impersonations"), /*#__PURE__*/React.createElement("div", {
    className: "adm-stat__value"
  }, "1"), /*#__PURE__*/React.createElement("div", {
    className: "adm-stat__meta adm-stat__meta--warn"
  }, /*#__PURE__*/React.createElement("i", {
    className: "fa-solid fa-user-secret"
  }), "R. Whitfield \xB7 12 min"))), /*#__PURE__*/React.createElement("div", {
    className: "adm-cols"
  }, /*#__PURE__*/React.createElement("div", {
    className: "adm-card"
  }, /*#__PURE__*/React.createElement("div", {
    className: "adm-card__head"
  }, /*#__PURE__*/React.createElement("div", null, /*#__PURE__*/React.createElement("h3", null, "Needs attention"), /*#__PURE__*/React.createElement("div", {
    className: "sub"
  }, "Platform-wide signals across all tenants")), /*#__PURE__*/React.createElement(AdmButton, {
    icon: "clipboard-list",
    onClick: () => onNavigate("audit")
  }, "Full audit log")), /*#__PURE__*/React.createElement("div", {
    className: "adm-audit"
  }, INCIDENTS.map((i, n) => /*#__PURE__*/React.createElement("div", {
    className: "adm-audit__row",
    key: n
  }, /*#__PURE__*/React.createElement("div", {
    className: "adm-audit__time"
  }, i.t), /*#__PURE__*/React.createElement("span", {
    className: `adm-audit__icon ${i.k ? "adm-audit__icon--" + i.k : ""}`
  }, /*#__PURE__*/React.createElement("i", {
    className: `fa-solid fa-${i.icon}`
  })), /*#__PURE__*/React.createElement("div", null, /*#__PURE__*/React.createElement("div", {
    className: "adm-audit__what"
  }, i.what), /*#__PURE__*/React.createElement("div", {
    className: "adm-audit__meta"
  }, i.meta)), /*#__PURE__*/React.createElement(AdmButton, {
    icon: "arrow-right"
  }, "Investigate"))))), /*#__PURE__*/React.createElement("div", {
    className: "adm-colstack"
  }, /*#__PURE__*/React.createElement("div", {
    className: "adm-card"
  }, /*#__PURE__*/React.createElement("div", {
    className: "adm-card__head"
  }, /*#__PURE__*/React.createElement("h3", null, "Release channels")), /*#__PURE__*/React.createElement("div", {
    className: "adm-flags"
  }, [{
    name: "Stable",
    desc: "128 tenants",
    badge: "live",
    v: "2026.7.2"
  }, {
    name: "Early access",
    desc: "12 tenants",
    badge: "info",
    v: "2026.8.0-rc1"
  }, {
    name: "Internal only",
    desc: "2 tenants",
    badge: "trial",
    v: "2026.8.0-dev"
  }].map(r => /*#__PURE__*/React.createElement("div", {
    className: "adm-flag",
    key: r.name,
    style: {
      gridTemplateColumns: "1fr auto"
    }
  }, /*#__PURE__*/React.createElement("div", null, /*#__PURE__*/React.createElement("div", {
    className: "adm-flag__name"
  }, r.name), /*#__PURE__*/React.createElement("div", {
    className: "adm-flag__desc"
  }, r.desc, " \xB7 ", r.v)), /*#__PURE__*/React.createElement(AdmBadge, {
    kind: r.badge
  }, r.badge === "live" ? "Default" : r.badge === "info" ? "Opt-in" : "Restricted"))))), /*#__PURE__*/React.createElement("div", {
    className: "adm-card"
  }, /*#__PURE__*/React.createElement("div", {
    className: "adm-card__head"
  }, /*#__PURE__*/React.createElement("h3", null, "Recent internal activity")), /*#__PURE__*/React.createElement("div", {
    className: "adm-flags"
  }, [{
    who: "S. Barnes",
    what: "Enabled MTA auto-approval",
    when: "14 min ago"
  }, {
    who: "R. Whitfield",
    what: "Started impersonation session",
    when: "12 min ago"
  }, {
    who: "A. Kaur",
    what: "Reset MFA for 1 client user",
    when: "1 h ago"
  }, {
    who: "System",
    what: "Suspended trial tenant",
    when: "3 h ago"
  }].map((a, i) => /*#__PURE__*/React.createElement("div", {
    className: "adm-flag",
    key: i,
    style: {
      gridTemplateColumns: "1fr auto",
      padding: "11px 0"
    }
  }, /*#__PURE__*/React.createElement("div", null, /*#__PURE__*/React.createElement("div", {
    className: "adm-flag__name",
    style: {
      font: "var(--ss-type-body-sm-medium)"
    }
  }, a.what), /*#__PURE__*/React.createElement("div", {
    className: "adm-flag__desc"
  }, a.who)), /*#__PURE__*/React.createElement("span", {
    className: "adm-audit__time"
  }, a.when))))))));
};
window.AdmOverview = AdmOverview;
})(); } catch (e) { __ds_ns.__errors.push({ path: "ui_kits/adm-console/components/screens/AdmOverview.jsx", error: String((e && e.message) || e) }); }

// ui_kits/adm-console/components/screens/AdmTenantDetail.jsx
try { (() => {
// Screen 3 — Tenant detail: feature flags, impersonation, and the danger zone.
const AdmTenantDetail = ({
  tenant,
  onBack,
  onNavigate
}) => {
  const t = tenant || {
    id: "T-0041",
    name: "Marsh Commercial",
    plan: "Enterprise",
    status: "live",
    users: 284,
    policies: "48,120",
    channel: "Stable",
    region: "UK-South",
    since: "Mar 2019"
  };
  const [tab, setTab] = React.useState("flags");
  const [confirm, setConfirm] = React.useState(null);
  const [impersonating, setImpersonating] = React.useState(false);
  const [flags, setFlags] = React.useState([{
    key: "mta.auto_approval",
    name: "MTA auto-approval",
    desc: "Skip underwriter review below the delegated authority limit",
    on: true
  }, {
    key: "bordereaux.v2",
    name: "Bordereaux v2 export",
    desc: "New column mapping engine",
    on: true
  }, {
    key: "quotes.multi_insurer",
    name: "Multi-insurer quoting",
    desc: "Return parallel quotes from more than one panel member",
    on: false
  }, {
    key: "portal.self_service",
    name: "Client self-service portal",
    desc: "Policyholders can view and download their own documents",
    on: true
  }, {
    key: "accounting.ledger_lock",
    name: "Ledger period locking",
    desc: "Prevent postings into closed accounting periods",
    on: false,
    locked: true
  }, {
    key: "api.webhooks_v3",
    name: "Webhooks v3",
    desc: "Signed payloads with retry backoff",
    on: false
  }]);
  const toggle = key => setFlags(f => f.map(x => x.key === key && !x.locked ? {
    ...x,
    on: !x.on
  } : x));
  const TABS = [["flags", "Feature flags"], ["config", "Instance settings"], ["users", "Client users"], ["danger", "Danger zone"]];
  return /*#__PURE__*/React.createElement("div", {
    className: "adm-screen"
  }, /*#__PURE__*/React.createElement(AdmPageHead, {
    crumbs: ["Tenants", "Directory", t.name],
    title: t.name,
    subtitle: `${t.id} · ${t.plan} · ${t.users} users · ${t.policies} policies · ${t.region}`,
    actions: /*#__PURE__*/React.createElement(React.Fragment, null, /*#__PURE__*/React.createElement(AdmButton, {
      icon: "arrow-left",
      onClick: onBack
    }, "Back"), /*#__PURE__*/React.createElement(AdmButton, {
      icon: "user-secret",
      onClick: () => setConfirm("impersonate")
    }, "Impersonate user"), /*#__PURE__*/React.createElement(AdmButton, {
      kind: "primary",
      icon: "floppy-disk"
    }, "Save changes"))
  }), impersonating && /*#__PURE__*/React.createElement("div", {
    className: "adm-callout"
  }, /*#__PURE__*/React.createElement("i", {
    className: "fa-solid fa-user-secret"
  }), /*#__PURE__*/React.createElement("div", {
    className: "adm-callout__text"
  }, /*#__PURE__*/React.createElement("b", null, "You are impersonating R. Whitfield (Underwriter, ", t.name, ")"), /*#__PURE__*/React.createElement("span", null, "Session expires in 27 minutes. Every action is attributed to you in the audit log, not to the client.")), /*#__PURE__*/React.createElement(AdmButton, {
    kind: "danger",
    icon: "right-from-bracket",
    onClick: () => setImpersonating(false)
  }, "End session")), /*#__PURE__*/React.createElement("div", {
    className: "adm-tabs"
  }, TABS.map(([id, label]) => /*#__PURE__*/React.createElement("button", {
    key: id,
    className: `adm-tab ${tab === id ? "adm-tab--active" : ""}`,
    onClick: () => setTab(id)
  }, label))), tab === "flags" && /*#__PURE__*/React.createElement("div", {
    className: "adm-cols"
  }, /*#__PURE__*/React.createElement("div", {
    className: "adm-card"
  }, /*#__PURE__*/React.createElement("div", {
    className: "adm-card__head"
  }, /*#__PURE__*/React.createElement("div", null, /*#__PURE__*/React.createElement("h3", null, "Feature flags"), /*#__PURE__*/React.createElement("div", {
    className: "sub"
  }, "Overrides the global default for this tenant only")), /*#__PURE__*/React.createElement(AdmBadge, {
    kind: "info"
  }, flags.filter(f => f.on).length, " of ", flags.length, " on")), /*#__PURE__*/React.createElement("div", {
    className: "adm-flags"
  }, flags.map(f => /*#__PURE__*/React.createElement("div", {
    className: "adm-flag",
    key: f.key
  }, /*#__PURE__*/React.createElement("div", null, /*#__PURE__*/React.createElement("div", {
    className: "adm-flag__name"
  }, f.name), /*#__PURE__*/React.createElement("div", {
    className: "adm-flag__desc"
  }, f.desc)), /*#__PURE__*/React.createElement("code", {
    className: "adm-flag__key"
  }, f.key), /*#__PURE__*/React.createElement("button", {
    className: `adm-switch ${f.on ? "adm-switch--on" : ""} ${f.locked ? "adm-switch--locked" : ""}`,
    onClick: () => toggle(f.key),
    "aria-label": f.name,
    title: f.locked ? "Locked — requires a platform release" : undefined
  }))))), /*#__PURE__*/React.createElement("div", {
    className: "adm-colstack"
  }, /*#__PURE__*/React.createElement("div", {
    className: "adm-card"
  }, /*#__PURE__*/React.createElement("div", {
    className: "adm-card__head"
  }, /*#__PURE__*/React.createElement("h3", null, "Instance")), /*#__PURE__*/React.createElement("dl", {
    className: "adm-deflist"
  }, /*#__PURE__*/React.createElement("div", null, /*#__PURE__*/React.createElement("dt", null, "Tenant ID"), /*#__PURE__*/React.createElement("dd", {
    style: {
      fontFamily: "var(--ss-font-mono)",
      fontWeight: 700
    }
  }, t.id)), /*#__PURE__*/React.createElement("div", null, /*#__PURE__*/React.createElement("dt", null, "Status"), /*#__PURE__*/React.createElement("dd", null, /*#__PURE__*/React.createElement(AdmBadge, {
    kind: t.status
  }, "Live"))), /*#__PURE__*/React.createElement("div", null, /*#__PURE__*/React.createElement("dt", null, "Release channel"), /*#__PURE__*/React.createElement("dd", null, t.channel)), /*#__PURE__*/React.createElement("div", null, /*#__PURE__*/React.createElement("dt", null, "Region"), /*#__PURE__*/React.createElement("dd", null, t.region)), /*#__PURE__*/React.createElement("div", null, /*#__PURE__*/React.createElement("dt", null, "Client since"), /*#__PURE__*/React.createElement("dd", null, t.since)), /*#__PURE__*/React.createElement("div", null, /*#__PURE__*/React.createElement("dt", null, "Plan"), /*#__PURE__*/React.createElement("dd", null, t.plan)))), /*#__PURE__*/React.createElement("div", {
    className: "adm-card"
  }, /*#__PURE__*/React.createElement("div", {
    className: "adm-card__head"
  }, /*#__PURE__*/React.createElement("h3", null, "Support contacts")), /*#__PURE__*/React.createElement("div", {
    className: "adm-flags"
  }, [{
    n: "Priya Raman",
    r: "Account manager · SchemeServe"
  }, {
    n: "Tom Ellery",
    r: "Client admin · primary"
  }, {
    n: "Rachel Whitfield",
    r: "Client admin · secondary"
  }].map(p => /*#__PURE__*/React.createElement("div", {
    className: "adm-flag",
    key: p.n,
    style: {
      gridTemplateColumns: "auto 1fr",
      padding: "10px 0"
    }
  }, /*#__PURE__*/React.createElement("span", {
    className: "ssk-avatar ssk-avatar--sm ssk-avatar--purple"
  }, p.n.split(" ").map(w => w[0]).join("")), /*#__PURE__*/React.createElement("div", null, /*#__PURE__*/React.createElement("div", {
    className: "adm-flag__name",
    style: {
      font: "var(--ss-type-body-sm-medium)"
    }
  }, p.n), /*#__PURE__*/React.createElement("div", {
    className: "adm-flag__desc"
  }, p.r)))))))), tab === "danger" && /*#__PURE__*/React.createElement("div", {
    className: "adm-danger"
  }, /*#__PURE__*/React.createElement("h3", null, "Danger zone"), /*#__PURE__*/React.createElement("p", {
    style: {
      margin: "6px 0 10px",
      font: "var(--ss-type-body-sm)",
      color: "var(--ss-neutral-400)"
    }
  }, "Each action below requires you to type the tenant name to confirm, and is written to the audit log immediately."), /*#__PURE__*/React.createElement("div", {
    className: "adm-danger__row"
  }, /*#__PURE__*/React.createElement("div", null, /*#__PURE__*/React.createElement("b", null, "Suspend instance"), /*#__PURE__*/React.createElement("span", null, "Blocks all client sign-ins. Data is retained and scheduled jobs keep running.")), /*#__PURE__*/React.createElement(AdmButton, {
    kind: "danger",
    icon: "ban",
    onClick: () => setConfirm("suspend")
  }, "Suspend")), /*#__PURE__*/React.createElement("div", {
    className: "adm-danger__row"
  }, /*#__PURE__*/React.createElement("div", null, /*#__PURE__*/React.createElement("b", null, "Reset all client MFA devices"), /*#__PURE__*/React.createElement("span", null, "Every user at this tenant will be asked to re-enrol at next sign-in.")), /*#__PURE__*/React.createElement(AdmButton, {
    kind: "danger",
    icon: "mobile-screen",
    onClick: () => setConfirm("mfa")
  }, "Reset MFA")), /*#__PURE__*/React.createElement("div", {
    className: "adm-danger__row"
  }, /*#__PURE__*/React.createElement("div", null, /*#__PURE__*/React.createElement("b", null, "Decommission and purge"), /*#__PURE__*/React.createElement("span", null, "Irreversible. Deletes policies, documents and audit history after a 30-day hold.")), /*#__PURE__*/React.createElement(AdmButton, {
    kind: "danger",
    icon: "trash",
    onClick: () => setConfirm("purge")
  }, "Decommission"))), (tab === "config" || tab === "users") && /*#__PURE__*/React.createElement("div", {
    className: "adm-card"
  }, /*#__PURE__*/React.createElement("div", {
    className: "adm-card__head"
  }, /*#__PURE__*/React.createElement("h3", null, tab === "config" ? "Instance settings" : "Client users")), /*#__PURE__*/React.createElement("p", {
    style: {
      margin: 0,
      font: "var(--ss-type-body-md)",
      color: "var(--ss-neutral-500)"
    }
  }, "Not designed yet \u2014 this tab is intentionally blank pending the source screens.")), confirm === "impersonate" && /*#__PURE__*/React.createElement(ConfirmDestructive, {
    title: "Start an impersonation session",
    body: `You will act as a real user at ${t.name}. They are not notified, but the session appears in their audit trail attributed to you.`,
    confirmWord: "IMPERSONATE",
    confirmLabel: "Start session",
    onCancel: () => setConfirm(null),
    onConfirm: () => {
      setImpersonating(true);
      setConfirm(null);
    }
  }), confirm === "suspend" && /*#__PURE__*/React.createElement(ConfirmDestructive, {
    title: "Suspend this instance",
    body: `All ${t.users} users at ${t.name} will lose access immediately.`,
    confirmWord: t.name,
    confirmLabel: "Suspend instance",
    onCancel: () => setConfirm(null),
    onConfirm: () => setConfirm(null)
  }), confirm === "mfa" && /*#__PURE__*/React.createElement(ConfirmDestructive, {
    title: "Reset all MFA devices",
    body: `Every user at ${t.name} will need to re-enrol a device before they can sign in.`,
    confirmWord: t.name,
    confirmLabel: "Reset MFA",
    onCancel: () => setConfirm(null),
    onConfirm: () => setConfirm(null)
  }), confirm === "purge" && /*#__PURE__*/React.createElement(ConfirmDestructive, {
    title: "Decommission and purge",
    body: `This cannot be undone. ${t.policies} policies and all associated documents will be deleted after a 30-day hold.`,
    confirmWord: t.name,
    confirmLabel: "Decommission tenant",
    onCancel: () => setConfirm(null),
    onConfirm: () => setConfirm(null)
  }));
};
window.AdmTenantDetail = AdmTenantDetail;
})(); } catch (e) { __ds_ns.__errors.push({ path: "ui_kits/adm-console/components/screens/AdmTenantDetail.jsx", error: String((e && e.message) || e) }); }

// ui_kits/adm-console/components/screens/AdmTenants.jsx
try { (() => {
// Screen 2 — Tenant directory. Every client instance, out of reach of clients themselves.
const TENANTS = [{
  id: "T-0041",
  name: "Marsh Commercial",
  plan: "Enterprise",
  status: "live",
  users: 284,
  policies: "48,120",
  channel: "Stable",
  region: "UK-South",
  since: "Mar 2019"
}, {
  id: "T-0087",
  name: "Ridgeway Underwriting",
  plan: "Enterprise",
  status: "live",
  users: 96,
  policies: "21,004",
  channel: "Early access",
  region: "UK-South",
  since: "Jan 2021"
}, {
  id: "T-0112",
  name: "Coastal Broking Group",
  plan: "Standard",
  status: "live",
  users: 41,
  policies: "8,760",
  channel: "Stable",
  region: "UK-North",
  since: "Sep 2022"
}, {
  id: "T-0130",
  name: "Hartley & Vance MGA",
  plan: "Standard",
  status: "trial",
  users: 12,
  policies: "310",
  channel: "Stable",
  region: "UK-South",
  since: "Jun 2026"
}, {
  id: "T-0134",
  name: "Pennine Risk Partners",
  plan: "Standard",
  status: "live",
  users: 28,
  policies: "5,412",
  channel: "Stable",
  region: "UK-North",
  since: "Nov 2024"
}, {
  id: "T-0139",
  name: "Alder Speciality Lines",
  plan: "Enterprise",
  status: "susp",
  users: 63,
  policies: "14,880",
  channel: "Stable",
  region: "UK-South",
  since: "Apr 2023"
}, {
  id: "T-0141",
  name: "SchemeServe Sandbox",
  plan: "Internal",
  status: "off",
  users: 8,
  policies: "—",
  channel: "Internal only",
  region: "UK-South",
  since: "—"
}];
const STATUS_LABEL = {
  live: "Live",
  trial: "Trial",
  susp: "Suspended",
  off: "Internal"
};
const AdmTenants = ({
  onOpenTenant
}) => {
  const [filter, setFilter] = React.useState("All");
  const rows = filter === "All" ? TENANTS : filter === "Live" ? TENANTS.filter(t => t.status === "live") : filter === "Trials" ? TENANTS.filter(t => t.status === "trial") : TENANTS.filter(t => t.status === "susp" || t.status === "off");
  return /*#__PURE__*/React.createElement("div", {
    className: "adm-screen"
  }, /*#__PURE__*/React.createElement(AdmPageHead, {
    crumbs: ["Tenants", "Directory"],
    title: "Tenant directory",
    subtitle: "Every client instance on the platform, including suspended and internal environments",
    actions: /*#__PURE__*/React.createElement(React.Fragment, null, /*#__PURE__*/React.createElement(AdmButton, {
      icon: "arrow-down-to-line"
    }, "Export list"), /*#__PURE__*/React.createElement(AdmButton, {
      kind: "primary",
      icon: "plus"
    }, "Provision tenant"))
  }), /*#__PURE__*/React.createElement("div", {
    className: "adm-toolbar"
  }, /*#__PURE__*/React.createElement("div", {
    className: "adm-toolbar__search"
  }, /*#__PURE__*/React.createElement("i", {
    className: "fa-light fa-magnifying-glass"
  }), /*#__PURE__*/React.createElement("input", {
    placeholder: "Search by tenant name, ID or primary contact\u2026"
  })), /*#__PURE__*/React.createElement("div", {
    className: "adm-seg"
  }, ["All", "Live", "Trials", "Restricted"].map(f => /*#__PURE__*/React.createElement("button", {
    key: f,
    className: filter === f ? "on" : "",
    onClick: () => setFilter(f)
  }, f))), /*#__PURE__*/React.createElement(AdmButton, {
    icon: "filter"
  }, "More filters")), /*#__PURE__*/React.createElement("div", {
    className: "adm-table"
  }, /*#__PURE__*/React.createElement("table", null, /*#__PURE__*/React.createElement("thead", null, /*#__PURE__*/React.createElement("tr", null, /*#__PURE__*/React.createElement("th", {
    style: {
      width: 90
    }
  }, "ID"), /*#__PURE__*/React.createElement("th", null, "Tenant"), /*#__PURE__*/React.createElement("th", {
    style: {
      width: 110
    }
  }, "Plan"), /*#__PURE__*/React.createElement("th", {
    style: {
      width: 120
    }
  }, "Status"), /*#__PURE__*/React.createElement("th", {
    style: {
      width: 130
    }
  }, "Channel"), /*#__PURE__*/React.createElement("th", {
    style: {
      textAlign: "right",
      width: 80
    }
  }, "Users"), /*#__PURE__*/React.createElement("th", {
    style: {
      textAlign: "right",
      width: 100
    }
  }, "Policies"), /*#__PURE__*/React.createElement("th", {
    style: {
      width: 110
    }
  }, "Region"), /*#__PURE__*/React.createElement("th", {
    style: {
      width: 40
    }
  }))), /*#__PURE__*/React.createElement("tbody", null, rows.map(t => /*#__PURE__*/React.createElement("tr", {
    key: t.id,
    className: "clickable",
    onClick: () => onOpenTenant(t)
  }, /*#__PURE__*/React.createElement("td", {
    className: "mono"
  }, t.id), /*#__PURE__*/React.createElement("td", {
    className: "strong"
  }, t.name, /*#__PURE__*/React.createElement("div", {
    style: {
      font: "var(--ss-type-body-sm)",
      color: "var(--ss-neutral-500)",
      marginTop: 2
    }
  }, "Client since ", t.since)), /*#__PURE__*/React.createElement("td", null, t.plan), /*#__PURE__*/React.createElement("td", null, /*#__PURE__*/React.createElement(AdmBadge, {
    kind: t.status
  }, STATUS_LABEL[t.status])), /*#__PURE__*/React.createElement("td", null, t.channel), /*#__PURE__*/React.createElement("td", {
    style: {
      textAlign: "right",
      fontVariantNumeric: "tabular-nums"
    }
  }, t.users), /*#__PURE__*/React.createElement("td", {
    style: {
      textAlign: "right",
      fontVariantNumeric: "tabular-nums"
    }
  }, t.policies), /*#__PURE__*/React.createElement("td", null, t.region), /*#__PURE__*/React.createElement("td", {
    onClick: e => e.stopPropagation()
  }, /*#__PURE__*/React.createElement("button", {
    className: "ssk-iconbtn",
    style: {
      color: "var(--ss-neutral-500)"
    },
    "aria-label": "Tenant actions"
  }, /*#__PURE__*/React.createElement("i", {
    className: "fa-light fa-ellipsis-vertical"
  }))))))), /*#__PURE__*/React.createElement("div", {
    className: "adm-table__foot"
  }, /*#__PURE__*/React.createElement("span", null, "Showing ", rows.length, " of 142 tenants"), /*#__PURE__*/React.createElement("span", null, "Suspended and internal instances are hidden from all client-facing views"))));
};
window.AdmTenants = AdmTenants;
window.ADM_TENANTS = TENANTS;
})(); } catch (e) { __ds_ns.__errors.push({ path: "ui_kits/adm-console/components/screens/AdmTenants.jsx", error: String((e && e.message) || e) }); }

// ui_kits/back-office/components/DataTable.jsx
try { (() => {
// DataTable — generic table with hover, selected row, and optional row click.
// Columns: [{ key, header, render?, align?, mono?, width? }]
const DataTable = ({
  columns,
  rows,
  getId,
  selectedId,
  onRowClick
}) => /*#__PURE__*/React.createElement("div", {
  className: "ssk-table"
}, /*#__PURE__*/React.createElement("table", null, /*#__PURE__*/React.createElement("thead", null, /*#__PURE__*/React.createElement("tr", null, columns.map((c, i) => /*#__PURE__*/React.createElement("th", {
  key: i,
  style: {
    textAlign: c.align || "left",
    width: c.width
  }
}, c.header)))), /*#__PURE__*/React.createElement("tbody", null, rows.map(row => {
  const id = getId ? getId(row) : row.id;
  return /*#__PURE__*/React.createElement("tr", {
    key: id,
    className: `${selectedId === id ? "ssk-table__row--selected" : ""} ${onRowClick ? "ssk-table__row--clickable" : ""}`,
    onClick: onRowClick ? () => onRowClick(row) : undefined
  }, columns.map((c, i) => {
    const v = c.render ? c.render(row) : row[c.key];
    return /*#__PURE__*/React.createElement("td", {
      key: i,
      style: {
        textAlign: c.align || "left",
        fontFamily: c.mono ? "var(--ss-font-mono)" : undefined,
        fontWeight: c.mono ? 700 : undefined
      }
    }, v);
  }));
}))));
window.DataTable = DataTable;
})(); } catch (e) { __ds_ns.__errors.push({ path: "ui_kits/back-office/components/DataTable.jsx", error: String((e && e.message) || e) }); }

// ui_kits/back-office/components/Header.jsx
try { (() => {
// Header — 69px white bar. Logo, global search, "Get quote", user avatar.
const Header = ({
  onGetQuote,
  onUserMenu
}) => {
  return /*#__PURE__*/React.createElement("header", {
    className: "ssk-header"
  }, /*#__PURE__*/React.createElement("a", {
    className: "ssk-header__brand",
    href: "#",
    onClick: e => e.preventDefault()
  }, /*#__PURE__*/React.createElement("img", {
    src: "../../assets/logo-linear.png",
    alt: "SchemeServe"
  })), /*#__PURE__*/React.createElement("div", {
    className: "ssk-header__search"
  }, /*#__PURE__*/React.createElement("div", {
    className: "ssk-search"
  }, /*#__PURE__*/React.createElement("i", {
    className: "fa-light fa-magnifying-glass ssk-search__icon"
  }), /*#__PURE__*/React.createElement("input", {
    className: "ssk-search__input",
    placeholder: "Search policies, customers, references\u2026"
  })), /*#__PURE__*/React.createElement("div", {
    className: "ssk-search__scope"
  }, /*#__PURE__*/React.createElement("span", null, "Everything"), /*#__PURE__*/React.createElement("i", {
    className: "fa-light fa-angle-down"
  }))), /*#__PURE__*/React.createElement("div", {
    className: "ssk-header__actions"
  }, /*#__PURE__*/React.createElement(Button, {
    kind: "primary",
    size: "md",
    icon: "plus",
    onClick: onGetQuote
  }, "Get quote"), /*#__PURE__*/React.createElement("button", {
    className: "ssk-header__user",
    onClick: onUserMenu,
    "aria-label": "User menu"
  }, /*#__PURE__*/React.createElement(Avatar, {
    initials: "EM",
    size: "md",
    color: "purple"
  }), /*#__PURE__*/React.createElement("i", {
    className: "fa-light fa-angle-down"
  }))));
};
window.Header = Header;
})(); } catch (e) { __ds_ns.__errors.push({ path: "ui_kits/back-office/components/Header.jsx", error: String((e && e.message) || e) }); }

// ui_kits/back-office/components/PageHeader.jsx
try { (() => {
// PageHeader — breadcrumb / page title row + right-side actions.
const PageHeader = ({
  breadcrumbs = [],
  title,
  subtitle,
  actions
}) => /*#__PURE__*/React.createElement("div", {
  className: "ssk-pageheader"
}, /*#__PURE__*/React.createElement("div", {
  className: "ssk-pageheader__title-block"
}, breadcrumbs.length > 0 && /*#__PURE__*/React.createElement("div", {
  className: "ssk-breadcrumbs"
}, breadcrumbs.map((b, i) => /*#__PURE__*/React.createElement(React.Fragment, {
  key: i
}, i > 0 && /*#__PURE__*/React.createElement("i", {
  className: "fa-light fa-angle-right ssk-breadcrumbs__sep"
}), /*#__PURE__*/React.createElement("span", {
  className: `ssk-breadcrumbs__item ${i === breadcrumbs.length - 1 ? "ssk-breadcrumbs__item--current" : ""}`
}, b)))), /*#__PURE__*/React.createElement("h1", {
  className: "ssk-pageheader__title"
}, title), subtitle && /*#__PURE__*/React.createElement("div", {
  className: "ssk-pageheader__subtitle"
}, subtitle)), actions && /*#__PURE__*/React.createElement("div", {
  className: "ssk-pageheader__actions"
}, actions));
window.PageHeader = PageHeader;
})(); } catch (e) { __ds_ns.__errors.push({ path: "ui_kits/back-office/components/PageHeader.jsx", error: String((e && e.message) || e) }); }

// ui_kits/back-office/components/Primitives.jsx
try { (() => {
// Primitive components: Button, Input, Badge, AlertBar.
// All visual — no real form handling. Styled with CSS variables from
// colors_and_type.css (loaded by index.html).

const Button = ({
  kind = "primary",
  size = "md",
  icon,
  children,
  onClick,
  disabled
}) => {
  const classes = ["ssk-btn", `ssk-btn--${kind}`, `ssk-btn--${size}`];
  if (disabled) classes.push("ssk-btn--disabled");
  return /*#__PURE__*/React.createElement("button", {
    className: classes.join(" "),
    onClick: onClick,
    disabled: disabled
  }, icon && /*#__PURE__*/React.createElement("i", {
    className: `fa-light fa-${icon}`
  }), children);
};
const IconButton = ({
  icon,
  onClick,
  active,
  title
}) => /*#__PURE__*/React.createElement("button", {
  className: `ssk-iconbtn ${active ? "ssk-iconbtn--active" : ""}`,
  onClick: onClick,
  title: title,
  "aria-label": title
}, /*#__PURE__*/React.createElement("i", {
  className: `fa-light fa-${icon}`
}));
const Input = ({
  label,
  hint,
  error,
  icon,
  prefix,
  suffix,
  placeholder,
  value,
  onChange,
  size = "sm",
  disabled
}) => /*#__PURE__*/React.createElement("div", {
  className: "ssk-field"
}, label && /*#__PURE__*/React.createElement("div", {
  className: "ssk-field__label-row"
}, /*#__PURE__*/React.createElement("label", {
  className: "ssk-field__label"
}, label), hint && !error && /*#__PURE__*/React.createElement("i", {
  className: "fa-light fa-circle-info ssk-field__info",
  title: hint
})), /*#__PURE__*/React.createElement("div", {
  className: `ssk-input ssk-input--${size} ${error ? "ssk-input--error" : ""} ${disabled ? "ssk-input--disabled" : ""}`
}, icon && /*#__PURE__*/React.createElement("i", {
  className: `fa-light fa-${icon} ssk-input__icon`
}), prefix && /*#__PURE__*/React.createElement("span", {
  className: "ssk-input__prefix"
}, prefix), /*#__PURE__*/React.createElement("input", {
  type: "text",
  placeholder: placeholder,
  value: value ?? "",
  onChange: onChange ? e => onChange(e.target.value) : undefined,
  disabled: disabled,
  readOnly: !onChange
}), suffix && /*#__PURE__*/React.createElement("span", {
  className: "ssk-input__suffix"
}, suffix)), error ? /*#__PURE__*/React.createElement("div", {
  className: "ssk-field__help ssk-field__help--error"
}, error) : hint ? /*#__PURE__*/React.createElement("div", {
  className: "ssk-field__help"
}, hint) : null);
const Select = ({
  label,
  value,
  options,
  onChange,
  size = "sm"
}) => /*#__PURE__*/React.createElement("div", {
  className: "ssk-field"
}, label && /*#__PURE__*/React.createElement("label", {
  className: "ssk-field__label"
}, label), /*#__PURE__*/React.createElement("div", {
  className: `ssk-input ssk-input--${size} ssk-input--select`
}, /*#__PURE__*/React.createElement("span", {
  className: "ssk-input__value"
}, value), /*#__PURE__*/React.createElement("i", {
  className: "fa-light fa-angle-down ssk-input__icon",
  style: {
    marginLeft: "auto"
  }
})));
const Badge = ({
  kind = "default",
  dot,
  children
}) => /*#__PURE__*/React.createElement("span", {
  className: `ssk-badge ssk-badge--${kind}`
}, dot && /*#__PURE__*/React.createElement("span", {
  className: "ssk-badge__dot"
}), children);
const Tag = ({
  color = "purple",
  children,
  onClose
}) => /*#__PURE__*/React.createElement("span", {
  className: `ssk-tag ssk-tag--${color}`
}, children, onClose && /*#__PURE__*/React.createElement("i", {
  className: "fa-light fa-xmark ssk-tag__close",
  onClick: onClose,
  role: "button",
  "aria-label": "Remove"
}));
const AlertBar = ({
  kind = "success",
  message,
  action,
  onDismiss
}) => /*#__PURE__*/React.createElement("div", {
  className: `ssk-alert ssk-alert--${kind}`
}, /*#__PURE__*/React.createElement("div", {
  className: "ssk-alert__rail"
}), /*#__PURE__*/React.createElement("div", {
  className: "ssk-alert__body"
}, /*#__PURE__*/React.createElement("span", {
  className: `ssk-alert__icon ssk-alert__icon--${kind}`
}, /*#__PURE__*/React.createElement("i", {
  className: `fa-solid fa-${kind === "success" ? "check" : kind === "warning" ? "exclamation" : kind === "danger" ? "xmark" : "info"}`
})), /*#__PURE__*/React.createElement("span", {
  className: "ssk-alert__text"
}, message)), /*#__PURE__*/React.createElement("div", {
  className: "ssk-alert__actions"
}, action && /*#__PURE__*/React.createElement("a", {
  className: "ssk-alert__action",
  href: "#",
  onClick: e => {
    e.preventDefault();
    action.onClick?.();
  }
}, action.label), onDismiss && /*#__PURE__*/React.createElement("i", {
  className: "fa-light fa-xmark ssk-alert__close",
  onClick: onDismiss
})));
const Avatar = ({
  initials,
  size = "md",
  color = "neutral"
}) => /*#__PURE__*/React.createElement("span", {
  className: `ssk-avatar ssk-avatar--${size} ssk-avatar--${color}`
}, initials);
Object.assign(window, {
  Button,
  IconButton,
  Input,
  Select,
  Badge,
  Tag,
  AlertBar,
  Avatar
});
})(); } catch (e) { __ds_ns.__errors.push({ path: "ui_kits/back-office/components/Primitives.jsx", error: String((e && e.message) || e) }); }

// ui_kits/back-office/components/Sidebar.jsx
try { (() => {
// Sidebar — 300px expanded, collapsible to ~72px. Active item is purple.
const NAV = [{
  id: "dashboard",
  label: "Dashboard",
  icon: "gauge-high"
}, {
  id: "policies",
  label: "Policies",
  icon: "file-lines",
  badge: 24
}, {
  id: "clients",
  label: "Clients",
  icon: "user-group"
}, {
  id: "accounting",
  label: "Accounting",
  icon: "coins"
}, {
  id: "documents",
  label: "Documents",
  icon: "folder-open"
}, {
  id: "bordereaux",
  label: "Bordereaux",
  icon: "table-list"
}, {
  id: "reports",
  label: "Reports",
  icon: "chart-line"
}, {
  id: "settings",
  label: "Settings",
  icon: "gear"
}];
const Sidebar = ({
  route,
  onNavigate,
  collapsed,
  onToggle
}) => {
  return /*#__PURE__*/React.createElement("aside", {
    className: `ssk-sidebar ${collapsed ? "ssk-sidebar--collapsed" : ""}`
  }, /*#__PURE__*/React.createElement("nav", {
    className: "ssk-sidebar__nav"
  }, NAV.map(item => /*#__PURE__*/React.createElement("button", {
    key: item.id,
    className: `ssk-nav-item ${route === item.id ? "ssk-nav-item--active" : ""}`,
    onClick: () => onNavigate(item.id)
  }, /*#__PURE__*/React.createElement("i", {
    className: `fa-light fa-${item.icon}`
  }), /*#__PURE__*/React.createElement("span", {
    className: "ssk-nav-item__label"
  }, item.label), item.badge && !collapsed && /*#__PURE__*/React.createElement("span", {
    className: "ssk-nav-item__badge"
  }, item.badge)))), /*#__PURE__*/React.createElement("div", {
    className: "ssk-sidebar__footer"
  }, /*#__PURE__*/React.createElement("button", {
    className: "ssk-nav-item"
  }, /*#__PURE__*/React.createElement("i", {
    className: "fa-light fa-circle-question"
  }), /*#__PURE__*/React.createElement("span", {
    className: "ssk-nav-item__label"
  }, "Help centre")), /*#__PURE__*/React.createElement("button", {
    className: "ssk-nav-item",
    onClick: onToggle
  }, /*#__PURE__*/React.createElement("i", {
    className: `fa-light fa-angle-${collapsed ? "right" : "left"}`
  }), /*#__PURE__*/React.createElement("span", {
    className: "ssk-nav-item__label"
  }, "Collapse menu"))));
};
window.Sidebar = Sidebar;
})(); } catch (e) { __ds_ns.__errors.push({ path: "ui_kits/back-office/components/Sidebar.jsx", error: String((e && e.message) || e) }); }

// ui_kits/back-office/components/screens/Accounting.jsx
try { (() => {
// Accounting screen — balance widget + transactions table.
const Accounting = () => {
  const TX = [{
    id: "TXN-018824",
    ref: "POL-002834",
    customer: "Acme Couriers Ltd",
    type: "Premium",
    debit: 3420.50,
    credit: 0,
    date: "12 Mar 2025"
  }, {
    id: "TXN-018825",
    ref: "POL-002834",
    customer: "Acme Couriers Ltd",
    type: "Commission",
    debit: 0,
    credit: 769.61,
    date: "12 Mar 2025"
  }, {
    id: "TXN-018826",
    ref: "POL-002835",
    customer: "Hilltop Removals",
    type: "Premium",
    debit: 1205.00,
    credit: 0,
    date: "13 Mar 2025"
  }, {
    id: "TXN-018827",
    ref: "POL-002837",
    customer: "Greenway Landscaping",
    type: "Premium",
    debit: 2140.00,
    credit: 0,
    date: "14 Mar 2025"
  }, {
    id: "TXN-018828",
    ref: "POL-002838",
    customer: "Riverbank Hospitality",
    type: "Refund",
    debit: 0,
    credit: 280.00,
    date: "14 Mar 2025"
  }, {
    id: "TXN-018829",
    ref: "POL-002840",
    customer: "Saltmarsh Cycles",
    type: "Premium",
    debit: 762.40,
    credit: 0,
    date: "15 Mar 2025"
  }];
  const gbp = n => n === 0 ? "—" : `£${n.toLocaleString("en-GB", {
    minimumFractionDigits: 2
  })}`;
  return /*#__PURE__*/React.createElement("div", {
    className: "ssk-screen"
  }, /*#__PURE__*/React.createElement(PageHeader, {
    breadcrumbs: ["Accounting"],
    title: "Accounting",
    subtitle: "Period to date \xB7 1 Mar \u2013 15 Mar 2026",
    actions: /*#__PURE__*/React.createElement(React.Fragment, null, /*#__PURE__*/React.createElement(Select, {
      label: null,
      value: "GBP"
    }), /*#__PURE__*/React.createElement(Button, {
      kind: "secondary",
      size: "md",
      icon: "arrow-down-to-line"
    }, "Export"), /*#__PURE__*/React.createElement(Button, {
      kind: "primary",
      size: "md",
      icon: "plus"
    }, "New journal"))
  }), /*#__PURE__*/React.createElement("div", {
    className: "ssk-balance"
  }, /*#__PURE__*/React.createElement("div", {
    className: "ssk-balance__cell"
  }, /*#__PURE__*/React.createElement("div", {
    className: "ssk-balance__label"
  }, "SchemeServe balance"), /*#__PURE__*/React.createElement("div", {
    className: "ssk-balance__value"
  }, "\xA3284,610.42"), /*#__PURE__*/React.createElement("div", {
    className: "ssk-balance__delta ssk-kpi__delta--up"
  }, /*#__PURE__*/React.createElement("i", {
    className: "fa-solid fa-arrow-up"
  }), "+\xA312,830 this week")), /*#__PURE__*/React.createElement("div", {
    className: "ssk-balance__cell"
  }, /*#__PURE__*/React.createElement("div", {
    className: "ssk-balance__label"
  }, "Outstanding"), /*#__PURE__*/React.createElement("div", {
    className: "ssk-balance__value"
  }, "\xA318,402.10"), /*#__PURE__*/React.createElement("div", {
    className: "ssk-balance__delta"
  }, "9 invoices over 30 days")), /*#__PURE__*/React.createElement("div", {
    className: "ssk-balance__cell"
  }, /*#__PURE__*/React.createElement("div", {
    className: "ssk-balance__label"
  }, "Commission earned (MTD)"), /*#__PURE__*/React.createElement("div", {
    className: "ssk-balance__value"
  }, "\xA342,194.88"), /*#__PURE__*/React.createElement("div", {
    className: "ssk-balance__delta ssk-kpi__delta--up"
  }, /*#__PURE__*/React.createElement("i", {
    className: "fa-solid fa-arrow-up"
  }), "94% of target"))), /*#__PURE__*/React.createElement("div", {
    className: "ssk-toolbar"
  }, /*#__PURE__*/React.createElement("div", {
    className: "ssk-toolbar__search"
  }, /*#__PURE__*/React.createElement("i", {
    className: "fa-light fa-magnifying-glass"
  }), /*#__PURE__*/React.createElement("input", {
    placeholder: "Search SchemeServe transactions\u2026"
  })), /*#__PURE__*/React.createElement("div", {
    className: "ssk-chips"
  }, /*#__PURE__*/React.createElement(Tag, {
    color: "lavender",
    onClose: () => {}
  }, "Type: Premium"), /*#__PURE__*/React.createElement(Tag, {
    color: "lavender",
    onClose: () => {}
  }, "Date: This month"), /*#__PURE__*/React.createElement("button", {
    className: "ssk-chip-add"
  }, "+ Add filter"))), /*#__PURE__*/React.createElement("div", {
    className: "ssk-table"
  }, /*#__PURE__*/React.createElement("table", null, /*#__PURE__*/React.createElement("thead", null, /*#__PURE__*/React.createElement("tr", null, /*#__PURE__*/React.createElement("th", {
    style: {
      width: 130
    }
  }, "Transaction"), /*#__PURE__*/React.createElement("th", {
    style: {
      width: 130
    }
  }, "Policy"), /*#__PURE__*/React.createElement("th", null, "Customer"), /*#__PURE__*/React.createElement("th", {
    style: {
      width: 130
    }
  }, "Type"), /*#__PURE__*/React.createElement("th", {
    style: {
      textAlign: "right",
      width: 120
    }
  }, "Debit"), /*#__PURE__*/React.createElement("th", {
    style: {
      textAlign: "right",
      width: 120
    }
  }, "Credit"), /*#__PURE__*/React.createElement("th", {
    style: {
      width: 130
    }
  }, "Date"))), /*#__PURE__*/React.createElement("tbody", null, TX.map(t => /*#__PURE__*/React.createElement("tr", {
    key: t.id
  }, /*#__PURE__*/React.createElement("td", {
    style: {
      fontFamily: "var(--ss-font-mono)",
      fontWeight: 700
    }
  }, t.id), /*#__PURE__*/React.createElement("td", {
    style: {
      fontFamily: "var(--ss-font-mono)"
    }
  }, t.ref), /*#__PURE__*/React.createElement("td", null, t.customer), /*#__PURE__*/React.createElement("td", null, t.type), /*#__PURE__*/React.createElement("td", {
    style: {
      textAlign: "right",
      fontVariantNumeric: "tabular-nums"
    }
  }, gbp(t.debit)), /*#__PURE__*/React.createElement("td", {
    style: {
      textAlign: "right",
      fontVariantNumeric: "tabular-nums",
      color: t.credit ? "var(--ss-success-600)" : undefined
    }
  }, gbp(t.credit)), /*#__PURE__*/React.createElement("td", null, t.date)))))));
};
window.Accounting = Accounting;
})(); } catch (e) { __ds_ns.__errors.push({ path: "ui_kits/back-office/components/screens/Accounting.jsx", error: String((e && e.message) || e) }); }

// ui_kits/back-office/components/screens/Dashboard.jsx
try { (() => {
// Dashboard screen — KPI tiles + recent activity table.
const Dashboard = ({
  onOpenPolicy,
  onNavigate,
  alert,
  onDismissAlert
}) => {
  const KPIS = [{
    label: "Policies in force",
    value: "1,284",
    delta: "+12 this week",
    trend: "up"
  }, {
    label: "Quotes open",
    value: "47",
    delta: "+5 today",
    trend: "up"
  }, {
    label: "Premium written (MTD)",
    value: "£284,610",
    delta: "94% of target",
    trend: "up"
  }, {
    label: "Claims awaiting",
    value: "9",
    delta: "2 over SLA",
    trend: "down"
  }];
  const ACTIVITY = [{
    id: "POL-002834",
    customer: "Acme Couriers Ltd",
    status: "Bound",
    premium: "£3,420.50",
    when: "12 min ago"
  }, {
    id: "POL-002835",
    customer: "Hilltop Removals",
    status: "Open",
    premium: "£1,205.00",
    when: "38 min ago"
  }, {
    id: "POL-002836",
    customer: "Bluebird Care",
    status: "Lapsed",
    premium: "£948.10",
    when: "2 h ago"
  }, {
    id: "POL-002837",
    customer: "Greenway Landscaping",
    status: "Bound",
    premium: "£2,140.00",
    when: "Yesterday"
  }];
  const statusBadge = s => {
    const kind = s === "Bound" ? "success" : s === "Open" ? "warning" : "default";
    return /*#__PURE__*/React.createElement(Badge, {
      kind: kind,
      dot: true
    }, s);
  };
  return /*#__PURE__*/React.createElement("div", {
    className: "ssk-screen"
  }, /*#__PURE__*/React.createElement(PageHeader, {
    title: "Dashboard",
    subtitle: "Welcome back, Eleanor \u2014 here's what's moved since you last looked.",
    actions: /*#__PURE__*/React.createElement(React.Fragment, null, /*#__PURE__*/React.createElement(Button, {
      kind: "secondary",
      size: "md",
      icon: "arrow-down-to-line"
    }, "Export"), /*#__PURE__*/React.createElement(Button, {
      kind: "primary",
      size: "md",
      icon: "plus",
      onClick: () => onNavigate("new-quote")
    }, "New quote"))
  }), alert && /*#__PURE__*/React.createElement(AlertBar, {
    kind: alert.kind,
    message: alert.message,
    action: alert.action,
    onDismiss: onDismissAlert
  }), /*#__PURE__*/React.createElement("div", {
    className: "ssk-kpis"
  }, KPIS.map(k => /*#__PURE__*/React.createElement("div", {
    className: "ssk-kpi",
    key: k.label
  }, /*#__PURE__*/React.createElement("div", {
    className: "ssk-kpi__label"
  }, k.label), /*#__PURE__*/React.createElement("div", {
    className: "ssk-kpi__value"
  }, k.value), /*#__PURE__*/React.createElement("div", {
    className: `ssk-kpi__delta ssk-kpi__delta--${k.trend}`
  }, /*#__PURE__*/React.createElement("i", {
    className: `fa-solid fa-arrow-${k.trend === "up" ? "up" : "down"}`
  }), k.delta)))), /*#__PURE__*/React.createElement("div", {
    className: "ssk-section"
  }, /*#__PURE__*/React.createElement("div", {
    className: "ssk-section__head"
  }, /*#__PURE__*/React.createElement("h2", {
    className: "ssk-section__title"
  }, "Recent activity"), /*#__PURE__*/React.createElement("a", {
    className: "ssk-link",
    href: "#",
    onClick: e => {
      e.preventDefault();
      onNavigate("policies");
    }
  }, "View all policies")), /*#__PURE__*/React.createElement(DataTable, {
    columns: [{
      key: "id",
      header: "Policy",
      mono: true,
      width: 140
    }, {
      key: "customer",
      header: "Customer"
    }, {
      key: "status",
      header: "Status",
      render: r => statusBadge(r.status),
      width: 120
    }, {
      key: "premium",
      header: "Premium",
      align: "right",
      width: 130
    }, {
      key: "when",
      header: "Updated",
      align: "right",
      width: 130
    }],
    rows: ACTIVITY,
    onRowClick: r => onOpenPolicy(r)
  })));
};
window.Dashboard = Dashboard;
})(); } catch (e) { __ds_ns.__errors.push({ path: "ui_kits/back-office/components/screens/Dashboard.jsx", error: String((e && e.message) || e) }); }

// ui_kits/back-office/components/screens/NewQuote.jsx
try { (() => {
// NewQuote — minimal multi-section form layout.
const NewQuote = ({
  onCancel,
  onSubmit
}) => {
  const [form, setForm] = React.useState({
    customer: "",
    scheme: "Commercial Motor",
    postcode: "",
    inception: "",
    coverType: "Comprehensive",
    excess: "£1,000",
    vehicle: "",
    value: ""
  });
  const set = k => v => setForm(f => ({
    ...f,
    [k]: v
  }));
  return /*#__PURE__*/React.createElement("div", {
    className: "ssk-screen"
  }, /*#__PURE__*/React.createElement(PageHeader, {
    breadcrumbs: ["Policies", "New quote"],
    title: "New quote",
    subtitle: "Step 1 of 3 \xB7 customer & scheme details",
    actions: /*#__PURE__*/React.createElement(React.Fragment, null, /*#__PURE__*/React.createElement(Button, {
      kind: "secondary",
      size: "md",
      onClick: onCancel
    }, "Cancel"), /*#__PURE__*/React.createElement(Button, {
      kind: "primary",
      size: "md",
      icon: "arrow-right",
      onClick: onSubmit
    }, "Save & continue"))
  }), /*#__PURE__*/React.createElement("div", {
    className: "ssk-form"
  }, /*#__PURE__*/React.createElement("div", {
    className: "ssk-form__section"
  }, /*#__PURE__*/React.createElement("h3", {
    className: "ssk-form__heading"
  }, "Customer"), /*#__PURE__*/React.createElement("div", {
    className: "ssk-form__grid"
  }, /*#__PURE__*/React.createElement(Input, {
    label: "Customer name",
    placeholder: "Find or add a customer",
    icon: "user",
    value: form.customer,
    onChange: set("customer")
  }), /*#__PURE__*/React.createElement(Input, {
    label: "Postcode",
    placeholder: "SO50 5TH",
    value: form.postcode,
    onChange: set("postcode"),
    hint: "Used to look up regional ratings"
  }), /*#__PURE__*/React.createElement(Select, {
    label: "Scheme",
    value: form.scheme
  }), /*#__PURE__*/React.createElement(Input, {
    label: "Proposed inception date",
    placeholder: "DD / MM / YYYY",
    icon: "calendar",
    value: form.inception,
    onChange: set("inception")
  }))), /*#__PURE__*/React.createElement("div", {
    className: "ssk-form__section"
  }, /*#__PURE__*/React.createElement("h3", {
    className: "ssk-form__heading"
  }, "Cover"), /*#__PURE__*/React.createElement("div", {
    className: "ssk-form__grid"
  }, /*#__PURE__*/React.createElement(Select, {
    label: "Cover type",
    value: form.coverType
  }), /*#__PURE__*/React.createElement(Select, {
    label: "Voluntary excess",
    value: form.excess
  }), /*#__PURE__*/React.createElement(Input, {
    label: "Vehicle registration",
    placeholder: "e.g. EA21 LGT",
    icon: "car",
    value: form.vehicle,
    onChange: set("vehicle")
  }), /*#__PURE__*/React.createElement(Input, {
    label: "Vehicle value",
    placeholder: "\xA3",
    prefix: "\xA3",
    value: form.value,
    onChange: set("value")
  }))), /*#__PURE__*/React.createElement("div", {
    className: "ssk-form__section"
  }, /*#__PURE__*/React.createElement("h3", {
    className: "ssk-form__heading"
  }, "Underwriting questions"), /*#__PURE__*/React.createElement("div", {
    className: "ssk-form__qa"
  }, ["Has the proposer been declined or had cover refused in the last 5 years?", "Any motoring convictions in the last 3 years?", "Any vehicle modifications outside the manufacturer specification?", "Will the vehicle be used for hire or reward?"].map((q, i) => /*#__PURE__*/React.createElement("div", {
    className: "ssk-qa-row",
    key: i
  }, /*#__PURE__*/React.createElement("div", {
    className: "ssk-qa-row__q"
  }, q), /*#__PURE__*/React.createElement("div", {
    className: "ssk-qa-row__toggle"
  }, /*#__PURE__*/React.createElement("button", {
    className: i === 1 ? "ssk-pill ssk-pill--on" : "ssk-pill"
  }, "Yes"), /*#__PURE__*/React.createElement("button", {
    className: i !== 1 ? "ssk-pill ssk-pill--on" : "ssk-pill"
  }, "No"))))))));
};
window.NewQuote = NewQuote;
})(); } catch (e) { __ds_ns.__errors.push({ path: "ui_kits/back-office/components/screens/NewQuote.jsx", error: String((e && e.message) || e) }); }

// ui_kits/back-office/components/screens/Policies.jsx
try { (() => {
// Policies screen — filter chip row + bulk-action toolbar + data table.
const POLICIES = [{
  id: "POL-002834",
  customer: "Acme Couriers Ltd",
  scheme: "Commercial Motor",
  insurer: "Aviva",
  status: "Bound",
  premium: 3420.50,
  renewal: "12 Mar 2026"
}, {
  id: "POL-002835",
  customer: "Hilltop Removals",
  scheme: "Commercial Motor",
  insurer: "Aviva",
  status: "Open",
  premium: 1205.00,
  renewal: "04 Apr 2026"
}, {
  id: "POL-002836",
  customer: "Bluebird Care",
  scheme: "PL & EL Combined",
  insurer: "RSA",
  status: "Lapsed",
  premium: 948.10,
  renewal: "—"
}, {
  id: "POL-002837",
  customer: "Greenway Landscaping",
  scheme: "PL & EL Combined",
  insurer: "AXA",
  status: "Bound",
  premium: 2140.00,
  renewal: "22 Jun 2026"
}, {
  id: "POL-002838",
  customer: "Riverbank Hospitality",
  scheme: "Property Owners",
  insurer: "Allianz",
  status: "Bound",
  premium: 5810.00,
  renewal: "01 Aug 2026"
}, {
  id: "POL-002839",
  customer: "Northgate Plumbing Ltd",
  scheme: "Trades Combined",
  insurer: "Aviva",
  status: "Quoted",
  premium: 1380.00,
  renewal: "—"
}, {
  id: "POL-002840",
  customer: "Saltmarsh Cycles",
  scheme: "Retail Combined",
  insurer: "Hiscox",
  status: "Bound",
  premium: 762.40,
  renewal: "11 Nov 2026"
}, {
  id: "POL-002841",
  customer: "Ironwood Joinery",
  scheme: "Trades Combined",
  insurer: "AXA",
  status: "Open",
  premium: 1920.00,
  renewal: "03 Feb 2027"
}];
const STATUS_KINDS = {
  Bound: "success",
  Open: "warning",
  Lapsed: "default",
  Quoted: "info"
};
const Policies = ({
  onOpenPolicy
}) => {
  const [filters, setFilters] = React.useState([{
    key: "scheme",
    value: "Commercial Motor"
  }, {
    key: "status",
    value: "Bound"
  }]);
  const [selected, setSelected] = React.useState(new Set(["POL-002834", "POL-002837"]));
  const toggle = id => setSelected(s => {
    const n = new Set(s);
    n.has(id) ? n.delete(id) : n.add(id);
    return n;
  });
  const removeFilter = k => setFilters(f => f.filter(x => x.key !== k));
  const statusBadge = s => /*#__PURE__*/React.createElement(Badge, {
    kind: STATUS_KINDS[s] || "default",
    dot: true
  }, s);
  const Checkbox = ({
    checked,
    onChange
  }) => /*#__PURE__*/React.createElement("span", {
    className: `ssk-check ${checked ? "ssk-check--on" : ""}`,
    onClick: e => {
      e.stopPropagation();
      onChange?.();
    }
  }, checked && /*#__PURE__*/React.createElement("i", {
    className: "fa-solid fa-check"
  }));
  return /*#__PURE__*/React.createElement("div", {
    className: "ssk-screen"
  }, /*#__PURE__*/React.createElement(PageHeader, {
    breadcrumbs: ["Policies"],
    title: "Policies",
    actions: /*#__PURE__*/React.createElement(React.Fragment, null, /*#__PURE__*/React.createElement(Button, {
      kind: "secondary",
      size: "md",
      icon: "filter"
    }, "Filter"), /*#__PURE__*/React.createElement(Button, {
      kind: "secondary",
      size: "md",
      icon: "arrow-down-to-line"
    }, "Export"), /*#__PURE__*/React.createElement(Button, {
      kind: "primary",
      size: "md",
      icon: "plus"
    }, "New policy"))
  }), /*#__PURE__*/React.createElement("div", {
    className: "ssk-toolbar"
  }, /*#__PURE__*/React.createElement("div", {
    className: "ssk-toolbar__search"
  }, /*#__PURE__*/React.createElement("i", {
    className: "fa-light fa-magnifying-glass"
  }), /*#__PURE__*/React.createElement("input", {
    placeholder: "Search by reference, customer, postcode\u2026"
  })), /*#__PURE__*/React.createElement("div", {
    className: "ssk-chips"
  }, filters.map(f => /*#__PURE__*/React.createElement(Tag, {
    key: f.key,
    color: "lavender",
    onClose: () => removeFilter(f.key)
  }, f.key.charAt(0).toUpperCase() + f.key.slice(1), ": ", f.value)), /*#__PURE__*/React.createElement("button", {
    className: "ssk-chip-add"
  }, "+ Add filter"))), selected.size > 0 && /*#__PURE__*/React.createElement("div", {
    className: "ssk-bulkbar"
  }, /*#__PURE__*/React.createElement("div", {
    className: "ssk-bulkbar__count"
  }, selected.size, " selected"), /*#__PURE__*/React.createElement("div", {
    className: "ssk-bulkbar__actions"
  }, /*#__PURE__*/React.createElement(Button, {
    kind: "ghost",
    size: "sm",
    icon: "envelope"
  }, "Email customer"), /*#__PURE__*/React.createElement(Button, {
    kind: "ghost",
    size: "sm",
    icon: "arrow-down-to-line"
  }, "Download docs"), /*#__PURE__*/React.createElement(Button, {
    kind: "ghost",
    size: "sm",
    icon: "trash"
  }, "Cancel selected"))), /*#__PURE__*/React.createElement("div", {
    className: "ssk-table"
  }, /*#__PURE__*/React.createElement("table", null, /*#__PURE__*/React.createElement("thead", null, /*#__PURE__*/React.createElement("tr", null, /*#__PURE__*/React.createElement("th", {
    style: {
      width: 40
    }
  }, /*#__PURE__*/React.createElement(Checkbox, {
    checked: selected.size === POLICIES.length,
    onChange: () => setSelected(selected.size === POLICIES.length ? new Set() : new Set(POLICIES.map(p => p.id)))
  })), /*#__PURE__*/React.createElement("th", {
    style: {
      width: 140
    }
  }, "Policy"), /*#__PURE__*/React.createElement("th", null, "Customer"), /*#__PURE__*/React.createElement("th", null, "Scheme"), /*#__PURE__*/React.createElement("th", null, "Insurer"), /*#__PURE__*/React.createElement("th", {
    style: {
      width: 110
    }
  }, "Status"), /*#__PURE__*/React.createElement("th", {
    style: {
      textAlign: "right",
      width: 120
    }
  }, "Premium"), /*#__PURE__*/React.createElement("th", {
    style: {
      width: 130
    }
  }, "Renewal"), /*#__PURE__*/React.createElement("th", {
    style: {
      width: 40
    }
  }))), /*#__PURE__*/React.createElement("tbody", null, POLICIES.map(p => /*#__PURE__*/React.createElement("tr", {
    key: p.id,
    className: `ssk-table__row--clickable ${selected.has(p.id) ? "ssk-table__row--selected" : ""}`,
    onClick: () => onOpenPolicy(p)
  }, /*#__PURE__*/React.createElement("td", {
    onClick: e => e.stopPropagation()
  }, /*#__PURE__*/React.createElement(Checkbox, {
    checked: selected.has(p.id),
    onChange: () => toggle(p.id)
  })), /*#__PURE__*/React.createElement("td", {
    style: {
      fontFamily: "var(--ss-font-mono)",
      fontWeight: 700
    }
  }, p.id), /*#__PURE__*/React.createElement("td", null, p.customer), /*#__PURE__*/React.createElement("td", null, p.scheme), /*#__PURE__*/React.createElement("td", null, p.insurer), /*#__PURE__*/React.createElement("td", null, statusBadge(p.status)), /*#__PURE__*/React.createElement("td", {
    style: {
      textAlign: "right",
      fontVariantNumeric: "tabular-nums"
    }
  }, "\xA3", p.premium.toLocaleString("en-GB", {
    minimumFractionDigits: 2
  })), /*#__PURE__*/React.createElement("td", null, p.renewal), /*#__PURE__*/React.createElement("td", {
    onClick: e => e.stopPropagation()
  }, /*#__PURE__*/React.createElement(IconButton, {
    icon: "ellipsis-vertical",
    title: "Row actions"
  })))))), /*#__PURE__*/React.createElement("div", {
    className: "ssk-table__footer"
  }, /*#__PURE__*/React.createElement("span", null, "Showing 1\u20138 of 1,284"), /*#__PURE__*/React.createElement("div", {
    className: "ssk-pagination"
  }, /*#__PURE__*/React.createElement("button", {
    className: "ssk-pg"
  }, /*#__PURE__*/React.createElement("i", {
    className: "fa-light fa-angle-left"
  })), /*#__PURE__*/React.createElement("button", {
    className: "ssk-pg ssk-pg--active"
  }, "1"), /*#__PURE__*/React.createElement("button", {
    className: "ssk-pg"
  }, "2"), /*#__PURE__*/React.createElement("button", {
    className: "ssk-pg"
  }, "3"), /*#__PURE__*/React.createElement("span", {
    className: "ssk-pg__ellipsis"
  }, "\u2026"), /*#__PURE__*/React.createElement("button", {
    className: "ssk-pg"
  }, "161"), /*#__PURE__*/React.createElement("button", {
    className: "ssk-pg"
  }, /*#__PURE__*/React.createElement("i", {
    className: "fa-light fa-angle-right"
  }))))));
};
window.Policies = Policies;
window.POLICIES = POLICIES;
})(); } catch (e) { __ds_ns.__errors.push({ path: "ui_kits/back-office/components/screens/Policies.jsx", error: String((e && e.message) || e) }); }

// ui_kits/back-office/components/screens/PolicyDetail.jsx
try { (() => {
// PolicyDetail — single policy view with tabs, summary, customer side panel.
const PolicyDetail = ({
  policy,
  onBack
}) => {
  const [tab, setTab] = React.useState("summary");
  const p = policy || {
    id: "POL-002834",
    customer: "Acme Couriers Ltd",
    scheme: "Commercial Motor",
    insurer: "Aviva",
    status: "Bound",
    premium: 3420.50,
    renewal: "12 Mar 2026"
  };
  const TABS = ["Summary", "Vehicles", "Drivers", "Documents", "Endorsements", "Claims", "Accounting"];
  return /*#__PURE__*/React.createElement("div", {
    className: "ssk-screen"
  }, /*#__PURE__*/React.createElement(PageHeader, {
    breadcrumbs: ["Policies", p.id],
    title: p.customer,
    subtitle: `${p.scheme} · ${p.insurer} · Renews ${p.renewal}`,
    actions: /*#__PURE__*/React.createElement(React.Fragment, null, /*#__PURE__*/React.createElement(Button, {
      kind: "secondary",
      size: "md",
      icon: "arrow-left",
      onClick: onBack
    }, "Back"), /*#__PURE__*/React.createElement(Button, {
      kind: "secondary",
      size: "md",
      icon: "file-pdf"
    }, "Print schedule"), /*#__PURE__*/React.createElement(Button, {
      kind: "primary",
      size: "md",
      icon: "pen"
    }, "Mid-term adjustment"))
  }), /*#__PURE__*/React.createElement("div", {
    className: "ssk-tabs"
  }, TABS.map(t => /*#__PURE__*/React.createElement("button", {
    key: t,
    className: `ssk-tab ${tab === t.toLowerCase() ? "ssk-tab--active" : ""}`,
    onClick: () => setTab(t.toLowerCase())
  }, t))), /*#__PURE__*/React.createElement("div", {
    className: "ssk-policy-grid"
  }, /*#__PURE__*/React.createElement("div", {
    className: "ssk-card"
  }, /*#__PURE__*/React.createElement("div", {
    className: "ssk-card__head"
  }, /*#__PURE__*/React.createElement("h3", null, "Policy summary"), /*#__PURE__*/React.createElement(Badge, {
    kind: "success",
    dot: true
  }, "Bound")), /*#__PURE__*/React.createElement("dl", {
    className: "ssk-deflist"
  }, /*#__PURE__*/React.createElement("div", null, /*#__PURE__*/React.createElement("dt", null, "Reference"), /*#__PURE__*/React.createElement("dd", {
    style: {
      fontFamily: "var(--ss-font-mono)",
      fontWeight: 700
    }
  }, p.id)), /*#__PURE__*/React.createElement("div", null, /*#__PURE__*/React.createElement("dt", null, "Scheme"), /*#__PURE__*/React.createElement("dd", null, p.scheme)), /*#__PURE__*/React.createElement("div", null, /*#__PURE__*/React.createElement("dt", null, "Insurer"), /*#__PURE__*/React.createElement("dd", null, p.insurer)), /*#__PURE__*/React.createElement("div", null, /*#__PURE__*/React.createElement("dt", null, "Cover"), /*#__PURE__*/React.createElement("dd", null, "Comprehensive \xB7 \xA31,000 XS")), /*#__PURE__*/React.createElement("div", null, /*#__PURE__*/React.createElement("dt", null, "Inception"), /*#__PURE__*/React.createElement("dd", null, "12 Mar 2025")), /*#__PURE__*/React.createElement("div", null, /*#__PURE__*/React.createElement("dt", null, "Renewal"), /*#__PURE__*/React.createElement("dd", null, p.renewal)), /*#__PURE__*/React.createElement("div", null, /*#__PURE__*/React.createElement("dt", null, "Gross premium"), /*#__PURE__*/React.createElement("dd", {
    style: {
      fontWeight: 600
    }
  }, "\xA3", p.premium.toLocaleString("en-GB", {
    minimumFractionDigits: 2
  }))), /*#__PURE__*/React.createElement("div", null, /*#__PURE__*/React.createElement("dt", null, "Commission"), /*#__PURE__*/React.createElement("dd", null, "22.5% \xB7 \xA3769.61")), /*#__PURE__*/React.createElement("div", null, /*#__PURE__*/React.createElement("dt", null, "IPT"), /*#__PURE__*/React.createElement("dd", null, "\xA3410.46")))), /*#__PURE__*/React.createElement("div", {
    className: "ssk-side"
  }, /*#__PURE__*/React.createElement("div", {
    className: "ssk-card"
  }, /*#__PURE__*/React.createElement("div", {
    className: "ssk-card__head"
  }, /*#__PURE__*/React.createElement("h3", null, "Customer")), /*#__PURE__*/React.createElement("div", {
    className: "ssk-customer"
  }, /*#__PURE__*/React.createElement(Avatar, {
    initials: "AC",
    size: "lg",
    color: "purple"
  }), /*#__PURE__*/React.createElement("div", null, /*#__PURE__*/React.createElement("div", {
    className: "ssk-customer__name"
  }, p.customer), /*#__PURE__*/React.createElement("div", {
    className: "ssk-customer__meta"
  }, "14 Industrial Way, Eastleigh, SO50 5TH"), /*#__PURE__*/React.createElement("div", {
    className: "ssk-customer__meta"
  }, "01703 555 0142 \xB7 ops@acme.co.uk"))), /*#__PURE__*/React.createElement("div", {
    className: "ssk-card__actions"
  }, /*#__PURE__*/React.createElement(Button, {
    kind: "ghost",
    size: "sm",
    icon: "user"
  }, "Open client"), /*#__PURE__*/React.createElement(Button, {
    kind: "ghost",
    size: "sm",
    icon: "envelope"
  }, "Email"))), /*#__PURE__*/React.createElement("div", {
    className: "ssk-card"
  }, /*#__PURE__*/React.createElement("div", {
    className: "ssk-card__head"
  }, /*#__PURE__*/React.createElement("h3", null, "Activity")), /*#__PURE__*/React.createElement("ul", {
    className: "ssk-timeline"
  }, /*#__PURE__*/React.createElement("li", null, /*#__PURE__*/React.createElement("span", {
    className: "dot"
  }), /*#__PURE__*/React.createElement("div", null, /*#__PURE__*/React.createElement("b", null, "Quote bound"), /*#__PURE__*/React.createElement("div", {
    className: "meta"
  }, "Eleanor M. \xB7 12 Mar 2025"))), /*#__PURE__*/React.createElement("li", null, /*#__PURE__*/React.createElement("span", {
    className: "dot"
  }), /*#__PURE__*/React.createElement("div", null, /*#__PURE__*/React.createElement("b", null, "Driver added"), /*#__PURE__*/React.createElement("div", {
    className: "meta"
  }, "Eleanor M. \xB7 04 Apr 2025"))), /*#__PURE__*/React.createElement("li", null, /*#__PURE__*/React.createElement("span", {
    className: "dot"
  }), /*#__PURE__*/React.createElement("div", null, /*#__PURE__*/React.createElement("b", null, "Document uploaded"), /*#__PURE__*/React.createElement("div", {
    className: "meta"
  }, "System \xB7 04 Apr 2025"))), /*#__PURE__*/React.createElement("li", null, /*#__PURE__*/React.createElement("span", {
    className: "dot"
  }), /*#__PURE__*/React.createElement("div", null, /*#__PURE__*/React.createElement("b", null, "Renewal invitation sent"), /*#__PURE__*/React.createElement("div", {
    className: "meta"
  }, "System \xB7 12 Feb 2026"))))))));
};
window.PolicyDetail = PolicyDetail;
})(); } catch (e) { __ds_ns.__errors.push({ path: "ui_kits/back-office/components/screens/PolicyDetail.jsx", error: String((e && e.message) || e) }); }

__ds_ns.AlertBar = __ds_scope.AlertBar;

__ds_ns.Badge = __ds_scope.Badge;

__ds_ns.Button = __ds_scope.Button;

})();
