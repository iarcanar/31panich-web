import { randomUUID } from "node:crypto"
import { redis } from "@/lib/blob-store"
import { ReceiptError } from "./branch-32"
import {
  catalogBarcodePreview, catalogPageSize, defaultCatalogCategories, maxCatalogSalesUnits, normalizeCatalogBarcode, normalizeCatalogName,
  stockKinds, validCatalogBarcode, validCatalogPrice, validCatalogQuantity,
  type CatalogCategory, type CatalogCategorySave, type CatalogPage, type CatalogProduct, type CatalogUnits, type StockKind,
} from "./branch-32-catalog-types"
import { identifyCategoryUnits, syncCategoryUnits, writeCatalogCategory } from "./branch-32-category-sync"
import { localStockPositions, stockPositionsKey } from "./branch-32-stock-state"

export const catalogProductsKey = "branch-32:{catalog-v1}:products"
const productKey = catalogProductsKey
const codeKey = "branch-32:{catalog-v1}:codes"
const orderKey = "branch-32:{catalog-v1}:recent"
const categoryKey = "branch-32:{catalog-v1}:categories"
const dev = globalThis as typeof globalThis & {
  branch32Catalog?: {
    products: Map<string, CatalogProduct>
    codes: Map<string, string>
    categories: Map<string, CatalogCategory>
  }
}
const local = dev.branch32Catalog ??= { products: new Map(), codes: new Map(), categories: new Map() }

function requireStore() {
  if (!redis && process.env.NODE_ENV === "production") throw new ReceiptError(503, "ฐานข้อมูลสินค้า C1 ยังไม่พร้อม")
}

function invalid(message: string): never {
  throw new ReceiptError(400, message)
}

function fields(value: unknown) {
  if (!value || typeof value !== "object" || Array.isArray(value)) invalid("ข้อมูลสินค้าไม่ถูกต้อง")
  return value as Record<string, unknown>
}

export function catalogText(value: unknown, max: number, message: string) {
  if (typeof value !== "string" || !value.trim() || value.trim().length > max) invalid(message)
  return value.trim()
}

export function catalogBarcode(value: unknown) {
  if (typeof value !== "string") invalid("กรุณาระบุบาร์โค้ด")
  const barcode = normalizeCatalogBarcode(value)
  if (!validCatalogBarcode(barcode)) invalid("กรุณาระบุบาร์โค้ดหรือ QR ที่ยาวไม่เกิน 512 ตัว และอยู่ในบรรทัดเดียว")
  return barcode
}

export function barcodeKey(barcode: string) {
  // Many scanners return UPC-A with or without the leading zero of EAN-13.
  return /^\d{12}$/.test(barcode) ? "0" + barcode : barcode
}

export function readCatalogUnits(value: unknown, template = false): CatalogUnits {
  const input = fields(value)
  if (typeof input.stockKind !== "string" || !Object.hasOwn(stockKinds, input.stockKind)) invalid("กรุณาเลือกรูปแบบนับสต็อก")
  const stockKind = input.stockKind as StockKind
  const stockUnit = catalogText(input.stockUnit, 30, "กรุณากรอกหน่วยสต็อกไม่เกิน 30 ตัวอักษร")
  function measure(value: unknown) {
    const item = fields(value)
    const unit = catalogText(item.unit, 30, "กรุณากรอกชื่อหน่วยไม่เกิน 30 ตัวอักษร")
    const quantity = typeof item.quantity === "string" ? item.quantity.trim() : ""
    if (!validCatalogQuantity(quantity, stockKind)) invalid("จำนวนต่อหน่วยต้องมากกว่าศูนย์ และของที่นับเป็นชิ้นต้องเป็นจำนวนเต็ม")
    return { unit, quantity }
  }
  if (!Array.isArray(input.sales) || !input.sales.length || input.sales.length > maxCatalogSalesUnits) invalid("กรุณาระบุหน่วยขาย 1–8 หน่วย")
  const codes = new Set<string>()
  const names = new Set<string>()
  const templateIds = new Set<string>()
  const sales = input.sales.map((value) => {
    const item = fields(value)
    const entry = measure(item)
    const price = template ? "" : typeof item.price === "string" ? item.price.trim() : ""
    const barcode = template || item.barcode === "" || item.barcode === undefined ? "" : catalogBarcode(item.barcode)
    if (!template && !validCatalogPrice(price)) invalid("กรุณาใส่ราคาขายทุกหน่วย หลักสตางค์ไม่เกินสองตำแหน่ง")
    const label = entry.unit.toLowerCase()
    if (names.has(label)) invalid("ชื่อหน่วยขายซ้ำกัน กรุณาตั้งชื่อให้แยกได้")
    if (barcode && codes.has(barcodeKey(barcode))) invalid("บาร์โค้ดเดียวกันใช้ได้กับหน่วยขายเดียว")
    names.add(label)
    if (barcode) codes.add(barcodeKey(barcode))
    if (!template) return { ...entry, price, barcode }
    const templateId = item.templateId ?? randomUUID()
    if (typeof templateId !== "string" || !/^[a-z0-9-]{1,64}$/.test(templateId) || templateIds.has(templateId)) {
      invalid("ข้อมูลหน่วยขายของหมวดไม่ถูกต้อง กรุณาเปิดหมวดใหม่")
    }
    templateIds.add(templateId)
    return { ...entry, price, barcode, templateId }
  })
  return { stockKind, stockUnit, purchase: measure(input.purchase), sales }
}

export function catalogCategoryId(value: unknown) {
  const match = defaultCatalogCategories.find((category) => category.id === value)
  if (!match) invalid("กรุณาเลือกหมวดสินค้า")
  return match.id
}

export function catalogRevision(value: unknown) {
  if (value === null) return null
  if (typeof value === "string" && /^[0-9a-f-]{36}$/.test(value)) return value
  return invalid("ข้อมูลรุ่นที่กำลังแก้ไขไม่ถูกต้อง")
}

export async function listCatalogCategories() {
  requireStore()
  const stored = redis ? await redis.hgetall<Record<string, CatalogCategory>>(categoryKey) ?? {} : Object.fromEntries(local.categories)
  return defaultCatalogCategories.map((category) => identifyCategoryUnits(stored[category.id] ?? category))
}

export async function saveCatalogCategory(category: CatalogCategory, expected: string | null): Promise<CatalogCategorySave> {
  requireStore()
  const seed = defaultCatalogCategories.find(({ id }) => id === category.id)
  if (!seed) invalid("กรุณาเลือกหมวดสินค้า")
  const saved = { ...category, revision: randomUUID() }
  let linkedProducts = 0
  let updatedProducts = 0
  if (redis) {
    const [written, linked, updated] = await redis.eval<string[], [number, number, number]>(
      writeCatalogCategory, [categoryKey, productKey, stockPositionsKey], [saved.id, expected ?? "", JSON.stringify(saved), JSON.stringify(seed)],
    )
    if (written !== 1) throw new ReceiptError(409, "หมวดนี้ถูกแก้ไขแล้ว กรุณาโหลดข้อมูลล่าสุด")
    linkedProducts = linked
    updatedProducts = updated
  } else {
    const previous = identifyCategoryUnits(local.categories.get(category.id) ?? seed)
    if (previous.revision !== expected) throw new ReceiptError(409, "หมวดนี้ถูกแก้ไขแล้ว กรุณาโหลดข้อมูลล่าสุด")
    for (const product of local.products.values()) {
      if (product.categoryId !== category.id) continue
      linkedProducts++
      const units = syncCategoryUnits(product.units, previous.units, saved.units, localStockPositions.has(product.id))
      if (units !== product.units) {
        local.products.set(product.id, { ...product, units, revision: saved.revision })
        updatedProducts++
      }
    }
    local.categories.set(saved.id, saved)
  }
  return { category: saved, linkedProducts, updatedProducts }
}

export async function readCatalogProduct(id: string) {
  requireStore()
  return redis ? redis.hget<CatalogProduct>(productKey, id) : local.products.get(id) ?? null
}

const readBarcode = `
local id = redis.call('HGET', KEYS[1], ARGV[1])
if not id then return nil end
return redis.call('HGET', KEYS[2], id)
`

export async function findCatalogProduct(barcode: string) {
  requireStore()
  const key = barcodeKey(barcode)
  if (redis) {
    const value = await redis.eval<string[], CatalogProduct | string | null>(readBarcode, [codeKey, productKey], [key])
    return typeof value === "string" ? JSON.parse(value) as CatalogProduct : value
  }
  return local.products.get(local.codes.get(key) ?? "") ?? null
}

const catalogNameCheck = `
local function name_exists(key, wanted)
  for _, raw in ipairs(redis.call('HVALS', key)) do
    local name = cjson.decode(raw).name
    name = string.lower(name:gsub('^%s+', ''):gsub('%s+$', ''):gsub('%s+', ' '))
    if name == wanted then return true end
  end
  return false
end
`

export async function catalogNameInUse(name: string) {
  requireStore()
  const normalized = normalizeCatalogName(name)
  if (!redis) return [...local.products.values()].some((product) => normalizeCatalogName(product.name) === normalized)
  return (await redis.eval<[string], number>(catalogNameCheck + `
return name_exists(KEYS[1], ARGV[1]) and 1 or 0
`, [productKey], [normalized])) === 1
}

export async function listCatalogProducts(offset: number): Promise<CatalogPage> {
  requireStore()
  let products: CatalogProduct[]
  if (redis) {
    const ids = await redis.zrange<string[]>(orderKey, offset, offset + catalogPageSize, { rev: true })
    const rows = ids.length ? await redis.hmget<Record<string, CatalogProduct>>(productKey, ...ids) : null
    products = ids.flatMap((id) => rows?.[id] ? [rows[id]] : [])
  } else {
    products = [...local.products.values()]
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt) || b.id.localeCompare(a.id))
      .slice(offset, offset + catalogPageSize + 1)
  }
  return {
    products: products.slice(0, catalogPageSize).map(({ id, code, name, categoryId, updatedAt, units }) => {
      const barcode = units.sales.find((sale) => sale.barcode)?.barcode
      return { id, code, name, categoryId, updatedAt, barcodePreview: barcode ? catalogBarcodePreview(barcode) : undefined }
    }),
    nextOffset: products.length > catalogPageSize ? offset + catalogPageSize : null,
  }
}

const writeProduct = catalogNameCheck + `
local id = ARGV[1]
local prior = redis.call('HGET', KEYS[1], id)
local old = prior and cjson.decode(prior) or nil
if (old and old.revision or '') ~= ARGV[2] then return 0 end
if old and redis.call('HEXISTS', KEYS[5], id) == 1 then
  local proposed = cjson.decode(ARGV[3]).units
  if old.units.stockKind ~= proposed.stockKind or old.units.stockUnit ~= proposed.stockUnit then return -4 end
end
if ARGV[6] ~= '' and name_exists(KEYS[1], ARGV[6]) then return -2 end
if ARGV[7] ~= '-' then
  local category = redis.call('HGET', KEYS[4], ARGV[8])
  local revision = category and cjson.decode(category).revision or ''
  if revision ~= ARGV[7] then return -3 end
end
local codes = cjson.decode(ARGV[4])
for _, code in ipairs(codes) do
  local owner = redis.call('HGET', KEYS[2], code)
  if owner and owner ~= id then return -1 end
end
if old then
  for _, sale in ipairs(old.units.sales) do
    local code = sale.barcode
    if #code == 12 and string.match(code, '^%d+$') then code = '0' .. code end
    if code ~= '' then redis.call('HDEL', KEYS[2], code) end
  end
end
for _, code in ipairs(codes) do redis.call('HSET', KEYS[2], code, id) end
redis.call('HSET', KEYS[1], id, ARGV[3])
redis.call('ZADD', KEYS[3], ARGV[5], id)
return 1
`

function productConflict() {
  throw new ReceiptError(409, "สินค้านี้ถูกบันทึกหรือแก้ไขแล้ว กรุณาเปิดข้อมูลล่าสุด")
}

function barcodeConflict() {
  throw new ReceiptError(409, "บาร์โค้ดนี้มีสินค้าใช้อยู่แล้ว กรุณาตรวจด้วยช่องค้นหาด้านบน")
}

function nameConflict() {
  throw new ReceiptError(409, "ชื่อนี้มีในทะเบียนแล้ว กรุณาแก้ชื่อในขั้นข้อมูลสินค้า")
}

function stockUnitConflict() {
  throw new ReceiptError(409, "สินค้านี้ตั้งยอดสต็อกแล้ว จึงต้องใช้หน่วยและวิธีนับสต็อกเดิม")
}

export async function saveCatalogProduct(
  entry: Omit<CatalogProduct, "code" | "revision" | "updatedAt">, expected: string | null, uniqueName = false,
  categoryRevision?: string | null,
) {
  requireStore()
  const prior = await readCatalogProduct(entry.id)
  const code = prior?.code ?? "C1-" + entry.id.replaceAll("-", "").slice(0, 12).toUpperCase()
  const product = { ...entry, code, revision: randomUUID(), updatedAt: new Date().toISOString() }
  const barcodes = product.units.sales.flatMap((sale) => sale.barcode ? [barcodeKey(sale.barcode)] : [])
  if (barcodes.includes(code)) invalid("กรุณาใช้ช่องบาร์โค้ดสำหรับรหัสบนสินค้า ระบบจะออกรหัส C1 ให้อัตโนมัติ")
  const codes = [code, ...barcodes]
  const checkedName = uniqueName && expected === null ? normalizeCatalogName(product.name) : ""
  if (redis) {
    const result = await redis.eval<(string | number)[], number>(writeProduct, [productKey, codeKey, orderKey, categoryKey, stockPositionsKey], [
      product.id, expected ?? "", JSON.stringify(product), JSON.stringify(codes), Date.parse(product.updatedAt), checkedName,
      categoryRevision === undefined ? "-" : categoryRevision ?? "", product.categoryId,
    ])
    if (result === -1) barcodeConflict()
    if (result === -2) nameConflict()
    if (result === -3) throw new ReceiptError(409, "หมวดสินค้าถูกแก้ไขแล้ว กรุณาเปิดหมวดล่าสุดก่อนบันทึก")
    if (result === -4) stockUnitConflict()
    if (result !== 1) productConflict()
  } else {
    const current = local.products.get(product.id)
    if ((current?.revision ?? null) !== expected) productConflict()
    if (current && localStockPositions.has(product.id) &&
        (current.units.stockKind !== product.units.stockKind || current.units.stockUnit !== product.units.stockUnit)) stockUnitConflict()
    if (categoryRevision !== undefined && (local.categories.get(product.categoryId)?.revision ?? null) !== categoryRevision) {
      throw new ReceiptError(409, "หมวดสินค้าถูกแก้ไขแล้ว กรุณาเปิดหมวดล่าสุดก่อนบันทึก")
    }
    if (checkedName && [...local.products.values()].some(({ name }) => normalizeCatalogName(name) === checkedName)) nameConflict()
    if (codes.some((key) => local.codes.has(key) && local.codes.get(key) !== product.id)) barcodeConflict()
    for (const sale of current?.units.sales ?? []) {
      if (sale.barcode) local.codes.delete(barcodeKey(sale.barcode))
    }
    for (const key of codes) local.codes.set(key, product.id)
    local.products.set(product.id, product)
  }
  return product
}
