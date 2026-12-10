import { redis } from "@/lib/blob-store"
import { ReceiptError, receiptResponse, requireBranchUser } from "@/lib/branch-32"
import { branchPhotoSourceUrl } from "@/lib/branch-32-photo"

// Read-only dump of every branch-32 Redis key, for importing into the shop system (docs/plan-shop-system.md).
export const dynamic = "force-dynamic"
export const maxDuration = 60

const maxBytes = 4 * 1024 * 1024 // stay under the Vercel response limit

type Dumped =
  | { type: "hash"; value: Record<string, unknown> }
  | { type: "string"; value: unknown }
  | { type: "list" | "set"; value: unknown[] }
  | { type: "zset"; value: [string, number][] }

function collectPhotos(value: unknown, found: Map<string, number | undefined>) {
  if (!value || typeof value !== "object") return
  if (Array.isArray(value)) return value.forEach((item) => collectPhotos(item, found))
  const record = value as Record<string, unknown>
  if (typeof record.imageId === "string") found.set(record.imageId, typeof record.version === "number" ? record.version : found.get(record.imageId))
  for (const item of Object.values(record)) collectPhotos(item, found)
}

async function dumpKey(key: string): Promise<Dumped | null> {
  if (!redis) return null
  const type = await redis.type(key)
  if (type === "hash") return { type, value: await redis.hgetall<Record<string, unknown>>(key) ?? {} }
  if (type === "string") return { type, value: await redis.get(key) }
  if (type === "list") return { type, value: await redis.lrange(key, 0, -1) }
  if (type === "set") return { type, value: await redis.smembers(key) }
  if (type === "zset") {
    const flat = await redis.zrange<(string | number)[]>(key, 0, -1, { withScores: true })
    const pairs: [string, number][] = []
    for (let index = 0; index < flat.length; index += 2) pairs.push([String(flat[index]), Number(flat[index + 1])])
    return { type, value: pairs }
  }
  return null
}

export async function GET(request: Request) {
  try {
    const user = await requireBranchUser(request)
    if (user.role !== "admin") throw new ReceiptError(403, "เฉพาะแอดมินดึงข้อมูลทั้งหมดได้")
    if (!redis) throw new ReceiptError(503, "ฐานข้อมูลยังไม่พร้อม")
    const keys: string[] = []
    let cursor: string | number = 0
    do {
      const [next, batch]: [string | number, string[]] = await redis.scan(cursor, { match: "branch-32:*", count: 500 })
      keys.push(...batch)
      cursor = next
    } while (String(cursor) !== "0")
    keys.sort()

    const dumped: Record<string, Dumped> = {}
    const skipped: string[] = []
    for (const key of keys) {
      const entry = await dumpKey(key)
      if (entry) dumped[key] = entry
      else skipped.push(key)
    }
    const found = new Map<string, number | undefined>()
    collectPhotos(dumped, found)
    const photos = Object.fromEntries([...found].map(([imageId, version]) => [imageId, branchPhotoSourceUrl(imageId, version)]))

    const body = JSON.stringify({ format: "branch32-export-v1", exportedAt: new Date().toISOString(), keys: dumped, skipped, photos })
    if (Buffer.byteLength(body) > maxBytes) {
      const sizes = Object.fromEntries(Object.entries(dumped).map(([key, entry]) => [key, Buffer.byteLength(JSON.stringify(entry))]))
      return Response.json({ error: "ข้อมูลใหญ่เกินกว่าจะดึงในครั้งเดียว", sizes }, { status: 413, headers: { "Cache-Control": "private, no-store" } })
    }
    const day = new Date().toLocaleDateString("sv-SE", { timeZone: "Asia/Bangkok" })
    return new Response(body, {
      headers: {
        "Content-Type": "application/json; charset=utf-8",
        "Content-Disposition": `attachment; filename="32panich-export-${day}.json"`,
        "Cache-Control": "private, no-store",
        "X-Content-Type-Options": "nosniff",
      },
    })
  } catch (error) {
    return receiptResponse(error)
  }
}
