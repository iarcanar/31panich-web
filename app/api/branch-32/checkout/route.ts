import { checkoutTotal } from "@/app/branch-32/checkout-math"
import { ReceiptError, receiptBody, receiptId, receiptJSON, receiptResponse, requireBranchUser } from "@/lib/branch-32"
import { checkoutGroupLimit, type CheckoutCloseout } from "@/lib/branch-32-checkout-types"
import { redis } from "@/lib/blob-store"

const dev = globalThis as typeof globalThis & { branch32Closeouts?: Map<string, CheckoutCloseout> }
const local = dev.branch32Closeouts ??= new Map<string, CheckoutCloseout>()

export async function POST(request: Request) {
  try {
    const user = await requireBranchUser(request)
    const body = await receiptBody(request)
    const id = receiptId(body.id)
    const { amounts } = body
    if (!Array.isArray(amounts) || !amounts.length || amounts.length > checkoutGroupLimit ||
        !amounts.every((amount) => typeof amount === "string" && /^-?\d{1,17}\.\d{2}$/.test(amount))) {
      throw new ReceiptError(400, "รายการปิดยอดไม่ถูกต้อง")
    }
    const closeout: CheckoutCloseout = {
      id, closedAt: new Date().toISOString(), count: amounts.length, total: checkoutTotal(amounts),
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
    if (!saved || saved.count !== closeout.count || saved.total !== closeout.total) {
      throw new ReceiptError(409, "ข้อมูลปิดยอดไม่ตรงกับรายการที่บันทึก")
    }
    return receiptJSON({ closeout: saved })
  } catch (error) {
    return receiptResponse(error)
  }
}
