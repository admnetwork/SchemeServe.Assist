// Screen 2 — Tenant directory. Every client instance, out of reach of clients themselves.
const TENANTS = [
  { id: "T-0041", name: "Marsh Commercial",        plan: "Enterprise", status: "live",  users: 284, policies: "48,120", channel: "Stable",       region: "UK-South", since: "Mar 2019" },
  { id: "T-0087", name: "Ridgeway Underwriting",   plan: "Enterprise", status: "live",  users: 96,  policies: "21,004", channel: "Early access", region: "UK-South", since: "Jan 2021" },
  { id: "T-0112", name: "Coastal Broking Group",   plan: "Standard",   status: "live",  users: 41,  policies: "8,760",  channel: "Stable",       region: "UK-North", since: "Sep 2022" },
  { id: "T-0130", name: "Hartley & Vance MGA",     plan: "Standard",   status: "trial", users: 12,  policies: "310",    channel: "Stable",       region: "UK-South", since: "Jun 2026" },
  { id: "T-0134", name: "Pennine Risk Partners",   plan: "Standard",   status: "live",  users: 28,  policies: "5,412",  channel: "Stable",       region: "UK-North", since: "Nov 2024" },
  { id: "T-0139", name: "Alder Speciality Lines",  plan: "Enterprise", status: "susp",  users: 63,  policies: "14,880", channel: "Stable",       region: "UK-South", since: "Apr 2023" },
  { id: "T-0141", name: "SchemeServe Sandbox",     plan: "Internal",   status: "off",   users: 8,   policies: "—",      channel: "Internal only",region: "UK-South", since: "—" },
];

const STATUS_LABEL = { live: "Live", trial: "Trial", susp: "Suspended", off: "Internal" };

const AdmTenants = ({ onOpenTenant }) => {
  const [filter, setFilter] = React.useState("All");
  const rows = filter === "All" ? TENANTS
    : filter === "Live" ? TENANTS.filter((t) => t.status === "live")
    : filter === "Trials" ? TENANTS.filter((t) => t.status === "trial")
    : TENANTS.filter((t) => t.status === "susp" || t.status === "off");

  return (
    <div className="adm-screen">
      <AdmPageHead
        crumbs={["Tenants", "Directory"]}
        title="Tenant directory"
        subtitle="Every client instance on the platform, including suspended and internal environments"
        actions={
          <React.Fragment>
            <AdmButton icon="arrow-down-to-line">Export list</AdmButton>
            <AdmButton kind="primary" icon="plus">Provision tenant</AdmButton>
          </React.Fragment>
        }
      />

      <div className="adm-toolbar">
        <div className="adm-toolbar__search">
          <i className="fa-light fa-magnifying-glass"></i>
          <input placeholder="Search by tenant name, ID or primary contact…" />
        </div>
        <div className="adm-seg">
          {["All", "Live", "Trials", "Restricted"].map((f) => (
            <button key={f} className={filter === f ? "on" : ""} onClick={() => setFilter(f)}>{f}</button>
          ))}
        </div>
        <AdmButton icon="filter">More filters</AdmButton>
      </div>

      <div className="adm-table">
        <table>
          <thead>
            <tr>
              <th style={{ width: 90 }}>ID</th>
              <th>Tenant</th>
              <th style={{ width: 110 }}>Plan</th>
              <th style={{ width: 120 }}>Status</th>
              <th style={{ width: 130 }}>Channel</th>
              <th style={{ textAlign: "right", width: 80 }}>Users</th>
              <th style={{ textAlign: "right", width: 100 }}>Policies</th>
              <th style={{ width: 110 }}>Region</th>
              <th style={{ width: 40 }}></th>
            </tr>
          </thead>
          <tbody>
            {rows.map((t) => (
              <tr key={t.id} className="clickable" onClick={() => onOpenTenant(t)}>
                <td className="mono">{t.id}</td>
                <td className="strong">{t.name}<div style={{ font: "var(--ss-type-body-sm)", color: "var(--ss-neutral-500)", marginTop: 2 }}>Client since {t.since}</div></td>
                <td>{t.plan}</td>
                <td><AdmBadge kind={t.status}>{STATUS_LABEL[t.status]}</AdmBadge></td>
                <td>{t.channel}</td>
                <td style={{ textAlign: "right", fontVariantNumeric: "tabular-nums" }}>{t.users}</td>
                <td style={{ textAlign: "right", fontVariantNumeric: "tabular-nums" }}>{t.policies}</td>
                <td>{t.region}</td>
                <td onClick={(e) => e.stopPropagation()}>
                  <button className="ssk-iconbtn" style={{ color: "var(--ss-neutral-500)" }} aria-label="Tenant actions">
                    <i className="fa-light fa-ellipsis-vertical"></i>
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        <div className="adm-table__foot">
          <span>Showing {rows.length} of 142 tenants</span>
          <span>Suspended and internal instances are hidden from all client-facing views</span>
        </div>
      </div>
    </div>
  );
};
window.AdmTenants = AdmTenants;
window.ADM_TENANTS = TENANTS;
