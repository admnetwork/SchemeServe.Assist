// Policies screen — filter chip row + bulk-action toolbar + data table.
const POLICIES = [
  { id: "POL-002834", customer: "Acme Couriers Ltd",       scheme: "Commercial Motor", insurer: "Aviva",    status: "Bound",   premium: 3420.50, renewal: "12 Mar 2026" },
  { id: "POL-002835", customer: "Hilltop Removals",        scheme: "Commercial Motor", insurer: "Aviva",    status: "Open",    premium: 1205.00, renewal: "04 Apr 2026" },
  { id: "POL-002836", customer: "Bluebird Care",           scheme: "PL & EL Combined", insurer: "RSA",      status: "Lapsed",  premium: 948.10,  renewal: "—" },
  { id: "POL-002837", customer: "Greenway Landscaping",    scheme: "PL & EL Combined", insurer: "AXA",      status: "Bound",   premium: 2140.00, renewal: "22 Jun 2026" },
  { id: "POL-002838", customer: "Riverbank Hospitality",   scheme: "Property Owners",  insurer: "Allianz",  status: "Bound",   premium: 5810.00, renewal: "01 Aug 2026" },
  { id: "POL-002839", customer: "Northgate Plumbing Ltd",  scheme: "Trades Combined",  insurer: "Aviva",    status: "Quoted",  premium: 1380.00, renewal: "—" },
  { id: "POL-002840", customer: "Saltmarsh Cycles",        scheme: "Retail Combined",  insurer: "Hiscox",   status: "Bound",   premium: 762.40,  renewal: "11 Nov 2026" },
  { id: "POL-002841", customer: "Ironwood Joinery",        scheme: "Trades Combined",  insurer: "AXA",      status: "Open",    premium: 1920.00, renewal: "03 Feb 2027" },
];

const STATUS_KINDS = { Bound: "success", Open: "warning", Lapsed: "default", Quoted: "info" };

const Policies = ({ onOpenPolicy }) => {
  const [filters, setFilters] = React.useState([
    { key: "scheme",  value: "Commercial Motor" },
    { key: "status",  value: "Bound" },
  ]);
  const [selected, setSelected] = React.useState(new Set(["POL-002834", "POL-002837"]));
  const toggle = (id) => setSelected((s) => {
    const n = new Set(s);
    n.has(id) ? n.delete(id) : n.add(id);
    return n;
  });
  const removeFilter = (k) => setFilters((f) => f.filter((x) => x.key !== k));

  const statusBadge = (s) => <Badge kind={STATUS_KINDS[s] || "default"} dot>{s}</Badge>;

  const Checkbox = ({ checked, onChange }) => (
    <span className={`ssk-check ${checked ? "ssk-check--on" : ""}`} onClick={(e) => { e.stopPropagation(); onChange?.(); }}>
      {checked && <i className="fa-solid fa-check"></i>}
    </span>
  );

  return (
    <div className="ssk-screen">
      <PageHeader
        breadcrumbs={["Policies"]}
        title="Policies"
        actions={
          <React.Fragment>
            <Button kind="secondary" size="md" icon="filter">Filter</Button>
            <Button kind="secondary" size="md" icon="arrow-down-to-line">Export</Button>
            <Button kind="primary" size="md" icon="plus">New policy</Button>
          </React.Fragment>
        }
      />

      <div className="ssk-toolbar">
        <div className="ssk-toolbar__search">
          <i className="fa-light fa-magnifying-glass"></i>
          <input placeholder="Search by reference, customer, postcode…" />
        </div>
        <div className="ssk-chips">
          {filters.map((f) => (
            <Tag key={f.key} color="lavender" onClose={() => removeFilter(f.key)}>
              {f.key.charAt(0).toUpperCase() + f.key.slice(1)}: {f.value}
            </Tag>
          ))}
          <button className="ssk-chip-add">+ Add filter</button>
        </div>
      </div>

      {selected.size > 0 && (
        <div className="ssk-bulkbar">
          <div className="ssk-bulkbar__count">{selected.size} selected</div>
          <div className="ssk-bulkbar__actions">
            <Button kind="ghost" size="sm" icon="envelope">Email customer</Button>
            <Button kind="ghost" size="sm" icon="arrow-down-to-line">Download docs</Button>
            <Button kind="ghost" size="sm" icon="trash">Cancel selected</Button>
          </div>
        </div>
      )}

      <div className="ssk-table">
        <table>
          <thead>
            <tr>
              <th style={{ width: 40 }}>
                <Checkbox checked={selected.size === POLICIES.length} onChange={() => setSelected(selected.size === POLICIES.length ? new Set() : new Set(POLICIES.map((p) => p.id)))} />
              </th>
              <th style={{ width: 140 }}>Policy</th>
              <th>Customer</th>
              <th>Scheme</th>
              <th>Insurer</th>
              <th style={{ width: 110 }}>Status</th>
              <th style={{ textAlign: "right", width: 120 }}>Premium</th>
              <th style={{ width: 130 }}>Renewal</th>
              <th style={{ width: 40 }}></th>
            </tr>
          </thead>
          <tbody>
            {POLICIES.map((p) => (
              <tr
                key={p.id}
                className={`ssk-table__row--clickable ${selected.has(p.id) ? "ssk-table__row--selected" : ""}`}
                onClick={() => onOpenPolicy(p)}
              >
                <td onClick={(e) => e.stopPropagation()}>
                  <Checkbox checked={selected.has(p.id)} onChange={() => toggle(p.id)} />
                </td>
                <td style={{ fontFamily: "var(--ss-font-mono)", fontWeight: 700 }}>{p.id}</td>
                <td>{p.customer}</td>
                <td>{p.scheme}</td>
                <td>{p.insurer}</td>
                <td>{statusBadge(p.status)}</td>
                <td style={{ textAlign: "right", fontVariantNumeric: "tabular-nums" }}>
                  £{p.premium.toLocaleString("en-GB", { minimumFractionDigits: 2 })}
                </td>
                <td>{p.renewal}</td>
                <td onClick={(e) => e.stopPropagation()}>
                  <IconButton icon="ellipsis-vertical" title="Row actions" />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        <div className="ssk-table__footer">
          <span>Showing 1–8 of 1,284</span>
          <div className="ssk-pagination">
            <button className="ssk-pg"><i className="fa-light fa-angle-left"></i></button>
            <button className="ssk-pg ssk-pg--active">1</button>
            <button className="ssk-pg">2</button>
            <button className="ssk-pg">3</button>
            <span className="ssk-pg__ellipsis">…</span>
            <button className="ssk-pg">161</button>
            <button className="ssk-pg"><i className="fa-light fa-angle-right"></i></button>
          </div>
        </div>
      </div>
    </div>
  );
};
window.Policies = Policies;
window.POLICIES = POLICIES;
