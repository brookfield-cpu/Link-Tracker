import { pgTable, serial, text, date, integer, doublePrecision, timestamp, unique } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod/v4";

export const storeHourlyMetricsTable = pgTable(
  "store_hourly_metrics",
  {
    id:             serial("id").primaryKey(),
    date:           date("date", { mode: "string" }).notNull(),
    store:          text("store").notNull(),
    clusterCode:    text("cluster_code").notNull(),
    clusterName:    text("cluster_name").notNull(),
    hour:           integer("hour").notNull(),           // 0–23 IST
    orders:         integer("orders").notNull().default(0),
    units:          doublePrecision("units").notNull().default(0),
    avgInstoreTime: doublePrecision("avg_instore_time").notNull().default(0),
    u2o:            doublePrecision("u2o").notNull().default(0),
    fetchedAt:      timestamp("fetched_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [unique("store_hourly_metrics_date_store_hour_uniq").on(t.date, t.store, t.hour)],
);

export const insertStoreHourlyMetricsSchema = createInsertSchema(storeHourlyMetricsTable).omit({ id: true });
export type InsertStoreHourlyMetrics = z.infer<typeof insertStoreHourlyMetricsSchema>;
export type StoreHourlyMetrics = typeof storeHourlyMetricsTable.$inferSelect;
