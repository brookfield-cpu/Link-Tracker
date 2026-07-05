import { useState, useEffect, useCallback } from "react";

const HOURS = [6,7,8,9,10,11,12,13,14,15,16,17,18,19,20,21,22,23];

function fmtHour(h: number) { return String(h).padStart(2,"0") + ":00"; }

interface HourSlot { instoreTime: number | null; orders: number; units: number; u2o: number; }
interface StoreHourly { store: string; area: string; clusterCode: string; date: string; hours: Record<number, HourSlot>; }
interface HourlyResponse { date: string; stores: StoreHourly[]; }

// Color thresholds for Instore Time (green ≤2.5, yellow 2.5-2.8, red >2.8)
function instoreColor(v: number | null): { bg: string; color: string } {
  if (v === null || v === 0) return { bg: "transparent", color: "var(--d-text-dim)" };
  if (v <= 2.5) return { bg: "rgba(34,197,94,0.85)",  color: "#000" };
  if (v <= 2.8) return { bg: "rgba(245,158,11,0.9)",  color: "#000" };
  return            { bg: "rgba(239,68,68,0.9)",   color: "#fff" };
}

// Relative heat for a row of numbers (low=green, high=red)
function relColor(v: number, min: number, max: number): { bg: string; color: string } {
  if (v === 0 || min === max) return { bg: "transparent", color: "var(--d-text-dim)" };
  const pct = Math.max(0, Math.min(1, (v - min) / (max - min)));
  const r = Math.round(76  + pct * (244 - 76));
  const g = Math.round(175 + pct * (67  - 175));
  const b = Math.round(80  + pct * (54  - 80));
  return { bg: `rgba(${r},${g},${b},0.82)`, color: pct > 0.55 ? "#fff" : "#000" };
}

const METRICS = [
  { key: "instoreTime" as const, label: "a. Instore Time" },
  { key: "orders"     as const, label: "b. Orders"       },
  { key: "units"      as const, label: "c. Total Units"  },
  { key: "u2o"        as const, label: "d. U2O"          },
];

function todayIST() { return new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" }); }

const ALL_STORES_OPTION = "All";

export default function HourlyView() {
  const [date, setDate]       = useState(todayIST);
  const [storeFilter, setStoreFilter] = useState(ALL_STORES_OPTION);
  const [data, setData]       = useState<HourlyResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError]     = useState<string | null>(null);
  const [availStores, setAvailStores] = useState<string[]>([]);

  const fetchData = useCallback(async (d: string, sf: string) => {
    setLoading(true); setError(null);
    try {
      const params = new URLSearchParams({ date: d });
      if (sf && sf !== ALL_STORES_OPTION) params.set("stores", sf);
      const res = await fetch(`/api/dashboard/hourly?${params}`);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const json: HourlyResponse = await res.json();
      setData(json);
      if (json.stores.length > 0 && availStores.length === 0) {
        setAvailStores(json.stores.map(s => s.store).sort());
      }
    } catch (e) {
      setError(String(e));
    } finally {
      setLoading(false);
    }
  }, [availStores.length]);

  useEffect(() => { fetchData(date, storeFilter); }, [date, storeFilter]);

  // Refresh available stores when date changes (fetch All to get store list)
  useEffect(() => {
    fetch(`/api/dashboard/hourly?date=${date}`)
      .then(r => r.json())
      .then((j: HourlyResponse) => setAvailStores(j.stores.map(s => s.store).sort()))
      .catch(() => {});
  }, [date]);

  const stores = data?.stores ?? [];

  // Compute range for each metric across all stores + hours (for relative coloring)
  const allVals: Record<string, number[]> = { orders: [], units: [], u2o: [] };
  stores.forEach(s => Object.values(s.hours).forEach(h => {
    if (h.orders > 0) allVals.orders.push(h.orders);
    if (h.units  > 0) allVals.units.push(h.units);
    if (h.u2o    > 0) allVals.u2o.push(h.u2o);
  }));
  const ranges: Record<string, [number,number]> = {
    orders: [Math.min(...(allVals.orders.length ? allVals.orders : [0])), Math.max(...(allVals.orders.length ? allVals.orders : [0]))],
    units:  [Math.min(...(allVals.units.length  ? allVals.units  : [0])), Math.max(...(allVals.units.length  ? allVals.units  : [0]))],
    u2o:    [Math.min(...(allVals.u2o.length    ? allVals.u2o    : [0])), Math.max(...(allVals.u2o.length    ? allVals.u2o    : [0]))],
  };

  return (
    <div className="lsn-root">
      {/* Header */}
      <header className="lsn-header">
        <div className="lsn-brand">
          <div className="lsn-logo">az</div>
          <div>
            <div className="lsn-brand-name">amazon<span style={{ color: "var(--d-accent)" }}>LSN</span></div>
            <div className="lsn-brand-sub">WAREHOUSE OPS</div>
          </div>
        </div>
        <div className="lsn-header-title">⏰ Hourly Breakdown Dashboard</div>
        <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
          <button className="lsn-btn-refresh" onClick={() => fetchData(date, storeFilter)} disabled={loading}>
            {loading ? "⏳" : "↻"} {loading ? "Loading…" : "Refresh"}
          </button>
        </div>
      </header>

      {/* Orange bar */}
      <div style={{ height: 3, background: "linear-gradient(90deg,var(--d-accent),var(--d-accent2))", width: "100%" }} />

      <main style={{ padding: "20px 24px 32px", maxWidth: 1800, margin: "0 auto" }}>

        {/* ── Filters ── */}
        <div className="lsn-hourly-filters">
          <div className="lsn-hourly-filter-group">
            <label className="lsn-hourly-filter-label">DATE</label>
            <input type="date" className="lsn-hourly-date-input" value={date}
              onChange={e => setDate(e.target.value)} max={todayIST()} />
          </div>

          <div className="lsn-hourly-filter-group">
            <label className="lsn-hourly-filter-label">QUICK RANGE</label>
            <div style={{ display: "flex", gap: 6 }}>
              {["Today","Yesterday"].map(label => {
                const d = label === "Today" ? todayIST() : (() => { const x=new Date(); x.setDate(x.getDate()-1); return x.toLocaleDateString("en-CA",{timeZone:"Asia/Kolkata"}); })();
                return (
                  <button key={label}
                    className={`lsn-btn-cluster${date===d?" active":""}`}
                    style={{ padding: "5px 14px", fontSize: 12 }}
                    onClick={() => setDate(d)}>{label}</button>
                );
              })}
            </div>
          </div>

          <div className="lsn-hourly-filter-group">
            <label className="lsn-hourly-filter-label">CLIENT CODE</label>
            <select className="lsn-hourly-select" value={storeFilter}
              onChange={e => setStoreFilter(e.target.value)}>
              <option value={ALL_STORES_OPTION}>All stores</option>
              {availStores.map(s => <option key={s} value={s}>{s}</option>)}
            </select>
          </div>

          <div style={{ marginLeft: "auto", display: "flex", alignItems: "center", gap: 8, color: "var(--d-text-muted)", fontSize: 12 }}>
            {stores.length > 0 && <span>{stores.length} store{stores.length!==1?"s":""} · {data?.date}</span>}
          </div>
        </div>

        {/* ── Legend ── */}
        <div className="lsn-hourly-legend">
          <span className="lsn-hourly-legend-title">Instore Time</span>
          <span className="lsn-hourly-legend-chip" style={{ background:"rgba(34,197,94,0.85)", color:"#000" }}>≤ 2.5</span>
          <span className="lsn-hourly-legend-chip" style={{ background:"rgba(245,158,11,0.9)", color:"#000" }}>2.5–2.8</span>
          <span className="lsn-hourly-legend-chip" style={{ background:"rgba(239,68,68,0.9)",  color:"#fff" }}>&gt; 2.8</span>
          <span style={{ margin: "0 12px", color:"var(--d-border-hi)" }}>│</span>
          <span className="lsn-hourly-legend-title">Orders / Units / U2O</span>
          <span className="lsn-hourly-legend-chip" style={{ background:"rgba(76,175,80,0.82)", color:"#000" }}>low</span>
          <span className="lsn-hourly-legend-chip" style={{ background:"rgba(160,121,67,0.82)", color:"#fff" }}>mid</span>
          <span className="lsn-hourly-legend-chip" style={{ background:"rgba(244,67,54,0.82)",  color:"#fff" }}>high</span>
        </div>

        {/* ── Table ── */}
        {error && <div style={{ color:"var(--d-red)", padding:20 }}>Error: {error}</div>}

        {!error && (
          <div className="lsn-table-section" style={{ overflow: "hidden" }}>
            <div className="lsn-table-wrap" style={{ overflowX: "auto" }}>
              <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13 }}>
                <thead>
                  <tr>
                    {["CLIENT","AREA","DATE","METRIC"].map(h => (
                      <th key={h} className="lsn-hourly-th lsn-hourly-th-fixed">{h}</th>
                    ))}
                    {HOURS.map(h => (
                      <th key={h} className="lsn-hourly-th">{fmtHour(h)}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {stores.length === 0 && !loading && (
                    <tr><td colSpan={4 + HOURS.length} style={{ textAlign:"center", padding:"48px 20px", color:"var(--d-text-dim)" }}>
                      {loading ? "Loading…" : "No data for this date. Try clicking Refresh."}
                    </td></tr>
                  )}
                  {stores.map((store, si) =>
                    METRICS.map((metric, mi) => {
                      const isFirst = mi === 0;
                      const isLast  = mi === METRICS.length - 1;
                      const rowStyle: React.CSSProperties = {
                        borderTop: isFirst ? "1px solid var(--d-border-hi)" : "1px solid rgba(255,255,255,0.04)",
                        borderBottom: isLast ? "1px solid var(--d-border-hi)" : "none",
                      };

                      return (
                        <tr key={`${store.store}-${metric.key}`} style={rowStyle}
                          className={si % 2 === 0 ? "lsn-hourly-row-even" : ""}>
                          {/* Fixed columns */}
                          <td className="lsn-hourly-td lsn-hourly-td-fixed" style={{ fontWeight: 700, fontSize: 14, color: isFirst ? "var(--d-text)" : "transparent" }}>
                            {isFirst ? store.store : ""}
                          </td>
                          <td className="lsn-hourly-td lsn-hourly-td-fixed" style={{ color: isFirst ? "var(--d-text-muted)" : "transparent", fontSize: 12 }}>
                            {isFirst ? store.area : ""}
                          </td>
                          <td className="lsn-hourly-td lsn-hourly-td-fixed" style={{ color: isFirst ? "var(--d-text-muted)" : "transparent", fontSize: 12 }}>
                            {isFirst ? store.date : ""}
                          </td>
                          <td className="lsn-hourly-td" style={{ color:"var(--d-text-muted)", fontSize:12, paddingRight:16, whiteSpace:"nowrap" }}>
                            {metric.label}
                          </td>

                          {/* Hour columns */}
                          {HOURS.map(h => {
                            const slot = store.hours[h];
                            if (!slot) {
                              return <td key={h} className="lsn-hourly-td lsn-hourly-cell-empty">—</td>;
                            }

                            const val = metric.key === "instoreTime" ? slot.instoreTime
                              : metric.key === "orders" ? slot.orders
                              : metric.key === "units"  ? slot.units
                              : slot.u2o;

                            if (val === null || val === 0) {
                              return <td key={h} className="lsn-hourly-td lsn-hourly-cell-empty">0.00</td>;
                            }

                            let style: React.CSSProperties;
                            let display: string;

                            if (metric.key === "instoreTime") {
                              const { bg, color } = instoreColor(val as number);
                              style = { background: bg, color, borderRadius: 6, textAlign:"center", fontWeight:700, padding:"3px 8px", display:"inline-block", minWidth:48 };
                              display = (val as number).toFixed(2);
                            } else if (metric.key === "u2o") {
                              style = { color:"var(--d-text)", display:"inline-block", minWidth:40 };
                              display = (val as number).toFixed(2);
                            } else {
                              const { bg, color } = relColor(val as number, ranges[metric.key][0], ranges[metric.key][1]);
                              style = { background: bg, color, borderRadius: 6, textAlign:"center", fontWeight:700, padding:"3px 8px", display:"inline-block", minWidth:48 };
                              display = String(Math.round(val as number));
                            }

                            return (
                              <td key={h} className="lsn-hourly-td" style={{ textAlign:"center" }}>
                                <span style={style}>{display}</span>
                              </td>
                            );
                          })}
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </main>

      <footer className="lsn-footer">Amazon LSN · Warehouse Ops · Hourly View · Data via Retool</footer>
    </div>
  );
}
