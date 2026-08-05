import { Router } from "express";
import { logger } from "../lib/logger";
import { db, storeDailyMetricsTable, storeHourlyMetricsTable } from "@workspace/db";
import { eq, and, gte, lte, sql } from "drizzle-orm";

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

// ── Cluster / area definitions ─────────────────────────────────────────────
const HEM_STORES = new Set(["TBF3", "TBF5", "TBQ7", "TBQ6", "TBH4"]);
const KUS_STORES = new Set(["TBF9", "TBK7", "TBS4"]);

function getCluster(storeName: string): { code: string; name: string } {
  const s = storeName.toUpperCase().trim();
  if (HEM_STORES.has(s)) return { code: "HEM", name: "Hemanth's Cluster" };
  if (KUS_STORES.has(s)) return { code: "KUS", name: "Kushal's Cluster" };
  if (s.startsWith("TM")) return { code: "MUM", name: "Mumbai" };
  if (s.startsWith("TD")) return { code: "DEL", name: "Delhi" };
  return { code: "BLR", name: "Bangalore" };
}

// ── Types ──────────────────────────────────────────────────────────────────
interface RawRow {
  store: string;
  area: string;
  date: string;           // YYYY-MM-DD
  orderId: string;
  hourIST: number;        // 0–23 (IST hour from createdAt)
  instoreMinutes: number | null;
  packingSeconds: number | null;
  patMinutes: number | null;
  units: number;          // item count (from `total` field)
}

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

// ── Hourly aggregated type ────────────────────────────────────────────────
interface StoreHourlyRow {
  store: string;
  clusterCode: string;
  clusterName: string;
  date: string;
  hour: number;          // 0–23 IST
  orders: number;
  units: number;
  avgInstoreTime: number | null;
  u2o: number;
}

// ── Caches ────────────────────────────────────────────────────────────────
interface DayCache {
  rawRows: RawRow[];
  stores: StoreRow[];
  fetchedAt: Date;
}
const dayCache    = new Map<string, DayCache>();         // key = "YYYY-MM-DD"
const hourlyCache = new Map<string, StoreHourlyRow[]>(); // key = "YYYY-MM-DD"
let refreshing = false;
let lastError: string | null = null;

// ── Retool helpers ────────────────────────────────────────────────────────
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
  const dashMatch = text.match(/^(\d{4})-(\d{2})-(\d{2})\s+(\d{2}):(\d{2}):(\d{2})/);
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

function getISTHour(date: Date): number {
  const ist = new Date(date.toLocaleString("en-US", { timeZone: "Asia/Kolkata" }));
  return ist.getHours();
}

async function loginRetool(): Promise<{ cookie: string; accessToken: string; xsrfToken: string }> {
  const email = process.env.RETOOL_EMAIL;
  const password = process.env.RETOOL_PASSWORD;
  if (!email || !password) throw new Error("RETOOL_EMAIL / RETOOL_PASSWORD not set");

  const loginRes = await fetch("https://lsn.retool.com/api/login", {
    method: "POST",
    headers: { "content-type": "application/json", accept: "*/*", origin: "https://lsn.retool.com", referer: APP_URL, "user-agent": "Mozilla/5.0" },
    body: JSON.stringify({ email, password }),
  });
  const loginJson = (await loginRes.json()) as Record<string, string>;
  if (!loginJson.authUrl || !loginJson.authorizationToken) {
    throw new Error(`Retool login failed: ${JSON.stringify(loginJson)}`);
  }

  const authRes = await fetch(loginJson.authUrl, {
    method: "POST",
    headers: { "content-type": "application/json", accept: "*/*", origin: "https://lsn.retool.com", referer: APP_URL, "user-agent": "Mozilla/5.0" },
    body: JSON.stringify({ authorizationToken: loginJson.authorizationToken }),
    redirect: "manual",
  });

  const rawCookies = authRes.headers.getSetCookie?.() ?? [];
  const cookie = rawCookies.map((c) => c.split(";")[0]).join("; ");
  const accessToken = cookie.match(/accessToken=([^;]+)/)?.[1] ?? "";
  const xsrfToken = cookie.match(/xsrfToken=([^;]+)/)?.[1] ?? "";
  return { cookie, accessToken, xsrfToken };
}

// ── Core: fetch raw order rows from Retool for a date range ───────────────
async function fetchRetoolRawRows(
  dateFrom: string,
  dateTo: string
): Promise<Record<string, unknown>[]> {
  let auth = await loginRetool();
  const allRawRows: Record<string, unknown>[] = [];
  const batchSize = 5;

  for (let i = 0; i < STORE_IDS.length; i += batchSize) {
    const storeBatch = STORE_IDS.slice(i, i + batchSize);
    const payload = {
      userParams: {
        queryParams: { 0: 582576, 1: 22411, 2: dateFrom, 3: dateTo, 4: false, 5: storeBatch, 6: true, 7: "", length: 8 },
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

    const makeHeaders = (a: typeof auth) => ({
      "content-type": "application/json", accept: "*/*",
      origin: "https://lsn.retool.com", referer: APP_URL,
      cookie: a.cookie, "x-xsrf-token": a.xsrfToken,
      authorization: `Bearer ${a.accessToken}`,
      timestamp: String(Date.now()),
      "x-retool-client-version": "3.391.0-8ce84d7 (Build 337755)",
      "user-agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36",
    });

    try {
      let res = await fetch(QUERY_URL, {
        method: "POST",
        headers: makeHeaders(auth),
        body: JSON.stringify(payload),
      });

      // ── 401 auto-recovery: re-login once and retry the batch ──────────
      if (res.status === 401) {
        logger.warn({ batch: i }, "Retool 401 — re-authenticating and retrying batch");
        try {
          auth = await loginRetool();
          res = await fetch(QUERY_URL, {
            method: "POST",
            headers: makeHeaders(auth),
            body: JSON.stringify(payload),
          });
        } catch (reAuthErr) {
          logger.warn({ err: reAuthErr, batch: i }, "Re-auth failed");
        }
      }

      if (res.ok) {
        const json = await res.json();
        const rows = extractRows(json);
        allRawRows.push(...rows);
      } else {
        logger.warn({ status: res.status, batch: i }, "Retool batch failed");
      }
    } catch (err) {
      logger.warn({ err, batch: i }, "Retool batch error");
    }
    await new Promise((r) => setTimeout(r, 300));
  }
  return allRawRows;
}

// ── Process raw Retool rows into RawRow[] + StoreRow[] ────────────────────
function processRawRows(retoolRows: Record<string, unknown>[], dateStr: string): {
  rawRows: RawRow[];
  storeRows: StoreRow[];
} {
  interface Summary {
    date: string; storeName: string; area: string;
    orderIds: Record<string, boolean>; orderCount: number;
    instoreTotal: number; instoreCount: number;
    packingTotal: number; packingCount: number;
    patTotal: number; patCount: number;
    totalAmount: number; totalCount: number;
  }
  const summary: Record<string, Summary> = {};
  const rawRows: RawRow[] = [];

  for (const row of retoolRows) {
    const rowDate = getValue(row, ["report_date", "date"]) || dateStr;
    const store = getValue(row, ["store_name", "storeName", "Store", "warehouse_name"]) || "UNKNOWN";
    const area  = getValue(row, ["area", "location", "city", "zone", "neighbourhood", "locality"]) || getCluster(store).name;
    const orderId = getValue(row, ["lsn_order_id", "amazon_order_id", "order_id", "orderId", "id"]) || "";
    const total   = Number(getValue(row, ["total", "total_amount", "amount"]) || 0);

    const createdAtRaw  = getValue(row, ["created_time", "created_at", "createdAt", "order_created_at"]);
    const packagedAtRaw = getValue(row, ["staged_time", "staged_at", "stagedAt", "packaged_time", "packaged_at", "packed_at"]);
    const acceptedAtRaw = getValue(row, ["accepted_time", "accepted_at", "acceptedAt", "picking_started_at", "pick_started_at", "picker_accepted_at", "assignment_time", "assigned_at", "assignedAt"]);

    const createdAt  = parseAnyDate(createdAtRaw);
    const packagedAt = parseAnyDate(packagedAtRaw);
    const acceptedAt = parseAnyDate(acceptedAtRaw);

    let instoreMinutes: number | null = null;
    if (createdAt && packagedAt) {
      const ms = packagedAt.getTime() - createdAt.getTime();
      instoreMinutes = ms / 60000;
      if (instoreMinutes < 0) instoreMinutes = null;
    }

    let packingSeconds: number | null = null;
    if (acceptedAt && packagedAt) {
      const ms = packagedAt.getTime() - acceptedAt.getTime();
      packingSeconds = ms / 1000;
      if (packingSeconds < 0) packingSeconds = null;
    }

    let patMinutes: number | null = null;
    if (createdAt && acceptedAt) {
      const ms = acceptedAt.getTime() - createdAt.getTime();
      patMinutes = ms / 60000;
      if (patMinutes < 0) patMinutes = null;
    }

    const hourIST = createdAt ? getISTHour(createdAt) : -1;
    const key = `${rowDate}_${store}`;

    if (!summary[key]) {
      summary[key] = { date: rowDate, storeName: store, area, orderIds: {}, orderCount: 0, instoreTotal: 0, instoreCount: 0, packingTotal: 0, packingCount: 0, patTotal: 0, patCount: 0, totalAmount: 0, totalCount: 0 };
    }
    const g = summary[key];
    if (orderId) g.orderIds[orderId] = true; else g.orderCount++;
    if (instoreMinutes !== null && !isNaN(instoreMinutes)) { g.instoreTotal += instoreMinutes; g.instoreCount++; }
    if (packingSeconds !== null && !isNaN(packingSeconds)) { g.packingTotal += packingSeconds; g.packingCount++; }
    if (patMinutes !== null && !isNaN(patMinutes)) { g.patTotal += patMinutes; g.patCount++; }
    if (total > 0) { g.totalAmount += total; g.totalCount++; }

    if (hourIST >= 0) {
      rawRows.push({ store: store.toUpperCase(), area, date: rowDate, orderId, hourIST, instoreMinutes, packingSeconds, patMinutes, units: total });
    }
  }

  const storeRows: StoreRow[] = Object.values(summary).map((s) => {
    const completedOrders = Object.keys(s.orderIds).length > 0 ? Object.keys(s.orderIds).length : s.orderCount;
    const avgInstoreTime  = s.instoreCount > 0 ? Math.round((s.instoreTotal / s.instoreCount) * 100) / 100 : 0;
    const avgU2o          = s.totalCount > 0   ? Math.round((s.totalAmount / s.totalCount) * 100) / 100 : 0;
    const avgPackingTime  = s.packingCount > 0 ? Math.round((s.packingTotal / s.packingCount) * 100) / 100 : 0;
    const ppi             = avgU2o > 0 ? Math.round((avgPackingTime / avgU2o) * 100) / 100 : 0;
    const pat             = s.patCount > 0 ? Math.round((s.patTotal / s.patCount) * 100) / 100 : 0;
    const cluster = getCluster(s.storeName);
    return { store: s.storeName.toUpperCase(), clusterCode: cluster.code, clusterName: cluster.name, date: s.date, completedOrders, avgInstoreTime, avgU2o, avgPackingTime, ppi, pat };
  });

  storeRows.sort((a, b) => b.completedOrders - a.completedOrders);
  return { rawRows, storeRows };
}

// ── Hourly aggregation helper ─────────────────────────────────────────────

/** Compute per-store per-hour metrics from raw order rows. */
function computeHourlyRows(rawRows: RawRow[], dateStr: string): StoreHourlyRow[] {
  type Slot = { instoreSum: number; instoreCount: number; orders: Set<string>; orderCount: number; unitsSum: number };
  const storeHourMap: Record<string, Record<number, Slot>> = {};

  for (const row of rawRows) {
    if (!storeHourMap[row.store]) storeHourMap[row.store] = {};
    const h = row.hourIST;
    if (!storeHourMap[row.store][h]) {
      storeHourMap[row.store][h] = { instoreSum: 0, instoreCount: 0, orders: new Set(), orderCount: 0, unitsSum: 0 };
    }
    const slot = storeHourMap[row.store][h];
    if (row.orderId) slot.orders.add(row.orderId); else slot.orderCount++;
    if (row.instoreMinutes !== null && row.instoreMinutes >= 0) { slot.instoreSum += row.instoreMinutes; slot.instoreCount++; }
    if (row.units > 0) slot.unitsSum += row.units;
  }

  const result: StoreHourlyRow[] = [];
  for (const [store, hours] of Object.entries(storeHourMap)) {
    const cluster = getCluster(store);
    for (const [hStr, slot] of Object.entries(hours)) {
      const hour    = Number(hStr);
      const orders  = slot.orders.size + slot.orderCount;
      const units   = slot.unitsSum;
      const avgInstoreTime = slot.instoreCount > 0 ? Math.round((slot.instoreSum / slot.instoreCount) * 100) / 100 : null;
      const u2o     = orders > 0 ? Math.round((units / orders) * 100) / 100 : 0;
      result.push({ store, clusterCode: cluster.code, clusterName: cluster.name, date: dateStr, hour, orders, units, avgInstoreTime: avgInstoreTime ?? 0, u2o });
    }
  }
  return result;
}

// ── DB persistence helpers ─────────────────────────────────────────────────

/** Save a full day's store rows to the DB (upsert by date+store). */
async function saveDayToDB(dateStr: string, stores: StoreRow[]): Promise<void> {
  if (stores.length === 0) return;
  try {
    await db.insert(storeDailyMetricsTable).values(
      stores.map(s => ({
        date:            dateStr,
        store:           s.store,
        clusterCode:     s.clusterCode,
        clusterName:     s.clusterName,
        completedOrders: s.completedOrders,
        avgInstoreTime:  s.avgInstoreTime,
        avgU2o:          s.avgU2o,
        avgPackingTime:  s.avgPackingTime,
        ppi:             s.ppi,
        pat:             s.pat,
        fetchedAt:       new Date(),
      }))
    ).onConflictDoUpdate({
      target: [storeDailyMetricsTable.date, storeDailyMetricsTable.store],
      set: {
        completedOrders: sql`excluded.completed_orders`,
        avgInstoreTime:  sql`excluded.avg_instore_time`,
        avgU2o:          sql`excluded.avg_u2o`,
        avgPackingTime:  sql`excluded.avg_packing_time`,
        ppi:             sql`excluded.ppi`,
        pat:             sql`excluded.pat`,
        fetchedAt:       sql`now()`,
      },
    });
    logger.info({ date: dateStr, storeCount: stores.length }, "Day saved to DB");
  } catch (err) {
    logger.warn({ err, date: dateStr }, "Failed to save day to DB");
  }
}

/** Load a day's store rows from the DB. Returns null if not found. */
async function loadDayFromDB(dateStr: string): Promise<StoreRow[] | null> {
  try {
    const rows = await db.select().from(storeDailyMetricsTable)
      .where(eq(storeDailyMetricsTable.date, dateStr));
    if (rows.length === 0) return null;
    return rows.map(r => ({
      store:           r.store,
      clusterCode:     r.clusterCode,
      clusterName:     r.clusterName,
      date:            r.date,
      completedOrders: r.completedOrders,
      avgInstoreTime:  r.avgInstoreTime,
      avgU2o:          r.avgU2o,
      avgPackingTime:  r.avgPackingTime,
      ppi:             r.ppi,
      pat:             r.pat,
    }));
  } catch (err) {
    logger.warn({ err, date: dateStr }, "Failed to load day from DB");
    return null;
  }
}

/** Save a day's hourly rows to the DB (upsert by date+store+hour). */
async function saveHourlyToDB(dateStr: string, rows: StoreHourlyRow[]): Promise<void> {
  if (rows.length === 0) return;
  try {
    await db.insert(storeHourlyMetricsTable).values(
      rows.map(r => ({
        date:           dateStr,
        store:          r.store,
        clusterCode:    r.clusterCode,
        clusterName:    r.clusterName,
        hour:           r.hour,
        orders:         r.orders,
        units:          r.units,
        avgInstoreTime: r.avgInstoreTime ?? 0,
        u2o:            r.u2o,
        fetchedAt:      new Date(),
      }))
    ).onConflictDoUpdate({
      target: [storeHourlyMetricsTable.date, storeHourlyMetricsTable.store, storeHourlyMetricsTable.hour],
      set: {
        orders:         sql`excluded.orders`,
        units:          sql`excluded.units`,
        avgInstoreTime: sql`excluded.avg_instore_time`,
        u2o:            sql`excluded.u2o`,
        fetchedAt:      sql`now()`,
      },
    });
    logger.info({ date: dateStr, rowCount: rows.length }, "Hourly data saved to DB");
  } catch (err) {
    logger.warn({ err, date: dateStr }, "Failed to save hourly data to DB");
  }
}

/** Load hourly rows for a date from the DB. Returns null if not found. */
async function loadHourlyFromDB(dateStr: string): Promise<StoreHourlyRow[] | null> {
  try {
    const rows = await db.select().from(storeHourlyMetricsTable)
      .where(eq(storeHourlyMetricsTable.date, dateStr));
    if (rows.length === 0) return null;
    return rows.map(r => ({
      store:          r.store,
      clusterCode:    r.clusterCode,
      clusterName:    r.clusterName,
      date:           r.date,
      hour:           r.hour,
      orders:         r.orders,
      units:          r.units,
      avgInstoreTime: r.avgInstoreTime,
      u2o:            r.u2o,
    }));
  } catch (err) {
    logger.warn({ err, date: dateStr }, "Failed to load hourly data from DB");
    return null;
  }
}

/** Pre-load the last N past days from DB into memory (no Retool calls). */
async function preloadFromDB(days = 7): Promise<void> {
  const today = new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
  const cutoff = new Date();
  cutoff.setDate(cutoff.getDate() - days);
  const cutoffStr = cutoff.toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
  try {
    // Load daily summaries
    const dailyRows = await db.select().from(storeDailyMetricsTable)
      .where(and(
        gte(storeDailyMetricsTable.date, cutoffStr),
        lte(storeDailyMetricsTable.date, today),
      ));
    const byDate = new Map<string, StoreRow[]>();
    for (const r of dailyRows) {
      if (!byDate.has(r.date)) byDate.set(r.date, []);
      byDate.get(r.date)!.push({
        store: r.store, clusterCode: r.clusterCode, clusterName: r.clusterName,
        date: r.date, completedOrders: r.completedOrders, avgInstoreTime: r.avgInstoreTime,
        avgU2o: r.avgU2o, avgPackingTime: r.avgPackingTime, ppi: r.ppi, pat: r.pat,
      });
    }
    for (const [date, stores] of byDate) {
      if (date === today) continue;
      dayCache.set(date, { rawRows: [], stores, fetchedAt: new Date() });
    }

    // Load hourly data
    const hourlyRows = await db.select().from(storeHourlyMetricsTable)
      .where(and(
        gte(storeHourlyMetricsTable.date, cutoffStr),
        lte(storeHourlyMetricsTable.date, today),
      ));
    const hourlyByDate = new Map<string, StoreHourlyRow[]>();
    for (const r of hourlyRows) {
      if (!hourlyByDate.has(r.date)) hourlyByDate.set(r.date, []);
      hourlyByDate.get(r.date)!.push({
        store: r.store, clusterCode: r.clusterCode, clusterName: r.clusterName,
        date: r.date, hour: r.hour, orders: r.orders, units: r.units,
        avgInstoreTime: r.avgInstoreTime, u2o: r.u2o,
      });
    }
    for (const [date, rows] of hourlyByDate) {
      if (date === today) continue;
      hourlyCache.set(date, rows);
    }

    logger.info({ datesLoaded: byDate.size, hourlyDatesLoaded: hourlyByDate.size }, "Historical days pre-loaded from DB");
  } catch (err) {
    logger.warn({ err }, "Failed to pre-load from DB");
  }
}

// ── Inflight lock: prevents duplicate concurrent fetches for the same date ─
const inflightFetches = new Map<string, Promise<DayCache>>();

// ── Get (or fetch) a day from cache → DB → Retool ─────────────────────────
async function getDay(dateStr: string, forceRefresh = false): Promise<DayCache> {
  const today = new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
  const isToday = dateStr === today;
  const existing = dayCache.get(dateStr);

  if (existing && !forceRefresh) {
    // Past dates: cached forever. Today: valid for 60 s.
    if (!isToday) return existing;
    const age = (Date.now() - existing.fetchedAt.getTime()) / 1000;
    if (age < 60) return existing;
  }

  // For past dates: try DB before hitting Retool
  if (!isToday && !forceRefresh) {
    const dbStores = await loadDayFromDB(dateStr);
    if (dbStores && dbStores.length > 0) {
      const entry: DayCache = { rawRows: [], stores: dbStores, fetchedAt: new Date() };
      dayCache.set(dateStr, entry);
      logger.info({ date: dateStr, storeCount: dbStores.length }, "Day loaded from DB cache");
      return entry;
    }
  }

  // If a fetch for this date is already in progress, wait for it
  const inflight = inflightFetches.get(dateStr);
  if (inflight && !forceRefresh) return inflight;

  const fetchPromise = (async (): Promise<DayCache> => {
    logger.info({ date: dateStr }, "Fetching Retool data…");
    const retoolRows = await fetchRetoolRawRows(dateStr, dateStr);
    const { rawRows, storeRows } = processRawRows(retoolRows, dateStr);
    const entry: DayCache = { rawRows, stores: storeRows, fetchedAt: new Date() };
    dayCache.set(dateStr, entry);
    inflightFetches.delete(dateStr);
    logger.info({ date: dateStr, storeCount: storeRows.length }, "Retool data cached");
    // Compute + cache hourly rows in memory
    const hourlyRows = computeHourlyRows(rawRows, dateStr);
    hourlyCache.set(dateStr, hourlyRows);
    // Persist daily + hourly to DB (fire-and-forget)
    saveDayToDB(dateStr, storeRows).catch(() => {});
    saveHourlyToDB(dateStr, hourlyRows).catch(() => {});
    return entry;
  })();

  inflightFetches.set(dateStr, fetchPromise);
  return fetchPromise;
}

// ── Startup + periodic refresh of today ───────────────────────────────────
async function refreshToday(): Promise<void> {
  if (refreshing) return;
  refreshing = true;
  try {
    const today = new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
    await getDay(today, true);
    lastError = null;
  } catch (err) {
    lastError = err instanceof Error ? err.message : String(err);
    logger.error({ err }, "Retool refresh failed");
  } finally {
    refreshing = false;
  }
}

// Pre-load DB on startup (instant, no Retool calls for past days)
preloadFromDB(7).catch(() => {});
refreshToday();
setInterval(refreshToday, 60_000);

// ── Shared helpers ─────────────────────────────────────────────────────────
function getISTTimeStr(): string {
  return new Date().toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: true, timeZone: "Asia/Kolkata" });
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

function todayStores() {
  const today = new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
  return dayCache.get(today)?.stores ?? [];
}

// ── Routes ─────────────────────────────────────────────────────────────────
router.get("/dashboard/summary", (_req, res) => {
  const stores = todayStores();
  const ranked = getRankedStores(stores);
  const best = ranked[ranked.length - 1];
  const today = new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
  const totalOrders = stores.reduce((s, st) => s + st.completedOrders, 0);
  const avgInstore = stores.length > 0 ? stores.reduce((s, st) => s + st.avgInstoreTime, 0) / stores.length : 0;
  res.json({
    date: today, activeStores: stores.length, totalOrders,
    avgInstoreTime: Math.round(avgInstore * 100) / 100,
    bestInstoreStore: best?.store ?? "—", bestInstoreTime: best?.avgInstoreTime ?? 0,
    lastUpdated: getISTTimeStr(), error: lastError ?? null,
  });
});

router.get("/dashboard/clusters", (_req, res) => {
  const stores = todayStores();
  const clusterDefs = [
    { name: "Hemanth's Cluster", code: "HEM", storeCodes: ["TBF3", "TBF5", "TBQ7", "TBQ6", "TBH4"] },
    { name: "Kushal's Cluster",  code: "KUS", storeCodes: ["TBF9", "TBK7", "TBS4"] },
    { name: "Mumbai",   code: "MUM", storeCodes: [] as string[] },
    { name: "Delhi",    code: "DEL", storeCodes: [] as string[] },
    { name: "Bangalore",code: "BLR", storeCodes: [] as string[] },
  ];
  stores.forEach((s) => {
    const def = clusterDefs.find((c) => c.code === s.clusterCode);
    if (def && !def.storeCodes.includes(s.store) && s.clusterCode !== "HEM" && s.clusterCode !== "KUS") {
      def.storeCodes.push(s.store);
    }
  });
  const result = clusterDefs.map((cluster) => {
    const cs = stores.filter((s) => cluster.code === "BLR" ? ["BLR","HEM","KUS"].includes(s.clusterCode) : s.clusterCode === cluster.code);
    const n = Math.max(cs.length, 1);
    const totalOrders = cs.reduce((sum, s) => sum + s.completedOrders, 0);
    const avgU2o     = Math.round((cs.reduce((sum, s) => sum + s.avgU2o, 0) / n) * 100) / 100;
    const avgInstore = Math.round((cs.reduce((sum, s) => sum + s.avgInstoreTime, 0) / n) * 100) / 100;
    const avgPpi     = Math.round((cs.reduce((sum, s) => sum + s.ppi, 0) / n) * 100) / 100;
    return {
      name: cluster.name, code: cluster.code,
      storeCount: cluster.code === "BLR" ? stores.filter((s) => ["BLR","HEM","KUS"].includes(s.clusterCode)).length : cs.length,
      storeCodes: cluster.storeCodes, totalOrders,
      avgU2o, avgInstoreTime: avgInstore.toFixed(2) + "m", avgPpi,
    };
  });
  res.json(result);
});

router.get("/dashboard/stores", (req, res) => {
  const { cluster, search } = req.query as { cluster?: string; search?: string };
  let stores = todayStores();
  if (cluster) stores = stores.filter((s) => cluster === "BLR" ? ["BLR","HEM","KUS"].includes(s.clusterCode) : s.clusterCode === cluster);
  if (search) { const q = search.toLowerCase(); stores = stores.filter((s) => s.store.toLowerCase().includes(q)); }
  res.json(getRankedStores(stores));
});

router.post("/dashboard/refresh", (_req, res) => {
  refreshToday();
  res.json({ ok: true, message: "Refresh triggered" });
});

// ── Hourly view ────────────────────────────────────────────────────────────
router.get("/dashboard/hourly", async (req, res) => {
  const { date, stores: storesParam } = req.query as { date?: string; stores?: string };
  const dateStr = date || new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
  const filterStores = storesParam ? new Set(storesParam.toUpperCase().split(",").map(s => s.trim())) : null;

  try {
    const day = await getDay(dateStr);

    // ── If we have raw rows in memory (today / freshly fetched), compute on-the-fly ──
    // ── Otherwise fall back to hourlyCache (memory) → DB → empty ──────────────────
    let hourlyRows: StoreHourlyRow[];

    if (day.rawRows.length > 0) {
      hourlyRows = computeHourlyRows(day.rawRows, dateStr);
      // Keep hourlyCache warm for today
      hourlyCache.set(dateStr, hourlyRows);
    } else if (hourlyCache.has(dateStr)) {
      hourlyRows = hourlyCache.get(dateStr)!;
    } else {
      // Try DB for past dates not yet in memory
      const dbRows = await loadHourlyFromDB(dateStr);
      hourlyRows = dbRows ?? [];
      if (dbRows) hourlyCache.set(dateStr, dbRows);
    }

    if (filterStores) hourlyRows = hourlyRows.filter(r => filterStores.has(r.store));

    // Reshape into the same per-store { hours: { [h]: { instoreTime, orders, units, u2o } } } shape
    const storeMap = new Map<string, { store: string; clusterCode: string; hours: Record<number, { instoreTime: number | null; orders: number; units: number; u2o: number }> }>();

    for (const r of hourlyRows) {
      if (!storeMap.has(r.store)) {
        storeMap.set(r.store, { store: r.store, clusterCode: r.clusterCode, hours: {} });
      }
      storeMap.get(r.store)!.hours[r.hour] = {
        instoreTime: r.avgInstoreTime > 0 ? r.avgInstoreTime : null,
        orders: r.orders,
        units: r.units,
        u2o: r.u2o,
      };
    }

    const result = [...storeMap.values()].map(({ store, clusterCode, hours }) => ({
      store, clusterCode, date: dateStr, hours,
    }));
    result.sort((a, b) => a.store.localeCompare(b.store));
    res.json({ date: dateStr, stores: result });
  } catch (err) {
    logger.error({ err }, "Hourly fetch error");
    res.status(500).json({ error: String(err) });
  }
});

// ── Historical view ────────────────────────────────────────────────────────
router.get("/dashboard/history", async (req, res) => {
  const { dateFrom, dateTo, stores: storesParam } = req.query as { dateFrom?: string; dateTo?: string; stores?: string };
  const today = new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });

  // Build date range (max 7 days)
  const from = dateFrom || (() => { const d = new Date(); d.setDate(d.getDate() - 6); return d.toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" }); })();
  const to   = dateTo || today;
  const filterStores = storesParam ? new Set(storesParam.toUpperCase().split(",").map(s => s.trim())) : null;

  // Enumerate dates in range (oldest → newest)
  const dates: string[] = [];
  const cur = new Date(from + "T00:00:00+05:30");
  const end = new Date(to   + "T00:00:00+05:30");
  while (cur <= end && dates.length < 7) {
    dates.push(cur.toLocaleDateString("en-CA"));
    cur.setDate(cur.getDate() + 1);
  }

  try {
    // Fetch dates SEQUENTIALLY to avoid overwhelming Retool with parallel auth+batch requests.
    // Cached dates return instantly; only uncached dates cost time (~26s each).
    const allDays: Record<string, StoreRow[]> = {};
    for (const d of dates) {
      try {
        const day = await getDay(d);
        allDays[d] = day.stores;
      } catch {
        allDays[d] = [];
      }
    }

    // Build store × date matrix
    const storeSet = new Set<string>();
    for (const rows of Object.values(allDays)) rows.forEach(r => storeSet.add(r.store));

    const storeList = filterStores
      ? [...storeSet].filter(s => filterStores.has(s))
      : [...storeSet];
    storeList.sort();

    const result = storeList.map(store => {
      const cluster = getCluster(store);
      const days: Record<string, StoreRow | null> = {};
      for (const d of dates) {
        days[d] = allDays[d]?.find(r => r.store === store) ?? null;
      }
      return { store, clusterCode: cluster.code, clusterName: cluster.name, days };
    });

    res.json({ dates, stores: result });
  } catch (err) {
    logger.error({ err }, "History fetch error");
    res.status(500).json({ error: String(err) });
  }
});

// Pre-warm last 7 days sequentially after today's fetch completes
setTimeout(async () => {
  for (let i = 1; i <= 7; i++) {
    const d = new Date();
    d.setDate(d.getDate() - i);
    const dStr = d.toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
    try { await getDay(dStr); } catch { /* ignore */ }
  }
}, 35_000);

export default router;
