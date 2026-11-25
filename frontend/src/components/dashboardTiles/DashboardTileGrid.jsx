import { useCallback, useEffect, useMemo, useRef, useState } from "react";

const MIN_W_PCT = 18;
const MIN_H_PX = 140;

function loadLayout(storageKey, defaultTiles) {
  try {
    const raw = localStorage.getItem(storageKey);
    if (!raw) return defaultTiles;
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed) || parsed.length === 0) return defaultTiles;
    // Migration (2026-11-25): a saved layout from before Overview Stats was pulled out of
    // the grid may still have a "stats" tile in it -- drop it rather than let it fall
    // through to the chart renderer, which doesn't know that kind.
    const migrated = parsed.filter((t) => t.kind !== "stats");
    return migrated.length > 0 ? migrated : defaultTiles;
  } catch {
    return defaultTiles;
  }
}

// Free-form, drag-and-resize tile grid for the Dashboard (2026-11-25 feature request:
// "Create moveable tiles for Dashboard including one for Map. Allow user to be able to
// resize each tile and place it as it wants to and save the layout"). Deliberately built
// without pulling in a grid-layout library -- every tile just carries {x, w} as PERCENT of
// the container's width (so the layout still makes sense at a different window size) and
// {y, h} as pixels (vertical scroll is free, so pixels are fine there). No collision
// detection -- tiles are free to overlap, same as dragging windows on a desktop; the user
// asked to place them "as it wants to", not for an auto-packing layout engine.
export default function DashboardTileGrid({ storageKey, defaultTiles, renderBody, titleFor }) {
  const containerRef = useRef(null);
  const [tiles, setTiles] = useState(() => loadLayout(storageKey, defaultTiles));
  const [saved, setSaved] = useState(true);
  const dragRef = useRef(null); // { id, mode: 'move'|'resize', startX, startY, startTile, containerWidth }

  // A different login (admin vs. a tenant) has its own storageKey -- reload (don't keep
  // showing the previous login's tiles) if that key changes under us.
  useEffect(() => {
    setTiles(loadLayout(storageKey, defaultTiles));
    setSaved(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [storageKey]);

  const updateTile = useCallback((id, patch) => {
    setTiles((prev) => prev.map((t) => (t.id === id ? { ...t, ...patch } : t)));
    setSaved(false);
  }, []);

  const removeTile = useCallback((id) => {
    setTiles((prev) => prev.filter((t) => t.id !== id));
    setSaved(false);
  }, []);

  const addChartTile = useCallback(() => {
    setTiles((prev) => {
      const maxBottom = prev.reduce((m, t) => Math.max(m, t.y + t.h), 0);
      return [
        ...prev,
        {
          id: `chart-${Date.now()}`,
          kind: "chart",
          x: 0, y: maxBottom + 16, w: 32, h: 280,
          groupBy: "industry", chartType: "pie",
        },
      ];
    });
    setSaved(false);
  }, []);

  const saveLayout = useCallback(() => {
    try {
      localStorage.setItem(storageKey, JSON.stringify(tiles));
      setSaved(true);
    } catch {
      // localStorage unavailable (private window, quota) -- nothing more to do here, the
      // layout just won't survive a reload this session.
    }
  }, [storageKey, tiles]);

  const resetLayout = useCallback(() => {
    setTiles(defaultTiles);
    setSaved(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [defaultTiles]);

  const onHeaderMouseDown = (tile) => (e) => {
    if (e.target.closest("button, select, input, a")) return; // don't start a drag from controls
    e.preventDefault();
    dragRef.current = {
      id: tile.id, mode: "move", startX: e.clientX, startY: e.clientY,
      startTile: { ...tile }, containerWidth: containerRef.current?.offsetWidth || 1000,
    };
  };

  const onResizeMouseDown = (tile) => (e) => {
    e.preventDefault();
    e.stopPropagation();
    dragRef.current = {
      id: tile.id, mode: "resize", startX: e.clientX, startY: e.clientY,
      startTile: { ...tile }, containerWidth: containerRef.current?.offsetWidth || 1000,
    };
  };

  useEffect(() => {
    function onMouseMove(e) {
      const drag = dragRef.current;
      if (!drag) return;
      const dxPx = e.clientX - drag.startX;
      const dyPx = e.clientY - drag.startY;
      const dxPct = (dxPx / drag.containerWidth) * 100;
      if (drag.mode === "move") {
        const x = Math.max(0, Math.min(100 - MIN_W_PCT, drag.startTile.x + dxPct));
        const y = Math.max(0, drag.startTile.y + dyPx);
        updateTile(drag.id, { x, y });
      } else {
        const w = Math.max(MIN_W_PCT, Math.min(100 - drag.startTile.x, drag.startTile.w + dxPct));
        const h = Math.max(MIN_H_PX, drag.startTile.h + dyPx);
        updateTile(drag.id, { w, h });
      }
    }
    function onMouseUp() {
      dragRef.current = null;
    }
    window.addEventListener("mousemove", onMouseMove);
    window.addEventListener("mouseup", onMouseUp);
    return () => {
      window.removeEventListener("mousemove", onMouseMove);
      window.removeEventListener("mouseup", onMouseUp);
    };
  }, [updateTile]);

  const containerHeight = useMemo(() => Math.max(400, ...tiles.map((t) => t.y + t.h + 24)), [tiles]);

  return (
    <div>
      <div style={{ display: "flex", gap: 8, marginBottom: 10, alignItems: "center" }}>
        <button className="btn" onClick={addChartTile}>+ Add breakdown tile</button>
        <button className="btn" onClick={saveLayout} disabled={saved}>
          {saved ? "Layout saved" : "Save layout"}
        </button>
        <button className="btn" onClick={resetLayout}>Reset to default layout</button>
        <span style={{ fontSize: 11, color: "#9ca3af" }}>Drag a tile's header to move it, drag its bottom-right corner to resize.</span>
      </div>
      <div ref={containerRef} style={{ position: "relative", width: "100%", height: containerHeight }}>
        {tiles.map((tile) => (
          <div
            key={tile.id}
            style={{
              position: "absolute", left: `${tile.x}%`, top: tile.y, width: `${tile.w}%`, height: tile.h,
              background: "white", border: "1px solid var(--border)", borderRadius: 10,
              boxShadow: "0 1px 3px rgba(0,0,0,0.06)", display: "flex", flexDirection: "column", overflow: "hidden",
            }}
          >
            <div
              onMouseDown={onHeaderMouseDown(tile)}
              style={{
                cursor: "grab", padding: "6px 10px", borderBottom: "1px solid var(--border)",
                display: "flex", justifyContent: "space-between", alignItems: "center", background: "#fafafa",
                fontSize: 12, fontWeight: 600, userSelect: "none", flexShrink: 0,
              }}
            >
              <span>{titleFor ? titleFor(tile) : tile.title}</span>
              <button
                className="btn"
                style={{ fontSize: 10, padding: "1px 6px" }}
                onClick={() => removeTile(tile.id)}
                title="Remove this tile"
              >
                ✕
              </button>
            </div>
            <div style={{ flex: 1, minHeight: 0, padding: 10, overflow: "hidden" }}>
              {renderBody(tile, (patch) => updateTile(tile.id, patch))}
            </div>
            <div
              onMouseDown={onResizeMouseDown(tile)}
              title="Drag to resize"
              style={{
                position: "absolute", right: 0, bottom: 0, width: 16, height: 16, cursor: "nwse-resize",
                background: "linear-gradient(135deg, transparent 50%, var(--border) 50%)",
              }}
            />
          </div>
        ))}
      </div>
    </div>
  );
}
