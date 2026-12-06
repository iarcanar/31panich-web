import {
  changeReceipt, listReceipts, publicReceipt, receiptBody, receiptDate, ReceiptError,
  receiptId, receiptJSON, receiptKind, receiptResponse, removeReceipt, requireBranchUser,
} from "@/lib/branch-32"
import { receiptDay, receiptTotalMaxLength, type ReceiptFields } from "@/lib/branch-32-types"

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
    const body = await receiptBody(request)
    const id = receiptId(body.id)
    const kind = receiptKind(body.kind)
    const date = body.date === undefined ? receiptDay() : typeof body.date === "string" ? receiptDate(body.date) : ""
    if (!date) throw new ReceiptError(400, "รูปแบบวันที่ไม่ถูกต้อง")
    const receipt = await changeReceipt(id, current => {
      if (!current) return { kind, date }
      if (current.kind !== kind) throw new ReceiptError(409, "บิลนี้ถูกสร้างเป็นอีกประเภทแล้ว")
      return null
    })
    return receiptJSON({ receipt: publicReceipt(receipt) })
  } catch (error) {
    return receiptResponse(error)
  }
}

const fieldLimits = { date: 10, customer: 180, total: receiptTotalMaxLength, receiver: 120, text: 40000, notes: 8000 } satisfies Record<keyof ReceiptFields, number>

export async function PATCH(request: Request) {
  try {
    await requireBranchUser(request)
    const body = await receiptBody(request)
    const id = receiptId(body.id)
    const kind = body.kind === undefined ? undefined : receiptKind(body.kind)
    const expected = body.expectedUpdatedAt
    if (expected !== undefined && (typeof expected !== "string" || !expected)) {
      throw new ReceiptError(400, "ข้อมูลเวอร์ชันของบิลไม่ถูกต้อง")
    }
    const input = body.fields ?? {}
    if (typeof input !== "object" || Array.isArray(input)) {
      throw new ReceiptError(400, "ข้อมูลบิลไม่ถูกต้อง")
    }
    const fields: Partial<ReceiptFields> = {}
    for (const key of Object.keys(fieldLimits) as Array<keyof ReceiptFields>) {
      const value = (input as Record<string, unknown>)[key]
      if (value === undefined) continue
      if (key === "total" && (typeof value !== "string" || !/^[0-9]*$/.test(value) || value.length > receiptTotalMaxLength)) {
        throw new ReceiptError(400, "กรอกยอดรวมเป็นตัวเลขเต็มบาทไม่เกิน 12 หลัก")
      }
      if (typeof value !== "string" || value.length > fieldLimits[key] || (key === "date" && value && !receiptDate(value))) {
        throw new ReceiptError(400, "ข้อมูลบิลยาวเกินกำหนดหรือรูปแบบวันที่ไม่ถูกต้อง")
      }
      fields[key] = value
    }
    const receipt = await changeReceipt(id, current => {
      if (!current) throw new ReceiptError(404, "ไม่พบบิลนี้")
      if (expected !== undefined && current.updatedAt !== expected) {
        throw new ReceiptError(409, "บิลนี้มีการเปลี่ยนแปลง กรุณาตรวจข้อมูลล่าสุดก่อนบันทึก")
      }
      if (kind && kind !== current.kind) return { ...fields, kind }
      return Object.keys(fields).length ? fields : null
    })
    return receiptJSON({ receipt: publicReceipt(receipt) })
  } catch (error) {
    return receiptResponse(error)
  }
}

export async function DELETE(request: Request) {
  try {
    await requireBranchUser(request)
    const body = await receiptBody(request)
    const id = receiptId(body.id)
    if (typeof body.expectedUpdatedAt !== "string" || !body.expectedUpdatedAt) {
      throw new ReceiptError(400, "ข้อมูลเวอร์ชันของบิลไม่ถูกต้อง")
    }
    await removeReceipt(id, body.expectedUpdatedAt)
    return receiptJSON({ ok: true })
  } catch (error) {
    return receiptResponse(error)
  }
}
