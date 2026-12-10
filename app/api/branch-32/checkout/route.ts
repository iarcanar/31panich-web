import { checkoutTotal } from "@/app/branch-32/checkout-math"
import { ReceiptError, receiptId, receiptJSON, receiptResponse, requireBranchUser } from "@/lib/branch-32"
import { isCheckoutAmounts, type CheckoutCloseout } from "@/lib/branch-32-checkout-types"
import { redis } from "@/lib/blob-store"

const dev = globalThis as typeof globalThis & { branch32Closeouts?: Map<string, CheckoutCloseout> }
const local = dev.branch32Closeouts ??= new Map<string, CheckoutCloseout>()

async function closeoutBody(request: Request) {
  const maxBytes = 64 * 1024
  const tooLarge = () => new ReceiptError(413, "ข้อมูลปิดยอดใหญ่เกินกำหนด")
  if (Number(request.headers.get("content-length")) > maxBytes) throw tooLarge()
  if (!request.body) throw new ReceiptError(400, "ข้อมูลปิดยอดไม่ถูกต้อง")
  const reader = request.body.getReader()
  const decoder = new TextDecoder()
  let length = 0
  let text = ""
  try {
    for (;;) {
      const chunk = await reader.read()
      if (chunk.done) break
      length += chunk.value.byteLength
      if (length > maxBytes) {
        void reader.cancel().catch(() => {})
        throw tooLarge()
      }
      text += decoder.decode(chunk.value, { stream: true })
    }
    const data: unknown = JSON.parse(text + decoder.decode())
    if (data && typeof data === "object" && !Array.isArray(data)) return data as Record<string, unknown>
  } catch (error) {
    if (error instanceof ReceiptError) throw error
  } finally {
    reader.releaseLock()
  }
  throw new ReceiptError(400, "ข้อมูลปิดยอดไม่ถูกต้อง")
}

export async function POST(request: Request) {
  try {
    const user = await requireBranchUser(request)
    const body = await closeoutBody(request)
    const id = receiptId(body.id)
    const { amounts } = body
    if (!isCheckoutAmounts(amounts)) {
      throw new ReceiptError(400, "รายการปิดยอดไม่ถูกต้อง")
    }
    const replaces = body.replaces === undefined ? undefined : receiptId(body.replaces)
    if (replaces === id) throw new ReceiptError(400, "รหัสบิลไม่ถูกต้อง")
    const closeout: CheckoutCloseout = {
      id, closedAt: new Date().toISOString(), count: amounts.length, total: checkoutTotal(amounts), amounts,
      ...(replaces ? { replaces } : {}),
    }
    const key = "branch-32:checkout:v1:" + user.id
    let saved: CheckoutCloseout | null
    if (redis) {
      saved = await redis.hsetnx(key, id, closeout) ? closeout : await redis.hget<CheckoutCloseout>(key, id)
    } else {
      if (process.env.VERCEL === "1") throw new ReceiptError(503, "ระบบเก็บประวัติยังไม่พร้อม")
      const localKey = key + ":" + id
      saved = local.get(localKey) ?? closeout
      local.set(localKey, saved)
    }
    if (!saved || saved.count !== closeout.count || saved.total !== closeout.total || saved.replaces !== replaces ||
        saved.amounts?.some((amount, index) => amount !== amounts[index])) {
      throw new ReceiptError(409, "ข้อมูลปิดยอดไม่ตรงกับรายการที่บันทึก")
    }
    return receiptJSON({ closeout: saved })
  } catch (error) {
    return receiptResponse(error)
  }
}
