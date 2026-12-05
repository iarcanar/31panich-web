import { receiptBody, ReceiptError, receiptId, receiptJSON, receiptResponse, requireBranchUser } from "@/lib/branch-32"
import { listDeskNotes, removeDeskNote, saveDeskNote } from "@/lib/branch-32-notes"
import { verifyBranchPhoto } from "@/lib/branch-32-photo"

export const dynamic = "force-dynamic"

export async function GET(request: Request) {
  try {
    await requireBranchUser(request)
    return receiptJSON({ notes: await listDeskNotes() })
  } catch (error) {
    return receiptResponse(error)
  }
}

function checkRevision(value: unknown) {
  if (value === null) return null
  if (typeof value === "string" && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(value)) return value
  throw new ReceiptError(400, "ข้อมูลเวอร์ชันของโน้ตไม่ถูกต้อง")
}

export async function PATCH(request: Request) {
  try {
    await requireBranchUser(request)
    const body = await receiptBody(request)
    const id = receiptId(body.id)
    const expected = checkRevision(body.expectedUpdatedAt)

    if (body.action === "remove" && expected) {
      await removeDeskNote(id, expected)
      return receiptJSON({ ok: true })
    }

    if (body.action === "save") {
      if (typeof body.title !== "string" || !body.title.trim() || body.title.length > 120 ||
          typeof body.text !== "string" || body.text.length > 8000) {
        throw new ReceiptError(400, "กรุณาระบุหัวข้อไม่เกิน 120 ตัวอักษร และเนื้อหาไม่เกิน 8,000 ตัวอักษร")
      }
      const photo = body.photo == null ? body.photo : verifyBranchPhoto("note", id, body.photo)
      const note = await saveDeskNote(id, body.title.trim(), body.text, expected, photo)
      return receiptJSON({ note })
    }
    throw new ReceiptError(400, "ไม่รู้จักคำสั่งนี้")
  } catch (error) {
    return receiptResponse(error)
  }
}
