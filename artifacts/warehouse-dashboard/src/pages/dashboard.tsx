import { useState, useEffect, useCallback, useMemo } from "react";
import {
  useGetDashboardSummary,
  useGetClusters,
  useGetStores,
  getGetDashboardSummaryQueryKey,
  getGetClustersQueryKey,
  getGetStoresQueryKey,
} from "@workspace/api-client-react";
import { useTheme } from "@/components/theme-provider";

type StoreRow = {
  rank: number | null;
  date: string;
  storeName: string;
  completedOrders: number;
  avgInstoreTime: number;
  avgU2O: number;
  ppi: number;
  avgPat: number;
  clusterCode: string;
  noData?: boolean;
};

type SortCol = 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7;

const CLUSTERS: Record<string, { label: string; stores: string[]; activeClass: string }> = {
  hemanth: { label: "Hemanth's Cluster", activeClass: "active-green-h", stores: ["tbf3","tbf5","tbq7","tbq6","tbh4"] },
  kushal:  { label: "Kushal's Cluster",  activeClass: "active-blue",    stores: ["tbf9","tbk7","tbs4"] },
  mum:     { label: "Mumbai",            activeClass: "active-purple",   stores: ["tmb4","tmf2","tmf4","tma6","tmf7","tmg8","tmg3","tme8","tma4"] },
  del:     { label: "Delhi",             activeClass: "active-cyan",     stores: ["tdb2","tdb9","tsf8","tdc2","tse3","tdi1","tdc9","tsa9"] },
  blr:     { label: "Bangalore",         activeClass: "active-emerald",  stores: ["tbj9","tbf5","tbs4","tbq6","tbf3","tbm4","tbk7","tbq7","tbh4","tbk2","tbi7","tbf8","tbf9","tbh3"] },
};

const CLUSTER_DOTS: Record<string, string> = {
  hemanth: "#22c55e", kushal: "#60a5fa", mum: "#a855f7", del: "#06b6d4", blr: "#10b981",
};

// --- Heat cell helper ---
function heatColor(value: number, min: number, max: number): { bg: string; color: string } {
  if (!value || value === 0) return { bg: "rgba(128,128,128,0.1)", color: "var(--d-text-muted)" };
  const pct = max === min ? 0.5 : Math.max(0, Math.min(1, (value - min) / (max - min)));
  const r = Math.round(76  + pct * (244 - 76));
  const g = Math.round(175 + pct * (67  - 175));
  const b = Math.round(80  + pct * (54  - 80));
  const color = pct > 0.55 ? "#fff" : "#000";
  return { bg: `rgba(${r},${g},${b},0.82)`, color };
}

function HeatCell({ value, min, max, decimals }: { value: number; min: number; max: number; decimals: number }) {
  if (!value || value === 0) {
    return <span className="lsn-heat-cell" style={{ background: "rgba(128,128,128,0.1)", color: "var(--d-text-muted)" }}>—</span>;
  }
  const { bg, color } = heatColor(value, min, max);
  return <span className="lsn-heat-cell" style={{ background: bg, color }}>{value.toFixed(decimals)}</span>;
}

function RankCell({ rank }: { rank: number | null }) {
  if (rank === null) return <span className="lsn-rank-num" style={{ opacity: 0.3 }}>—</span>;
  if (rank === 1) return <span className="lsn-rank-medal">🥇</span>;
  if (rank === 2) return <span className="lsn-rank-medal">🥈</span>;
  if (rank === 3) return <span className="lsn-rank-medal">🥉</span>;
  return <span className="lsn-rank-num">{rank}</span>;
}

function assignRanks(rows: Omit<StoreRow, "rank">[]): StoreRow[] {
  const withTime = rows.filter(r => r.avgInstoreTime > 0).sort((a, b) => a.avgInstoreTime - b.avgInstoreTime);
  const noTime   = rows.filter(r => !r.avgInstoreTime || r.avgInstoreTime === 0);
  let rank = 1;
  const result: StoreRow[] = withTime.map(r => ({ ...r, rank: rank++ }));
  noTime.forEach(r => result.push({ ...r, rank: null }));
  return result;
}

function sortRows(data: StoreRow[], col: SortCol, asc: boolean): StoreRow[] {
  const keys: (keyof StoreRow)[] = ["rank","date","storeName","completedOrders","avgInstoreTime","avgU2O","ppi","avgPat"];
  return [...data].sort((a, b) => {
    let av: number | string | null = a[keys[col]] as number | string | null;
    let bv: number | string | null = b[keys[col]] as number | string | null;
    if (av === null || av === undefined) av = asc ? Infinity : -Infinity;
    if (bv === null || bv === undefined) bv = asc ? Infinity : -Infinity;
    if (typeof av === "string") av = av.toLowerCase();
    if (typeof bv === "string") bv = bv.toLowerCase();
    if (av < bv) return asc ? -1 : 1;
    if (av > bv) return asc ? 1 : -1;
    return 0;
  });
}

export default function Dashboard() {
  const { theme, setTheme } = useTheme();

  const [countdown, setCountdown] = useState(100);
  const [activeCluster, setActiveCluster] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [sortCol, setSortCol] = useState<SortCol>(4);
  const [sortAsc, setSortAsc] = useState(true);

  // API hooks — poll every 5 s when empty (cold-start Retool fetch), 60 s when data is loaded
  const [hasData, setHasData] = useState(false);
  const pollInterval = hasData ? 60_000 : 5_000;

  const { data: summary, isError: errSummary, refetch: refetchSummary } =
    useGetDashboardSummary({ query: { enabled: true, queryKey: getGetDashboardSummaryQueryKey(), refetchInterval: pollInterval } });

  const { data: clusters, refetch: refetchClusters } =
    useGetClusters({ query: { enabled: true, queryKey: getGetClustersQueryKey(), refetchInterval: pollInterval } });

  const { data: rawStores, isError: errStores, isLoading: loadingStores, refetch: refetchStores } =
    useGetStores({}, { query: { enabled: true, queryKey: getGetStoresQueryKey({}), refetchInterval: pollInterval } });

  // Switch to slow polling once we have real data
  useEffect(() => {
    if ((summary?.activeStores ?? 0) > 0) setHasData(true);
  }, [summary?.activeStores]);

  const hasError = errSummary || errStores;

  // Normalize stores to original field names
  const allData: StoreRow[] = useMemo(() => {
    if (!rawStores) return [];
    const rows = rawStores.map(s => ({
      rank: 0,
      date: s.date,
      storeName: s.store,
      completedOrders: s.completedOrders,
      avgInstoreTime: s.avgInstoreTime,
      avgU2O: s.avgU2o,
      ppi: s.ppi,
      avgPat: s.pat,
      clusterCode: s.clusterCode,
    }));
    return assignRanks(rows);
  }, [rawStores]);

  const handleRefresh = useCallback(() => {
    refetchSummary();
    refetchClusters();
    refetchStores();
    setCountdown(100);
  }, [refetchSummary, refetchClusters, refetchStores]);

  // Countdown
  useEffect(() => {
    const id = setInterval(() => {
      setCountdown(prev => {
        if (prev <= 1) { handleRefresh(); return 100; }
        return prev - (100 / 60);
      });
    }, 1000);
    return () => clearInterval(id);
  }, [handleRefresh]);

  // Sort header click
  const handleSort = (col: SortCol) => {
    if (sortCol === col) setSortAsc(a => !a);
    else { setSortCol(col); setSortAsc(col === 4); }
  };

  // Filter + sort
  const { filteredRows, clusterAvg } = useMemo(() => {
    let filtered = allData;
    let clusterAvg: StoreRow | null = null;

    if (activeCluster) {
      const cluster = CLUSTERS[activeCluster];
      const storeSet = new Set(cluster.stores);
      const found = allData.filter(r => storeSet.has(r.storeName.toLowerCase()));
      const reranked = assignRanks(found.map(r => ({ ...r })));
      const foundNames = new Set(reranked.map(r => r.storeName.toLowerCase()));
      const missing: StoreRow[] = cluster.stores
        .filter(n => !foundNames.has(n))
        .map(n => ({ rank: null, date: new Date().toISOString().split("T")[0], storeName: n.toUpperCase(), completedOrders: 0, avgInstoreTime: 0, avgU2O: 0, ppi: 0, avgPat: 0, clusterCode: activeCluster, noData: true }));
      filtered = [...reranked, ...missing];

      const withData = reranked.filter(r => r.avgInstoreTime > 0);
      const withPpi  = reranked.filter(r => r.ppi > 0);
      const withU2O  = reranked.filter(r => r.avgU2O > 0);
      const withPat  = reranked.filter(r => r.avgPat > 0);
      clusterAvg = {
        rank: null, date: new Date().toISOString().split("T")[0], storeName: cluster.label, clusterCode: activeCluster,
        completedOrders: reranked.reduce((s, r) => s + r.completedOrders, 0),
        avgInstoreTime:  withData.length ? withData.reduce((s,r) => s+r.avgInstoreTime,0)/withData.length : 0,
        avgU2O:          withU2O.length  ? withU2O.reduce((s,r)  => s+r.avgU2O, 0)/withU2O.length  : 0,
        ppi:             withPpi.length  ? withPpi.reduce((s,r)  => s+r.ppi,   0)/withPpi.length   : 0,
        avgPat:          withPat.length  ? withPat.reduce((s,r)  => s+r.avgPat,0)/withPat.length   : 0,
      };
    } else if (search.trim()) {
      const q = search.trim().toLowerCase();
      filtered = allData.filter(r => r.storeName.toLowerCase().includes(q));
    }

    return { filteredRows: sortRows(filtered, sortCol, sortAsc), clusterAvg };
  }, [allData, activeCluster, search, sortCol, sortAsc]);

  // Cluster card aggregates
  const clusterMetrics = useMemo(() => {
    const result: Record<string, { orders: number; u2o: number; instore: string; ppi: number }> = {};
    for (const [key, cluster] of Object.entries(CLUSTERS)) {
      const storeSet = new Set(cluster.stores);
      const found = allData.filter(r => storeSet.has(r.storeName.toLowerCase()));
      const withT = found.filter(r => r.avgInstoreTime > 0);
      const withP = found.filter(r => r.ppi > 0);
      const withU = found.filter(r => r.avgU2O > 0);
      const totalOrders = found.reduce((s, r) => s + r.completedOrders, 0);
      const avgInstore  = withT.length ? withT.reduce((s,r) => s+r.avgInstoreTime,0)/withT.length : 0;
      const avgU2O      = withU.length ? withU.reduce((s,r) => s+r.avgU2O,0)/withU.length : 0;
      const avgPpi      = withP.length ? withP.reduce((s,r) => s+r.ppi,0)/withP.length : 0;
      result[key] = {
        orders: totalOrders,
        u2o: avgU2O,
        instore: avgInstore > 0 ? avgInstore.toFixed(2)+"m" : "—",
        ppi: avgPpi,
      };
    }
    return result;
  }, [allData]);

  const toggleCluster = (name: string) => {
    setActiveCluster(c => c === name ? null : name);
    setSearch("");
  };

  // Heat ranges for current filtered data
  const instoreVals = filteredRows.filter(r => r.avgInstoreTime > 0).map(r => r.avgInstoreTime);
  const ppiVals     = filteredRows.filter(r => r.ppi > 0).map(r => r.ppi);
  const patVals     = filteredRows.filter(r => r.avgPat > 0).map(r => r.avgPat);
  const instoreMin  = instoreVals.length ? Math.min(...instoreVals) : 0;
  const instoreMax  = instoreVals.length ? Math.max(...instoreVals) : 0;
  const ppiMin      = ppiVals.length ? Math.min(...ppiVals) : 0;
  const ppiMax      = ppiVals.length ? Math.max(...ppiVals) : 0;
  const patMin      = patVals.length ? Math.min(...patVals) : 0;
  const patMax      = patVals.length ? Math.max(...patVals) : 0;

  const thCols = ["Rank","Date","Store","Completed Orders","Avg Instore Time (min)","Avg U2O","PPI (sec/item)","PAT (min)"] as const;

  const isWarmingUp = !hasError && !loadingStores && (summary?.activeStores ?? 0) === 0;
  const statusState = hasError ? "error" : (loadingStores || isWarmingUp) ? "loading" : "idle";
  const statusText  = hasError ? "Error — check logs"
    : loadingStores ? "Fetching…"
    : isWarmingUp ? "Connecting…"
    : summary ? "Data loaded"
    : "Loading…";

  return (
    <div className="lsn-root">
      {/* ── Header ── */}
      <header className="lsn-header">
        <div className="lsn-header-left">
          <div className="lsn-brand">
            <div className="lsn-brand-icon">az</div>
            <div className="lsn-brand-text">
              <div className="lsn-brand-name">amazon<span>LSN</span></div>
              <div className="lsn-brand-sub">Warehouse Ops</div>
            </div>
          </div>
          <div className="lsn-header-title">Live In-Store Time Dashboard</div>
        </div>
        <div className="lsn-header-right">
          <div className="lsn-live-badge">
            <span className="lsn-live-dot" />
            LIVE
          </div>
          <div className="lsn-status-pill">
            <span className={`lsn-status-dot ${statusState}`} />
            <span>{statusText}</span>
          </div>
          <span className="lsn-countdown-label">↻ 1 min</span>
          <button
            className="lsn-btn lsn-btn-theme"
            onClick={() => setTheme(theme === "dark" ? "light" : "dark")}
            title="Toggle theme"
            data-testid="button-theme-toggle"
          >
            {theme === "dark" ? "🌙" : "🌑"}
          </button>
          <button
            className="lsn-btn lsn-btn-refresh"
            onClick={handleRefresh}
            data-testid="button-refresh"
          >
            <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
              <polyline points="23 4 23 10 17 10" /><polyline points="1 20 1 14 7 14" />
              <path d="M3.51 9a9 9 0 0 1 14.85-3.36L23 10M1 14l4.64 4.36A9 9 0 0 0 20.49 15" />
            </svg>
            Refresh Now
          </button>
        </div>
      </header>

      {/* ── Countdown bar ── */}
      <div className="lsn-countdown-bar">
        <div className="lsn-countdown-fill" style={{ width: `${countdown}%` }} />
      </div>

      <div className="lsn-main">

        {/* ── Cluster Spotlight ── */}
        <div className="lsn-cluster-section">
          <div className="lsn-section-label">
            <span className="lsn-section-label-text">Cluster Spotlight</span>
            <div className="lsn-section-label-line" />
            <span className="lsn-section-label-badge">LIVE</span>
          </div>
          <div className="lsn-cluster-cards">
            {/* Hemanth's */}
            <div
              className={`lsn-cluster-card hemanth${activeCluster === "hemanth" ? " active-card" : ""}`}
              onClick={() => toggleCluster("hemanth")}
              data-testid="cluster-card-hemanth"
            >
              <div className="lsn-cluster-card-header">
                <span className="lsn-cluster-card-name">Hemanth's Cluster</span>
                <span className="lsn-cluster-card-stores">TBF3 · TBF5 · TBQ7 · TBQ6 · TBH4</span>
              </div>
              <div className="lsn-cluster-metrics">
                <div className="lsn-cluster-metric"><div className="lsn-cluster-metric-label">Orders</div><div className="lsn-cluster-metric-value">{clusterMetrics.hemanth?.orders > 0 ? clusterMetrics.hemanth.orders.toLocaleString() : "—"}</div></div>
                <div className="lsn-cluster-metric"><div className="lsn-cluster-metric-label">U2O</div><div className="lsn-cluster-metric-value blue sm">{clusterMetrics.hemanth?.u2o > 0 ? clusterMetrics.hemanth.u2o.toFixed(2) : "—"}</div></div>
                <div className="lsn-cluster-metric"><div className="lsn-cluster-metric-label">Instore</div><div className="lsn-cluster-metric-value green sm">{clusterMetrics.hemanth?.instore}</div></div>
                <div className="lsn-cluster-metric"><div className="lsn-cluster-metric-label">PPI</div><div className="lsn-cluster-metric-value sm">{clusterMetrics.hemanth?.ppi > 0 ? clusterMetrics.hemanth.ppi.toFixed(1) : "—"}</div></div>
              </div>
            </div>

            {/* Kushal's */}
            <div
              className={`lsn-cluster-card kushal${activeCluster === "kushal" ? " active-card" : ""}`}
              onClick={() => toggleCluster("kushal")}
              data-testid="cluster-card-kushal"
            >
              <div className="lsn-cluster-card-header">
                <span className="lsn-cluster-card-name">Kushal's Cluster</span>
                <span className="lsn-cluster-card-stores">TBF9 · TBK7 · TBS4</span>
              </div>
              <div className="lsn-cluster-metrics">
                <div className="lsn-cluster-metric"><div className="lsn-cluster-metric-label">Orders</div><div className="lsn-cluster-metric-value">{clusterMetrics.kushal?.orders > 0 ? clusterMetrics.kushal.orders.toLocaleString() : "—"}</div></div>
                <div className="lsn-cluster-metric"><div className="lsn-cluster-metric-label">U2O</div><div className="lsn-cluster-metric-value blue sm">{clusterMetrics.kushal?.u2o > 0 ? clusterMetrics.kushal.u2o.toFixed(2) : "—"}</div></div>
                <div className="lsn-cluster-metric"><div className="lsn-cluster-metric-label">Instore</div><div className="lsn-cluster-metric-value green sm">{clusterMetrics.kushal?.instore}</div></div>
                <div className="lsn-cluster-metric"><div className="lsn-cluster-metric-label">PPI</div><div className="lsn-cluster-metric-value sm">{clusterMetrics.kushal?.ppi > 0 ? clusterMetrics.kushal.ppi.toFixed(1) : "—"}</div></div>
              </div>
            </div>

            {/* Mumbai */}
            <div
              className={`lsn-cluster-card mum${activeCluster === "mum" ? " active-card" : ""}`}
              onClick={() => toggleCluster("mum")}
              data-testid="cluster-card-mum"
            >
              <div className="lsn-cluster-card-header">
                <span className="lsn-cluster-card-name">🏙 Mumbai</span>
                <span className="lsn-cluster-card-stores" style={{ color: "#a855f7", borderColor: "rgba(168,85,247,0.3)" }}>MUM · {CLUSTERS.mum.stores.length} stores</span>
              </div>
              <div className="lsn-cluster-metrics">
                <div className="lsn-cluster-metric"><div className="lsn-cluster-metric-label">Orders</div><div className="lsn-cluster-metric-value" style={{ color: "#a855f7" }}>{clusterMetrics.mum?.orders > 0 ? clusterMetrics.mum.orders.toLocaleString() : "—"}</div></div>
                <div className="lsn-cluster-metric"><div className="lsn-cluster-metric-label">U2O</div><div className="lsn-cluster-metric-value blue sm">{clusterMetrics.mum?.u2o > 0 ? clusterMetrics.mum.u2o.toFixed(2) : "—"}</div></div>
                <div className="lsn-cluster-metric"><div className="lsn-cluster-metric-label">Instore</div><div className="lsn-cluster-metric-value green sm">{clusterMetrics.mum?.instore}</div></div>
                <div className="lsn-cluster-metric"><div className="lsn-cluster-metric-label">PPI</div><div className="lsn-cluster-metric-value sm" style={{ color: "#a855f7" }}>{clusterMetrics.mum?.ppi > 0 ? clusterMetrics.mum.ppi.toFixed(1) : "—"}</div></div>
              </div>
            </div>

            {/* Delhi */}
            <div
              className={`lsn-cluster-card del${activeCluster === "del" ? " active-card" : ""}`}
              onClick={() => toggleCluster("del")}
              data-testid="cluster-card-del"
            >
              <div className="lsn-cluster-card-header">
                <span className="lsn-cluster-card-name">🏛 Delhi</span>
                <span className="lsn-cluster-card-stores" style={{ color: "#06b6d4", borderColor: "rgba(6,182,212,0.3)" }}>DEL · {CLUSTERS.del.stores.length} stores</span>
              </div>
              <div className="lsn-cluster-metrics">
                <div className="lsn-cluster-metric"><div className="lsn-cluster-metric-label">Orders</div><div className="lsn-cluster-metric-value" style={{ color: "#06b6d4" }}>{clusterMetrics.del?.orders > 0 ? clusterMetrics.del.orders.toLocaleString() : "—"}</div></div>
                <div className="lsn-cluster-metric"><div className="lsn-cluster-metric-label">U2O</div><div className="lsn-cluster-metric-value blue sm">{clusterMetrics.del?.u2o > 0 ? clusterMetrics.del.u2o.toFixed(2) : "—"}</div></div>
                <div className="lsn-cluster-metric"><div className="lsn-cluster-metric-label">Instore</div><div className="lsn-cluster-metric-value green sm">{clusterMetrics.del?.instore}</div></div>
                <div className="lsn-cluster-metric"><div className="lsn-cluster-metric-label">PPI</div><div className="lsn-cluster-metric-value sm" style={{ color: "#06b6d4" }}>{clusterMetrics.del?.ppi > 0 ? clusterMetrics.del.ppi.toFixed(1) : "—"}</div></div>
              </div>
            </div>

            {/* Bangalore */}
            <div
              className={`lsn-cluster-card blr${activeCluster === "blr" ? " active-card" : ""}`}
              onClick={() => toggleCluster("blr")}
              data-testid="cluster-card-blr"
            >
              <div className="lsn-cluster-card-header">
                <span className="lsn-cluster-card-name">🌿 Bangalore</span>
                <span className="lsn-cluster-card-stores" style={{ color: "#10b981", borderColor: "rgba(16,185,129,0.3)" }}>BLR · {CLUSTERS.blr.stores.length} stores</span>
              </div>
              <div className="lsn-cluster-metrics">
                <div className="lsn-cluster-metric"><div className="lsn-cluster-metric-label">Orders</div><div className="lsn-cluster-metric-value" style={{ color: "#10b981" }}>{clusterMetrics.blr?.orders > 0 ? clusterMetrics.blr.orders.toLocaleString() : "—"}</div></div>
                <div className="lsn-cluster-metric"><div className="lsn-cluster-metric-label">U2O</div><div className="lsn-cluster-metric-value blue sm">{clusterMetrics.blr?.u2o > 0 ? clusterMetrics.blr.u2o.toFixed(2) : "—"}</div></div>
                <div className="lsn-cluster-metric"><div className="lsn-cluster-metric-label">Instore</div><div className="lsn-cluster-metric-value green sm">{clusterMetrics.blr?.instore}</div></div>
                <div className="lsn-cluster-metric"><div className="lsn-cluster-metric-label">PPI</div><div className="lsn-cluster-metric-value sm" style={{ color: "#10b981" }}>{clusterMetrics.blr?.ppi > 0 ? clusterMetrics.blr.ppi.toFixed(1) : "—"}</div></div>
              </div>
            </div>
          </div>
        </div>

        {/* ── Network Summary ── */}
        <div className="lsn-stats-section">
          <div className="lsn-section-label">
            <span className="lsn-section-label-text">Network Summary</span>
            <div className="lsn-section-label-line" />
          </div>
          <div className="lsn-stats-strip">
            <div className="lsn-stat-card">
              <div className="lsn-stat-icon-wrap si-orange">📅</div>
              <div className="lsn-stat-info">
                <div className="lsn-stat-label">Today (IST)</div>
                <div className="lsn-stat-value" style={{ fontSize: 15 }}>{summary?.date ?? "—"}</div>
              </div>
            </div>
            <div className="lsn-stat-card">
              <div className="lsn-stat-icon-wrap si-blue">🏪</div>
              <div className="lsn-stat-info">
                <div className="lsn-stat-label">Active Stores</div>
                <div className="lsn-stat-value">{summary?.activeStores ?? "—"}</div>
              </div>
            </div>
            <div className="lsn-stat-card">
              <div className="lsn-stat-icon-wrap si-green">📦</div>
              <div className="lsn-stat-info">
                <div className="lsn-stat-label">Total Orders</div>
                <div className="lsn-stat-value">{summary ? summary.totalOrders.toLocaleString() : "—"}</div>
              </div>
            </div>
            <div className="lsn-stat-card">
              <div className="lsn-stat-icon-wrap si-orange">⏱</div>
              <div className="lsn-stat-info">
                <div className="lsn-stat-label">Avg Instore Time</div>
                <div className="lsn-stat-value">{summary?.avgInstoreTime ?? "—"}</div>
                <div className="lsn-stat-sub">minutes</div>
              </div>
            </div>
            <div className="lsn-stat-card">
              <div className="lsn-stat-icon-wrap si-green">🏆</div>
              <div className="lsn-stat-info">
                <div className="lsn-stat-label">Best Instore</div>
                <div className="lsn-stat-value" style={{ fontSize: 16 }}>{summary ? `${summary.bestInstoreTime} min` : "—"}</div>
                <div className="lsn-stat-sub">{summary?.bestInstoreStore ?? ""}</div>
              </div>
            </div>
            <div className="lsn-stat-card">
              <div className="lsn-stat-icon-wrap si-purple">🔄</div>
              <div className="lsn-stat-info">
                <div className="lsn-stat-label">Last Updated</div>
                <div className="lsn-stat-value" style={{ fontSize: 14 }}>{summary?.lastUpdated ?? "—"}</div>
              </div>
            </div>
          </div>
        </div>

        {/* ── All Stores Performance ── */}
        <div className="lsn-section-label">
          <span className="lsn-section-label-text">All Stores Performance</span>
          <div className="lsn-section-label-line" />
        </div>

        <div className="lsn-table-section">
          <div className="lsn-table-header">
            <div className="lsn-table-title-wrap">
              <span className="lsn-table-title">Store Rankings</span>
              {filteredRows.length > 0 && (
                <span className="lsn-row-count-badge">{filteredRows.length} stores</span>
              )}
            </div>
            <div className="lsn-table-controls">
              {Object.entries(CLUSTERS).map(([key, cluster]) => (
                <button
                  key={key}
                  className={`lsn-btn-cluster${activeCluster === key ? ` ${cluster.activeClass}` : ""}`}
                  onClick={() => toggleCluster(key)}
                  data-testid={`filter-${key}`}
                >
                  <span className="lsn-cluster-dot" style={{ color: CLUSTER_DOTS[key] }} />
                  {key === "hemanth" ? "Hemanth's" : key === "kushal" ? "Kushal's" : cluster.label}
                </button>
              ))}
              <div className="lsn-search-wrap">
                <span className="lsn-search-icon">🔍</span>
                <input
                  type="text"
                  className="lsn-search-box"
                  placeholder="Search store…"
                  value={search}
                  onChange={e => {
                    setSearch(e.target.value);
                    if (activeCluster) setActiveCluster(null);
                  }}
                  data-testid="input-search-store"
                />
              </div>
            </div>
          </div>

          <div className="lsn-table-wrap">
            <table>
              <thead>
                <tr>
                  {thCols.map((label, i) => (
                    <th
                      key={i}
                      id={`th${i}`}
                      className={sortCol === i ? "sorted" : ""}
                      onClick={() => handleSort(i as SortCol)}
                    >
                      {label}{" "}
                      <span className="lsn-sort-icon">
                        {sortCol === i ? (sortAsc ? "↑" : "↓") : "↕"}
                      </span>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {/* Cluster average row */}
                {clusterAvg && (
                  <tr className="lsn-cluster-avg-row">
                    <td className="col-rank"><span style={{ fontSize: 10, fontWeight: 700, color: "var(--d-accent)" }}>AVG</span></td>
                    <td className="col-date">{clusterAvg.date}</td>
                    <td><span className="lsn-cluster-avg-label">◈ {clusterAvg.storeName}</span></td>
                    <td className="col-orders">{clusterAvg.completedOrders.toLocaleString()}</td>
                    <td><HeatCell value={clusterAvg.avgInstoreTime} min={instoreMin} max={instoreMax} decimals={2} /></td>
                    <td className="col-u2o" style={{ fontWeight: 700 }}>{clusterAvg.avgU2O > 0 ? clusterAvg.avgU2O.toFixed(2) : "—"}</td>
                    <td><HeatCell value={clusterAvg.ppi} min={ppiMin} max={ppiMax} decimals={2} /></td>
                    <td><HeatCell value={clusterAvg.avgPat} min={patMin} max={patMax} decimals={2} /></td>
                  </tr>
                )}

                {/* Data rows */}
                {filteredRows.length === 0 ? (
                  <tr>
                    <td colSpan={8}>
                      <div className="lsn-empty-state">
                        <div className="lsn-empty-icon">{loadingStores ? "⏳" : "📭"}</div>
                        <p>{loadingStores ? "Loading data…" : "No data for today. Click Refresh Now to fetch."}</p>
                      </div>
                    </td>
                  </tr>
                ) : filteredRows.map(row => (
                  <tr
                    key={row.storeName + row.date}
                    style={row.noData ? { opacity: 0.45 } : {}}
                    data-testid={`row-store-${row.storeName}`}
                  >
                    <td className="col-rank"><RankCell rank={row.rank} /></td>
                    <td className="col-date">{row.date || "—"}</td>
                    <td className="col-store">
                      {row.storeName}
                      {row.noData && (
                        <span style={{ fontSize: 9, background: "rgba(255,255,255,0.05)", color: "var(--d-text-muted)", borderRadius: 4, padding: "1px 7px", marginLeft: 7, fontWeight: 600 }}>no data</span>
                      )}
                    </td>
                    <td className="col-orders">{row.noData ? <span style={{ color: "var(--d-text-muted)" }}>—</span> : row.completedOrders.toLocaleString()}</td>
                    <td>{row.noData ? <span className="lsn-heat-cell" style={{ background: "rgba(128,128,128,0.1)", color: "var(--d-text-muted)" }}>—</span> : <HeatCell value={row.avgInstoreTime} min={instoreMin} max={instoreMax} decimals={2} />}</td>
                    <td className="col-u2o">{row.avgU2O > 0 ? row.avgU2O.toFixed(2) : "—"}</td>
                    <td>{row.noData ? <span className="lsn-heat-cell" style={{ background: "rgba(128,128,128,0.1)", color: "var(--d-text-muted)" }}>—</span> : <HeatCell value={row.ppi} min={ppiMin} max={ppiMax} decimals={2} />}</td>
                    <td>{row.noData ? <span className="lsn-heat-cell" style={{ background: "rgba(128,128,128,0.1)", color: "var(--d-text-muted)" }}>—</span> : <HeatCell value={row.avgPat} min={patMin} max={patMax} decimals={2} />}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      <footer className="lsn-footer">
        Amazon LSN · Live In-Store Time Command Center · Auto-refreshes every 1 minute
      </footer>
    </div>
  );
}
