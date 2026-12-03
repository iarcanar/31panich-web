import {
  changeReceipt, listReceipts, publicReceipt, receiptBody, receiptDate, ReceiptError,
  receiptId, receiptJSON, receiptResponse, requireBranchUser,
} from "@/lib/branch-32"
import type { ReceiptFields } from "@/lib/branch-32-types"

export const dynamic = "force-dynamic"

export async function GET(request: Request) {
  try {
    await requireBranchUser(request)
    const since = new URL(request.url).searchParams.get("since")
    const list = await listReceipts(since)
    if (!list) return new Response(null, { status: 304, headers: { "Cache-Control": "private, no-store" } })
    return receiptJSON(list)
  } catch (error) {
    return receiptResponse(error)
  }
}

export async function POST(request: Request) {
  try {
    await requireBranchUser(request)
    const id = receiptId((await receiptBody(request)).id)
    const receipt = await changeReceipt(id, current => current ? null : {})
    return receiptJSON({ receipt: publicReceipt(receipt) })
  } catch (error) {
    return receiptResponse(error)
  }
}

const fieldLimits = { date: 10, customer: 180, receiver: 120, text: 40000 } satisfies Record<keyof ReceiptFields, number>

export async function PATCH(request: Request) {
  try {
    await requireBranchUser(request)
    const body = await receiptBody(request)
    const id = receiptId(body.id)
    if (!body.fields || typeof body.fields !== "object" || Array.isArray(body.fields)) {
      throw new ReceiptError(400, "ข้อมูลบิลไม่ถูกต้อง")
    }
    const fields: Partial<ReceiptFields> = {}
    for (const key of Object.keys(fieldLimits) as Array<keyof ReceiptFields>) {
      const value = (body.fields as Record<string, unknown>)[key]
      if (value === undefined) continue
      if (typeof value !== "string" || value.length > fieldLimits[key] || (key === "date" && value && !receiptDate(value))) {
        throw new ReceiptError(400, "ข้อมูลบิลยาวเกินกำหนดหรือรูปแบบวันที่ไม่ถูกต้อง")
      }
      fields[key] = value
    }
    const receipt = await changeReceipt(id, current => {
      if (!current) throw new ReceiptError(404, "ไม่พบบิลนี้")
      return Object.keys(fields).length ? fields : null
    })
    return receiptJSON({ receipt: publicReceipt(receipt) })
  } catch (error) {
    return receiptResponse(error)
  }
}
