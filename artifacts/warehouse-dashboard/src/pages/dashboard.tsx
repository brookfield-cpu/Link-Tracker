import { useState, useEffect, useCallback } from "react";
import { useQueryClient } from "@tanstack/react-query";
import {
  Sun, Moon, Search, RefreshCw, AlertCircle,
  ArrowDown, ArrowUp, Calendar, LayoutGrid,
  Package, Timer, Trophy, Clock,
} from "lucide-react";
import { useTheme } from "@/components/theme-provider";
import { useDebounce } from "@/hooks/use-debounce";
import {
  useGetDashboardSummary,
  useGetClusters,
  useGetStores,
  getGetDashboardSummaryQueryKey,
  getGetClustersQueryKey,
  getGetStoresQueryKey,
} from "@workspace/api-client-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Table, TableBody, TableCell, TableHead,
  TableHeader, TableRow,
} from "@/components/ui/table";

type SortField = "rank" | "date" | "store" | "completedOrders" | "avgInstoreTime" | "avgU2o" | "ppi" | "pat";
type SortOrder = "asc" | "desc";

const CLUSTER_COLORS: Record<string, string> = {
  HEM: "#22c55e",
  KUS: "#3b82f6",
  MUM: "#a855f7",
  DEL: "#06b6d4",
  BLR: "#10b981",
};

const CITY_CLUSTERS = ["MUM", "DEL", "BLR"];

function getInstoreClass(time: number) {
  if (time > 3.5) return { bg: "bg-red-500/20 text-red-400 border-red-500/40" };
  if (time >= 2.5) return { bg: "bg-amber-500/20 text-amber-400 border-amber-500/40" };
  return { bg: "bg-emerald-500/20 text-emerald-400 border-emerald-500/40" };
}

function getPpiClass(ppi: number) {
  if (ppi > 30) return "bg-red-500/20 text-red-400 border-red-500/40";
  if (ppi >= 20) return "bg-amber-500/20 text-amber-400 border-amber-500/40";
  return "bg-emerald-500/20 text-emerald-400 border-emerald-500/40";
}

function getU2oClass(u2o: number) {
  if (u2o > 7.0) return "text-amber-400";
  if (u2o < 5.5) return "text-emerald-400";
  return "text-foreground";
}

export default function Dashboard() {
  const queryClient = useQueryClient();
  const { theme, setTheme } = useTheme();

  const [countdown, setCountdown] = useState(60);
  const [selectedCluster, setSelectedCluster] = useState<string | undefined>();
  const [search, setSearch] = useState("");
  const debouncedSearch = useDebounce(search, 300);
  const [sortField, setSortField] = useState<SortField>("avgInstoreTime");
  const [sortOrder, setSortOrder] = useState<SortOrder>("desc");

  const { data: summary, isLoading: loadingSummary, isError: errSummary, refetch: refetchSummary } =
    useGetDashboardSummary({ query: { enabled: true, queryKey: getGetDashboardSummaryQueryKey() } });

  const { data: clusters, isLoading: loadingClusters, isError: errClusters, refetch: refetchClusters } =
    useGetClusters({ query: { enabled: true, queryKey: getGetClustersQueryKey() } });

  const storeParams = { cluster: selectedCluster, search: debouncedSearch };
  const { data: stores, isLoading: loadingStores, isError: errStores, refetch: refetchStores } =
    useGetStores(storeParams, { query: { enabled: true, queryKey: getGetStoresQueryKey(storeParams) } });

  const hasError = errSummary || errClusters || errStores;

  const handleRefresh = useCallback(() => {
    queryClient.invalidateQueries({ queryKey: getGetDashboardSummaryQueryKey() });
    queryClient.invalidateQueries({ queryKey: getGetClustersQueryKey() });
    queryClient.invalidateQueries({ queryKey: getGetStoresQueryKey(storeParams) });
    refetchSummary();
    refetchClusters();
    refetchStores();
    setCountdown(60);
  }, [queryClient, refetchSummary, refetchClusters, refetchStores, storeParams]);

  useEffect(() => {
    const id = setInterval(() => {
      setCountdown((prev) => {
        if (prev <= 1) { handleRefresh(); return 60; }
        return prev - 1;
      });
    }, 1000);
    return () => clearInterval(id);
  }, [handleRefresh]);

  const handleSort = (field: SortField) => {
    if (sortField === field) setSortOrder(o => o === "asc" ? "desc" : "asc");
    else { setSortField(field); setSortOrder("desc"); }
  };

  const sortedStores = stores ? [...stores].sort((a, b) => {
    const mod = sortOrder === "asc" ? 1 : -1;
    return a[sortField] < b[sortField] ? -1 * mod : a[sortField] > b[sortField] ? 1 * mod : 0;
  }) : [];

  const SortIcon = ({ field }: { field: SortField }) => {
    if (sortField !== field) return null;
    return sortOrder === "asc" ? <ArrowUp className="w-3 h-3 ml-1 inline" /> : <ArrowDown className="w-3 h-3 ml-1 inline" />;
  };

  return (
    <div className="min-h-screen bg-background text-foreground flex flex-col">
      {/* ── Header ── */}
      <header className="sticky top-0 z-50 flex items-center justify-between px-5 py-2.5 border-b border-border/60 bg-background/95 backdrop-blur supports-[backdrop-filter]:bg-background/80">
        {/* Logo */}
        <div className="flex items-center gap-3">
          <div className="flex items-center justify-center w-9 h-9 rounded-md bg-amber-500 text-white font-black text-sm select-none">
            az
          </div>
          <div className="leading-tight">
            <div className="font-bold text-base tracking-tight text-foreground">
              amazon<span className="text-amber-400">LSN</span>
            </div>
            <div className="text-[10px] font-semibold tracking-widest text-muted-foreground uppercase">
              Warehouse Ops
            </div>
          </div>
          <div className="hidden md:block text-muted-foreground/40 text-lg font-light ml-2">|</div>
          <div className="hidden md:block text-sm text-muted-foreground font-medium ml-1">
            Live In-Store Time Dashboard
          </div>
        </div>

        {/* Right controls */}
        <div className="flex items-center gap-2">
          <div className="flex items-center gap-1.5 bg-emerald-500/10 border border-emerald-500/30 rounded-full px-2.5 py-1">
            <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />
            <span className="text-[11px] font-bold text-emerald-400 tracking-wider uppercase">Live</span>
          </div>
          {hasError && (
            <div className="flex items-center gap-1 bg-red-500/10 border border-red-500/30 rounded-full px-2.5 py-1 cursor-pointer">
              <AlertCircle className="w-3 h-3 text-red-400" />
              <span className="text-[11px] font-semibold text-red-400">Error — check logs</span>
            </div>
          )}
          <div className="text-[11px] font-mono text-muted-foreground border border-border/50 rounded px-2 py-1 bg-muted/20">
            &lt; {countdown}s
          </div>
          <Button
            variant="ghost"
            size="icon"
            className="w-8 h-8 rounded-full"
            onClick={() => setTheme(theme === "dark" ? "light" : "dark")}
            data-testid="button-theme-toggle"
          >
            {theme === "dark" ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
          </Button>
          <Button
            onClick={handleRefresh}
            className="bg-amber-500 hover:bg-amber-600 text-black font-bold gap-1.5 h-8 px-3 text-xs rounded-md"
            data-testid="button-refresh"
          >
            <RefreshCw className="w-3 h-3" /> Refresh Now
          </Button>
        </div>
      </header>

      <main className="flex-1 px-6 py-5 flex flex-col gap-6 max-w-[1680px] w-full mx-auto">
        {/* ── Cluster Spotlight ── */}
        <section>
          <div className="flex items-center justify-between mb-3">
            <div className="flex items-center gap-2">
              <span className="text-[11px] font-bold tracking-widest uppercase text-muted-foreground">
                Cluster Spotlight
              </span>
              <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />
            </div>
            <span className="text-[10px] font-bold tracking-wider uppercase border border-emerald-500/40 text-emerald-500 rounded px-2 py-0.5">
              Live
            </span>
          </div>

          <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-5 gap-3">
            {loadingClusters
              ? Array.from({ length: 5 }).map((_, i) => <Skeleton key={i} className="h-[160px] rounded-lg" />)
              : clusters?.map((cluster) => (
                <div
                  key={cluster.code}
                  className="border border-border/60 rounded-lg p-4 bg-card/50 hover:border-border transition-colors"
                >
                  {/* Cluster name + store info */}
                  <div className="mb-2">
                    <div className="font-bold text-sm text-foreground">{cluster.name}</div>
                    {CITY_CLUSTERS.includes(cluster.code) ? (
                      <div className="mt-1">
                        <span className="text-[10px] bg-muted/60 text-muted-foreground rounded px-1.5 py-0.5 font-mono font-semibold">
                          {cluster.code} · {cluster.storeCount} stores
                        </span>
                      </div>
                    ) : (
                      <div className="text-[10px] text-muted-foreground font-mono mt-1 leading-relaxed truncate">
                        {cluster.storeCodes.join(" · ")}
                      </div>
                    )}
                  </div>

                  {/* 4 metrics */}
                  <div className="grid grid-cols-2 gap-y-3 gap-x-2 mt-3">
                    <div>
                      <div className="text-[10px] text-muted-foreground uppercase font-semibold tracking-wide">Orders</div>
                      <div className="text-xl font-bold font-mono text-cyan-400">{cluster.totalOrders.toLocaleString()}</div>
                    </div>
                    <div>
                      <div className="text-[10px] text-muted-foreground uppercase font-semibold tracking-wide">U2O</div>
                      <div className="text-xl font-bold font-mono text-cyan-400">{cluster.avgU2o}</div>
                    </div>
                    <div>
                      <div className="text-[10px] text-muted-foreground uppercase font-semibold tracking-wide">Instore</div>
                      <div className="text-lg font-bold font-mono text-cyan-400">{cluster.avgInstoreTime}</div>
                    </div>
                    <div>
                      <div className="text-[10px] text-muted-foreground uppercase font-semibold tracking-wide">PPI</div>
                      <div className="text-lg font-bold font-mono text-foreground">{cluster.avgPpi}</div>
                    </div>
                  </div>
                </div>
              ))}
          </div>
        </section>

        {/* ── Network Summary ── */}
        <section>
          <div className="text-[11px] font-bold tracking-widest uppercase text-muted-foreground mb-3">
            Network Summary
          </div>
          <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-3">
            {loadingSummary
              ? Array.from({ length: 6 }).map((_, i) => <Skeleton key={i} className="h-[72px] rounded-lg" />)
              : summary && (
                <>
                  <SummaryCard icon={<Calendar className="w-5 h-5 text-muted-foreground" />} label="Today (IST)">
                    <span className="text-lg font-bold font-mono">{summary.date}</span>
                  </SummaryCard>
                  <SummaryCard icon={<LayoutGrid className="w-5 h-5 text-muted-foreground" />} label="Active Stores">
                    <span className="text-2xl font-bold font-mono">{summary.activeStores}</span>
                  </SummaryCard>
                  <SummaryCard icon={<Package className="w-5 h-5 text-muted-foreground" />} label="Total Orders">
                    <span className="text-2xl font-bold font-mono">{summary.totalOrders.toLocaleString()}</span>
                  </SummaryCard>
                  <SummaryCard icon={<Timer className="w-5 h-5 text-muted-foreground" />} label="Avg Instore Time">
                    <span className="text-2xl font-bold font-mono text-cyan-400">{summary.avgInstoreTime}</span>
                    <span className="text-sm text-muted-foreground ml-1">min</span>
                  </SummaryCard>
                  <SummaryCard icon={<Trophy className="w-5 h-5 text-amber-400" />} label="Best Instore">
                    <span className="text-xl font-bold font-mono text-amber-400">{summary.bestInstoreStore}</span>
                    <div className="text-[11px] text-muted-foreground font-mono">{summary.bestInstoreTime} min</div>
                  </SummaryCard>
                  <SummaryCard icon={<Clock className="w-5 h-5 text-muted-foreground" />} label="Last Updated">
                    <span className="text-sm font-bold font-mono">{summary.lastUpdated}</span>
                  </SummaryCard>
                </>
              )}
          </div>
        </section>

        {/* ── All Stores Performance ── */}
        <section className="flex-1 flex flex-col">
          <div className="text-[11px] font-bold tracking-widest uppercase text-muted-foreground mb-3">
            All Stores Performance
          </div>

          {/* Table controls */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between mb-3 gap-3">
            <div className="flex items-center gap-2">
              <span className="text-sm font-bold text-foreground">Store Rankings</span>
              {!loadingStores && stores && (
                <span className="text-[11px] font-bold bg-muted/50 text-muted-foreground border border-border/60 rounded px-2 py-0.5">
                  {stores.length} stores
                </span>
              )}
            </div>

            <div className="flex items-center gap-2 flex-wrap">
              {/* Cluster filter buttons */}
              <div className="flex items-center rounded-md border border-border/60 overflow-hidden">
                <button
                  onClick={() => setSelectedCluster(undefined)}
                  className={`px-3 py-1.5 text-xs font-semibold transition-colors ${
                    selectedCluster === undefined
                      ? "bg-muted text-foreground"
                      : "text-muted-foreground hover:text-foreground hover:bg-muted/30"
                  }`}
                  data-testid="filter-all"
                >
                  All
                </button>
                {clusters?.map((cluster) => (
                  <button
                    key={cluster.code}
                    onClick={() => setSelectedCluster(selectedCluster === cluster.code ? undefined : cluster.code)}
                    className={`px-3 py-1.5 text-xs font-semibold flex items-center gap-1.5 border-l border-border/60 transition-colors ${
                      selectedCluster === cluster.code
                        ? "bg-muted text-foreground"
                        : "text-muted-foreground hover:text-foreground hover:bg-muted/30"
                    }`}
                    data-testid={`filter-${cluster.code}`}
                  >
                    <span
                      className="w-1.5 h-1.5 rounded-full flex-shrink-0"
                      style={{ backgroundColor: CLUSTER_COLORS[cluster.code] ?? "#888" }}
                    />
                    {cluster.name}
                  </button>
                ))}
              </div>

              {/* Search */}
              <div className="relative">
                <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-muted-foreground" />
                <Input
                  placeholder="Search store..."
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  className="h-8 w-[160px] pl-8 text-xs bg-card/50 border-border/60"
                  data-testid="input-search-store"
                />
              </div>
            </div>
          </div>

          {/* Table */}
          <div className="rounded-lg border border-border/60 bg-card/20 overflow-hidden flex-1">
            <div className="overflow-auto">
              <Table>
                <TableHeader className="bg-card/60">
                  <TableRow className="hover:bg-transparent border-border/50">
                    <SortableHead field="rank" current={sortField} order={sortOrder} onSort={handleSort} className="w-[60px] text-center">
                      Rank
                    </SortableHead>
                    <SortableHead field="date" current={sortField} order={sortOrder} onSort={handleSort}>
                      Date
                    </SortableHead>
                    <SortableHead field="store" current={sortField} order={sortOrder} onSort={handleSort}>
                      Store
                    </SortableHead>
                    <SortableHead field="completedOrders" current={sortField} order={sortOrder} onSort={handleSort} className="text-right">
                      Completed Orders
                    </SortableHead>
                    <SortableHead field="avgInstoreTime" current={sortField} order={sortOrder} onSort={handleSort} className="text-right bg-muted/10">
                      Avg Instore Time (Min)
                    </SortableHead>
                    <SortableHead field="avgU2o" current={sortField} order={sortOrder} onSort={handleSort} className="text-right">
                      Avg U2O
                    </SortableHead>
                    <SortableHead field="ppi" current={sortField} order={sortOrder} onSort={handleSort} className="text-right">
                      PPI (Sec/Item)
                    </SortableHead>
                    <SortableHead field="pat" current={sortField} order={sortOrder} onSort={handleSort} className="text-right">
                      PAT (Min)
                    </SortableHead>
                  </TableRow>
                </TableHeader>
                <TableBody className="font-mono text-sm">
                  {loadingStores ? (
                    Array.from({ length: 10 }).map((_, i) => (
                      <TableRow key={i}>
                        {Array.from({ length: 8 }).map((_, j) => (
                          <TableCell key={j}><Skeleton className="h-4 w-full" /></TableCell>
                        ))}
                      </TableRow>
                    ))
                  ) : sortedStores.length === 0 ? (
                    <TableRow>
                      <TableCell colSpan={8} className="text-center py-12 text-muted-foreground font-sans text-sm">
                        No stores found.
                      </TableCell>
                    </TableRow>
                  ) : sortedStores.map((store) => {
                    const instoreClass = getInstoreClass(store.avgInstoreTime);
                    return (
                      <TableRow key={store.store} className="hover:bg-muted/10 border-border/30" data-testid={`row-store-${store.store}`}>
                        <TableCell className="text-center">
                          <span className="inline-flex items-center justify-center w-7 h-7 rounded bg-muted/50 text-muted-foreground text-xs font-bold">
                            {store.rank}
                          </span>
                        </TableCell>
                        <TableCell className="text-muted-foreground text-xs">{store.date}</TableCell>
                        <TableCell>
                          <span className="font-bold text-foreground tracking-wide">{store.store}</span>
                        </TableCell>
                        <TableCell className="text-right text-cyan-400 font-bold">{store.completedOrders.toLocaleString()}</TableCell>
                        <TableCell className="text-right bg-muted/5">
                          <span className={`inline-block px-2 py-0.5 rounded text-xs font-bold border ${instoreClass.bg}`}>
                            {store.avgInstoreTime.toFixed(2)}
                          </span>
                        </TableCell>
                        <TableCell className={`text-right font-semibold ${getU2oClass(store.avgU2o)}`}>
                          {store.avgU2o.toFixed(2)}
                        </TableCell>
                        <TableCell className="text-right">
                          <span className={`inline-block px-2 py-0.5 rounded text-xs font-bold border ${getPpiClass(store.ppi)}`}>
                            {store.ppi.toFixed(2)}
                          </span>
                        </TableCell>
                        <TableCell className="text-right">
                          <span className="inline-block px-2 py-0.5 rounded text-xs font-bold border bg-emerald-500/10 text-emerald-400 border-emerald-500/30">
                            {store.pat.toFixed(2)}
                          </span>
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            </div>
          </div>
        </section>
      </main>
    </div>
  );
}

function SummaryCard({ icon, label, children }: { icon: React.ReactNode; label: string; children: React.ReactNode }) {
  return (
    <div className="border border-border/60 rounded-lg p-4 bg-card/40 flex items-start gap-3">
      <div className="mt-0.5 flex-shrink-0">{icon}</div>
      <div>
        <div className="text-[10px] font-bold tracking-widest uppercase text-muted-foreground mb-1">{label}</div>
        <div className="flex items-baseline gap-0.5">{children}</div>
      </div>
    </div>
  );
}

function SortableHead({
  field, current, order, onSort, children, className = "",
}: {
  field: SortField;
  current: SortField;
  order: SortOrder;
  onSort: (f: SortField) => void;
  children: React.ReactNode;
  className?: string;
}) {
  const active = current === field;
  return (
    <TableHead
      className={`text-[11px] font-bold uppercase tracking-wide cursor-pointer hover:text-foreground select-none whitespace-nowrap ${active ? "text-foreground" : "text-muted-foreground"} ${className}`}
      onClick={() => onSort(field)}
    >
      {children}
      {active && (order === "asc" ? <ArrowUp className="w-3 h-3 ml-1 inline" /> : <ArrowDown className="w-3 h-3 ml-1 inline" />)}
    </TableHead>
  );
}
