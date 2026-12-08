import type { BranchPhoto } from "./branch-32-types"

export const stockKinds = { count: "นับจำนวน", weight: "ชั่งน้ำหนัก", length: "วัดความยาว", volume: "วัดปริมาตร" } as const
export type StockKind = keyof typeof stockKinds
export type CatalogMeasure = { unit: string; quantity: string }
export type CatalogUnit = CatalogMeasure & { price: string; barcode: string; templateId?: string }
export type CatalogUnits = {
  stockKind: StockKind
  stockUnit: string
  purchase: CatalogMeasure
  sales: CatalogUnit[]
}
export type CatalogCategory = { id: string; name: string; revision: string | null; units: CatalogUnits }
export type CatalogCategorySave = {
  category: CatalogCategory
  linkedProducts: number
  updatedProducts: number
}
export type CatalogProduct = {
  id: string
  code: string
  revision: string
  name: string
  categoryId: string
  units: CatalogUnits
  photo?: BranchPhoto
  updatedAt: string
}
export type CatalogSummary = Pick<CatalogProduct, "id" | "code" | "name" | "categoryId" | "updatedAt"> & { barcodePreview?: string }
export type CatalogPage = { products: CatalogSummary[]; nextOffset: number | null }

const categorySeeds: Array<[string, string, StockKind, string, string, string, Array<[string, string]>]> = [
  ["hardware", "น็อตและอุปกรณ์นับชิ้น", "count", "ตัว", "กล่อง", "100", [["ตัว", "1"]]],
  ["weighed", "น็อตและวัสดุขายชั่ง", "weight", "กรัม", "กิโลกรัม", "1000", [["กิโลกรัม", "1000"]]],
  ["repack", "สินค้ากล่องแบ่งถุง", "count", "ชิ้น", "กล่อง", "100", [["ถุง", "10"], ["ชิ้น", "1"]]],
  ["dozen", "สินค้าซื้อยกโหล", "count", "ชิ้น", "โหล", "12", [["ชิ้น", "1"], ["โหล", "12"]]],
  ["pipe", "ท่อ สาย และวัสดุตัดแบ่ง", "length", "เมตร", "ม้วน", "50", [["เมตร", "1"]]],
  ["building", "ปูนและวัสดุขายเป็นถุง", "count", "ถุง", "ถุง", "1", [["ถุง", "1"]]],
  ["sheet", "แผ่นวัสดุและกระเบื้อง", "count", "แผ่น", "กล่อง", "10", [["แผ่น", "1"], ["กล่อง", "10"]]],
  ["paint", "สีและเคมีภัณฑ์บรรจุสำเร็จ", "count", "กระป๋อง", "กระป๋อง", "1", [["กระป๋อง", "1"]]],
  ["other", "สินค้าอื่น ๆ", "count", "ชิ้น", "ชิ้น", "1", [["ชิ้น", "1"]]],
]

export const defaultCatalogCategories: CatalogCategory[] = categorySeeds.map(
  ([id, name, stockKind, stockUnit, purchaseUnit, quantity, sales]) => ({
    id, name, revision: null,
    units: {
      stockKind, stockUnit,
      purchase: { unit: purchaseUnit, quantity },
      sales: sales.map(([unit, quantity], index) => ({ unit, quantity, price: "", barcode: "", templateId: id + "-" + (index + 1) })),
    },
  }),
)

export const maxCatalogSalesUnits = 8
export const maxCatalogBarcodeLength = 512
export const catalogPageSize = 18

export function catalogBarcodePreview(value: string) {
  const characters = Array.from(value)
  return characters.length > 4 ? characters.slice(0, 4).join("") + "…" : value
}

export function normalizeCatalogName(value: string) {
  return value.trim().replace(/[ \t\r\n\f\v]+/g, " ").replace(/[A-Z]/g, (letter) => letter.toLowerCase())
}

export function normalizeCatalogBarcode(value: string) {
  const code = value.trim()
  return /^C1-[0-9a-f]{12}$/i.test(code) ? code.toUpperCase() : code
}

export function validCatalogBarcode(value: string) {
  return value.length > 0 && value.length <= maxCatalogBarcodeLength && !/[\p{Cc}\p{Cs}\u2028\u2029]/u.test(value)
}

export function validCatalogQuantity(value: string, kind: StockKind) {
  return /^\d{1,8}(\.\d{1,6})?$/.test(value) &&
    Number(value) > 0 && (kind !== "count" || Number.isInteger(Number(value)))
}

export function validCatalogPrice(value: string) {
  return /^\d{1,8}(\.\d{1,2})?$/.test(value)
}
