import { integer, real, sqliteTable, text } from "drizzle-orm/sqlite-core";

export const taxRules = sqliteTable("tax_rules", {
  id: text("id").primaryKey(),
  scope: text("scope").notNull(),
  scopeValue: text("scope_value").notNull(),
  ncm: text("ncm").notNull().default(""),
  productType: text("product_type").notNull().default(""),
  ipi: real("ipi").notNull().default(0),
  mva: real("mva").notNull().default(0),
  icmsOut: real("icms_out").notNull().default(0),
  icmsIn: real("icms_in").notNull().default(0),
  fcp: real("fcp").notNull().default(0),
  pisCofins: real("pis_cofins").notNull().default(0),
  extraTaxes: text("extra_taxes").notNull().default("[]"),
  updatedAt: text("updated_at").notNull(),
});

export const products = sqliteTable("products", {
  code: text("code").primaryKey(),
  description: text("description").notNull(),
  unitsPerBox: integer("units_per_box").notNull().default(1),
  classification: text("classification").notNull().default(""),
  fiscalCategory: text("fiscal_category").notNull(),
  ncm: text("ncm").notNull().default(""),
  updatedAt: text("updated_at").notNull(),
});

export const channelCategories = sqliteTable("channel_categories", {
  id: text("id").primaryKey(),
  name: text("name").notNull().unique(),
  sortOrder: integer("sort_order").notNull().default(0),
  updatedAt: text("updated_at").notNull(),
});
