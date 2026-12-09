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

// USB scanners type by key position, so with the Thai (Kedmanee) layout active "885\u2026" arrives as "\u0e04\u0e04\u0e16\u2026".
// Each Thai-layout character below maps back to the US key at the same index.
// "_" maps to 3, not the backquote key: the store's scanner was seen typing 8858776951314 as \u0e04\u0e04\u0e16\u0e04\u0e36\u0e36\u0e38\u0e15\u0e16\u0e45_\u0e45\u0e20.
const thaiLayoutKeys =
  "_\u0e45/-\u0e20\u0e16\u0e38\u0e36\u0e04\u0e15\u0e08\u0e02\u0e0a\u0e46\u0e44\u0e33\u0e1e\u0e30\u0e31\u0e35\u0e23\u0e19\u0e22\u0e1a\u0e25\u0e03\u0e1f\u0e2b\u0e01\u0e14\u0e40\u0e49\u0e48\u0e32\u0e2a\u0e27\u0e07\u0e1c\u0e1b\u0e41\u0e2d\u0e34\u0e37\u0e17\u0e21\u0e43\u0e1d" +
  "%+\u0e51\u0e52\u0e53\u0e54\u0e39\u0e3f\u0e55\u0e56\u0e57\u0e58\u0e59\u0e50\"\u0e0e\u0e11\u0e18\u0e4d\u0e4a\u0e13\u0e2f\u0e0d\u0e10,\u0e05\u0e24\u0e06\u0e0f\u0e42\u0e0c\u0e47\u0e4b\u0e29\u0e28\u0e0b.()\u0e09\u0e2e\u0e3a\u0e4c?\u0e12\u0e2c\u0e26"
const usLayoutKeys =
  "31234567890-=qwertyuiop[]\\asdfghjkl;'zxcvbnm,./" +
  "~!@#$%^&*()_+QWERTYUIOP{}|ASDFGHJKL:\"ZXCVBNM<>?"

export function fromThaiKeyboard(value: string) {
  if (!/[\u0e00-\u0e7f]/.test(value)) return value
  return Array.from(value, (character) => {
    const index = thaiLayoutKeys.indexOf(character)
    return index < 0 ? character : usLayoutKeys[index]
  }).join("")
}

export function normalizeCatalogBarcode(value: string) {
  const code = fromThaiKeyboard(value.trim())
  return /^C1-[0-9a-f]{12}$/i.test(code) ? code.toUpperCase() : code
}

export function validCatalogBarcode(value: string) {
  return value.length > 0 && value.length <= maxCatalogBarcodeLength && /^[\x20-\x7E]+$/.test(value)
}

export function validCatalogQuantity(value: string, kind: StockKind) {
  return /^\d{1,8}(\.\d{1,6})?$/.test(value) &&
    Number(value) > 0 && (kind !== "count" || Number.isInteger(Number(value)))
}

export function validCatalogPrice(value: string) {
  return /^\d{1,8}(\.\d{1,2})?$/.test(value)
}
