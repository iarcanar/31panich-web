import {
  changeReceipt, existingReceipt, publicReceipt, receiptBody, ReceiptError,
  receiptId, receiptJSON, receiptResponse, requireBranchUser,
} from "@/lib/branch-32"
import { serveBranchPhoto, signBranchPhoto, verifyBranchPhoto } from "@/lib/branch-32-photo"

export const dynamic = "force-dynamic"

export async function GET(request: Request) {
  try {
    await requireBranchUser(request)
    const params = new URL(request.url).searchParams
    const receipt = await existingReceipt(receiptId(params.get("id")))
    if (!receipt.imageId || receipt.imageId !== params.get("imageId")) throw new ReceiptError(404, "ไม่พบภาพบิลนี้")
    return await serveBranchPhoto(receipt.imageId, receipt.imageVersion, params.get("size") === "thumb")
  } catch (error) {
    return receiptResponse(error)
  }
}

export async function POST(request: Request) {
  try {
    await requireBranchUser(request)
    const id = receiptId((await receiptBody(request)).id)
    await existingReceipt(id)
    return receiptJSON(signBranchPhoto("receipt", id))
  } catch (error) {
    return receiptResponse(error)
  }
}

export async function PATCH(request: Request) {
  try {
    await requireBranchUser(request)
    const body = await receiptBody(request)
    const id = receiptId(body.id)
    const { imageId, version } = verifyBranchPhoto("receipt", id, body)
    const receipt = await changeReceipt(id, current => {
      if (!current) throw new ReceiptError(404, "ไม่พบบิลนี้")
      if (current.imageId === imageId) return null
      return { imageId, imageVersion: version }
    })
    return receiptJSON({ receipt: publicReceipt(receipt) })
  } catch (error) {
    return receiptResponse(error)
  }
}
