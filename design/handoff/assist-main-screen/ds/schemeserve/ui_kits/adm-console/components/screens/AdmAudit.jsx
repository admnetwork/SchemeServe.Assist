// Screen 4 — Audit log. Every internal action, attributable and filterable.
const AdmAudit = () => {
  const [scope, setScope] = React.useState("All actions");

  const ENTRIES = [
    { t: "22 Jul · 14:12", k: "warn",   icon: "toggle-on",     who: "S. Barnes",      what: <React.Fragment>Enabled <b>mta.auto_approval</b> for <b>Marsh Commercial</b></React.Fragment>, meta: "Feature flag · previous value: off · IP 82.14.· UK-South" },
    { t: "22 Jul · 14:00", k: "danger", icon: "user-secret",   who: "R. Whitfield",   what: <React.Fragment>Started impersonation of <b>T. Ellery</b> at <b>Marsh Commercial</b></React.Fragment>, meta: "Session active · 27 min remaining · reason: \"Customer reported quote error\"" },
    { t: "22 Jul · 13:04", k: "",       icon: "pen",           who: "A. Kaur",        what: <React.Fragment>Updated branding override for <b>Coastal Broking Group</b></React.Fragment>, meta: "Primary colour #1F5A9E → #17457C" },
    { t: "22 Jul · 11:38", k: "danger", icon: "mobile-screen", who: "A. Kaur",        what: <React.Fragment>Reset MFA device for <b>1 client user</b> at <b>Pennine Risk Partners</b></React.Fragment>, meta: "Confirmed by typed challenge · ticket SS-48120" },
    { t: "22 Jul · 09:15", k: "danger", icon: "ban",           who: "System",         what: <React.Fragment>Suspended <b>Alder Speciality Lines</b></React.Fragment>, meta: "Automatic · non-payment rule after 60 days" },
    { t: "21 Jul · 17:52", k: "",       icon: "code-branch",   who: "S. Barnes",      what: <React.Fragment>Moved <b>Ridgeway Underwriting</b> to <b>Early access</b> channel</React.Fragment>, meta: "Release 2026.8.0-rc1 · requested by account manager" },
    { t: "21 Jul · 16:20", k: "warn",   icon: "database",      who: "M. Osei",        what: <React.Fragment>Ran bulk premium correction on <b>412 policies</b></React.Fragment>, meta: "Data tool · dry-run passed · rollback available for 7 days" },
    { t: "21 Jul · 10:05", k: "",       icon: "plus",          who: "P. Raman",       what: <React.Fragment>Provisioned tenant <b>Hartley &amp; Vance MGA</b></React.Fragment>, meta: "Trial · 30 days · UK-South" },
  ];

  return (
    <div className="adm-screen">
      <AdmPageHead
        crumbs={["Oversight", "Audit log"]}
        title="Audit log"
        subtitle="Every internal action taken against client data, retained for seven years"
        actions={
          <React.Fragment>
            <AdmButton icon="arrow-down-to-line">Export CSV</AdmButton>
            <AdmButton icon="bell">Alert rules</AdmButton>
          </React.Fragment>
        }
      />

      <div className="adm-toolbar">
        <div className="adm-toolbar__search">
          <i className="fa-light fa-magnifying-glass"></i>
          <input placeholder="Search by admin, tenant, flag key or ticket reference…" />
        </div>
        <div className="adm-seg">
          {["All actions", "Destructive", "Impersonation", "Config"].map((s) => (
            <button key={s} className={scope === s ? "on" : ""} onClick={() => setScope(s)}>{s}</button>
          ))}
        </div>
      </div>

      <div className="adm-stats" style={{ gridTemplateColumns: "repeat(3, 1fr)" }}>
        <div className="adm-stat">
          <div className="adm-stat__label">Actions today</div>
          <div className="adm-stat__value">37</div>
          <div className="adm-stat__meta">Across 6 internal users</div>
        </div>
        <div className="adm-stat">
          <div className="adm-stat__label">Destructive actions (30 days)</div>
          <div className="adm-stat__value">9</div>
          <div className="adm-stat__meta adm-stat__meta--warn"><i className="fa-solid fa-triangle-exclamation"></i>All typed-confirmed</div>
        </div>
        <div className="adm-stat">
          <div className="adm-stat__label">Impersonation minutes (30 days)</div>
          <div className="adm-stat__value">418</div>
          <div className="adm-stat__meta">Median session 14 min</div>
        </div>
      </div>

      <div className="adm-card">
        <div className="adm-card__head">
          <div>
            <h3>{scope}</h3>
            <div className="sub">Newest first · timestamps in Europe/London</div>
          </div>
          <AdmBadge kind="off">Read-only</AdmBadge>
        </div>
        <div className="adm-audit">
          {ENTRIES.map((e, i) => (
            <div className="adm-audit__row" key={i}>
              <div className="adm-audit__time">{e.t}</div>
              <span className={`adm-audit__icon ${e.k ? "adm-audit__icon--" + e.k : ""}`}>
                <i className={`fa-solid fa-${e.icon}`}></i>
              </span>
              <div>
                <div className="adm-audit__what">{e.what}</div>
                <div className="adm-audit__meta">{e.who} · {e.meta}</div>
              </div>
              <AdmButton icon="arrow-up-right-from-square">Detail</AdmButton>
            </div>
          ))}
        </div>
        <div className="adm-table__foot" style={{ marginTop: 8, borderTop: "1px solid var(--ss-surface-dark-border)" }}>
          <span>Showing 8 of 12,480 entries</span>
          <span>Entries cannot be edited or deleted by any role, including super admin</span>
        </div>
      </div>
    </div>
  );
};
window.AdmAudit = AdmAudit;
