// PageHeader — breadcrumb / page title row + right-side actions.
const PageHeader = ({ breadcrumbs = [], title, subtitle, actions }) => (
  <div className="ssk-pageheader">
    <div className="ssk-pageheader__title-block">
      {breadcrumbs.length > 0 && (
        <div className="ssk-breadcrumbs">
          {breadcrumbs.map((b, i) => (
            <React.Fragment key={i}>
              {i > 0 && <i className="fa-light fa-angle-right ssk-breadcrumbs__sep"></i>}
              <span className={`ssk-breadcrumbs__item ${i === breadcrumbs.length - 1 ? "ssk-breadcrumbs__item--current" : ""}`}>
                {b}
              </span>
            </React.Fragment>
          ))}
        </div>
      )}
      <h1 className="ssk-pageheader__title">{title}</h1>
      {subtitle && <div className="ssk-pageheader__subtitle">{subtitle}</div>}
    </div>
    {actions && <div className="ssk-pageheader__actions">{actions}</div>}
  </div>
);
window.PageHeader = PageHeader;
