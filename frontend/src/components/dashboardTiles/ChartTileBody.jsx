import PieChart from "./PieChart.jsx";
import BarChart from "./BarChart.jsx";
import { GROUPINGS, GROUPING_KEYS, countBy } from "./groupings.js";

export default function ChartTileBody({ tile, devices, incidents, onConfigChange, isAdmin }) {
  const groupByOptions = isAdmin ? GROUPING_KEYS : GROUPING_KEYS.filter((k) => k !== "customer_id");
  const data = countBy(tile.groupBy, devices, incidents);

  return (
    <div style={{ display: "flex", flexDirection: "column", height: "100%" }}>
      <div style={{ display: "flex", gap: 6, marginBottom: 8, flexWrap: "wrap" }}>
        <select
          value={tile.groupBy}
          onChange={(e) => onConfigChange({ groupBy: e.target.value })}
          style={{ fontSize: 11, padding: "2px 4px" }}
        >
          {groupByOptions.map((k) => (
            <option key={k} value={k}>{GROUPINGS[k].label}</option>
          ))}
        </select>
        <select
          value={tile.chartType}
          onChange={(e) => onConfigChange({ chartType: e.target.value })}
          style={{ fontSize: 11, padding: "2px 4px" }}
        >
          <option value="pie">Pie</option>
          <option value="bar">Bar</option>
        </select>
      </div>
      <div style={{ flex: 1, minHeight: 0, overflow: "auto" }}>
        {tile.chartType === "bar" ? <BarChart data={data} /> : <PieChart data={data} />}
      </div>
    </div>
  );
}
