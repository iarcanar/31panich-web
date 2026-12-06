import { randomUUID } from "node:crypto"
import { EventEmitter } from "node:events"
import { redis } from "@/lib/blob-store"
import { getBranchUser } from "./branch-32-auth"
import { defaultReceiptReceiver, receiptKinds, type Receipt, type ReceiptKind } from "./branch-32-types"

export const receiptKey = "branch-32:receipts:v1"
export const receiptChannel = "branch-32:receipts:change"

type StoredReceipt = Omit<Receipt, "total"> & {
  total?: string
  revision: string
  imageVersion?: number
}

const deletedReceipt = "deleted"
type ReceiptEntry = StoredReceipt | typeof deletedReceipt

const dev = globalThis as typeof globalThis & {
  branch32Store?: { records: Map<string, ReceiptEntry>; version: string; events: EventEmitter }
}
export const branchDevStore = dev.branch32Store ??= {
  records: new Map(),
  version: "",
  events: new EventEmitter(),
}

export class ReceiptError extends Error {
  constructor(public status: number, message: string) {
    super(message)
  }
}

export function receiptResponse(error: unknown) {
  if (error instanceof ReceiptError) return receiptJSON({ error: error.message }, error.status)
  console.error("[branch-32] Request failed:", error instanceof Error ? error.name : "Unknown error")
  return receiptJSON({ error: "ระบบ 32พานิชขัดข้องชั่วคราว กรุณาลองใหม่" }, 500)
}

export function receiptJSON(body: unknown, status = 200) {
  return Response.json(body, { status, headers: { "Cache-Control": "private, no-store" } })
}

export const branchUser = getBranchUser

export function requireBranchOrigin(request: Request) {
  const origin = request.headers.get("origin")
  const host = request.headers.get("host") ?? new URL(request.url).host
  if (origin && new URL(origin).host !== host) throw new ReceiptError(403, "เปิดแอปจากลิงก์ของร้านแล้วลองอีกครั้ง")
}

export async function requireBranchUser(request: Request) {
  const user = await branchUser()
  if (!user) throw new ReceiptError(401, "กรุณาเข้าสู่ระบบอีกครั้ง")
  if (request.method !== "GET") requireBranchOrigin(request)
  return user
}

export function receiptId(value: unknown): string {
  if (typeof value !== "string" || !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(value)) {
    throw new ReceiptError(400, "รหัสบิลไม่ถูกต้อง")
  }
  return value
}

export function receiptKind(value: unknown): ReceiptKind {
  if (typeof value !== "string" || !Object.hasOwn(receiptKinds, value)) {
    throw new ReceiptError(400, "กรุณาเลือกประเภทบิล")
  }
  return value as ReceiptKind
}

export async function receiptBody(request: Request): Promise<Record<string, unknown>> {
  const body: unknown = await request.json().catch(() => null)
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    throw new ReceiptError(400, "ข้อมูลบิลไม่ถูกต้อง")
  }
  return body as Record<string, unknown>
}

export function receiptDate(value: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return ""
  const date = new Date(value)
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value ? value : ""
}

function ensureStore() {
  if (!redis && process.env.VERCEL === "1") throw new ReceiptError(503, "ระบบเก็บบิลยังไม่พร้อม")
}

export function publicReceipt(record: StoredReceipt): Receipt {
  const { id, kind, date, customer, total, receiver, text, notes, imageId, createdAt, updatedAt } = record
  return { id, kind: kind ?? null, date, customer, total: total ?? "", receiver, text, notes: notes ?? "", imageId, createdAt, updatedAt }
}

export async function listReceipts(since: string | null) {
  ensureStore()
  if (redis && since && await redis.hget(receiptKey, "_version") === since) return null
  if (!redis && since && branchDevStore.version === since) return null
  const stored = redis ? await redis.hgetall<Record<string, StoredReceipt | string>>(receiptKey) : null
  const updatedAt = redis ? String(stored?._version ?? "") : branchDevStore.version
  const entries = redis ? Object.entries(stored ?? {}) : [...branchDevStore.records]
  const records: StoredReceipt[] = []
  const deletedIds: string[] = []
  for (const [id, value] of entries) {
    if (value === deletedReceipt) deletedIds.push(id)
    else if (value && typeof value === "object") records.push(value)
  }
  return { receipts: records.sort((a, b) => b.createdAt.localeCompare(a.createdAt)).map(publicReceipt), deletedIds, updatedAt }
}

async function readReceiptEntry(id: string) {
  ensureStore()
  return redis ? await redis.hget<ReceiptEntry>(receiptKey, id) : branchDevStore.records.get(id) ?? null
}

export async function existingReceipt(id: string) {
  const receipt = await readReceiptEntry(id)
  if (!receipt || receipt === deletedReceipt) throw new ReceiptError(404, "ไม่พบบิลนี้")
  return receipt
}

const writeReceipt = `
local prior = redis.call('HGET', KEYS[1], ARGV[1])
if prior then
  local entry = cjson.decode(prior)
  if type(entry) ~= 'table' or entry.revision ~= ARGV[2] then return 0 end
elseif ARGV[2] ~= '' then
  return 0
end
redis.call('HSET', KEYS[1], ARGV[1], ARGV[3], '_version', ARGV[4])
redis.pcall('PUBLISH', ARGV[5], 'change')
return 1
`

async function commitReceipt(id: string, previous: StoredReceipt | null, next: ReceiptEntry, version: string) {
  if (redis) {
    const written = await redis.eval(writeReceipt, [receiptKey], [
      id, previous?.revision ?? "", JSON.stringify(next), version, receiptChannel,
    ])
    return written === 1
  }
  const current = branchDevStore.records.get(id)
  if (current === deletedReceipt || current?.revision !== previous?.revision) return false
  branchDevStore.records.set(id, next)
  branchDevStore.version = version
  branchDevStore.events.emit("change")
  return true
}

export async function removeReceipt(id: string, expectedUpdatedAt: string) {
  const current = await readReceiptEntry(id)
  if (!current || current === deletedReceipt) return
  if (current.updatedAt !== expectedUpdatedAt ||
      !await commitReceipt(id, current, deletedReceipt, randomUUID())) {
    const latest = await readReceiptEntry(id)
    if (latest === deletedReceipt) return
    throw new ReceiptError(409, "บิลนี้มีการเปลี่ยนแปลง กรุณาตรวจข้อมูลล่าสุดก่อนลบ")
  }
}

export async function changeReceipt(
  id: string,
  update: (current: StoredReceipt | null) => Partial<StoredReceipt> | null,
) {
  for (let attempt = 0; attempt < 6; attempt++) {
    const current = await readReceiptEntry(id)
    if (current === deletedReceipt) throw new ReceiptError(404, "บิลนี้ถูกลบแล้ว")
    const fields = update(current)
    if (!fields && current) return current
    if (!fields) throw new ReceiptError(404, "ไม่พบบิลนี้")
    const updatedAt = new Date(Math.max(Date.now(), current ? Date.parse(current.updatedAt) + 1 : 0)).toISOString()
    const revision = randomUUID()
    const defaults: Receipt = {
      id, kind: null, date: "", customer: "", total: "", receiver: defaultReceiptReceiver, text: "", notes: "", imageId: "",
      createdAt: updatedAt, updatedAt,
    }
    const next: StoredReceipt = { ...(current ?? defaults), ...fields, updatedAt, revision }
    if (await commitReceipt(id, current, next, revision)) return next
  }
  throw new ReceiptError(409, "มีการแก้ไขพร้อมกัน กรุณาบันทึกอีกครั้ง")
}
