import { receiptBody, ReceiptError, receiptId, receiptJSON, receiptResponse, requireBranchUser } from "@/lib/branch-32"
import { readDeskNote } from "@/lib/branch-32-notes"
import { serveBranchPhoto, signBranchPhoto } from "@/lib/branch-32-photo"

export const dynamic = "force-dynamic"

export async function GET(request: Request) {
  try {
    await requireBranchUser(request)
    const params = new URL(request.url).searchParams
    const note = await readDeskNote(receiptId(params.get("id")))
    if (!note?.photo || note.photo.imageId !== params.get("imageId")) {
      throw new ReceiptError(404, "ไม่พบภาพของโน้ตนี้")
    }
    return await serveBranchPhoto(note.photo.imageId, note.photo.version)
  } catch (error) {
    return receiptResponse(error)
  }
}

export async function POST(request: Request) {
  try {
    await requireBranchUser(request)
    const id = receiptId((await receiptBody(request)).id)
    return receiptJSON(signBranchPhoto("note", id))
  } catch (error) {
    return receiptResponse(error)
  }
}
