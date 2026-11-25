// Dashboard screen — KPI tiles + recent activity table.
const Dashboard = ({ onOpenPolicy, onNavigate, alert, onDismissAlert }) => {
  const KPIS = [
    { label: "Policies in force",  value: "1,284", delta: "+12 this week", trend: "up" },
    { label: "Quotes open",        value: "47",    delta: "+5 today",      trend: "up" },
    { label: "Premium written (MTD)", value: "£284,610", delta: "94% of target", trend: "up" },
    { label: "Claims awaiting",    value: "9",     delta: "2 over SLA",    trend: "down" },
  ];
  const ACTIVITY = [
    { id: "POL-002834", customer: "Acme Couriers Ltd",   status: "Bound",  premium: "£3,420.50", when: "12 min ago" },
    { id: "POL-002835", customer: "Hilltop Removals",    status: "Open",   premium: "£1,205.00", when: "38 min ago" },
    { id: "POL-002836", customer: "Bluebird Care",       status: "Lapsed", premium: "£948.10",   when: "2 h ago" },
    { id: "POL-002837", customer: "Greenway Landscaping",status: "Bound",  premium: "£2,140.00", when: "Yesterday" },
  ];
  const statusBadge = (s) => {
    const kind = s === "Bound" ? "success" : s === "Open" ? "warning" : "default";
    return <Badge kind={kind} dot>{s}</Badge>;
  };

  return (
    <div className="ssk-screen">
      <PageHeader
        title="Dashboard"
        subtitle="Welcome back, Eleanor — here's what's moved since you last looked."
        actions={
          <React.Fragment>
            <Button kind="secondary" size="md" icon="arrow-down-to-line">Export</Button>
            <Button kind="primary" size="md" icon="plus" onClick={() => onNavigate("new-quote")}>New quote</Button>
          </React.Fragment>
        }
      />

      {alert && (
        <AlertBar
          kind={alert.kind}
          message={alert.message}
          action={alert.action}
          onDismiss={onDismissAlert}
        />
      )}

      <div className="ssk-kpis">
        {KPIS.map((k) => (
          <div className="ssk-kpi" key={k.label}>
            <div className="ssk-kpi__label">{k.label}</div>
            <div className="ssk-kpi__value">{k.value}</div>
            <div className={`ssk-kpi__delta ssk-kpi__delta--${k.trend}`}>
              <i className={`fa-solid fa-arrow-${k.trend === "up" ? "up" : "down"}`}></i>
              {k.delta}
            </div>
          </div>
        ))}
      </div>

      <div className="ssk-section">
        <div className="ssk-section__head">
          <h2 className="ssk-section__title">Recent activity</h2>
          <a className="ssk-link" href="#" onClick={(e) => { e.preventDefault(); onNavigate("policies"); }}>View all policies</a>
        </div>
        <DataTable
          columns={[
            { key: "id",       header: "Policy",   mono: true, width: 140 },
            { key: "customer", header: "Customer" },
            { key: "status",   header: "Status",   render: (r) => statusBadge(r.status), width: 120 },
            { key: "premium",  header: "Premium",  align: "right", width: 130 },
            { key: "when",     header: "Updated",  align: "right", width: 130 },
          ]}
          rows={ACTIVITY}
          onRowClick={(r) => onOpenPolicy(r)}
        />
      </div>
    </div>
  );
};
window.Dashboard = Dashboard;
