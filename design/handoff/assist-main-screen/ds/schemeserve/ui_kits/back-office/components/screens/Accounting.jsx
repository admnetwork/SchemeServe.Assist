// Accounting screen — balance widget + transactions table.
const Accounting = () => {
  const TX = [
    { id: "TXN-018824", ref: "POL-002834", customer: "Acme Couriers Ltd",   type: "Premium",   debit: 3420.50, credit: 0,       date: "12 Mar 2025" },
    { id: "TXN-018825", ref: "POL-002834", customer: "Acme Couriers Ltd",   type: "Commission",debit: 0,       credit: 769.61,  date: "12 Mar 2025" },
    { id: "TXN-018826", ref: "POL-002835", customer: "Hilltop Removals",    type: "Premium",   debit: 1205.00, credit: 0,       date: "13 Mar 2025" },
    { id: "TXN-018827", ref: "POL-002837", customer: "Greenway Landscaping",type: "Premium",   debit: 2140.00, credit: 0,       date: "14 Mar 2025" },
    { id: "TXN-018828", ref: "POL-002838", customer: "Riverbank Hospitality",type:"Refund",    debit: 0,       credit: 280.00,  date: "14 Mar 2025" },
    { id: "TXN-018829", ref: "POL-002840", customer: "Saltmarsh Cycles",    type: "Premium",   debit: 762.40,  credit: 0,       date: "15 Mar 2025" },
  ];
  const gbp = (n) => n === 0 ? "—" : `£${n.toLocaleString("en-GB", { minimumFractionDigits: 2 })}`;

  return (
    <div className="ssk-screen">
      <PageHeader
        breadcrumbs={["Accounting"]}
        title="Accounting"
        subtitle="Period to date · 1 Mar – 15 Mar 2026"
        actions={
          <React.Fragment>
            <Select label={null} value="GBP" />
            <Button kind="secondary" size="md" icon="arrow-down-to-line">Export</Button>
            <Button kind="primary" size="md" icon="plus">New journal</Button>
          </React.Fragment>
        }
      />

      <div className="ssk-balance">
        <div className="ssk-balance__cell">
          <div className="ssk-balance__label">SchemeServe balance</div>
          <div className="ssk-balance__value">£284,610.42</div>
          <div className="ssk-balance__delta ssk-kpi__delta--up"><i className="fa-solid fa-arrow-up"></i>+£12,830 this week</div>
        </div>
        <div className="ssk-balance__cell">
          <div className="ssk-balance__label">Outstanding</div>
          <div className="ssk-balance__value">£18,402.10</div>
          <div className="ssk-balance__delta">9 invoices over 30 days</div>
        </div>
        <div className="ssk-balance__cell">
          <div className="ssk-balance__label">Commission earned (MTD)</div>
          <div className="ssk-balance__value">£42,194.88</div>
          <div className="ssk-balance__delta ssk-kpi__delta--up"><i className="fa-solid fa-arrow-up"></i>94% of target</div>
        </div>
      </div>

      <div className="ssk-toolbar">
        <div className="ssk-toolbar__search">
          <i className="fa-light fa-magnifying-glass"></i>
          <input placeholder="Search SchemeServe transactions…" />
        </div>
        <div className="ssk-chips">
          <Tag color="lavender" onClose={() => {}}>Type: Premium</Tag>
          <Tag color="lavender" onClose={() => {}}>Date: This month</Tag>
          <button className="ssk-chip-add">+ Add filter</button>
        </div>
      </div>

      <div className="ssk-table">
        <table>
          <thead>
            <tr>
              <th style={{ width: 130 }}>Transaction</th>
              <th style={{ width: 130 }}>Policy</th>
              <th>Customer</th>
              <th style={{ width: 130 }}>Type</th>
              <th style={{ textAlign: "right", width: 120 }}>Debit</th>
              <th style={{ textAlign: "right", width: 120 }}>Credit</th>
              <th style={{ width: 130 }}>Date</th>
            </tr>
          </thead>
          <tbody>
            {TX.map((t) => (
              <tr key={t.id}>
                <td style={{ fontFamily: "var(--ss-font-mono)", fontWeight: 700 }}>{t.id}</td>
                <td style={{ fontFamily: "var(--ss-font-mono)" }}>{t.ref}</td>
                <td>{t.customer}</td>
                <td>{t.type}</td>
                <td style={{ textAlign: "right", fontVariantNumeric: "tabular-nums" }}>{gbp(t.debit)}</td>
                <td style={{ textAlign: "right", fontVariantNumeric: "tabular-nums", color: t.credit ? "var(--ss-success-600)" : undefined }}>{gbp(t.credit)}</td>
                <td>{t.date}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
};
window.Accounting = Accounting;
