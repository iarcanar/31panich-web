import Big from "big.js"
import type { CatalogProduct, StockKind } from "./branch-32-catalog-types"

export type StockPosition = {
  quantity: string
  stockUnit: string
  stockKind: StockKind
  revision: string
  updatedAt: string
}

export type StockMovement = {
  id: string
  productId: string
  kind: "opening" | "count"
  stockUnit: string
  countUnit: string
  count: string
  factor: string
  before: string | null
  after: string
  change: string
  reason: string
  actorId: string
  actorName: string
  recordedAt: string
}

export type StockSnapshot = {
  product: Pick<CatalogProduct, "id" | "code" | "name" | "revision" | "units" | "photo">
  position: StockPosition | null
  movements: StockMovement[]
  nextOffset: number | null
  matchedUnitKey?: string
}

export type StockCountInput = {
  productId: string
  productRevision: string
  stockRevision: string | null
  requestId: string
  unitKey: string
  count: string
  reason: string
}

export function stockCountUnits({ units }: Pick<CatalogProduct, "units">) {
  return [
    { key: "base", unit: units.stockUnit, factor: "1", kind: "หน่วยสต็อก" },
    { key: "purchase", unit: units.purchase.unit, factor: units.purchase.quantity, kind: "หน่วยซื้อ" },
    ...units.sales.map((sale, index) => ({ key: "sale:" + index, unit: sale.unit, factor: sale.quantity, kind: "หน่วยขาย" })),
  ]
}

export function stockCountTotal(raw: string, factor: string, kind: StockKind) {
  if (!/^\d{1,8}(\.\d{1,6})?$/.test(raw) || !/^\d{1,8}(\.\d{1,6})?$/.test(factor)) return null
  const result = new Big(raw).times(factor)
  if (result.gte("100000000") || !result.eq(result.round(kind === "count" ? 0 : 6))) return null
  return result.toFixed()
}
