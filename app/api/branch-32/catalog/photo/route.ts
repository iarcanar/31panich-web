import { receiptBody, ReceiptError, receiptId, receiptJSON, receiptResponse, requireBranchUser } from "@/lib/branch-32"
import { readCatalogProduct } from "@/lib/branch-32-catalog"
import { serveBranchPhoto, signBranchPhoto } from "@/lib/branch-32-photo"

export const dynamic = "force-dynamic"

export async function GET(request: Request) {
  try {
    await requireBranchUser(request)
    const params = new URL(request.url).searchParams
    const product = await readCatalogProduct(receiptId(params.get("id")))
    if (!product?.photo || product.photo.imageId !== params.get("imageId")) throw new ReceiptError(404, "ไม่พบรูปสินค้า")
    return await serveBranchPhoto(product.photo.imageId, product.photo.version, false, "webp")
  } catch (error) {
    return receiptResponse(error)
  }
}

export async function POST(request: Request) {
  try {
    await requireBranchUser(request)
    const id = receiptId((await receiptBody(request)).id)
    return receiptJSON(signBranchPhoto("catalog", id))
  } catch (error) {
    return receiptResponse(error)
  }
}
