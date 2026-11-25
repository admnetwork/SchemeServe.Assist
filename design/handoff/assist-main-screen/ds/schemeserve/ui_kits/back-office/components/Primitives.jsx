// Primitive components: Button, Input, Badge, AlertBar.
// All visual — no real form handling. Styled with CSS variables from
// colors_and_type.css (loaded by index.html).

const Button = ({ kind = "primary", size = "md", icon, children, onClick, disabled }) => {
  const classes = ["ssk-btn", `ssk-btn--${kind}`, `ssk-btn--${size}`];
  if (disabled) classes.push("ssk-btn--disabled");
  return (
    <button className={classes.join(" ")} onClick={onClick} disabled={disabled}>
      {icon && <i className={`fa-light fa-${icon}`}></i>}
      {children}
    </button>
  );
};

const IconButton = ({ icon, onClick, active, title }) => (
  <button
    className={`ssk-iconbtn ${active ? "ssk-iconbtn--active" : ""}`}
    onClick={onClick}
    title={title}
    aria-label={title}
  >
    <i className={`fa-light fa-${icon}`}></i>
  </button>
);

const Input = ({ label, hint, error, icon, prefix, suffix, placeholder, value, onChange, size = "sm", disabled }) => (
  <div className="ssk-field">
    {label && (
      <div className="ssk-field__label-row">
        <label className="ssk-field__label">{label}</label>
        {hint && !error && <i className="fa-light fa-circle-info ssk-field__info" title={hint}></i>}
      </div>
    )}
    <div className={`ssk-input ssk-input--${size} ${error ? "ssk-input--error" : ""} ${disabled ? "ssk-input--disabled" : ""}`}>
      {icon && <i className={`fa-light fa-${icon} ssk-input__icon`}></i>}
      {prefix && <span className="ssk-input__prefix">{prefix}</span>}
      <input
        type="text"
        placeholder={placeholder}
        value={value ?? ""}
        onChange={onChange ? (e) => onChange(e.target.value) : undefined}
        disabled={disabled}
        readOnly={!onChange}
      />
      {suffix && <span className="ssk-input__suffix">{suffix}</span>}
    </div>
    {error ? (
      <div className="ssk-field__help ssk-field__help--error">{error}</div>
    ) : hint ? (
      <div className="ssk-field__help">{hint}</div>
    ) : null}
  </div>
);

const Select = ({ label, value, options, onChange, size = "sm" }) => (
  <div className="ssk-field">
    {label && <label className="ssk-field__label">{label}</label>}
    <div className={`ssk-input ssk-input--${size} ssk-input--select`}>
      <span className="ssk-input__value">{value}</span>
      <i className="fa-light fa-angle-down ssk-input__icon" style={{ marginLeft: "auto" }}></i>
    </div>
  </div>
);

const Badge = ({ kind = "default", dot, children }) => (
  <span className={`ssk-badge ssk-badge--${kind}`}>
    {dot && <span className="ssk-badge__dot"></span>}
    {children}
  </span>
);

const Tag = ({ color = "purple", children, onClose }) => (
  <span className={`ssk-tag ssk-tag--${color}`}>
    {children}
    {onClose && (
      <i
        className="fa-light fa-xmark ssk-tag__close"
        onClick={onClose}
        role="button"
        aria-label="Remove"
      ></i>
    )}
  </span>
);

const AlertBar = ({ kind = "success", message, action, onDismiss }) => (
  <div className={`ssk-alert ssk-alert--${kind}`}>
    <div className="ssk-alert__rail"></div>
    <div className="ssk-alert__body">
      <span className={`ssk-alert__icon ssk-alert__icon--${kind}`}>
        <i className={`fa-solid fa-${
          kind === "success" ? "check" :
          kind === "warning" ? "exclamation" :
          kind === "danger"  ? "xmark" : "info"
        }`}></i>
      </span>
      <span className="ssk-alert__text">{message}</span>
    </div>
    <div className="ssk-alert__actions">
      {action && <a className="ssk-alert__action" href="#" onClick={(e) => { e.preventDefault(); action.onClick?.(); }}>{action.label}</a>}
      {onDismiss && <i className="fa-light fa-xmark ssk-alert__close" onClick={onDismiss}></i>}
    </div>
  </div>
);

const Avatar = ({ initials, size = "md", color = "neutral" }) => (
  <span className={`ssk-avatar ssk-avatar--${size} ssk-avatar--${color}`}>{initials}</span>
);

Object.assign(window, { Button, IconButton, Input, Select, Badge, Tag, AlertBar, Avatar });
