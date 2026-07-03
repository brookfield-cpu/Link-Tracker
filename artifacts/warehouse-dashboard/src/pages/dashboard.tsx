import { useState, useEffect } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Sun, Moon, Search, RefreshCw, AlertTriangle, ArrowDown, ArrowUp, ArrowUpDown } from "lucide-react";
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
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";

type SortField = "rank" | "date" | "store" | "completedOrders" | "avgInstoreTime" | "avgU2o" | "ppi" | "pat";
type SortOrder = "asc" | "desc";

export default function Dashboard() {
  const queryClient = useQueryClient();
  const { theme, setTheme } = useTheme();

  const [refreshCountdown, setRefreshCountdown] = useState(60);
  const [selectedCluster, setSelectedCluster] = useState<string | undefined>();
  const [search, setSearch] = useState("");
  const debouncedSearch = useDebounce(search, 300);
  
  const [sortField, setSortField] = useState<SortField>("avgInstoreTime");
  const [sortOrder, setSortOrder] = useState<SortOrder>("desc");

  // API Hooks
  const { 
    data: summaryData, 
    isLoading: isSummaryLoading,
    isError: isSummaryError,
    refetch: refetchSummary
  } = useGetDashboardSummary({ query: { enabled: true, queryKey: getGetDashboardSummaryQueryKey() } });

  const { 
    data: clustersData, 
    isLoading: isClustersLoading,
    isError: isClustersError,
    refetch: refetchClusters
  } = useGetClusters({ query: { enabled: true, queryKey: getGetClustersQueryKey() } });

  const { 
    data: storesData, 
    isLoading: isStoresLoading,
    isError: isStoresError,
    refetch: refetchStores
  } = useGetStores(
    { cluster: selectedCluster, search: debouncedSearch },
    { query: { enabled: true, queryKey: getGetStoresQueryKey({ cluster: selectedCluster, search: debouncedSearch }) } }
  );

  const hasError = isSummaryError || isClustersError || isStoresError;

  // Manual refresh
  const handleRefresh = () => {
    refetchSummary();
    refetchClusters();
    refetchStores();
    setRefreshCountdown(60);
  };

  // Auto refresh
  useEffect(() => {
    const interval = setInterval(() => {
      setRefreshCountdown((prev) => {
        if (prev <= 1) {
          handleRefresh();
          return 60;
        }
        return prev - 1;
      });
    }, 1000);
    return () => clearInterval(interval);
  }, [handleRefresh]);

  // Sort logic
  const handleSort = (field: SortField) => {
    if (sortField === field) {
      setSortOrder(sortOrder === "asc" ? "desc" : "asc");
    } else {
      setSortField(field);
      setSortOrder("desc");
    }
  };

  const sortedStores = storesData ? [...storesData].sort((a, b) => {
    const modifier = sortOrder === "asc" ? 1 : -1;
    if (a[sortField] < b[sortField]) return -1 * modifier;
    if (a[sortField] > b[sortField]) return 1 * modifier;
    return 0;
  }) : [];

  // Color helpers
  const getInstoreTimeColor = (time: number) => {
    if (time > 3.5) return "bg-red-500/20 text-red-500 hover:bg-red-500/30 border-red-500/50";
    if (time >= 2.5) return "bg-yellow-500/20 text-yellow-500 hover:bg-yellow-500/30 border-yellow-500/50";
    return "bg-green-500/20 text-green-500 hover:bg-green-500/30 border-green-500/50";
  };

  const getPpiColor = (ppi: number) => {
    if (ppi > 30) return "bg-red-500/20 text-red-500 hover:bg-red-500/30 border-red-500/50";
    if (ppi >= 20) return "bg-yellow-500/20 text-yellow-500 hover:bg-yellow-500/30 border-yellow-500/50";
    return "bg-green-500/20 text-green-500 hover:bg-green-500/30 border-green-500/50";
  };

  const getU2oColor = (u2o: number) => {
    if (u2o > 7.0) return "text-yellow-500";
    if (u2o < 5.0) return "text-green-500";
    return "";
  };

  return (
    <div className="min-h-screen bg-background text-foreground flex flex-col font-sans">
      {/* 1. Header Bar */}
      <header className="sticky top-0 z-50 flex items-center justify-between px-6 py-3 border-b border-border bg-background/95 backdrop-blur supports-[backdrop-filter]:bg-background/60">
        <div className="flex items-center gap-4">
          <div className="font-bold text-lg tracking-tight">az amazonLSN <span className="text-muted-foreground font-normal">/ WAREHOUSE OPS</span></div>
          <Badge variant="outline" className="bg-green-500/20 text-green-500 border-green-500/50 uppercase font-mono text-[10px] tracking-wider ml-4 rounded-full px-2 py-0.5">Live</Badge>
          {hasError && (
            <Badge variant="destructive" className="flex items-center gap-1 font-mono text-[10px] uppercase rounded-full">
              <AlertTriangle className="w-3 h-3" /> Error - check logs
            </Badge>
          )}
        </div>
        <div className="absolute left-1/2 -translate-x-1/2 font-semibold hidden md:block">
          Live In-Store Time Dashboard
        </div>
        <div className="flex items-center gap-3">
          <div className="text-xs font-mono text-muted-foreground mr-2">
            &lt; {refreshCountdown}s
          </div>
          <Button variant="ghost" size="icon" onClick={() => setTheme(theme === "dark" ? "light" : "dark")}>
            {theme === "dark" ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
          </Button>
          <Button onClick={handleRefresh} className="bg-orange-500 hover:bg-orange-600 text-white gap-2 h-8 text-xs font-semibold">
            <RefreshCw className="w-3 h-3" /> Refresh Now
          </Button>
        </div>
      </header>

      <main className="flex-1 p-6 flex flex-col gap-8 max-w-[1600px] mx-auto w-full">
        {/* 2. Cluster Spotlight */}
        <section>
          <div className="flex items-center gap-2 mb-4">
            <h2 className="text-sm font-bold text-muted-foreground tracking-widest uppercase">Cluster Spotlight</h2>
            <div className="w-1.5 h-1.5 rounded-full bg-green-500 animate-pulse"></div>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 xl:grid-cols-5 gap-4">
            {isClustersLoading ? (
              Array.from({ length: 5 }).map((_, i) => <Skeleton key={i} className="h-32 w-full rounded-xl" />)
            ) : clustersData?.map((cluster) => (
              <Card key={cluster.code} className="bg-card/50 backdrop-blur border-border/50 hover:border-primary/20 transition-colors shadow-sm cursor-pointer" onClick={() => setSelectedCluster(cluster.code === selectedCluster ? undefined : cluster.code)}>
                <CardHeader className="p-4 pb-2">
                  <CardTitle className="flex justify-between items-start text-base">
                    <span>{cluster.name}</span>
                  </CardTitle>
                  <div className="text-[10px] text-muted-foreground font-mono tracking-tighter truncate mt-1">
                    {cluster.storeCodes.join(' · ')}
                  </div>
                </CardHeader>
                <CardContent className="p-4 pt-0">
                  <div className="grid grid-cols-2 gap-y-4 gap-x-2 mt-4">
                    <div>
                      <div className="text-xs text-muted-foreground uppercase font-semibold">Orders</div>
                      <div className="text-xl font-bold font-mono">{cluster.totalOrders}</div>
                    </div>
                    <div>
                      <div className="text-xs text-muted-foreground uppercase font-semibold">Instore</div>
                      <div className="text-xl font-bold font-mono">{cluster.avgInstoreTime}</div>
                    </div>
                    <div>
                      <div className="text-xs text-muted-foreground uppercase font-semibold">U2O</div>
                      <div className="text-sm font-bold font-mono">{cluster.avgU2o}</div>
                    </div>
                    <div>
                      <div className="text-xs text-muted-foreground uppercase font-semibold">PPI</div>
                      <div className="text-sm font-bold font-mono">{cluster.avgPpi}</div>
                    </div>
                  </div>
                </CardContent>
              </Card>
            ))}
          </div>
        </section>

        {/* 3. Network Summary */}
        <section>
          <h2 className="text-sm font-bold text-muted-foreground tracking-widest uppercase mb-4">Network Summary</h2>
          <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-4">
            {isSummaryLoading ? (
              Array.from({ length: 6 }).map((_, i) => <Skeleton key={i} className="h-24 w-full rounded-xl" />)
            ) : summaryData && (
              <>
                <Card className="bg-card/30 border-border/50 shadow-sm flex flex-col justify-center p-4">
                  <div className="text-xs text-muted-foreground uppercase font-semibold mb-1">Today (IST)</div>
                  <div className="text-lg font-bold font-mono">{summaryData.date}</div>
                </Card>
                <Card className="bg-card/30 border-border/50 shadow-sm flex flex-col justify-center p-4">
                  <div className="text-xs text-muted-foreground uppercase font-semibold mb-1">Active Stores</div>
                  <div className="text-lg font-bold font-mono">{summaryData.activeStores}</div>
                </Card>
                <Card className="bg-card/30 border-border/50 shadow-sm flex flex-col justify-center p-4">
                  <div className="text-xs text-muted-foreground uppercase font-semibold mb-1">Total Orders</div>
                  <div className="text-lg font-bold font-mono">{summaryData.totalOrders.toLocaleString()}</div>
                </Card>
                <Card className="bg-card/30 border-border/50 shadow-sm flex flex-col justify-center p-4">
                  <div className="text-xs text-muted-foreground uppercase font-semibold mb-1">Avg Instore</div>
                  <div className="text-lg font-bold font-mono text-blue-500">{summaryData.avgInstoreTime} min</div>
                </Card>
                <Card className="bg-card/30 border-border/50 shadow-sm flex flex-col justify-center p-4">
                  <div className="text-xs text-muted-foreground uppercase font-semibold mb-1">Best Instore</div>
                  <div className="text-lg font-bold font-mono text-green-500">{summaryData.bestInstoreStore} <span className="text-sm text-muted-foreground ml-1">({summaryData.bestInstoreTime}m)</span></div>
                </Card>
                <Card className="bg-card/30 border-border/50 shadow-sm flex flex-col justify-center p-4">
                  <div className="text-xs text-muted-foreground uppercase font-semibold mb-1">Last Updated</div>
                  <div className="text-sm font-bold font-mono truncate">{summaryData.lastUpdated}</div>
                </Card>
              </>
            )}
          </div>
        </section>

        {/* 4. All Stores Performance */}
        <section className="flex-1 flex flex-col min-h-[500px]">
          <div className="flex flex-col md:flex-row md:items-center justify-between mb-4 gap-4">
            <div className="flex items-center gap-3">
              <h2 className="text-sm font-bold text-foreground tracking-widest uppercase">Store Rankings</h2>
              {!isStoresLoading && storesData && (
                <Badge variant="secondary" className="font-mono">{storesData.length}</Badge>
              )}
            </div>
            
            <div className="flex flex-wrap items-center gap-2">
              <div className="flex bg-muted/50 p-1 rounded-md">
                <Button 
                  variant={selectedCluster === undefined ? "secondary" : "ghost"} 
                  size="sm" 
                  className="h-7 text-xs px-3"
                  onClick={() => setSelectedCluster(undefined)}
                >
                  All
                </Button>
                {clustersData?.map(cluster => (
                  <Button 
                    key={cluster.code}
                    variant={selectedCluster === cluster.code ? "secondary" : "ghost"} 
                    size="sm" 
                    className="h-7 text-xs px-3"
                    onClick={() => setSelectedCluster(cluster.code)}
                  >
                    {cluster.name}
                  </Button>
                ))}
              </div>
              <div className="relative">
                <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
                <Input 
                  placeholder="Search store..." 
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  className="h-9 w-[200px] pl-9 bg-card"
                />
              </div>
            </div>
          </div>

          <div className="rounded-md border border-border/50 bg-card/30 overflow-hidden flex-1 flex flex-col">
            <div className="overflow-auto flex-1">
              <Table>
                <TableHeader className="sticky top-0 bg-card z-10 shadow-sm">
                  <TableRow className="hover:bg-transparent border-border/50">
                    <TableHead className="w-[80px] font-semibold text-xs uppercase cursor-pointer hover:text-foreground" onClick={() => handleSort("rank")}>
                      <div className="flex items-center gap-1">Rank {sortField === "rank" && (sortOrder === "asc" ? <ArrowUp className="w-3 h-3"/> : <ArrowDown className="w-3 h-3"/>)}</div>
                    </TableHead>
                    <TableHead className="font-semibold text-xs uppercase cursor-pointer hover:text-foreground" onClick={() => handleSort("store")}>
                      <div className="flex items-center gap-1">Store {sortField === "store" && (sortOrder === "asc" ? <ArrowUp className="w-3 h-3"/> : <ArrowDown className="w-3 h-3"/>)}</div>
                    </TableHead>
                    <TableHead className="font-semibold text-xs uppercase cursor-pointer hover:text-foreground" onClick={() => handleSort("completedOrders")}>
                      <div className="flex items-center gap-1 justify-end">Orders {sortField === "completedOrders" && (sortOrder === "asc" ? <ArrowUp className="w-3 h-3"/> : <ArrowDown className="w-3 h-3"/>)}</div>
                    </TableHead>
                    <TableHead className="font-semibold text-xs uppercase cursor-pointer hover:text-foreground bg-muted/30" onClick={() => handleSort("avgInstoreTime")}>
                      <div className="flex items-center gap-1 justify-end">Avg Instore (Min) {sortField === "avgInstoreTime" && (sortOrder === "asc" ? <ArrowUp className="w-3 h-3"/> : <ArrowDown className="w-3 h-3"/>)}</div>
                    </TableHead>
                    <TableHead className="font-semibold text-xs uppercase cursor-pointer hover:text-foreground" onClick={() => handleSort("avgU2o")}>
                      <div className="flex items-center gap-1 justify-end">Avg U2O {sortField === "avgU2o" && (sortOrder === "asc" ? <ArrowUp className="w-3 h-3"/> : <ArrowDown className="w-3 h-3"/>)}</div>
                    </TableHead>
                    <TableHead className="font-semibold text-xs uppercase cursor-pointer hover:text-foreground" onClick={() => handleSort("ppi")}>
                      <div className="flex items-center gap-1 justify-end">PPI (Sec/Item) {sortField === "ppi" && (sortOrder === "asc" ? <ArrowUp className="w-3 h-3"/> : <ArrowDown className="w-3 h-3"/>)}</div>
                    </TableHead>
                    <TableHead className="font-semibold text-xs uppercase cursor-pointer hover:text-foreground text-right" onClick={() => handleSort("pat")}>
                      <div className="flex items-center gap-1 justify-end">PAT (Min) {sortField === "pat" && (sortOrder === "asc" ? <ArrowUp className="w-3 h-3"/> : <ArrowDown className="w-3 h-3"/>)}</div>
                    </TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody className="font-mono text-sm">
                  {isStoresLoading ? (
                    Array.from({ length: 10 }).map((_, i) => (
                      <TableRow key={i}>
                        {Array.from({ length: 7 }).map((_, j) => (
                          <TableCell key={j}><Skeleton className="h-4 w-full" /></TableCell>
                        ))}
                      </TableRow>
                    ))
                  ) : sortedStores.length === 0 ? (
                    <TableRow>
                      <TableCell colSpan={7} className="text-center py-10 text-muted-foreground font-sans">
                        No stores found matching criteria.
                      </TableCell>
                    </TableRow>
                  ) : (
                    sortedStores.map((store) => (
                      <TableRow key={store.store} className="hover:bg-muted/30 border-border/50">
                        <TableCell className="text-muted-foreground">{store.rank}</TableCell>
                        <TableCell>
                          <div className="flex items-center gap-2">
                            <span className="font-bold text-foreground">{store.store}</span>
                            <span className="text-[10px] bg-muted px-1.5 py-0.5 rounded text-muted-foreground">{store.clusterCode}</span>
                          </div>
                        </TableCell>
                        <TableCell className="text-right">{store.completedOrders.toLocaleString()}</TableCell>
                        <TableCell className="text-right bg-muted/10 font-bold">
                          <Badge variant="outline" className={`px-2 py-0 h-6 text-xs ${getInstoreTimeColor(store.avgInstoreTime)}`}>
                            {store.avgInstoreTime.toFixed(1)}
                          </Badge>
                        </TableCell>
                        <TableCell className={`text-right font-semibold ${getU2oColor(store.avgU2o)}`}>{store.avgU2o.toFixed(1)}</TableCell>
                        <TableCell className="text-right">
                           <Badge variant="outline" className={`px-2 py-0 h-6 text-xs ${getPpiColor(store.ppi)}`}>
                            {store.ppi}
                          </Badge>
                        </TableCell>
                        <TableCell className="text-right text-muted-foreground">{store.pat}</TableCell>
                      </TableRow>
                    ))
                  )}
                </TableBody>
              </Table>
            </div>
          </div>
        </section>
      </main>
    </div>
  );
}
