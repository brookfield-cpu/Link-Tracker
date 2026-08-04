import { pgTable, serial, text, date, integer, doublePrecision, timestamp, unique } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod/v4";

export const storeDailyMetricsTable = pgTable(
  "store_daily_metrics",
  {
    id:               serial("id").primaryKey(),
    date:             date("date", { mode: "string" }).notNull(),
    store:            text("store").notNull(),
    clusterCode:      text("cluster_code").notNull(),
    clusterName:      text("cluster_name").notNull(),
    completedOrders:  integer("completed_orders").notNull().default(0),
    avgInstoreTime:   doublePrecision("avg_instore_time").notNull().default(0),
    avgU2o:           doublePrecision("avg_u2o").notNull().default(0),
    avgPackingTime:   doublePrecision("avg_packing_time").notNull().default(0),
    ppi:              doublePrecision("ppi").notNull().default(0),
    pat:              doublePrecision("pat").notNull().default(0),
    fetchedAt:        timestamp("fetched_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [unique("store_daily_metrics_date_store_uniq").on(t.date, t.store)],
);

export const insertStoreDailyMetricsSchema = createInsertSchema(storeDailyMetricsTable).omit({ id: true });
export type InsertStoreDailyMetrics = z.infer<typeof insertStoreDailyMetricsSchema>;
export type StoreDailyMetrics = typeof storeDailyMetricsTable.$inferSelect;
