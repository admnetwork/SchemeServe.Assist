// DataTable — generic table with hover, selected row, and optional row click.
// Columns: [{ key, header, render?, align?, mono?, width? }]
const DataTable = ({ columns, rows, getId, selectedId, onRowClick }) => (
  <div className="ssk-table">
    <table>
      <thead>
        <tr>
          {columns.map((c, i) => (
            <th key={i} style={{ textAlign: c.align || "left", width: c.width }}>
              {c.header}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {rows.map((row) => {
          const id = getId ? getId(row) : row.id;
          return (
            <tr
              key={id}
              className={`${selectedId === id ? "ssk-table__row--selected" : ""} ${onRowClick ? "ssk-table__row--clickable" : ""}`}
              onClick={onRowClick ? () => onRowClick(row) : undefined}
            >
              {columns.map((c, i) => {
                const v = c.render ? c.render(row) : row[c.key];
                return (
                  <td
                    key={i}
                    style={{ textAlign: c.align || "left", fontFamily: c.mono ? "var(--ss-font-mono)" : undefined, fontWeight: c.mono ? 700 : undefined }}
                  >
                    {v}
                  </td>
                );
              })}
            </tr>
          );
        })}
      </tbody>
    </table>
  </div>
);
window.DataTable = DataTable;
