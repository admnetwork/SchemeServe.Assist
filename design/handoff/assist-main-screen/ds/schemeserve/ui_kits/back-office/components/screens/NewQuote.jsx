// NewQuote — minimal multi-section form layout.
const NewQuote = ({ onCancel, onSubmit }) => {
  const [form, setForm] = React.useState({
    customer: "", scheme: "Commercial Motor", postcode: "", inception: "",
    coverType: "Comprehensive", excess: "£1,000",
    vehicle: "", value: ""
  });
  const set = (k) => (v) => setForm((f) => ({ ...f, [k]: v }));

  return (
    <div className="ssk-screen">
      <PageHeader
        breadcrumbs={["Policies", "New quote"]}
        title="New quote"
        subtitle="Step 1 of 3 · customer & scheme details"
        actions={
          <React.Fragment>
            <Button kind="secondary" size="md" onClick={onCancel}>Cancel</Button>
            <Button kind="primary" size="md" icon="arrow-right" onClick={onSubmit}>Save & continue</Button>
          </React.Fragment>
        }
      />

      <div className="ssk-form">
        <div className="ssk-form__section">
          <h3 className="ssk-form__heading">Customer</h3>
          <div className="ssk-form__grid">
            <Input label="Customer name" placeholder="Find or add a customer" icon="user" value={form.customer} onChange={set("customer")} />
            <Input label="Postcode" placeholder="SO50 5TH" value={form.postcode} onChange={set("postcode")} hint="Used to look up regional ratings" />
            <Select label="Scheme" value={form.scheme} />
            <Input label="Proposed inception date" placeholder="DD / MM / YYYY" icon="calendar" value={form.inception} onChange={set("inception")} />
          </div>
        </div>

        <div className="ssk-form__section">
          <h3 className="ssk-form__heading">Cover</h3>
          <div className="ssk-form__grid">
            <Select label="Cover type" value={form.coverType} />
            <Select label="Voluntary excess" value={form.excess} />
            <Input label="Vehicle registration" placeholder="e.g. EA21 LGT" icon="car" value={form.vehicle} onChange={set("vehicle")} />
            <Input label="Vehicle value" placeholder="£" prefix="£" value={form.value} onChange={set("value")} />
          </div>
        </div>

        <div className="ssk-form__section">
          <h3 className="ssk-form__heading">Underwriting questions</h3>
          <div className="ssk-form__qa">
            {[
              "Has the proposer been declined or had cover refused in the last 5 years?",
              "Any motoring convictions in the last 3 years?",
              "Any vehicle modifications outside the manufacturer specification?",
              "Will the vehicle be used for hire or reward?",
            ].map((q, i) => (
              <div className="ssk-qa-row" key={i}>
                <div className="ssk-qa-row__q">{q}</div>
                <div className="ssk-qa-row__toggle">
                  <button className={i === 1 ? "ssk-pill ssk-pill--on" : "ssk-pill"}>Yes</button>
                  <button className={i !== 1 ? "ssk-pill ssk-pill--on" : "ssk-pill"}>No</button>
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
};
window.NewQuote = NewQuote;
