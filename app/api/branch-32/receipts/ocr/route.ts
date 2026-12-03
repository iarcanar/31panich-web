import { randomUUID } from "node:crypto"
import {
  changeReceipt, publicReceipt, receiptBody, receiptDate, ReceiptError,
  receiptId, receiptJSON, receiptResponse, requireBranchUser,
} from "@/lib/branch-32"
import type { ReceiptKind } from "@/lib/branch-32-types"

const leaseDuration = 120000
const dateValue = String.raw`[^\S\r\n]*[:：.]?[^\S\r\n]*(\d{1,4})\s*[/.-]\s*(\d{1,2})\s*[/.-]\s*(\d{2,4})`
const genericDate = new RegExp(String.raw`(?:วัน\s*ที[่]?|(?:^|\n)[^\S\r\n]*date)` + dateValue, "i")
const supplierDate = new RegExp(String.raw`(?:วัน\s*ที[่]?\s*(?:รับ\s*)?วาง\s*บิล|(?:billing|invoice)\s+date)` + dateValue, "i")
const customerName = /^[^\S\r\n]*(?:(?:ชื[่]?อ\s*)?ลูกค้า|ชื[่]?อ\s*ผู้ซื้อ|customer(?: name)?)(?:[^\S\r\n]*[:：][^\S\r\n]*|[^\S\r\n]+)([^\r\n]+)/im
const supplierName = /^[^\S\r\n]*(?:(?:ชื[่]?อ\s*)?(?:ซัพพลายเออร์|ผู[้]?\s*(?:วางบิล|ขาย|จำหน่าย))|(?:supplier|vendor|seller)(?: name)?)(?:[^\S\r\n]*[:：][^\S\r\n]*|[^\S\r\n]+)([^\r\n]+)/im

function extractedFields(text: string, kind: ReceiptKind | null) {
  const digits = text.replace(/[๐-๙]/g, digit => String("๐๑๒๓๔๕๖๗๘๙".indexOf(digit)))
  const found = (kind === "supplier" && digits.match(supplierDate)) || digits.match(genericDate)
  let date = ""
  if (found) {
    const [, first, month, last] = found
    const [day, rawYear] = first.length === 4 ? [last, first] : [first, last]
    const number = Number(rawYear)
    let year = number
    if (rawYear.length === 2) year = number + (number >= 50 ? 2500 : 2000)
    if (year >= 2400) year -= 543
    date = receiptDate(`${year}-${month.padStart(2, "0")}-${day.padStart(2, "0")}`)
  }
  const customer = text.match(kind === "supplier" ? supplierName : customerName)?.[1]?.trim().slice(0, 180) ?? ""
  return { date, customer }
}

export async function POST(request: Request) {
  try {
    await requireBranchUser(request)
    const body = await receiptBody(request)
    const id = receiptId(body.id)
    const lease = randomUUID()
    const receipt = await changeReceipt(id, current => {
      if (!current?.imageId || current.imageId !== body.imageId) throw new ReceiptError(409, "ภาพบิลเปลี่ยนแล้ว กรุณาเปิดบิลอีกครั้ง")
      if (current.ocrStatus === "done" || (current.ocrStatus === "reading" &&
          Date.now() - (current.ocrStartedAt ?? 0) < leaseDuration)) return null
      return { ocrStatus: "reading", ocrLease: lease, ocrStartedAt: Date.now() }
    })
    return receiptJSON({ receipt: publicReceipt(receipt), lease: receipt.ocrLease === lease ? lease : undefined })
  } catch (error) {
    return receiptResponse(error)
  }
}

export async function PATCH(request: Request) {
  try {
    await requireBranchUser(request)
    const body = await receiptBody(request)
    const id = receiptId(body.id)
    const lease = receiptId(body.lease)
    if (body.failed !== true && typeof body.text !== "string") throw new ReceiptError(400, "ผล OCR ไม่ถูกต้อง")
    const text = typeof body.text === "string" ? body.text.trim().slice(0, 40000) : ""
    const receipt = await changeReceipt(id, current => {
      if (!current) throw new ReceiptError(404, "ไม่พบบิลนี้")
      if (current.imageId !== body.imageId || current.ocrLease !== lease) return null
      const ended = { ocrLease: undefined, ocrStartedAt: undefined }
      if (body.failed === true || !text) return { ...ended, ocrStatus: "failed" }
      const extracted = extractedFields(text, current.kind ?? null)
      return {
        ...ended,
        ocrStatus: "done",
        date: current.date || extracted.date,
        customer: current.customer || extracted.customer,
        text: !current.text || current.text === current.ocrText ? text : current.text,
        ocrText: text,
      }
    })
    return receiptJSON({ receipt: publicReceipt(receipt) })
  } catch (error) {
    return receiptResponse(error)
  }
}
