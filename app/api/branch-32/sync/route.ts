import { createHash, timingSafeEqual } from "node:crypto"
import { v2 as cloudinary } from "cloudinary"
import { redis } from "@/lib/blob-store"
import { ReceiptError, receiptChannel, receiptResponse } from "@/lib/branch-32"

// One-way sync from the shop system (Mac, SQLite) to this site, so the shop's data can be viewed from outside.
// The shop is the source of truth: whatever it pushes overwrites the cloud copy of the same keys.
// Auth: `Authorization: Bearer <BRANCH_32_SYNC_TOKEN>` (Vercel env). Not reachable with a browser session.
//
//   { action: "digest" }               -> sha1 per hash field / list / string of every synced key + photo ids in them
//   { action: "push", ops: Op[] }      -> apply the changes (only keys in the allowlist below)
//   { action: "sign-photo", imageId }  -> signed Cloudinary upload params for that exact public_id
export const dynamic = "force-dynamic"
export const maxDuration = 60

const hashKeys = new Set([
  "branch-32:receipts:v1",
  "branch-32:{catalog-v1}:products",
  "branch-32:{catalog-v1}:codes",
  "branch-32:{catalog-v1}:categories",
  "branch-32:{catalog-v1}:stock-positions",
  "branch-32:{catalog-v1}:stock-movements",
  "branch-32:desk-notes:v1",
  "branch-32:opening:v1:tasks",
])
const historyPrefix = "branch-32:{catalog-v1}:stock-history:"
const checkoutPrefix = "branch-32:checkout:v1:"
const recentKey = "branch-32:{catalog-v1}:recent"
const orderKey = "branch-32:opening:v1:order"
const idPart = /^[A-Za-z0-9_-]{1,80}$/

function kindOf(key: string): "hash" | "list" | "string" | "zset" | null {
  if (hashKeys.has(key)) return "hash"
  if (key.startsWith(checkoutPrefix) && idPart.test(key.slice(checkoutPrefix.length))) return "hash"
  if (key.startsWith(historyPrefix) && idPart.test(key.slice(historyPrefix.length))) return "list"
  if (key === orderKey) return "string"
  if (key === recentKey) return "zset"
  return null
}

function stable(value: unknown): string {
  if (Array.isArray(value)) return "[" + value.map(stable).join(",") + "]"
  if (value && typeof value === "object") {
    return "{" + Object.keys(value).sort().map((key) => JSON.stringify(key) + ":" + stable((value as Record<string, unknown>)[key])).join(",") + "}"
  }
  return JSON.stringify(value) ?? "null"
}
const digestOf = (value: unknown) => createHash("sha1").update(stable(value)).digest("hex")

function collectPhotos(value: unknown, found: Set<string>) {
  if (!value || typeof value !== "object") return
  if (Array.isArray(value)) return value.forEach((item) => collectPhotos(item, found))
  const record = value as Record<string, unknown>
  if (typeof record.imageId === "string") found.add(record.imageId)
  for (const item of Object.values(record)) collectPhotos(item, found)
}

function authorize(request: Request) {
  const expected = process.env.BRANCH_32_SYNC_TOKEN?.trim() // pasting a copied file often brings its newline along
  if (!expected || expected.length < 32) throw new ReceiptError(503, "ยังไม่ได้ตั้งค่าการซิงก์")
  const given = request.headers.get("authorization")?.match(/^Bearer (\S+)$/)?.[1] ?? ""
  const a = createHash("sha256").update(given).digest()
  const b = createHash("sha256").update(expected).digest()
  if (!given || !timingSafeEqual(a, b)) throw new ReceiptError(401, "ไม่มีสิทธิ์ซิงก์")
}

async function digest() {
  if (!redis) throw new ReceiptError(503, "ฐานข้อมูลยังไม่พร้อม")
  const keys: string[] = []
  let cursor: string | number = 0
  do {
    const [next, batch]: [string | number, string[]] = await redis.scan(cursor, { match: "branch-32:*", count: 500 })
    keys.push(...batch)
    cursor = next
  } while (String(cursor) !== "0")
  const result: Record<string, { fields?: Record<string, string>; sha?: string }> = {}
  const photos = new Set<string>()
  for (const key of keys.sort()) {
    const kind = kindOf(key)
    if (kind === "hash") {
      const value = await redis.hgetall<Record<string, unknown>>(key) ?? {}
      collectPhotos(value, photos)
      result[key] = { fields: Object.fromEntries(Object.entries(value).map(([field, item]) => [field, digestOf(item)])) }
    } else if (kind === "list") {
      const value = await redis.lrange(key, 0, -1)
      collectPhotos(value, photos)
      result[key] = { sha: digestOf(value) }
    } else if (kind === "string") {
      result[key] = { sha: digestOf(await redis.get(key)) }
    }
  }
  return { keys: result, photos: [...photos].sort() }
}

type Op = {
  key: string
  hset?: Record<string, unknown>
  hdel?: string[]
  list?: unknown[] | null
  set?: unknown
  zadd?: [number, string][]
  zrem?: string[]
}

async function push(ops: unknown) {
  if (!redis) throw new ReceiptError(503, "ฐานข้อมูลยังไม่พร้อม")
  if (!Array.isArray(ops) || ops.length > 2000) throw new ReceiptError(400, "ข้อมูลซิงก์ไม่ถูกต้อง")
  const tx = redis.multi()
  let commands = 0
  for (const raw of ops as Op[]) {
    const kind = raw && typeof raw.key === "string" ? kindOf(raw.key) : null
    if (!kind) throw new ReceiptError(400, "คีย์นี้ซิงก์ไม่ได้")
    const { key } = raw
    if (kind === "hash") {
      if (raw.hset && typeof raw.hset === "object" && Object.keys(raw.hset).length) { tx.hset(key, raw.hset); commands++ }
      if (Array.isArray(raw.hdel) && raw.hdel.length) { tx.hdel(key, ...raw.hdel.map(String)); commands++ }
    } else if (kind === "list") {
      if (raw.list !== null && !Array.isArray(raw.list)) throw new ReceiptError(400, "ข้อมูลซิงก์ไม่ถูกต้อง")
      tx.del(key); commands++
      if (raw.list?.length) { tx.rpush(key, ...raw.list); commands++ }
    } else if (kind === "string") {
      if (raw.set === null || raw.set === undefined) tx.del(key)
      else tx.set(key, raw.set)
      commands++
    } else if (kind === "zset") {
      for (const [score, member] of raw.zadd ?? []) {
        if (!Number.isFinite(score) || typeof member !== "string") throw new ReceiptError(400, "ข้อมูลซิงก์ไม่ถูกต้อง")
        tx.zadd(key, { score, member }); commands++
      }
      if (Array.isArray(raw.zrem) && raw.zrem.length) { tx.zrem(key, ...raw.zrem.map(String)); commands++ }
    }
  }
  if (commands) {
    await tx.exec()
    await redis.publish(receiptChannel, "sync")
  }
  return { applied: commands }
}

const photoFolders: Record<string, { format: "jpg" | "webp"; transformation: string }> = {
  "31-PANICH/branch-32-receipts": { format: "jpg", transformation: "a_exif/c_limit,h_3840,w_3840/q_76" },
  "31-PANICH/branch-32-notes": { format: "jpg", transformation: "a_exif/c_limit,h_3840,w_3840/q_76" },
  "31-PANICH/branch-32-catalog": { format: "webp", transformation: "a_exif/c_limit,h_1600,w_1600/q_80" },
}

function signPhoto(imageId: unknown) {
  const match = typeof imageId === "string" ? imageId.match(/^(31-PANICH\/branch-32-[a-z]+)\/[A-Za-z0-9_-]{1,80}\/[A-Za-z0-9_-]{1,80}$/) : null
  const folder = match && photoFolders[match[1]]
  if (!folder) throw new ReceiptError(400, "รหัสภาพไม่ถูกต้อง")
  const { cloud_name, api_key, api_secret } = cloudinary.config({ secure: true })
  if (!cloud_name || !api_key || !api_secret) throw new ReceiptError(503, "ระบบแนบรูปยังไม่พร้อม")
  const params = {
    timestamp: Math.floor(Date.now() / 1000),
    public_id: imageId as string,
    type: "authenticated",
    overwrite: false,
    ...folder,
  }
  return {
    uploadUrl: `https://api.cloudinary.com/v1_1/${cloud_name}/image/upload`,
    params: { ...params, api_key, signature: cloudinary.utils.api_sign_request(params, api_secret) },
  }
}

export async function POST(request: Request) {
  try {
    authorize(request)
    const body = await request.json().catch(() => null) as { action?: string; ops?: unknown; imageId?: unknown } | null
    const headers = { "Cache-Control": "private, no-store" }
    if (body?.action === "digest") return Response.json(await digest(), { headers })
    if (body?.action === "push") return Response.json(await push(body.ops), { headers })
    if (body?.action === "sign-photo") return Response.json(signPhoto(body.imageId), { headers })
    throw new ReceiptError(400, "คำสั่งซิงก์ไม่ถูกต้อง")
  } catch (error) {
    return receiptResponse(error)
  }
}
