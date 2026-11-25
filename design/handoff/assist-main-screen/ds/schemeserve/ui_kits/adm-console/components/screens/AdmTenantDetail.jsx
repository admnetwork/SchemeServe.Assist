// Screen 3 — Tenant detail: feature flags, impersonation, and the danger zone.
const AdmTenantDetail = ({ tenant, onBack, onNavigate }) => {
  const t = tenant || { id: "T-0041", name: "Marsh Commercial", plan: "Enterprise", status: "live", users: 284, policies: "48,120", channel: "Stable", region: "UK-South", since: "Mar 2019" };
  const [tab, setTab] = React.useState("flags");
  const [confirm, setConfirm] = React.useState(null);
  const [impersonating, setImpersonating] = React.useState(false);

  const [flags, setFlags] = React.useState([
    { key: "mta.auto_approval",      name: "MTA auto-approval",        desc: "Skip underwriter review below the delegated authority limit", on: true },
    { key: "bordereaux.v2",          name: "Bordereaux v2 export",     desc: "New column mapping engine", on: true },
    { key: "quotes.multi_insurer",   name: "Multi-insurer quoting",    desc: "Return parallel quotes from more than one panel member", on: false },
    { key: "portal.self_service",    name: "Client self-service portal", desc: "Policyholders can view and download their own documents", on: true },
    { key: "accounting.ledger_lock", name: "Ledger period locking",    desc: "Prevent postings into closed accounting periods", on: false, locked: true },
    { key: "api.webhooks_v3",        name: "Webhooks v3",              desc: "Signed payloads with retry backoff", on: false },
  ]);

  const toggle = (key) => setFlags((f) => f.map((x) => x.key === key && !x.locked ? { ...x, on: !x.on } : x));

  const TABS = [
    ["flags", "Feature flags"],
    ["config", "Instance settings"],
    ["users", "Client users"],
    ["danger", "Danger zone"],
  ];

  return (
    <div className="adm-screen">
      <AdmPageHead
        crumbs={["Tenants", "Directory", t.name]}
        title={t.name}
        subtitle={`${t.id} · ${t.plan} · ${t.users} users · ${t.policies} policies · ${t.region}`}
        actions={
          <React.Fragment>
            <AdmButton icon="arrow-left" onClick={onBack}>Back</AdmButton>
            <AdmButton icon="user-secret" onClick={() => setConfirm("impersonate")}>Impersonate user</AdmButton>
            <AdmButton kind="primary" icon="floppy-disk">Save changes</AdmButton>
          </React.Fragment>
        }
      />

      {impersonating && (
        <div className="adm-callout">
          <i className="fa-solid fa-user-secret"></i>
          <div className="adm-callout__text">
            <b>You are impersonating R. Whitfield (Underwriter, {t.name})</b>
            <span>Session expires in 27 minutes. Every action is attributed to you in the audit log, not to the client.</span>
          </div>
          <AdmButton kind="danger" icon="right-from-bracket" onClick={() => setImpersonating(false)}>End session</AdmButton>
        </div>
      )}

      <div className="adm-tabs">
        {TABS.map(([id, label]) => (
          <button key={id} className={`adm-tab ${tab === id ? "adm-tab--active" : ""}`} onClick={() => setTab(id)}>
            {label}
          </button>
        ))}
      </div>

      {tab === "flags" && (
        <div className="adm-cols">
          <div className="adm-card">
            <div className="adm-card__head">
              <div>
                <h3>Feature flags</h3>
                <div className="sub">Overrides the global default for this tenant only</div>
              </div>
              <AdmBadge kind="info">{flags.filter((f) => f.on).length} of {flags.length} on</AdmBadge>
            </div>
            <div className="adm-flags">
              {flags.map((f) => (
                <div className="adm-flag" key={f.key}>
                  <div>
                    <div className="adm-flag__name">{f.name}</div>
                    <div className="adm-flag__desc">{f.desc}</div>
                  </div>
                  <code className="adm-flag__key">{f.key}</code>
                  <button
                    className={`adm-switch ${f.on ? "adm-switch--on" : ""} ${f.locked ? "adm-switch--locked" : ""}`}
                    onClick={() => toggle(f.key)}
                    aria-label={f.name}
                    title={f.locked ? "Locked — requires a platform release" : undefined}
                  ></button>
                </div>
              ))}
            </div>
          </div>

          <div className="adm-colstack">
            <div className="adm-card">
              <div className="adm-card__head"><h3>Instance</h3></div>
              <dl className="adm-deflist">
                <div><dt>Tenant ID</dt><dd style={{ fontFamily: "var(--ss-font-mono)", fontWeight: 700 }}>{t.id}</dd></div>
                <div><dt>Status</dt><dd><AdmBadge kind={t.status}>Live</AdmBadge></dd></div>
                <div><dt>Release channel</dt><dd>{t.channel}</dd></div>
                <div><dt>Region</dt><dd>{t.region}</dd></div>
                <div><dt>Client since</dt><dd>{t.since}</dd></div>
                <div><dt>Plan</dt><dd>{t.plan}</dd></div>
              </dl>
            </div>
            <div className="adm-card">
              <div className="adm-card__head"><h3>Support contacts</h3></div>
              <div className="adm-flags">
                {[
                  { n: "Priya Raman", r: "Account manager · SchemeServe" },
                  { n: "Tom Ellery", r: "Client admin · primary" },
                  { n: "Rachel Whitfield", r: "Client admin · secondary" },
                ].map((p) => (
                  <div className="adm-flag" key={p.n} style={{ gridTemplateColumns: "auto 1fr", padding: "10px 0" }}>
                    <span className="ssk-avatar ssk-avatar--sm ssk-avatar--purple">{p.n.split(" ").map((w) => w[0]).join("")}</span>
                    <div>
                      <div className="adm-flag__name" style={{ font: "var(--ss-type-body-sm-medium)" }}>{p.n}</div>
                      <div className="adm-flag__desc">{p.r}</div>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}

      {tab === "danger" && (
        <div className="adm-danger">
          <h3>Danger zone</h3>
          <p style={{ margin: "6px 0 10px", font: "var(--ss-type-body-sm)", color: "var(--ss-neutral-400)" }}>
            Each action below requires you to type the tenant name to confirm, and is written to the audit log immediately.
          </p>
          <div className="adm-danger__row">
            <div>
              <b>Suspend instance</b>
              <span>Blocks all client sign-ins. Data is retained and scheduled jobs keep running.</span>
            </div>
            <AdmButton kind="danger" icon="ban" onClick={() => setConfirm("suspend")}>Suspend</AdmButton>
          </div>
          <div className="adm-danger__row">
            <div>
              <b>Reset all client MFA devices</b>
              <span>Every user at this tenant will be asked to re-enrol at next sign-in.</span>
            </div>
            <AdmButton kind="danger" icon="mobile-screen" onClick={() => setConfirm("mfa")}>Reset MFA</AdmButton>
          </div>
          <div className="adm-danger__row">
            <div>
              <b>Decommission and purge</b>
              <span>Irreversible. Deletes policies, documents and audit history after a 30-day hold.</span>
            </div>
            <AdmButton kind="danger" icon="trash" onClick={() => setConfirm("purge")}>Decommission</AdmButton>
          </div>
        </div>
      )}

      {(tab === "config" || tab === "users") && (
        <div className="adm-card">
          <div className="adm-card__head"><h3>{tab === "config" ? "Instance settings" : "Client users"}</h3></div>
          <p style={{ margin: 0, font: "var(--ss-type-body-md)", color: "var(--ss-neutral-500)" }}>
            Not designed yet — this tab is intentionally blank pending the source screens.
          </p>
        </div>
      )}

      {confirm === "impersonate" && (
        <ConfirmDestructive
          title="Start an impersonation session"
          body={`You will act as a real user at ${t.name}. They are not notified, but the session appears in their audit trail attributed to you.`}
          confirmWord="IMPERSONATE"
          confirmLabel="Start session"
          onCancel={() => setConfirm(null)}
          onConfirm={() => { setImpersonating(true); setConfirm(null); }}
        />
      )}
      {confirm === "suspend" && (
        <ConfirmDestructive
          title="Suspend this instance"
          body={`All ${t.users} users at ${t.name} will lose access immediately.`}
          confirmWord={t.name}
          confirmLabel="Suspend instance"
          onCancel={() => setConfirm(null)}
          onConfirm={() => setConfirm(null)}
        />
      )}
      {confirm === "mfa" && (
        <ConfirmDestructive
          title="Reset all MFA devices"
          body={`Every user at ${t.name} will need to re-enrol a device before they can sign in.`}
          confirmWord={t.name}
          confirmLabel="Reset MFA"
          onCancel={() => setConfirm(null)}
          onConfirm={() => setConfirm(null)}
        />
      )}
      {confirm === "purge" && (
        <ConfirmDestructive
          title="Decommission and purge"
          body={`This cannot be undone. ${t.policies} policies and all associated documents will be deleted after a 30-day hold.`}
          confirmWord={t.name}
          confirmLabel="Decommission tenant"
          onCancel={() => setConfirm(null)}
          onConfirm={() => setConfirm(null)}
        />
      )}
    </div>
  );
};
window.AdmTenantDetail = AdmTenantDetail;
