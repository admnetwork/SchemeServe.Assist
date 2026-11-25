// Sidebar — 300px expanded, collapsible to ~72px. Active item is purple.
const NAV = [
  { id: "dashboard",  label: "Dashboard",  icon: "gauge-high" },
  { id: "policies",   label: "Policies",   icon: "file-lines", badge: 24 },
  { id: "clients",    label: "Clients",    icon: "user-group" },
  { id: "accounting", label: "Accounting", icon: "coins" },
  { id: "documents",  label: "Documents",  icon: "folder-open" },
  { id: "bordereaux", label: "Bordereaux", icon: "table-list" },
  { id: "reports",    label: "Reports",    icon: "chart-line" },
  { id: "settings",   label: "Settings",   icon: "gear" },
];

const Sidebar = ({ route, onNavigate, collapsed, onToggle }) => {
  return (
    <aside className={`ssk-sidebar ${collapsed ? "ssk-sidebar--collapsed" : ""}`}>
      <nav className="ssk-sidebar__nav">
        {NAV.map((item) => (
          <button
            key={item.id}
            className={`ssk-nav-item ${route === item.id ? "ssk-nav-item--active" : ""}`}
            onClick={() => onNavigate(item.id)}
          >
            <i className={`fa-light fa-${item.icon}`}></i>
            <span className="ssk-nav-item__label">{item.label}</span>
            {item.badge && !collapsed && (
              <span className="ssk-nav-item__badge">{item.badge}</span>
            )}
          </button>
        ))}
      </nav>
      <div className="ssk-sidebar__footer">
        <button className="ssk-nav-item">
          <i className="fa-light fa-circle-question"></i>
          <span className="ssk-nav-item__label">Help centre</span>
        </button>
        <button className="ssk-nav-item" onClick={onToggle}>
          <i className={`fa-light fa-angle-${collapsed ? "right" : "left"}`}></i>
          <span className="ssk-nav-item__label">Collapse menu</span>
        </button>
      </div>
    </aside>
  );
};
window.Sidebar = Sidebar;
