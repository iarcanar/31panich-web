import { randomUUID } from "node:crypto"
import {
  changeReceipt, publicReceipt, receiptBody, receiptDate, ReceiptError,
  receiptId, receiptJSON, receiptResponse, requireBranchUser,
} from "@/lib/branch-32"

const leaseDuration = 120000

function extractedFields(text: string) {
  const digits = text.replace(/[๐-๙]/g, digit => String("๐๑๒๓๔๕๖๗๘๙".indexOf(digit)))
  const found = digits.match(/(?:วัน\s*ที[่]?|\bdate\b)[^\S\r\n]*[:：.]?\s*(\d{1,4})\s*[/.-]\s*(\d{1,2})\s*[/.-]\s*(\d{2,4})/i)
  let date = ""
  if (found) {
    const [, first, month, last] = found
    const [day, rawYear] = first.length === 4 ? [last, first] : [first, last]
    const number = Number(rawYear)
    const year = number >= 2400 ? number - 543 : number >= 100 ? number : 2000 + number
    date = receiptDate(`${year}-${month.padStart(2, "0")}-${day.padStart(2, "0")}`)
  }
  const customer = text.match(/^[^\S\r\n]*(?:(?:ชื[่]?อ\s*)?ลูกค้า|ชื[่]?อ\s*ผู้ซื้อ|customer(?: name)?)(?:[^\S\r\n]*[:：][^\S\r\n]*|[^\S\r\n]+)([^\r\n]+)/im)?.[1]?.trim().slice(0, 180) ?? ""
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
    const extracted = extractedFields(text)
    const receipt = await changeReceipt(id, current => {
      if (!current) throw new ReceiptError(404, "ไม่พบบิลนี้")
      if (current.imageId !== body.imageId || current.ocrLease !== lease) return null
      const ended = { ocrLease: undefined, ocrStartedAt: undefined }
      if (body.failed === true || !text) return { ...ended, ocrStatus: "failed" }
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
