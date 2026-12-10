import { randomUUID } from "node:crypto"
import { v2 as cloudinary } from "cloudinary"
import { ReceiptError, receiptId } from "./branch-32"

const photoFolders = {
  receipt: "31-PANICH/branch-32-receipts",
  note: "31-PANICH/branch-32-notes",
  catalog: "31-PANICH/branch-32-catalog",
}
type PhotoKind = keyof typeof photoFolders

function cloudPhotoConfig() {
  const { cloud_name, api_key, api_secret } = cloudinary.config({ secure: true })
  if (!cloud_name || !api_key || !api_secret) throw new ReceiptError(503, "ระบบแนบรูปยังไม่พร้อม")
  return { cloud_name, api_key, api_secret }
}

export function signBranchPhoto(kind: PhotoKind, id: string) {
  const { cloud_name, api_key, api_secret } = cloudPhotoConfig()
  const params = {
    timestamp: Math.floor(Date.now() / 1000),
    public_id: `${photoFolders[kind]}/${id}/${randomUUID()}`,
    type: "authenticated",
    overwrite: false,
    format: kind === "catalog" ? "webp" : "jpg",
    transformation: kind === "catalog" ? "a_exif/c_limit,h_1600,w_1600/q_80" : "a_exif/c_limit,h_3840,w_3840/q_76",
  }
  return {
    uploadUrl: `https://api.cloudinary.com/v1_1/${cloud_name}/image/upload`,
    params: { ...params, api_key, signature: cloudinary.utils.api_sign_request(params, api_secret) },
  }
}

export function verifyBranchPhoto(kind: PhotoKind, id: string, value: unknown) {
  if (!value || typeof value !== "object") throw new ReceiptError(400, "ข้อมูลภาพที่แนบไม่ถูกต้อง")
  const { imageId, version, signature } = value as Record<string, unknown>
  const prefix = `${photoFolders[kind]}/${id}/`
  if (typeof imageId !== "string" || !imageId.startsWith(prefix) ||
      typeof version !== "number" || !Number.isSafeInteger(version) || version <= 0 ||
      typeof signature !== "string") {
    throw new ReceiptError(400, "ข้อมูลภาพที่แนบไม่ถูกต้อง")
  }
  receiptId(imageId.slice(prefix.length))
  const { api_secret } = cloudPhotoConfig()
  if (cloudinary.utils.api_sign_request({ public_id: imageId, version }, api_secret) !== signature) {
    throw new ReceiptError(400, "ยืนยันภาพที่อัปโหลดไม่สำเร็จ")
  }
  return { imageId, version }
}

// Signed source URL for copying a photo out of Cloudinary (export to the shop system).
export function branchPhotoSourceUrl(imageId: string, version?: number) {
  cloudPhotoConfig()
  const format = imageId.startsWith(photoFolders.catalog + "/") ? "webp" : "jpg"
  return cloudinary.url(imageId, { secure: true, type: "authenticated", resource_type: "image", format, version, sign_url: true })
}

export async function serveBranchPhoto(imageId: string, version?: number, thumbnail = false, format: "jpg" | "webp" = "jpg") {
  cloudPhotoConfig()
  const url = cloudinary.url(imageId, {
    secure: true, type: "authenticated", resource_type: "image",
    format, version, sign_url: true,
    ...(thumbnail && { width: 144, height: 144, crop: "fill", gravity: "north", quality: 70 }),
  })
  const photo = await fetch(url, { cache: "no-store", signal: AbortSignal.timeout(15000) })
  if (!photo.ok || !photo.body) throw new ReceiptError(502, "โหลดภาพไม่สำเร็จ กรุณาลองอีกครั้ง")
  return new Response(photo.body, {
    headers: {
      "Content-Type": format === "webp" ? "image/webp" : "image/jpeg",
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    },
  })
}
