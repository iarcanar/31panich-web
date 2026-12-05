import {
  existingReceipt, publicReceipt, receiptBody, ReceiptError, receiptId,
  receiptJSON, receiptResponse, requireBranchUser,
} from "@/lib/branch-32"

async function confirmAttachedPhoto(request: Request) {
  try {
    await requireBranchUser(request)
    const { id, imageId } = await receiptBody(request)
    const receipt = await existingReceipt(receiptId(id))
    if (!receipt.imageId || receipt.imageId !== imageId) {
      throw new ReceiptError(404, "ไม่พบภาพบิลนี้")
    }
    // Older tabs expect a receipt here. Return it without issuing an OCR lease.
    return receiptJSON({ receipt: publicReceipt(receipt) })
  } catch (error) {
    return receiptResponse(error)
  }
}

export const POST = confirmAttachedPhoto
export const PATCH = confirmAttachedPhoto
