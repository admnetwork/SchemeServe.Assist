// PolicyDetail — single policy view with tabs, summary, customer side panel.
const PolicyDetail = ({ policy, onBack }) => {
  const [tab, setTab] = React.useState("summary");
  const p = policy || { id: "POL-002834", customer: "Acme Couriers Ltd", scheme: "Commercial Motor", insurer: "Aviva", status: "Bound", premium: 3420.50, renewal: "12 Mar 2026" };
  const TABS = ["Summary", "Vehicles", "Drivers", "Documents", "Endorsements", "Claims", "Accounting"];

  return (
    <div className="ssk-screen">
      <PageHeader
        breadcrumbs={["Policies", p.id]}
        title={p.customer}
        subtitle={`${p.scheme} · ${p.insurer} · Renews ${p.renewal}`}
        actions={
          <React.Fragment>
            <Button kind="secondary" size="md" icon="arrow-left" onClick={onBack}>Back</Button>
            <Button kind="secondary" size="md" icon="file-pdf">Print schedule</Button>
            <Button kind="primary" size="md" icon="pen">Mid-term adjustment</Button>
          </React.Fragment>
        }
      />

      <div className="ssk-tabs">
        {TABS.map((t) => (
          <button
            key={t}
            className={`ssk-tab ${tab === t.toLowerCase() ? "ssk-tab--active" : ""}`}
            onClick={() => setTab(t.toLowerCase())}
          >
            {t}
          </button>
        ))}
      </div>

      <div className="ssk-policy-grid">
        <div className="ssk-card">
          <div className="ssk-card__head">
            <h3>Policy summary</h3>
            <Badge kind="success" dot>Bound</Badge>
          </div>
          <dl className="ssk-deflist">
            <div><dt>Reference</dt><dd style={{ fontFamily: "var(--ss-font-mono)", fontWeight: 700 }}>{p.id}</dd></div>
            <div><dt>Scheme</dt><dd>{p.scheme}</dd></div>
            <div><dt>Insurer</dt><dd>{p.insurer}</dd></div>
            <div><dt>Cover</dt><dd>Comprehensive · £1,000 XS</dd></div>
            <div><dt>Inception</dt><dd>12 Mar 2025</dd></div>
            <div><dt>Renewal</dt><dd>{p.renewal}</dd></div>
            <div><dt>Gross premium</dt><dd style={{ fontWeight: 600 }}>£{p.premium.toLocaleString("en-GB", { minimumFractionDigits: 2 })}</dd></div>
            <div><dt>Commission</dt><dd>22.5% · £769.61</dd></div>
            <div><dt>IPT</dt><dd>£410.46</dd></div>
          </dl>
        </div>

        <div className="ssk-side">
          <div className="ssk-card">
            <div className="ssk-card__head"><h3>Customer</h3></div>
            <div className="ssk-customer">
              <Avatar initials="AC" size="lg" color="purple" />
              <div>
                <div className="ssk-customer__name">{p.customer}</div>
                <div className="ssk-customer__meta">14 Industrial Way, Eastleigh, SO50 5TH</div>
                <div className="ssk-customer__meta">01703 555 0142 · ops@acme.co.uk</div>
              </div>
            </div>
            <div className="ssk-card__actions">
              <Button kind="ghost" size="sm" icon="user">Open client</Button>
              <Button kind="ghost" size="sm" icon="envelope">Email</Button>
            </div>
          </div>

          <div className="ssk-card">
            <div className="ssk-card__head"><h3>Activity</h3></div>
            <ul className="ssk-timeline">
              <li><span className="dot"></span><div><b>Quote bound</b><div className="meta">Eleanor M. · 12 Mar 2025</div></div></li>
              <li><span className="dot"></span><div><b>Driver added</b><div className="meta">Eleanor M. · 04 Apr 2025</div></div></li>
              <li><span className="dot"></span><div><b>Document uploaded</b><div className="meta">System · 04 Apr 2025</div></div></li>
              <li><span className="dot"></span><div><b>Renewal invitation sent</b><div className="meta">System · 12 Feb 2026</div></div></li>
            </ul>
          </div>
        </div>
      </div>
    </div>
  );
};
window.PolicyDetail = PolicyDetail;
