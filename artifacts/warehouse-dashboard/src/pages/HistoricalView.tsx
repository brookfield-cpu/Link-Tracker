import { useState, useEffect, useCallback } from "react";

interface DayMetrics {
  completedOrders: number;
  avgInstoreTime: number;
  avgU2o: number;
  ppi: number;
  pat: number;
}

interface StoreHistory {
  store: string;
  clusterCode: string;
  clusterName: string;
  days: Record<string, DayMetrics | null>;
}

interface HistoryResponse {
  dates: string[];
  stores: StoreHistory[];
}

function todayIST() { return new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" }); }
function daysAgo(n: number) {
  const d = new Date();
  d.setDate(d.getDate() - n);
  return d.toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
}

function delta(curr: number | undefined, prev: number | undefined, lowerIsBetter = false): { arrow: string; cls: string } | null {
  if (!curr || !prev || prev === 0) return null;
  const d = curr - prev;
  if (Math.abs(d) < 0.01) return { arrow: "→", cls: "lsn-hist-neutral" };
  const positive = lowerIsBetter ? d < 0 : d > 0;
  return { arrow: d > 0 ? "↑" : "↓", cls: positive ? "lsn-hist-good" : "lsn-hist-bad" };
}

function MetricCell({ value, prevValue, decimals, lowerIsBetter }: {
  value: number | undefined; prevValue?: number; decimals: number; lowerIsBetter?: boolean;
}) {
  if (!value && value !== 0) return <td className="lsn-hist-td lsn-hist-empty">—</td>;
  const d = prevValue !== undefined ? delta(value, prevValue, lowerIsBetter) : null;
  return (
    <td className="lsn-hist-td">
      <span className="lsn-hist-value">{value.toFixed(decimals)}</span>
      {d && <span className={`lsn-hist-delta ${d.cls}`}>{d.arrow}</span>}
    </td>
  );
}

const CLUSTER_COLORS: Record<string, string> = {
  HEM: "#22c55e", KUS: "#60a5fa", MUM: "#a855f7", DEL: "#06b6d4", BLR: "#10b981",
};

const CLUSTER_LABELS: Record<string, string> = {
  HEM: "Hemanth's", KUS: "Kushal's", MUM: "Mumbai", DEL: "Delhi", BLR: "Bangalore",
};

export default function HistoricalView() {
  const [dateFrom, setDateFrom] = useState(() => daysAgo(1));
  const [dateTo,   setDateTo]   = useState(todayIST);
  const [data, setData]         = useState<HistoryResponse | null>(null);
  const [loading, setLoading]   = useState(false);
  const [error, setError]       = useState<string | null>(null);
  const [metric, setMetric]     = useState<"instoreTime" | "orders" | "u2o" | "ppi">("instoreTime");
  const [clusterFilter, setClusterFilter] = useState<string | null>(null);

  const fetchData = useCallback(async (from: string, to: string) => {
    setLoading(true); setError(null);
    try {
      const params = new URLSearchParams({ dateFrom: from, dateTo: to });
      const res = await fetch(`/api/dashboard/history?${params}`);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const json: HistoryResponse = await res.json();
      setData(json);
    } catch (e) {
      setError(String(e));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { fetchData(dateFrom, dateTo); }, [dateFrom, dateTo]);

  const dates = data?.dates ?? [];
  let stores = data?.stores ?? [];
  if (clusterFilter) stores = stores.filter(s => s.clusterCode === clusterFilter);

  const metricConfig = {
    instoreTime: { label: "Avg Instore Time",    key: "avgInstoreTime" as const, decimals: 2, lowerIsBetter: true  },
    orders:      { label: "Completed Orders",    key: "completedOrders" as const, decimals: 0, lowerIsBetter: false },
    u2o:         { label: "Avg U2O",             key: "avgU2o" as const,         decimals: 2, lowerIsBetter: false },
    ppi:         { label: "PPI (sec/item)",      key: "ppi" as const,            decimals: 2, lowerIsBetter: true  },
  };
  const mc = metricConfig[metric];

  // Quick range helper
  function setRange(days: number) {
    setDateTo(todayIST());
    setDateFrom(daysAgo(days - 1));
  }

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
        <div className="lsn-header-title">📅 Historical Performance Dashboard</div>
        <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
          <button className="lsn-btn-refresh" onClick={() => fetchData(dateFrom, dateTo)} disabled={loading}>
            {loading ? "⏳" : "↻"} {loading ? "Loading…" : "Refresh"}
          </button>
        </div>
      </header>
      <div style={{ height: 3, background: "linear-gradient(90deg,var(--d-accent),var(--d-accent2))", width: "100%" }} />

      <main style={{ padding: "20px 24px 32px", maxWidth: 1800, margin: "0 auto" }}>

        {/* ── Filters ── */}
        <div className="lsn-hourly-filters">
          <div className="lsn-hourly-filter-group">
            <label className="lsn-hourly-filter-label">DATE FROM</label>
            <input type="date" className="lsn-hourly-date-input" value={dateFrom}
              max={dateTo} onChange={e => setDateFrom(e.target.value)} />
          </div>
          <div className="lsn-hourly-filter-group">
            <label className="lsn-hourly-filter-label">DATE TO</label>
            <input type="date" className="lsn-hourly-date-input" value={dateTo}
              max={todayIST()} onChange={e => setDateTo(e.target.value)} />
          </div>

          <div className="lsn-hourly-filter-group">
            <label className="lsn-hourly-filter-label">QUICK RANGE</label>
            <div style={{ display: "flex", gap: 6 }}>
              {[["Today",1],["Yesterday",2],["3 days",3],["7 days",7]].map(([label, n]) => (
                <button key={label as string}
                  className={`lsn-btn-cluster${dateFrom===daysAgo(Number(n)-1)&&dateTo===todayIST()?" active":""}`}
                  style={{ padding:"5px 12px", fontSize:12 }}
                  onClick={() => setRange(Number(n))}>{label}</button>
              ))}
            </div>
          </div>

          <div className="lsn-hourly-filter-group">
            <label className="lsn-hourly-filter-label">METRIC</label>
            <select className="lsn-hourly-select" value={metric}
              onChange={e => setMetric(e.target.value as typeof metric)}>
              {Object.entries(metricConfig).map(([k, v]) => (
                <option key={k} value={k}>{v.label}</option>
              ))}
            </select>
          </div>

          <div className="lsn-hourly-filter-group">
            <label className="lsn-hourly-filter-label">CLUSTER</label>
            <div style={{ display:"flex", gap:6, flexWrap:"wrap" }}>
              <button className={`lsn-btn-cluster${!clusterFilter?" active":""}`}
                style={{ padding:"5px 12px", fontSize:12 }}
                onClick={() => setClusterFilter(null)}>All</button>
              {["HEM","KUS","MUM","DEL","BLR"].map(c => (
                <button key={c}
                  className={`lsn-btn-cluster${clusterFilter===c?" active":""}`}
                  style={{ padding:"5px 12px", fontSize:12, color: CLUSTER_COLORS[c] }}
                  onClick={() => setClusterFilter(f => f===c ? null : c)}>
                  {CLUSTER_LABELS[c]}
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* ── Legend ── */}
        <div className="lsn-hourly-legend" style={{ marginBottom: 16 }}>
          <span className="lsn-hourly-legend-title">Delta vs previous day:</span>
          <span className="lsn-hist-good" style={{ fontWeight:700 }}>↑ Improvement</span>
          <span style={{ margin:"0 4px" }}>·</span>
          <span className="lsn-hist-bad"  style={{ fontWeight:700 }}>↓ Decline</span>
          <span style={{ margin:"0 4px" }}>·</span>
          <span className="lsn-hist-neutral" style={{ fontWeight:700 }}>→ No change</span>
          <span style={{ margin:"0 12px", color:"var(--d-border-hi)" }}>│</span>
          <span className="lsn-hourly-legend-title">Showing: <strong style={{ color:"var(--d-accent)" }}>{mc.label}</strong></span>
          {mc.lowerIsBetter && <span style={{ fontSize:11, color:"var(--d-text-muted)", marginLeft:6 }}>(lower = better)</span>}
        </div>

        {error && <div style={{ color:"var(--d-red)", padding:20 }}>Error: {error}</div>}

        {!error && (
          <div className="lsn-table-section">
            <div className="lsn-table-header">
              <div className="lsn-table-title-wrap">
                <span className="lsn-table-title">Store Rankings — {mc.label}</span>
                {stores.length > 0 && <span className="lsn-row-count-badge">{stores.length} stores</span>}
              </div>
              {loading && <span style={{ fontSize:12, color:"var(--d-text-muted)" }}>⏳ Loading historical data…</span>}
            </div>

            <div className="lsn-table-wrap">
              <table style={{ width:"100%", borderCollapse:"collapse", fontSize:14 }}>
                <thead>
                  <tr style={{ background:"var(--d-surface2)", borderBottom:"1px solid var(--d-border-hi)" }}>
                    <th className="lsn-hist-th" style={{ width:50 }}>RANK</th>
                    <th className="lsn-hist-th">STORE</th>
                    <th className="lsn-hist-th">CLUSTER</th>
                    {dates.map(d => (
                      <th key={d} className="lsn-hist-th" style={{ textAlign:"center" }}>
                        {d}<br/>
                        <span style={{ fontSize:10, fontWeight:400, opacity:0.6 }}>
                          {d === todayIST() ? "today" : d === daysAgo(1) ? "yesterday" : ""}
                        </span>
                      </th>
                    ))}
                    <th className="lsn-hist-th" style={{ textAlign:"center" }}>TREND</th>
                  </tr>
                </thead>
                <tbody>
                  {stores.length === 0 && !loading && (
                    <tr><td colSpan={4+dates.length} style={{ textAlign:"center", padding:"48px 20px", color:"var(--d-text-dim)" }}>
                      No data available. Historical data is fetched in the background — please wait a moment and refresh.
                    </td></tr>
                  )}
                  {stores
                    .slice()
                    .sort((a, b) => {
                      const aLast = [...dates].reverse().find(d => a.days[d])?.[0];
                      const bLast = [...dates].reverse().find(d => b.days[d])?.[0];
                      const av = aLast ? (a.days[aLast]?.[mc.key] ?? Infinity) : Infinity;
                      const bv = bLast ? (b.days[bLast]?.[mc.key] ?? Infinity) : Infinity;
                      return mc.lowerIsBetter ? (av as number) - (bv as number) : (bv as number) - (av as number);
                    })
                    .map((store, si) => {
                      // Compute trend: best day → worst day change
                      const vals = dates.map(d => store.days[d]?.[mc.key]).filter((v): v is number => v !== null && v !== undefined);
                      const firstVal = vals[0];
                      const lastVal  = vals[vals.length - 1];
                      let trend = "—";
                      let trendCls = "";
                      if (firstVal !== undefined && lastVal !== undefined && firstVal !== lastVal) {
                        const improved = mc.lowerIsBetter ? lastVal < firstVal : lastVal > firstVal;
                        const pct = Math.abs(((lastVal - firstVal) / firstVal) * 100).toFixed(1);
                        trend = `${lastVal > firstVal ? "↑" : "↓"} ${pct}%`;
                        trendCls = improved ? "lsn-hist-good" : "lsn-hist-bad";
                      }

                      return (
                        <tr key={store.store} style={{ borderTop:"1px solid var(--d-border)" }}
                          className={si % 2 === 0 ? "lsn-hourly-row-even" : ""}>
                          <td className="lsn-hist-td" style={{ textAlign:"center", fontWeight:700, color:"var(--d-text-muted)", fontSize:13 }}>
                            {si+1}
                          </td>
                          <td className="lsn-hist-td" style={{ fontWeight:700, fontSize:15 }}>{store.store}</td>
                          <td className="lsn-hist-td">
                            <span style={{ color: CLUSTER_COLORS[store.clusterCode] ?? "var(--d-text-muted)", fontWeight:600, fontSize:12 }}>
                              ● {CLUSTER_LABELS[store.clusterCode] ?? store.clusterCode}
                            </span>
                          </td>
                          {dates.map((d, di) => {
                            const dayData  = store.days[d];
                            const prevData = di > 0 ? store.days[dates[di-1]] : undefined;
                            return (
                              <MetricCell key={d}
                                value={dayData?.[mc.key]}
                                prevValue={prevData?.[mc.key]}
                                decimals={mc.decimals}
                                lowerIsBetter={mc.lowerIsBetter} />
                            );
                          })}
                          <td className="lsn-hist-td" style={{ textAlign:"center", fontWeight:700, fontSize:13 }}>
                            <span className={trendCls}>{trend}</span>
                          </td>
                        </tr>
                      );
                    })}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </main>

      <footer className="lsn-footer">Amazon LSN · Warehouse Ops · Historical View · Data via Retool</footer>
    </div>
  );
}
