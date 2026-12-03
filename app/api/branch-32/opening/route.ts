import {
  receiptBody, ReceiptError, receiptId, receiptJSON, receiptResponse, requireBranchUser,
} from "@/lib/branch-32"
import {
  checkOpeningTask, readOpening, removeOpeningNote, reorderOpeningTasks, revealOpeningNote, saveOpeningNote, saveOpeningTask,
} from "@/lib/branch-32-opening"
import type { OpeningColor } from "@/lib/branch-32-opening-types"

export const dynamic = "force-dynamic"

export async function GET(request: Request) {
  try {
    await requireBranchUser(request)
    return receiptJSON(await readOpening())
  } catch (error) {
    return receiptResponse(error)
  }
}

export async function POST(request: Request) {
  try {
    await requireBranchUser(request)
    return receiptJSON(await revealOpeningNote(receiptId((await receiptBody(request)).id)))
  } catch (error) {
    return receiptResponse(error)
  }
}

function field(value: unknown, limit: number, trim = true) {
  if (typeof value !== "string" || value.length > limit) throw new ReceiptError(400, "ข้อมูลยาวเกินกำหนดหรือรูปแบบไม่ถูกต้อง")
  return trim ? value.trim() : value
}

const colors = new Set<unknown>(["yellow", "green", "blue", "rose"])

export async function PATCH(request: Request) {
  try {
    await requireBranchUser(request)
    const body = await receiptBody(request)
    if (body.action === "reorderItems") {
      if (!Array.isArray(body.ids)) throw new ReceiptError(400, "ลำดับเช็กลิสต์ไม่ถูกต้อง")
      await reorderOpeningTasks(body.ids.map(receiptId))
      return receiptJSON(await readOpening())
    }
    const id = receiptId(body.id)
    switch (body.action) {
      case "check":
        if (typeof body.day !== "string" || typeof body.done !== "boolean") throw new ReceiptError(400, "ข้อมูลเช็กลิสต์ไม่ถูกต้อง")
        await checkOpeningTask(id, body.day, body.done)
        break
      case "saveItem": {
        const label = field(body.label, 120)
        if (!label) throw new ReceiptError(400, "กรุณาระบุชื่อรายการ")
        await saveOpeningTask(id, { id, label })
        break
      }
      case "removeItem":
        await saveOpeningTask(id, false)
        break
      case "saveNote": {
        const title = field(body.title, 90)
        const username = field(body.username, 180)
        const secret = field(body.secret, 4000, false)
        if (!title || !colors.has(body.color) || (!username && !secret.trim())) {
          throw new ReceiptError(400, "กรุณาระบุชื่อแถบและข้อมูลที่จะบันทึก")
        }
        await saveOpeningNote(id, title, body.color as OpeningColor, { username, secret })
        break
      }
      case "removeNote":
        await removeOpeningNote(id)
        break
      default:
        throw new ReceiptError(400, "ไม่รู้จักคำสั่งนี้")
    }
    return receiptJSON(await readOpening())
  } catch (error) {
    return receiptResponse(error)
  }
}
