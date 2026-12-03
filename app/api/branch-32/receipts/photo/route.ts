import { randomUUID } from "node:crypto"
import { v2 as cloudinary } from "cloudinary"
import {
  changeReceipt, existingReceipt, publicReceipt, receiptBody, ReceiptError,
  receiptId, receiptJSON, receiptResponse, requireBranchUser,
} from "@/lib/branch-32"

export const dynamic = "force-dynamic"

const photoFolder = "31-PANICH/branch-32-receipts"

function cloudConfig() {
  const { cloud_name, api_key, api_secret } = cloudinary.config({ secure: true })
  if (!cloud_name || !api_key || !api_secret) throw new ReceiptError(503, "ระบบแนบรูปยังไม่พร้อม")
  return { cloud_name, api_key, api_secret }
}

export async function GET(request: Request) {
  try {
    await requireBranchUser(request)
    const params = new URL(request.url).searchParams
    const receipt = await existingReceipt(receiptId(params.get("id")))
    if (!receipt.imageId || receipt.imageId !== params.get("imageId")) throw new ReceiptError(404, "ไม่พบภาพบิลนี้")

    cloudConfig()
    const url = cloudinary.url(receipt.imageId, {
      secure: true, type: "authenticated", resource_type: "image",
      format: "jpg", version: receipt.imageVersion, sign_url: true,
    })
    const photo = await fetch(url, { cache: "no-store", signal: AbortSignal.timeout(15000) })
    if (!photo.ok || !photo.body) throw new ReceiptError(502, "โหลดภาพบิลไม่สำเร็จ กรุณาลองอีกครั้ง")
    return new Response(photo.body, {
      headers: {
        "Content-Type": "image/jpeg",
        "Cache-Control": "private, no-store",
        "X-Content-Type-Options": "nosniff",
      },
    })
  } catch (error) {
    return receiptResponse(error)
  }
}

export async function POST(request: Request) {
  try {
    await requireBranchUser(request)
    const id = receiptId((await receiptBody(request)).id)
    await existingReceipt(id)
    const { cloud_name, api_key, api_secret } = cloudConfig()
    const params = {
      timestamp: Math.floor(Date.now() / 1000),
      public_id: `${photoFolder}/${id}/${randomUUID()}`,
      type: "authenticated",
      overwrite: false,
      format: "jpg",
      transformation: "a_exif/c_limit,h_4000,w_3000",
    }
    return receiptJSON({
      uploadUrl: `https://api.cloudinary.com/v1_1/${cloud_name}/image/upload`,
      params: { ...params, api_key, signature: cloudinary.utils.api_sign_request(params, api_secret) },
    })
  } catch (error) {
    return receiptResponse(error)
  }
}

export async function PATCH(request: Request) {
  try {
    await requireBranchUser(request)
    const { id: rawId, imageId, version, signature } = await receiptBody(request)
    const id = receiptId(rawId)
    const prefix = `${photoFolder}/${id}/`
    if (typeof imageId !== "string" || !imageId.startsWith(prefix) ||
        typeof version !== "number" || !Number.isSafeInteger(version) || version <= 0 ||
        typeof signature !== "string") {
      throw new ReceiptError(400, "ข้อมูลภาพบิลไม่ถูกต้อง")
    }
    receiptId(imageId.slice(prefix.length))
    const { api_secret } = cloudConfig()
    if (cloudinary.utils.api_sign_request({ public_id: imageId, version }, api_secret) !== signature) {
      throw new ReceiptError(400, "ยืนยันภาพที่อัปโหลดไม่สำเร็จ")
    }
    const receipt = await changeReceipt(id, current => {
      if (!current) throw new ReceiptError(404, "ไม่พบบิลนี้")
      if (current.imageId === imageId) return null
      return { imageId, imageVersion: version, ocrStatus: "idle", ocrLease: undefined, ocrStartedAt: undefined }
    })
    return receiptJSON({ receipt: publicReceipt(receipt) })
  } catch (error) {
    return receiptResponse(error)
  }
}
