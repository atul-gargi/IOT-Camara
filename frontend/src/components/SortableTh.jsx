// One header cell: click the label to sort by this column, type in the small box below it
// to filter by this column -- the per-column replacement for the old dropdown FilterBar on
// table pages (2026-11-24). `sortKeyName` is omitted for columns with nothing sensible to
// sort/filter by (e.g. a "View"/"Action" buttons column).
export default function SortableTh({ label, sortKeyName, table, filterPlaceholder, title }) {
  const active = table.sortKey === sortKeyName;
  return (
    <th title={title} style={{ verticalAlign: "bottom" }}>
      <div
        onClick={sortKeyName ? () => table.toggleSort(sortKeyName) : undefined}
        style={{ cursor: sortKeyName ? "pointer" : "default", userSelect: "none", whiteSpace: "nowrap" }}
      >
        {label}
        {sortKeyName && (
          <span style={{ color: active ? "var(--accent)" : "#c0c4cb", marginLeft: 3 }}>
            {active ? (table.sortDir === "asc" ? "▲" : "▼") : "⇅"}
          </span>
        )}
      </div>
      {sortKeyName && (
        <input
          type="text"
          value={table.columnFilters[sortKeyName] || ""}
          onChange={(e) => table.setColumnFilter(sortKeyName, e.target.value)}
          onClick={(e) => e.stopPropagation()}
          placeholder={filterPlaceholder || "Filter…"}
          style={{
            marginTop: 4, width: "100%", maxWidth: 120, fontSize: 11, fontWeight: 400,
            padding: "2px 4px", border: "1px solid var(--border)", borderRadius: 4,
          }}
        />
      )}
    </th>
  );
}
