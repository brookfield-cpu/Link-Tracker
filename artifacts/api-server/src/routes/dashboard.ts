import { Router } from "express";
import { logger } from "../lib/logger";

const router = Router();

// ── Retool config ──────────────────────────────────────────────────────────
const APP_URL = "https://lsn.retool.com/app/amazonquick-store-portal";
const QUERY_URL =
  "https://lsn.retool.com/api/pages/uuids/644f7cc8-a1c9-11ef-8d91-fbdebd641690/query?queryName=get_order_details";

const STORE_IDS = [
  2734, 4099, 2736, 4101, 3494, 3491, 3495, 3712, 3812, 3813,
  3822, 4042, 4003, 4054, 4123, 4135, 3992, 3997, 3826, 4140,
  4146, 4176, 4092, 4093, 3838, 4049, 4035, 4078, 4215, 4204,
  4033, 4081, 4224,
];

// ── Cluster definitions ────────────────────────────────────────────────────
const HEM_STORES = new Set(["TBF3", "TBF5", "TBQ7"]);
const KUS_STORES = new Set(["TBF9", "TBH4", "TBS4", "TBK7", "TBQ6"]);

function getCluster(storeName: string): { code: string; name: string } {
  const s = storeName.toUpperCase().trim();
  if (HEM_STORES.has(s)) return { code: "HEM", name: "Hemanth's Cluster" };
  if (KUS_STORES.has(s)) return { code: "KUS", name: "Kushal's Cluster" };
  if (s.startsWith("TM")) return { code: "MUM", name: "Mumbai" };
  if (s.startsWith("TD")) return { code: "DEL", name: "Delhi" };
  return { code: "BLR", name: "Bangalore" };
}

// ── Types ──────────────────────────────────────────────────────────────────
interface StoreRow {
  store: string;
  clusterCode: string;
  clusterName: string;
  date: string;
  completedOrders: number;
  avgInstoreTime: number;
  avgU2o: number;
  avgPackingTime: number;
  ppi: number;
  pat: number;
}

// ── Cache ──────────────────────────────────────────────────────────────────
interface Cache {
  stores: StoreRow[];
  fetchedAt: Date;
  error: string | null;
}
let cache: Cache | null = null;
let refreshing = false;

// ── Helpers matching the Google Apps Script exactly ───────────────────────
function getValue(row: Record<string, unknown>, keys: string[]): string {
  const norm: Record<string, unknown> = {};
  for (const k in row) {
    norm[k.toLowerCase().replace(/[\s_-]/g, "")] = row[k];
  }
  for (const key of keys) {
    const nk = key.toLowerCase().replace(/[\s_-]/g, "");
    if (norm[nk] !== undefined && norm[nk] !== null && norm[nk] !== "") {
      return String(norm[nk]);
    }
  }
  return "";
}

function parseAnyDate(value: unknown): Date | null {
  if (!value) return null;
  if (value instanceof Date && !isNaN(value.getTime())) return value;

  if (
    typeof value === "number" ||
    (!isNaN(Number(value)) &&
      !String(value).includes("-") &&
      !String(value).includes("/"))
  ) {
    let num = Number(value);
    if (num < 10_000_000_000) num *= 1000;
    return new Date(num);
  }

  let text = String(value).trim();

  if (text.includes("T") || text.includes("Z")) {
    if (text.endsWith("Z")) text = text.slice(0, -1);
    if (!text.includes("+")) text += "+05:30";
    const d = new Date(text);
    if (!isNaN(d.getTime())) return d;
  }

  const slashMatch = text.match(
    /^(\d{1,2})\/(\d{1,2})\/(\d{4})\s+(\d{1,2}):(\d{1,2}):(\d{1,2})/
  );
  if (slashMatch) {
    return new Date(
      `${slashMatch[3]}-${slashMatch[2].padStart(2, "0")}-${slashMatch[1].padStart(2, "0")}T${slashMatch[4].padStart(2, "0")}:${slashMatch[5].padStart(2, "0")}:${slashMatch[6].padStart(2, "0")}.000+05:30`
    );
  }

  const dashMatch = text.match(
    /^(\d{4})-(\d{2})-(\d{2})\s+(\d{2}):(\d{2}):(\d{2})/
  );
  if (dashMatch) {
    return new Date(
      `${dashMatch[1]}-${dashMatch[2]}-${dashMatch[3]}T${dashMatch[4]}:${dashMatch[5]}:${dashMatch[6]}.000+05:30`
    );
  }

  const fb = new Date(text);
  return !isNaN(fb.getTime()) ? fb : null;
}

function extractRows(json: unknown): Record<string, unknown>[] {
  if (!json || typeof json !== "object") return [];
  const j = json as Record<string, unknown>;

  if (Array.isArray(j.data)) return j.data as Record<string, unknown>[];
  if (j.data && Array.isArray((j.data as Record<string, unknown>).result))
    return (j.data as Record<string, unknown>).result as Record<string, unknown>[];
  if (Array.isArray((j.queryResult as Record<string, unknown>)?.data))
    return (j.queryResult as Record<string, unknown>).data as Record<string, unknown>[];
  if (Array.isArray((j.result as Record<string, unknown>)?.data))
    return (j.result as Record<string, unknown>).data as Record<string, unknown>[];
  if (Array.isArray((j.data as Record<string, unknown>)?.data))
    return (j.data as Record<string, unknown>).data as Record<string, unknown>[];
  if (
    Array.isArray(
      (
        (j.queryResult as Record<string, unknown>)
          ?.data as Record<string, unknown>
      )?.rows
    )
  )
    return (
      (j.queryResult as Record<string, unknown>)
        .data as Record<string, unknown>
    ).rows as Record<string, unknown>[];

  // __retoolWrappedQuery__ columnar format
  if (j.__retoolWrappedQuery__ === true && j.queryData) {
    const qd = j.queryData as Record<string, unknown[]>;
    const headers = Object.keys(qd);
    if (!headers.length) return [];
    const rowCount = qd[headers[0]].length;
    const rows: Record<string, unknown>[] = [];
    for (let i = 0; i < rowCount; i++) {
      const row: Record<string, unknown> = {};
      headers.forEach((h) => { row[h] = qd[h][i]; });
      rows.push(row);
    }
    return rows;
  }
  return [];
}

// ── Retool authentication ──────────────────────────────────────────────────
async function loginRetool(): Promise<{
  cookie: string;
  accessToken: string;
  xsrfToken: string;
}> {
  const email = process.env.RETOOL_EMAIL;
  const password = process.env.RETOOL_PASSWORD;
  if (!email || !password) throw new Error("RETOOL_EMAIL / RETOOL_PASSWORD not set");

  const loginRes = await fetch("https://lsn.retool.com/api/login", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      accept: "*/*",
      origin: "https://lsn.retool.com",
      referer: APP_URL,
      "user-agent": "Mozilla/5.0",
    },
    body: JSON.stringify({ email, password }),
  });

  const loginJson = (await loginRes.json()) as Record<string, string>;
  if (!loginJson.authUrl || !loginJson.authorizationToken) {
    throw new Error(`Retool login failed: ${JSON.stringify(loginJson)}`);
  }

  const authRes = await fetch(loginJson.authUrl, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      accept: "*/*",
      origin: "https://lsn.retool.com",
      referer: APP_URL,
      "user-agent": "Mozilla/5.0",
    },
    body: JSON.stringify({ authorizationToken: loginJson.authorizationToken }),
    redirect: "manual",
  });

  const rawCookies = authRes.headers.getSetCookie?.() ?? [];
  const cookie = rawCookies.map((c) => c.split(";")[0]).join("; ");

  const accessToken = cookie.match(/accessToken=([^;]+)/)?.[1] ?? "";
  const xsrfToken = cookie.match(/xsrfToken=([^;]+)/)?.[1] ?? "";

  return { cookie, accessToken, xsrfToken };
}

// ── Core data fetch ────────────────────────────────────────────────────────
async function fetchRetoolData(): Promise<StoreRow[]> {
  const auth = await loginRetool();

  const today = new Date();
  const dateStr = today.toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" }); // yyyy-MM-dd

  const allRawRows: Record<string, unknown>[] = [];
  const batchSize = 5;

  for (let i = 0; i < STORE_IDS.length; i += batchSize) {
    const storeBatch = STORE_IDS.slice(i, i + batchSize);

    const payload = {
      userParams: {
        queryParams: {
          0: 582576,
          1: 22411,
          2: dateStr,
          3: dateStr,
          4: false,
          5: storeBatch,
          6: true,
          7: "",
          length: 8,
        },
        databaseNameOverrideParams: { length: 0 },
        databaseHostOverrideParams: { length: 0 },
        databaseUsernameOverrideParams: { length: 0 },
        databasePasswordOverrideParams: { length: 0 },
      },
      queryType: "SqlQueryUnified",
      environment: "production",
      showLatest: false,
      isEditorMode: false,
      frontendVersion: "1",
      releaseVersion: null,
      includeQueryExecutionMetadata: true,
      streamResponse: false,
      isEmbedded: false,
    };

    try {
      const res = await fetch(QUERY_URL, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          accept: "*/*",
          origin: "https://lsn.retool.com",
          referer: APP_URL,
          cookie: auth.cookie,
          "x-xsrf-token": auth.xsrfToken,
          authorization: `Bearer ${auth.accessToken}`,
          timestamp: String(Date.now()),
          "x-retool-client-version": "3.391.0-8ce84d7 (Build 337755)",
          "user-agent":
            "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/148.0.0.0 Safari/537.36",
        },
        body: JSON.stringify(payload),
      });

      if (res.ok) {
        const json = await res.json();
        const rows = extractRows(json);
        rows.forEach((r) => {
          (r as Record<string, unknown>).report_date = dateStr;
          allRawRows.push(r);
        });
      } else {
        logger.warn({ status: res.status, batch: i }, "Retool batch fetch failed");
      }
    } catch (err) {
      logger.warn({ err, batch: i }, "Retool batch error");
    }

    // Small delay between batches
    await new Promise((r) => setTimeout(r, 300));
  }

  // ── Aggregate — identical to writeStoreWiseSummary in the script ──────────
  interface StoreSummary {
    date: string;
    storeName: string;
    orderIds: Record<string, boolean>;
    orderCount: number;
    instoreTotal: number;
    instoreCount: number;
    packingTotal: number;
    packingCount: number;
    patTotal: number;
    patCount: number;
    totalAmount: number;
    totalCount: number;
  }

  const summary: Record<string, StoreSummary> = {};

  for (const row of allRawRows) {
    const store =
      getValue(row, ["store_name", "storeName", "Store", "warehouse_name"]) ||
      "UNKNOWN";
    const dateKey = String(row.report_date || "UNKNOWN");
    const orderId =
      getValue(row, ["lsn_order_id", "amazon_order_id", "order_id", "orderId", "id"]) || "";

    const createdAtRaw = getValue(row, [
      "created_time", "created_at", "createdAt", "order_created_at",
    ]);
    const packagedAtRaw = getValue(row, [
      "staged_time", "staged_at", "stagedAt", "packaged_time", "packaged_at", "packed_at",
    ]);
    const acceptedAtRaw = getValue(row, [
      "accepted_time", "accepted_at", "acceptedAt",
      "picking_started_at", "pick_started_at", "picker_accepted_at",
      "assignment_time", "assigned_at", "assignedAt",
    ]);

    const total = Number(getValue(row, ["total", "total_amount", "amount"]) || 0);

    const createdAt = parseAnyDate(createdAtRaw);
    const packagedAt = parseAnyDate(packagedAtRaw);
    const acceptedAt = parseAnyDate(acceptedAtRaw);

    // Instore time: created → staged (minutes)
    let instoreMinutes: number | null = null;
    if (createdAt && packagedAt) {
      const diffMs = packagedAt.getTime() - createdAt.getTime();
      instoreMinutes = diffMs / 1000 / 60;
    }

    // Packing time: accepted → staged (seconds)
    let packingSeconds: number | null = null;
    if (acceptedAt && packagedAt) {
      const diffMs = packagedAt.getTime() - acceptedAt.getTime();
      packingSeconds = diffMs / 1000;
      if (packingSeconds < 0) packingSeconds = null;
    }

    // PAT: created → accepted (minutes)
    let patMinutes: number | null = null;
    if (createdAt && acceptedAt) {
      const diffMs = acceptedAt.getTime() - createdAt.getTime();
      patMinutes = diffMs / 1000 / 60;
      if (patMinutes < 0) patMinutes = null;
    }

    const compositeKey = `${dateKey}_${store}`;
    if (!summary[compositeKey]) {
      summary[compositeKey] = {
        date: dateKey,
        storeName: store,
        orderIds: {},
        orderCount: 0,
        instoreTotal: 0,
        instoreCount: 0,
        packingTotal: 0,
        packingCount: 0,
        patTotal: 0,
        patCount: 0,
        totalAmount: 0,
        totalCount: 0,
      };
    }

    const g = summary[compositeKey];
    if (orderId) {
      g.orderIds[orderId] = true;
    } else {
      g.orderCount += 1;
    }

    if (instoreMinutes !== null && !isNaN(instoreMinutes) && instoreMinutes >= 0) {
      g.instoreTotal += instoreMinutes;
      g.instoreCount += 1;
    }
    if (packingSeconds !== null && !isNaN(packingSeconds)) {
      g.packingTotal += packingSeconds;
      g.packingCount += 1;
    }
    if (patMinutes !== null && !isNaN(patMinutes)) {
      g.patTotal += patMinutes;
      g.patCount += 1;
    }
    if (total > 0) {
      g.totalAmount += total;
      g.totalCount += 1;
    }
  }

  // ── Build final rows ──────────────────────────────────────────────────────
  const rows: StoreRow[] = Object.values(summary).map((s) => {
    const completedOrders =
      Object.keys(s.orderIds).length > 0
        ? Object.keys(s.orderIds).length
        : s.orderCount;
    const avgInstoreTime =
      s.instoreCount > 0
        ? Math.round((s.instoreTotal / s.instoreCount) * 100) / 100
        : 0;
    const avgU2o =
      s.totalCount > 0
        ? Math.round((s.totalAmount / s.totalCount) * 100) / 100
        : 0;
    const avgPackingTime =
      s.packingCount > 0
        ? Math.round((s.packingTotal / s.packingCount) * 100) / 100
        : 0;
    // PPI = Avg Packing Time (sec) / Avg U2O
    const ppi = avgU2o > 0 ? Math.round((avgPackingTime / avgU2o) * 100) / 100 : 0;
    const pat =
      s.patCount > 0
        ? Math.round((s.patTotal / s.patCount) * 100) / 100
        : 0;

    const cluster = getCluster(s.storeName);
    return {
      store: s.storeName.toUpperCase(),
      clusterCode: cluster.code,
      clusterName: cluster.name,
      date: s.date,
      completedOrders,
      avgInstoreTime,
      avgU2o,
      avgPackingTime,
      ppi,
      pat,
    };
  });

  // Sort descending by completed orders (same as the script's output order)
  rows.sort((a, b) => b.completedOrders - a.completedOrders);
  return rows;
}

// ── Cache refresh ──────────────────────────────────────────────────────────
async function refreshCache(): Promise<void> {
  if (refreshing) return;
  refreshing = true;
  try {
    logger.info("Refreshing Retool data…");
    const stores = await fetchRetoolData();
    const now = new Date();
    cache = { stores, fetchedAt: now, error: null };
    logger.info({ storeCount: stores.length }, "Retool data refreshed");
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    logger.error({ err }, "Retool fetch failed");
    if (!cache) cache = { stores: [], fetchedAt: new Date(), error: msg };
    else cache.error = msg;
  } finally {
    refreshing = false;
  }
}

// Kick off on startup, then every 60 s
refreshCache();
setInterval(refreshCache, 60_000);

// ── Helpers ────────────────────────────────────────────────────────────────
function getISTTimeStr(): string {
  return new Date().toLocaleTimeString("en-IN", {
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: true,
    timeZone: "Asia/Kolkata",
  });
}

function getRankedStores(stores: StoreRow[]) {
  return [...stores]
    .sort((a, b) => b.avgInstoreTime - a.avgInstoreTime)
    .map((store, idx, arr) => ({
      rank: arr.length - idx,
      date: store.date,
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

// ── Routes ─────────────────────────────────────────────────────────────────
router.get("/dashboard/summary", (_req, res) => {
  const stores = cache?.stores ?? [];
  const ranked = getRankedStores(stores);
  const best = ranked[ranked.length - 1];
  const totalOrders = stores.reduce((s, st) => s + st.completedOrders, 0);
  const avgInstore =
    stores.length > 0
      ? stores.reduce((s, st) => s + st.avgInstoreTime, 0) / stores.length
      : 0;

  const today = new Date().toLocaleDateString("en-CA", {
    timeZone: "Asia/Kolkata",
  });

  res.json({
    date: today,
    activeStores: stores.length,
    totalOrders,
    avgInstoreTime: Math.round(avgInstore * 100) / 100,
    bestInstoreStore: best?.store ?? "—",
    bestInstoreTime: best?.avgInstoreTime ?? 0,
    lastUpdated: getISTTimeStr(),
    error: cache?.error ?? null,
    fetchedAt: cache?.fetchedAt ?? null,
  });
});

router.get("/dashboard/clusters", (_req, res) => {
  const stores = cache?.stores ?? [];

  const clusterDefs = [
    { name: "Hemanth's Cluster", code: "HEM", storeCodes: ["TBF3", "TBF5", "TBQ7"] },
    { name: "Kushal's Cluster", code: "KUS", storeCodes: ["TBF9", "TBH4", "TBS4", "TBK7", "TBQ6"] },
    { name: "Mumbai", code: "MUM", storeCodes: [] as string[] },
    { name: "Delhi", code: "DEL", storeCodes: [] as string[] },
    { name: "Bangalore", code: "BLR", storeCodes: [] as string[] },
  ];

  // Fill dynamic store codes from live data
  stores.forEach((s) => {
    const def = clusterDefs.find((c) => c.code === s.clusterCode);
    if (
      def &&
      !def.storeCodes.includes(s.store) &&
      s.clusterCode !== "HEM" &&
      s.clusterCode !== "KUS"
    ) {
      def.storeCodes.push(s.store);
    }
  });

  const result = clusterDefs.map((cluster) => {
    const cs = stores.filter((s) =>
      cluster.code === "BLR"
        ? ["BLR", "HEM", "KUS"].includes(s.clusterCode)
        : s.clusterCode === cluster.code
    );
    const totalOrders = cs.reduce((sum, s) => sum + s.completedOrders, 0);
    const n = Math.max(cs.length, 1);
    const avgU2o = Math.round((cs.reduce((sum, s) => sum + s.avgU2o, 0) / n) * 100) / 100;
    const avgInstore = Math.round((cs.reduce((sum, s) => sum + s.avgInstoreTime, 0) / n) * 100) / 100;
    const avgPpi = Math.round((cs.reduce((sum, s) => sum + s.ppi, 0) / n) * 100) / 100;

    return {
      name: cluster.name,
      code: cluster.code,
      storeCount:
        cluster.code === "BLR"
          ? stores.filter((s) => ["BLR", "HEM", "KUS"].includes(s.clusterCode)).length
          : cs.length,
      storeCodes: cluster.storeCodes,
      totalOrders,
      avgU2o,
      avgInstoreTime: avgInstore.toFixed(2) + "m",
      avgPpi,
    };
  });

  res.json(result);
});

router.get("/dashboard/stores", (req, res) => {
  const { cluster, search } = req.query as { cluster?: string; search?: string };
  const stores = cache?.stores ?? [];

  let filtered = stores;
  if (cluster) {
    filtered = filtered.filter((s) =>
      cluster === "BLR"
        ? ["BLR", "HEM", "KUS"].includes(s.clusterCode)
        : s.clusterCode === cluster
    );
  }
  if (search) {
    const q = search.toLowerCase();
    filtered = filtered.filter((s) => s.store.toLowerCase().includes(q));
  }

  res.json(getRankedStores(filtered));
});

// Manual refresh endpoint
router.post("/dashboard/refresh", (_req, res) => {
  refreshCache();
  res.json({ ok: true, message: "Refresh triggered" });
});

export default router;
