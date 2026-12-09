import { createHash } from "node:crypto"
import Big from "big.js"
import { redis } from "@/lib/blob-store"
import { ReceiptError } from "./branch-32"
import { catalogProductsKey, readCatalogProduct } from "./branch-32-catalog"
import type { CatalogProduct } from "./branch-32-catalog-types"
import { localStockPositions, stockPositionsKey } from "./branch-32-stock-state"
import { stockCountTotal, stockCountUnits, type StockCountInput, type StockMovement, type StockPosition, type StockSnapshot } from "./branch-32-stock-types"

const movementKey = "branch-32:{catalog-v1}:stock-movements"
const historyKey = (id: string) => "branch-32:{catalog-v1}:stock-history:" + id
const pageSize = 15
type StoredMovement = { intent: string; movement: StockMovement }
const dev = globalThis as typeof globalThis & {
  branch32StockMovements?: Map<string, StoredMovement>
  branch32StockHistory?: Map<string, string[]>
}
const movements = dev.branch32StockMovements ??= new Map<string, StoredMovement>()
const history = dev.branch32StockHistory ??= new Map<string, string[]>()

function requireStore() {
  if (!redis && process.env.NODE_ENV === "production") throw new ReceiptError(503, "ฐานข้อมูลสต็อกยังไม่พร้อม")
}

function decode<T>(value: string | T): T {
  return typeof value === "string" ? JSON.parse(value) as T : value
}

const readSnapshot = `
local product = redis.call('HGET', KEYS[1], ARGV[1])
if not product then return {} end
local position = redis.call('HGET', KEYS[2], ARGV[1]) or ''
local result = {product, position}
for _, id in ipairs(redis.call('LRANGE', KEYS[4], ARGV[2], ARGV[3])) do
  result[#result + 1] = redis.call('HGET', KEYS[3], id)
end
return result
`

export async function readStockSnapshot(id: string, offset: number): Promise<StockSnapshot> {
  requireStore()
  let product: CatalogProduct | null
  let position: StockPosition | null
  let records: StoredMovement[]
  if (redis) {
    const [rawProduct, rawPosition, ...rows] = await redis.eval<(string | number)[], [string | CatalogProduct, string | StockPosition, ...(string | StoredMovement)[]]>(
      readSnapshot, [catalogProductsKey, stockPositionsKey, movementKey, historyKey(id)], [id, offset, offset + pageSize],
    )
    product = rawProduct ? decode(rawProduct) : null
    position = rawPosition ? decode(rawPosition) : null
    records = rows.map((row) => decode(row))
  } else {
    product = await readCatalogProduct(id)
    position = localStockPositions.get(id) ?? null
    records = (history.get(id) ?? []).slice(offset, offset + pageSize + 1).map((movementId) => movements.get(movementId)!)
  }
  if (!product) throw new ReceiptError(404, "ไม่พบสินค้า")
  const { code, name, revision, units, photo } = product
  return {
    product: { id, code, name, revision, units, photo },
    position,
    movements: records.slice(0, pageSize).map((record) => record.movement),
    nextOffset: records.length > pageSize ? offset + pageSize : null,
  }
}

const writeCount = `
local stored = redis.call('HGET', KEYS[3], ARGV[1])
if stored then
  if cjson.decode(stored).intent == ARGV[2] then return {1, stored} end
  return {-1}
end
local product = redis.call('HGET', KEYS[1], ARGV[3])
if not product or cjson.decode(product).revision ~= ARGV[4] then return {-2} end
local current = redis.call('HGET', KEYS[2], ARGV[3])
local revision = current and cjson.decode(current).revision or ''
if revision ~= ARGV[5] then return {-3} end
redis.call('HSET', KEYS[2], ARGV[3], ARGV[6])
redis.call('HSET', KEYS[3], ARGV[1], ARGV[7])
redis.call('LPUSH', KEYS[4], ARGV[1])
return {1, ARGV[7]}
`

function requestConflict(): never {
  throw new ReceiptError(409, "รหัสรายการนี้ถูกใช้กับยอดนับอื่นแล้ว")
}

function productConflict(): never {
  throw new ReceiptError(409, "สินค้าเปลี่ยนแล้ว กรุณาเปิดข้อมูลล่าสุดและตรวจหน่วยอีกครั้ง")
}

function stockConflict(): never {
  throw new ReceiptError(409, "ยอดสต็อกเปลี่ยนแล้ว กรุณาเปิดยอดล่าสุดก่อนยืนยัน")
}

export async function saveStockCount(input: StockCountInput, actor: { id: string; name: string }): Promise<StockMovement> {
  requireStore()
  const intent = createHash("sha256").update(JSON.stringify([actor.id, input])).digest("hex")
  const readMovement = () => redis ? redis.hget<StoredMovement>(movementKey, input.requestId) : movements.get(input.requestId)
  const previous = await readMovement()
  if (previous) return previous.intent === intent ? previous.movement : requestConflict()

  const [product, position] = await Promise.all([
    readCatalogProduct(input.productId),
    redis ? redis.hget<StockPosition>(stockPositionsKey, input.productId) : localStockPositions.get(input.productId) ?? null,
  ])
  const outdatedProduct = product?.revision !== input.productRevision
  if (outdatedProduct || (position?.revision ?? null) !== input.stockRevision) {
    const replay = await readMovement()
    if (replay) return replay.intent === intent ? replay.movement : requestConflict()
    if (outdatedProduct) productConflict()
    stockConflict()
  }
  if (!product) productConflict()
  const unit = stockCountUnits(product).find(({ key }) => key === input.unitKey)
  if (!unit) throw new ReceiptError(400, "กรุณาเลือกหน่วยที่นับ")
  const after = stockCountTotal(input.count, unit.factor, product.units.stockKind)
  if (after == null) throw new ReceiptError(400, "จำนวนที่นับแปลงเป็นหน่วยสต็อกไม่ได้")
  const before = position?.quantity ?? null
  const recordedAt = new Date().toISOString()
  const next: StockPosition = {
    quantity: after, stockUnit: product.units.stockUnit, stockKind: product.units.stockKind,
    revision: input.requestId, updatedAt: recordedAt,
  }
  const movement: StockMovement = {
    id: input.requestId, productId: product.id, kind: position ? "count" : "opening", stockUnit: next.stockUnit,
    countUnit: unit.unit, count: input.count, factor: unit.factor, before, after,
    change: new Big(after).minus(before ?? 0).toFixed(), reason: input.reason,
    actorId: actor.id, actorName: actor.name, recordedAt,
  }
  const record: StoredMovement = { intent, movement }
  if (redis) {
    const [result, raw] = await redis.eval<string[], [number, (string | StoredMovement)?]>(writeCount,
      [catalogProductsKey, stockPositionsKey, movementKey, historyKey(product.id)], [
        input.requestId, intent, product.id, input.productRevision,
        input.stockRevision ?? "", JSON.stringify(next), JSON.stringify(record),
      ])
    if (result === -1) requestConflict()
    if (result === -2) productConflict()
    if (result === -3) stockConflict()
    if (result !== 1 || !raw) throw Error("Stock count commit returned no movement")
    return decode(raw).movement
  }
  const replay = movements.get(input.requestId)
  if (replay) return replay.intent === intent ? replay.movement : requestConflict()
  if ((localStockPositions.get(product.id)?.revision ?? null) !== input.stockRevision) stockConflict()
  localStockPositions.set(product.id, next)
  movements.set(input.requestId, record)
  const ids = history.get(product.id) ?? []
  ids.unshift(input.requestId)
  history.set(product.id, ids)
  return movement
}
