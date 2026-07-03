import { Router } from "express";

const router = Router();

const today = new Date().toISOString().split("T")[0];
const now = new Date();
const timeStr = now.toLocaleTimeString("en-IN", {
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
  hour12: true,
  timeZone: "Asia/Kolkata",
});

const STORES: Array<{
  store: string;
  clusterCode: string;
  clusterName: string;
  completedOrders: number;
  avgInstoreTime: number;
  avgU2o: number;
  ppi: number;
  pat: number;
}> = [
  // Hemanth's cluster (sub-cluster of BLR)
  { store: "TBF3", clusterCode: "HEM", clusterName: "Hemanth's", completedOrders: 612, avgInstoreTime: 1.74, avgU2o: 5.85, ppi: 15.20, pat: 0.22 },
  { store: "TBF5", clusterCode: "HEM", clusterName: "Hemanth's", completedOrders: 798, avgInstoreTime: 1.68, avgU2o: 5.90, ppi: 14.80, pat: 0.19 },
  { store: "TBQ7", clusterCode: "HEM", clusterName: "Hemanth's", completedOrders: 613, avgInstoreTime: 2.93, avgU2o: 6.21, ppi: 25.20, pat: 0.51 },
  // Kushal's cluster (sub-cluster of BLR)
  { store: "TBF9", clusterCode: "KUS", clusterName: "Kushal's", completedOrders: 701, avgInstoreTime: 2.15, avgU2o: 5.45, ppi: 18.30, pat: 0.28 },
  { store: "TBH4", clusterCode: "KUS", clusterName: "Kushal's", completedOrders: 488, avgInstoreTime: 2.32, avgU2o: 5.52, ppi: 19.40, pat: 0.35 },
  { store: "TBS4", clusterCode: "KUS", clusterName: "Kushal's", completedOrders: 527, avgInstoreTime: 2.95, avgU2o: 5.64, ppi: 28.49, pat: 0.27 },
  { store: "TBK7", clusterCode: "KUS", clusterName: "Kushal's", completedOrders: 433, avgInstoreTime: 2.94, avgU2o: 5.60, ppi: 28.01, pat: 0.83 },
  { store: "TBQ6", clusterCode: "KUS", clusterName: "Kushal's", completedOrders: 407, avgInstoreTime: 3.10, avgU2o: 5.87, ppi: 28.19, pat: 0.38 },
  // Mumbai cluster
  { store: "TMA4", clusterCode: "MUM", clusterName: "Mumbai", completedOrders: 892, avgInstoreTime: 1.51, avgU2o: 5.88, ppi: 13.40, pat: 0.18 },
  { store: "TMA7", clusterCode: "MUM", clusterName: "Mumbai", completedOrders: 734, avgInstoreTime: 1.82, avgU2o: 6.00, ppi: 15.70, pat: 0.24 },
  { store: "TMB2", clusterCode: "MUM", clusterName: "Mumbai", completedOrders: 561, avgInstoreTime: 2.10, avgU2o: 5.75, ppi: 17.90, pat: 0.31 },
  { store: "TMB5", clusterCode: "MUM", clusterName: "Mumbai", completedOrders: 648, avgInstoreTime: 2.23, avgU2o: 6.10, ppi: 18.60, pat: 0.27 },
  { store: "TMF7", clusterCode: "MUM", clusterName: "Mumbai", completedOrders: 799, avgInstoreTime: 2.99, avgU2o: 6.56, ppi: 21.01, pat: 4.32 },
  { store: "TMH3", clusterCode: "MUM", clusterName: "Mumbai", completedOrders: 422, avgInstoreTime: 2.42, avgU2o: 5.95, ppi: 20.30, pat: 0.45 },
  { store: "TMJ6", clusterCode: "MUM", clusterName: "Mumbai", completedOrders: 511, avgInstoreTime: 2.58, avgU2o: 6.03, ppi: 21.50, pat: 0.52 },
  { store: "TMK1", clusterCode: "MUM", clusterName: "Mumbai", completedOrders: 384, avgInstoreTime: 2.67, avgU2o: 6.20, ppi: 22.40, pat: 0.39 },
  { store: "TML9", clusterCode: "MUM", clusterName: "Mumbai", completedOrders: 621, avgInstoreTime: 1.95, avgU2o: 5.91, ppi: 16.80, pat: 0.29 },
  // Delhi cluster
  { store: "TDA3", clusterCode: "DEL", clusterName: "Delhi", completedOrders: 743, avgInstoreTime: 1.88, avgU2o: 6.30, ppi: 16.20, pat: 0.23 },
  { store: "TDA8", clusterCode: "DEL", clusterName: "Delhi", completedOrders: 526, avgInstoreTime: 2.05, avgU2o: 6.42, ppi: 17.50, pat: 0.34 },
  { store: "TDB9", clusterCode: "DEL", clusterName: "Delhi", completedOrders: 387, avgInstoreTime: 2.81, avgU2o: 6.79, ppi: 21.87, pat: 0.65 },
  { store: "TDC2", clusterCode: "DEL", clusterName: "Delhi", completedOrders: 468, avgInstoreTime: 2.44, avgU2o: 6.55, ppi: 20.10, pat: 0.48 },
  { store: "TDC7", clusterCode: "DEL", clusterName: "Delhi", completedOrders: 592, avgInstoreTime: 2.19, avgU2o: 6.38, ppi: 18.90, pat: 0.37 },
  { store: "TDF4", clusterCode: "DEL", clusterName: "Delhi", completedOrders: 315, avgInstoreTime: 2.60, avgU2o: 6.61, ppi: 21.30, pat: 0.55 },
  { store: "TDH1", clusterCode: "DEL", clusterName: "Delhi", completedOrders: 441, avgInstoreTime: 2.35, avgU2o: 6.48, ppi: 19.60, pat: 0.42 },
  { store: "TDJ5", clusterCode: "DEL", clusterName: "Delhi", completedOrders: 503, avgInstoreTime: 2.71, avgU2o: 6.70, ppi: 22.80, pat: 0.61 },
  // Bangalore cluster
  { store: "TBH3", clusterCode: "BLR", clusterName: "Bangalore", completedOrders: 733, avgInstoreTime: 2.93, avgU2o: 7.10, ppi: 20.30, pat: 1.53 },
  { store: "TBI7", clusterCode: "BLR", clusterName: "Bangalore", completedOrders: 470, avgInstoreTime: 2.75, avgU2o: 6.71, ppi: 22.01, pat: 0.30 },
  { store: "TBJ9", clusterCode: "BLR", clusterName: "Bangalore", completedOrders: 641, avgInstoreTime: 4.88, avgU2o: 6.18, ppi: 44.76, pat: 0.28 },
  { store: "TBM4", clusterCode: "BLR", clusterName: "Bangalore", completedOrders: 614, avgInstoreTime: 2.70, avgU2o: 6.89, ppi: 20.20, pat: 2.86 },
  { store: "TSF8", clusterCode: "BLR", clusterName: "Bangalore", completedOrders: 465, avgInstoreTime: 3.80, avgU2o: 6.02, ppi: 34.08, pat: 0.44 },
];

function getRankedStores(stores: typeof STORES) {
  return [...stores]
    .sort((a, b) => b.avgInstoreTime - a.avgInstoreTime)
    .map((store, idx) => ({
      rank: stores.length - idx,
      date: today,
      store: store.store,
      clusterCode: store.clusterCode,
      clusterName: store.clusterName,
      completedOrders: store.completedOrders,
      avgInstoreTime: store.avgInstoreTime,
      avgU2o: store.avgU2o,
      ppi: store.ppi,
      pat: store.pat,
    }));
}

router.get("/dashboard/summary", (_req, res) => {
  const ranked = getRankedStores(STORES);
  const best = ranked[ranked.length - 1];
  const totalOrders = STORES.reduce((s, st) => s + st.completedOrders, 0);
  const avgInstore =
    STORES.reduce((s, st) => s + st.avgInstoreTime, 0) / STORES.length;

  res.json({
    date: today,
    activeStores: STORES.length,
    totalOrders,
    avgInstoreTime: Math.round(avgInstore * 100) / 100,
    bestInstoreStore: best.store,
    bestInstoreTime: best.avgInstoreTime,
    lastUpdated: timeStr,
  });
});

router.get("/dashboard/clusters", (_req, res) => {
  const clusterDefs = [
    {
      name: "Hemanth's Cluster",
      code: "HEM",
      storeCodes: ["TBF3", "TBF5", "TBQ7"],
    },
    {
      name: "Kushal's Cluster",
      code: "KUS",
      storeCodes: ["TBF9", "TBH4", "TBS4", "TBK7", "TBQ6"],
    },
    {
      name: "Mumbai",
      code: "MUM",
      storeCodes: ["TMA4", "TMA7", "TMB2", "TMB5", "TMF7", "TMH3", "TMJ6", "TMK1", "TML9"],
    },
    {
      name: "Delhi",
      code: "DEL",
      storeCodes: ["TDA3", "TDA8", "TDB9", "TDC2", "TDC7", "TDF4", "TDH1", "TDJ5"],
    },
    {
      name: "Bangalore",
      code: "BLR",
      storeCodes: ["TBH3", "TBI7", "TBJ9", "TBM4", "TSF8", "TBF3", "TBF5", "TBQ7", "TBF9", "TBH4", "TBS4", "TBK7", "TBQ6", "TBH3"],
    },
  ];

  const result = clusterDefs.map((cluster) => {
    const clusterStores = STORES.filter((s) =>
      cluster.code === "BLR"
        ? ["BLR", "HEM", "KUS"].includes(s.clusterCode)
        : s.clusterCode === cluster.code
    );
    const totalOrders = clusterStores.reduce(
      (sum, s) => sum + s.completedOrders,
      0
    );
    const avgU2o =
      clusterStores.reduce((sum, s) => sum + s.avgU2o, 0) /
      Math.max(clusterStores.length, 1);
    const avgInstore =
      clusterStores.reduce((sum, s) => sum + s.avgInstoreTime, 0) /
      Math.max(clusterStores.length, 1);
    const avgPpi =
      clusterStores.reduce((sum, s) => sum + s.ppi, 0) /
      Math.max(clusterStores.length, 1);

    return {
      name: cluster.name,
      code: cluster.code,
      storeCount: cluster.storeCodes.length,
      storeCodes: cluster.storeCodes,
      totalOrders,
      avgU2o: Math.round(avgU2o * 100) / 100,
      avgInstoreTime: (Math.round(avgInstore * 100) / 100).toFixed(2) + "m",
      avgPpi: Math.round(avgPpi * 100) / 100,
    };
  });

  res.json(result);
});

router.get("/dashboard/stores", (req, res) => {
  const { cluster, search } = req.query as {
    cluster?: string;
    search?: string;
  };

  let filtered = STORES;

  if (cluster) {
    filtered = filtered.filter((s) => s.clusterCode === cluster);
  }

  if (search) {
    const q = (search as string).toLowerCase();
    filtered = filtered.filter((s) => s.store.toLowerCase().includes(q));
  }

  const ranked = getRankedStores(filtered);
  res.json(ranked);
});

export default router;
