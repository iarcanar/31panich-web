import type { BranchPhoto } from "@/lib/branch-32-types"

export const maxBranchPhotoSize = 15 * 1024 * 1024
export const branchPhotoTypes = "image/*,.heic,.heif,.tif,.tiff"

export type SignedBranchPhoto = BranchPhoto & { signature: string }

export function branchPhotoUrl(endpoint: string, id: string, imageId: string) {
  return endpoint + "?" + new URLSearchParams({ id, imageId })
}

export async function uploadBranchPhoto(endpoint: string, id: string, file: File): Promise<SignedBranchPhoto> {
  const signing = await fetch(endpoint, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ id }),
    signal: typeof AbortSignal.timeout === "function" ? AbortSignal.timeout(20000) : undefined,
  })
  const data = await signing.json().catch(() => ({}))
  if (!signing.ok) throw Error(data.error || "เชื่อมต่อไม่สำเร็จ กรุณาลองอีกครั้ง")

  const form = new FormData()
  for (const [key, value] of Object.entries(data.params)) form.append(key, String(value))
  form.append("file", file)
  const response = await fetch(data.uploadUrl, { method: "POST", body: form })
  if (!response.ok) throw Error("อัปโหลดภาพไม่สำเร็จ")
  const image = await response.json()
  return { imageId: image.public_id, version: image.version, signature: image.signature }
}
