// Shared filter-row control (2026-11-21) -- used on Dashboard/Action Register/Diagnostics/
// Device Register/Audit Log so each page doesn't reinvent its own filter markup. Purely
// client-side filtering: fine at the current ~100-device, low-thousands-of-incidents
// scale this demo runs at. At a "millions of devices" scale this would need to move
// server-side (query params + pagination/indexing) instead -- see README.md's "Not yet
// done".
export function uniqueValues(items, key) {
  return [...new Set(items.map((i) => i[key]).filter((v) => v !== null && v !== undefined && v !== ""))].sort();
}

export default function FilterBar({ filters, values, onChange, search, onSearchChange, searchPlaceholder, onClear }) {
  const activeCount = Object.values(values).filter(Boolean).length + (search ? 1 : 0);
  return (
    <div style={{ display: "flex", flexWrap: "wrap", gap: 10, alignItems: "center", margin: "0 0 12px", padding: "8px 10px", background: "var(--panel)", borderRadius: 8, border: "1px solid var(--border)" }}>
      {onSearchChange && (
        <input
          type="text"
          placeholder={searchPlaceholder || "Search…"}
          value={search || ""}
          onChange={(e) => onSearchChange(e.target.value)}
          style={{ padding: "4px 8px", fontSize: 13, border: "1px solid var(--border)", borderRadius: 6, minWidth: 170 }}
        />
      )}
      {filters.map((f) => (
        <label key={f.key} style={{ fontSize: 12, color: "#6b7280", display: "flex", alignItems: "center", gap: 4 }}>
          {f.label}:
          <select
            value={values[f.key] || ""}
            onChange={(e) => onChange(f.key, e.target.value)}
            style={{ fontSize: 13, padding: "2px 4px" }}
          >
            <option value="">All</option>
            {f.options.map((opt) => (
              <option key={opt} value={opt}>{f.labelFor ? f.labelFor(opt) : opt}</option>
            ))}
          </select>
        </label>
      ))}
      {activeCount > 0 && onClear && (
        <button className="btn" style={{ fontSize: 12, padding: "2px 8px" }} onClick={onClear}>
          Clear filters ({activeCount})
        </button>
      )}
    </div>
  );
}
