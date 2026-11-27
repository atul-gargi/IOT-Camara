import { useMemo, useState } from "react";

// Shared sort/per-column-filter state for every data table in the app (2026-11-24 feature
// request: "columns should be sortable and search should be available from column header
// itself" -- replaces the old dropdown-based FilterBar on table pages, which duplicated the
// same "all/one value" filtering a column header can do itself). `accessors` lets a column
// key map to a derived value (e.g. "priority" reading a computed field, not a raw row prop)
// instead of always doing `row[key]`.
export function useTable(rows, { accessors, exactColumns } = {}) {
  const [sortKey, setSortKey] = useState(null);
  const [sortDir, setSortDir] = useState("asc");
  const [columnFilters, setColumnFilters] = useState({});

  function toggleSort(key) {
    if (sortKey === key) {
      setSortDir((d) => (d === "asc" ? "desc" : "asc"));
    } else {
      setSortKey(key);
      setSortDir("asc");
    }
  }

  function setColumnFilter(key, value) {
    setColumnFilters((f) => ({ ...f, [key]: value }));
  }

  const activeColumnFilterCount = Object.values(columnFilters).filter(Boolean).length;

  function clearColumnFilters() {
    setColumnFilters({});
  }

  const sortedFiltered = useMemo(() => {
    let out = rows;
    for (const [key, value] of Object.entries(columnFilters)) {
      if (!value) continue;
      const lower = value.toLowerCase();
      const accessor = accessors?.[key] || ((r) => r[key]);
      // Dropdown columns (fixed-value-set, e.g. Status/Vendor/Type/Mobility/Criticality)
      // filter by EXACT match -- a substring "includes" match would wrongly also show rows
      // whose value merely contains the selected option as a prefix/substring (e.g.
      // selecting the plain "Flagged -- location/identity mismatch" status would otherwise
      // also match its "... (correlated outage)" variant). Free-text columns keep the
      // original substring search.
      if (exactColumns?.includes(key)) {
        out = out.filter((r) => String(accessor(r) ?? "").toLowerCase() === lower);
      } else {
        out = out.filter((r) => String(accessor(r) ?? "").toLowerCase().includes(lower));
      }
    }
    if (sortKey) {
      const accessor = accessors?.[sortKey] || ((r) => r[sortKey]);
      out = [...out].sort((a, b) => {
        const av = accessor(a);
        const bv = accessor(b);
        if (av == null && bv == null) return 0;
        if (av == null) return 1;
        if (bv == null) return -1;
        if (typeof av === "number" && typeof bv === "number") return av - bv;
        return String(av).localeCompare(String(bv));
      });
      if (sortDir === "desc") out.reverse();
    }
    return out;
  }, [rows, columnFilters, sortKey, sortDir, accessors, exactColumns]);

  return {
    rows: sortedFiltered,
    sortKey,
    sortDir,
    toggleSort,
    columnFilters,
    setColumnFilter,
    clearColumnFilters,
    activeColumnFilterCount,
  };
}
