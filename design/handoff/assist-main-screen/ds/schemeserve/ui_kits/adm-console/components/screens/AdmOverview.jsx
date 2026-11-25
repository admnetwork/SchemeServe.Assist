// Screen 1 — Platform overview. The landing view when a super admin enters ADM.
const AdmOverview = ({ onNavigate, onOpenLauncher }) => {
  const INCIDENTS = [
    { t: "09:42", icon: "triangle-exclamation", k: "warn",   what: <React.Fragment><b>Bordereaux export queue</b> backing up — 1,204 jobs pending on <b>Marsh Commercial</b></React.Fragment>, meta: "Auto-detected · threshold 500" },
    { t: "08:15", icon: "plug-circle-xmark",   k: "danger", what: <React.Fragment><b>Companies House lookup</b> failing for all tenants — upstream 503</React.Fragment>, meta: "Auto-detected · 3rd occurrence today" },
    { t: "Yesterday", icon: "clock-rotate-left", k: "",     what: <React.Fragment><b>Nightly renewal run</b> completed 41 min late</React.Fragment>, meta: "Scheduled job · no data impact" },
  ];

  return (
    <div className="adm-screen">
      <AdmPageHead
        title="Platform overview"
        subtitle="142 live tenants · release 2026.7.2 · you have full super-admin scope"
        actions={
          <React.Fragment>
            <AdmButton icon="grid-2" onClick={onOpenLauncher}>All admin tools</AdmButton>
            <AdmButton kind="primary" icon="buildings" onClick={() => onNavigate("tenants")}>Tenant directory</AdmButton>
          </React.Fragment>
        }
      />

      <div className="adm-stats">
        <div className="adm-stat">
          <div className="adm-stat__label">Live tenants</div>
          <div className="adm-stat__value">142</div>
          <div className="adm-stat__meta adm-stat__meta--ok"><i className="fa-solid fa-arrow-up"></i>+3 this month</div>
        </div>
        <div className="adm-stat">
          <div className="adm-stat__label">Queue depth</div>
          <div className="adm-stat__value">1,247</div>
          <div className="adm-stat__meta adm-stat__meta--warn"><i className="fa-solid fa-triangle-exclamation"></i>Above threshold</div>
        </div>
        <div className="adm-stat">
          <div className="adm-stat__label">Failed integrations</div>
          <div className="adm-stat__value">2</div>
          <div className="adm-stat__meta adm-stat__meta--bad"><i className="fa-solid fa-circle-exclamation"></i>Companies House, Experian</div>
        </div>
        <div className="adm-stat">
          <div className="adm-stat__label">Active impersonations</div>
          <div className="adm-stat__value">1</div>
          <div className="adm-stat__meta adm-stat__meta--warn"><i className="fa-solid fa-user-secret"></i>R. Whitfield · 12 min</div>
        </div>
      </div>

      <div className="adm-cols">
        <div className="adm-card">
          <div className="adm-card__head">
            <div>
              <h3>Needs attention</h3>
              <div className="sub">Platform-wide signals across all tenants</div>
            </div>
            <AdmButton icon="clipboard-list" onClick={() => onNavigate("audit")}>Full audit log</AdmButton>
          </div>
          <div className="adm-audit">
            {INCIDENTS.map((i, n) => (
              <div className="adm-audit__row" key={n}>
                <div className="adm-audit__time">{i.t}</div>
                <span className={`adm-audit__icon ${i.k ? "adm-audit__icon--" + i.k : ""}`}>
                  <i className={`fa-solid fa-${i.icon}`}></i>
                </span>
                <div>
                  <div className="adm-audit__what">{i.what}</div>
                  <div className="adm-audit__meta">{i.meta}</div>
                </div>
                <AdmButton icon="arrow-right">Investigate</AdmButton>
              </div>
            ))}
          </div>
        </div>

        <div className="adm-colstack">
          <div className="adm-card">
            <div className="adm-card__head"><h3>Release channels</h3></div>
            <div className="adm-flags">
              {[
                { name: "Stable", desc: "128 tenants", badge: "live", v: "2026.7.2" },
                { name: "Early access", desc: "12 tenants", badge: "info", v: "2026.8.0-rc1" },
                { name: "Internal only", desc: "2 tenants", badge: "trial", v: "2026.8.0-dev" },
              ].map((r) => (
                <div className="adm-flag" key={r.name} style={{ gridTemplateColumns: "1fr auto" }}>
                  <div>
                    <div className="adm-flag__name">{r.name}</div>
                    <div className="adm-flag__desc">{r.desc} · {r.v}</div>
                  </div>
                  <AdmBadge kind={r.badge}>{r.badge === "live" ? "Default" : r.badge === "info" ? "Opt-in" : "Restricted"}</AdmBadge>
                </div>
              ))}
            </div>
          </div>

          <div className="adm-card">
            <div className="adm-card__head"><h3>Recent internal activity</h3></div>
            <div className="adm-flags">
              {[
                { who: "S. Barnes", what: "Enabled MTA auto-approval", when: "14 min ago" },
                { who: "R. Whitfield", what: "Started impersonation session", when: "12 min ago" },
                { who: "A. Kaur", what: "Reset MFA for 1 client user", when: "1 h ago" },
                { who: "System", what: "Suspended trial tenant", when: "3 h ago" },
              ].map((a, i) => (
                <div className="adm-flag" key={i} style={{ gridTemplateColumns: "1fr auto", padding: "11px 0" }}>
                  <div>
                    <div className="adm-flag__name" style={{ font: "var(--ss-type-body-sm-medium)" }}>{a.what}</div>
                    <div className="adm-flag__desc">{a.who}</div>
                  </div>
                  <span className="adm-audit__time">{a.when}</span>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
window.AdmOverview = AdmOverview;
